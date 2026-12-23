#!/usr/bin/env bash
# Supa AI — build the standalone Linux binary (Node SEA) and optionally the RPM
# Run ON Fedora/RHEL:  ./packaging/linux/build.sh
# Requires: nodejs >= 22, npm

set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
cd "$PROJECT_ROOT"

echo "==> Building standalone Linux binary (dist/linux/supa-ai)..."
node packaging/linux/build-bin.mjs

echo ""
echo "==> Binary ready: dist/linux/supa-ai"
echo "    Run: ./dist/linux/supa-ai"
echo ""

if [ "${1:-}" = "--rpm" ]; then
  echo "==> Building RPM..."
  ./packaging/rpm/build-rpm.sh
fi
