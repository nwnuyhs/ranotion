// ranotion — a Notion-style workspace with a Rattle backend.
//
// This file is written in Rattle's Rust dialect: a `.rs` crate root is read by
// the Rattle compiler as `#![dialect(Rust)]`, and it only uses the parts of
// `std` that Rattle's standard library provides (net, fs, thread, io, env,
// collections). It also builds with rustc, which is how the demo binary is
// built until a bootstrapped `rattle` compiler is available.
//
// The server is a small HTTP/1.1 server:
//   GET    /                         the app (public/index.html)
//   GET    /<file>                   static files from public/
//   GET    /api/health               "ok"
//   GET    /api/ws/<ws>              JSON array of the workspace's document keys
//   GET    /api/ws/<ws>/<key>        a document (raw JSON body)
//   PUT    /api/ws/<ws>/<key>        store a document
//   DELETE /api/ws/<ws>/<key>        remove a document
//
// Every workspace is a folder under DATA_DIR and every document is one file.

use std::env;
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::thread;
use std::time::Duration;

const MAX_HEADER: usize = 16 * 1024;
const MAX_BODY: usize = 2 * 1024 * 1024;
const MAX_DOCS_PER_WS: usize = 2000;

struct Config {
    data_dir: String,
    public_dir: String,
}

struct Request {
    method: String,
    path: String,
    body: Vec<u8>,
}

struct Response {
    status: u16,
    content_type: String,
    body: Vec<u8>,
}

fn response(status: u16, content_type: &str, body: Vec<u8>) -> Response {
    Response { status, content_type: content_type.to_string(), body }
}

fn text(status: u16, message: &str) -> Response {
    response(status, "text/plain; charset=utf-8", message.as_bytes().to_vec())
}

fn json(status: u16, body: String) -> Response {
    response(status, "application/json; charset=utf-8", body.into_bytes())
}

fn reason(status: u16) -> &'static str {
    match status {
        200 => "OK",
        204 => "No Content",
        400 => "Bad Request",
        404 => "Not Found",
        405 => "Method Not Allowed",
        413 => "Payload Too Large",
        429 => "Too Many Requests",
        _ => "Internal Server Error",
    }
}

fn env_or(name: &str, default: &str) -> String {
    match env::var(name) {
        Ok(value) => {
            if value.is_empty() {
                default.to_string()
            } else {
                value
            }
        }
        Err(_) => default.to_string(),
    }
}

/// Finds the end of the header block, the index just past "\r\n\r\n".
fn header_end(buffer: &[u8]) -> Option<usize> {
    if buffer.len() < 4 {
        return None;
    }
    let mut i = 0;
    while i + 4 <= buffer.len() {
        if buffer[i] == b'\r' && buffer[i + 1] == b'\n' && buffer[i + 2] == b'\r' && buffer[i + 3] == b'\n' {
            return Some(i + 4);
        }
        i += 1;
    }
    None
}

fn read_request(stream: &mut TcpStream) -> Result<Request, u16> {
    let mut buffer: Vec<u8> = Vec::new();
    let mut chunk = [0u8; 8192];
    let end;
    loop {
        let n = match stream.read(&mut chunk) {
            Ok(n) => n,
            Err(_) => return Err(400),
        };
        if n == 0 {
            return Err(400);
        }
        buffer.extend_from_slice(&chunk[..n]);
        if let Some(e) = header_end(&buffer) {
            end = e;
            break;
        }
        if buffer.len() > MAX_HEADER {
            return Err(413);
        }
    }

    let head = match String::from_utf8(buffer[..end].to_vec()) {
        Ok(h) => h,
        Err(_) => return Err(400),
    };
    let mut lines = head.split("\r\n");
    let first = lines.next().unwrap_or("");
    let mut parts = first.split(' ');
    let method = parts.next().unwrap_or("").to_string();
    let target = parts.next().unwrap_or("").to_string();
    if method.is_empty() || !target.starts_with('/') {
        return Err(400);
    }

    let mut length: usize = 0;
    for line in lines {
        if let Some(colon) = line.find(':') {
            let name = line[..colon].trim().to_ascii_lowercase();
            if name == "content-length" {
                length = match line[colon + 1..].trim().parse::<usize>() {
                    Ok(v) => v,
                    Err(_) => return Err(400),
                };
            }
        }
    }
    if length > MAX_BODY {
        return Err(413);
    }

    let mut body: Vec<u8> = buffer[end..].to_vec();
    while body.len() < length {
        let n = match stream.read(&mut chunk) {
            Ok(n) => n,
            Err(_) => return Err(400),
        };
        if n == 0 {
            return Err(400);
        }
        body.extend_from_slice(&chunk[..n]);
    }
    body.truncate(length);

    let path = match target.find('?') {
        Some(q) => target[..q].to_string(),
        None => target,
    };
    Ok(Request { method, path, body })
}

