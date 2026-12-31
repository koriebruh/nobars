import { firefox } from 'playwright'
import assert from 'node:assert/strict'
import { named } from './named.mjs'
const browser = await firefox.launch({ firefoxUserPrefs: { 'media.autoplay.default': 0, 'media.volume_scale': '0.0' } })
const page = await named(await browser.newPage())
const errors = []
page.on('pageerror', (e) => errors.push(e))
page.setDefaultTimeout(14000)
try {
  await page.goto(process.env.BASE_URL || 'http://localhost:3014')
  await page.click('#createRoom')
  await page.waitForSelector('.connected', { state: 'attached' })
  if (await page.locator('#search').isHidden()) await page.click('#webPower')
  await page.fill('#search', 'https://nobar.test/tabs')
  await page.press('#search', 'Enter')
  await page.waitForFunction(() => document.querySelector('#webVideo').dataset.frames > 2)
  await page.getByText('First page', { exact: true }).waitFor()
  await page.waitForFunction(() => Number(document.querySelector('#shield span').textContent) > 0)
  assert.equal(await page.locator('.webTab').count(), 1)
  await page.click('#webVideo')
  await page.waitForFunction(() => document.querySelector('#address').value.endsWith('/second'))
  assert.equal(await page.locator('.webTab').count(), 2)
  await page.getByText('First page', { exact: true }).click()
  await page.waitForFunction(() => document.querySelector('#address').value.endsWith('/tabs'))
  await page.click('#shield')
  await page.waitForSelector('#shield[aria-pressed=false]')
  await page.click('#shield')
  await page.waitForSelector('#shield[aria-pressed=true]')
  await page.click('#newTab')
  await page.waitForFunction(() => document.querySelectorAll('.webTab').length === 3)
  await page.waitForTimeout(400)
  await page.click('.webTab.current [title="Tutup tab"]')
  await page.waitForFunction(() => document.querySelectorAll('.webTab').length === 2)
  assert.deepEqual(errors, [])
  console.log('Popup, tracker, 3 tabs, switch and close OK')
  await page.waitForFunction(() => document.querySelector('#address').value.endsWith('/second'))
  await page.waitForTimeout(1500)
  // A restarted stream resets the drawn-frame counter.
  await page.evaluate(() => {
    let last = 0
    setInterval(() => {
      const n = +document.querySelector('#webVideo').dataset.frames
      if (n < last) window.restarted = true
      last = n
    }, 100)
  })
  const invitation = page.url()
  await page.click('#webVideo')
  await page.keyboard.type('zzexit', { delay: 90 })
  await page.waitForFunction(() => window.restarted && document.querySelector('#webVideo').dataset.frames > 30)
  assert.equal(page.url(), invitation)
  assert.ok(await page.locator('#status.connected').count())
  assert.ok((await page.inputValue('#address')).endsWith('/second'))
  console.log('Recovered video on same page and in same room after simulated worker exit')
} finally {
  await page.screenshot({ path: '/tmp/nb-tabs.jpg' })
  await page
    .locator('#webClose')
    .click({ timeout: 500 })
    .catch(() => {})
  await browser.close()
}
