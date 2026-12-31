// What the Cloudflare demo server costs against the free daily quotas, counted on the real Durable
// Object class with a fake storage and fake sockets.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

const { outputFiles } = await build({
  entryPoints: [new URL('../cloudflare/worker.js', import.meta.url).pathname],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
})
const { default: worker, Hub } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))

// rooms wait half an hour before they go: that must not keep this test running
for (const name of ['setTimeout', 'setInterval']) {
  const real = globalThis[name]
  globalThis[name] = (...args) => real(...args).unref()
}
class Fake extends EventTarget {
  accept() {}
  send() {}
  close(code) {
    this.code ??= code
  }
  hear(message) {
    this.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify(message) }))
  }
}
let last
globalThis.WebSocketPair = class {
  constructor() {
    this[0] = new Fake()
    this[1] = last = new Fake()
  }
}
// Node refuses status 101
globalThis.Response = class {
  constructor(body, { status = 200, headers } = {}) {
    Object.assign(this, { body, status, headers: new Headers(headers) })
  }
}
async function hub(stored = {}) {
  const data = new Map(Object.entries(stored)),
    counted = { writes: 0, data }
  let ready
  const storage = {
    get: async (key) => data.get(key),
    put: async (key, value) => (counted.writes++, void data.set(key, structuredClone(value))),
    delete: async (key) => (counted.writes++, data.delete(key)),
    list: async ({ prefix }) => new Map([...data].filter(([key]) => key.startsWith(prefix))),
  }
  const object = new Hub(
    { storage, blockConcurrencyWhile: (fn) => (ready = fn()) },
    { WEB_ORIGIN: 'https://site.example', ADMIN_KEY: 'k' },
  )
  await ready
  return { object, counted }
}
const today = () => new Date().toISOString().slice(0, 10)
const from = (ip, path = '/room', init) =>
  new Request('https://server.example' + path, { ...init, headers: { 'CF-Connecting-IP': ip } })
const hex = (n) => n.toString(16).padStart(32, '0')

test('one connection writes at most four rows, and refusals write none', async () => {
  const { object, counted } = await hub()
  await object.fetch(from('10.0.0.1'))
  const host = last
  host.hear({ type: 'auth', room: hex(1), token: hex(1), create: true })
  assert.equal(counted.writes, 1)
  for (let n = 2; n < 20; n++) {
    await object.fetch(from('10.0.1.' + n))
    const guest = last
    guest.hear({ type: 'auth', room: hex(1), token: hex(n) })
    const id = [...object.hub.rooms.get(hex(1)).members].at(-1).id
    host.hear({ type: 'kick', to: id })
    assert.equal(guest.code, 4009)
    assert.equal(counted.writes, n) // the ban
  }
  host.dispatchEvent(new Event('close'))
  object.hub.drop(hex(1))
  assert.equal(counted.writes, 19 + 2) // the usage, and the room gone
  assert.equal(counted.data.get('usage').connections, 19)

  const before = counted.writes
  for (let n = 0; n < 200; n++) await object.fetch(from('10.0.0.9'))
  assert.equal(last.code, 4008)
  // 8 sockets were let in, 192 were not
  assert.ok(counted.writes - before <= 1, 'refused connections were written down')
})

test('a planner who takes a scheduled room back costs one write, and stays the host after a restart', async () => {
  const { createHash } = await import('node:crypto')
  const proof = hex(77),
    room = createHash('sha256').update(proof).digest('hex').slice(0, 32)
  const enter = async (object, n, extra) => {
    await object.fetch(from('10.0.0.' + n))
    const socket = last
    socket.send = (text) => {
      const m = JSON.parse(text)
      if (m.type === 'roles') socket.host = m.host
    }
    socket.hear({ type: 'auth', room, token: hex(n), ...extra })
    return socket
  }
  const { object, counted } = await hub()
  const thief = await enter(object, 1, { create: true })
  assert.equal(thief.host, true)
  assert.equal(counted.writes, 1)
  for (let n = 0; n < 3; n++) assert.equal((await enter(object, 2, { create: true, proof })).host, true)
  assert.equal(thief.host, false)
  assert.equal(counted.writes, 2)
  assert.ok(!JSON.stringify([...counted.data]).includes(proof), 'the secret is stored')
  const { object: next, counted: later } = await hub(Object.fromEntries(counted.data))
  assert.equal((await enter(next, 1)).host, false)
  assert.equal((await enter(next, 2)).host, true)
  assert.equal(later.writes, 0)
})

