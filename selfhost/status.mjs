// `./nobars --status` and `--stop`: a running app leaves a small private note for each port in ~/.cache/nobars,
// and this reads it. Neither the host key nor a host link may ever get in here.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const windows = process.platform === 'win32'
// What to type to start the app, in the terminal people have there.
export const command = (port = 3200) =>
  // PowerShell keeps a PORT that was set before, so there the usual one has to be said as well
  (port === 3200 && !(windows && process.env.PORT) ? '' : windows ? `$env:PORT=${port}; ` : `PORT=${port} `) + (windows ? '.\\nobars' : './nobars')

const fileOf = (port) => join(homedir(), '.cache', 'nobars', `status-${port}.json`)

// When a process started: which boot, and clock ticks since then. A reused pid has another value.
function born(pid) {
  if (windows) {
    // by its full path: Windows would look for a bare name in the current folder first
    const shell = join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe')
    const ask = `(Get-Process -Id ${Number(pid)} -ErrorAction Stop).StartTime.ToFileTimeUtc()`
    const { stdout } = spawnSync(shell, ['-NoProfile', '-NonInteractive', '-Command', ask], { encoding: 'utf8', windowsHide: true, timeout: 15000 })
    return stdout?.trim() || undefined
  }
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
    const boot = readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim()
    return boot + ':' + stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]
  } catch {}
}

function read(port) {
  try {
    const note = JSON.parse(readFileSync(fileOf(port), 'utf8'))
    const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0)
    if (!Number.isSafeInteger(note.pid) || note.pid < 1 || typeof note.born !== 'string') return
    return {
      pid: note.pid,
      born: note.born,
      version: /^[\w.+-]{1,40}$/.test(note.version) ? note.version : '?',
      since: new Date(count(note.since)),
      ready: note.ready === true,
      browser: note.browser === true,
      origin: justOrigin(note.origin),
      piped: typeof note.piped === 'boolean' ? note.piped : undefined,
      rooms: count(note.rooms),
      people: count(note.people),
    }
  } catch {} // missing, cut off or not ours: the same as no note
}

function justOrigin(address) {
  const url = typeof address === 'string' && URL.canParse(address) && new URL(address)
  return url && /^https?:$/.test(url.protocol) ? url.origin : ''
}

// Leaves the note. Call update() with what changed, and remove() when the app stops.
export function writeStatus(port, version) {
  const file = fileOf(port),
    part = `${file}.${process.pid}`,
    note = { pid: process.pid, born: born(process.pid), version, since: Date.now(), ready: false }
  let written, closed, warned
  function update(change = {}) {
    Object.assign(note, change)
    note.origin = justOrigin(note.origin)
    const text = JSON.stringify(note)
    if (closed || text === written) return
    written = text
    try {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
      rmSync(part, { force: true })
      writeFileSync(part, text, { mode: 0o600, flag: 'wx' })
      renameSync(part, file)
    } catch (error) {
      written = '' // the app itself does not need it; the next update tries again (a virus scanner can hold the file)
      if (!warned) console.error(`Peringatan: ${command()} --status tidak akan mengenali Nobar's ini (${error.code || error.message}).`)
      warned = true
    }
  }
  update()
  return {
    update,
    remove() {
      closed = true
      // the next one may already have this port, and its own note
      if (read(port)?.pid === process.pid) rmSync(file, { force: true })
    },
  }
}

// The image of the shared browser: 'ready', 'missing' (or Docker is not running) or 'none' (no Docker).
export function browserImage() {
  if (windows) return 'none' // its network limits need Unix sockets
  const { status, error } = spawnSync('docker', ['image', 'inspect', 'nobar-gecko:local'], { stdio: 'ignore', timeout: 5000 })
  return status === 0 ? 'ready' : error?.code === 'ENOENT' ? 'none' : 'missing'
}

const alive = (note) => note && born(note.pid) === note.born
const foreign = (port) => `Port ${port} dipakai program lain, atau Nobar's versi lama yang belum punya --status.`

const taken = (port) =>
  new Promise((done) => {
    const socket = connect({ port, host: '127.0.0.1', timeout: 2000 })
    const end = (answer) => {
      socket.destroy()
      done(answer)
    }
    socket.on('connect', () => end(true))
    socket.on('timeout', () => end(true))
    socket.on('error', () => end(false))
  })

