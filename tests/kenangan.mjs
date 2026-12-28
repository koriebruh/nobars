// Reactions that float, "Kirim sayang" and the shared heart. Server on port 3000 (BASE_URL).
import { chromium, devices } from 'playwright'
import assert from 'node:assert/strict'
import { named } from './named.mjs'

const base = process.env.BASE_URL || 'http://localhost:3000'
const shots = process.env.SHOTS
const step = (text) => console.log('ok', text)
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
async function until(check, what, ms = 8000) {
  const end = Date.now() + ms
  do {
    if (await check()) return
    await sleep(50)
  } while (Date.now() < end)
  assert.fail('timed out: ' + what)
}

const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] })
const errors = []
// `edit` changes what this page hears from the server: an older one, or one with the chat off
async function open(url, { edit, theme = 'dark', ...options } = {}) {
  const ctx = await named(await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true, colorScheme: theme, ...options }))
  ctx.setDefaultTimeout(15000)
  await ctx.exposeBinding('report', (_, text) => errors.push(text))
  await ctx.addInitScript((edit) => {
    addEventListener('securitypolicyviolation', (e) => window.report('CSP ' + e.effectiveDirective + ' ' + e.blockedURI))
    window.buzzed = []
    navigator.vibrate = (pattern) => window.buzzed.push(pattern)
    window.sent = []
    window.WebSocket = class extends WebSocket {
      constructor(address) {
        super(address)
        window.sock = this
      }
      send(data) {
        window.sent.push(String(data))
        super.send(data)
      }
      set onmessage(handle) {
        window.hear = (m) => handle({ data: JSON.stringify(m) })
        super.onmessage = (e) => {
          const m = JSON.parse(e.data)
          handle({ data: JSON.stringify(m.type === 'init' ? { ...m, ...edit } : m) })
        }
      }
    }
  }, edit)
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  return page
}
async function enter(url, options) {
  const page = await open(url, options)
  if (await page.locator('#createRoom:visible').count()) await page.click('#createRoom')
  await page.waitForSelector('#status.connected', { state: 'attached' })
  return page
}
const sent = (page, what) => page.evaluate((what) => window.sent.map((m) => JSON.parse(m)).filter((m) => m.type === 'sayang' && m.what === what).length, what)
const says = (page, text) => page.locator('#toast', { hasText: text }).waitFor()
const heart = (page, n = 0) => page.locator('.peer .sayangButton').nth(n)
async function give(page, label) {
  await sleep(1350) // the pause between two
  await heart(page).click()
  await page.locator('#deviceMenu .sayangRow').getByRole('button', { name: label }).click()
}
async function hold(page) {
  const box = await heart(page).boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
}
const gone = (page) => until(async () => !(await page.locator('.sayang, .float').count()), 'everything is taken away again')
// everything that can be pressed is still on top, and still where a click lands
const uncovered = (page) =>
  page.evaluate(() => {
    const layer = document.querySelector('.sayang')?.getBoundingClientRect(),
      bad = []
    for (const el of document.querySelectorAll('button, input, select, a')) {
      const r = el.getBoundingClientRect()
      if (!r.width || !el.checkVisibility({ visibilityProperty: true }) || r.bottom < 0 || r.top > innerHeight) continue
      if (layer && r.bottom > layer.top + 1 && r.top < layer.bottom - 1) bad.push('animation over ' + (el.id || el.title))
      for (const f of document.querySelectorAll('.float, .float *')) f.style.pointerEvents = 'auto'
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      for (const f of document.querySelectorAll('.float, .float *')) f.style.pointerEvents = ''
      if (top?.closest('.float')) bad.push('reaction over ' + (el.id || el.title))
    }
    return bad
  })

