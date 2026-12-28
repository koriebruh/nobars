// Every main state at desktop, laptop and phone sizes: no page overflow, no overlapping panels.
import { firefox } from 'playwright'
import assert from 'node:assert/strict'
import { named } from './named.mjs'
const base = process.env.BASE_URL || 'http://localhost:3000'
const shots = process.env.SHOTS || '/tmp'
const browser = await firefox.launch({ firefoxUserPrefs: { 'media.autoplay.default': 0 } })
const problems = []
const sizes = { fhd: [1920, 1080], laptop: [1366, 768], phone: [390, 844], landscape: [844, 390] }
async function check(page, name) {
  await page.waitForTimeout(500)
  const bad = await page.evaluate(() => {
    const out = []
    const box = (s) => {
      const el = document.querySelector(s)
      const r = el?.getBoundingClientRect()
      return el && el.checkVisibility({ visibilityProperty: true }) && r.width > 1 && r.height > 1 ? r : null
    }
    if (document.documentElement.scrollWidth > innerWidth + 1) out.push('horizontal scroll')
    const names = ['#player', '#self', '#other', '.peer', 'aside', 'footer']
    for (let i = 0; i < names.length; i++)
      for (let j = i + 1; j < names.length; j++) {
        const a = box(names[i]),
          b = box(names[j])
        // the dock floats over the stage on purpose while watching with the chat closed
        if (names[j] === 'footer' && getComputedStyle(document.querySelector('footer')).position === 'fixed') continue
        if (a && b && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2)
          out.push(names[i] + ' overlaps ' + names[j])
      }
    for (const el of document.querySelectorAll('aside button, footer button, .toolbar button, #controls button')) {
      const r = el.getBoundingClientRect()
      if (!document.fullscreenElement && el.checkVisibility({ visibilityProperty: true }) && r.width && (r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1))
        out.push('off screen: ' + (el.id || el.title))
    }
    const p = box('#player')
    return { out, ratio: p && +(p.width / p.height).toFixed(2), player: p && [Math.round(p.width), Math.round(p.height)] }
  })
  console.log(name.padEnd(24), JSON.stringify(bad.player), bad.ratio, bad.out.join('; '))
  problems.push(...bad.out.map((x) => name + ': ' + x))
  await page.screenshot({ path: shots + '/' + name + '.png' })
}
try {
  for (const [label, [width, height]] of Object.entries(sizes)) {
    const page = await named(await browser.newPage({ viewport: { width, height } }))
    page.setDefaultTimeout(30000)
    page.on('pageerror', (e) => problems.push(label + ': ' + e.message))
    await page.goto(base)
    await page.click('#createRoom')
    await page.waitForSelector('.connected', { state: 'attached' })
    await check(page, label + '-1-start')
    if (label === 'phone') {
      // Chat closed on a phone: the faces take the rest of the screen.
      await page.click('#hide')
      await check(page, label + '-1b-closed')
      const gap = await page.evaluate(() => innerHeight - Math.max(...[...document.querySelectorAll('.tile')].filter((t) => t.checkVisibility()).map((t) => t.getBoundingClientRect().bottom)))
      assert.ok(gap < 90, 'phone chat closed leaves ' + gap + 'px empty')
      await page.click('#chat')
    }
    if (await page.locator('#search').isHidden()) await page.click('#webPower')
    await page.fill('#search', 'https://youtu.be/aqz-KE-bpKQ')
    await page.press('#search', 'Enter')
    await page.waitForSelector('#back:visible')
    await page.waitForTimeout(3000)
    await check(page, label + '-2-youtube')
    if (await page.locator('#dockHandle:visible').count()) await page.locator('#dockHandle').dispatchEvent('click')
    await page.click('#source')
    await page.locator('dialog input').fill('https://example.com')
    await page.press('dialog input', 'Enter')
    await page.waitForFunction(() => document.querySelector('#webVideo').dataset.frames > 60)
    await check(page, label + '-3-browser')
    await page.click('#webFull')
    await check(page, label + '-4-fullscreen')
    await page.click('#exitFull')
    await page.click('#webMin')
    await check(page, label + '-5-minimized')
    await page.click('#webRestore')
    // Pinned person on the stage, then chat closed: the floating dock may cover the stage.
    await page.click('#self .pin')
    await check(page, label + '-6-pinned')
    await page.click('#player')
    if (await page.locator('#hide:visible').count()) {
      await page.click('#hide')
      await page.mouse.move(width / 2, height / 3)
      await page.waitForTimeout(4600)
      await check(page, label + '-7-closed')
      await page.locator('#dockHandle').dispatchEvent('click')
      await page.click('#chat')
    }
    // Real session round trip: open a video from the browser, then come back to the previous page.
    if (await page.locator('#dockHandle:visible').count()) await page.locator('#dockHandle').dispatchEvent('click')
    await page.fill('#address', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ')
    await page.press('#address', 'Enter')
    await page.waitForSelector('#back:visible')
    await page.click('#back')
    await page.waitForSelector('#web:visible')
    await page.waitForTimeout(5000)
    assert.ok(await page.locator('#web').isVisible(), 'returning to the browser bounced back')
    assert.match(await page.inputValue('#address'), /example\.com/)
    console.log(label.padEnd(24), 'back-to-browser ok')
    await page.click('#webClose')
    await page.waitForSelector('body.lounge')
    await page.close()
  }
  assert.deepEqual(problems, [])
  console.log('Layout passed')
} finally {
  await browser.close()
}
