#!/bin/sh
# Runs the full server, shared browser included, on this machine behind a temporary Cloudflare
# tunnel. The hosted site is not redeployed: the host link names this server (&server=...).
#   sh scripts/live.sh        start (or restart) and print where the private host link is
#   sh scripts/live.sh stop   close the tunnel and the server
# Needs: cloudflared (in .tools/ or PATH) and the shared browser's Firefox (npm run browser).
set -eu
cd "$(dirname "$0")/.."
config="$HOME/.config/nobars"
port=${NOBAR_PORT:-3100}
site=${NOBAR_SITE:-https://nobars.jamalkya.lol}
mkdir -p "$config"
chmod 700 "$config"

stop() {
  for name in server tunnel; do
    # only kill the process we started, not whatever reused its number
    if [ -f "$config/$name.pid" ] && grep -qsE 'cloudflared|server\.mjs' "/proc/$(cat "$config/$name.pid")/cmdline"; then
      kill "$(cat "$config/$name.pid")"
    fi
    rm -f "$config/$name.pid"
  done
}
stop
if [ "${1:-}" = stop ]; then
  rm -f "$config/host-key" "$config/link.txt"
  exit 0
fi

cloudflared=.tools/cloudflared/cloudflared
[ -x "$cloudflared" ] || cloudflared=cloudflared
# a new key every time, so an old link is worth nothing
(umask 077 && openssl rand -hex 32 >"$config/host-key")

rm -f "$config/tunnel.log" "$config/server.log"
nohup "$cloudflared" tunnel --no-autoupdate --url "http://127.0.0.1:$port" >"$config/tunnel.log" 2>&1 &
echo $! >"$config/tunnel.pid"
tunnel=
for _ in $(seq 1 60); do
  tunnel=$(grep -aoE 'https://[a-z0-9-]+\.trycloudflare\.com' "$config/tunnel.log" | grep -v '//api\.' | head -n1 || true)
  [ -n "$tunnel" ] && break
  sleep 1
done
[ -n "$tunnel" ] || { echo "Tunnel gagal, lihat $config/tunnel.log" >&2; stop; exit 1; }

NOBAR_PUBLIC_ORIGIN="$tunnel" NOBAR_WEB_ORIGIN="$site" NOBAR_HOST_KEY="$(cat "$config/host-key")" \
  NOBAR_BROWSER=enabled PORT=$port nohup node server.mjs >"$config/server.log" 2>&1 &
echo $! >"$config/server.pid"
sleep 2
kill -0 "$(cat "$config/server.pid")" 2>/dev/null || { echo "Server gagal, lihat $config/server.log" >&2; stop; exit 1; }

name=${tunnel#https://}
(umask 077 && printf '%s/#host=%s&server=%s\n' "$site" "$(cat "$config/host-key")" "${name%%.*}" >"$config/link.txt")
echo "Situs      : $site"
echo "Link host  : cat $config/link.txt   (rahasia, jangan dibagikan; bagikan link dari tombol Undang)"
echo "Matikan    : sh scripts/live.sh stop"
