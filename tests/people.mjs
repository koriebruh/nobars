// Leaving, reconnecting, per-person volume and kick. Needs the server on port 3000.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { named } from './named.mjs'

const base = process.env.BASE_URL || 'http://localhost:3000'
const browser = await chromium.launch({
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
})
const errors = []
const step = (text) => console.log('ok', text)
// iphone: element.volume is read-only there, so it always reads 1 and ignores writes
async function open(url, iphone = false) {
  const page = await named(await (await browser.newContext()).newPage())
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript((iphone) => {
    window.contexts = []
    window.AudioContext = class extends AudioContext {
      constructor(...args) {
        super(...args)
        window.contexts.push(this)
      }
    }
    window.WebSocket = class extends WebSocket {
      constructor(u) {
        super(u)
        window.sock = this
      }
    }
    // like WebKit on iPhone: the write reads back at first and is undone by a later task
    if (iphone) {
      const real = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume')
      Object.defineProperty(HTMLMediaElement.prototype, 'volume', {
        get: real.get,
        set(v) {
          real.set.call(this, v)
          setTimeout(() => real.set.call(this, 1))
        },
      })
    }
  }, iphone)
  await page.goto(url)
  if (await page.locator('#createRoom:visible').count()) await page.click('#createRoom')
  await page.waitForSelector('.connected', { state: 'attached' })
  return page
}
const camOn = (page) => page.evaluate(() => !!document.querySelector('#local').srcObject?.getVideoTracks()[0])
const sees = (page, n) =>
  page.waitForFunction(
    (n) => [...document.querySelectorAll('.peer video')].filter((v) => v.videoWidth > 0 && !v.paused).length === n,
    n,
    { timeout: 30000 },
  )
// loudest sample actually played for the first friend: the boost element if there is one
const loudness = (page) =>
  page.evaluate(async () => {
    const tile = document.querySelector('.peer')
    const element = [...tile.querySelectorAll('audio')].find((a) => !a.muted && !a.paused)
    if (!element) return 0
    const context = new AudioContext()
    await context.resume()
    const analyser = context.createAnalyser()
    context.createMediaStreamSource(element.srcObject).connect(analyser)
    const data = new Float32Array(analyser.fftSize)
    let peak = 0
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 50))
      analyser.getFloatTimeDomainData(data)
      for (const v of data) peak = Math.max(peak, Math.abs(v))
    }
    await context.close()
    return peak * element.volume
  })
async function volume(page, value) {
  await page.locator('.peer .expand').first().click()
  await page.locator('#deviceMenu input[type=range]').fill(String(value))
  await page.keyboard.press('Escape')
  await page.waitForTimeout(800)
}

try {
  const host = await open(base)
  const friend = await open(host.url(), true)
  const third = await open(host.url())
  for (const page of [host, friend, third]) {
    await page.click('#cam')
    await page.click('#mic')
  }
  for (const page of [host, friend, third]) await sees(page, 2)
  step('three people see each other')

  // on a phone every card must be big enough to see and to tap
  for (const [width, height] of [
    [390, 844],
    [414, 715],
  ]) {
    await host.setViewportSize({ width, height })
    await host.waitForTimeout(500)
    const heights = await host.evaluate(() =>
      [...document.querySelectorAll('#self, .tile.peer')].map((t) => Math.round(t.getBoundingClientRect().height)),
    )
    assert.ok(heights.every((h) => h > 80), `cards at ${width}x${height}: ${heights}`)
  }
  await host.setViewportSize({ width: 1280, height: 720 })

  await third.close()
  await sees(host, 1)
  assert.ok(await camOn(host), 'camera turned off because one person left')
  step('one of three leaves, the others keep their cameras')

  await friend.evaluate(() => window.sock.close())
  await friend.waitForSelector('.connected', { state: 'attached', timeout: 20000 })
  await sees(friend, 1)
  await sees(host, 1)
  assert.ok(await camOn(friend), 'own camera turned off by a dropped connection')
  assert.ok(await camOn(host), 'camera turned off because the friend dropped')
  step('a dropped connection keeps both cameras and comes back')

  for (const [name, page] of [
    ['iPhone-like', friend],
    ['desktop', host],
  ]) {
    await volume(page, 100)
    const normal = await loudness(page)
    await volume(page, 200)
    const double = await loudness(page)
    await volume(page, 30)
    const low = await loudness(page)
    await volume(page, 0)
    const none = await loudness(page)
    assert.ok(normal > 0.01 && double > normal * 1.5 && low < normal * 0.6 && none < 0.001, `${name} ${[normal, double, low, none]}`)
    await volume(page, 100)
    step(`${name} volume 100/200/30/0 %: ${[normal, double, low, none].map((v) => v.toFixed(2)).join(' ')}`)
  }

  // a phone call suspends Web Audio: a boosted friend must still be heard
  await volume(host, 150)
  await host.evaluate(async () => {
    for (const context of window.contexts.filter((c) => c.state !== 'closed')) {
      context.resume = () => Promise.reject(new Error('interrupted'))
      await context.suspend()
    }
  })
  await host.waitForTimeout(800)
  assert.ok((await loudness(host)) > 0.01, 'silent after the audio context was suspended')
  step('a suspended audio context falls back to the plain voice')

  // the network drops without the server noticing: the page must get its seat back at once
  await friend.evaluate(() => {
    const old = window.sock,
      close = old.onclose
    old.onclose = old.onmessage = null
    close.call(old, { code: 1006 })
  })
  await friend.waitForFunction(() => document.querySelector('#status.connected'), null, { timeout: 8000 })
  await sees(friend, 1)
  await sees(host, 1)
  step('a dead socket the server still holds does not lock its owner out')

  // a phone that was in the background: a muted camera is reopened, or switched off if it cannot be
  const background = (fail) =>
    friend.evaluate(async (fail) => {
      const before = document.querySelector('#local').srcObject.getVideoTracks()[0]
      Object.defineProperty(before, 'muted', { get: () => true })
      if (fail) navigator.mediaDevices.getUserMedia = () => Promise.reject(new Error('busy'))
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 4000))
      const after = document.querySelector('#local').srcObject?.getVideoTracks()[0]
      return after ? (after === before ? 'same' : 'new') : 'off'
    }, fail)
  assert.equal(await background(false), 'new')
  await sees(host, 1)
  assert.equal(await background(true), 'off')
  await host.waitForFunction(() => document.querySelector('.peer video').hidden)
  step('a dead camera is reopened, and reported off when that fails')

  await friend.locator('.peer .expand').click()
  assert.equal(await friend.getByRole('button', { name: 'Keluarkan dari ruang' }).count(), 0)
  await friend.keyboard.press('Escape')
  await host.locator('.peer .expand').click()
  await host.getByRole('button', { name: 'Keluarkan dari ruang' }).click()
  await host.getByRole('button', { name: 'Keluarkan', exact: true }).click()
  await friend.getByText('Kamu dikeluarkan dari ruang oleh host').waitFor()
  await host.waitForFunction(() => !document.querySelector('.peer'))
  assert.ok(await camOn(host), 'kicking turned the host camera off')
  await friend.getByRole('button', { name: 'Gabung lagi' }).click()
  await friend.getByText('Kamu dikeluarkan dari ruang oleh host').waitFor()
  step('only the host can kick, and the kicked tab cannot come back')

  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
