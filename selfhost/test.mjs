// Checks the built app without a tunnel or Docker: npm run selfhost && node selfhost/test.mjs
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import WebSocket from 'ws'

const root = new URL('..', import.meta.url)
const bin = fileURLToPath(new URL('dist/nobars', root))
const base = 'http://localhost:3200'
const app = spawn(bin, ['--local'], { cwd: '/', env: { PATH: '/nonexistent' }, stdio: ['ignore', 'pipe', 'inherit'] })
const exited = once(app, 'exit')
try {
  let out = ''
  for await (const text of app.stdout.setEncoding('utf8').iterator({ destroyOnReturn: false }))
    if ((out += text).includes('Ctrl+C')) break
  assert.match(out, /http:\/\/localhost:3200\n/)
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
  const old = await fetch(base + '/admin.html', { redirect: 'manual' })
  assert.deepEqual([old.status, old.headers.get('location')], [307, '/admin'])
  const part = await fetch(base + '/night.m4a', { headers: { range: 'bytes=2-5' } })
  assert.equal(part.status, 206)
  assert.equal((await part.arrayBuffer()).byteLength, 4)
  for (const path of ['/app.mjs', '/vercel.json', '/server.mjs', '/%2e%2e/app.mjs', '/nope.js'])
    assert.equal((await fetch(base + path)).status, 404, path)
  const missing = await fetch(base + '/a/b')
  assert.equal(missing.status, 404)
  assert.equal(await missing.text(), readFileSync(new URL('public/404.html', root), 'utf8'))

  const socket = new WebSocket('ws://localhost:3200/room', { origin: base })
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
  // no Docker: the shared browser is refused, nothing is started on this computer
  socket.send(JSON.stringify({ type: 'browser', action: 'navigate', url: 'https://example.com/' }))
  const answer = await until('browser')
  assert.equal(answer.active, false)
  assert.match(answer.error, /dinonaktifkan/)
  const stranger = new WebSocket('ws://localhost:3200/room', { origin: 'https://wrong.invalid' })
  await once(stranger, 'error')

  const second = spawn(bin, ['--local'], { env: {}, stdio: ['ignore', 'ignore', 'pipe'] })
  const complaint = second.stderr.setEncoding('utf8').toArray()
  assert.equal((await once(second, 'exit'))[0], 1)
  assert.match((await complaint).join(''), /Port 3200 sedang dipakai/)

  app.kill('SIGINT')
  assert.deepEqual(await exited, [0, null])
  console.log('ok')
} finally {
  app.kill('SIGKILL')
}
