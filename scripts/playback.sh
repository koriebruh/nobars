#!/bin/sh
set -eu
sh tests/fixture/build.sh
export PORT="${PORT:-3014}"
export BASE_URL="http://localhost:$PORT"
NOBAR_FIXTURE="file://$PWD/tests/fixture/route.mjs" node server.mjs &
service=$!
trap 'kill "$service" 2>/dev/null || true' EXIT
node tests/playback.mjs
node tests/tabs.mjs
