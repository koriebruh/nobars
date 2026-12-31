# 🍿 Nobar’s

![Node.js 22](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)
![Firefox](https://img.shields.io/badge/shared_browser-Firefox-FF7139?logo=firefoxbrowser&logoColor=white)
![WebRTC](https://img.shields.io/badge/camera_%26_mic-WebRTC-333333?logo=webrtc&logoColor=white)
![Vercel](https://img.shields.io/badge/frontend-Vercel-000000?logo=vercel&logoColor=white)
![Up to 4 people](https://img.shields.io/badge/room-max_4_people-8A63D2)

Watch-together rooms you join with a link. One shared browser, plus video calls, chat and a photo booth. Friends **install nothing**; they just open the invitation link. The app's interface is in Indonesian, so button names below appear as shown on screen.

**Contents:** [Run your own server](#-run-your-own-server) · [Features](#-features) · [Architecture](#-architecture) · [Using the room](#-using-the-room) · [Performance and limits](#-performance-and-limits) · [Hosting](#%EF%B8%8F-hosting) · [Hosting a watch party](#-hosting-a-watch-party) · [Development](#%EF%B8%8F-development)

## 📥 Run your own server

For Windows 10/11 and Linux, both 64-bit (x86_64). One ready-made file: no Node.js and no source code needed. Friends who only join need nothing at all, just the link. There is no macOS version yet.

The first start downloads Firefox for the shared browser (about 100 MB, once) and takes a few minutes. Later starts skip this.

On Windows, download and unpack [nobars-windows-x64.zip](https://github.com/koriebruh/nobars/releases/latest/download/nobars-windows-x64.zip) and double-click `nobars`, or use PowerShell:

```powershell
curl.exe -fLO https://github.com/koriebruh/nobars/releases/latest/download/nobars-windows-x64.zip; tar -xf nobars-windows-x64.zip
.\nobars              # run
.\nobars --status     # is it running?
.\nobars --stop       # stop
```

Windows may warn about an unknown publisher, because the app is not signed: **More info**, then **Run anyway**.

On Linux:

**1. Download**

```sh
curl -fL https://github.com/koriebruh/nobars/releases/latest/download/nobars-linux-x64.tar.gz | tar xz
```

**2. Run**

```sh
./nobars
```

It prints a host link. 🔒 Keep that link secret: open it yourself, click **Buat ruang** (Create room), and send friends only the link from **Undang teman** (Invite friends).

**3. Check that it is running**, from another terminal in the same folder

```sh
./nobars --status
```

**4. Stop**

```sh
./nobars --stop            # or press Ctrl+C in its terminal
```

Running in the background, options and common problems are in [selfhost/README.md](selfhost/README.md), and in Indonesian on the site at `/server`.

## ✨ Features

| | Feature | In short |
|---|---|---|
| 🌐 | Shared browser | A separate Firefox on the server computer, its picture and sound sent to everyone |
| ▶️ | Direct player | YouTube and MP4/WebM files with synchronised playback |
| 🖥️ | Screen sharing | Your own screen or tab |
| 📹 | Video call and chat | Camera, microphone, messages |
| 🪄 | Camera backgrounds | Blur, colour, green screen, scenery, your own picture |
| 📸 | Photo booth | Fun frames, one shot at a time, download as PNG or GIF |
| 💞 | For two | Reactions that float over everyone's screen, **Kirim sayang** (a hug, a kiss, a heart you hold together), a day counter, date ideas |
| 🗂️ | Album (**Kenangan**) | Photo booth cards kept in your own browser |
| 🎲 | Main bareng | Five small games for two to four people while you watch |
| 📅 | Scheduled rooms | Pick a time, share the link, add it to a calendar |

## 🧱 Architecture

```text
                    ┌──────────────────────────┐
                    │  Vercel (static files)   │
                    └────────────┬─────────────┘
                                 │ loads the page
                  ┌──────────────┴──────────────┐
                  ▼                             ▼
          ┌──────────────┐   WebRTC     ┌───────────────┐
          │ Host browser │◄────────────►│ Friend browser│
          └──────┬───────┘ camera, mic, └───────┬───────┘
                 │         screen               │
                 └──────────────┬───────────────┘
                                │ WebSocket: rooms, chat, control,
                                │ shared browser picture and sound
                                ▼
                    ┌──────────────────────────┐
                    │    Cloudflare tunnel     │
                    └────────────┬─────────────┘
                                 ▼
  ┌────────────── Server computer (Linux or Windows) ──────────────┐
  │                                                                │
  │   server.mjs        rooms, roles, validation (rooms.mjs)       │
  │        │                                                       │
  │        ▼                                                       │
  │   browser/worker.mjs     drives Firefox (playwright-core)      │
  │        │                                                       │
  │        ▼                                                       │
  │   ┌──────────────── Firefox, headless ─────────────────────┐   │
  │   │  capture.js   takes and encodes the picture            │   │
  │   │  the page     its sound is taken and encoded there     │   │
  │   └────┬───────────────────────────────────────────────────┘   │
  │        ▼                                                       │
  │   browser/relay.mjs      its proxy: public HTTPS only          │
  └────────┬───────────────────────────────────────────────────────┘
           ▼
        Internet
```

The free demo server is the same rooms without the computer: browser ─► Cloudflare Worker ─► one Durable Object running `rooms.mjs`. There is no Firefox there.

- **Camera, microphone and screen** flow directly between devices (WebRTC, helped by STUN).
- **The shared browser** always goes through the server computer. A picture is sent only when the screen changes. The format is H.264 (helped by the video chip on phones); Firefox viewers get VP8, because Firefox holds back a few H.264 frames. Camera and screen share also use H.264, except towards Firefox (VP8, because its H.264 picture freezes when the camera background is changed).
- **Firefox is our own copy**, apart from the one you may use yourself. `browser/firefox.mjs` downloads it into `~/.cache/nobars` and adds `capture.js` to its start script. It runs without a window, and the speakers of the server computer stay silent. That script runs in Firefox's privileged code, outside the page, so a page cannot reach it.
- **The direct player** has each device fetch the video itself. The server only synchronises time, speed and play/pause.
- **Photo booth and camera backgrounds** are processed on each device. Photos are not uploaded anywhere.

### What protects the server computer

The shared browser opens pages from the internet on the server computer. It is not in a container or a virtual machine. What holds a page back:

- Firefox's own sandbox
- a fresh temporary profile for every session, so it has none of your logins, history or files
- `browser/relay.mjs`, the proxy it goes through: only HTTPS to public addresses, so nothing on your own network or computer
- microphone, camera and screen are always refused to pages

Firefox runs under the same user account as the app. A page that breaks out of Firefox's sandbox could therefore reach whatever that account can. Open only sites you trust, or run the server under a separate account.

## 🎮 Using the room

### Planning ahead

**Jadwalkan** (Schedule) on the home page makes the link for a later time, with a Google Calendar link and an `.ics` file. Your plans are listed there under **Jadwalku**, and the title becomes the name of the room when you open it.

- Nothing is stored on the server. The start time is part of the link (`#<key>&at=<minutes since 1970>`) and the title stays in your browser until you open the room, share it or add it to a calendar.
- **Open it from the browser that made the plan**, early if you like: the page of an invited friend never creates the room. Somebody you invited who modifies the page could still open it before you, but you take the host seat back when you arrive. That works only from the browser that made the plan, because the proof is a secret kept there, and not for a plan made on a plain `http://` address (`localhost` is fine): there, whoever opens the room first is its host. Use the same device and do not clear its site data. Safari may clear the data of a site you have not opened for about a week.
- Friends who are early see a countdown and use no server quota. If you are late, their page tries ten times over about 15 minutes, then waits for them to press the button.
- A plan disappears from the list 12 hours after its start, and the link no longer opens a room.
- It is offered on the demo server and on `localhost`. A quick tunnel (`&server=` links and the single-file app) has a new address every time, so a link for later would not work there.

### Watching

- **Pick something to watch:** an MP4/WebM file link, a YouTube link or a YouTube title. This is the lightest path. Seeking in a file requires an origin server that supports Range requests.
- **Shared browser:** type search words (Bing) or an HTTPS address. Firefox starts only when needed. YouTube video pages switch to the direct player automatically, unless the video refuses embedding. **Jelajahi YouTube di browser bersama** (Browse YouTube in the shared browser) opens YouTube in the shared browser.
- **Tabs:** up to six, kept as address history. Switching tabs reloads the page, so form input may be lost.
- **Touch screens:** swipe to scroll, use the keyboard icon to type. The minimise button hides the panel on your device only.
- **Screen sharing** is separate from the shared browser. The [old extension](extension/README.md) is optional, only for controlling a shared Chrome tab.

> ⚠️ Everyone in the room sees the pages, addresses and input in the shared browser. Do not sign in to personal accounts or enter payment details.

### People and control

- Right-click a person or use their three-dot button: volume 0–200% (your device only), mute, give or take control, pin, full screen. The host can also remove someone from the room; they cannot rejoin from the same browser, but still can from another browser or a private window. The host keeps control even after giving it to someone else. Guests without control can use **Minta kontrol** (Request control).
- One browser gets one seat per room: opening the room in a new tab removes the old tab from it.
- If a guest disconnects, control returns to the host. If the host disconnects, the shared browser is kept for 30 seconds.
- In an empty room the shared browser shuts down after 60 seconds and the room is deleted after 30 minutes. Chat is not saved.
- **Pengaturan** (Settings): camera, microphone, speaker, mirroring, echo and noise suppression, data saver mode.
- Light or dark theme is chosen per device.

### 📸 Photo booth

1. Choose **Bingkai** (Frame: 3, 4 or 6 photos), **Isi kotak** (People per box: 1 to 3) and **Kamera** (Camera: mirroring, filters, add-ons and your own background).
   Some frames come with 3, 4 and 6 photos; the picture frames (Hollywood, Memories and others) each have either 3 or 4, so they show under that count.
2. Choose a 3, 5 or 10 second countdown, then start.
3. After each photo choose **Ulang foto ini** (Retake this photo) or **Oke, lanjut foto …** (OK, on to photo …). Nothing advances on its own.
4. **Latar bareng** (Shared background, under **Isi kotak**; off by default) cuts everyone out of their room and puts them on one background. Besides the sky, night and plain colours there are red and blue curtains, a studio backdrop, an elevator, tinsel and retro tiles. Whoever starts picks it for the whole card. Ears, hats and other add-ons stay on. The card and the countdown already show it, cut out on each device. Whoever cannot be cut out (not found, or the model is still loading) stands in a white frame on the background, and the app says who.
5. When finished, you can retake a single photo. **Hias foto** (Decorate) puts stickers, pen strokes and short texts on the card, by finger, pen, mouse or keyboard. It is only on your own copy: nothing is sent, and your friend decorates theirs. A retake or another frame keeps it, and unticking **Pakai hiasan** gives you the plain card.
6. Download the result as PNG or GIF. **Simpan ke Kenangan** (Keep in the album) stores the card in this browser, up to 150 MB; a switch in the album does it for every card. The album is on the home page too. Clearing the site's data deletes it.

### 🎲 Main bareng (Games)

The dice button opens a panel under the video; the film, calls and chat go on above it. Choose **Pasangan** (couple) or **Teman** (friends) and a game. The others get a one-line invitation they can put off. Everything also works on the free demo server.

| Game | How it goes |
|---|---|
| This or That | Ten times two options, chosen in secret and revealed together. Ends with "Kalian 8/10 sehati" and a card to save as a picture |
| Seberapa kenal kamu | One person answers about themselves, the others guess, then the roles switch. The person it is about can swap the question |
| Truth or Dare | In turns; swapping or passing a card is always allowed. Dares work in front of a camera |
| Deep talk | One card at a time, in three levels from light to deep. No score |
| Tebak gambar | One person picks one of three words and draws it, the others type guesses; 75 seconds, then the roles switch. A nearly right guess says "hampir". Ends with a gallery to save as a picture. Needs chat to be on |

An answer stays on the server until everybody has answered. Nothing is stored: a game is gone when the room is. The questions and words are in `questions.js`. A drawing travels through the room's own connection in small batches, at most 2.5 a second.

### 🪄 Camera backgrounds

In the **Latar** tab of the **Filter** button on your own camera, and in the photo booth. They are processed on the sender's device with MediaPipe (Apache 2.0), so friends see the same result. The first use downloads about 13 MB. If a background fails, your camera is switched off and you are asked before your real room is shown.

### ✨ Colour filters

Press **Filter** on your own camera (or the button in the camera arrow menu) and pick one by its picture: smooth, bright, sweet pink, warm, cool, vintage, black and white or film. Friends and the photo booth see it too. Filters need no download, work with a background and an add-on at the same time, and are remembered on this device. With the camera off you can choose first; it applies when the camera goes on.

### 🎀 Face add-ons (Hiasan)

In the **Hiasan** tab of the same panel: 20 of them, such as cat, bunny and puppy ears, blush, hearts, a flower crown, a tiara, a bow, glasses, and strawberry, frog and Santa hats. They follow your face, work with or without a background, and also appear in photo booth shots. Off by default. The face is found on your own device, about 8 times a second, with a 229 KB MediaPipe model (Apache 2.0) on top of the same 13 MB runtime.

## 📊 Performance and limits

### Keeping the load low

- **A still page costs almost nothing.** A picture is sent only when the screen changes (at least 2 per second).
- **Use Chrome or Safari if you can.** Every viewer gets H.264 and the server encodes the picture once.
- **A Firefox viewer alongside Chrome or Safari** makes the server encode the picture twice, so it works harder while playing video.
- **Camera backgrounds** (blur, green screen) are processed on your own device. Turn them off if it gets hot.

60 fps animation is far heavier than film. Close heavy applications before a watch party.

### Quality sent

| Source | Normal | Data saver |
|---|---|---|
| Camera | 360p, 24 fps, 600 kbps | 240p, 12 fps, 180 kbps |
| Screen share | 720p, 24 fps, 2 Mbps | 480p, 18 fps, 850 kbps |
| Shared browser | 720p, up to 60 fps, about 5 Mbps per viewer | none |

The server computer needs about 5 Mbps of upload for **each** shared browser viewer, including a host watching through the tunnel.

### Limits

- **One active browser session per server.** It closes after two hours without interaction.
- **No TURN server yet.** Video calls across some networks, such as mobile data, may fail to connect.
- **Some sites do not work:** DRM (for example Netflix), CAPTCHAs, downloads and local network addresses.
- **Devices:** current desktop Chrome or Firefox, and Chrome on Android. Firefox on Android is not supported yet; iPhone is untested.

## ☁️ Free demo server (no shared browser)

A light copy of the room server (`cloudflare/worker.js`, sharing `rooms.mjs` with `server.mjs`) runs on Cloudflare's free plan, so there is always somewhere to meet while your computer is off. Anyone can open a room on it.

- **Works:** camera, microphone, chat, photo booth, screen share, video from a link.
- **Does not work:** the shared browser and YouTube search. For those, run your own server and create the room with its link. A running room cannot move between the two.

Deploy (needs a Cloudflare account):

```sh
npx wrangler@4 login
npx wrangler@4 deploy
npx wrangler@4 secret put ADMIN_KEY   # once, the password of the admin page
```

Then in Vercel set `NOBAR_WS_ORIGIN=wss://nobars.koriebruh.workers.dev` and `NOBAR_OPEN=1`, and redeploy the frontend. To point the site back at your own server, remove `NOBAR_OPEN` too.

**Admin page:** <https://nobars.jamalkya.lol/admin>, or `/admin` on the other address (the old `/admin.html` leads there). Sign in with `ADMIN_KEY` (use a long random value, for example `openssl rand -hex 32`) to:

- see today's usage and the rooms with the people in them
- remove a guest (that browser cannot come back to that room; a private window can) or close a room (its link stays closed for an hour). The host can only leave with the whole room, because nobody else would have control
- join a room that is in use. Everyone in it sees **🛡 Admin** arrive (nobody else can use that shield in their name); there is no hidden mode, it works even when the room is full, and the host can kick the admin like anybody else
- change the settings below. They apply at once, also in rooms that are open, and survive a restart

| Setting | Default | Range |
| --- | --- | --- |
| new rooms, chat, photo booth, screen share | on | on or off |
| rooms at the same time | 20 | 1 to 50 |
| people per room | 4 | 2 to 4 |
| new rooms per address in 10 minutes | 5 | 1 to 20 |
| connections a day | 5,000 | 100 to 10,000 |
| messages a day | 1,000,000 | 10,000 to 1,000,000 |
| connections a day per address | 600 | 20 to 2,000 |
| messages a day per address | 100,000 | 1,000 to 300,000 |

An IPv6 /64 counts as one address, and so does everybody behind the same Wi-Fi or mobile operator address. Always on: 8 open connections and 30 new ones a minute per address. The screen share switch stops the app's screen share; it cannot stop a modified app from sending a screen as its camera, because video goes directly between the people.

The admin page manages this demo server only, not rooms on your own server.

**What it costs.** Cloudflare's free quotas are per day and per account, start again at 00:00 UTC (07:00 WIB) and never bill ([Workers](https://developers.cloudflare.com/workers/platform/limits/), [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/); checked December 2026):

| Quota a day | What uses it | Most this server uses |
| --- | --- | --- |
| 100,000 Worker requests | everything that reaches the address, also what is refused | **not limited by code** |
| 100,000 Durable Object requests | 1 per connection or admin call, 1 per 20 messages (a game of Main bareng is about 30, Tebak gambar for two less than 1,500) | visitors stop at about 80,000, the rest is for the admin page |
| 100,000 rows written | at most 4 per connection, 1 per 2,000 messages | about 41,000 |
| 13,000 GB-s | one object, awake while somebody is connected | 11,060 |

**What this cannot stop.** A request costs a Worker request before any code can refuse it, so one script that sends 100,000 requests (little more than one a second) uses up the day. The demo server and its admin page are then down until 07:00 WIB; the website and rooms on your own server (a `&server=` link) keep working. A few addresses together can also keep every room occupied: close those rooms on the admin page or raise the number of rooms. Cloudflare's automatic DDoS protection is on for every plan, but it looks for large attacks, not for this. The real fix is in front of the Worker: with a domain of your own on Cloudflare's Free plan you get 1 rate limiting rule and 5 custom rules, which `workers.dev` addresses do not have. Turnstile is free too, but checking it costs a Worker request as well.

The site is also reachable at <https://nobars.jamalkya.lol>. `WEB_ORIGIN` in `wrangler.toml` lists every address the demo server accepts, separated by spaces.

For your own copy, also change the addresses in `wrangler.toml` (`WEB_ORIGIN`), `public/admin.js` and `vercel.json` (`connect-src`).

## ☁️ Hosting

The frontend is on Vercel and uses the demo server above by default. The server with the shared browser runs on a personal computer behind a free Cloudflare tunnel (`scripts/live.sh`).

<details>
<summary><b>Installing on your own server (VPS) with a fixed address</b></summary>

1. Decide on two addresses, for example the frontend `https://your-nobar.vercel.app` and the server `wss://relay.example.org`.
2. In Vercel, set `NOBAR_WS_ORIGIN=wss://relay.example.org`, then deploy.
3. On the server, run `npm ci`, `npm run build` and `npm run browser`, set these variables and run `npm start`. A server without a desktop may lack libraries that Firefox needs: `sudo npx playwright install-deps firefox` installs them.

   | Variable | Value |
   |---|---|
   | `NOBAR_PUBLIC_ORIGIN` | frontend address, without a trailing `/` |
   | `NOBAR_HOST_KEY` | output of `openssl rand -hex 32`, keep it secret |
   | `NOBAR_BROWSER` | `enabled` to turn on the shared browser |
   | `TURN_URL`, `TURN_USER`, `TURN_PASSWORD` | optional, use restricted credentials because they are sent to participants |
   | `NOBAR_MAX_USERS` | optional, default 4 |

4. Put a TLS reverse proxy on the same machine. Forward only upgrade connections on the path `/room` to `127.0.0.1:3000`, keep the `Origin` header and rate-limit per IP. Do not expose port 3000 publicly.
5. Open `https://your-nobar.vercel.app/#host=KEY` to create a room. Replace the key if it leaks.

</details>

Considered and not used: GitHub Codespaces (its terms forbid use as an application server) and Oracle Always Free (requires a credit card).

## 🚀 Hosting a watch party

For developers, from the source code. To just run a server, see [Run your own server](#-run-your-own-server).

One Linux computer is the server. Only that computer runs the commands below.

### One-time setup

You need Node.js 22. The web page is the hosted one, so no Vercel account is needed.

```sh
npm ci
npm run browser            # download Firefox for the shared browser, about 100 MB
mkdir -p .tools/cloudflared
curl -fL -o .tools/cloudflared/cloudflared https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64
chmod +x .tools/cloudflared/cloudflared
```

### Every watch party

**1. Start the server**

```sh
cd ~/dev/nobars            # project folder
sh scripts/live.sh
```

Wait until `Situs : https://...` (the site address) appears. The host link it saves names this computer (`&server=...`), so the site is not redeployed.

**2. Open the host link**

```sh
xdg-open "$(cat ~/.config/nobars/link.txt)"
```

To use a phone, run `cat ~/.config/nobars/link.txt` and send the link to your own phone.

> 🔒 The host link is secret. Anyone who has it can create rooms on your computer.

**3. Type your name and click Buat ruang** (Create room).

**4. Invite friends.** Click **Undang teman** (Invite friends), then **Salin link** (Copy link), and send it. They open it and type their name; the browser remembers it.

**5. Use it**

| Button | What it does |
|---|---|
| Globe icon at the bottom | Shared browser |
| Camera and mic icons | Video call |
| Photo booth icon | Photo booth |
| **Kontrol** (Control) badge | Hand control of the browser to someone else |

**6. When you are done**

```sh
sh scripts/live.sh stop
```

> Running `live.sh` again invalidates the old host and invitation links. The server computer must stay on and awake.

### Try it alone, without exposing it to the internet

```sh
npm run dev                # build, then run at http://localhost:3000
```

Stop it with `Ctrl+C`, or `fuser -k 3000/tcp` if it runs in the background. The local server (port 3000) and the tunnel server (port 3100) are separate. Check what is still running with `pgrep -af "server.mjs|cloudflared"`.

## 🛠️ Development

### Code map

| File | Contents |
|---|---|
| `server.mjs` | server on your own computer: static files, shared browser |
| `rooms.mjs` | rooms, roles, message validation |
| `cloudflare/`, `wrangler.toml` | free demo server |
| `public/admin.*` | admin page of the demo server |
| `public/server.*` | `/server`, how to download and run the single-file app |
| `browser/` | shared browser: `session.mjs` starts and stops it, `worker.mjs` drives Firefox, `capture.js` takes the picture, `firefox.mjs` installs it, `relay.mjs` limits its network, `tabs.mjs` tabs, `client.js` in the page |
| `app.js`, `rtc.js`, `devices.js`, `volume.js` | room interface, calls, device menus, per-friend volume |
| `booth.js`, `public/booth/` | photo booth and its frames |
| `games.js`, `referee.mjs`, `questions.js` | Main bareng: the panel, the rules on the server, the questions |
| `sketchpad.js`, `sketch.js` | Tebak gambar: the sheet on the page; what a drawing is and its limits, for page and server |
| `decorate.js`, `stamps.js` | "Hias foto": stickers, pen and text on a finished card |
| `scenes.js` | the shared backgrounds of the booth and the list of add-ons, also checked by the server |
| `looks.js`, `public/looks.css` | the picker for filters, add-ons and backgrounds |
| `filters.js` | colour filter recipes |
| `effects.js`, `effects-worker.js` | camera backgrounds, and where all camera effects are drawn |
| `stickers.js`, `face-worker.js`, `public/vision/sticker-*.webp` | face add-ons |
| `affection.js`, `memories.js`, `anniversary.js`, `dates.js` | reactions and hugs, album, day counter, date ideas |
| `sync/` | Rust compiled to `public/sync.wasm` |
| `selfhost/`, `pipe.mjs` | single-file app (`npm run selfhost`), and its second internet link through the demo server |
| `api/room.js` | Vercel function: the second way into a room when the room server's address is blocked |

- After changing frontend JavaScript, run `npm run build`.
- After changing `browser/capture.js` or the Playwright version, run `npm run browser`: the first is copied into Firefox's start script, and each version has its own Firefox. Until then the shared browser stays off.
- A new booth frame needs a server restart, and for the hosted site `npx wrangler@4 deploy` plus a frontend redeploy.
- `npm run wasm` rebuilds the Rust module (needs stable Rust and the `wasm32-unknown-unknown` target).

### Tests

```sh
npx playwright install firefox chromium
npm test                   # the last step (test.mjs) needs a server on port 3000
```

These need a running server on port 3000 and a shared browser that is not in use:

```sh
npm run test:e2e
npm run test:effects       # camera backgrounds and face add-ons
npm run test:booth
npm run test:decorate      # photo booth: stickers, pen and text on the card
npm run test:lobby         # home page: name, scheduled rooms, photo booth button
npm run test:server        # /server, the download page
npm run test:kenangan      # reactions, Kirim sayang, album, day counter, date ideas
npm run test:games         # Main bareng
npm run test:layout        # also: test:alone, test:share, test:group, test:devices, test:people, test:sound, test:mobile
npm run test:youtube       # also: test:browser, test:crossbrowser
```

These need nothing running:

```sh
npm run test:playback      # the shared browser, with its own temporary server
npm run test:demo          # the demo server, in `wrangler dev`
npm run test:locked        # controls crossed out where a server lacks them
npm run test:pipe          # the second internet link of the single-file app
npm run test:extension     # uses xvfb-run
```