// not a Request: that drops some of these headers
const visitor = (ip) => ({
  url: 'https://server.example/room',
  headers: new Headers({ 'CF-Connecting-IP': ip, Upgrade: 'websocket', Origin: 'https://site.example' }),
})
test('an address that keeps knocking stops costing Durable Object requests', async () => {
  const { object } = await hub()
  const env = { WEB_ORIGIN: 'https://site.example', HUB: { idFromName() {}, get: () => object } }
  for (let n = 0; n < 70; n++) await worker.fetch(visitor('10.0.0.7'), env)
  assert.equal(last.code, 4008)
  assert.equal(object.usage.requests, 60)
  await worker.fetch(visitor('10.0.0.8'), env)
  assert.equal(object.usage.requests, 61, 'somebody else is kept out too')
})

test('visitors stop before the quota does, whatever the settings say, and the admin still gets in', async () => {
  const usage = { day: today(), connections: 0, messages: 0, requests: 79_999, by: {} }
  const { object } = await hub({ usage })
  const env = { WEB_ORIGIN: 'https://site.example', ADMIN_KEY: 'k', HUB: { idFromName() {}, get: () => object } }
  await worker.fetch(visitor('10.0.0.1'), env)
  assert.equal(last.code, 4012)
  const reached = object.usage.requests
  await worker.fetch(visitor('10.0.0.1'), env)
  assert.equal(last.code, 4012)
  assert.equal(object.usage.requests, reached, 'a full server is still asked')
  const state = await worker.fetch(
    new Request('https://server.example/admin/state', { headers: { Authorization: 'Bearer k' } }),
    env,
  )
  assert.equal(state.status, 200)
  assert.equal(JSON.parse(state.body).usage.requests, 80_001)
})

test('20 messages cost one request, and a message over the ceiling cuts the connection', async () => {
  const { object } = await hub({ usage: { day: today(), connections: 0, messages: 0, requests: 79_998, by: {} } })
  await object.fetch(from('10.0.0.1'))
  const socket = last
  socket.hear({ type: 'auth', room: hex(1), token: hex(1), create: true })
  assert.equal(object.spent(), 80_000)
  for (let n = 1; n < 20; n++) socket.hear({ type: 'ping' })
  assert.equal(socket.code, undefined)
  socket.hear({ type: 'ping' })
  assert.equal(socket.code, 4012)
})

test('the highest budgets stay under the ceiling, and a full day fits in one stored value', async () => {
  const { object } = await hub()
  const { bounds, quota } = JSON.parse((await object.fetch(from('a', '/admin/state'))).body)
  const [, , connections] = bounds.connectionsPerDay,
    [, , messages] = bounds.messagesPerDay
  assert.ok(connections + messages / 20 <= quota.stop)
  // 200 pieces of feedback of three rows, see below
  assert.ok(connections * 4 + connections / 20 + messages / 2000 + quota.requests / 500 + 200 * 3 < 50_000, 'rows written')
  const { serialize } = await import('node:v8')
  const by = {}
  for (let n = 0; n < connections; n++) by[`2001:db8:${n.toString(16)}:ffff`] = { connections: 2000, messages: 300_000 }
  assert.ok(serialize(by).length < 1_500_000, 'the usage nears the size limit of a stored value')
})

// both people play a whole game; what it costs in messages, besides the pings the page sends anyway
const games = {
  // start, join, ten times two answers, and one "Lanjut" a round
  pilih: { messages: 32, turn: (say) => (say(0, 'pick', { choice: 0 }), say(1, 'pick', { choice: 1 }), say(0, 'next')) },
  // ten turns: choose, "Udah, lanjut"; every other card is swapped once; then somebody stops
  berani: {
    messages: 28,
    turn: (say, n) => (say(n % 2, 'pick', { choice: 1 }), n % 2 && say(1, 'skip'), say(n % 2, 'next')),
    quit: true,
  },
  // ten cards, twice a level deeper
  cerita: { messages: 15, turn: (say, n) => (n % 4 === 3 && say(1, 'pick', { choice: (n + 1) / 4 }), say(0, 'next')), quit: true },
  kenal: { messages: 32, turn: (say) => (say(0, 'pick', { choice: 0 }), say(1, 'pick', { choice: 1 }), say(0, 'next')) },
}
for (const [game, { messages, turn, quit }] of Object.entries(games))
  test(`a game of ${game} costs ${messages} messages and no storage`, async () => {
    const { object, counted } = await hub()
    const people = []
    for (const n of [1, 2]) {
      await object.fetch(from('10.0.0.' + n))
      const socket = last
      socket.send = (text) => {
        const m = JSON.parse(text)
        if (m.type === 'game') socket.game = m.play
      }
      socket.hear({ type: 'auth', room: hex(1), token: hex(n), create: n === 1 })
      people.push(socket)
    }
    const before = { writes: counted.writes, messages: object.usage.messages }
    const say = (n, what, extra) => people[n].hear({ type: 'game', do: what, id: people[n].game?.id, step: people[n].game?.step, ...extra })
    say(0, 'start', { game, mode: 'pasangan' })
    say(1, 'join')
    for (let n = 0; n < 10; n++) turn(say, n)
    if (quit) say(0, 'quit')
    assert.equal(people[1].game.phase, 'end')
    assert.equal(object.usage.messages - before.messages, messages)
    assert.equal(counted.writes, before.writes)
  })

