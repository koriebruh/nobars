// Camera backgrounds, colour filters and face add-ons, seen from the friend's side. Server on port 3000.
// A broken background must never show friends the real room.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import { faceVideo, poses } from './fixture/face.mjs'
import { named } from './named.mjs'

const base = process.env.BASE_URL || 'http://localhost:3000'
const errors = []
const step = (text) => console.log('ok', text)
const shots = process.env.SHOTS || '/tmp',
  camera = `${shots}/nobar-face-${process.pid}.mjpeg`
const drawing = await chromium.launch()
await faceVideo(drawing, camera)
await drawing.close()
const browser = await chromium.launch({
  args: [
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    '--use-file-for-fake-video-capture=' + camera,
  ],
})
async function open(url, saved = {}) {
  const context = await named(await browser.newContext({ viewport: { width: 1366, height: 768 } }))
  await context.addInitScript((saved) => {
    for (const key in saved) localStorage[key] ??= saved[key]
    // every camera opened, to check that its light goes out
    window.opened = []
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (c) => {
      if (window.cameraBusy) throw new DOMException('busy', 'NotReadableError')
      await window.permission
      const media = await real(c)
      window.opened.push(...media.getVideoTracks())
      return media
    }
  }, saved)
  const page = await context.newPage()
  page.setDefaultTimeout(40000)
  page.files = []
  context.on('request', (r) => page.files.push(r.url()))
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => /Content Security Policy/.test(m.text()) && errors.push(m.text()))
  await page.goto(url)
  if (await page.locator('#createRoom:visible').count()) await page.click('#createRoom')
  await page.waitForSelector('.connected', { state: 'attached' })
  return page
}
// counts the pictures a friend was ever shown
const watch = (page) =>
  page.evaluate(() => {
    window.pictures = 0
    setInterval(() => {
      const v = document.querySelector('.peer video')
      if (v?.srcObject && v.videoWidth) window.pictures++
    }, 30)
  })
const pictures = (page) => page.evaluate(() => window.pictures)
const seesCamera = (page) => page.waitForFunction(() => {
    const v = document.querySelector('.peer video')
    return v?.srcObject && v.videoWidth > 0 && v.currentTime > 0.3
  })
const seesNothing = (page) => page.waitForFunction(() => !document.querySelector('.peer video')?.srcObject)
const lightsOff = (page) => page.evaluate(() => window.opened.every((t) => t.readyState === 'ended'))
const asked = (page) => page.getByRole('heading', { name: 'Latar belakang gagal' }).waitFor()
const pick = (tab) => async (page, name) => {
  await page.click('.looksOpen')
  await page.locator('#looks').getByRole('tab', { name: tab }).click()
  await page.locator('#looks').getByRole('button', { name, exact: true }).click()
  await page.evaluate(() => document.querySelector('#looks').hidePopover()) // Escape could close the question
}
const [filter, sticker, background] = ['Filter', 'Hiasan', 'Latar'].map(pick)
// The friend's picture as numbers: its corner, how much colour it has, and the red pixels
const sample = (page) =>
  page.evaluate(() => {
    const ctx = new OffscreenCanvas(160, 90).getContext('2d')
    ctx.drawImage(document.querySelector('.peer video'), 0, 0, 160, 90)
    const { data } = ctx.getImageData(0, 0, 160, 90)
    let colour = 0,
      red = 0,
      low = 255,
      high = 0
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = data.subarray(i, i + 3)
      colour = Math.max(colour, r > 150 && g < 90 ? 0 : Math.max(r, g, b) - Math.min(r, g, b))
      if (r > 150 && g < 90 && b < 90) red++
      low = Math.min(low, g)
      high = Math.max(high, g)
    }
    return { corner: [...data.subarray(4 * 325, 4 * 325 + 3)], colour, red, spread: high - low }
  })
async function until(page, test, label) {
  let seen
  for (let i = 0; i < 60; i++) {
    if (test((seen = await sample(page)))) return seen
    await page.waitForTimeout(250)
  }
  assert.fail(label + ': ' + JSON.stringify(seen))
}
const grey = (s) => s.colour < 14
const plain = (page) =>
  page.waitForFunction(() => window.opened.includes(document.querySelector('#local').srcObject?.getVideoTracks()[0]))
