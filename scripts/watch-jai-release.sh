#!/usr/bin/env bash
set -euo pipefail

# Automatically checks the latest GitHub Release for this repository and,
# if `sch-jai-<os>-<arch>` is missing, checks out the exact release tag in an
# isolated temporary git worktree (never touching your working tree), builds
# the native Jai CLI, runs the 12/12 conformance suite, updates checksums.txt,
# and uploads both assets to the GitHub Release.
#
# Usage:
#   ./scripts/watch-jai-release.sh              # Check latest release once
#   ./scripts/watch-jai-release.sh --tag v1.10.1 # Build & upload a specific tag
#   ./scripts/watch-jai-release.sh --wait       # Poll up to 4m for a newly pushed release

export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$HOME/Developer/jai/bin:$HOME/.bun/bin:${PATH:-}"

REPO="${PROJECT_SCHEDULE_REPO:-desonglll/project-schedule}"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_DIR="$HOME/.project-schedule"
LOCK_DIR="${DATA_DIR}/jai-release-watcher.lock"
LOG_FILE="${DATA_DIR}/jai-release-watcher.log"
SYNC_LOCAL_BIN="${SYNC_LOCAL_BIN:-1}"

EXPLICIT_TAG=""
WAIT_MODE=0
WAIT_TIMEOUT_SECS="${JAI_RELEASE_WAIT_TIMEOUT:-240}"
WAIT_INTERVAL_SECS=15

while [[ $# -gt 0 ]]; do
  case "$1" in
    --tag)
      EXPLICIT_TAG="${2:-}"
      shift 2
      ;;
    --wait)
      WAIT_MODE=1
      shift
      ;;
    *)
      EXPLICIT_TAG="$1"
      shift
      ;;
  esac
done

mkdir -p "$DATA_DIR"

log() {
  printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"
}

# Rotate log if > 512 KB
if [[ -f "$LOG_FILE" ]] && [[ "$(wc -c < "$LOG_FILE")" -gt 524288 ]]; then
  tail -n 300 "$LOG_FILE" > "${LOG_FILE}.tmp" && mv "${LOG_FILE}.tmp" "$LOG_FILE"
fi

# Exit cleanly if repo volume is currently unmounted
if [[ ! -d "${ROOT_DIR}/.git" ]]; then
  log "Repo directory not available (${ROOT_DIR}); skipping."
  exit 0
fi

case "$(uname -s)" in
  Darwin) OS_NAME="darwin"; DEFAULT_JAI="jai-macos" ;;
  Linux)  OS_NAME="linux";  DEFAULT_JAI="jai-linux" ;;
  *)
    log "Unsupported host OS: $(uname -s)"
    exit 1
    ;;
esac

case "$(uname -m)" in
  arm64 | aarch64) ARCH_NAME="arm64" ;;
  x86_64 | amd64)  ARCH_NAME="x64" ;;
  *)
    log "Unsupported host arch: $(uname -m)"
    exit 1
    ;;
esac

ASSET_NAME="sch-jai-${OS_NAME}-${ARCH_NAME}"

JAI_BIN="${JAI_COMPILER:-}"
if [[ -z "$JAI_BIN" ]]; then
  if command -v "$DEFAULT_JAI" >/dev/null 2>&1; then
    JAI_BIN="$(command -v "$DEFAULT_JAI")"
  elif [[ -x "$HOME/Developer/jai/bin/$DEFAULT_JAI" ]]; then
    JAI_BIN="$HOME/Developer/jai/bin/$DEFAULT_JAI"
  else
    log "Jai compiler ($DEFAULT_JAI) not found; skipping."
    exit 0
  fi
fi

if ! command -v gh >/dev/null 2>&1 || ! command -v node >/dev/null 2>&1; then
  log "Missing gh or node in PATH; skipping."
  exit 0
fi

# Single-instance atomic mkdir lock with stale-PID recovery
acquire_lock() {
  if mkdir "$LOCK_DIR" 2>/dev/null; then
    echo "$$" > "${LOCK_DIR}/pid"
    return 0
  fi
  if [[ -f "${LOCK_DIR}/pid" ]]; then
    local old_pid
    old_pid="$(cat "${LOCK_DIR}/pid" 2>/dev/null || true)"
    if [[ -n "$old_pid" ]] && ! kill -0 "$old_pid" 2>/dev/null; then
      rm -rf "$LOCK_DIR"
      if mkdir "$LOCK_DIR" 2>/dev/null; then
        echo "$$" > "${LOCK_DIR}/pid"
        return 0
      fi
    fi
  fi
  return 1
}

if ! acquire_lock; then
  log "Another watcher instance is already running; skipping."
  exit 0
fi

TMP_WORKTREE=""
TMP_STAGE=""
cleanup() {
  if [[ -n "$TMP_WORKTREE" && -d "$TMP_WORKTREE" ]]; then
    git -C "$ROOT_DIR" worktree remove --force "$TMP_WORKTREE" >/dev/null 2>&1 || rm -rf "$TMP_WORKTREE"
  fi
  if [[ -n "$TMP_STAGE" && -d "$TMP_STAGE" ]]; then
    rm -rf "$TMP_STAGE"
  fi
  rm -rf "$LOCK_DIR"
}
trap cleanup EXIT

