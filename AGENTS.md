# Nobar's

Watch-together rooms for up to 4 people: shared Firefox (headless, on the server computer), direct YouTube/file player,
screen share, WebRTC camera and mic, chat, camera backgrounds and a photo booth. User-facing text
is Indonesian; code and comments are English. `README.md` is the human guide.

## Commands

```sh
npm ci
npm run browser        # install the Firefox of the shared browser (about 100 MB, once)
npm run build          # bundles app.js and public/vision/*
node server.mjs        # http://localhost:3000, localhost only unless public mode
npm test               # unit and protocol tests, then test.mjs, which needs the server on port 3000
npm run selfhost       # single-file app dist/nobars (run `npm run build` first)
```

Browser tests need the server on port 3000: `npm run test:{alone,e2e,effects,booth,decorate,lobby,server,games,group,layout,share,devices,youtube,browser,crossbrowser,people,sound,mobile,memories}`.
These need nothing running: `test:capture` and `test:playback` (the shared browser), `test:demo` (the Cloudflare server), `test:feedback`,
`test:locked` (controls crossed out because the server lacks them or its admin switched them off) and `test:pipe`
(the way in through the Worker, with its own `wrangler dev`).

## Map

- `rooms.mjs` rooms, roles, message validation (used by both servers). `server.mjs` static files and
  shared browser on your own machine. `cloudflare/worker.js` (+ `wrangler.toml`) free demo server
  without the shared browser, with `public/admin.*` as its admin page at `/admin`
  (`redirects` and `rewrites` in `vercel.json`, which `server.mjs` follows too). Its settings and their bounds are
  `numbers` and `switches` in the worker: a new one also needs an input with that id in `admin.html`. `browser/` shared Firefox
  through playwright-core: `session.mjs` lifecycle, `worker.mjs` drives it in a process of its own,
  `capture.js` in Firefox's privileged code takes and encodes the picture (the sound is taken in the page), `firefox.mjs` installs
  it and copies `capture.js` into its start script (run `npm run browser` after changing that file), `relay.mjs` its proxy (public HTTPS only), `client.js` UI. There is no container: Firefox's sandbox, a fresh
  profile, the relay and the refusal of microphone, camera and screen are what holds a page back. Do not weaken any of them.
- `api/room.js` Vercel function, the second way into a room for visitors whose internet blocks the room server's address
  (`connect()` in `app.js` switches to it). It only passes messages on; `RELAY_KEY`, the same in Vercel and the Worker, keeps
  the limits per visitor. The free plan ends a connection after 5 minutes.
- `lobby.js` + `public/home.css` home page: name, links (`#<key>&at=&server=`), scheduled rooms (kept in the host's
  localStorage only). `app.js` room UI, `rtc.js` calls, `devices.js` device menus, `looks.js` picker for filters, add-ons and backgrounds, `volume.js` per-friend volume, `booth.js` photo booth
  (`scenes.js` shared backgrounds and the list of face add-ons, also the server's allowlist), `effects.js` + `effects-worker.js` camera backgrounds, `filters.js` colour filters,
  `affection.js` floating chat reactions and "Kirim sayang", `memories.js` album of booth cards (IndexedDB), `anniversary.js` day
  counter, `dates.js` date ideas, all three on the visitor's device only,
  `stickers.js` + `face-worker.js` face add-ons (`public/vision/sticker-<id>.webp`, 1000 x 1120, and `-thumb.webp` for the picker). `sync/` Rust to `public/sync.wasm`.
- `feedback.js` "Kasih masukan": the dialog and the check of what it sends, also used by the Worker (`POST /feedback`); the list is on the admin page.
- `scripts/strips.mjs` makes the photo strips of the home page (`public/home/strip-*`, `foto-*`) from pictures and booth frames; run it
  by hand (needs ImageMagick) and commit the result.
- `games.js` + `public/games.css` "Main bareng" panel, `referee.mjs` its rules and message validation on the server, `questions.js`
  the cards (server only, sent as text; so deploy the Worker after changing them). "Tebak gambar": `sketchpad.js` the sheet on the page,
  `sketch.js` drawing format and limits for both sides (its numbers decide the messages per game, see `tests/quota.mjs`).
- `decorate.js` + `public/decorate.css` "Hias foto", the editor for a finished booth card, bundled apart and loaded on its first use;
  `stamps.js` its stickers (files under `public/`, parts of the face add-ons, or SVG text).
- `public/booth/` frames: `layout.json` plus either `bg`/`fg` SVG per theme and photo count, or (`"art": true`)
  one WebP with transparent holes over the photos and its `-thumb.webp`.
  The server reads `layout.json` at startup, so restart after adding a theme. The Cloudflare demo bundles
  it, so deploy the Worker and the frontend too.
- `selfhost/` single-file app for Linux and Windows (tried on both by `.github/workflows/app.yml`): `server.mjs`, `public/` and a Cloudflare quick tunnel; it downloads
  Firefox and cloudflared into `~/.cache/nobars`. `status.mjs` is `./nobars --status` and `--stop`
  (never put the host key or a host link in its note). `public/server.*` is its download page at `/server`, with
  the download address (also in both READMEs) and the version and size of the build.
  `cloudflared.mjs` opens the internet link; when Cloudflare gives it no address, `pipe.mjs` goes through the Worker
  (`pipe` there, message format in the root's `pipe.mjs`, links with `&server=<name>.nobar`).
  `build.mjs` patches `server.mjs` by exact text and fails if that text changes.

## Rules

- Generated, never edit or commit: `public/app.js`, `public/booth/decorate.js`, `public/vision/{effects,worker,face}.js`,
  `public/vision/vision_wasm_internal.*`.
- Every client message is validated in `rooms.mjs` (shared browser commands in `browser/session.mjs`, games in `referee.mjs`).
  Keep it that way for new message types.
- The demo server must stay under Cloudflare's free daily quotas (`tests/quota.mjs`): count the requests
  and storage writes of anything you add there.
- Everything in the repository is named in English: files, folders, branches, ids, CSS classes, message types, storage keys.
  Indonesian is only for the text people read on the screen. (`nobar-kenangan`, the album's database, keeps its name: people have cards in it.)
- Keep it light: no framework, few dependencies, no Chromium for the shared browser.
- Test what you change in a real browser before reporting it done. Run tests headless, with
  `env -u WAYLAND_DISPLAY`, so no window or screen picker opens on the owner's desktop.
- Photo booth art is original. No real group names, logos, or likenesses.
- Deploying, opening a tunnel and publishing need the owner's explicit OK.

## Deploy

Vercel serves `public/` only and needs `NOBAR_WS_ORIGIN=wss://...` at build time. The room server
and Firefox run on a Linux machine with `NOBAR_PUBLIC_ORIGIN` and `NOBAR_HOST_KEY` (64 hex, never
committed), plus `NOBAR_BROWSER=enabled` for the shared browser. Steps are in `README.md`.
`sh scripts/live.sh` does it with a temporary Cloudflare tunnel and a `&server=` host link, without
redeploying the site; `sh scripts/live.sh stop` closes it.

The site's default server is the Cloudflare demo: `npx wrangler@4 deploy` (first `npx wrangler@4 login`,
and once `npx wrangler@4 secret put ADMIN_KEY`); Vercel then needs
`NOBAR_WS_ORIGIN=wss://nobars.koriebruh.workers.dev` and `NOBAR_OPEN=1`.