fn write_response(stream: &mut TcpStream, r: &Response) {
    let head = format!(
        "HTTP/1.1 {} {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nCache-Control: no-cache\r\nX-Content-Type-Options: nosniff\r\nX-Powered-By: Rattle\r\nConnection: close\r\n\r\n",
        r.status,
        reason(r.status),
        r.content_type,
        r.body.len()
    );
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(&r.body);
    let _ = stream.flush();
}

/// Workspace and document names: 1 to 64 of [A-Za-z0-9_-].
fn valid_name(name: &str) -> bool {
    if name.is_empty() || name.len() > 64 {
        return false;
    }
    for b in name.bytes() {
        let ok = (b >= b'a' && b <= b'z') || (b >= b'A' && b <= b'Z') || (b >= b'0' && b <= b'9') || b == b'_' || b == b'-';
        if !ok {
            return false;
        }
    }
    true
}

/// Static file names: segments of [A-Za-z0-9_.-], no segment starting with a dot.
fn valid_static(path: &str) -> bool {
    if path.is_empty() || path.len() > 200 {
        return false;
    }
    for segment in path.split('/') {
        if segment.is_empty() || segment.starts_with('.') {
            return false;
        }
        for b in segment.bytes() {
            let ok = (b >= b'a' && b <= b'z') || (b >= b'A' && b <= b'Z') || (b >= b'0' && b <= b'9') || b == b'_' || b == b'-' || b == b'.';
            if !ok {
                return false;
            }
        }
    }
    true
}

fn content_type(path: &str) -> &'static str {
    if path.ends_with(".html") {
        "text/html; charset=utf-8"
    } else if path.ends_with(".js") {
        "text/javascript; charset=utf-8"
    } else if path.ends_with(".css") {
        "text/css; charset=utf-8"
    } else if path.ends_with(".svg") {
        "image/svg+xml"
    } else if path.ends_with(".png") {
        "image/png"
    } else if path.ends_with(".ico") {
        "image/x-icon"
    } else if path.ends_with(".json") {
        "application/json; charset=utf-8"
    } else if path.ends_with(".txt") {
        "text/plain; charset=utf-8"
    } else if path.ends_with(".xml") {
        "application/xml; charset=utf-8"
    } else {
        "application/octet-stream"
    }
}

fn serve_static(config: &Config, path: &str) -> Response {
    let name = if path == "/" { "index.html" } else { &path[1..] };
    if !valid_static(name) {
        return text(404, "not found");
    }
    let full = format!("{}/{}", config.public_dir, name);
    match fs::read(&full) {
        Ok(bytes) => response(200, content_type(name), bytes),
        Err(_) => {
            // "/about" serves public/about.html; other unknown paths fall back to the app.
            if name.contains('.') {
                text(404, "not found")
            } else if let Ok(bytes) = fs::read(format!("{}/{}.html", config.public_dir, name)) {
                response(200, "text/html; charset=utf-8", bytes)
            } else {
                match fs::read(format!("{}/index.html", config.public_dir)) {
                    Ok(bytes) => response(200, "text/html; charset=utf-8", bytes),
                    Err(_) => text(404, "not found"),
                }
            }
        }
    }
}

