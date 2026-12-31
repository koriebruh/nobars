// Checks the built app without a tunnel: npm run selfhost && node selfhost/test.mjs
// The internet part of --status is checked against a stand-in for the tunnel on this computer.
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import WebSocket from 'ws'
import { writeStatus } from './status.mjs'
import { testBrowser } from './test-browser.mjs'

const root = new URL('..', import.meta.url)
const bin = fileURLToPath(new URL('dist/nobars', root))
const base = 'http://localhost:3240'
// a home of its own: the status note of an app that really runs here is not touched
const home = mkdtempSync(join(tmpdir(), 'nobars-test-'))
const env = { PATH: '/nonexistent', HOME: home, PORT: '3240', NOBAR_BROWSER: 'off' }
const noteFile = (port) => join(home, '.cache/nobars', `status-${port}.json`)
const check = async (port, what = '--status') => {
  const child = spawn(bin, [what], { env: { ...env, ...(port && { PORT: String(port) }) } })
  const [out, err, [code]] = await Promise.all([
    child.stdout.setEncoding('utf8').toArray(),
    child.stderr.setEncoding('utf8').toArray(),
    once(child, 'exit'),
  ])
  assert.equal(err.join(''), '')
  assert.doesNotMatch(out.join(''), /[a-f0-9]{64}|host=/)
  return [code, out.join('')]
}
const started = async (child) => {
  let out = ''
  for await (const text of child.stdout.setEncoding('utf8').iterator({ destroyOnReturn: false }))
    if ((out += text).includes('Ctrl+C')) return out
}
const app = spawn(bin, ['--local'], { cwd: '/', env, stdio: ['ignore', 'pipe', 'inherit'] })
const exited = once(app, 'exit')
try {
  const out = await started(app)
  assert.match(out, /http:\/\/localhost:3240\n/)
  assert.match(out, /Browser bersama: MATI/)
  assert.doesNotMatch(out, /[a-f0-9]{64}/)

  const same = async (path, file) => {
    const res = await fetch(base + path)
    assert.equal(res.status, 200, path)
    assert.ok(Buffer.from(await res.arrayBuffer()).equals(readFileSync(new URL('public/' + file, root))), path)
    return res
  }
  const page = await same('/', 'index.html')
  assert.match(page.headers.get('content-security-policy'), /default-src 'self'/)
  await same('/app.js', 'app.js')
  await same('/booth/layout.json', 'booth/layout.json')
  await same('/vision/vision_wasm_internal.wasm', 'vision/vision_wasm_internal.wasm')
  await same('/admin', 'admin.html')
  await same('/server', 'server.html')
  for (const path of ['/admin', '/server']) {
    const old = await fetch(base + path + '.html', { redirect: 'manual' })
    assert.deepEqual([old.status, old.headers.get('location')], [307, path])
  }
  const part = await fetch(base + '/night.m4a', { headers: { range: 'bytes=2-5' } })
  assert.equal(part.status, 206)
  assert.equal((await part.arrayBuffer()).byteLength, 4)
  for (const path of ['/app.mjs', '/vercel.json', '/server.mjs', '/%2e%2e/app.mjs', '/nope.js'])
    assert.equal((await fetch(base + path)).status, 404, path)
  const missing = await fetch(base + '/a/b')
  assert.equal(missing.status, 404)
  assert.equal(await missing.text(), readFileSync(new URL('public/404.html', root), 'utf8'))

  const socket = new WebSocket('ws://localhost:3240/room', { origin: base })
  await once(socket, 'open')
  const hex = () => randomBytes(16).toString('hex')
  const inbox = []
  socket.on('message', (m) => inbox.push(JSON.parse(m)))
  socket.send(JSON.stringify({ type: 'auth', token: hex(), room: hex(), create: true }))
  const until = async (type) => {
    while (!inbox.some((m) => m.type === type)) await once(socket, 'message')
    return inbox.find((m) => m.type === type)
  }
  await until('roles')
  // switched off: the shared browser is refused, nothing is started on this computer
  socket.send(JSON.stringify({ type: 'browser', action: 'navigate', url: 'https://example.com/' }))
  const answer = await until('browser')
  assert.equal(answer.active, false)
  assert.match(answer.error, /dinonaktifkan/)
  const stranger = new WebSocket('ws://localhost:3240/room', { origin: 'https://wrong.invalid' })
  await once(stranger, 'error')

  // ---- --status of the running app
  const good = readFileSync(noteFile(3240), 'utf8')
  assert.equal(statSync(noteFile(3240)).mode & 0o777, 0o600)
  let [code, says] = await check()
  assert.equal(code, 0, says)
  assert.match(says, /BERJALAN di port 3240, sejak .*20\d\d/)
  assert.match(says, /hanya untuk komputer ini/)
  assert.match(says, /Browser bersama: mati/)
  // the room made above is counted within some seconds
  for (let i = 0; !says.includes('Ruang: 1, orang di dalamnya: 1'); i++) {
    assert.ok(i < 8, says)
    await new Promise((done) => setTimeout(done, 1000))
    ;[, says] = await check()
  }

  // a stand-in for the tunnel: reachable, broken, silent, gone
  let reply = 200
  const fake = http.createServer((req, res) => reply && res.writeHead(reply).end('x')).listen(0, '127.0.0.1')
  await once(fake, 'listening')
  const origin = 'http://127.0.0.1:' + fake.address().port
  const withOrigin = async (origin) => {
    writeFileSync(noteFile(3240), JSON.stringify({ ...JSON.parse(good), origin }))
    const [code, says] = await check()
    assert.equal(code, 0, 'it still runs')
    return says
  }
  assert.ok((await withOrigin(origin)).includes(`Alamat internet: bisa dibuka (${origin})`))
  // even a note with a host link in it does not get the key printed: check() looks for it
  assert.match(await withOrigin(`${origin}/#host=${'ab'.repeat(32)}`), /bisa dibuka/)
  reply = 530
  assert.match(await withOrigin(origin), /TIDAK bisa dibuka, tunnel-nya putus/)
  reply = 0
  const before = Date.now()
  assert.match(await withOrigin(origin), /TIDAK terjangkau/)
  assert.ok(Date.now() - before < 15000, 'does not wait for ever')
  fake.closeAllConnections()
  fake.close()
  assert.match(await withOrigin(origin), /TIDAK terjangkau/)
  assert.match(await withOrigin('https://nobars-test.invalid'), /TIDAK terjangkau/)

  // notes that say nothing about the app on the port
  const changed = (change) => JSON.stringify({ ...JSON.parse(good), ...change })
  const useless = ['', '{', 'null', '[]', '{}', '"x"', good.slice(0, 40)]
  for (const text of [...useless, changed({ born: '1' }), changed({ pid: 4194999 }), changed({ pid: '../1' })]) {
    writeFileSync(noteFile(3240), text)
    ;[code, says] = await check()
    assert.equal(code, 1, text)
    assert.match(says, /Port 3240 dipakai program lain/, text)
  }
  writeFileSync(noteFile(3240), changed({ version: '\x1b[31mx', since: -5, rooms: 'a' }))
  ;[code, says] = await check()
  assert.equal(code, 0)
  assert.ok(!says.includes('\x1b'), 'nothing in the note reaches the terminal unchecked')
  // hangs: the process is there but does not answer
  writeFileSync(noteFile(3240), good)
  app.kill('SIGSTOP')
  ;[code, says] = await check()
  app.kill('SIGCONT')
  assert.equal(code, 1)
  assert.match(says, /tidak menjawab/)

  // ---- --status of ports without the app
  ;[code, says] = await check(3241)
  assert.equal(code, 1)
  assert.match(says, /TIDAK berjalan di port 3241\.\nJalankan: PORT=3241 \.\/nobars/)
  const silent = createServer(() => {}).listen(3241, '127.0.0.1')
  await once(silent, 'listening')
  ;[code, says] = await check(3241)
  assert.equal(code, 1)
  assert.match(says, /Port 3241 dipakai program lain/)
  silent.close()
  for (const HOME of ['', 'sini']) assert.equal(spawnSync(bin, ['--stop'], { env: { ...env, HOME } }).status, 2, 'HOME=' + HOME)
  for (const PORT of ['99999', '-1', '3.5', '33oo', '0']) assert.equal(spawnSync(bin, ['--status'], { env: { ...env, PORT } }).status, 2, PORT)
  assert.match(execFileSync(bin, ['--help'], { env, encoding: 'utf8' }), /--status/)

  // ---- another one on its own port, killed the hard way: its note stays behind and fools nobody
  const doomed = spawn(bin, ['--local'], { env: { ...env, PORT: '3241' }, stdio: ['ignore', 'pipe', 'inherit'] })
  await started(doomed)
  assert.equal((await check(3241))[0], 0)
  doomed.kill('SIGKILL')
  await once(doomed, 'exit')
  assert.ok(statSync(noteFile(3241)))
  ;[code, says] = await check(3241)
  assert.equal(code, 1)
  assert.match(says, /TIDAK berjalan/)

  // ---- --stop: only ever the process that wrote the note
  {
    const running = async (HOME = home) => {
      const child = spawn(bin, ['--local'], { env: { ...env, HOME, PORT: '3241' }, stdio: ['ignore', 'pipe', 'inherit'] })
      await started(child)
      return child
    }
    let target = await running()
    let gone = once(target, 'exit')
    assert.deepEqual(await check(3241, '--stop'), [0, "Nobar's di port 3241 sudah dimatikan.\n"])
    assert.deepEqual(await gone, [0, null])
    assert.equal((await check(3241))[0], 1)
    assert.deepEqual(await check(3241, '--stop'), [0, "Nobar's memang tidak berjalan di port 3241.\n"])
    // a stale note whose pid now belongs to somebody else's process
    const bystander = spawn('/bin/sleep', ['60'])
    let died = false
    bystander.on('exit', () => (died = true))
    for (const born of [JSON.parse(good).born, '1', '', JSON.parse(good).born.split(':')[0] + ':1']) {
      writeFileSync(noteFile(3241), changed({ pid: bystander.pid, born }))
      assert.match((await check(3241, '--stop'))[1], /memang tidak berjalan/)
    }
    for (const pid of [0, -1, 1, '1', null, 1.5]) {
      writeFileSync(noteFile(3241), changed({ pid }))
      assert.match((await check(3241, '--stop'))[1], /memang tidak berjalan/)
    }
    // the start of our own process, but from an earlier boot
    target = await running()
    const real = readFileSync(noteFile(3241), 'utf8')
    const earlier = JSON.parse(real).born.replace(/^[^:]+/, '00000000-0000-0000-0000-000000000000')
    writeFileSync(noteFile(3241), JSON.stringify({ ...JSON.parse(real), born: earlier }))
    let [code, says] = await check(3241, '--stop')
    assert.equal(code, 1)
    assert.match(says, /dipakai program lain.*\nTidak ada yang dimatikan/)
    // the port belongs to a program without a note
    rmSync(noteFile(3241))
    assert.equal((await check(3241, '--stop'))[0], 1)
    assert.ok(target.exitCode === null && target.signalCode === null, 'left alone')
    // twice at the same moment, and one that hangs
    writeFileSync(noteFile(3241), real)
    target.kill('SIGSTOP')
    ;[code, says] = await check(3241, '--stop')
    assert.equal(code, 1)
    assert.ok(says.includes('kill -9 ' + target.pid))
    gone = once(target, 'exit')
    target.kill('SIGCONT')
    await gone
    target = await running()
    for (const [code] of await Promise.all([check(3241, '--stop'), check(3241, '--stop')])) assert.equal(code, 0)
    assert.ok(!died, 'the bystander was never touched')
    bystander.kill()
    writeFileSync(noteFile(3241), changed({ born: '1' }))
  }

  // ---- the writer itself, given a whole host link: only the origin is kept
  process.env.HOME = home
  const own = writeStatus(3242, '1.0.0')
  assert.match((await check(3242))[1], /sedang disiapkan/)
  own.update({ ready: true, origin: `https://red-fox.trycloudflare.com/#host=${'cd'.repeat(32)}` })
  assert.equal(JSON.parse(readFileSync(noteFile(3242), 'utf8')).origin, 'https://red-fox.trycloudflare.com')
  assert.doesNotMatch(readFileSync(noteFile(3242), 'utf8'), /[a-f0-9]{64}|host=/)
  own.remove()
  own.update({ rooms: 9 })
  assert.throws(() => statSync(noteFile(3242)), 'removed, and not written again')
  // the next app on the port has a note of its own, which the old one leaves alone
  writeFileSync(noteFile(3242), good)
  own.remove()
  assert.equal(readFileSync(noteFile(3242), 'utf8'), good)
  rmSync(noteFile(3242))
  // nowhere to write: a warning, and the app goes on
  const blocked = join(home, 'blocked')
  mkdirSync(blocked)
  writeFileSync(join(blocked, '.cache'), '')
  const stubborn = spawn(bin, ['--local'], { env: { ...env, HOME: blocked, PORT: '3241' }, stdio: ['ignore', 'pipe', 'pipe'] })
  const warning = stubborn.stderr.setEncoding('utf8').toArray()
  await started(stubborn)
  stubborn.kill('SIGTERM')
  assert.match((await warning).join(''), /--status tidak akan mengenali/)

  // ---- somebody asks while the internet link is still being opened
  // in a home of its own: stopped this early, it leaves its note and half a download
  const opening = spawn(bin, [], { env: { ...env, HOME: join(home, 'opening'), PORT: '3243' }, stdio: ['ignore', 'ignore', 'inherit'] })
  try {
    for (let i = 0; i < 100 && opening.exitCode === null; i++) {
      await new Promise((done) => setTimeout(done, 50))
      const answer = await fetch('http://127.0.0.1:3243/').catch(() => {})
      if (!answer) continue
      assert.equal(answer.status, 503)
      await new Promise((done) => setTimeout(done, 300))
      break
    }
    assert.equal(opening.exitCode, null, 'a request while the link opens stops the app')
  } finally {
    opening.kill('SIGTERM')
  }

  // ---- what the download page hands out
  const dist = fileURLToPath(new URL('dist/', root))
  const sums = readFileSync(dist + 'SHA256SUMS.txt', 'utf8').trim().split('\n').map((line) => line.split('  '))
  for (const [sum, name] of sums) assert.equal(createHash('sha256').update(readFileSync(dist + name)).digest('hex'), sum)
  const [packed, zipped] = sums.map(([, name]) => name)
  assert.match(execFileSync('tar', ['-tvzf', dist + packed], { encoding: 'utf8' }), /^-rwxr-xr-x 0\/0 .* nobars\n$/)
  assert.equal(execFileSync('unzip', ['-Z1', dist + zipped], { encoding: 'utf8' }), 'nobars.exe\n')
  const { version } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'))
  const offer = readFileSync(new URL('public/server.html', root), 'utf8')
  const offers = [...offer.matchAll(/Versi ([\d.]+), unduhan (\d+) MB/g)]
  for (const [n, name] of [zipped, packed].entries()) {
    assert.equal(offers[n][1], version, 'the version on /server')
    assert.ok(Math.abs(offers[n][2] - statSync(dist + name).size / 1e6) < 2, 'the size on /server: ' + name)
  }

  const second = spawn(bin, ['--local'], { env, stdio: ['ignore', 'ignore', 'pipe'] })
  const complaint = second.stderr.setEncoding('utf8').toArray()
  assert.equal((await once(second, 'exit'))[0], 1)
  assert.match((await complaint).join(''), /Port 3240 sedang dipakai/)

  app.kill('SIGINT')
  assert.deepEqual(await exited, [0, null])
  assert.deepEqual(readdirSync(join(home, '.cache/nobars')), ['status-3241.json'], 'the note is gone')
  assert.equal((await check())[0], 1)
  // the sound of a page needs the sound server of this computer; nothing is heard
  const sound = Object.fromEntries(Object.entries(process.env).filter(([name]) => /^(XDG_RUNTIME_DIR|PULSE_.*)$/.test(name)))
  await testBrowser(bin, { ...env, ...sound, NOBAR_BROWSER: '' }, home, 3243)
  console.log('ok')
} finally {
  app.kill('SIGKILL')
  rmSync(home, { recursive: true, force: true })
}
