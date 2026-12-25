// A guest who held control gets it back after a short disconnect, unless the host moved it on.
import test from 'node:test'
import assert from 'node:assert/strict'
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
