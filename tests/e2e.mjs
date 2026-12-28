// Full two-person flow against a running server: YouTube search, direct player, shared browser, minimize.
import { chromium, firefox } from 'playwright'
import assert from 'node:assert/strict'
import { named } from './named.mjs'
const base = process.env.BASE_URL || 'http://localhost:3000'
const shots = process.env.SHOTS || '/tmp'
const browser = await firefox.launch({
  firefoxUserPrefs: {
    'media.autoplay.default': 0,
    'media.navigator.streams.fake': true,
    'media.navigator.permission.disabled': true,
  },
})
// the guest is Chromium, so both picture formats (VP8 for Firefox, H.264 for the rest) are exercised
const guest = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] })
const errors = []
const step = (s) => console.log('ok', s)
async function client(url, width, height, engine = browser) {
  const page = await named(await (await engine.newContext({ viewport: { width, height } })).newPage())
  page.setDefaultTimeout(30000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  if (await page.locator('#createRoom:visible').count()) await page.click('#createRoom')
  await page.waitForSelector('.connected', { state: 'attached' })
  return page
}
const ytTime = async (p) => {
  const el = await p.waitForSelector('iframe#youtube')
  const frame = await el.contentFrame()
  await frame.waitForFunction(() => document.querySelector('video')?.currentTime > 1)
  return () => frame.evaluate(() => document.querySelector('video').currentTime)
}
const frameCount = (p) => p.evaluate(() => +document.querySelector('#webVideo').dataset.frames)
const webPlaying = (p, n = 2) =>
  p.waitForFunction((n) => +document.querySelector('#webVideo').dataset.frames > n, n)
let host, peer
try {
  host = await client(base, 1366, 768)
  peer = await client(host.url(), 390, 780, guest)
  step('two clients joined (desktop + phone size)')

  await host.click('#webPower')

  await host.click('[data-site="https://www.youtube.com/"]')
  await host.fill('dialog input', 'big buck bunny blender')
  await host.press('dialog input', 'Enter')
  const thumb = host.locator('dialog img').first()
  await thumb.waitFor()
  await host.screenshot({ path: shots + '/1-search.png' })
  await thumb.click()
  const a = await ytTime(host),
    b = await ytTime(peer)
  const start = await a()
  await host.waitForTimeout(8000)
  const [x, y] = await Promise.all([a(), b()])
  assert.ok(x > start + 5, 'host video stalls ' + start + ' ' + x)
  assert.ok(Math.abs(x - y) < 2, 'drift ' + (x - y))
  step(`YouTube search -> direct play on both, drift ${Math.abs(x - y).toFixed(2)}s`)
  await host.screenshot({ path: shots + '/2-direct.png' })
  await peer.screenshot({ path: shots + '/3-direct-phone.png' })

  await host.click('#play')
  await host.waitForTimeout(2500)
  const p1 = await b()
  await host.waitForTimeout(2000)
  assert.ok(Math.abs((await b()) - p1) < 0.3, 'peer not paused')
  step('pause syncs')

  await host.click('#source')
  await host.locator('dialog input').fill('https://example.com')
  await host.press('dialog input', 'Enter')
  await host.waitForSelector('#web:visible')
  await webPlaying(host)
  await webPlaying(peer)
  assert.equal(await host.evaluate(() => document.querySelector('#webVideo').height), 720)
  assert.equal(await host.locator('#webQuality').count(), 0)
  // a still page must not cost the viewer 60 frames a second, a moving one must keep them
  const drawn = async () => {
    await peer.waitForTimeout(8000) // loading
    const before = await frameCount(peer)
    await peer.waitForTimeout(5000)
    return ((await frameCount(peer)) - before) / 5
  }
  const still = await drawn()
  assert.ok(still >= 1 && still < 8, 'still page costs ' + still + ' fps')
  await host.fill('#address', 'https://www.testufo.com')
  await host.press('#address', 'Enter')
  const fps = await drawn()
  assert.ok(fps > 30, 'viewer only draws ' + fps + ' fps')
  step(`shared Firefox streams 720p to both: still page ${still.toFixed(0)} fps, moving page ${fps.toFixed(0)} fps`)

  await host.fill('#address', 'resep nasi goreng')
  await host.press('#address', 'Enter')
  await peer.waitForFunction(() => document.querySelector('#address').value.includes('bing.com/search'))
  await host.waitForTimeout(5000)
  await host.screenshot({ path: shots + '/4-browser.png' })
  await host.waitForFunction(() => /nasi goreng/i.test(document.querySelector('.webTab.current').textContent))
  step('typed words search Bing, page loads')

  await host.click('#webMin')
  const t0 = await frameCount(host)
  await host.waitForTimeout(4000)
  assert.ok((await frameCount(host)) > t0 + 4, 'stream stalls while minimized')
  await host.screenshot({ path: shots + '/5-minimized.png' })
  await host.click('#webRestore')
  await host.waitForSelector('#webVideo:visible')
  step('minimize keeps session running, restore works')

  await host.click('#access')
  await host.getByText(/Berikan kontrol/).click()
  await peer.waitForSelector('#self #access')
  assert.ok(await host.isEnabled('#address'), 'the owner lost control by sharing it')
  await peer.fill('#address', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ')
  await peer.press('#address', 'Enter')
  for (const p of [host, peer]) await p.waitForSelector('#web', { state: 'hidden' })
  const c = await ytTime(peer)
  await ytTime(host)
  const s = await c()
  await peer.waitForTimeout(5000)
  assert.ok((await c()) > s + 3, 'auto direct video stalls')
  step('control handover; YouTube URL in browser auto-moves to direct player')

  await peer.click('#source')
  await peer.locator('dialog input').fill('https://youtu.be/aaaaaaaaaaa')
  await peer.press('dialog input', 'Enter')
  await peer.waitForSelector('#web:visible')
  await webPlaying(peer)
  await peer.waitForTimeout(8000)
  assert.ok(await peer.locator('#web').isVisible(), 'fallback loops back to direct player')
  step('unplayable embed falls back to shared browser without looping')

  await peer.click('#webClose')
  await host.waitForSelector('body.lounge')
  await host.click('#mic')
  await host.click('#micMenu')
  await host.locator('#deviceMenu button').first().waitFor()
  await host.screenshot({ path: shots + '/6-devices.png' })
  await host.click('#camMenu')
  await host.locator('#deviceMenu button').first().waitFor()
  await host.keyboard.press('Escape')
  step('mic on, device switcher lists mic/camera/speaker')
  await host.fill('#message', 'halo')
  await host.press('#message', 'Enter')
  await peer.getByText('halo').waitFor({ state: 'attached' })
  step('chat')
  assert.deepEqual(errors, [])
  console.log('E2E passed')
} catch (e) {
  await host?.screenshot({ path: shots + '/fail-host.png' }).catch(() => {})
  await peer?.screenshot({ path: shots + '/fail-peer.png' }).catch(() => {})
  console.log('page errors', errors)
  throw e
} finally {
  await host
    ?.locator('#webClose')
    .click({ timeout: 500 })
    .catch(() => {})
  await browser.close()
  await guest.close()
}
