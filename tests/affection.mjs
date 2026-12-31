// What the server lets through of "Kirim sayang": a fixed list, one friend of this room, one a second.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRooms } from '../rooms.mjs'

function setup(t) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 1e12 })
  const off = {}
  const rooms = createRooms({ frames: {}, iceServers: [], speeds: [1], creator: () => true, limits: { users: 4, rooms: 8 }, off })
  const join = (token, create, room = 'a') => {
    const on = {},
      got = []
    const add = (event, fn) => (on[event] ||= []).push(fn)
    const s = { readyState: 1, on: add, once: add, send: (m) => got.push(JSON.parse(m)), close() {}, terminate() {} }
    rooms.accept(s)
    s.say = (m) => [...on.message].at(-1)(JSON.stringify(m))
    s.say({ type: 'auth', room: room.repeat(32), token: token.repeat(32), create })
    s.id = got.find((m) => m.type === 'init').id
    s.say({ type: 'profile', name: 'Orang ' + token })
    s.heard = () => got.filter((m) => m.type === 'affection').map((m) => m.what)
    s.got = got
    return s
  }
  const give = (from, to, what) => from.say({ type: 'affection', to: to.id, what })
  return { off, join, give, later: (ms = 1000) => t.mock.timers.tick(ms) }
}

test('a hug reaches one friend, under the name the server knows', (t) => {
  const { join, give, later } = setup(t)
  const a = join('b', true),
    b = join('c'),
    c = join('d')
  assert.equal(a.got[0].affection, true, 'pages are told that this server can do it')
  for (const what of ['heart', 'hug', 'kiss', 'missyou']) {
    a.say({ type: 'affection', to: b.id, what, name: 'Palsu', from: c.id, extra: 'x' })
    later()
  }
  assert.deepEqual(b.heard(), ['heart', 'hug', 'kiss', 'missyou'])
  assert.deepEqual(b.got.at(-1), { type: 'affection', what: 'missyou', from: a.id, name: 'Orang b' })
  assert.deepEqual([a.heard(), c.heard()], [[], []])
})

test('malformed ones go nowhere and break nothing', (t) => {
  const { join, give, later } = setup(t)
  const a = join('b', true),
    b = join('c'),
    elsewhere = join('d', true, 'e')
  for (const what of [undefined, null, '', 'both', 'HUG', ['hug'], { what: 'hug' }, 1, '__proto__', 'x'.repeat(9999)]) {
    a.say({ type: 'affection', to: b.id, what })
    later()
  }
  for (const to of [undefined, null, '', a.id, elsewhere.id, 'x', [b.id], { id: b.id }, 0, true])
    for (const what of ['hug', 'hold', 'release']) {
      a.say({ type: 'affection', to, what })
      later()
    }
  for (const s of [a, b, elsewhere]) assert.deepEqual(s.heard(), [])
  give(a, b, 'hug')
  assert.deepEqual(b.heard(), ['hug'], 'and it still works afterwards')
})

test('one a second, also when the kinds and the friends change', (t) => {
  const { join, give, later } = setup(t)
  const a = join('b', true),
    b = join('c'),
    c = join('d')
  for (let n = 0; n < 50; n++) for (const what of ['heart', 'hug', 'hold']) for (const to of [b, c]) give(a, to, what)
  assert.deepEqual([b.heard(), c.heard()], [['heart'], []])
  later(999)
  give(a, b, 'hug')
  assert.equal(b.heard().length, 1)
  later(1)
  give(a, b, 'hug')
  assert.deepEqual(b.heard(), ['heart', 'hug'])
  give(b, a, 'kiss')
  assert.deepEqual(a.heard(), ['kiss'], 'a friend has a second of their own')
})

test('two who hold at the same time share the heart, once', (t) => {
  const { join, give, later } = setup(t)
  const a = join('b', true),
    b = join('c'),
    c = join('d')
  give(a, b, 'hold')
  assert.deepEqual(b.heard(), ['hold'])
  give(c, a, 'hold')
  assert.deepEqual(b.heard(), ['hold'], 'somebody else holding does not count')
  give(b, a, 'hold')
  assert.deepEqual([a.heard(), b.heard(), c.heard()], [['hold', 'both'], ['hold', 'both'], []])
  give(a, b, 'release')
  give(b, a, 'release')
  assert.deepEqual([a.heard().length, b.heard().length], [2, 2], 'letting go afterwards says nothing')

  later()
  give(a, b, 'hold')
  give(a, b, 'release') // within the second: it must not be lost
  for (let n = 0; n < 50; n++) give(a, b, 'release')
  assert.deepEqual(b.heard().slice(2), ['hold', 'release'])
  give(b, a, 'hold')
  assert.equal(a.heard().at(-1), 'hold', 'let go before the other held')

  later(12001)
  give(a, b, 'hold')
  assert.equal(b.heard().at(-1), 'hold', 'a hold that was never let go runs out')
  a.leave()
  assert.ok(!b.heard().slice(2).includes('both'))
  b.say({ type: 'affection', to: a.id, what: 'hug' })
})

test('nothing while the admin has the chat off', (t) => {
  const { off, join, give, later } = setup(t)
  const a = join('b', true),
    b = join('c')
  off.noChat = true
  for (const what of ['hug', 'hold', 'release']) give(a, b, what), later()
  assert.deepEqual(b.heard(), [])
  off.noChat = false
  give(a, b, 'hug')
  assert.deepEqual(b.heard(), ['hug'])
})