// draw and guess has a clock, so this one is played on a false one: six drawings without a pause
test('a game of gambar for two costs less than 1,500 messages and no storage', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: Date.now() })
  const { object, counted } = await hub()
  const people = []
  for (const n of [1, 2]) {
    await object.fetch(from('10.0.0.' + n))
    const socket = last
    socket.send = (text) => {
      const m = JSON.parse(text)
      if (m.type === 'game' && 'play' in m) socket.game = m.play
    }
    socket.hear({ type: 'auth', room: hex(1), token: hex(n), create: n === 1 })
    people.push(socket)
  }
  const before = { writes: counted.writes, messages: object.usage.messages }
  const say = (p, what, extra) => p.hear({ type: 'game', do: what, id: p.game?.id, step: p.game?.step, ...extra })
  say(people[0], 'start', { game: 'gambar', mode: 'pasangan' })
  say(people[1], 'join')
  for (let round = 0; round < 6; round++) {
    const drawer = people.find((p) => p.game.turn.uid === p.game.me),
      other = people.find((p) => p !== drawer)
    say(drawer, 'pick', { choice: 0 })
    for (let n = 0; n < 200 && !drawer.game.revealed; n++) {
      say(drawer, 'draw', { ops: [[0, 0, 0, n, n]] })
      if (n % 4 === 0 && n < 160) say(other, 'guess', { text: 'bukan ini ' + n })
      t.mock.timers.tick(400)
    }
    say(drawer, 'next')
  }
  const cost = object.usage.messages - before.messages
  console.log('gambar, two people who never pause:', cost)
  assert.equal(people[0].game.score.of, 6)
  assert.ok(cost > 1300 && cost < 1500, String(cost))
  assert.equal(counted.writes, before.writes)
})

test('usage from a server before this version, and from yesterday, is read', async () => {
  const { object } = await hub({ usage: { day: today(), connections: 7, messages: 40 } })
  assert.equal(object.spent(), 2)
  await object.fetch(from('10.0.0.1'))
  assert.equal(object.usage.connections, 8)
  const { object: next } = await hub({ usage: { day: '2020-01-01', connections: 9, messages: 9, requests: 9, by: {} } })
  assert.equal(next.spent(), 0)
})

test('every number the admin page saves is obeyed from then on', async () => {
  const set = async (object, body) =>
    assert.equal((await object.fetch(new Request('https://server.example/admin/config', { method: 'POST', body: JSON.stringify(body) }))).status, 200)
  const enter = async (object, room, token, create = false, ip = '10.0.0.1') => {
    await object.fetch(from(ip))
    const socket = last
    if (!socket.code) socket.hear({ type: 'auth', room: hex(room), token: hex(token), create })
    return socket
  }
  const full = { day: today(), connections: 100, messages: 10_000, requests: 0, by: { '10.0.0.1': { connections: 20, messages: 1000 } } }

  let { object } = await hub()
  await enter(object, 1, 1, true)
  await set(object, { maxRooms: 1 })
  assert.equal((await enter(object, 2, 2, true)).code, 4003)
  await set(object, { maxRooms: 2 })
  assert.equal((await enter(object, 2, 2, true)).code, undefined)

  ;({ object } = await hub())
  await enter(object, 1, 1, true)
  await set(object, { maxUsers: 2 })
  assert.equal((await enter(object, 1, 2)).code, undefined)
  assert.equal((await enter(object, 1, 3)).code, 4002)
  await set(object, { maxUsers: 3 })
  assert.equal((await enter(object, 1, 3)).code, undefined)

  ;({ object } = await hub())
  await set(object, { roomsPerAddress: 1 })
  assert.equal((await enter(object, 1, 1, true)).code, undefined)
  assert.equal((await enter(object, 2, 2, true)).code, 4008)
  assert.equal((await enter(object, 2, 2, true, '10.0.0.2')).code, undefined)
  await set(object, { roomsPerAddress: 2 })
  assert.equal((await enter(object, 3, 3, true)).code, undefined)

  for (const [name, low, high] of [
    ['connectionsPerDay', 100, 101],
    ['messagesPerDay', 10_000, 10_010],
    ['connectionsPerAddress', 20, 21],
    ['messagesPerAddress', 1000, 1010],
  ]) {
    ;({ object } = await hub({ usage: structuredClone(full) }))
    await set(object, { [name]: low })
    assert.equal((await enter(object, 1, 1, true)).code, 4012, name)
    await set(object, { [name]: high })
    const socket = await enter(object, 1, 1, true)
    assert.equal(socket.code, undefined, name)
    if (!name.startsWith('messages')) continue
    // and lowering it cuts somebody who is already inside
    await set(object, { [name]: low })
    socket.hear({ type: 'ping' })
    assert.equal(socket.code, 4012, name)
  }
})

