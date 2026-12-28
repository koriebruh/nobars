import { firefox } from 'playwright'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { named } from './named.mjs'
const start = Date.now()
const browser = await firefox.launch({ firefoxUserPrefs: { 'media.autoplay.default': 0 } })
try {
  const a = await named(await browser.newPage())
  const b = await named(await browser.newPage())
  for (const p of [a, b]) {
    p.setDefaultTimeout(22000)
    // Record the loudest sample actually scheduled for playback.
    await p.addInitScript(() => {
      window.peak = 0
      const start = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (...args) {
        for (const v of this.buffer.getChannelData(0)) window.peak = Math.max(window.peak, v)
        return start.apply(this, args)
      }
    })
    p.on('pageerror', (e) => console.error(e))
    p.on('console', (m) => /decoder/.test(m.text()) && console.log('CONSOLE', m.text()))
    await p.goto(p === a ? 'http://localhost:3014' : a.url())
    if (await p.locator('#createRoom:visible').count()) await p.click('#createRoom')
    await p.waitForSelector('.connected', { state: 'attached' })
  }
  if (await a.locator('#search').isHidden()) await a.click('#webPower')
  await a.fill('#search', 'nobar.test')
  await a.press('#search', 'Enter')
  for (const p of [a, b])
    await p.waitForFunction(() => document.querySelector('#webVideo').dataset.frames / 30 > 1)
  console.log('Video start after', Date.now() - start)
  await b.screenshot({ path: '/tmp/nobar-play.png' })
  await a.click('#access')
  await a.getByText(/Berikan kontrol/).click()
  await b.waitForSelector('#self #access')
  await b.click('#webVideo')
  await b.waitForTimeout(1700)
  const before = Date.now()
  const lag = () => b.evaluate(() => +document.querySelector('#webVideo').dataset.frames)
  console.log('frames drawn', await lag())
  await b.keyboard.type('h')
  await b.waitForFunction(() => {
    const v = document.querySelector('#webVideo')
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.drawImage(v, v.width / 2, v.height / 2, 1, 1, 0, 0, 1, 1)
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
    return r > 200 && g < 70 && b > 200
  })
  console.log('Input to visible frame ms:', Date.now() - before, await lag())
  await b.keyboard.type('ello', { delay: 65 })
  await b.selectOption('#webSpeed', '1.5')
  await b.waitForTimeout(1800)
  await b.screenshot({ path: '/tmp/nobar-interact.png' })
  console.log('address', await a.inputValue('#address'))
  const id = execFileSync('docker', ['ps', '--filter', 'ancestor=nobar-gecko:test', '-q'], {
    encoding: 'utf8',
  }).trim()
  if (id)
    console.log(
      execFileSync(
        'docker',
        ['stats', '--no-stream', '--format', '{{.MemUsage}} {{.CPUPerc}} {{.PIDs}}', id],
        { encoding: 'utf8' },
      ),
    )
  await a.waitForFunction(() => document.querySelector('#address').value.includes('hello&speed=1.5'))
  await a.waitForFunction(() => window.peak > 0.05)
  console.log('Input, speed, audio passed', Date.now() - start)
  await a.click('#webClose')
} finally {
  await browser.close()
}
