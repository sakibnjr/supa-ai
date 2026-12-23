#!/usr/bin/env bash
# Build a Fedora RPM for Supa AI
# Usage: ./packaging/rpm/build-rpm.sh
# Requires: rpmbuild, nodejs >= 22, npm (on Fedora: sudo dnf install rpm-build rpmdevtools nodejs npm)

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
VERSION="$(node -p "require('$PROJECT_ROOT/package.json').version")"
NAME="supa-ai"
TARBALL="${NAME}-${VERSION}.tar.gz"

# RPM build tree
RPMBUILD_DIR="${HOME}/rpmbuild"
SOURCES_DIR="${RPMBUILD_DIR}/SOURCES"
SPECS_DIR="${RPMBUILD_DIR}/SPECS"

mkdir -p "$SOURCES_DIR" "$SPECS_DIR" "${RPMBUILD_DIR}/BUILD" "${RPMBUILD_DIR}/RPMS" "${RPMBUILD_DIR}/SRPMS"

echo "==> Building dist bundles..."
cd "$PROJECT_ROOT"
npm run build
npm run build:cli
npm run build:cli:cjs

# Build standalone Linux binary if on Linux
if [ "$(uname -s)" = "Linux" ]; then
  echo "==> Building standalone Linux binary (Node SEA)..."
  node packaging/linux/build-bin.mjs || echo "WARNING: SEA build failed — RPM will use node-based fallback"
fi

echo "==> Creating source tarball: $TARBALL"
TMPDIR_TARBALL="$(mktemp -d)"
mkdir -p "${TMPDIR_TARBALL}/${NAME}-${VERSION}"
cp -r dist src public scripts tests package.json tsconfig.json README.md LICENSE "${TMPDIR_TARBALL}/${NAME}-${VERSION}/" 2>/dev/null || true
cp -r dist src public packaging package.json tsconfig.json README.md "${TMPDIR_TARBALL}/${NAME}-${VERSION}/"
tar -czf "${SOURCES_DIR}/${TARBALL}" -C "$TMPDIR_TARBALL" "${NAME}-${VERSION}"
rm -rf "$TMPDIR_TARBALL"

echo "==> Copying spec file..."
cp "$SCRIPT_DIR/SPECS/${NAME}.spec" "$SPECS_DIR/"

echo "==> Building RPM with rpmbuild..."
rpmbuild -ba "${SPECS_DIR}/${NAME}.spec"

echo ""
echo "==> Done! RPMs are in: ${RPMBUILD_DIR}/RPMS/noarch/"
ls -lh "${RPMBUILD_DIR}/RPMS/noarch/" 2>/dev/null || true
echo ""
echo "Install with:  sudo dnf install ${RPMBUILD_DIR}/RPMS/noarch/${NAME}-${VERSION}-1.*.noarch.rpm"
echo "Then run:      supa-ai        (coding CLI)"
echo "               supa-ai-web    (web UI on :3003)"
echo "Or enable:     sudo systemctl enable --now supa-ai   (web UI as a service)"