test('removing someone who is no longer there is not reported as done', async () => {
  const { object } = await hub()
  await object.fetch(from('10.0.0.1'))
  last.hear({ type: 'auth', room: hex(1), token: hex(1), create: true })
  const admin = (path, body) =>
    object.fetch(
      from('10.0.0.2', path, {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: 'Bearer k', Origin: 'https://site.example', 'CF-Connecting-IP': '10.0.0.2' },
        body: body && JSON.stringify(body),
      }),
    )
  const { rooms } = JSON.parse((await admin('/admin/state')).body)
  assert.equal((await admin('/admin/close', { room: rooms[0].id, person: 'sudah-pergi' })).status, 404)
})

test('a hug costs one message, a shared heart four, and neither is stored', async () => {
  const { object, counted } = await hub()
  const people = []
  for (const n of [1, 2]) {
    await object.fetch(from('10.0.0.' + n))
    const socket = last
    socket.got = []
    socket.send = (text) => socket.got.push(JSON.parse(text))
    socket.hear({ type: 'auth', room: hex(1), token: hex(n), create: n === 1 })
    people.push(socket)
  }
  const [a, b] = people,
    id = (s) => s.got.find((m) => m.type === 'init').id
  const before = { writes: counted.writes, messages: object.usage.messages }
  const cost = () => object.usage.messages - before.messages
  a.hear({ type: 'sayang', what: 'hug', to: id(b) })
  assert.equal(b.got.at(-1).what, 'hug')
  assert.equal(cost(), 1)
  const now = Date.now
  Date.now = () => now() + 5000
  try {
    a.hear({ type: 'sayang', what: 'hold', to: id(b) })
    b.hear({ type: 'sayang', what: 'hold', to: id(a) })
    for (const [me, other] of [[a, b], [b, a]]) me.hear({ type: 'sayang', what: 'release', to: id(other) })
  } finally {
    Date.now = now
  }
  for (const s of people) assert.equal(s.got.filter((m) => m.what === 'both').length, 1)
  assert.equal(cost(), 5)
  assert.equal(counted.writes, before.writes)
})

test('only the relay with our key may say which visitor it passes on', async () => {
  const { object } = await hub()
  const counted = async (headers, key) => {
    object.env.RELAY_KEY = key
    object.today().by = {}
    const request = visitor('10.0.0.1')
    for (const [name, value] of Object.entries(headers)) request.headers.set(name, value)
    await object.fetch(request)
    return Object.keys(object.today().by)
  }
  const said = { 'X-Relay-Key': 'relay', 'X-Relay-For': '203.0.113.7' }
  assert.deepEqual(await counted(said, 'relay'), ['203.0.113.7'])
  assert.deepEqual(await counted({ ...said, 'X-Relay-Key': 'wrong' }, 'relay'), ['10.0.0.1'])
  assert.deepEqual(await counted(said, undefined), ['10.0.0.1'])
  assert.deepEqual(await counted({ 'X-Relay-Key': 'relay' }, 'relay'), ['10.0.0.1'])
})

test('a visitor whose line breaks while they are let in does not stay as a ghost', async () => {
  const { object } = await hub()
  const room = hex(77)
  const arrive = async (n, extra) => {
    await object.fetch(from('10.0.0.' + n))
    const socket = last
    if (extra.dead)
      socket.send = () => {
        throw Error('gone')
      }
    socket.hear({ type: 'auth', room, token: hex(n), ...extra })
  }
  await arrive(1, { create: true })
  await arrive(2, { dead: true })
  assert.equal(object.hub.rooms.get(room).members.size, 1)
})

