// What a phone does differently: no fullscreen, touch only, a second tab, a lost connection.
// Needs the server on port 3000.
import { chromium, devices } from 'playwright'
import assert from 'node:assert/strict'
import { named } from './named.mjs'

const base = process.env.BASE_URL || 'http://localhost:3000'
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] })
const errors = []
const step = (text) => console.log('ok', text)
async function open(context, url) {
  const page = await named(await context.newPage())
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    delete Element.prototype.requestFullscreen // iPhone has none
    delete MediaDevices.prototype.getDisplayMedia
    navigator.share = async (what) => void (window.shared = what)
    window.WebSocket = class extends WebSocket {
      constructor(u) {
        super(u)
        window.sock = this
      }
    }
  })
  await page.goto(url)
  if (await page.locator('#createRoom:visible').count()) await page.click('#createRoom')
  await page.waitForSelector('.connected', { state: 'attached' })
  return page
}
const state = (page, src) =>
  page.evaluate((src) => window.sock.send(JSON.stringify({ type: 'state', src, pos: 0, play: !!src })), src)
const has = (page, selector) => page.evaluate((s) => !!document.querySelector(s), selector)

try {
  const phone = await browser.newContext(devices['iPhone 13'])
  const host = await open(phone, base)
  const friend = await open(await browser.newContext(devices['iPhone 13']), host.url())
  await host.waitForSelector('.peer')

  // camera and microphone are off on arrival: said until one of them was used, and never again
  const note = host.getByText('Kamera dan mikrofonmu masih mati')
  assert.ok(await note.isVisible())
  await host.click('#mic')
  await host.waitForSelector('#mic.active')
  assert.ok(!(await note.isVisible()))
  await host.click('#mic')
  await host.waitForSelector('#mic:not(.active)')
  assert.ok(!(await note.isVisible()))
  await host.reload()
  await host.waitForSelector('.connected', { state: 'attached' })
  await host.waitForSelector('.peer')
  assert.ok(!(await note.isVisible()), 'the note is back after a reload')
  step('camera and microphone being off is said until the first use')

  // the first minute: say what to do in words, with a way to ask for what only the other can do
  await host.click('#pickVideo')
  await host.getByRole('heading', { name: 'Pilih tontonan' }).waitFor()
  assert.equal(await host.locator('#tab').count(), 0, 'a phone cannot share a tab')
  await host.click('#close')
  await friend.click('#pickVideo')
  await friend.getByRole('button', { name: 'Minta kontrol' }).click()
  await host.getByRole('button', { name: 'Kasih kontrol' }).waitFor()
  await host.click('#close')
  step('a phone can pick a video, or ask for the control')

  await host.click('#people')
  await host.getByRole('button', { name: 'Undang teman' }).click()
  await host.getByRole('button', { name: 'Bagikan' }).click()
  assert.equal((await host.evaluate(() => window.shared)).url, host.url())
  await host.click('#close')
  step('the invitation goes out through the share sheet of the phone')

  const upright = host.viewportSize()
  await host.setViewportSize({ width: 360, height: 640 })
  assert.ok(await host.locator('#reactions button').first().isVisible(), 'no quick reactions on a short phone')
  await host.setViewportSize(upright)
  step('a short phone keeps the quick reactions')

  await state(host, 'demo')
  await host.waitForSelector('#player.playing')
  await host.waitForTimeout(3500) // controls hide
  const box = await host.locator('#player').boundingBox()
  await host.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 3)
  await host.waitForTimeout(500)
  assert.equal(await host.getAttribute('#play', 'title'), 'Jeda', 'a tap on the picture paused the room')
  step('a tap only reveals the controls')

  await host.evaluate(() => document.querySelector('#full').click())
  const view = host.viewportSize()
  assert.deepEqual(await host.locator('#player.fill').boundingBox(), { x: 0, y: 0, ...view })
  await host.click('#exitFull')
  assert.ok(!(await has(host, '.fill')))
  step('fullscreen fills the page and can be left')

  await host.evaluate(() => document.querySelector('#theater').click())
  assert.ok(await has(host, 'body.cinema'))
  await host.evaluate(() => document.querySelector('#full').click())
  await state(host, '')
  await host.waitForSelector('body:not(.cinema)')
  assert.ok(!(await has(host, '.fill')))
  step('closing the video leaves theater and fullscreen')

  await host.setViewportSize({ width: 844, height: 390 })
  await host.evaluate(() => document.body.classList.remove('closed'))
  await host.waitForTimeout(500)
  const input = await host.locator('#message').boundingBox()
  assert.ok(input && input.y >= 0 && input.y + input.height <= 390, `chat box off screen: ${JSON.stringify(input)}`)
  step('chat stays usable with the phone on its side')
  await state(host, 'demo')
  await host.waitForSelector('body:not(.lounge)')
  const piled = await host.evaluate(() =>
    [...document.querySelectorAll('.tile')].flatMap((tile) => {
      const shown = [...tile.querySelectorAll('button, .tag')].filter((e) => e.checkVisibility()).map((e) => [e.className || e.id, e.getBoundingClientRect()])
      return shown.flatMap(([a, x], i) =>
        shown.slice(i + 1).filter(([, y]) => Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1).map(([b]) => a + ' over ' + b),
      )
    }),
  )
  assert.deepEqual(piled, [])
  await state(host, '')
  step('the buttons on small faces do not lie over each other')
  await host.setViewportSize(view)

  await host.evaluate(() => window.sock.close())
  await host.getByText('Koneksi terputus, menyambung ulang…').waitFor()
  await host.waitForSelector('#status.connected', { state: 'attached', timeout: 20000 })
  step('a lost connection is said out loud and comes back')

  const newer = await open(phone, host.url())
  await host.getByText('Ruang ini sekarang dibuka di tab lain').waitFor()
  await friend.waitForFunction(() => document.querySelectorAll('.peer').length === 1)
  await newer.waitForTimeout(3000)
  assert.equal(await friend.locator('.peer').count(), 1)
  step('a second tab replaces the first instead of doubling the person')

  await friend.click('#leave')
  await friend.getByRole('button', { name: 'Keluar', exact: true }).click()
  await friend.getByRole('button', { name: 'Ke beranda' }).click()
  await friend.waitForSelector('#createRoom:visible')
  await friend.setViewportSize({ width: 844, height: 390 })
  const make = await friend.locator('#createRoom').boundingBox()
  assert.ok(make.y + make.height <= 390, `the button to start is off screen: ${JSON.stringify(make)}`)
  step('leaving goes home, where a phone on its side shows the button to start')

  // a link to a friend's server talks to that server only, and keeps its key from any other
  const page = await named(await (await browser.newContext()).newPage())
  const hello = new Promise((resolve) =>
    page.routeWebSocket(/trycloudflare/, (ws) => ws.onMessage((m) => resolve([ws.url(), JSON.parse(m)]))),
  )
  await page.goto(base + '/#host=' + 'a'.repeat(64) + '&server=some-name')
  await page.click('#createRoom')
  const [url, auth] = await hello
  assert.equal(url, 'wss://some-name.trycloudflare.com/room')
  assert.equal(auth.creator, 'a'.repeat(64))
  assert.match(page.url(), /#[a-f0-9]{32}&server=some-name$/)
  assert.equal(await page.evaluate(() => sessionStorage.nobarCreator), undefined)
  const room = page.url().split('#')[1].split('&')[0]
  assert.equal(await page.evaluate((room) => localStorage['seat-' + room], room), undefined)
  assert.equal(await page.evaluate((room) => localStorage['seat-some-name-' + room], room), auth.token)
  step('a friend server link reaches that server and keeps its key separate')

  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
