#!/usr/bin/env bash
# Build a static x86-64 Linux binary of ranotion with rustc (via Docker), for the demo.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
docker run --rm -v "$HERE":/src -w /src rust:1-alpine \
  sh -c 'cargo build --release && cp target/release/ranotion /src/ranotion'
echo "built $HERE/ranotion"
