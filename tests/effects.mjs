// Camera backgrounds and face add-ons, seen from the friend's side. Server on port 3000.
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
const background = async (page, name) => {
  await page.click('#camMenu')
  await page.locator('#deviceMenu').getByRole('button', { name, exact: true }).click()
  await page.evaluate(() => document.querySelector('#deviceMenu').hidePopover()) // Escape could close the question
}
const sticker = background
// What the friend sees: for each pose the middle of the pixels of one colour, in 640 x 360.
// The wall colour in the corner tells the pose; -1 when a background hides it.
const find = (page, colour) =>
  page.evaluate(
    async ([colour, walls]) => {
      const video = document.querySelector('.peer video'),
        ctx = new OffscreenCanvas(640, 360).getContext('2d', { willReadFrequently: true }),
        is = { red: (r, g, b) => r > 150 && g < 80 && b < 80, violet: (r, g, b) => b > 190 && r < 165 && g < 145 }[colour]
      const poses = {}
      let last,
        since = 0
      const end = performance.now() + 14000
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
function follows(seen, [px, py], label) {
  for (const [i, pose] of poses.entries()) {
    const [x, y] = place(pose, px, py),
      off = Math.hypot(seen[i]?.x - x, seen[i]?.y - y) / pose.eyes
    assert.ok(off < 0.25, `${label}, pose ${i}: ${off} eye distances off, ${JSON.stringify(seen[i])}, wanted ${x},${y}`)
  }
  const size = (i) => Math.sqrt(seen[i].n) / poses[i].eyes
  assert.ok(Math.abs(size(3) / size(1) - 1) < 0.2, label + ' does not grow with the face')
}

try {
  // 1. saved background that cannot load
  const a = await open(base, { nobarEffect: 'blur' })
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

  // 5. face add-ons, on a fresh pair
  const c = await open(base)
  const d = await open(c.url())
  await c.click('#cam')
  await seesCamera(d)
  await c.waitForTimeout(500)
  assert.deepEqual(c.files.filter((f) => f.includes('/vision/')), [], 'something loads while everything is off')
  step('nothing is loaded while add-ons and backgrounds are off')

  await sticker(c, 'Hidung badut')
  await d.waitForTimeout(3000)
  follows(await find(d, 'red'), [250, 415], 'clown nose')
  assert.ok(!c.files.some((f) => /worker\.js|selfie/.test(f)), 'the background model was loaded for an add-on')
  step('the friend sees the clown nose follow place, size and tilt')

  await sticker(c, 'Topi pesta')
  await d.waitForTimeout(1500)
  // where the violet of the drawing itself is
  const violet = await d.evaluate(async () => {
    const image = new Image()
    image.src = 'vision/sticker-party.svg'
    await image.decode()
    const ctx = new OffscreenCanvas(500, 560).getContext('2d')
    ctx.drawImage(image, 0, 0)
    const { data } = ctx.getImageData(0, 0, 500, 560)
    let n = 0,
      x = 0,
      y = 0
    for (let i = 0; i < data.length; i += 4)
      if (data[i + 2] > 190 && data[i] < 165 && data[i + 1] < 145) {
        n++
        x += (i / 4) % 500
        y += Math.floor(i / 2000)
      }
    return [x / n, y / n]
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

  for (const name of ['Telinga kucing', 'Topi Santa', 'Topi pesta', 'Hidung badut', 'Pipi merona', 'Kacamata']) {
    await sticker(c, name)
    await d.waitForTimeout(1200)
    await d.locator('.peer video').screenshot({ path: `${shots}/nobar-hiasan-${name.replace(' ', '-')}.png` })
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
  await sticker(c, 'Tanpa hiasan')
  await c.waitForFunction(() => window.opened.includes(document.querySelector('#local').srcObject.getVideoTracks()[0]))
  step('off means the plain camera')

  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await rm(camera, { force: true })
}