// What the friend sees: for each pose the middle of the pixels of one colour, in 640 x 360.
// The wall colour in the corner tells the pose; -1 when a background hides it.
const find = (page, colour) =>
  page.evaluate(
    async ([colour, walls]) => {
      const video = document.querySelector('.peer video'),
        ctx = new OffscreenCanvas(640, 360).getContext('2d', { willReadFrequently: true }),
        is = { red: (r, g, b) => r > 185 && g < 60 && b < 60, violet: (r, g, b) => b > 190 && r < 215 && g < 170 && b - g > 50 }[colour]
      const poses = {}
      let last,
        since = 0
      const end = performance.now() + 17000
      while (performance.now() < end) {
        ctx.drawImage(video, 0, 0, 640, 360)
        const { data } = ctx.getImageData(0, 0, 640, 360)
        const wall = walls.findIndex((w) => w.every((v, i) => Math.abs(v - data[(20 * 640 + 20) * 4 + i]) < 25))
        if (wall !== last) since = performance.now()
        last = wall
        let n = 0,
          x = 0,
          y = 0
        for (let i = 0; i < data.length; i += 4)
          if (is(data[i], data[i + 1], data[i + 2])) {
            n++
            x += (i / 4) % 640
            y += Math.floor(i / 4 / 640)
          }
        // the picture has settled, and the next pose is not there yet
        if (performance.now() - since > 1000) poses[wall] = { n, x: x / n, y: y / n }
        await new Promise((done) => setTimeout(done, 60))
      }
      return poses
    },
    [colour, poses.map((p) => p.wall)],
  )
// a point of the sticker drawing, on the face of a pose
const place = ({ x, y, eyes, tilt }, px, py) => {
  const a = (tilt * Math.PI) / 180,
    u = ((px - 250) * eyes) / 100,
    v = ((py - 360) * eyes) / 100
  return [x + u * Math.cos(a) - v * Math.sin(a), y + u * Math.sin(a) + v * Math.cos(a)]
}
// aside: how far the drawing moves along on a turned head
function follows(seen, [px, py], label, aside = 0) {
  for (const [i, pose] of poses.entries()) {
    const [x, y] = place(pose, px + aside * (pose.turn || 0), py),
      off = Math.hypot(seen[i]?.x - x, seen[i]?.y - y) / pose.eyes
    // the detector takes the turn of a drawn head for a stronger one
    assert.ok(off < (pose.turn ? 0.28 : 0.15), `${label}, pose ${i}: ${off} eye distances off, ${JSON.stringify(seen[i])}, wanted ${x},${y}`)
  }
  const size = (i) => Math.sqrt(seen[i].n) / poses[i].eyes
  assert.ok(Math.abs(size(3) / size(1) - 1) < 0.2, label + ' does not grow with the face')
}