test('a server on somebody\'s own computer costs one message for all its viewers, and stops at its own share', async () => {
  const { pack, unpack, BINARY, OPEN } = await import('../pipe.mjs')
  const { object, counted } = await hub()
  const open = async (ip, secret) => {
    const request = from(ip, '/pipe')
    request.headers.set('X-Pipe-Secret', secret)
    await object.fetch(request)
    return last
  }
  const { createHash } = await import('node:crypto')
  const secret = 'ab'.repeat(32),
    name = createHash('sha256').update(secret).digest('hex').slice(0, 20)
  const server = await open('10.0.0.1', secret)
  const told = []
  server.send = (data) => told.push(...unpack(data))
  const seen = []
  for (let n = 0; n < 12; n++) {
    await object.fetch(from('10.0.1.' + n, '/pipe/' + name))
    last.send = (data) => typeof data === 'string' || seen.push(data.length)
  }
  assert.deepEqual(told.map((r) => r.kind), Array(12).fill(OPEN))
  const viewer = last
  await object.fetch(from('10.0.2.1', '/pipe/' + name))
  assert.equal(last.code, 4002)
  const picture = pack([{ kind: BINARY, ids: told.map((r) => r.ids[0]), data: new Uint8Array(500) }])
  const say = (data) => server.dispatchEvent(Object.assign(new Event('message'), { data: data.buffer }))
  const before = object.spent()
  for (let n = 0; n < 200; n++) say(picture)
  assert.equal(seen.length, 12 * 200)
  assert.equal(object.spent() - before, 10)
  viewer.hear({ type: 'ack', bytes: 1 })
  assert.equal(object.usage.piped, 201, 'what a visitor says counts for the server too')
  assert.equal(object.used().messagesPerDay, 0, 'it used up the demo rooms')

  // one address may have two, and all together no more than ten
  await open('10.0.0.1', 'cd'.repeat(32))
  await open('10.0.0.1', 'ce'.repeat(32))
  assert.equal(last.code, 4008)
  for (let n = 0; n < 8; n++) await open('10.0.3.' + n, String(n).repeat(64))
  assert.equal(last.code, undefined)
  await open('10.0.4.1', 'ef'.repeat(32))
  assert.equal(last.code, 4008)

  const writes = counted.writes
  for (let n = 0; n < 400_000 && !server.code; n++) {
    if (n % 1000 === 0) object.pipes.get(name).since = 0 // ten seconds later
    say(new Uint8Array())
  }
  assert.equal(server.code, 4012)
  assert.equal(object.usage.piped, 350_000)
  assert.ok(counted.writes - writes < 40)
  await open('10.0.0.1', secret)
  assert.equal(last.code, 4012)
  object.usage.piped = 500_000
  await open('10.0.5.1', 'fe'.repeat(32))
  assert.equal(last.code, 4012)
  await object.fetch(from('10.0.5.2'))
  assert.equal(last.code, undefined, 'the demo rooms stay open')
})

