#!/usr/bin/env bash
ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT_DIR"
chmod +x ./status.sh 2>/dev/null || true
exec ./status.sh
