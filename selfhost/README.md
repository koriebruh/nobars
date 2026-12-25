# Nobar's single-file app

Run a watch-together room from your own computer with one file. No Node.js or Vercel account is needed, and Docker is needed only for the shared browser.

Linux x86_64 only (for example Ubuntu, Fedora, Debian or Mint). Alpine, ARM, Windows and macOS are not supported. The app's messages and interface are in Indonesian.

## Get and run

Download `nobars` from the repository's GitHub Releases page. The repository is private, so you need access to it, or someone has to send you the file. Then:

```sh
chmod +x nobars      # once
./nobars
```

The first run downloads `cloudflared` (39 MB) from its official GitHub release, verifies its checksum and stores it in `~/.cache/nobars`.

The app then prints two **host links**. Open either one:

| Link | How it works |
|---|---|
| `https://nobars.vercel.app/#host=<key>&server=<tunnel name>` | the page comes from Vercel, the room runs on your computer |
| `https://<tunnel name>.trycloudflare.com/#host=<key>` | page and room both come directly from your computer through the tunnel |

In the browser:

1. Click **Buat ruang** (Create room).
2. Click **Undang teman** (Invite friends), then **Salin link** (Copy link), and send that link to your friend.

> Both host links are secret: anyone who has one can create rooms on your computer. Share only the invitation link from **Undang teman**.

New links are made on every run and old ones stop working. The computer must stay on and awake while you watch.

## Shared browser for your friend

Install Docker and make sure you can run `docker` without `sudo`. Then, once:

```sh
./nobars --setup-browser     # builds the Firefox image; needs internet, takes several minutes
./nobars
```

Run `--setup-browser` again after updating the binary. Without Docker everything else works, but there is no shared browser. The startup message says whether it is on (`AKTIF`) or off (`MATI`). The shared browser only ever runs inside the container, to protect your computer.

## Stopping

Press `Ctrl+C`, or close the terminal. The server, tunnel and shared browser shut down. To check that nothing is left (allow a few seconds):

```sh
ss -ltn | grep 3200                # no output: the port is free (use your PORT if changed)
docker ps --filter name=nobar-     # no containers listed
```

## Options

| Command | What it does |
|---|---|
| `./nobars --local` | this computer only, `http://localhost:3200`, no tunnel |
| `./nobars --setup-browser` | prepare the shared browser (needs Docker) |
| `./nobars --version` | print the version |
| `./nobars --help` | print help |
| `PORT=3300 ./nobars` | use another port if 3200 is taken |
| `NOBAR_WEB_ORIGIN=https://your-site.example ./nobars` | use another hosted copy of the web app for the hosted link (exact origin, no trailing `/`) |
| `NOBAR_WEB_ORIGIN= ./nobars` | disable the hosted link; print only the tunnel link |

## What works

YouTube and MP4/WebM files (synchronised), screen sharing, camera, microphone, chat, photo booth and camera backgrounds work without Docker. The shared Firefox browser needs the setup above.

- **Camera and screen sharing** may fail to connect on some networks, such as mobile data, because there is no TURN server yet.
- **The free Cloudflare tunnel** has no uptime guarantee. If it drops, the app stops itself. Run it again to get new links.
- Office or campus networks that block port 7844 cannot use the tunnel.

## Removing

Delete the `nobars` file and the `~/.cache/nobars` folder. If you set up the shared browser, also run `docker rmi nobar-gecko:local`.

## Building from source

Needs Node.js 22 on Linux x86_64 and `strip` (the `binutils` package).

```sh
npm ci
npm run build                # frontend, without NOBAR_WS_ORIGIN
npm run selfhost             # output: dist/nobars
node selfhost/test.mjs       # tests --local on port 3200
```

The version comes from `package.json`. The `cloudflared` version and checksum are pinned in `selfhost/cloudflared.mjs`.
