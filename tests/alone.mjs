// A phone that went to another app to send the invitation comes back with a socket that is dead but looks open.
// The friend who came in meanwhile must appear within seconds. Server on port 3000 (BASE_URL).
import { chromium, devices } from 'playwright'
import assert from 'node:assert/strict'
import { named } from './named.mjs'

const base = process.env.BASE_URL || 'http://localhost:3000'
const browser = await chromium.launch()
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const context = await browser.newContext({ ...devices['Pixel 7'] })
const maker = await named(await context.newPage()),
  friend = await named(await (await browser.newContext()).newPage())
let line,
  lines = 0,
  mute = false
// the page keeps its socket, the server loses it: nothing gets through and nobody says so
await maker.routeWebSocket(/\/room$/, (page) => {
  lines++
  if (mute) return // opens, and then nothing
  const server = page.connectToServer(),
    mine = (line = { dead: false, cut: () => ((mine.dead = true), server.close()) })
  page.onMessage((m) => mine.dead || server.send(m))
  server.onMessage((m) => mine.dead || page.send(m))
  page.onClose(() => mine.dead || server.close())
  server.onClose((code, reason) => mine.dead || page.close({ code, reason }))
})
const back = () => maker.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
const together = (page, ms) => page.waitForSelector('.tile.peer', { timeout: ms }).then(() => true, () => false)
try {
  await maker.goto(base)
  await maker.click('#createRoom')
  await maker.waitForSelector('#status.connected', { state: 'attached' })
  line.cut()
  await friend.goto(maker.url())
  await friend.waitForSelector('#status.connected', { state: 'attached' })
  await sleep(500)
  assert.equal(await friend.locator('.tile.peer').count(), 0)
  // the friend is told why nobody is there, the one who made the room is not
  await friend.waitForSelector('#alone', { state: 'visible' })
  assert.equal(await maker.locator('#alone').isVisible(), false)
  const code = 'Kode ruang ' + new URL(maker.url()).hash.slice(1, 5).toUpperCase()
  assert.equal(await friend.locator('#roomCode').textContent(), code)
  if (process.env.SHOTS) await friend.screenshot({ path: process.env.SHOTS + '/alone.png' })
  const start = Date.now()
  await back()
  const met = (await together(friend, 70000)) && (await together(maker, 5000))
  console.log('met:', met, 'after', Date.now() - start, 'ms')
  assert.ok(met && Date.now() - start < 8000, 'the two people did not find each other in time')
  assert.equal(await friend.locator('#alone').isVisible(), false)

  // a line that is alive stays as it is when somebody comes back to the page
  const before = lines
  await back()
  await sleep(5000)
  assert.equal(lines, before)

  // no way to the server at all, as on an internet connection that blocks its address: that is said, not an empty room
  for (const device of ['Pixel 7', 'Desktop Chrome', 'Pixel 7 landscape']) {
    const page = await named(await (await browser.newContext({ ...devices[device] })).newPage())
    let blocked = true
    await page.routeWebSocket(/\/room$/, (socket) => (blocked ? socket.close() : void socket.connectToServer()))
    await page.goto(maker.url())
    await page.locator('#offline').getByText('Belum tersambung ke ruang').waitFor({ timeout: 13000 })
    assert.equal(await page.locator('#add').isVisible(), false)
    const box = await page.locator('#offline').boundingBox(),
      tile = await page.locator('#other').boundingBox()
    assert.ok(box.y >= tile.y - 1 && box.y + box.height <= tile.y + tile.height + 1, device + ': the explanation is cut off')
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/offline-${device.replaceAll(' ', '-')}.png` })
    blocked = false
    await page.waitForSelector('.tile.peer', { timeout: 20000 })
    assert.equal(await page.locator('#offline').isVisible(), false)
    await page.context().close()
  }

  // a page whose first download fails, in a browser without calls: it says it is connecting, then gets in
  {
    const page = await named(await (await browser.newContext({ ...devices['Pixel 7'] })).newPage())
    await page.addInitScript(() => delete window.RTCPeerConnection)
    let failed = 0
    await page.route('**/sync.wasm', (route) => (failed++ < 2 ? route.abort() : route.continue()))
    const broken = []
    page.on('pageerror', (e) => broken.push(e.message))
    await page.goto(maker.url())
    await page.locator('#offline').getByText('Menyambung ke ruang').waitFor({ timeout: 3000 })
    await page.waitForSelector('.tile.peer.cut', { timeout: 15000 })
    assert.equal(failed, 3)
    assert.deepEqual(broken, [])
    assert.equal(await page.locator('#offline').isVisible(), false)
    await page.context().close()
  }

  // a connection that never answers is given up and tried again
  mute = true
  line.cut()
  await back()
  await sleep(6000)
  mute = false
  assert.ok(await together(maker, 20000), 'stuck on a connection without an answer')
  console.log('a connection without an answer is tried again')

  // networks that cannot reach each other: the card says so, and the friend and the chat are still there
  const [a, b] = await Promise.all([0, 1].map(async () => {
    const page = await named(await (await browser.newContext()).newPage())
    await page.addInitScript(() => (RTCPeerConnection.prototype.addIceCandidate = async () => {}))
    await page.addInitScript(() => {
      const { set } = Object.getOwnPropertyDescriptor(RTCPeerConnection.prototype, 'onicecandidate')
      Object.defineProperty(RTCPeerConnection.prototype, 'onicecandidate', { set() { set.call(this, null) } })
    })
    return page
  }))
  await a.goto(base)
  await a.click('#createRoom')
  await a.waitForSelector('#status.connected', { state: 'attached' })
  await b.goto(a.url())
  await a.waitForSelector('.tile.peer:not(.cut)')
  await Promise.all([a, b].map((page) => page.waitForSelector('.tile.peer.cut', { timeout: 40000 })))
  await b.fill('#message', 'halo')
  await b.press('#message', 'Enter')
  await a.locator('.msg', { hasText: 'halo' }).waitFor()
  if (process.env.SHOTS) await a.screenshot({ path: process.env.SHOTS + '/cut.png' })
  console.log('a call that cannot connect says so on the card of the friend')
} finally {
  await browser.close()
}
