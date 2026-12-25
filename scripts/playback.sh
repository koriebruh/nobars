#!/bin/sh
set -eu
sh tests/fixture/build.sh
PORT=3014 NOBAR_FIXTURE=1 node server.mjs &
service=$!
trap 'kill "$service" 2>/dev/null || true' EXIT
node tests/playback.mjs
node tests/tabs.mjs
