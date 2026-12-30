// A guest who held control gets it back after a short disconnect, unless the host moved it on.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRooms } from '../rooms.mjs'

const room = 'a'.repeat(32)
function join(rooms, token, create) {
  const on = {},
    got = []
  const add = (event, fn) => (on[event] ||= []).push(fn)
  const s = { readyState: 1, on: add, once: add, send: (t) => got.push(JSON.parse(t)), close() {}, terminate() {} }
  rooms.accept(s)
  s.say = (m) => [...on.message].at(-1)(JSON.stringify(m))
  s.say({ type: 'auth', room, token: token.repeat(32), create })
  s.id = got.find((m) => m.type === 'init').id
  s.got = got
  s.control = () => got.filter((m) => m.type === 'roles').at(-1).control
  return s
}

test('control comes back to the guest who lost the connection', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const rooms = createRooms({ frames: {}, iceServers: [], speeds: [1], creator: () => true, limits: { users: 4, rooms: 8 } })
  const host = join(rooms, 'b', true)
  let guest = join(rooms, 'c')
  host.say({ type: 'grant', to: guest.id })
  assert.equal(guest.control(), true)
  guest.leave()
  guest = join(rooms, 'c')
  assert.equal(guest.control(), true)
  guest.leave()
  host.say({ type: 'grant', to: host.id })
  assert.equal(join(rooms, 'c').control(), false)
})

test('control does not come back to a screen shared while they were away', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const rooms = createRooms({ frames: {}, iceServers: [], speeds: [1], creator: () => true, limits: { users: 4, rooms: 8 } })
  const host = join(rooms, 'b', true)
  const guest = join(rooms, 'c')
  host.say({ type: 'grant', to: guest.id })
  guest.leave()
  host.say({ type: 'share', on: true })
  assert.equal(join(rooms, 'c').control(), false)
})

test('friends hear which face add-on somebody wears, but only one that exists', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const rooms = createRooms({ frames: {}, iceServers: [], speeds: [1], creator: () => true, limits: { users: 4, rooms: 8 } })
  const host = join(rooms, 'b', true),
    guest = join(rooms, 'c')
  const heard = () => host.got.filter((m) => m.type === 'profile').at(-1).peer
  guest.say({ type: 'profile', name: 'Ani', cam: true, sticker: 'cat' })
  assert.equal(heard().sticker, 'cat')
  // also whoever comes in later
  assert.equal(join(rooms, 'd').got.find((m) => m.type === 'init').peers.find((p) => p.id === guest.id).sticker, 'cat')
  // a page from before this leaves it out; nothing else in the message is lost with a bad one
  for (const sticker of [undefined, null, '', 'Cat', '../../x', ['cat'], { a: 1 }, 7, '__proto__', 'x'.repeat(9999)]) {
    guest.say({ type: 'profile', name: 'Ani', cam: true, sticker })
    assert.equal(heard().sticker, '')
    assert.ok(heard().cam && heard().name === 'Ani')
  }
})

// ---- a scheduled room: the key is made from a secret of the planner, who is the host whatever happened before
const secret = '5e'.repeat(16),
  planned = createHash('sha256').update(secret).digest('hex').slice(0, 32)
function visit(rooms, token, extra) {
  const on = {},
    got = []
  const add = (event, fn) => (on[event] ||= []).push(fn)
  const s = { readyState: 1, got, on: add, once: add, send: (t) => got.push(JSON.parse(t)), close: (code) => (s.code ??= code), terminate() {} }
  rooms.accept(s)
  s.say = (m) => [...on.message].at(-1)(JSON.stringify(m))
  s.say({ type: 'auth', room: planned, token: token.repeat(32), ...extra })
  s.id = got.find((m) => m.type === 'init')?.id
  s.roles = () => got.filter((m) => m.type === 'roles').at(-1)
  return s
}
const setup = (t, extra) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const stored = []
  const rooms = createRooms({ frames: {}, iceServers: [], speeds: [1], creator: () => true, limits: { users: 4, rooms: 8 }, onRoom: (key, room) => stored.push(room), ...extra })
  return { rooms, stored }
}

test('the planner of a room becomes its host, also when a guest opened it first and filled it', (t) => {
  const { rooms, stored } = setup(t)
  const thief = visit(rooms, 'b', { create: true })
  const guests = ['c', 'd', 'e'].map((token) => visit(rooms, token))
  thief.say({ type: 'grant', to: guests[0].id })
  assert.equal(visit(rooms, 'f').code, 4002, 'full for everybody else')
  const planner = visit(rooms, 'a', { create: true, proof: secret })
  assert.deepEqual([planner.roles().host, planner.roles().control, planner.roles().holder], [true, true, planner.id])
  for (const s of guests) assert.deepEqual([s.roles().host, s.roles().control], [false, false])
  assert.equal(thief.code, 4002, 'five people in a room for four')
  assert.equal(rooms.rooms.get(planned).members.size, 4)
  assert.equal(stored.at(-1).host, 'a'.repeat(32), 'a restart brings the planner back as the host')
  // a guest whose connection dropped finds the seat free
  guests[2].leave()
  assert.equal(visit(rooms, 'e').code, undefined)
  planner.say({ type: 'kick', to: guests[1].id })
  assert.equal(guests[1].code, 4009)
  for (const s of [thief, ...guests]) assert.ok(!JSON.stringify(s.got).includes(secret), 'the secret reached a guest')
  assert.ok(!JSON.stringify([planner.got, stored]).includes(secret))
})

