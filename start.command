#!/usr/bin/env bash
ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT_DIR"
chmod +x ./start.sh 2>/dev/null || true
exec ./start.sh
