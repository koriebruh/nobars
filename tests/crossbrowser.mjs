// Chrome's camera must keep moving on a Firefox friend's screen after the sender swaps the track
// (a reload, then a background). Needs the server on port 3000.
import { chromium, firefox } from 'playwright'
import assert from 'node:assert/strict'
import { named } from './named.mjs'

const base = process.env.BASE_URL || 'http://localhost:3000'
const chrome = await chromium.launch({
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
})
const fox = await firefox.launch({
  firefoxUserPrefs: {
    'media.navigator.streams.fake': true,
    'media.navigator.permission.disabled': true,
    'media.autoplay.default': 0,
  },
})
async function open(browser, url) {
  const page = await named(await (await browser.newContext()).newPage())
  await page.goto(url)
  if (await page.locator('#createRoom:visible').count()) await page.click('#createRoom')
  await page.waitForSelector('.connected', { state: 'attached' })
  return page
}
// the pixel in the middle of the friend's tile: the fake camera is bright there, green screen is darker
const middle = (page) =>
  page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 36 })
    const context = canvas.getContext('2d')
    context.drawImage(document.querySelector('.peer video'), 0, 0, 64, 36)
    return [...context.getImageData(32, 18, 1, 1).data].slice(0, 3)
  })
try {
  const host = await open(chrome, base)
  const friend = await open(fox, host.url())
  const see = () => friend.waitForFunction(() => document.querySelector('.peer video')?.videoWidth > 0)
  await host.click('#cam')
  await see()
  // the freeze needs a rejoin: the friend keeps its connection while the sender starts a new one
  for (const page of [host, friend]) await page.click('#mic')
  await friend.click('#cam')
  await host.reload()
  if (await host.locator('#createRoom:visible').count()) await host.click('#createRoom')
  await host.waitForSelector('.connected', { state: 'attached' })
  await host.waitForTimeout(3000)
  await host.click('#cam')
  await see()
  await friend.waitForTimeout(3000)
  await host.click('#boothOpen')
  await host.getByRole('tab', { name: 'Kamera' }).click()
  await host.locator('#booth').getByRole('tab', { name: 'Latar' }).click()
  await host.locator('#booth .boothLooks').getByRole('button', { name: 'Green screen' }).click()
  let pixel
  for (let i = 0; i < 60; i++) {
    await friend.waitForTimeout(1000)
    pixel = await middle(friend)
    if (pixel[0] < 40) break
  }
  assert.ok(pixel[0] < 40 && pixel[1] > 140, 'friend still sees the old picture: ' + pixel)
  console.log('Camera background reached a Firefox friend', pixel.join())
} finally {
  await chrome.close()
  await fox.close()
}
