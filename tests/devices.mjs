import { firefox } from 'playwright'
import assert from 'node:assert/strict'
import { named } from './named.mjs'
const browser = await firefox.launch({
  firefoxUserPrefs: {
    'media.navigator.streams.fake': true,
    'media.navigator.permission.disabled': true,
    'media.setsinkid.enabled': true,
  },
})
try {
  const page = await named(await browser.newPage())
  page.setDefaultTimeout(9000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e))
  await page.goto(process.env.BASE_URL || 'http://localhost:3000')
  if (await page.locator('#createRoom:visible').count()) await page.click('#createRoom')
  await page.waitForSelector('.connected', { state: 'attached' })
  await page.click('#cam')
  await page.click('#mic')
  await page.waitForSelector('#cam.active')
  await page.waitForSelector('#mic.active')
  await page.click('#settings')
  await page.waitForSelector('fieldset select option:nth-child(2)', { state: 'attached' })
  await page.screenshot({ path: '/tmp/nobar-settings.png' })
  const choices = page.locator('fieldset select')
  assert.equal(await choices.count(), 3)
  for (const [i, name] of ['nobarMic', 'nobarCam', 'nobarSpeaker'].entries()) {
    const picker = choices.nth(i)
    if ((await picker.isDisabled()) || (await picker.locator('option').count()) < 2) {
      console.log('Unavailable in this engine:', name)
      continue
    }
    await picker.selectOption({ index: 1 })
    await page.waitForFunction((name) => !!localStorage[name], name)
  }
  await page.getByLabel(/Cerminkan/).uncheck()
  await page.waitForFunction(() => document.querySelector('#local').style.transform === 'none')
  await page.locator('#low').check()
  await page.getByText('Tes speaker', { exact: true }).click()
  await page.waitForTimeout(900)
  await page.reload()
  if (await page.locator('#createRoom:visible').count()) await page.click('#createRoom')
  await page.waitForSelector('.connected', { state: 'attached' })
  await page.click('#settings')
  assert.ok(await page.locator('#low').isChecked())
  assert.ok(!(await page.getByLabel(/Cerminkan/).isChecked()))
  await page.click('#close')
  // the camera arrow lists cameras only; looks are one button away
  await page.click('#camMenu')
  await page.locator('#deviceMenu').getByRole('button', { name: 'Filter, hiasan & latar' }).click()
  assert.ok(await page.locator('#deviceMenu').isHidden())
  const tab = (name) => page.locator('#looks').getByRole('tab', { name })
  await tab('Filter').focus()
  await page.keyboard.press('ArrowRight')
  assert.equal(await tab('Hiasan').getAttribute('aria-selected'), 'true')
  // the offer to turn the camera on, no add-on, the cat
  for (let i = 0; i < 3; i++) await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  const cat = page.locator('#looks').getByRole('button', { name: 'Kucing' })
  assert.equal(await cat.getAttribute('aria-pressed'), 'true')
  assert.ok(await cat.evaluate((b) => b === document.activeElement), 'the choice lost the focus')
  assert.equal(await page.evaluate(() => localStorage.nobarSticker), 'cat')
  await page.keyboard.press('Escape')
  assert.ok(await page.locator('#looks').isHidden())
  assert.deepEqual(errors, [])
  console.log('Device preferences OK')
} finally {
  await browser.close()
}
