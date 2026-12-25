import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { chmod, mkdir, rename, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'

// Pinned: the checksum is the one published with this release. Change both together.
const version = '2026.12.2'
const sha256 = '758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2'
const url = `https://github.com/cloudflare/cloudflared/releases/download/${version}/cloudflared-linux-amd64`

async function genuine(file) {
  const hash = createHash('sha256')
  try {
    await pipeline(createReadStream(file), hash)
  } catch {
    return false
  }
  return hash.digest('hex') === sha256
}

// The path of a cloudflared whose checksum was verified just now, downloaded if needed.
export async function getCloudflared() {
  const dir = join(homedir(), '.cache', 'nobars')
  const file = join(dir, 'cloudflared-' + version)
  if (await genuine(file)) return file
  console.log('Mengunduh cloudflared dari GitHub (39 MB), hanya sekali...')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  // our own file, so two copies downloading at once cannot swap bytes after the check
  const part = file + '.part-' + process.pid
  try {
    await rm(part, { force: true })
    const res = await fetch(url, { signal: AbortSignal.timeout(600000) })
    if (!res.ok) throw Error('HTTP ' + res.status)
    await pipeline(res.body, createWriteStream(part, { mode: 0o600, flags: 'wx' }))
    if (!(await genuine(part))) throw Error('checksum tidak cocok, berkas dibuang')
    await chmod(part, 0o700)
    await rename(part, file)
  } catch (error) {
    await rm(part, { force: true })
    throw Error('Gagal mengunduh cloudflared: ' + (error.cause?.code || error.message))
  }
  return file
}

// Opens a quick tunnel to a local port. Resolves with its address and a promise for its end.
export function openTunnel(bin, port) {
  // The shell holds a pipe from us. When we are gone, however that happened (even kill -9), the
  // pipe closes and it kills cloudflared. Its own session keeps Ctrl+C from reaching it first.
  // It lets go of stderr, so the end of stderr means cloudflared itself has stopped.
  const guard = spawn(
    '/bin/sh',
    ['-c', '"$0" "$@" & exec 2>&-; read _; kill -9 $!', bin]
      .concat(['tunnel', '--no-autoupdate', '--config', '/dev/null'])
      .concat(['--url', 'http://127.0.0.1:' + port]),
    { detached: true, stdio: ['pipe', 'ignore', 'pipe'] },
  )
  guard.stdin.on('error', () => {})
  return new Promise((resolve, reject) => {
    let log = '',
      origin
    const fail = (why) => {
      guard.stdin.end()
      const reason = log.trim().split('\n').pop() // cloudflared ends with what stopped it
      reject(Error(`Tunnel gagal dibuka (${why}). ${reason.slice(0, 300)}`))
    }
    const timer = setTimeout(() => fail('tidak ada jawaban dalam 60 detik'), 60000)
    let settle
    const ready = (connected) => {
      clearTimeout(settle)
      resolve({ origin, connected, ended, stop: () => guard.stdin.end() })
    }
    const ended = new Promise((done) =>
      guard.stderr.on('end', () => {
        clearTimeout(timer)
        clearTimeout(settle)
        fail('cloudflared berhenti')
        done()
      }),
    )
    guard.on('error', () => fail('sh tidak bisa dijalankan'))
    guard.stderr.setEncoding('utf8').on('data', (text) => {
      log = (log + text).slice(-20000)
      if (!origin) {
        origin = log.match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/)?.[0]
        if (!origin) return
        clearTimeout(timer)
        // an address opened before the tunnel is connected can stay "not found" in DNS for minutes
        settle = setTimeout(ready, 20000, false)
      }
      if (log.includes('Registered tunnel connection')) ready(true)
    })
  })
}
