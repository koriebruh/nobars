// api/room.js, the second way into a room, against a room server that is slow or sends too much.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { WebSocket, WebSocketServer } from 'ws'

let answer = true
const got = []
const upstream = new WebSocketServer({
  port: 0,
  host: '127.0.0.1',
  verifyClient: (_, done) => void (answer && done(true)), // or the handshake never ends
})
await new Promise((done) => upstream.on('listening', done))
process.env.NOBAR_WS_ORIGIN = 'ws://127.0.0.1:' + upstream.address().port
const { default: relay } = await import('../api/room.js')
await new Promise((done) => relay.listen(0, '127.0.0.1', done))
after(() => {
  for (const socket of upstream.clients) socket.terminate()
  upstream.close()
  relay.close()
  relay.closeAllConnections()
  setTimeout(() => process.exit(), 200).unref()
})
const visit = (origin = 'https://site.example') => {
  const socket = new WebSocket('ws://127.0.0.1:' + relay.address().port + '/api/room', { origin, headers: { Host: 'site.example' } })
  socket.on('error', () => {})
  return socket
}
const event = (target, name) => new Promise((done) => target.once(name, done))

test('messages go both ways, and the reason for a refusal arrives', async () => {
  const joined = event(upstream, 'connection'),
    visitor = visit()
  visitor.on('open', () => visitor.send('halo'))
  const room = await joined
  assert.equal(String(await event(room, 'message')), 'halo')
  room.send('hai')
  assert.equal(String(await event(visitor, 'message')), 'hai')
  room.close(4005)
  assert.equal(await event(visitor, 'close'), 4005)
})
test('another site is refused', async () => {
  assert.equal(await event(visit('https://evil.example'), 'close'), 1006)
})
test('a visitor who floods while the room server is being reached is cut off', async () => {
  answer = false
  const visitor = visit()
  await event(visitor, 'open')
  for (let n = 0; n < 60; n++) visitor.send('x'.repeat(60000))
  assert.equal(await event(visitor, 'close'), 1006)
  answer = true
})
test('a visitor who stops reading is cut off, not buffered for', async () => {
  const joined = event(upstream, 'connection'),
    visitor = visit()
  const [room] = await Promise.all([joined, event(visitor, 'open')])
  visitor._socket.pause()
  const cut = event(room, 'close')
  const timer = setInterval(() => room.readyState === 1 && room.send('x'.repeat(200_000)), 2)
  await cut
  clearInterval(timer)
})
test('a room on a friend\'s own computer is reached by its name, and nothing else is', async () => {
  for (const [ask, path] of [['?pipe=' + 'a1'.repeat(10), '/pipe/' + 'a1'.repeat(10)], ['?pipe=../admin/state', '/room'], ['', '/room']]) {
    const asked = new Promise((done) => upstream.once('connection', (_, req) => done(req.url)))
    const visitor = new WebSocket('ws://127.0.0.1:' + relay.address().port + '/api/room' + ask, { origin: 'https://site.example', headers: { Host: 'site.example' } })
    assert.equal(await asked, path)
    visitor.terminate()
  }
})
