// A server on somebody's own computer behind our Worker: selfhost/pipe.mjs, the real Worker in `wrangler dev`
// on port 8788 (PIPE_PORT), and a small server in place of server.mjs. Needs nothing else running.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WebSocket, WebSocketServer } from 'ws'
import { BINARY, CLOSE, TEXT, pack, unpack } from '../pipe.mjs'

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const event = (target, name) =>
  Promise.race([new Promise((done) => target.once(name, (...all) => done(all))), sleep(15000).then(() => assert.fail('no ' + name))])
const step = (text) => console.log('ok', text)

// ---- the message format
const rows = [{ kind: TEXT, ids: [1], data: 'héllo' }, { kind: BINARY, ids: [2, 70000], data: Buffer.from([1, 2, 3]) }, { kind: CLOSE, ids: [3], data: '' }]
assert.deepEqual(unpack(pack(rows)).map((r) => ({ ...r, data: Buffer.from(r.data) })), rows.map((r) => ({ ...r, data: Buffer.from(r.data) })))
assert.deepEqual(unpack(new Uint8Array()), [])
for (let cut = 1; cut < pack(rows).length; cut++) {
  const part = pack(rows).subarray(0, cut)
  try {
    assert.ok(unpack(part).length < 3)
  } catch (error) {
    assert.ok(!(error instanceof assert.AssertionError), 'read past a cut')
  }
}
assert.throws(() => unpack(new Uint8Array([9, 0, 0, 0, 0, 0])))
step('messages are packed and unpacked, damaged ones refused')

const port = process.env.PIPE_PORT || '8788',
  site = 'https://nobars.jamalkya.lol',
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

  // a page that reads repeats the Worker's word, and is not cut however much comes
  for (const guest of guests) guest.on('message', (data, binary) => !binary && String(data).startsWith('{"type":"mark"') && guest.send(String(data)))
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
  for (const list of got) while (list.some((data) => String(data).startsWith('{"type":"mark"'))) list.splice(list.findIndex((data) => String(data).startsWith('{"type":"mark"')), 1)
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
  // knowing the public name does not let anybody take its place
  const thief = new WebSocket(base + '/pipe', { headers: { 'X-Pipe-Secret': pipe.server.slice(0, 20).padEnd(64, '0') } })
  await event(thief, 'message')
  let arrived = event(room, 'connection')
  let guest = visit()
  await arrived
  // nor can another server send to our visitors
  guest.on('message', () => assert.fail('a stranger got through'))
  thief.send(pack([{ kind: TEXT, ids: [1, 2, 3, 4], data: 'x' }]))
  await sleep(300)
  thief.send(Buffer.from([1, 200]))
  assert.equal((await event(thief, 'close'))[0], 4008)
  step('strangers, dead links, thieves and damaged messages are refused')

  // the connection breaks: the same link leads here again
  closed = event(guest, 'close')
  pipe.drop()
  await closed
  for (let n = 0; said.at(-1) !== true || !said.includes(false); n++) {
    assert.ok(n < 100, 'it does not come back')
    await sleep(100)
  }
  arrived = event(room, 'connection')
  guest = visit()
  await arrived
  step('after a break the same link works again')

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
