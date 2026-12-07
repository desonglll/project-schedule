#!/usr/bin/env bash
set -euo pipefail

REPO="${PROJECT_SCHEDULE_REPO:-desonglll/project-schedule}"
VERSION="${PROJECT_SCHEDULE_VERSION:-latest}"
INSTALL_DIR="${PROJECT_SCHEDULE_INSTALL_DIR:-$HOME/.local/bin}"
FLAVOR="${PROJECT_SCHEDULE_FLAVOR:-auto}" # auto | jai | bun
BIN_NAME="sch"
TMP_DIR=""

cleanup() {
  if [[ -n "${TMP_DIR:-}" && -d "${TMP_DIR}" ]]; then
    rm -rf "${TMP_DIR}"
  fi
}
trap cleanup EXIT

for arg in "$@"; do
  case "$arg" in
    --jai) FLAVOR="jai" ;;
    --bun | --full) FLAVOR="bun" ;;
    --auto) FLAVOR="auto" ;;
  esac
done

detect_os() {
  case "$(uname -s)" in
    Darwin) echo "darwin" ;;
    Linux) echo "linux" ;;
    *)
      echo "Unsupported OS: $(uname -s). Please download a binary manually from GitHub Releases." >&2
      exit 1
      ;;
  esac
}

detect_arch() {
  case "$(uname -m)" in
    arm64 | aarch64) echo "arm64" ;;
    x86_64 | amd64) echo "x64" ;;
    *)
      echo "Unsupported architecture: $(uname -m)." >&2
      exit 1
      ;;
  esac
}

verify_checksum() {
  local file_path="$1"
  local checksums_path="$2"
  local asset_name="$3"

  local expected
  expected="$(awk -v name="$asset_name" '$2 == name { print $1 }' "$checksums_path")"
  if [[ -z "$expected" ]]; then
    echo "Warning: checksum entry for $asset_name not found; skipping verification." >&2
    return 0
  fi

  local actual
  if command -v sha256sum >/dev/null 2>&1; then
    actual="$(sha256sum "$file_path" | awk '{ print $1 }')"
  elif command -v shasum >/dev/null 2>&1; then
    actual="$(shasum -a 256 "$file_path" | awk '{ print $1 }')"
  else
    echo "Warning: neither sha256sum nor shasum found; skipping verification." >&2
    return 0
  fi

  if [[ "$actual" != "$expected" ]]; then
    echo "Checksum verification failed for $asset_name!" >&2
    echo "  expected: $expected" >&2
    echo "  actual:   $actual" >&2
    exit 1
  fi
}

main() {
  local os arch base_url asset jai_asset bun_asset
  os="$(detect_os)"
  arch="$(detect_arch)"
  jai_asset="${BIN_NAME}-jai-${os}-${arch}"
  bun_asset="${BIN_NAME}-${os}-${arch}"

  if [[ "$VERSION" == "latest" ]]; then
    base_url="https://github.com/${REPO}/releases/latest/download"
  else
    base_url="https://github.com/${REPO}/releases/download/${VERSION}"
  fi

  TMP_DIR="$(mktemp -d)"

  if [[ "$FLAVOR" == "jai" ]]; then
    asset="$jai_asset"
    echo "Downloading ${asset} (native Jai build) from ${base_url}..."
    curl -fsSL "${base_url}/${asset}" -o "${TMP_DIR}/${asset}"
  elif [[ "$FLAVOR" == "bun" ]]; then
    asset="$bun_asset"
    echo "Downloading ${asset} from ${base_url}..."
    curl -fsSL "${base_url}/${asset}" -o "${TMP_DIR}/${asset}"
  else
    # auto: prefer ultra-lightweight native Jai binary if published for this platform, else fallback to Bun binary
    if curl -fsSL "${base_url}/${jai_asset}" -o "${TMP_DIR}/${jai_asset}" 2>/dev/null; then
      asset="$jai_asset"
      echo "Downloaded ${asset} (native lightweight build)."
    else
      asset="$bun_asset"
      echo "Downloading ${asset} from ${base_url}..."
      curl -fsSL "${base_url}/${asset}" -o "${TMP_DIR}/${asset}"
    fi
  fi

  if curl -fsSL "${base_url}/checksums.txt" -o "${TMP_DIR}/checksums.txt" 2>/dev/null; then
    verify_checksum "${TMP_DIR}/${asset}" "${TMP_DIR}/checksums.txt" "$asset"
    echo "SHA256 checksum verified."
  fi

  mkdir -p "$INSTALL_DIR"
  chmod +x "${TMP_DIR}/${asset}"
  mv "${TMP_DIR}/${asset}" "${INSTALL_DIR}/${BIN_NAME}"

  # Also install built Web UI assets (~280 KB) so `sch --daemon --open` serves the full React app from any directory
  local web_dir="${HOME}/.project-schedule/web"
  if curl -fsSL "${base_url}/project-schedule-web.tar.gz" -o "${TMP_DIR}/web.tar.gz" 2>/dev/null; then
    rm -rf "$web_dir"
    mkdir -p "$web_dir"
    tar -xzf "${TMP_DIR}/web.tar.gz" -C "$web_dir"
    echo "Installed Web UI assets to ${web_dir}"
  fi

  echo "Installed ${BIN_NAME} (${asset}) to ${INSTALL_DIR}/${BIN_NAME}"
  "${INSTALL_DIR}/${BIN_NAME}" --version || true
  echo "Quick start: ${BIN_NAME} --daemon --open"

  case ":${PATH}:" in
    *":${INSTALL_DIR}:"*) ;;
    *)
      echo ""
      echo "Add ${INSTALL_DIR} to your PATH to run '${BIN_NAME}' from anywhere:"
      echo "  export PATH=\"${INSTALL_DIR}:\$PATH\""
      ;;
  esac
}

main "$@"