test('neither a server nor a visitor can flood the object the demo rooms live in', async () => {
  const { pack, unpack, BINARY, CLOSE, MARK, OPEN, TEXT } = await import('../pipe.mjs')
  const { createHash } = await import('node:crypto')
  const { object } = await hub()
  const open = async (n) => {
    const request = from('10.1.0.' + n, '/pipe'),
      secret = String(n).repeat(64)
    request.headers.set('X-Pipe-Secret', secret)
    await object.fetch(request)
    const server = last,
      name = createHash('sha256').update(secret).digest('hex').slice(0, 20)
    const visit = async (ip) => {
      await object.fetch(from(ip, '/pipe/' + name))
      const visitor = last
      visitor.got = []
      visitor.send = (data) => visitor.got.push(data)
      visitor.hearRaw = (data) => visitor.dispatchEvent(Object.assign(new Event('message'), { data }))
      return visitor
    }
    return { server, visit, say: (data) => server.dispatchEvent(Object.assign(new Event('message'), { data })), name, count: () => object.pipes.get(name).unread }
  }
  // a text that reads as a number once asked for that much memory
  for (const [n, bad] of [[1, '1000000000'], [2, new ArrayBuffer(3e6)], [3, new ArrayBuffer(6 * 1000)], [4, pack([{ kind: TEXT, ids: [1, 1], data: 'x' }]).buffer]]) {
    const { server, say } = await open(n)
    say(bad)
    assert.equal(server.code, 4008, 'bad message ' + n)
  }

  const { server, visit, say, name } = await open(5)
  const heard = []
  server.send = (data) => heard.push(...unpack(data))
  const reader = await visit('10.2.0.1'),
    talker = await visit('10.2.0.2')
  const picture = pack([{ kind: BINARY, ids: [1, 2], data: new Uint8Array(100_000) }]).buffer
  for (let n = 0; n < 100; n++) {
    say(picture)
    const mark = reader.got.findLast((data) => typeof data === 'string')
    if (mark && mark !== reader.answered) reader.hearRaw((reader.answered = mark))
    talker.hearRaw('{"type":"mark","n":"guess"}') // it says a lot, but does not read
  }
  assert.equal(reader.code, undefined)
  assert.equal(talker.code, 1001)
  assert.ok(talker.got.length < 25)
  assert.ok(!heard.some((r) => r.data === reader.answered), 'the answer is not the server\'s business')
  assert.equal(server.code, undefined)

  // a visitor who floods goes alone
  const flooder = await visit('10.2.0.3')
  for (let n = 0; n < 60 && !flooder.code; n++) flooder.hearRaw('€'.repeat(20_000))
  assert.equal(flooder.code, 4008)
  const large = await visit('10.2.0.4')
  large.hearRaw('€'.repeat(30_000))
  assert.equal(large.code, 4008)
  const many = await visit('10.2.0.5')
  for (let n = 0; n < 700; n++) many.hearRaw('x')
  assert.equal(many.code, 4008)
  assert.equal(server.code, undefined)
  assert.equal(reader.code, undefined)

  // a server that talks but does not read is cut, however its visitors take turns
  const deaf = await open(6)
  let refused = 0
  const came = [],
    left = []
  deaf.server.send = (data) => {
    for (const { kind, ids } of unpack(data)) if (kind === OPEN) came.push(...ids)
      else if (kind === CLOSE) left.push(...ids)
  }
  for (let n = 0; n < 200 && !deaf.server.code; n++) {
    if (n === 100) object.pipes.get(deaf.name).mark.at -= 21_000 // later
    const visitor = await deaf.visit('10.3.0.' + n)
    for (let m = 0; m < 14; m++) visitor.hearRaw('y'.repeat(60_000))
    refused += visitor.code === 4008
    visitor.dispatchEvent(new Event('close'))
    deaf.say(new ArrayBuffer(0))
  }
  assert.equal(deaf.server.code, 1001)
  assert.deepEqual(left, came.slice(0, -1), 'a ghost stays at the server') // with the last one the server itself went
  assert.ok(refused > 90 && object.unread < 25e6, 'who speaks to a server that does not read is turned away')
  // one that reads is not
  const good = await open(7)
  good.server.send = (data) => {
    for (const r of unpack(data)) if (r.kind === MARK) queueMicrotask(() => good.say(pack([r]).buffer))
  }
  for (let n = 0; n < 12; n++) {
    const visitor = await good.visit('10.4.0.' + n)
    for (let m = 0; m < 14; m++) {
      visitor.hearRaw('y'.repeat(60_000))
      await null
    }
    visitor.dispatchEvent(new Event('close'))
  }
  assert.equal(good.server.code, undefined)
  assert.ok(good.count() < 700_000)
  // one address that opens servers again and again does not get more room
  const held = object.unread
  for (let n = 0; n < 5; n++) {
    const again = await open(8)
    for (let m = 0; m < 12; m++) await again.visit(`10.5.${n}.${m}`)
    for (let m = 0; m < 15; m++) again.say(pack([{ kind: BINARY, ids: Array.from({ length: 12 }, (_, k) => k + 1), data: new Uint8Array(100_000) }]).buffer)
  }
  assert.ok(object.unread - held > 7e6 && object.unread - held <= 8e6)

  // a server that vanished without a word is not a place to wait in
  object.pipes.get(name).seen -= 100_000
  await object.fetch(from('10.2.0.6', '/pipe/' + name))
  assert.equal(last.code, 4014)
})