try {
  const a = await enter(base)
  const link = a.url()
  const b = await enter(link, { ...devices['iPhone 13'], defaultBrowserType: undefined, theme: 'light' })
  await a.waitForSelector('.peer')
  await b.waitForSelector('.peer')

  // ---- reactions
  await a.locator('#reactions button').first().click()
  for (const page of [a, b]) {
    await page.locator('.peer .float', { hasText: '❤️' }).waitFor()
    assert.equal(await page.locator('#self .float').count(), 1)
    assert.equal(await page.locator('.float small').first().textContent(), 'Teman 1')
  }
  await sleep(500)
  if (shots) for (const [page, name] of [[a, 'float-desktop-dark'], [b, 'float-phone-light']]) await page.screenshot({ path: `${shots}/${name}.png` })
  assert.equal(await b.locator('#messages .msg', { hasText: '❤️' }).count(), 1, 'and it is in the chat')
  await gone(a)
  for (const text of ['halo ❤️', '❤️❤️', '💜', 'b']) {
    await a.fill('#message', text)
    await a.press('#message', 'Enter')
  }
  await b.locator('.msg').nth(4).waitFor()
  assert.equal(await b.locator('.float').count(), 0, 'only a message that is exactly one reaction floats')
  for (let n = 0; n < 30; n++) await a.locator('#reactions button').nth(n % 6).click()
  await until(async () => (await b.locator('.msg').count()) === 35, 'all thirty are in the chat')
  const most = await b.evaluate(() => Math.max(...[...document.querySelectorAll('.tile')].map((t) => t.querySelectorAll('.float').length)))
  assert.ok(most > 0 && most <= 5, 'on one picture: ' + most)
  for (const page of [a, b]) assert.deepEqual(await uncovered(page), [])
  for (const page of [a, b]) await gone(page)
  step('a reaction floats over every picture on both screens, five at most, and over no control')

  // on the stage: the start page, a video, and the video in fullscreen
  await a.click('#source')
  await a.click('#demo')
  await b.waitForSelector('#player.demo')
  await a.locator('#reactions button').nth(5).click()
  await a.locator('#player > .float').waitFor()
  await b.locator('#player > .float').waitFor()
  await sleep(300)
  for (const page of [a, b]) assert.deepEqual(await uncovered(page), [])
  if (shots) await a.screenshot({ path: shots + '/float-stage.png' })
  await a.evaluate(() => document.querySelector('#player').requestFullscreen())
  await a.waitForSelector('#player #exitFull')
  await give(b, 'Peluk')
  await a.locator('#player > .sayang').waitFor()
  assert.deepEqual(await a.evaluate(() => [...document.querySelectorAll('#player button, #player input')].filter((el) => {
    const r = el.getBoundingClientRect(), l = document.querySelector('.sayang').getBoundingClientRect()
    return r.width && el.checkVisibility({ visibilityProperty: true }) && r.bottom > l.top + 1 && r.top < l.bottom - 1
  }).map((el) => el.id)), [])
  await sleep(1200)
  if (shots) await a.screenshot({ path: shots + '/hug-fullscreen.png' })
  await a.evaluate(() => document.exitFullscreen())
  await a.waitForSelector('body > .sayang')
  await gone(a)
  step('also on the stage, and inside a fullscreen video')

  // ---- one friend's hug
  const before = await a.evaluate(() => window.buzzed.length)
  for (const [label, text] of [['Hati', 'kirim hati'], ['Peluk', 'peluk kamu'], ['Cium', 'kirim cium'], ['Kangen', 'kangen kamu']]) {
    await give(b, label)
    await a.locator('.sayang p', { hasText: 'Teman 2 ' + text }).waitFor()
    await says(b, label + ' terkirim ke Teman 1')
    assert.deepEqual(await uncovered(a), [])
    assert.equal(await b.locator('.sayang').count(), 0, 'it plays for the friend only')
    if (shots) await sleep(1100), await a.screenshot({ path: `${shots}/${label}-desktop.png` })
  }
  assert.equal(await a.evaluate(() => window.buzzed.length), before + 4)
  await give(a, 'Kangen')
  await b.locator('.sayang p').waitFor()
  assert.deepEqual(await uncovered(b), [])
  await sleep(1100)
  if (shots) await b.screenshot({ path: shots + '/kangen-phone.png' })
  // the menu of the picture has them too, and a second one right away is held back
  await b.locator('.peer .expand').click()
  if (shots) await b.screenshot({ path: shots + '/menu-phone.png' })
  await b.locator('#deviceMenu .sayangRow').getByRole('button', { name: 'Cium' }).click()
  const kisses = await sent(b, 'kiss')
  await heart(b).click()
  await b.locator('#deviceMenu .sayangRow').getByRole('button', { name: 'Cium' }).click()
  await says(b, 'Pelan-pelan')
  assert.equal(await sent(b, 'kiss'), kisses)
  for (const page of [a, b]) await gone(page)
  step('heart, hug, kiss and kangen play on the friend’s screen, clear of every control')

  // ---- the shared heart
  await sleep(1350)
  await hold(a)
  await says(b, 'Teman 1 lagi nahan hati')
  await b.locator('.sayangButton.asked').waitFor()
  await a.locator('.sayangButton.holding').waitFor()
  await sleep(1000)
  await hold(b)
  for (const page of [a, b]) await page.locator('.sayang[data-what=both]').waitFor()
  await sleep(1400)
  if (shots) for (const [page, name] of [[a, 'both-desktop'], [b, 'both-phone']]) await page.screenshot({ path: `${shots}/${name}.png` })
  for (const page of [a, b]) await page.mouse.up()
  assert.equal(await a.locator('.holding, .asked').count(), 0)
  assert.equal(await a.locator('#deviceMenu:popover-open').count(), 0, 'letting go of a hold is not a tap')
  await gone(a)
  // let go in between: no shared heart. The keyboard can hold it too.
  await sleep(1350)
  await heart(a).focus()
  await a.keyboard.down('Enter')
  await b.locator('.sayangButton.asked').waitFor()
  await a.keyboard.up('Enter')
  await b.locator('.sayangButton:not(.asked)').waitFor()
  await hold(b)
  await a.locator('.sayangButton.asked').waitFor()
  assert.equal(await a.locator('.sayang').count(), 0)
  await b.mouse.up()
  await heart(a).focus()
  await a.keyboard.press('Enter')
  await a.locator('#deviceMenu:popover-open .sayangRow').waitFor()
  await a.keyboard.press('Escape')
  // the window loses the pointer: the hold must not go on for ever
  await sleep(1350)
  await hold(a)
  await b.locator('.sayangButton.asked').waitFor()
  await a.evaluate(() => dispatchEvent(new Event('blur')))
  await b.locator('.sayangButton:not(.asked)').waitFor()
  await a.mouse.up()
  step('both holding the heart shows one on both screens; letting go, losing focus and the keyboard work')

  // ---- what a page may be told, and what it may send
  const from = await a.evaluate(() => document.querySelector('.peer').id.slice(5))
  for (const m of [{ what: 'hug' }, { what: 'hug', from: 'x' }, { what: 'nope', from }, { what: '__proto__', from }, { from }])
    await a.evaluate((m) => window.hear({ type: 'sayang', name: 'x', ...m }), m)
  assert.equal(await a.locator('.sayang').count(), 0)
  await a.evaluate((from) => window.hear({ type: 'sayang', what: 'hug', from, name: '<img src=x onerror=report("markup")>' + 'x'.repeat(5000) }), from)
  await a.locator('.sayang p').waitFor()
  assert.equal(await a.locator('.sayang img').count(), 0)
  await gone(a)
  const to = await b.evaluate(() => document.querySelector('.peer').id.slice(5))
  await sleep(1100)
  await b.evaluate((to) => {
    for (let n = 0; n < 20; n++) window.sock.send(JSON.stringify({ type: 'sayang', what: n ? 'kiss' : 'hug', to }))
    for (const m of [{}, { to: 1 }, { to, what: ['hug'] }, { to, what: 'both' }]) window.sock.send(JSON.stringify({ type: 'sayang', ...m }))
  }, to)
  await a.locator('.sayang[data-what=hug]').waitFor()
  await sleep(500)
  assert.equal(await a.locator('.sayang').getAttribute('data-what'), 'hug', 'the flood behind it was dropped')
  assert.ok(await b.locator('#status.connected').count(), 'nobody is thrown out for it')
  await gone(a)
  step('malformed messages and a flood change nothing')

  // ---- chat switched off, an older server, less motion
  await a.locator('#reactions button').first().click()
  await a.locator('.float').first().waitFor()
  await a.evaluate(() => window.hear({ type: 'features', noChat: true }))
  assert.equal(await a.locator('.float').count(), 0)
  await heart(a).click()
  await a.locator('[data-lacks=chat]').waitFor()
  await a.evaluate(() => window.hear({ type: 'features' }))
  await b.context().close()
  await a.waitForSelector('.peer', { state: 'detached' })
  const old = await enter(link, { edit: { sayang: null }, reducedMotion: 'reduce' })
  await old.waitForSelector('.peer')
  await heart(old).click()
  await says(old, 'versi lama')
  assert.equal(await old.locator('#deviceMenu:popover-open').count(), 0)
  await give(a, 'Peluk')
  await old.locator('.sayang p').waitFor()
  assert.equal(await old.evaluate(() => document.getAnimations().filter((x) => x.effect.target?.closest?.('.sayang, .float')).length), 0)
  assert.deepEqual(await old.evaluate(() => window.buzzed), [])
  await a.locator('#reactions button').first().click()
  await old.locator('.float').first().waitFor()
  if (shots) await old.screenshot({ path: shots + '/reduced.png' })
  await gone(old)
  await old.context().close()
  step('quiet with the chat off, says so on an older server, and stands still with reduced motion')

  assert.deepEqual(errors, [])
  console.log('Kenangan passed')
} finally {
  await browser.close()
}
