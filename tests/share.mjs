// Screen share and closed-chat layouts. Firefox cannot auto-answer its screen picker, so Chromium is used.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { named } from './named.mjs'
const base = process.env.BASE_URL || 'http://localhost:3000'
const shots = process.env.SHOTS || '/tmp'
const browser = await chromium.launch({
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--auto-select-desktop-capture-source=Entire screen'],
})
const errors = []
const open = async (url, viewport, extra = {}) => {
  const page = await named(await (await browser.newContext({ viewport, permissions: ['camera', 'microphone'], ...extra })).newPage())
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  if (await page.locator('#createRoom:visible').count()) await page.click('#createRoom')
  await page.waitForSelector('.connected', { state: 'attached' })
  return page
}
const size = (page, s) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), +(r.width / r.height).toFixed(2)] }, s)
try {
  const a = await open(base, { width: 1366, height: 768 })
  const b = await open(a.url(), { width: 390, height: 844 }, { hasTouch: true, isMobile: true })
  await a.click('#share')
  await b.waitForFunction(() => document.querySelector('#screen').videoWidth > 0 && document.querySelector('#screen').currentTime > 1)
  await a.waitForTimeout(800)
  console.log('share received; sharer player', await size(a, '#player'))
  await a.screenshot({ path: shots + '/share.png' })
  await a.click('#hide')
  console.log('share, chat closed', await size(a, '#player'), 'cams', await size(a, '.cams'))
  await a.screenshot({ path: shots + '/share-closed.png' })
  await a.click('#chat')
  await a.click('#share')
  await b.waitForSelector('#screen[hidden]', { state: 'attached' })
  console.log('stop share ok')
  // Phone: a tap must bring back the player controls while a video is playing.
  // the stage rests only once the server says the share is over; until then the search box flickers by
  await a.waitForFunction(() => document.body.classList.contains('lounge'))
  await a.click('#webPower')
  await a.fill('#search', 'https://youtu.be/aqz-KE-bpKQ')
  await a.press('#search', 'Enter')
  await b.waitForSelector('#player.playing')
  await b.waitForTimeout(5000)
  const opacity = () => b.evaluate(() => getComputedStyle(document.querySelector('#controls')).opacity)
  const box = await b.locator('#player').boundingBox()
  await b.touchscreen.tap(box.x + box.width / 2, box.y + box.height * 0.4)
  await b.waitForTimeout(300)
  assert.equal(await opacity(), '1', 'controls stay hidden after a tap')
  assert.ok(await b.locator('#full').isVisible())
  await b.screenshot({ path: shots + '/phone-tap.png' })
  console.log('phone tap reveals controls')
  await a.click('#hide')
  console.log('video, chat closed', await size(a, '#player'))
  await a.screenshot({ path: shots + '/video-closed.png' })
  // Theme toggle flips and survives a reload.
  const theme = () => a.evaluate(() => document.documentElement.dataset.theme)
  const before = await theme()
  await a.click('footer .themeToggle')
  assert.notEqual(await theme(), before)
  await a.reload()
  assert.notEqual(await theme(), before)
  console.log('theme toggle ok')
  assert.deepEqual(errors, [])
  console.log('Share, touch and theme passed')
} finally {
  await browser.close()
}
