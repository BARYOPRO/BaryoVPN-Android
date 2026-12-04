#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HERMESC="$ROOT/node_modules/react-native/sdks/hermesc/linux64-bin/hermesc"
if [[ ! -x "$HERMESC" ]]; then
  echo "Hermes compiler not found: $HERMESC" >&2
  exit 1
fi
exec /usr/bin/qemu-x86_64-static "$HERMESC" "$@"
