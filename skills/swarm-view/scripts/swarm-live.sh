#!/usr/bin/env sh
# Swarm view launcher (macOS / Linux). Starts the server in the background if it is not running yet,
# then opens the browser. Extra arguments go to swarm-live.mjs (e.g. --demo, --projects-dir DIR).
# Port: SWARM_PORT (default 3848). Logs: ${TMPDIR:-/tmp}/swarm-live.log
set -eu
PORT="${SWARM_PORT:-3848}"
DIR="$(cd "$(dirname "$0")" && pwd)"
URL="http://127.0.0.1:${PORT}/"
LOG="${TMPDIR:-/tmp}/swarm-live.log"
command -v node >/dev/null 2>&1 || { echo "Node.js 18+ is required: https://nodejs.org" >&2; exit 1; }
up() {
  if command -v curl >/dev/null 2>&1; then curl -fsS -m 1 "${URL}api/health" >/dev/null 2>&1
  else node -e "require('http').get('${URL}api/health',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"; fi
}
if ! up; then
  nohup node "$DIR/swarm-live.mjs" --port "$PORT" "$@" >"$LOG" 2>&1 &
  i=0
  until up; do
    i=$((i + 1))
    if [ "$i" -gt 20 ]; then echo "Swarm view did not start; see $LOG" >&2; exit 1; fi
    sleep 0.5
  done
fi
echo "Swarm view: $URL"
if command -v open >/dev/null 2>&1 && [ "$(uname)" = "Darwin" ]; then open "$URL"
elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL" >/dev/null 2>&1 || true
fi
