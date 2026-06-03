#!/usr/bin/env bash
ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT_DIR"
chmod +x ./install-desktop.sh 2>/dev/null || true
exec ./install-desktop.sh
