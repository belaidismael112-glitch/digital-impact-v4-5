#!/usr/bin/env bash
set -e

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT_DIR"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js n'est pas installe sur cette machine."
  echo "Installez Node.js 18+ puis relancez ce fichier."
  exit 1
fi

node scripts/start-oneclick.js
