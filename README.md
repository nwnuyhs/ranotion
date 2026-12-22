# ranotion

**English** | [中文](README.zh-CN.md)

**A Notion-style personal notes app with a backend written in [Rattle](https://github.com/anthropics/rattle)** (Anthropic's dependently typed, Rust-like language).

🔗 Demo: https://ranotion.blog.do

![ranotion](https://img.shields.io/badge/backend-Rattle-191919) ![license](https://img.shields.io/badge/license-Apache--2.0-blue) [![rattle.run](https://rattle.run/badge/nwnuyhs/ranotion.svg)](https://rattle.run/nwnuyhs/ranotion)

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

**The demo binary is compiled with Rattle.** Rattle reads a `.rs` crate root in its Rust dialect. The quickest way to get the compiler is a prebuilt toolchain instead of the 4–6 hour bootstrap (x86-64 Linux with AVX2):

```sh
curl -fsSL https://raw.githubusercontent.com/mikamika06/rattleup/main/install.sh | sh
export PATH="$HOME/.rattle/bin:$PATH"
./scripts/build-rattle.sh        # rattle-run --build-only --release → static ./ranotion (~330 KB)
```

The demo uses [rattleup](https://github.com/mikamika06/rattleup)'s build of anthropics/rattle `3237c1496`. Its `bin/rattle` has SHA-256 `f33002fbf311d44a0c1d4df229dbcbed5bdb06e401a992fb12f615fdc35747e0`, the same hash that several independent bootstraps report in [anthropics/rattle#13](https://github.com/anthropics/rattle/issues/13), since Rattle's bootstrap is reproducible. The build skips proofs (`--unproved` is the default of `rattle-run`), so Rattle proves nothing about this binary.

With your own bootstrapped checkout: `RATTLE=/path/to/rattle/rattle ./scripts/build-rattle.sh`, or with Bazel: `bazel build //:ranotion`.

### Building with rustc

The source is also compatible with stable Rust:

```sh
./scripts/build-demo.sh          # Docker rust:alpine, outputs a static ./ranotion
# or: cargo build --release
```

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

Learn Rattle in Chinese: [Rattle 中文教程](https://www.kehan.cc/8019.html).

## License

Apache-2.0