# Query release metadata and print: "<tag>\t<isDraft>\t<hasAsset>"
inspect_release() {
  local target_tag="$1"
  local json=""
  if [[ -n "$target_tag" ]]; then
    json="$(gh release view "$target_tag" --repo "$REPO" --json tagName,isDraft,assets 2>/dev/null || true)"
  else
    json="$(gh release view --repo "$REPO" --json tagName,isDraft,assets 2>/dev/null || true)"
  fi
  if [[ -z "$json" ]]; then
    return 1
  fi
  ASSET_NAME="$ASSET_NAME" node -e '
    const d = JSON.parse(require("fs").readFileSync(0, "utf8"));
    const asset = process.env.ASSET_NAME;
    const has = Array.isArray(d.assets) && d.assets.some((a) => a && a.name === asset);
    console.log(`${d.tagName || ""}\t${d.isDraft ? "true" : "false"}\t${has ? "true" : "false"}`);
  ' <<< "$json"
}

build_and_upload_tag() {
  local tag="$1"
  log "Preparing ${ASSET_NAME} for release ${tag}..."

  git -C "$ROOT_DIR" fetch origin --tags --quiet
  if ! git -C "$ROOT_DIR" rev-parse "${tag}^{commit}" >/dev/null 2>&1; then
    log "Git tag ${tag} not found locally even after fetch; aborting."
    return 1
  fi

  TMP_WORKTREE="$(mktemp -d "/tmp/sch-jai-wt-${tag}-XXXXXX")"
  TMP_STAGE="$(mktemp -d "/tmp/sch-jai-stage-${tag}-XXXXXX")"
  git -C "$ROOT_DIR" worktree add --detach --quiet "$TMP_WORKTREE" "$tag"

  log "Compiling ${ASSET_NAME} from ${tag} using ${JAI_BIN}..."
  (
    cd "${TMP_WORKTREE}/cli/jai"
    "$JAI_BIN" build.jai - release "out=${ASSET_NAME}" "dir=${TMP_STAGE}"
  )

  local out_bin="${TMP_STAGE}/${ASSET_NAME}"
  if [[ ! -x "$out_bin" ]]; then
    log "Build did not produce executable ${out_bin}"
    return 1
  fi

  log "Running CLI conformance suite (12/12)..."
  node "${TMP_WORKTREE}/spec/conformance.mjs" "$out_bin"

  local sha256=""
  if command -v sha256sum >/dev/null 2>&1; then
    sha256="$(sha256sum "$out_bin" | awk '{ print $1 }')"
  else
    sha256="$(shasum -a 256 "$out_bin" | awk '{ print $1 }')"
  fi

  local checksums_file="${TMP_STAGE}/checksums.txt"
  if gh release download "$tag" --repo "$REPO" --pattern "checksums.txt" --dir "$TMP_STAGE" 2>/dev/null; then
    awk -v name="$ASSET_NAME" '$2 != name' "$checksums_file" > "${checksums_file}.filtered"
    mv "${checksums_file}.filtered" "$checksums_file"
  else
    : > "$checksums_file"
  fi
  printf "%s  %s\n" "$sha256" "$ASSET_NAME" >> "$checksums_file"

  log "Uploading ${ASSET_NAME} (${sha256:0:12}...) and updated checksums.txt to ${REPO}@${tag}..."
  gh release upload "$tag" "$out_bin" "$checksums_file" --repo "$REPO" --clobber

  # Keep local ~/.local/bin/sch synced (using fresh inode to preserve macOS arm64 ad-hoc signing)
  if [[ "$SYNC_LOCAL_BIN" == "1" && -d "$HOME/.local/bin" ]]; then
    rm -f "$HOME/.local/bin/sch"
    cp "$out_bin" "$HOME/.local/bin/sch"
    chmod 0755 "$HOME/.local/bin/sch"
    log "Updated local ~/.local/bin/sch to ${tag}"
  fi

  log "Done! Published ${ASSET_NAME} to https://github.com/${REPO}/releases/tag/${tag}"
}

if [[ "$WAIT_MODE" == "1" ]]; then
  # Wait for GitHub Actions to publish a release lacking ASSET_NAME (up to WAIT_TIMEOUT_SECS)
  deadline=$(( $(date +%s) + WAIT_TIMEOUT_SECS ))
  log "Wait mode started (up to ${WAIT_TIMEOUT_SECS}s) for new release on ${REPO}..."
  # Give GitHub Actions a short head start after git push
  sleep 20
  while [[ "$(date +%s)" -lt "$deadline" ]]; do
    if info="$(inspect_release "$EXPLICIT_TAG")"; then
      IFS=$'\t' read -r rel_tag is_draft has_asset <<< "$info"
      if [[ -n "$rel_tag" && "$is_draft" == "false" && "$has_asset" == "false" ]]; then
        build_and_upload_tag "$rel_tag"
        exit 0
      fi
    fi
    sleep "$WAIT_INTERVAL_SECS"
  done
  log "Wait window ended; latest release already has ${ASSET_NAME} or is still building (LaunchAgent will catch it)."
  exit 0
fi

info="$(inspect_release "$EXPLICIT_TAG" || true)"
if [[ -z "$info" ]]; then
  log "Could not fetch release info from ${REPO} (offline or no releases yet)."
  exit 0
fi

IFS=$'\t' read -r rel_tag is_draft has_asset <<< "$info"
if [[ -z "$rel_tag" ]]; then
  exit 0
fi
if [[ "$is_draft" == "true" ]]; then
  log "Release ${rel_tag} is still a draft; skipping."
  exit 0
fi
if [[ "$has_asset" == "true" && -z "$EXPLICIT_TAG" ]]; then
  exit 0
fi

build_and_upload_tag "$rel_tag"
