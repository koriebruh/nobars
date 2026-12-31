# Nobar's single-file app

Run a watch-together room from your own computer with one file. Nothing else has to be installed, also not for the shared browser.

For Linux x86_64 (for example Ubuntu, Fedora, Debian or Mint) and Windows 10/11 x86_64. Alpine, ARM and macOS are not supported. The app's messages and interface are in Indonesian.

The commands on this page are for Linux. On Windows write `.\nobars` for `./nobars` in PowerShell, and `$env:PORT=3300; .\nobars` for another port.

## Get and run

```sh
curl -fL https://github.com/koriebruh/nobars/releases/latest/download/nobars-linux-x64.tar.gz | tar xz
./nobars
```

On Windows, unpack [nobars-windows-x64.zip](https://github.com/koriebruh/nobars/releases/latest/download/nobars-windows-x64.zip) and double-click `nobars`.

The site explains the same in Indonesian at `/server`.

| For the computer that runs it | Minimum | Better |
|---|---|---|
| Processor | 4 cores | 6 cores or more |
| Memory | 8 GB | 16 GB |
| Internet upload | 5 Mbps | 20 Mbps |
| Disk | 1 GB free | 2 GB free |

The shared browser is what needs this. With a 720p film it used about 2.5 cores and 1 GB on a Core i7-12700H, and sent about 2 Mbps to each friend (5 at most, and less on a slow line). It also needs a sound device; without one the picture has no sound.

The first run downloads two things into `~/.cache/nobars` (`.cache\nobars` in your user folder on Windows) and takes a few minutes:

- Firefox for the shared browser, about 100 MB
- `cloudflared`, 39 MB on Linux and 56 MB on Windows, from its official GitHub release, with its checksum verified

The app then prints two **host links** (one, when it uses the second way to the internet, see [What works](#what-works)). Open either one:

| Link | How it works |
|---|---|
| `https://nobars.jamalkya.lol/#host=<key>&server=<tunnel name>` | the page comes from Vercel, the room runs on your computer |
| `https://<tunnel name>.trycloudflare.com/#host=<key>` | page and room both come directly from your computer through the tunnel |

In the browser:

1. Click **Buat ruang** (Create room).
2. Click **Undang teman** (Invite friends), then **Salin link** (Copy link), and send that link to your friend.

> Both host links are secret: anyone who has one can create rooms on your computer. Share only the invitation link from **Undang teman**.

New links are made on every run and old ones stop working. The computer must stay on and awake while you watch.

## Shared browser

It is a separate Firefox that the app downloads and runs without a window. Your friends see and hear it in the room. The startup message says whether it is on (`AKTIF`) or off (`MATI`). When the download fails the app starts without it and says why; everything else works, and the next start tries again. `NOBAR_BROWSER=off ./nobars` skips it.

It opens pages from the internet on your computer, and it is not in a container. Pages are held back by Firefox's own sandbox, a fresh temporary profile for every session, a network limit (only HTTPS to public addresses, nothing on your own network) and a refusal of microphone, camera and screen. Firefox runs under your own user account, so a page that breaks out of its sandbox could reach your files. Open only sites you trust.

## Is it running?

```sh
./nobars --status              # PORT=3300 ./nobars --status for another port
```

It says whether the app runs on that port, its version and start time, whether the tunnel address can be opened, whether the shared browser is ready, how many rooms and people there are (up to 5 seconds old), and what to do about a problem. The exit code is 0 when the app is running and answers, also if only the tunnel or the shared browser has a problem. It is 1 when the app is not running, still starting or hanging.

The running app leaves a note for this in `~/.cache/nobars/status-<port>.json`, readable only by you and removed when it stops. The host key and the host links are never in it. Nothing about rooms is served over the network.

## Keeping it running without a terminal

```sh
systemd-run --user --collect --unit=nobars "$PWD/nobars"
journalctl --user -u nobars -o cat -n 20      # the host links: keep this output secret
./nobars --stop
```

For another port add `--setenv=PORT=3300` after `--user`, and use `PORT=3300 ./nobars --stop`.

`nohup` is not enough: the app stops when its terminal closes, on purpose. On most computers it also stops when you log out.

## Stopping

Press `Ctrl+C`, close the terminal, or run `./nobars --stop` in another one (`PORT=3300 ./nobars --stop` for another port). `--stop` also ends an app in the background. It signals only the process that wrote the note above, after checking its pid and start time, so never another program. Its exit code is 0 when nothing runs any more. The server, tunnel and shared browser shut down. To check that the port is free (allow a few seconds):

```sh
ss -ltn | grep 3200                # no output: the port is free (use your PORT if changed)
```

## Options

| Command | What it does |
|---|---|
| `./nobars --local` | this computer only, `http://localhost:3200`, no tunnel |
| `./nobars --status` | say whether it is running |
| `./nobars --stop` | stop it, also in the background |
| `./nobars --version` | print the version |
| `./nobars --help` | print help |
| `PORT=3300 ./nobars` | use another port if 3200 is taken |
| `NOBAR_BROWSER=off ./nobars` | run without the shared browser, and do not download Firefox |
| `NOBAR_WEB_ORIGIN=https://your-site.example ./nobars` | use another hosted copy of the web app for the hosted link (exact origin, no trailing `/`) |
| `NOBAR_WEB_ORIGIN= ./nobars` | disable the hosted link; print only the tunnel link |

## What works

The shared browser, YouTube and MP4/WebM files (synchronised), screen sharing, camera, microphone, chat, photo booth, games and camera backgrounds.

- **Camera and screen sharing** may fail to connect on some networks, such as mobile data, because there is no TURN server yet.
- **The free Cloudflare tunnel** has no uptime guarantee. If it drops, the app stops. Run it again to get new links.
- When Cloudflare gives the tunnel no address (HTTP 530), the app connects to the project's own Cloudflare Worker instead, which passes the room on. Such links end in `.nobar`, always open through the hosted page, stay the same when the connection drops, and share a free daily amount (for two people about 4 hours of shared browser a day for one server and 6 for everybody together, less with more people; the count starts again at 07:00 WIB).
- Office or campus networks that block port 7844 cannot use the tunnel.

## Removing

Delete the `nobars` file and the `~/.cache/nobars` folder. Firefox and `cloudflared` are in that folder.

## Building from source

Needs Node.js 22 on Linux x86_64 with `strip` (the `binutils` package) and `zip`. Use the Node.js from [nodejs.org](https://nodejs.org/dist/latest-v22.x/): the one of Fedora, for example, needs libraries that other distributions do not have, and the build refuses it.

```sh
npm ci
npm run build                # frontend, without NOBAR_WS_ORIGIN
npm run selfhost             # output in dist/: the apps for Linux and Windows, both downloads and SHA256SUMS.txt
node selfhost/test.mjs       # tests --local on port 3200
```

The version comes from `package.json`. `public/server.html` names it too, with the size of the download; `selfhost/test.mjs` fails when they differ from the build. The `cloudflared` version and checksum are pinned in `selfhost/cloudflared.mjs`.