fn json_string(s: &str) -> String {
    let mut out = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            _ => out.push(c),
        }
    }
    out.push('"');
    out
}

fn list_docs(dir: &str) -> Vec<String> {
    let mut names: Vec<String> = Vec::new();
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries {
            if let Ok(entry) = entry {
                if let Ok(name) = entry.file_name().into_string() {
                    if name.ends_with(".json") {
                        let key = name[..name.len() - 5].to_string();
                        if valid_name(&key) {
                            names.push(key);
                        }
                    }
                }
            }
        }
    }
    names.sort();
    names
}

fn api(config: &Config, request: &Request, rest: &str) -> Response {
    let parts: Vec<&str> = rest.split('/').collect();
    if parts.is_empty() || parts.len() > 2 || !valid_name(parts[0]) {
        return text(400, "bad workspace");
    }
    let ws_dir = format!("{}/{}", config.data_dir, parts[0]);

    if parts.len() == 1 {
        if request.method != "GET" {
            return text(405, "method not allowed");
        }
        let names = list_docs(&ws_dir);
        let mut body = String::from("[");
        let mut first = true;
        for name in names.iter() {
            if !first {
                body.push(',');
            }
            first = false;
            body.push_str(&json_string(name));
        }
        body.push(']');
        return json(200, body);
    }

    let key = parts[1];
    if !valid_name(key) {
        return text(400, "bad key");
    }
    let file = format!("{}/{}.json", ws_dir, key);

    if request.method == "GET" {
        match fs::read(&file) {
            Ok(bytes) => response(200, "application/json; charset=utf-8", bytes),
            Err(_) => text(404, "not found"),
        }
    } else if request.method == "PUT" {
        if request.body.is_empty() {
            return text(400, "empty body");
        }
        if fs::create_dir_all(&ws_dir).is_err() {
            return text(500, "cannot create workspace");
        }
        if fs::metadata(&file).is_err() && list_docs(&ws_dir).len() >= MAX_DOCS_PER_WS {
            return text(429, "workspace is full");
        }
        let temp = format!("{}/.{}.tmp", ws_dir, key);
        if fs::write(&temp, &request.body).is_err() {
            return text(500, "cannot write");
        }
        if fs::rename(&temp, &file).is_err() {
            return text(500, "cannot save");
        }
        json(200, String::from("{\"ok\":true}"))
    } else if request.method == "DELETE" {
        let _ = fs::remove_file(&file);
        json(200, String::from("{\"ok\":true}"))
    } else {
        text(405, "method not allowed")
    }
}

fn route(config: &Config, request: &Request) -> Response {
    let path = request.path.as_str();
    if path == "/api/health" {
        return text(200, "ok");
    }
    if let Some(rest) = path.strip_prefix("/api/ws/") {
        return api(config, request, rest);
    }
    if path.starts_with("/api/") {
        return text(404, "not found");
    }
    if request.method != "GET" && request.method != "HEAD" {
        return text(405, "method not allowed");
    }
    serve_static(config, path)
}

fn handle(mut stream: TcpStream, config: &Config) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(15)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(15)));
    let r = match read_request(&mut stream) {
        Ok(request) => route(config, &request),
        Err(status) => text(status, reason(status)),
    };
    write_response(&mut stream, &r);
}

fn main() {
    let host = env_or("HOST", "0.0.0.0");
    let port = env_or("PORT", "18790");
    let data_dir = env_or("DATA_DIR", "data");
    let public_dir = env_or("PUBLIC_DIR", "public");
    let _ = fs::create_dir_all(&data_dir);

    let address = format!("{}:{}", host, port);
    let listener = match TcpListener::bind(address.as_str()) {
        Ok(l) => l,
        Err(e) => {
            eprintln!("ranotion: cannot listen on {}: {}", address, e);
            return;
        }
    };
    println!("ranotion listening on http://{}", address);

    for stream in listener.incoming() {
        if let Ok(stream) = stream {
            let config = Config { data_dir: data_dir.clone(), public_dir: public_dir.clone() };
            let _ = thread::spawn(move || handle(stream, &config));
        }
    }
}
