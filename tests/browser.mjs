import { firefox } from 'playwright'
import assert from 'node:assert/strict'
import { named } from './named.mjs'
const browser = await firefox.launch({ firefoxUserPrefs: { 'media.autoplay.default': 0, 'media.volume_scale': '0.0' } })
const base = process.env.BASE_URL || 'http://localhost:3000'
const errors = []
async function client(url, width = 1366, height = 768) {
  const page = await named(await browser.newPage({ viewport: { width, height } }))
  page.setDefaultTimeout(18000)
  page.on('pageerror', (e) => {
    console.error(e)
    errors.push(e)
  })
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type())) console.log(m.text())
  })
  await page.goto(url)
  if (await page.locator('#createRoom:visible').count()) await page.click('#createRoom')
  await page.waitForSelector('.connected', { state: 'attached' })
  return page
}
try {
  const host = await client(base)
  const peer = await client(host.url(), 1024, 720)
  if (await host.locator('#search').isHidden()) await host.click('#webPower')
  await host.fill('#search', process.env.QUERY || 'example.com')
  await host.press('#search', 'Enter')
  await host.waitForSelector('#web:visible')
  for (const p of [host, peer])
    await p.waitForFunction(() => document.querySelector('#webVideo').dataset.frames > 2)
  await host.screenshot({ path: '/tmp/nobar-gecko.png' })
  assert.ok(await peer.isDisabled('#address'))
  await host.click('#access')
  await host.getByText(/Berikan kontrol/).click()
  await peer.waitForSelector('#self #access')
  assert.ok(await host.isEnabled('#address'), 'the owner lost control by sharing it')
  for (const p of [host, peer])
    await p.waitForFunction(() => document.querySelector('#webVideo').height === 720)
  await peer.fill('#address', 'https://www.bing.com')
  await peer.press('#address', 'Enter')
  await host.waitForFunction(() => document.querySelector('#address').value.includes('www.bing.com'))
  await peer.waitForTimeout(2300)
  await peer.screenshot({ path: '/tmp/nobar-gecko-peer.png' })
  await host.click('#access')
  await host.getByText('Ambil kembali kontrol', { exact: true }).click()
  await host.click('#webClose')
  await peer.waitForSelector('body.lounge')
  assert.equal(errors.length, 0)
  console.log('Gecko and controls passed')
} finally {
  await browser.close()
}
