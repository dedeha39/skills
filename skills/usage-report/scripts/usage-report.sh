#!/usr/bin/env sh
# Builds the static usage report and opens it. Extra flags are passed through.
DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec node "$DIR/usage-report.mjs" --open "$@"
