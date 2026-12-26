#!/usr/bin/env bash
set -euo pipefail

export PATH="$HOME/.blood/bin:$PATH"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "=== [1/6] blood check (blood/) ==="
(cd "$ROOT_DIR/blood" && blood check)

echo "=== [2/6] blood lint (blood/pkg, tools, apps) ==="
(cd "$ROOT_DIR/blood" && blood lint pkg/ tools/ apps/)

echo "=== [3/6] blood test --skip-tag display (blood/) ==="
(cd "$ROOT_DIR/blood" && blood test --skip-tag display)

echo "=== [4/6] blood test --asan pkg/mango_steam/ ==="
(cd "$ROOT_DIR/blood" && blood test --asan pkg/mango_steam/)

echo "=== [5/6] blood profile --prove (mango_core.sum_clamped_spans) ==="
PROVE_OUT="$(cd "$ROOT_DIR/blood" && blood profile mango_core.sum_clamped_spans --prove)"
echo "$PROVE_OUT"
echo "$PROVE_OUT" | grep -Eq '(^|[^0-9])0 checked([^0-9]|$)'

echo "=== [6/6] tools/round4_probe/ regression check ==="
(cd "$ROOT_DIR/tools/round4_probe" && blood check && blood lint main.blood round4_probe_tests.blood && blood test)

echo "=== blood:verify OK ==="
