#!/usr/bin/env bash
# Build ranotion with the Rattle compiler (Rust dialect, no proofs).
#
#   ./scripts/build-rattle.sh                 # uses rattle-run from PATH or $RATTLE_HOME
#   RATTLE=/path/to/rattle/rattle ./scripts/build-rattle.sh   # a source checkout with build/rattle
#
# The demo binary is built with a prebuilt toolchain from rattleup
# (https://github.com/mikamika06/rattleup, anthropics/rattle 3237c1496); its
# bin/rattle has SHA-256 f33002fbf311d44a0c1d4df229dbcbed5bdb06e401a992fb12f615fdc35747e0,
# the same as independent bootstraps report in anthropics/rattle#13.
# Needs x86-64 Linux with AVX2.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"

if [ -z "${RATTLE:-}" ]; then
  run=$(command -v rattle-run || true)
  [ -n "$run" ] || run="${RATTLE_HOME:-$HOME/.rattle}/bin/rattle-run"
  [ -x "$run" ] || { echo "no rattle-run: install rattleup or set RATTLE to a rattle/ checkout" >&2; exit 1; }
  "$run" --build-only --release --name ranotion -o "$HERE/ranotion" "$HERE"
else
  LIBS=(core os access heap global alloc std)
  cd "$RATTLE"
  bazel build --output_groups=code $(printf '//library/%s ' "${LIBS[@]}")
  build/rattle build --unproved --crate-name ranotion --output "$HERE/ranotion" \
    --library-crates "$(IFS=,; echo "${LIBS[*]}")" \
    $(for c in "${LIBS[@]}"; do echo "$c=bazel-bin/library/$c/$c.rti"; done) \
    "ranotion=$HERE/src/main.rs,core,std"
fi
echo "built $HERE/ranotion"
