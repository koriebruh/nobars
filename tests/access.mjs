import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import WebSocket from 'ws'

test('Vercel frontend origin, private host, guest and stale invites', { timeout: 10000 }, async (t) => {
  const origin = 'https://nobar-test.vercel.app'
  const key = randomBytes(32).toString('hex')
  const port = 42000 + (process.pid % 10000)
  const server = spawn(process.execPath, ['server.mjs'], {
    env: { ...process.env, PORT: port, NOBAR_PUBLIC_ORIGIN: origin, NOBAR_HOST_KEY: key, NOBAR_MAX_USERS: 2, NOBAR_WEB_ORIGIN: 'https://web.invalid' },
    stdio: 'inherit',
  })
  t.after(() => server.kill())
  const base = 'http://127.0.0.1:' + port
  for (let i = 0; i < 60; i++) {
    try {
      await fetch(base)
      break
    } catch {
      await delay(35)
    }
  }
  assert.equal((await fetch(base)).status, 404)
  const room = randomBytes(16).toString('hex')
  async function join(options, expected) {
    const socket = new WebSocket(base.replace('http:', 'ws:') + '/room', { origin })
    t.after(() => socket.terminate())
    await once(socket, 'open')
    const reply = once(socket, expected ? 'close' : 'message')
    socket.send(
      JSON.stringify({ type: 'auth', token: randomBytes(16).toString('hex'), room, ...options }),
    )
    const [out] = await reply
    if (expected) assert.equal(out, expected)
    else assert.equal(JSON.parse(out).type, 'init')
    return socket
  }
  await join({}, 4005)
  await join({ create: true }, 4003)
  await join({ create: true, creator: key })
  await join({})
  await join({}, 4002)
  await join({ room: '0'.repeat(32) }, 4005)
  // a hosted copy of the web app is let in too, with the same key rules
  const web = new WebSocket(base.replace('http:', 'ws:') + '/room', { origin: 'https://web.invalid' })
  t.after(() => web.terminate())
  await once(web, 'open')
  const wrong = new WebSocket(base.replace('http:', 'ws:') + '/room', {
    origin: 'https://wrong.invalid',
  })
  await once(wrong, 'error')
})
