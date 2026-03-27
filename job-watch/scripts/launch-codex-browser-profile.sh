#!/usr/bin/env bash
set -euo pipefail

if [[ "${OSTYPE:-}" != darwin* ]]; then
  echo "This launcher currently supports macOS only." >&2
  exit 1
fi

PROFILE_ROOT="${CODEX_BROWSER_PROFILE_ROOT:-$HOME/.codex/browser-profiles/job-watch-manual}"
REMOTE_DEBUG_PORT="${CODEX_BROWSER_REMOTE_DEBUG_PORT:-9222}"
START_URL="${CODEX_BROWSER_START_URL:-https://www.linkedin.com/jobs/search/?keywords=frontend%20engineer&location=United%20States}"
CHROME_APP="${CODEX_BROWSER_APP_NAME:-Google Chrome}"

mkdir -p "$PROFILE_ROOT"

echo "Launching dedicated Codex browser profile"
echo "  profile root: $PROFILE_ROOT"
echo "  remote debug: http://127.0.0.1:$REMOTE_DEBUG_PORT"
echo "  start url:    $START_URL"
echo
echo "This is a separate Chrome user-data directory for manual job-watch enrichment."
echo "Sign into LinkedIn in this browser profile, not in repo files or env vars."
echo

open -na "$CHROME_APP" --args \
  --user-data-dir="$PROFILE_ROOT" \
  --remote-debugging-port="$REMOTE_DEBUG_PORT" \
  --new-window \
  "$START_URL"

cat <<EOF

Next steps:
1. In the newly opened Chrome window, complete the LinkedIn sign-in flow once.
2. Keep that dedicated browser window open during manual job-watch enrichment runs.
3. In Codex, use the Chrome DevTools connection that targets localhost:$REMOTE_DEBUG_PORT
   or the dedicated Codex job-watch browser instance, depending on how your DevTools setup exposes it.
4. Then run the manual browser-assisted job-watch enrichment prompt.

Security notes:
- Chrome stores the LinkedIn session inside $PROFILE_ROOT.
- Do not copy LinkedIn cookies, passwords, or tokens into this repo, env files, or prompts.
- If you want to reset the session later, quit that Chrome instance and delete $PROFILE_ROOT.
EOF
