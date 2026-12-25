#!/bin/sh
set -eu
ffmpeg -hide_banner -loglevel error -y -f lavfi -i testsrc2=size=1280x720:rate=60 -f lavfi -i sine=frequency=660 -t 8 -threads 2 -c:v libvpx -deadline realtime -cpu-used 8 -b:v 3000k -c:a libopus tests/fixture/sample.webm
docker build -t nobar-gecko:test tests/fixture
