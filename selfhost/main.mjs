// Entry point of the single-file app: server.mjs, its web files and a Cloudflare quick tunnel.
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { fchmodSync, fstatSync, mkdtempSync, readSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { getRawAsset } from 'node:sea'
import { openTunnel } from './cloudflared.mjs'
import { server } from './shim.mjs'
import { browserImage, command, status, stop, windows, writeStatus } from './status.mjs'

const help = `Nobar's ${NOBAR_VERSION}: ruang nonton bareng dari komputermu sendiri.

  ${command()}             jalankan dan buat link internet lewat Cloudflare
  ${command()} --local     hanya untuk komputer ini, tanpa internet
${windows ? '' : `  ${command()} --setup-browser  siapkan browser bersama (perlu Docker, sekali, ulangi setelah memperbarui)\n`}  ${command()} --status    cek sudah jalan atau belum
  ${command()} --stop      matikan, juga yang jalan di latar belakang
  ${command()} --version   tampilkan versi
  ${command()} --help      tampilkan bantuan ini

Matikan dengan Ctrl+C atau ${command()} --stop. Port bawaan 3200, ganti dengan: ${command(3300)}
Halaman web lain untuk link teman: NOBAR_WEB_ORIGIN=https://... (kosongkan untuk mematikan)`

// Opened with a double click, the window closes together with the app: hold it until the reason is read.
let hold = false
let tunnel, note
function quit(message, code = 1) {
  console.error(message)
  if (hold && process.stdin.isTTY) {
    // nothing works while this waits, so nobody may be led here any more
    tunnel?.stop()
    note?.remove()
    console.error('\nTekan Enter untuk menutup.')
    try {
      readSync(0, Buffer.alloc(1))
    } catch {} // no keyboard: just close
  }
  process.exit(code)
}
// The code runs from a data: URL, so a normal stack trace would print all of it.
process.on('uncaughtException', (error) => quit("Nobar's berhenti: " + (error?.message || error)))

const args = process.argv.slice(2)
const unknown = args.find((arg) => !['--local', '--setup-browser', '--status', '--stop', '--version', '--help', '-h'].includes(arg))
if (unknown) quit(`Pilihan tidak dikenal: ${unknown}\n\n${help}`, 2)
if (args.includes('--help') || args.includes('-h')) {
  console.log(help)
  process.exit()
}
if (args.includes('--version')) {
  console.log('nobars ' + NOBAR_VERSION)
  process.exit()
}

const port = Number(process.env.PORT || 3200)
if (!Number.isInteger(port) || port < 1 || port > 65535) quit('PORT harus angka 1 sampai 65535.', 2)
// a relative home would put our private files, and what --stop trusts, in whatever folder this runs from
if (!isAbsolute(homedir())) quit('HOME harus berisi alamat folder lengkap, misalnya /home/nama.', 2)
if (args.includes('--status')) {
  const [running, text] = await status(port)
  console.log(text)
  process.exit(running ? 0 : 1)
}
if (args.includes('--stop')) {
  const [stopped, text] = await stop(port)
  console.log(text)
  process.exit(stopped ? 0 : 1)
}

if (args.includes('--setup-browser') && windows) quit('Browser bersama belum ada di versi Windows. Fitur lain tetap jalan.')
// The image is built here from the files inside this app, so no source code is needed.
if (args.includes('--setup-browser')) {
  const dir = mkdtempSync(join(tmpdir(), 'nobars-browser-'))
  for (const name of ['Dockerfile', 'worker.mjs', 'tabs.mjs', 'filter.mjs', 'start.sh'])
    writeFileSync(join(dir, name), Buffer.from(getRawAsset('browser/' + name)))
  const built = spawnSync('docker', ['build', '-t', 'nobar-gecko:local', dir], { stdio: 'inherit' })
  rmSync(dir, { recursive: true, force: true })
  if (built.error?.code === 'ENOENT') quit('Docker belum terpasang.')
  if (built.status !== 0) quit('Image browser gagal dibuat. Pastikan Docker aktif dan internet tersambung.')
  console.log('Browser bersama siap. Jalankan ' + command())
  process.exit()
}

const local = args.includes('--local')
hold = windows
// Taken before the tunnel opens, so the tunnel can never lead to somebody else's program.
server.listen(port, '127.0.0.1')
await once(server, 'listening').catch((error) =>
  quit(
    error.code === 'EADDRINUSE'
      ? `Port ${port} sedang dipakai. Mungkin Nobar's sudah berjalan. Coba: ${command(port + 1)}`
      : `Port ${port} tidak bisa dibuka: ${error.message}`,
  ),
)
console.log(`Nobar's ${NOBAR_VERSION}`)
note = writeStatus(port, NOBAR_VERSION)
process.on('exit', note.remove)

// The shared Firefox runs in its container or not at all.
const image = browserImage()
const browser = image === 'ready'
process.env.NOBAR_BROWSER = browser ? 'enabled' : 'off'
const web = process.env.NOBAR_WEB_ORIGIN ?? 'https://nobars.vercel.app'
delete process.env.NOBAR_WEB_ORIGIN
delete process.env.NOBAR_PUBLIC_ORIGIN
delete process.env.NOBAR_HOST_KEY

let link = `http://localhost:${port}`
if (!local) {
  // an answer to the question whether the address leads here; server.mjs takes over after it
  const early = (req, res) => res.writeHead(503).end()
  server.on('request', early)
  tunnel = await openTunnel(port, web, (piped) => note.update({ piped }))
  server.off('request', early)
  const key = randomBytes(32).toString('hex')
  process.env.NOBAR_PUBLIC_ORIGIN = tunnel.origin
  process.env.NOBAR_WEB_ORIGIN = web
  process.env.NOBAR_HOST_KEY = key
  link = `${tunnel.origin}/#host=${key}`
  // registered before server.mjs, so the tunnel closes before the port is given up
  let stopping = false
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
    process.once(signal, () => {
      stopping = true
      tunnel.stop()
    })
  tunnel.ended.then(() => {
    if (stopping) return
    const why = "Link internetnya terputus. Jalankan lagi Nobar's untuk mendapat link baru."
    if (windows) quit(why)
    console.error(why)
    process.kill(process.pid, 'SIGTERM') // server.mjs closes the shared browser first
  })
}
// the port is given up some seconds before the process ends, so the note goes first
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, note.remove)
const { rooms } = await import('../server.mjs')
delete process.env.NOBAR_HOST_KEY // so that docker does not inherit it
const count = () =>
  note.update({ rooms: rooms.size, people: [...rooms.values()].reduce((sum, room) => sum + room.members.size, 0) })
