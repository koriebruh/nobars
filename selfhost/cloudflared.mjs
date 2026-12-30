import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { chmod, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import https from 'node:https'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { windows } from './status.mjs'

// Pinned: the checksums are the ones published with this release. Change them together.
const version = '2026.12.2'
const [asset, sha256, megabytes] = windows
  ? ['cloudflared-windows-amd64.exe', '6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264', 56]
  : ['cloudflared-linux-amd64', '758796d8fdea3c095a6899865e50a7a80b99d12d63a6e0e881ac14dcb1da51c2', 39]
const url = `https://github.com/cloudflare/cloudflared/releases/download/${version}/${asset}`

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
async function getCloudflared() {
  const dir = join(homedir(), '.cache', 'nobars')
  const file = join(dir, 'cloudflared-' + version + (windows ? '.exe' : ''))
  if (await genuine(file)) return file
  console.log(`Mengunduh cloudflared dari GitHub (${megabytes} MB), hanya sekali...`)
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

// Runs a tunnel program. Resolves with its public address and a promise for its end.
function open(bin, args, { name, address, connected }) {
  // The shell holds a pipe from us. When we are gone, however that happened (even kill -9), the
  // pipe closes and it kills the program. Its own session keeps Ctrl+C from reaching it first.
  // It lets go of stderr, so the end of stderr means the program itself has stopped.
  // Windows does that by itself: a child that is not detached ends with us, and without a console
  // of its own Ctrl+C does not reach it.
  const env = { ...process.env, SSH_ASKPASS_REQUIRE: 'never' } // no password window, ever
  const guard = windows
    ? spawn(bin, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env })
    : spawn('/bin/sh', ['-c', '"$0" "$@" >&2 & exec 2>&-; read _; kill -9 $!', bin, ...args], { detached: true, stdio: ['pipe', 'ignore', 'pipe'], env })
  const stop = () => (windows ? guard.kill() : guard.stdin.end())
  guard.stdin.on('error', () => {})
  return new Promise((resolve, reject) => {
    let log = '',
      origin
    const fail = (why) => {
      stop()
      const reason = log.trim().split('\n').pop() // the last line says what stopped it
      reject(Error(`Tunnel gagal dibuka (${why}). ${reason.slice(0, 300)}`))
    }
    const timer = setTimeout(() => fail('tidak ada jawaban dalam 60 detik'), 60000)
    let settle
    const ready = (connected) => {
      clearTimeout(settle)
      resolve({ origin, connected, ended, stop })
    }
    const ended = new Promise((done) =>
      guard.stderr.on('end', () => {
        clearTimeout(timer)
        clearTimeout(settle)
        fail(name + ' berhenti')
        done()
      }),
    )
    guard.on('error', () => fail(name + ' tidak bisa dijalankan'))
    const read = (text) => {
      log = (log + text).slice(-20000)
      if (!origin) {
        origin = log.match(address)?.[0]
        if (!origin) return
        clearTimeout(timer)
        // an address opened before the tunnel is connected can stay "not found" in DNS for minutes
        settle = setTimeout(ready, 20000, false)
      }
      if (connected.test(log)) ready(true)
    }
    for (const out of [guard.stdout, guard.stderr]) out?.setEncoding('utf8').on('data', read)
  })
}

// Whether Cloudflare leads the address to us. Since December 2026 it at times opens a tunnel whose name
// never gets an address; it answers 530 for those. Asked at Cloudflare's own door, not by looking the
// name up: a name looked up too early stays "not found" for minutes.
async function reachable(origin) {
  const { hostname } = new URL(origin)
  for (const end = Date.now() + 15000; Date.now() < end; await new Promise((done) => setTimeout(done, 1500))) {
    const status = await new Promise((done) => {
      const req = https.get({ host: 'trycloudflare.com', servername: hostname, headers: { Host: hostname }, path: '/', timeout: 5000, agent: false }, (res) => {
        res.resume()
        done(res.statusCode)
      })
      req.on('timeout', () => req.destroy())
      req.on('error', () => done(0))
    })
    if (status && status !== 530) return true
  }
  return false
}

const cloudflare = async (port) => {
  const bin = await getCloudflared()
  console.log('Membuka tunnel Cloudflare...')
  const args = ['tunnel', '--no-autoupdate', '--config', windows ? 'NUL' : '/dev/null', '--url', 'http://127.0.0.1:' + port]
  const tunnel = await open(bin, args, {
    name: 'cloudflared',
    address: /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/,
    connected: /Registered tunnel connection/,
  })
  if (await reachable(tunnel.origin)) return { ...tunnel, server: new URL(tunnel.origin).hostname.split('.')[0] }
  tunnel.stop()
  throw Error('Cloudflare tidak membuka alamatnya')
}

// The second service: serveo.net, over the ssh that Windows 10, Windows 11 and Linux come with.
// Its key is pinned, so nobody in between can take its place.
const serveoKey = 'serveo.net ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGX8CMtRKSA58fmA3I6oat6+7Z6VUwGbzYUE5FVrA3g1'
const serveo = async (port) => {
  const dir = join(homedir(), '.cache', 'nobars'),
    known = join(dir, 'serveo-key')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await writeFile(known, serveoKey + '\n', { mode: 0o600 })
  const nothing = windows ? 'NUL' : '/dev/null'
  const options = {
    StrictHostKeyChecking: 'yes',
    UserKnownHostsFile: `"${known.replaceAll('\\', '/')}"`,
    GlobalKnownHostsFile: nothing,
    // nothing of this person's own: no keys, no agent
    IdentitiesOnly: 'yes',
    IdentityFile: 'none',
    IdentityAgent: 'none',
    // it lets everybody in, by the kind of login that may ask questions but does not
    PubkeyAuthentication: 'no',
    PasswordAuthentication: 'no',
    KbdInteractiveAuthentication: 'yes',
    NumberOfPasswordPrompts: 1,
    ExitOnForwardFailure: 'yes',
    ConnectTimeout: 10,
    ServerAliveInterval: 15,
    ServerAliveCountMax: 3,
  }
  const args = ['-F', 'none', '-T', ...Object.entries(options).flatMap(([name, value]) => ['-o', `${name}=${value}`]), '-R', '80:127.0.0.1:' + port, 'nobars@serveo.net']
  const bin = windows ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe') : 'ssh'
  const address = /https:\/\/[a-z0-9-]+\.serveousercontent\.com/
  let tunnel
  for (let tries = 1; !tunnel; tries++)
    try {
      tunnel = await open(bin, args, { name: 'ssh', address, connected: address })
    } catch (error) {
      if (tries === 3) throw error
      console.log('Belum tersambung, mencoba lagi...')
      await new Promise((done) => setTimeout(done, 3000))
    }
  // its own page stands in front of the address for a browser, so people come in through the site
  return { ...tunnel, server: new URL(tunnel.origin).hostname.split('.')[0] + '.serveo', viaSite: true }
}

export async function openTunnel(port) {
  try {
    return await cloudflare(port)
  } catch (error) {
    console.log(`Link Cloudflare sedang tidak bisa dipakai (${error.message}).\nMembuka link cadangan lewat serveo.net...`)
    return serveo(port)
  }
}
