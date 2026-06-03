#!/usr/bin/env bash
set -e
ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
DESKTOP_FILE="$HOME/.local/share/applications/digital-impact.desktop"
mkdir -p "$(dirname "$DESKTOP_FILE")"
cat > "$DESKTOP_FILE" <<EOF
[Desktop Entry]
Type=Application
Name=Digital Impact
Comment=Poste de supervision Digital Impact
Exec=$ROOT_DIR/start.sh
Icon=$ROOT_DIR/assets/icon.png
Path=$ROOT_DIR
Terminal=false
Categories=Utility;
EOF
chmod +x "$DESKTOP_FILE"
echo "Lanceur cree : $DESKTOP_FILE"