note.update({ ready: true, browser, origin: tunnel?.piped ? '' : tunnel?.origin })
count()
setInterval(count, 5000).unref()

console.log(
  browser
    ? 'Browser bersama: AKTIF (Firefox di Docker).'
    : windows
      ? 'Browser bersama: belum ada di versi Windows. Fitur lain tetap jalan.'
    : image === 'none'
      ? 'Browser bersama: MATI, karena Docker tidak terpasang. Fitur lain tetap jalan.'
      : 'Browser bersama: MATI, karena Docker tidak aktif atau image nobar-gecko:local belum ada. Fitur lain tetap jalan.',
)
if (tunnel && !tunnel.connected)
  console.log('Peringatan: tunnel belum tersambung. Bila link tidak terbuka, jaringanmu mungkin memblokir port 7844.')
if (local) console.log(`\nBuka di komputer ini:\n\n  ${link}\n`)
else {
  // `./nobars > log` makes a file everybody on this computer may read
  const out = fstatSync(1)
  if (!windows && out.isFile() && out.mode & 0o077) fchmodSync(1, 0o600)
  const viaSite = web && `${link.replace(tunnel.origin, web)}&server=${tunnel.server}`
  console.log(`\nLink host, RAHASIA, buka sendiri:\n\n  ${tunnel.viaSite && web ? viaSite : link}\n`)
  if (web && !tunnel.viaSite) console.log(`Atau lewat ${web} (pilih salah satu, sama rahasianya):\n\n  ${viaSite}\n`)
  console.log('Untuk teman: buat ruang, klik Undang, lalu kirim link yang tersalin.')
}
console.log(windows ? 'Matikan dengan Ctrl+C, atau tutup jendela ini.' : 'Matikan dengan Ctrl+C.')
process.on('exit', () => console.log("\nNobar's sudah dimatikan."))