// ---- feedback, through the same door as visitors use
const story = { kind: 'rusak', topic: 'booth', page: 'beranda', version: '1.3.1', text: 'Fotonya gelap', name: 'Ayu' }
let stories = 0
// a copy of its own: above, one has already noticed that the day is used up and lets nobody in for a minute
const { default: door } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text + '\n//').toString('base64'))
async function mailbox(stored) {
  const { object, counted } = await hub(stored)
  const env = { WEB_ORIGIN: 'https://site.example', ADMIN_KEY: 'k', HUB: { idFromName() {}, get: () => object } }
  const post = (ip, body, { origin = 'https://site.example', method = 'POST' } = {}) =>
    door.fetch(
      new Request('https://server.example/feedback', {
        method,
        headers: { 'CF-Connecting-IP': ip, Origin: origin, 'User-Agent': 'Mozilla/5.0 (Linux; Android 15) Chrome/140.0 Mobile Safari/537.36' },
        body: method === 'GET' ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      }),
      env,
    )
  const say = (ip, extra) => post(ip, { ...story, id: hex(++stories), ...extra })
  const admin = async (path, body, key = 'k') => {
    const res = await door.fetch(
      new Request('https://server.example/admin/' + path, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + key }, body: body && JSON.stringify(body) }),
      env,
    )
    return { status: res.status, ...JSON.parse(res.body) }
  }
  return { object, counted, post, say, admin }
}
const items = (count, done) =>
  Object.fromEntries(Array.from({ length: count }, (_, n) => [n + 1e6, n]).map(([id, n]) => ['feedback:' + hex(id), { ...story, id: hex(id), device: 'x', at: n + 1, done: done(n) }]))

test('feedback is checked field by field, and nothing wrong reaches the object', async () => {
  const { object, counted, post, say, admin } = await mailbox()
  let n = 0
  const wrong = [
    { kind: 'lain' }, { kind: ['rusak'] }, { kind: 'constructor' }, { topic: '' }, { topic: 5 }, { page: 'https://x.example/#' + hex(5) },
    { version: '1.3' }, { version: '<b>1.2.3' }, { text: '' }, { text: ' \n\u0000\u200b' }, { text: 'a'.repeat(1001) }, { text: { a: 1 } },
    { name: 'a'.repeat(25) }, { name: null }, { id: 'feedback' }, { id: undefined },
  ]
  for (const extra of wrong) assert.equal((await say('10.1.0.' + ++n, extra)).status, 400, JSON.stringify(extra))
  for (const body of ['', '{', 'null', '[]', '"x"']) assert.equal((await post('10.1.0.' + ++n, body)).status, 400, body)
  assert.equal((await say('10.1.0.99', { more: 'x'.repeat(9000) })).status, 413)
  assert.equal((await post('10.1.0.99', story, { origin: 'https://evil.example' })).status, 404)
  assert.equal((await post('10.1.0.99', story, { method: 'GET' })).status, 404)
  // the field only a machine fills in: it hears that all is well
  assert.equal((await say('10.1.0.99', { homepage: 'https://spam.example' })).status, 200)
  assert.equal(object.usage.requests, 0)
  assert.equal(counted.writes, 0)

  const text = 'Baris satu\r\nbaris\tdua \u202e\u0007 https://site.example/#' + hex(9) + '&host=' + hex(8) + hex(7)
  assert.equal((await say('10.1.0.100', { text, name: ' A\nyu ', at: 5, done: true, device: 'palsu', extra: 1 })).status, 200)
  const [one] = (await admin('feedback')).items
  assert.equal(one.text, 'Baris satu\nbaris dua  https://site.example/#[kode dihapus]&host=[kode dihapus]')
  assert.equal(one.name, 'A yu')
  // the fields cut what is pasted: a part of a key does not go along either
  assert.equal((await say('10.1.0.101', { text: 'x '.repeat(484) + hex(9).slice(0, 31), name: hex(9).slice(0, 24) })).status, 200)
  assert.ok(!/[a-f0-9]{16}/.test(JSON.stringify((await admin('feedback')).items.map(({ text, name }) => [text, name]))))
  assert.equal(one.device, 'Chrome di Android')
  assert.equal(one.done, false)
  assert.ok(one.at > 5)
  assert.deepEqual(Object.keys(one).sort(), ['at', 'device', 'done', 'id', 'kind', 'name', 'page', 'text', 'topic', 'version'])
  assert.ok(!JSON.stringify([...counted.data]).includes('10.1.0.100'), 'the address is stored')
})

