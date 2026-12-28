import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { named } from './tests/named.mjs'
const browser = await chromium.launch({
  args: [
    '--no-sandbox',
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
  ],
})
const errors = []
async function page(url, width, height) {
  const p = await named(await browser.newPage({ viewport: { width, height } }))
  p.setDefaultTimeout(8000)
  p.on('pageerror', (e) => {
    console.error(e)
    errors.push(e)
  })
  p.on('console', (msg) => {
    if (['error', 'warning'].includes(msg.type())) console.log(msg.text())
  })
  await p.goto(url)
  if (await p.locator('#createRoom:visible').count()) await p.click('#createRoom')
  await p.waitForSelector('.connected', { state: 'attached' })
  return p
}
try {
  const a = await page(process.env.BASE_URL || 'http://localhost:3000', 1366, 768)
  await a.screenshot({ path: '/tmp/nobar.png' })
  const b = await page(a.url(), 390, 844)
  await b.screenshot({ path: '/tmp/mob.png' })
  await b.fill('#message', 'Halo')
  await b.press('#message', 'Enter')
  await a.getByText('Halo').waitFor()
  await a.click('#source')
  await a.click('#demo')
  await a.click('#big')
  await b.waitForSelector('.playing')
  await a.click('#access')
  await a.getByText(/Berikan kontrol/).click()
  await b.waitForSelector('#self #access')
  await b.click('#play')
  await a.waitForSelector('#player:not(.playing)')
  const video = await readFile('tests/playback.webm')
  for (const p of [a, b])
    await p.route('https://video.test/watch.webm', (r) => {
      const start = Number(
        r
          .request()
          .headers()
          .range?.match(/bytes=(\d+)/)?.[1] || 0,
      )
      return r.fulfill({
        status: 206,
        headers: {
          'Accept-Ranges': 'bytes',
          'Content-Range': `bytes ${start}-${video.length - 1}/${video.length}`,
        },
        body: video.subarray(start),
        contentType: 'video/webm',
      })
    })
  await b.click('#source')
  await b.fill('#content input', 'https://video.test/watch.webm')
  await b.press('#content input', 'Enter')
  for (const p of [a, b]) await p.waitForFunction(() => document.querySelector('#movie').duration === 12)
  await b.click('#big')
  for (const p of [a, b])
    await p.waitForFunction(() => document.querySelector('#movie').currentTime > 0.6)
  await b.locator('#timeline').evaluate((t) => {
    t.value = 6
    t.dispatchEvent(new Event('change'))
  })
  for (const p of [a, b])
    await p.waitForFunction(() => document.querySelector('#movie').currentTime >= 5.9)
  await b.click('#play')
  await a.waitForSelector('#player:not(.playing)')
  const positions = await Promise.all(
    [a, b].map((p) => p.locator('#movie').evaluate((x) => x.currentTime)),
  )
  console.log('Local playback times after seek and pause', positions)
  assert.ok(Math.abs(positions[0] - positions[1]) < 0.3)
  await a.click('#settings')
  await a.check('#low')
  await a.click('#close')
  await a.click('#mic')
  await a.click('#cam')
  await b.click('#cam')
  for (const p of [a, b]) await p.waitForFunction(() => document.querySelector('.peer video')?.videoWidth > 0)
  await b.click('#share')
  await a.waitForFunction(() => document.querySelector('#screen').videoWidth > 0)
  await a.click('#access')
  await a.getByText('Hentikan berbagi').click()
  await b.waitForSelector('#screen[hidden]', { state: 'attached' })
  assert.equal(errors.length, 0)
  console.log('Two clients OK')
} finally {
  await browser.close()
}
