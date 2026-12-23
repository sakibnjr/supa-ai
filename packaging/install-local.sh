#!/usr/bin/env bash
# Quick local install script — bundles the CLI and installs it system-wide
# Usage: sudo ./packaging/install-local.sh
# This simulates what the RPM does, without needing rpmbuild

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
INSTALL_DIR="/opt/supa-ai"
BIN_DIR="/usr/local/bin"

echo "==> Building bundles..."
cd "$PROJECT_ROOT"
npm run build
npm run build:cli

echo "==> Installing to $INSTALL_DIR ..."
mkdir -p "$INSTALL_DIR"
cp -r dist src public package.json "$INSTALL_DIR/"

echo "==> Creating wrapper scripts in $BIN_DIR ..."
cat > "${BIN_DIR}/supa-ai" << EOF
#!/usr/bin/env bash
cd "$INSTALL_DIR"
exec node "$INSTALL_DIR/dist/cli.mjs" "\$@"
EOF
chmod +x "${BIN_DIR}/supa-ai"

cat > "${BIN_DIR}/supa-ai-web" << EOF
#!/usr/bin/env bash
cd "$INSTALL_DIR"
export PORT="\${PORT:-3003}"
exec node "$INSTALL_DIR/dist/server.mjs"
EOF
chmod +x "${BIN_DIR}/supa-ai-web"

echo ""
echo "==> Installed! Run:"
echo "    supa-ai          # coding CLI"
echo "    supa-ai-web      # web UI on http://localhost:3003"
