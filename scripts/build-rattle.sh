#!/usr/bin/env bash
# Build ranotion with a bootstrapped Rattle compiler, without proofs.
#   RATTLE=/path/to/rattle/rattle ./scripts/build-rattle.sh
# Needs x86-64 Linux and a `build/rattle` produced by rattle's ./bootstrap.sh.
set -euo pipefail
RATTLE="${RATTLE:?set RATTLE to the rattle/ folder of an anthropics/rattle checkout}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
LIBS=(core os access heap global alloc std)
cd "$RATTLE"
bazel build --output_groups=code $(printf '//library/%s ' "${LIBS[@]}")
build/rattle build --unproved --crate-name ranotion --output "$HERE/ranotion" \
  --library-crates "$(IFS=,; echo "${LIBS[*]}")" \
  $(for c in "${LIBS[@]}"; do echo "$c=bazel-bin/library/$c/$c.rti"; done) \
  "ranotion=$HERE/src/main.rs,core,std"
echo "built $HERE/ranotion"