// The HTTP status of an address, or 0 when nothing answers in time.
async function ask(address, ms) {
  try {
    const res = await fetch(address, { signal: AbortSignal.timeout(ms), redirect: 'manual' })
    res.body?.cancel().catch(() => {})
    return res.status
  } catch {
    return 0
  }
}

// What to print, and whether the app can be used right now.
export async function status(port) {
  const again = command(port)
  const note = read(port)
  if (!alive(note))
    return (await taken(port))
      ? [false, `${foreign(port)}\nPakai port lain: ${command(port === 65535 ? 3300 : port + 1)}`]
      : [false, `Nobar's TIDAK berjalan di port ${port}.\nJalankan: ${again}\nKalau kamu memakai port lain, cek dengan: ${port === 3300 ? command() : command(3300)} --status`]
  if (!note.ready)
    return [false, `Nobar's ${note.version} sedang disiapkan di port ${port}. Tunggu sebentar, lalu cek lagi.\nKalau lebih dari 10 menit, matikan (${again} --stop), lalu jalankan lagi.`]

  const [here, outside] = await Promise.all([
    ask(`http://127.0.0.1:${port}/theme.js`, 3000),
    note.origin && ask(note.origin + '/theme.js', 8000),
  ])
  if (here !== 200)
    return [false, `Nobar's ${note.version} ada di port ${port}, tapi tidak menjawab.\nMatikan (${again} --stop), lalu jalankan lagi: ${again}`]

  const since = note.since.toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short' })
  const tunnel = note.piped !== undefined
    ? note.piped
      ? "bisa dibuka (lewat server Nobar's)"
      : 'sedang putus, menyambung lagi sendiri. Link-nya tetap sama.'
    : !note.origin
    ? 'tidak ada, hanya untuk komputer ini (--local)'
    : outside === 200
      ? `bisa dibuka (${note.origin})`
      : outside
        ? `TIDAK bisa dibuka, tunnel-nya putus. Matikan (${again} --stop), lalu jalankan lagi untuk link baru.`
        : 'TIDAK terjangkau dari sini. Cek internetmu. Kalau internet lancar, jalankan ulang untuk link baru.'
  const image = browserImage()
  const browser = note.browser
    ? image === 'ready'
      ? 'siap'
      : 'BERMASALAH. Pastikan Docker aktif. Kalau image-nya hilang: ' + command() + ' --setup-browser'
    : {
        ready: `mati, tapi image-nya sudah ada. Jalankan ulang ${again} untuk menyalakannya.`,
        missing: 'mati. Kalau mau: pastikan Docker aktif, ' + command() + ' --setup-browser, lalu jalankan ulang.',
        none: windows ? 'belum ada di versi Windows.' : 'mati, Docker belum terpasang (tidak wajib).',
      }[image]
  return [
    true,
    `Nobar's ${note.version} BERJALAN di port ${port}, sejak ${since}.
Alamat internet: ${tunnel}
Browser bersama: ${browser}
Ruang: ${note.rooms}, orang di dalamnya: ${note.people}`,
  ]
}

// Stops the app on this port, wherever it was started. Signals nothing but the process that wrote the
// note: same pid, same start. What to print, and whether nothing runs there any more.
export async function stop(port) {
  const note = read(port)
  if (!alive(note))
    return (await taken(port))
      ? [false, `${foreign(port)}\nTidak ada yang dimatikan.`]
      : [true, `Nobar's memang tidak berjalan di port ${port}.`]
  try {
    process.kill(note.pid, 'SIGTERM')
  } catch (error) {
    if (error.code !== 'ESRCH') return [false, `Nobar's di port ${port} tidak bisa dimatikan (${error.code}).`]
  }
  // it closes the shared browser first, which takes up to 3 seconds
  for (let i = 0; i < 80; i++) {
    if (!alive(note)) {
      // Windows ends a process at once, before it can take its note along
      if (read(port)?.born === note.born) rmSync(fileOf(port), { force: true })
      return [true, `Nobar's di port ${port} sudah dimatikan.`]
    }
    await new Promise((done) => setTimeout(done, 100))
  }
  return [false, `Nobar's di port ${port} belum mau berhenti. Paksa dengan: ${windows ? 'taskkill /F /PID' : 'kill -9'} ${note.pid}`]
}
