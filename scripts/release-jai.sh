#!/usr/bin/env bash
set -euo pipefail

# Build the native Jai CLI on this machine, verify it against spec/conformance.mjs,
# and upload it (+ updated checksums.txt) to the specified GitHub Release.
#
# Usage:
#   ./scripts/release-jai.sh [tag]
# Example:
#   ./scripts/release-jai.sh v1.0.0

REPO="${PROJECT_SCHEDULE_REPO:-desonglll/project-schedule}"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

TAG="${1:-}"
if [[ -z "$TAG" ]]; then
  TAG="$(git -C "$ROOT_DIR" describe --tags --abbrev=0 2>/dev/null || true)"
fi
if [[ -z "$TAG" ]]; then
  echo "Usage: $0 <release-tag>  (e.g. v1.0.0)" >&2
  exit 1
fi

case "$(uname -s)" in
  Darwin) OS_NAME="darwin"; DEFAULT_JAI="jai-macos" ;;
  Linux)  OS_NAME="linux";  DEFAULT_JAI="jai-linux" ;;
  *)
    echo "Unsupported host OS: $(uname -s)" >&2
    exit 1
    ;;
esac

case "$(uname -m)" in
  arm64 | aarch64) ARCH_NAME="arm64" ;;
  x86_64 | amd64)  ARCH_NAME="x64" ;;
  *)
    echo "Unsupported host arch: $(uname -m)" >&2
    exit 1
    ;;
esac

JAI_BIN="${JAI_COMPILER:-}"
if [[ -z "$JAI_BIN" ]]; then
  if command -v "$DEFAULT_JAI" >/dev/null 2>&1; then
    JAI_BIN="$(command -v "$DEFAULT_JAI")"
  elif [[ -x "$HOME/Developer/jai/bin/$DEFAULT_JAI" ]]; then
    JAI_BIN="$HOME/Developer/jai/bin/$DEFAULT_JAI"
  else
    echo "Jai compiler ($DEFAULT_JAI) not found in PATH or ~/Developer/jai/bin." >&2
    exit 1
  fi
fi

ASSET_NAME="sch-jai-${OS_NAME}-${ARCH_NAME}"
OUT_BIN="${ROOT_DIR}/dist-cli/${ASSET_NAME}"

echo "==> Building ${ASSET_NAME} with ${JAI_BIN}..."
(
  cd "${ROOT_DIR}/cli/jai"
  "$JAI_BIN" build.jai - release "out=${ASSET_NAME}"
)
rm -f "${ROOT_DIR}/dist-cli/sch-jai"
cp "$OUT_BIN" "${ROOT_DIR}/dist-cli/sch-jai"
chmod 0755 "${ROOT_DIR}/dist-cli/sch-jai"
ls -lh "$OUT_BIN"

echo "==> Running cross-implementation conformance suite..."
node "${ROOT_DIR}/spec/conformance.mjs" "$OUT_BIN"

if command -v sha256sum >/dev/null 2>&1; then
  SHA256="$(sha256sum "$OUT_BIN" | awk '{ print $1 }')"
else
  SHA256="$(shasum -a 256 "$OUT_BIN" | awk '{ print $1 }')"
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
CHECKSUMS_FILE="${TMP_DIR}/checksums.txt"

echo "==> Fetching existing checksums.txt from release ${TAG}..."
if gh release download "$TAG" --repo "$REPO" --pattern "checksums.txt" --dir "$TMP_DIR" 2>/dev/null; then
  awk -v name="$ASSET_NAME" '$2 != name' "$CHECKSUMS_FILE" > "${CHECKSUMS_FILE}.filtered"
  mv "${CHECKSUMS_FILE}.filtered" "$CHECKSUMS_FILE"
else
  : > "$CHECKSUMS_FILE"
fi
printf "%s  %s\n" "$SHA256" "$ASSET_NAME" >> "$CHECKSUMS_FILE"

echo "==> Uploading ${ASSET_NAME} and updated checksums.txt to ${REPO}@${TAG}..."
gh release upload "$TAG" "$OUT_BIN" "$CHECKSUMS_FILE" --repo "$REPO" --clobber

echo "==> Done! Uploaded ${ASSET_NAME} (${SHA256:0:12}...) to https://github.com/${REPO}/releases/tag/${TAG}"
