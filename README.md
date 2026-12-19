# ranotion

**English** | [中文](README.zh-CN.md)

**A Notion-style personal notes app with a backend written in [Rattle](https://github.com/anthropics/rattle)** (Anthropic's dependently typed, Rust-like language).

🔗 Demo: https://ranotion.blog.do

![ranotion](https://img.shields.io/badge/backend-Rattle-191919) ![license](https://img.shields.io/badge/license-Apache--2.0-blue)

## Features

- **Block editor**: text, H1–H3 headings, to-dos, bulleted lists, numbered lists, toggles, quotes, callouts, code blocks, dividers, sub-page links
- **Slash commands**: type `/` (or `、` under a Chinese IME) to open the block menu; filter by Chinese, English, or pinyin
- **Markdown shortcuts**: `#` / `##` / `###`, `-`, `1.`, `[]`, `>`, `!`, ```` ``` ````, `---` (full-width symbols work too)
- **Inline formatting**: select text for a floating toolbar — bold, italic, underline, strikethrough, inline code, links; `Ctrl+B/I/U/E` also work
- **Page tree**: nested pages, drag to change hierarchy, favorites, duplicate, rename
- **Drag blocks**: drag ⋮⋮ to reorder; click it to convert, duplicate, or delete a block
- **Page decoration**: emoji icons, covers, full-width mode
- **Search**: `Ctrl+K` full-text search over titles and content
- **Trash**: deleted pages go to the trash and can be restored or permanently deleted
- **Export Markdown**: export any page as `.md`
- **Dark mode**, mobile layout, auto-save (server + local cache, keeps working offline)
- **Sync link**: open the same workspace on another device

## Architecture

```
public/            front end: plain HTML/CSS/JS, no build step
src/main.rs        backend: Rattle (Rust dialect), HTTP server + document storage
```

The backend is a zero-dependency HTTP/1.1 server that uses only the parts of the Rattle standard library that Rattle supports (`std::net`, `std::fs`, `std::thread`):

| Method | Path | Description |
|---|---|---|
| GET | `/api/ws/<ws>` | List the workspace's documents |
| GET / PUT / DELETE | `/api/ws/<ws>/<key>` | Read / save / delete a document (JSON) |
| GET | `/api/health` | Health check |

Each workspace is one directory and each page is one JSON file, written atomically (temp file + rename).

## Building

### Building with Rattle

Rattle reads a `.rs` crate root in its Rust dialect. You need a bootstrapped Rattle compiler (x86-64 Linux; first bootstrap takes 4–6 hours and needs 32 GB of RAM, see the [Rattle README](https://github.com/anthropics/rattle/tree/main/rattle#building-from-source)):

```sh
RATTLE=/path/to/rattle/rattle ./scripts/build-rattle.sh   # rattle build --unproved
# or with Bazel: bazel build //:ranotion
```

### Building with rustc (what the demo currently uses)

The source is also compatible with stable Rust, so you can build a static binary right away:

```sh
./scripts/build-demo.sh          # Docker rust:alpine, outputs a static ./ranotion
# or: cargo build --release
```

> Note: the demo binary is currently compiled with rustc. The Rattle compiler has no prebuilt release and needs 32 GB of RAM to bootstrap; the binary will be rebuilt with `rattle` once the build environment is ready.

## Running

```sh
PORT=18790 DATA_DIR=./data PUBLIC_DIR=./public ./ranotion
```

| Variable | Default | Description |
|---|---|---|
| `HOST` | `0.0.0.0` | Listen address |
| `PORT` | `18790` | Port |
| `DATA_DIR` | `data` | Data directory |
| `PUBLIC_DIR` | `public` | Static files directory |

For a systemd setup see `deploy/ranotion.service`. For HTTPS, put Nginx/Caddy in front as a reverse proxy.

> ranotion is for personal use: anyone with a workspace's sync link can read and edit it. Don't put sensitive information in it.

## Projects built with Rattle

Public projects built with [Rattle](https://github.com/anthropics/rattle) (full list: [ranotion.blog.do/rattle-projects](https://ranotion.blog.do/rattle-projects)):

- **ranotion** — a Notion clone with a Rattle backend (this project)
- [exprc](https://github.com/anthropics/rattle/tree/main/rattle/examples/exprc) — a verified compiler (official example)
- [zlib](https://github.com/anthropics/rattle/tree/main/rattle/examples/zlib) — a verified zlib decompressor (official example)
- [ray_tracer](https://github.com/anthropics/rattle/tree/main/rattle/examples/ray_tracer) — a verified ray tracer (official example)

Built something with Rattle? Open an issue to get it listed.

## License

Apache-2.0
