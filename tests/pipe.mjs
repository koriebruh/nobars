// A server on somebody's own computer behind our Worker: selfhost/pipe.mjs, the real Worker in `wrangler dev`
// on port 8788 (PIPE_PORT), and a small server in place of server.mjs. Needs nothing else running.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WebSocket, WebSocketServer } from 'ws'

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const event = (target, name) =>
  Promise.race([new Promise((done) => target.once(name, (...all) => done(all))), sleep(15000).then(() => assert.fail('no ' + name))])
const step = (text) => console.log('ok', text)

const port = process.env.PIPE_PORT || '8788',
  site = 'https://nobars.vercel.app',
  state = mkdtempSync(join(tmpdir(), 'nobars-pipe-'))
const wrangler = spawn('npx', ['--yes', 'wrangler@4', 'dev', '--port', port, '--ip', '127.0.0.1', '--persist-to', state], {
  cwd: new URL('..', import.meta.url).pathname,
  detached: true,
  stdio: 'ignore',
  env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
})
const room = new WebSocketServer({ port: 0, host: '127.0.0.1' })
let pipe
try {
  for (let n = 0; !(await fetch('http://127.0.0.1:' + port).catch(() => null)); n++) {
    assert.ok(n < 200, 'wrangler dev does not start')
    await sleep(300)
  }
  const base = 'ws://127.0.0.1:' + port
  process.env.NOBAR_PIPE = base
  const { openPipe } = await import('../selfhost/pipe.mjs')
  const said = []
  pipe = await openPipe(room.address().port, site, (up) => said.push(up))
  assert.match(pipe.server, /^[a-f0-9]{20}\.nobar$/)
  const door = base + '/pipe/' + pipe.server.slice(0, 20)
  const visit = (origin = site, to = door) => {
    const socket = new WebSocket(to, { origin })
    socket.on('error', () => {})
    return socket
  }

  const seats = []
  const guests = []
  for (let n = 0; n < 2; n++) {
    const arrived = event(room, 'connection')
    guests.push(visit())
    guests[n].on('open', () => guests[n].send('halo ' + n)) // sent before the server here is even reached
    const [seat, request] = await arrived
    assert.equal(request.headers.origin, site)
    assert.equal(String((await event(seat, 'message'))[0]), 'halo ' + n)
    seats.push(seat)
  }
  step('two visitors get in, and are heard')

  const got = guests.map((guest) => {
    const list = []
    guest.on('message', (data, binary) => list.push(binary ? data : String(data)))
    return list
  })
  const frames = Array.from({ length: 60 }, (_, n) => Buffer.alloc(9000, n))
  let went = 0
  for (const frame of frames) {
    for (const seat of seats) seat.send(frame)
    seats[0].send('after ' + went++)
    await sleep(16)
  }
  await sleep(600)
  assert.deepEqual(got[1], frames)
  assert.deepEqual(got[0], frames.flatMap((frame, n) => [frame, 'after ' + n]))
  step('pictures and text arrive whole and in order')
  for (let n = 0; n < 200; n++) {
    for (const seat of seats) seat.send(Buffer.alloc(40_000, n))
    await sleep(20)
  }
  await sleep(500)
  assert.deepEqual(guests.map((guest) => guest.readyState), [1, 1])
  assert.equal(got[1].filter((data) => typeof data !== 'string').length, 260)
  step('eight megabytes for each of two readers go through')

  let closed = event(guests[1], 'close')
  seats[1].close(4005)
  assert.equal((await closed)[0], 4005)
  const left = event(seats[0], 'close')
  guests[0].close()
  await left
  step('a refusal keeps its reason, and who leaves is gone here too')

  assert.equal((await event(visit('https://evil.example'), 'close'))[0], 1006)
  assert.equal((await event(visit(site, base + '/pipe/' + '0'.repeat(20)), 'close'))[0], 4014)
  assert.equal((await event(visit(site, base + '/pipe/nobody'), 'close'))[0], 1006)
  assert.equal((await event(new WebSocket(base + '/pipe').on('error', () => {}), 'close'))[0], 1006)
  // knowing the public name lets nobody take its place, or fetch its visitors
  const strange = (more) => new WebSocket(base + '/pipe', { headers: { 'X-Pipe-Secret': '7'.repeat(64), ...more } }).on('error', () => {})
  const thief = strange()
  await event(thief, 'message')
  const told = []
  thief.on('message', (data) => told.push(String(data)))
  let arrived = event(room, 'connection')
  let guest = visit()
  await arrived
  assert.equal((await event(strange({ 'X-Pipe-Visitor': 'a'.repeat(16) }), 'close'))[0], 1006)
  assert.deepEqual(told, [])
  thief.send('hello')
  assert.equal((await event(thief, 'close'))[0], 4008)
  step('strangers, dead links and thieves are refused')

  // the line breaks: who is in stays in, and the same link leads here again
  let over = false
  guest.on('close', () => assert.ok(over, 'a friend was thrown out'))
  pipe.drop()
  for (let n = 0; said.at(-1) !== true || !said.includes(false); n++) {
    assert.ok(n < 100, 'it does not come back')
    await sleep(100)
  }
  arrived = event(room, 'connection')
  visit()
  await arrived
  step('after a break the same link works again, and nobody was thrown out')

  over = true
  closed = event(guest, 'close')
  pipe.stop()
  await closed
  assert.equal((await event(visit(), 'close'))[0], 4014)
  step('stopped, it is gone')
} finally {
  pipe?.stop()
  room.close()
  try {
    process.kill(-wrangler.pid, 'SIGKILL')
  } catch {}
  await sleep(300)
  rmSync(state, { recursive: true, force: true })
}
process.exit()
