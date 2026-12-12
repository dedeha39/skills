#!/usr/bin/env sh
# Starts the live usage dashboard in the background (if needed) and opens it.
#   ./usage-live.sh [--port N] [other usage-live.mjs flags]
set -eu
DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PORT=3847
prev=""
for a in "$@"; do
  if [ "$prev" = "--port" ]; then PORT="$a"; fi
  prev="$a"
done
URL="http://127.0.0.1:$PORT/"
LOG="${TMPDIR:-/tmp}/usage-live.log"
up() { curl -fsS -m 1 "${URL}api/health" >/dev/null 2>&1; }
if ! up; then
  if [ "$prev" != "--port" ] && ! printf '%s\n' "$@" | grep -qx -- '--port'; then set -- --port "$PORT" "$@"; fi
  nohup node "$DIR/usage-live.mjs" "$@" >"$LOG" 2>&1 &
  i=0
  while [ $i -lt 40 ] && ! up; do sleep 0.25; i=$((i + 1)); done
fi
if command -v open >/dev/null 2>&1; then open "$URL" >/dev/null 2>&1 || true
elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL" >/dev/null 2>&1 || true
fi
echo "$URL  (log: $LOG)"