test('the first host loses every right on the same connection, and one proof does not fill a room without end', (t) => {
  const { rooms } = setup(t)
  const thief = visit(rooms, 'b', { create: true }),
    guest = visit(rooms, 'c')
  const planner = visit(rooms, 'a', { proof: secret })
  assert.equal(thief.code, undefined, 'there was room for both')
  assert.deepEqual([thief.roles().host, thief.roles().control], [false, false])
  for (const m of [{ type: 'grant', to: thief.id }, { type: 'kick', to: guest.id }, { type: 'kick', to: planner.id }, { type: 'title', title: 'punyaku' }]) thief.say(m)
  assert.equal(planner.roles().holder, planner.id)
  assert.deepEqual([guest.code, planner.code], [undefined, undefined])
  assert.ok(!planner.got.some((m) => m.type === 'title'))
  thief.leave()
  assert.deepEqual([planner.roles().host, planner.roles().control], [true, true])
  for (let n = 0; n < 12; n++) visit(rooms, n.toString(16), { proof: secret })
  assert.ok(rooms.rooms.get(planned).members.size <= 4, 'people: ' + rooms.rooms.get(planned).members.size)
})

test('friends thrown out by the first host may come back, people removed by the admin may not', (t) => {
  const { rooms, stored } = setup(t)
  const thief = visit(rooms, 'b', { create: true })
  const friend = visit(rooms, 'c'),
    removed = visit(rooms, 'd')
  thief.say({ type: 'kick', to: friend.id })
  const room = rooms.rooms.get(planned)
  rooms.ban(room, [...room.members].find((c) => c.id === removed.id), 4013)
  visit(rooms, 'a', { proof: secret })
  assert.deepEqual(stored.at(-1).banned, [['d'.repeat(32), 4013]])
  assert.equal(visit(rooms, 'c').code, undefined)
  assert.equal(visit(rooms, 'd').code, 4013)
})

test('a planner who was thrown out gets back in, also after a restart, and one write is enough', (t) => {
  const { rooms, stored } = setup(t)
  const thief = visit(rooms, 'b', { create: true })
  const planner = visit(rooms, 'a')
  thief.say({ type: 'kick', to: planner.id })
  assert.equal(visit(rooms, 'a').code, 4009)
  const { rooms: next, stored: later } = setup({ mock: { timers: { enable() {} } } })
  next.restore(planned, stored.at(-1))
  const back = visit(next, 'a', { proof: secret })
  assert.equal(back.roles().host, true)
  assert.deepEqual([later.length, later[0].host, later[0].banned], [1, 'a'.repeat(32), []])
  back.leave()
  // from now on the seat is enough, and proving it again changes nothing
  assert.equal(visit(next, 'a').roles().host, true)
  assert.equal(visit(next, 'a', { proof: secret }).roles().host, true)
  assert.equal(later.length, 1)
  // a page that lost its place to a newer tab stays out, with the proof too
  visit(next, 'a', { proof: secret, tab: '1'.repeat(32) })
  assert.equal(visit(next, 'a', { proof: secret, tab: '2'.repeat(32), rejoin: true }).code, 4010)
})

test('nothing but the right secret counts, and it does not overrule the admin of the server', (t) => {
  const { rooms, stored } = setup(t, { staff: (key, token) => token === '9'.repeat(32) })
  const host = visit(rooms, 'b', { create: true })
  for (const proof of [undefined, null, '', 1, {}, [secret], secret.toUpperCase(), secret + ' ', planned, 'c'.repeat(32), 'x'.repeat(1e5)]) {
    const s = visit(rooms, 'a', { proof })
    assert.equal(s.roles().host, false, String(proof).slice(0, 40))
    s.leave()
  }
  assert.equal(visit(rooms, '9', { proof: secret }).roles().host, false, 'the seat of the admin')
  assert.equal(stored.length, 1)
  assert.equal(host.roles().host, true)
  const planner = visit(rooms, 'a')
  rooms.ban(rooms.rooms.get(planned), [...rooms.rooms.get(planned).members].find((c) => c.id === planner.id), 4013)
  assert.equal(visit(rooms, 'a', { proof: secret }).code, 4013)
})

test('the shared browser belongs to the planner after a takeover', (t) => {
  const { rooms } = setup(t)
  const thief = visit(rooms, 'b', { create: true })
  const room = rooms.rooms.get(planned)
  let stopped = 0
  room.browser = { info: {}, stream() {}, write() {}, stop: () => stopped++ }
  const planner = visit(rooms, 'a', { proof: secret })
  thief.say({ type: 'exit' })
  thief.leave()
  t.mock.timers.tick(31000)
  assert.equal(stopped, 0, 'the first one still ends the browser')
  planner.leave()
  t.mock.timers.tick(31000)
  assert.ok(stopped > 0)
})

test('the log says who came and went, without the room key or a token', () => {
  const lines = []
  const rooms = createRooms({ frames: {}, iceServers: [], speeds: [1], creator: () => true, limits: { users: 4, rooms: 8 }, log: (l) => lines.push(l) })
  const key = 'a'.repeat(32)
  const enter = (token, create) => {
    const on = {}
    const s = { readyState: 1, bufferedAmount: 0, device: 'Android', send() {}, close() {}, terminate() {}, on: (e, f) => (on[e] = f), once: (e, f) => (on[e] = f) }
    rooms.accept(s)
    on.message(JSON.stringify({ type: 'auth', room: key, create, token }))
    return s
  }
  const first = enter('b'.repeat(32), true)
  enter('c'.repeat(32), false).leave()
  first.leave()
  rooms.drop(key) // its timer would keep this process alive
  assert.deepEqual(lines.map((l) => [l.what, l.here, l.device]), [['in', 1, 'Android'], ['in', 2, 'Android'], ['out', 1, 'Android'], ['out', 0, 'Android']])
  assert.equal(new Set(lines.map((l) => l.room)).size, 1)
  assert.doesNotMatch(JSON.stringify(lines), /a{8}|b{8}|c{8}/)
})
