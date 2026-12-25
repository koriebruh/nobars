import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { once } from 'node:events'
import WebSocket from 'ws'

test('room roles, shared screen consent and reconnect', { timeout: 8000 }, async (t) => {
  const port = 36000 + (process.pid % 10000)
  const server = spawn(process.execPath, ['server.mjs'], {
    env: { ...process.env, PORT: port, NOBAR_MAX_USERS: 2 },
    stdio: 'inherit',
  })
  const origin = 'http://127.0.0.1:' + port
  t.after(() => server.kill())
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(origin)
      break
    } catch {
      await delay(25)
    }
  }
  async function join(id, code, extra = {}) {
    const s = new WebSocket(origin.replace('http', 'ws') + '/room', { origin })
    t.after(() => s.terminate())
    const inbox = []
    s.on('message', (r) => inbox.push(JSON.parse(r)))
    const send = (type, data) => s.send(JSON.stringify({ type, ...data }))
    async function wait(type) {
      for (let i = 0; i < 100; i++) {
        const n = inbox.findIndex((m) => m.type === type)
        if (n >= 0) return inbox.splice(n, 1)[0]
        await delay(5)
      }
      assert.fail('No ' + type + ' message for ' + id)
    }
    await once(s, 'open')
    send('auth', { room: 'f'.repeat(32), create: id === 'a', token: id.repeat(32), ...extra })
    if (code) {
      assert.equal((await once(s, 'close'))[0], code)
      return
    }
    const { id: me } = await wait('init')
    return {
      id: me,
      send,
      wait,
      inbox,
      close: () => {
        s.close()
        return once(s, 'close')
      },
    }
  }
  const a = await join('a')
  assert.deepEqual(await a.wait('roles'), {
    type: 'roles',
    host: true,
    control: true,
    shared: '',
    armed: false,
    holder: a.id,
  })
  const b = await join('b')
  await a.wait('roles')
  assert.equal((await b.wait('roles')).control, false)
  await join('c', 4002)
  b.send('grant', { to: b.id })
  b.send('state', { pos: 10, src: '', play: true })
  b.send('title', { title: 'Invalid' })
  b.send('share', { on: true })
  await b.wait('stopShare')
  a.send('state', { src: 'https://example.com/video.mp4.exe', pos: 0, play: true })
  a.send('state', { src: 'https://example.com/video.mp4?t=3', pos: 7, play: true })
  assert.equal((await a.wait('state')).state.pos, 7)
  assert.equal((await b.wait('state')).state.pos, 7)
  await delay(25)
  a.send('share', { on: true })
  const paused = (await a.wait('state')).state
  assert.equal(paused.play, false)
  assert.ok(paused.pos > 7)
  assert.deepEqual((await b.wait('state')).state, paused)
  assert.equal((await b.wait('roles')).shared, 'peer')
  assert.equal((await a.wait('roles')).shared, 'me')
  a.send('grant', { to: b.id })
  assert.equal((await b.wait('roles')).control, true)
  // delegating does not take the owner's own control away
  const still = await a.wait('roles')
  assert.equal(still.control, true)
  assert.equal(still.holder, b.id)
  b.send('state', { src: '', pos: 2, play: true })
  b.send('input', { event: { kind: 'key', key: 'q' } })
  b.send('ping')
  await b.wait('ping')
  a.send('arm', { on: true })
  assert.equal((await b.wait('roles')).armed, true)
  await a.wait('roles')
  b.send('input', { event: { kind: 'click', x: 1.1, y: -1 } })
  b.send('input', { event: { kind: 'key', key: 'Tab' } })
  b.send('input', { event: { kind: 'click', x: 0.5, y: 1, extra: 'ignored' } })
  assert.deepEqual((await a.wait('input')).event, { kind: 'click', x: 0.5, y: 1 })
  a.send('grant', { to: a.id })
  assert.equal((await b.wait('roles')).control, false)
  await a.wait('roles')
  b.send('input', { event: { kind: 'key', key: 'z' } })
  b.send('ping')
  await b.wait('ping')
  a.send('stopShare')
  await a.wait('stopShare')
  assert.equal((await a.wait('roles')).armed, false)
  await b.wait('roles')
  a.send('state', { src: 'demo', pos: 15, play: true })
  assert.equal((await b.wait('state')).state.pos, 15)
  assert.equal((await a.wait('state')).state.pos, 15)
  assert.equal(
    a.inbox.some((m) => ['title', 'input'].includes(m.type)),
    false,
  )
  // the shared background of a photo booth reaches the friend; anything unknown is refused
  const card = { template: 'love', count: 3, seconds: 3, who: Array(3).fill([a.id, b.id]) }
  for (const scene of ['custom', 'blur', '#123456', 'https://example.com/a.webp', 1, null, ['day'], {}])
    a.send('booth', { ...card, scene })
  a.send('booth', { ...card, scene: 'day' })
  assert.equal((await b.wait('booth')).scene, 'day')
  assert.equal((await a.wait('booth')).scene, 'day')
  assert.equal(b.inbox.some((m) => m.type === 'booth'), false)
  await a.close()
  await b.wait('leave')
  assert.equal((await b.wait('roles')).control, false)
  await join('c', 4002)
  await b.close()
  const c = await join('c')
  assert.equal((await c.wait('roles')).host, false)
  const host = await join('a')
  // the same person in a newer tab replaces the older one instead of showing up twice
  const replaced = join('a', undefined, { tab: '1'.repeat(32) })
  const newer = await replaced
  await host.wait('init').catch(() => {})
  assert.equal((await c.wait('leave')).id, host.id)
  await join('a', 4010, { rejoin: true, tab: '2'.repeat(32) })
  assert.ok(newer.id !== host.id)
  assert.equal((await host.wait('roles')).host, true)
})