try {
  // 1. saved background that cannot load
  // with a filter on, which must not let anything through either
  const a = await open(base, { nobarEffect: 'blur', nobarFilter: 'soft' })
  const b = await open(a.url())
  await a.waitForSelector('.peer', { state: 'attached' })
  await watch(b)
  await a.route('**/vision/worker.js', (r) => r.abort())
  await a.click('#cam')
  await asked(a)
  await a.waitForTimeout(1500)
  assert.equal(await pictures(b), 0, 'the friend saw the room')
  assert.ok(await lightsOff(a), 'the camera is still open')
  step('a background that fails to load keeps the camera off')

  // 1b. leaving while the background still loads
  const leaver = await open(base, { nobarEffect: 'blur' })
  await leaver.route('**/vision/worker.js', () => {}) // never answers
  await leaver.click('#cam')
  await leaver.waitForFunction(() => window.opened.length)
  await leaver.waitForTimeout(500)
  await leaver.click('#leave')
  await leaver.click('#content button')
  await leaver.waitForTimeout(300)
  assert.ok(await lightsOff(leaver), 'the camera stays on after leaving')
  await leaver.context().close()
  // or while the browser still asks for permission
  const asking = await open(base, { nobarEffect: 'blur' })
  await asking.route('**/vision/worker.js', () => {})
  await asking.evaluate(() => void (window.permission = new Promise((done) => (window.allow = done))))
  await asking.click('#cam')
  await asking.click('#leave')
  await asking.click('#content button')
  await asking.evaluate(() => window.allow())
  await asking.waitForFunction(() => window.opened.length)
  await asking.waitForTimeout(500)
  assert.ok(await lightsOff(asking), 'permission given after leaving opens the camera')
  await asking.context().close()
  step('leaving while a background loads turns the camera off')

  // 1c. a browser whose storage is full still hides the room
  const full = await open(base)
  const guest = await open(full.url())
  await full.click('#cam')
  await seesCamera(guest)
  await full.evaluate(() => {
    let text = 'x'.repeat(1e6)
    for (let n = 0; text; n++)
      try {
        localStorage['fill' + n] = text
      } catch {
        text = text.slice(0, text.length >> 1)
      }
  })
  await background(full, 'Pink')
  await until(guest, ({ corner: [r, g, b] }) => r > 235 && Math.abs(g - 209) < 22 && Math.abs(b - 227) < 22, 'the background with a full storage')
  for (const page of [full, guest]) await page.context().close()
  step('a full storage does not keep a background off')

  // 2. only the explicit choice shows the real camera
  await a.getByRole('button', { name: 'Tampilkan kamera asli' }).click()
  await seesCamera(b)
  assert.equal(await a.evaluate(() => localStorage.nobarEffect), '')
  step('the user can choose to go on without it')

  // 3. the plain camera is on and the background picked now fails
  await background(a, 'Buram')
  await asked(a)
  await seesNothing(b)
  assert.ok(await lightsOff(a))
  step('a failed switch turns the plain camera off')
  await a.getByRole('button', { name: 'Tampilkan kamera asli' }).click()
  await seesCamera(b)
  await a.evaluate(() => (window.cameraBusy = true))
  await background(a, 'Buram')
  await asked(a)
  await seesNothing(b)
  await a.evaluate(() => (window.cameraBusy = false))
  step('so does a camera that cannot be reopened for the background')

  // 4. it breaks while running: one mask, then an error
  await a.unroute('**/vision/worker.js')
  for (const [name, broken] of [
    ['reports an error', "postMessage({ error: 'boom' })"],
    ['crashes', "throw Error('boom')"],
    ['hangs', ''],
  ]) {
    await a.route('**/vision/worker.js', (r) =>
      r.fulfill({
        contentType: 'text/javascript',
        body: `postMessage({ ready: true })
          let n = 0
          onmessage = ({ data }) => {
            const { width, height } = data.frame ?? data
            if (++n < 40) return postMessage({ mask: new Uint8ClampedArray(width * height * 4), width, height })
            ${broken}
          }`,
      }),
    )
    await a.getByRole('button', { name: 'Coba lagi' }).click()
    await seesCamera(b)
    await asked(a)
    await seesNothing(b)
    assert.ok(await lightsOff(a))
    await a.unroute('**/vision/worker.js')
    step('a running background that ' + name + ' turns the camera off')
  }
  await a.getByRole('button', { name: 'Coba lagi' }).click()
  await seesCamera(b)
  await a.waitForTimeout(1500)
  assert.ok(await a.evaluate(() => localStorage.nobarEffect === 'blur' && !document.querySelector('dialog').open))
  step('trying again works')

  // the worker finds nobody, so all a friend may see is the plain colour: a filter that read the
  // camera instead of the finished picture would show the room here
  await a.route('**/vision/worker.js', (r) =>
    r.fulfill({
      contentType: 'text/javascript',
      body: `postMessage({ ready: true })
        onmessage = ({ data: { width, height } }) => postMessage({ mask: new Uint8ClampedArray(width * height * 4), width, height })`,
    }),
  )
  await a.click('#cam')
  await seesNothing(b)
  await background(a, 'Pink')
  await a.click('#cam')
  await seesCamera(b)
  await b.waitForTimeout(1000)
  for (const name of ['Halus', 'Pink manis', 'Cerah']) {
    await filter(a, name)
    await b.waitForTimeout(700)
    const { spread } = await sample(b)
    assert.ok(spread < 14, `the room shines through ${name}: ${spread}`)
  }
  step('a filter never shows the room behind a background')

  // a background picked while the camera is still opening for a filter; its model never answers here
  const e = await open(base, { nobarFilter: 'soft' })
  const f = await open(e.url())
  await e.waitForSelector('.peer', { state: 'attached' })
  await watch(f)
  await e.route('**/vision/worker.js', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }))
  await e.route('**/vision/effects.js', async (r) => {
    await new Promise((done) => setTimeout(done, 2500))
    await r.continue()
  })
  await e.click('#cam')
  await background(e, 'Buram')
  await e.waitForTimeout(6000)
  assert.ok(await e.evaluate(() => window.opened.length > 0), 'the camera was never opened')
  assert.equal(await pictures(f), 0, 'the room was shown before the background')
  await e.context().close()
  await f.context().close()
  step('a background picked while the camera opens comes before any picture')

  // 5. filters and face add-ons, on a fresh pair
  const c = await open(base)
  const d = await open(c.url())
  await c.click('#cam')
  await seesCamera(d)
  await c.waitForTimeout(500)
  assert.deepEqual(c.files.filter((f) => f.includes('/vision/')), [], 'something loads while everything is off')
  step('nothing is loaded while everything is off')

  const before = await sample(d)
  assert.ok(!grey(before), 'the test camera has no colour')
  await filter(c, 'Hitam putih')
  await until(d, grey, 'the friend does not see the filter')
  assert.ok(!c.files.some((f) => /vision\/(?!effects|tick)/.test(f)), 'a model was loaded for a filter')
  step('the friend sees a filter on its own, without loading a model')

  // another camera: the filter comes along, on a new track
  const last = await c.evaluate(() => window.opened.length)
  await c.click('#camMenu')
  await c.locator('#deviceMenu button').nth(1).click()
  await c.waitForFunction((n) => window.opened.length > n, last)
  await c.evaluate(() => document.querySelector('#deviceMenu').hidePopover())
  await c.waitForTimeout(1500)
  await until(d, grey, 'the filter is lost with another camera')
  step('it survives a camera switch')

  await filter(c, 'Asli')
  await plain(c)
  await until(d, (s) => !grey(s), 'the filter stays on')
  step('off again is the plain camera')

  // chosen while the camera is off
  await c.click('#cam')
  await seesNothing(d)
  await c.click('.looksOpen')
  await c.getByText('Kameramu mati').waitFor()
  await c.locator('#looks').getByRole('tab', { name: 'Filter' }).click()
  await c.locator('#looks').getByRole('button', { name: 'Hitam putih' }).click()
  await c.locator('#looks').getByRole('button', { name: 'Nyalakan kamera' }).click()
  await seesCamera(d)
  await until(d, grey, 'the choice made with the camera off is lost')
  await c.getByText('Kameramu mati').waitFor({ state: 'hidden' })
  await c.evaluate(() => document.querySelector('#looks').hidePopover())
  step('a choice made while the camera is off is used once it is on')

  // all three: a grey green screen, darker than every wall, and a nose that is still red
  await background(c, 'Green screen')
  await sticker(c, 'Badut')
  await until(d, ({ corner: [r, g, b], red }) => Math.max(Math.abs(r - g), Math.abs(g - b)) < 10 && g < 150 && red > 15, 'filter, add-on and background together')
  step('filter, add-on and background work together')
  await background(c, 'Asli')
  await sticker(c, 'Tanpa')
  await filter(c, 'Asli')
  await plain(c)
  c.files.length = 0

  await sticker(c, 'Badut')
  await d.waitForTimeout(3000)
  follows(await find(d, 'red'), [250, 415], 'clown nose', 48)
  assert.ok(!c.files.some((f) => /worker\.js|selfie/.test(f)), 'the background model was loaded for an add-on')
  step('the friend sees the clown nose follow place, size and tilt')

  await sticker(c, 'Pesta')
  await d.waitForTimeout(1500)
  // where the violet of the drawing itself is
  const violet = await d.evaluate(async () => {
    const image = new Image()
    image.src = 'vision/sticker-party.webp'
    await image.decode()
    const ctx = new OffscreenCanvas(500, 560).getContext('2d')
    ctx.drawImage(image, 0, 0, 500, 560)
    const { data } = ctx.getImageData(0, 0, 500, 560)
    let n = 0,
      x = 0,
      y = 0
    for (let i = 0; i < data.length; i += 4)
      if (data[i + 2] > 190 && data[i] < 215 && data[i + 1] < 170 && data[i + 2] - data[i + 1] > 50) {
        n++
        x += (i / 4) % 500
        y += Math.floor(i / 2000)
      }
    return [x / n, y / n + 15] // worn a little lower than drawn
  })
  follows(await find(d, 'violet'), violet, 'party hat')
  step('the hat tilts with the head')

  await background(c, 'Green screen')
  await d.waitForFunction(() => {
    const ctx = new OffscreenCanvas(64, 36).getContext('2d')
    ctx.drawImage(document.querySelector('.peer video'), 0, 0, 64, 36)
    const [r, g] = ctx.getImageData(2, 2, 1, 1).data
    return r < 60 && g > 130
  })
  await d.waitForTimeout(1500)
  assert.ok((await find(d, 'violet'))[-1].n > 200, 'no hat with a background')
  step('add-on and background work together')

  for (const name of ['Kucing', 'Santa', 'Pesta', 'Badut', 'Merona', 'Kacamata']) {
    await sticker(c, name)
    await d.waitForTimeout(1200)
    await d.locator('.peer video').screenshot({ path: `${shots}/nobar-hiasan-${name}.png` })
  }

  // 6. remembered, and a broken add-on never switches the camera or the background off
  await c.reload()
  await c.waitForSelector('.connected', { state: 'attached' })
  assert.equal(await c.evaluate(() => localStorage.nobarSticker), 'glasses')
  await c.route('**/vision/face.js', (r) => r.abort())
  await c.click('#cam')
  await c.getByText('Hiasan gagal dimuat').waitFor()
  await seesCamera(d)
  assert.ok(await c.evaluate(() => !document.querySelector('dialog').open))
  step('a broken add-on leaves the camera and its background on')

  // 7. off again: the plain camera, not a canvas
  await background(c, 'Asli')
  await sticker(c, 'Tanpa')
  await plain(c)
  step('off means the plain camera')

  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await rm(camera, { force: true })
}
