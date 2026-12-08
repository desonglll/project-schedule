#!/usr/bin/env bash
set -euo pipefail

# Installs (or manages) the macOS LaunchAgent + Git pre-push hook so every new
# GitHub Release automatically gets `sch-jai-darwin-arm64` compiled on this Mac
# and uploaded together with updated `checksums.txt`.
#
# Usage:
#   ./scripts/install-jai-release-agent.sh             # Install & start agent + git hook
#   ./scripts/install-jai-release-agent.sh --status    # Show agent & hook status
#   ./scripts/install-jai-release-agent.sh --uninstall # Remove LaunchAgent & hook

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LABEL="com.project-schedule.jai-release-watcher"
PLIST_PATH="$HOME/Library/LaunchAgents/${LABEL}.plist"
LOG_FILE="$HOME/.project-schedule/jai-release-watcher.log"
WATCHER_SCRIPT="${ROOT_DIR}/scripts/watch-jai-release.sh"
HOOK_PATH="${ROOT_DIR}/.git/hooks/pre-push"
HOOK_MARKER="# project-schedule-jai-release-watcher"
UID_NUM="$(id -u)"

MODE="${1:-install}"

if [[ "$MODE" == "--status" ]]; then
  if launchctl print "gui/${UID_NUM}/${LABEL}" >/dev/null 2>&1; then
    echo "LaunchAgent: loaded (${LABEL})"
  else
    echo "LaunchAgent: not loaded (${LABEL})"
  fi
  echo "Plist:       ${PLIST_PATH}"
  echo "Log file:    ${LOG_FILE}"
  if [[ -f "$HOOK_PATH" ]] && grep -q "$HOOK_MARKER" "$HOOK_PATH"; then
    echo "Git hook:    installed (${HOOK_PATH})"
  else
    echo "Git hook:    not installed"
  fi
  if [[ -f "$LOG_FILE" ]]; then
    echo "--- Recent watcher logs ---"
    tail -n 10 "$LOG_FILE"
  fi
  exit 0
fi

if [[ "$MODE" == "--uninstall" ]]; then
  launchctl bootout "gui/${UID_NUM}" "$PLIST_PATH" 2>/dev/null || true
  rm -f "$PLIST_PATH"
  if [[ -f "$HOOK_PATH" ]] && grep -q "$HOOK_MARKER" "$HOOK_PATH"; then
    rm -f "$HOOK_PATH"
  fi
  echo "Uninstalled ${LABEL} and git pre-push hook."
  exit 0
fi

chmod +x "$WATCHER_SCRIPT" "${ROOT_DIR}/scripts/release-jai.sh"
mkdir -p "$HOME/Library/LaunchAgents" "$HOME/.project-schedule"

cat > "$PLIST_PATH" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>${WATCHER_SCRIPT}</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${ROOT_DIR}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>HOME</key>
    <string>${HOME}</string>
    <key>PATH</key>
    <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:${HOME}/Developer/jai/bin:${HOME}/.bun/bin</string>
  </dict>
  <key>StartInterval</key>
  <integer>120</integer>
  <key>RunAtLoad</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${LOG_FILE}</string>
  <key>StandardErrorPath</key>
  <string>${LOG_FILE}</string>
</dict>
</plist>
PLIST

launchctl bootout "gui/${UID_NUM}" "$PLIST_PATH" 2>/dev/null || true
launchctl bootstrap "gui/${UID_NUM}" "$PLIST_PATH"

# Install non-blocking git pre-push hook so pushing main kicks off --wait immediately
if [[ -d "${ROOT_DIR}/.git/hooks" ]]; then
  if [[ ! -f "$HOOK_PATH" ]] || grep -q "$HOOK_MARKER" "$HOOK_PATH"; then
    cat > "$HOOK_PATH" <<HOOK
#!/usr/bin/env bash
${HOOK_MARKER}
# Non-blocking: when pushing main or a v* tag, spawn background watcher to upload Jai binary once GitHub Release appears.
SHOULD_WATCH=0
while read -r local_ref local_sha remote_ref remote_sha; do
  case "\$remote_ref" in
    refs/heads/main|refs/tags/v*)
      SHOULD_WATCH=1
      ;;
  esac
done
if [[ "\$SHOULD_WATCH" == "1" && -x "${WATCHER_SCRIPT}" ]]; then
  nohup /bin/bash "${WATCHER_SCRIPT}" --wait >> "${LOG_FILE}" 2>&1 </dev/null &
fi
exit 0
HOOK
    chmod +x "$HOOK_PATH"
  fi
fi

echo "Installed & started ${LABEL} (checks every 120s + instant trigger on git push main)."
echo "Plist: ${PLIST_PATH}"
echo "Log:   ${LOG_FILE}"
