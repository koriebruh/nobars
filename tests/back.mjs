// Leaving a YouTube video goes back to where it was picked, not to a blank stage.
// Needs network access; server on port 3000.
import { firefox } from 'playwright'
import assert from 'node:assert/strict'
import { named } from './named.mjs'
const browser = await firefox.launch({ firefoxUserPrefs: { 'media.autoplay.default': 0 } })
const page = await named(await browser.newPage({ viewport: { width: 1366, height: 768 } }))
page.setDefaultTimeout(40000)
const playing = () => page.waitForSelector('iframe#youtube, #youtube iframe')
try {
  await page.goto(process.env.BASE_URL || 'http://localhost:3000')
  await page.click('#createRoom')
  await page.waitForSelector('.connected', { state: 'attached' })
  await page.click('#webPower')

  // 1. picked from the search dialog
  await page.click('[data-site="https://www.youtube.com/"]')
  await page.fill('#youtubeInput', 'lofi')
  await page.press('#youtubeInput', 'Enter')
  await page.locator('#ytResults button:has(img)').first().click()
  await playing()
  await page.click('#back')
  await page.waitForSelector('#ytResults button:has(img)')
  console.log('back returns to the search results')

  // 2. picked inside the shared browser
  await page.click('#browseYoutube')
  await page.waitForFunction(() => document.querySelector('#webVideo').dataset.frames > 60)
  const results = 'https://www.youtube.com/results?search_query=lofi'
  await page.fill('#address', results)
  await page.press('#address', 'Enter')
  await page.waitForFunction(() => document.querySelector('#address').value.includes('results'))
  await page.waitForTimeout(2000)
  await page.fill('#address', 'https://www.youtube.com/watch?v=M7lc1UVf-VE')
  await page.press('#address', 'Enter')
  await playing()
  await page.click('#back')
  await page.waitForSelector('#web:visible')
  await page.waitForFunction(() => document.querySelector('#address').value.includes('results'))
  console.log('back returns to the shared browser page')
  await page.click('#webClose')
} catch (error) {
  console.log(await page.evaluate(() => [document.querySelector('#address')?.value, document.querySelector('#toast')?.textContent]))
  throw error
} finally {
  await page.screenshot({ path: (process.env.SHOTS || '/tmp') + '/back.png' }).catch(() => {})
  await browser.close()
}
