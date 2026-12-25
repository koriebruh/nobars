import { test } from 'node:test'
import assert from 'node:assert/strict'
import { publicAddress } from '../browser/relay.mjs'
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
