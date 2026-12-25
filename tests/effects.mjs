// Camera backgrounds: a broken one must never show friends the real room. Server on port 3000.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const base = process.env.BASE_URL || 'http://localhost:3000'
const errors = []
const step = (text) => console.log('ok', text)
const browser = await chromium.launch({
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
})
async function open(url, saved = {}) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } })
  await context.addInitScript((saved) => {
    for (const key in saved) localStorage[key] ??= saved[key]
    // every camera opened, to check that its light goes out
    window.opened = []
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (c) => {
      const media = await real(c)
      window.opened.push(...media.getVideoTracks())
      return media
    }
  }, saved)
  const page = await context.newPage()
  page.setDefaultTimeout(40000)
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
const seesCamera = (page) => page.waitForFunction(() => document.querySelector('.peer video')?.videoWidth > 0)
const seesNothing = (page) => page.waitForFunction(() => !document.querySelector('.peer video')?.srcObject)
const lightsOff = (page) => page.evaluate(() => window.opened.every((t) => t.readyState === 'ended'))
const asked = (page) => page.getByRole('heading', { name: 'Latar belakang gagal' }).waitFor()
const background = async (page, name) => {
  await page.click('#camMenu')
  await page.locator('#deviceMenu').getByRole('button', { name, exact: true }).click()
  await page.keyboard.press('Escape')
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

  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
