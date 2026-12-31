import { test } from 'node:test'
import assert from 'node:assert/strict'
import dns from 'node:dns/promises'
import { once } from 'node:events'
import { syncBuiltinESMExports } from 'node:module'
import net from 'node:net'
import { networkInterfaces } from 'node:os'
import { publicAddress, relay } from '../browser/relay.mjs'
import { webURL, event } from '../browser/session.mjs'

test('Only normal HTTPS destinations and public addresses are accepted', () => {
  for (const url of [
    'file:///dev/null',
    'https://localhost',
    'http://public.test',
    'https://user:pass@example.org',
    'https://example.org:8443',
  ])
    assert.equal(webURL(url), undefined)
  for (const ip of [
    '::1',
    '::ffff:127.0.0.1',
    '10.0.0.1',
    '169.254.169.254',
    '192.168.0.2',
    '172.17.0.2',
    '0.0.0.0',
    '100.64.0.2',
  ])
    assert.equal(publicAddress(ip), false)
  assert.equal(webURL('https://example.org/foo'), 'https://example.org/foo')
})
test('Only known browser controls pass through the relay', () => {
  assert.equal(event({ action: 'key', key: 'Alt+F4' }), undefined)
  assert.equal(event({ action: 'pointer', phase: 'down', x: 1.1, y: 0 }), undefined)
  assert.equal(event({ action: 'text', text: 'x'.repeat(2500) }), undefined)
  assert.deepEqual(event({ action: 'speed', speed: 1.5 }), { action: 'speed', speed: 1.5 })
})
test('The shared browser gets a tunnel to public addresses only', async (t) => {
  const names = { 'public.test': '93.184.215.14', 'sneaky.test': '127.0.0.1', 'router.test': '192.168.1.1', 'ads.test': '93.184.215.14' }
  const reached = []
  t.mock.method(dns, 'lookup', async (host) => ({ address: names[host] || host }))
  t.mock.method(net, 'connect', ({ host, port }) => {
    reached.push(host + ':' + port)
    const remote = new net.Socket()
    setImmediate(() => remote.emit('connect'))
    return remote
  })
  syncBuiltinESMExports()
  const proxy = await relay((host) => host === 'ads.test')
  t.after(() => {
    proxy.close()
    t.mock.restoreAll()
    syncBuiltinESMExports()
  })
  const ask = async (line) => {
    const socket = new net.Socket().connect(proxy.port, '127.0.0.1')
    socket.on('error', () => {})
    socket.write(line + ' HTTP/1.1\r\nHost: x\r\n\r\n')
    const answer = await Promise.race([once(socket, 'data'), once(socket, 'close')])
    socket.destroy()
    return String(answer[0]).split(' ')[1]
  }
  for (const host of ['127.0.0.1', '10.0.0.1', '169.254.169.254', 'sneaky.test', 'router.test', '[::1]'])
    assert.equal(await ask(`CONNECT ${host}:443`), undefined, host)
  assert.equal(await ask('CONNECT public.test:80'), undefined)
  assert.equal(await ask('GET http://public.test/'), '403')
  assert.equal(await ask('CONNECT ads.test:443'), '403')
  assert.deepEqual(reached, [])
  assert.equal(await ask('CONNECT public.test:443'), '200')
  assert.deepEqual(reached, ['93.184.215.14:443'], 'not the address that was checked')
  // nobody else in the network can use it
  for (const { address, family, internal } of Object.values(networkInterfaces()).flat())
    if (family === 'IPv4' && !internal) {
      const [error] = await once(new net.Socket().connect(proxy.port, address), 'error')
      assert.equal(error.code, 'ECONNREFUSED')
    }
})
