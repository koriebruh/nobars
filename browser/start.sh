#!/bin/sh
set -eu
umask 077
mkdir -p "$XDG_RUNTIME_DIR"
mkdir -p /tmp/.X11-unix
Xvfb :99 -screen 0 1280x720x24 -nolisten tcp >&2 &
sleep 0.15
openbox >/dev/null 2>&1 &
sleep 0.2
socat TCP-LISTEN:18080,bind=127.0.0.1,reuseaddr,fork UNIX-CONNECT:/relay/proxy.sock >&2 &
pulseaudio -n --daemonize=yes --exit-idle-time=-1 --load=module-native-protocol-unix --load="module-null-sink sink_name=watch rate=48000 channels=2" >&2
pacat --playback --rate=48000 --channels=2 --latency-msec=20 --process-time-msec=10 < /dev/zero >&2 &
exec node worker.mjs
