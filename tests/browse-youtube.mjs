import { firefox } from 'playwright'
import assert from 'node:assert/strict'
import { named } from './named.mjs'
const browser = await firefox.launch({ firefoxUserPrefs: { 'media.autoplay.default': 0 } })
const page = await named(await browser.newPage({ viewport: { width: 1440, height: 960 } }))
const base = process.env.BASE_URL || 'http://localhost:3000'
const errors = []
page.on('pageerror', (e) => errors.push(e))
page.setDefaultTimeout(25000)
try {
  await page.goto(base)
  await page.click('#createRoom')
  await page.waitForSelector('.connected', { state: 'attached' })
  await page.click('#webPower')
  await page.click('[data-site="https://www.youtube.com/"]')
  await page.click('#browseYoutube')
  await page.waitForFunction(() => document.querySelector('#webVideo').dataset.frames > 5)
  await page.screenshot({ path: '/tmp/nb-yt-home.jpg' })
  console.log(
    'Homepage',
    await page.inputValue('#address'),
    await page.locator('.webTab').allTextContents(),
  )
  await page.fill('#address', 'https://www.youtube.com/watch?v=M7lc1UVf-VE')
  await page.press('#address', 'Enter')
  await page.waitForFunction(
    () => document.querySelector('#youtube iframe') || document.querySelector('iframe#youtube'),
  )
  const frame = await page
    .locator('iframe#youtube')
    .elementHandle()
    .then((e) => e.contentFrame())
  await frame.waitForFunction(() => document.querySelector('video')?.currentTime > 2)
  const t = await frame
    .locator('video')
    .first()
    .evaluate((v) => v.currentTime)
  await page.waitForTimeout(7000)
  const later = await frame
    .locator('video')
    .first()
    .evaluate((v) => v.currentTime)
  console.log('After browse', t, later)
  assert.ok(later > t + 4)
  assert.deepEqual(errors, [])
} finally {
  await page.screenshot({ path: '/tmp/nb-yt-end.jpg' }).catch(() => {})
  await page
    .locator('#webClose')
    .click({ timeout: 500 })
    .catch(() => {})
  await browser.close()
}
