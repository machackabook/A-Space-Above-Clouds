#!/usr/bin/env bash
set -euo pipefail

# Compile Nexus Forensic Studio into a standalone .dmg installer compatible with
# macOS Catalina 10.15 and higher (Intel x64 + Apple Silicon arm64).
# Usage:
#   bash scripts/build-macos-catalina-dmg.sh [--arch=x64|arm64|universal]

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${ROOT_DIR}"

ARCH_FLAG="${1:-x64}"
ARCH_FLAG="${ARCH_FLAG#--arch=}"

echo "=== Nexus Forensic Studio — macOS Catalina 10.15+ .dmg Builder ==="
echo "Project root : ${ROOT_DIR}"
echo "Target macOS : 10.15.0 (Catalina) and higher"
echo "DMG format   : UDZO (zlib HFS+, Catalina compatible)"
echo "Electron LTS : 32.3.3 (final LTS supporting macOS 10.15)"
echo "Architecture : ${ARCH_FLAG}"
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js 18+ is required." >&2
  exit 1
fi

echo "1) Building Vite production web bundle (dist/)..."
npm run build

if [ ! -f "${ROOT_DIR}/electron/main.cjs" ] || [ ! -f "${ROOT_DIR}/electron-builder.catalina.cjs" ]; then
  echo "Error: Missing electron/main.cjs or electron-builder.catalina.cjs." >&2
  exit 1
fi

ARCH_ARGS="--x64"
if [ "${ARCH_FLAG}" = "arm64" ]; then
  ARCH_ARGS="--arm64"
elif [ "${ARCH_FLAG}" = "universal" ] || [ "${ARCH_FLAG}" = "all" ]; then
  ARCH_ARGS="--x64 --arm64"
fi

echo "2) Packaging standalone macOS Catalina 10.15+ .dmg via electron-builder..."
if [ "$(uname -s)" != "Darwin" ]; then
  echo "Note: Running outside macOS ($(uname -s)). Generating unpacked macOS app directory / verifying config."
  echo "Run this script directly on macOS 10.15+ (or macOS CI runner) to invoke Apple hdiutil and produce the signed .dmg."
fi

npx --yes electron-builder@25.1.8 \
  --config "${ROOT_DIR}/electron-builder.catalina.cjs" \
  --c.electronVersion=32.3.3 \
  --c.mac.minimumSystemVersion=10.15.0 \
  --mac dmg \
  ${ARCH_ARGS}

echo ""
echo "Packaging complete. Check release/macos-catalina/ for your macOS 10.15+ .dmg installer."