test('three pieces of feedback in ten minutes and ten a day for one address, also after a restart', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T01:00:00Z') })
  let box = await mailbox()
  const again = async () => (box = await mailbox(Object.fromEntries(box.counted.data)))
  const sent = []
  for (let round = 0; round < 4; round++) {
    for (let n = 0; n < 4; n++) sent.push((await box.say('10.2.0.1')).status)
    await again()
    sent.push((await box.say('10.2.0.1')).status)
    t.mock.timers.tick(601_000)
  }
  assert.deepEqual(sent, [200, 200, 200, 429, 429, 200, 200, 200, 429, 429, 200, 200, 200, 429, 429, 200, 429, 429, 429, 429])
  assert.equal((await box.say('10.2.0.2')).status, 200, 'somebody else is kept out too')
  t.mock.timers.tick(86_400_000)
  assert.equal((await box.say('10.2.0.1')).status, 200)
  // more than ten tries in a minute no longer reach the object
  const before = box.object.usage.requests
  for (let n = 0; n < 20; n++) await box.say('10.2.0.3')
  assert.equal(box.object.usage.requests - before, 10)
})

test('200 pieces of feedback a day cost at most three rows each, and refusals none', async () => {
  // full, with enough done ones to make room
  const { object, counted, say, admin } = await mailbox(items(500, (n) => n % 2 === 0))
  for (let n = 0; n < 200; n++) assert.equal((await say('10.3.0.' + n)).status, 200)
  assert.equal(counted.writes, 600)
  assert.equal((await say('10.3.1.1')).status, 429)
  assert.equal(counted.writes, 600)
  assert.equal(object.usage.connections, 0, 'feedback uses up the connections of the rooms')
  const { items: kept } = await admin('feedback')
  assert.equal(kept.length, 500)
  assert.deepEqual(kept.filter((one) => one.done).map((one) => one.at), Array.from({ length: 50 }, (_, n) => 499 - 2 * n), 'not the oldest done ones went')
  assert.equal([...counted.data.keys()].filter((key) => key.startsWith('feedback:')).length, 500)
})

test('a full box without a done one refuses, and says so', async () => {
  const { counted, say, admin } = await mailbox(items(500, () => false))
  const res = await say('10.4.0.1')
  assert.equal(res.status, 503)
  assert.match(JSON.parse(res.body).error, /penuh/)
  assert.equal(counted.writes, 0)
  await admin('feedback', { do: 'done', id: hex(1e6 + 7) })
  assert.equal((await say('10.4.0.1')).status, 200)
  assert.ok(!(await admin('feedback')).items.some((one) => one.id === hex(1e6 + 7)))
})

test('feedback sent twice is stored once', async () => {
  const { counted, say } = await mailbox()
  for (let n = 0; n < 5; n++) assert.equal((await say('10.5.0.1', { id: hex(4242) })).status, 200)
  assert.equal(counted.writes, 2)
})

test('the admin ticks off, reopens and deletes feedback, and only the admin', async () => {
  const { counted, say, admin } = await mailbox()
  for (let n = 0; n < 3; n++) await say('10.6.0.' + n, { text: 'nomor ' + n })
  const { items: all, changed } = await admin('feedback')
  assert.deepEqual(all.map((one) => one.text), ['nomor 2', 'nomor 1', 'nomor 0'])
  assert.equal((await admin('state')).feedback.changed, changed)
  const { id } = all[0]
  for (const body of [undefined, { do: 'delete', id }, { do: 'clear' }]) {
    const refused = await admin('feedback', body, 'wrong')
    assert.equal(refused.status, 401)
    assert.equal(refused.items, undefined)
  }
  const done = async () => (await admin('feedback')).items.map((one) => one.done)
  await admin('feedback', { do: 'done', id })
  assert.deepEqual(await done(), [true, false, false])
  await admin('feedback', { do: 'open', id })
  assert.deepEqual(await done(), [false, false, false])
  assert.equal((await admin('feedback', { do: 'burn', id })).status, 400)
  assert.equal((await admin('feedback', { do: 'delete', id })).items.length, 2)
  assert.equal((await admin('feedback', { do: 'delete', id })).status, 404)
  await admin('feedback', { do: 'done', id: all[1].id })
  assert.deepEqual((await admin('feedback', { do: 'clear' })).items.map((one) => one.text), ['nomor 0'])
  assert.equal([...counted.data.keys()].filter((key) => key.startsWith('feedback:')).length, 1)
})

test('feedback stops with the visitors when the day is used up', async () => {
  const { object, counted, say } = await mailbox({ usage: { day: today(), connections: 0, messages: 0, requests: 79_999, by: {} } })
  const res = await say('10.7.0.1')
  assert.equal(res.status, 503)
  assert.equal((await say('10.7.0.2')).status, 503)
  assert.equal(object.usage.requests, 80_000, 'a full server is still asked')
  assert.ok(![...counted.data.keys()].some((key) => key.startsWith('feedback:')))
})
