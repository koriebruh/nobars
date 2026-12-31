// Reactions that float, "Kirim sayang", the album, "Hari jadian" and "Ide kencan". Server on port 3000
// (BASE_URL). One part only: node tests/memories.mjs room | home | album | booth
import { chromium, devices } from 'playwright'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { named } from './named.mjs'
import { cardDate, day, describe, together } from '../anniversary.js'
import { ideas } from '../dates.js'

const base = process.env.BASE_URL || 'http://localhost:3000'
const shots = process.env.SHOTS
const wanted = (part) => !process.argv[2] || process.argv[2] === part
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

// ---- the days, in time zones on both sides of the date line
for (const zone of ['Asia/Jakarta', 'America/Los_Angeles', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Europe/London']) {
  process.env.TZ = zone
  const count = (from, to, expected) => assert.deepEqual(together(from, to), expected, `${from} to ${to} in ${zone}`)
  count('2026-12-29', '2026-12-29', { day: 1 })
  count('2026-08-29', '2026-12-29', { day: 123, months: 4 })
  count('2026-08-30', '2026-12-30', { day: 123, months: 4 })
  count('2026-08-30', '2026-12-29', { day: 122 })
  // summer time begins or ends in between
  count('2026-03-28', '2026-03-30', { day: 3 })
  count('2026-10-24', '2026-11-02', { day: 10 })
  // leap days, and months without a 31st
  count('2024-02-28', '2024-03-01', { day: 3 })
  count('2024-02-29', '2025-02-28', { day: 366, years: 1 })
  count('2024-02-29', '2025-03-01', { day: 367 })
  count('2024-02-29', '2028-02-28', { day: 1461 })
  count('2024-02-29', '2028-02-29', { day: 1462, years: 4 })
  count('2026-01-31', '2026-02-28', { day: 29, months: 1 })
  count('2026-01-31', '2026-03-30', { day: 59 })
  count('2026-01-31', '2026-03-31', { day: 60, months: 2 })
  // still to come
  count('2027-01-01', '2026-12-31', { ahead: 1 })
  for (const bad of [undefined, null, '', 'x', '2026-13-01', '2026-00-10', '2026-02-29', '2026-04-31', '2026-1-1', '1800-01-01', '2026-01-01T00:00', 20260101])
    assert.equal(together(bad, '2026-12-29'), undefined, String(bad))
  for (const [h, m] of [[0, 0], [23, 59]]) assert.equal(day(new Date(2026, 0, 5, h, m)), '2026-01-05')
}
delete process.env.TZ
assert.equal(describe(together('2025-12-29', '2026-12-29')), 'Hari ke-366 · Selamat 1 tahun!')
assert.equal(describe({ day: 32, months: 1 }), 'Hari ke-32 · Selamat 1 bulan!')
assert.equal(describe({ ahead: 5 }), '5 hari lagi')
globalThis.localStorage = { nobarAnniversary: day(new Date()), nobarAnniversaryCard: '1' }
assert.equal(cardDate(), 'Hari ke-1')
globalThis.localStorage = { nobarAnniversary: '2999-01-01', nobarAnniversaryCard: '1' }
assert.match(cardDate(), new RegExp(String(new Date().getFullYear())), 'a day to come leaves the date on the card')
assert.ok(ideas.length >= 60 && new Set(ideas).size === ideas.length)
assert.ok(ideas.every((idea) => idea.length < 200))
step('days, leap days, short months, time zones and the list of ideas')

const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] })
const errors = []
// `edit` changes what this page hears from the server: an older one, or one with the chat off
async function open(url, { edit, theme = 'dark', before, store, now, ...options } = {}) {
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
          if (m.type === 'booth') window.lastBooth = m
          handle({ data: JSON.stringify(m.type === 'init' ? { ...m, ...edit } : m) })
        }
      }
    }
  }, edit)
  if (store) await ctx.addInitScript((store) => window === top && location.origin !== 'null' && !sessionStorage.seeded && (Object.assign(localStorage, store), (sessionStorage.seeded = 1)), store)
  if (before) await ctx.addInitScript(before)
  const page = await ctx.newPage()
  if (now) await page.clock.install({ time: now })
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
const sent = (page, what) => page.evaluate((what) => window.sent.map((m) => JSON.parse(m)).filter((m) => m.type === 'affection' && m.what === what).length, what)
const says = (page, text) => page.locator('#toast', { hasText: text }).waitFor()
const heart = (page, n = 0) => page.locator('.peer .affectionButton').nth(n)
async function give(page, label) {
  await sleep(1350) // the pause between two
  await heart(page).click()
  await page.locator('#deviceMenu .affectionRow').getByRole('button', { name: label }).click()
}
async function hold(page) {
  const box = await heart(page).boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
}
const gone = (page) => until(async () => !(await page.locator('.affection, .float').count()), 'everything is taken away again')
// everything that can be pressed is still on top, and still where a click lands
const uncovered = (page) =>
  page.evaluate(async () => {
    // what just moved is drawn first
    for (let n = 0; n < 2; n++) await new Promise(requestAnimationFrame)
    const layer = document.querySelector('.affection')?.getBoundingClientRect(),
      bad = []
    for (const el of document.querySelectorAll('button, input, select, a')) {
      const r = el.getBoundingClientRect()
      if (!r.width || !el.checkVisibility({ visibilityProperty: true }) || r.bottom < 0 || r.top > innerHeight) continue
      if (layer && r.bottom > layer.top + 1 && r.top < layer.bottom - 1 && r.right > layer.left + 1 && r.left < layer.right - 1) bad.push('animation over ' + (el.id || el.title))
      for (const f of document.querySelectorAll('.float, .float *')) f.style.pointerEvents = 'auto'
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      for (const f of document.querySelectorAll('.float, .float *')) f.style.pointerEvents = ''
      if (top?.closest('.float')) bad.push('reaction over ' + (el.id || el.title))
    }
    return bad
  })

async function room() {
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
  await a.locator('#player > .affection').waitFor()
  assert.deepEqual(await a.evaluate(() => [...document.querySelectorAll('#player button, #player input')].filter((el) => {
    const r = el.getBoundingClientRect(), l = document.querySelector('.affection').getBoundingClientRect()
    return r.width && el.checkVisibility({ visibilityProperty: true }) && r.bottom > l.top + 1 && r.top < l.bottom - 1
  }).map((el) => el.id)), [])
  await sleep(1200)
  if (shots) await a.screenshot({ path: shots + '/hug-fullscreen.png' })
  await a.evaluate(() => document.exitFullscreen())
  await a.waitForSelector('body > .affection')
  await sleep(200)
  assert.deepEqual(await uncovered(a), [], 'it finds a new place when the page changes')
  await gone(a)
  step('also on the stage, and inside a fullscreen video')

  // ---- one friend's hug
  const before = await a.evaluate(() => window.buzzed.length)
  for (const [label, text] of [['Hati', 'kirim hati'], ['Peluk', 'peluk kamu'], ['Cium', 'kirim cium'], ['Kangen', 'kangen kamu']]) {
    await give(b, label)
    await a.locator('.affection p', { hasText: 'Teman 2 ' + text }).waitFor()
    await says(b, label + ' terkirim ke Teman 1')
    assert.deepEqual(await uncovered(a), [])
    assert.equal(await b.locator('.affection').count(), 0, 'it plays for the friend only')
    if (shots) await sleep(1100), await a.screenshot({ path: `${shots}/${label}-desktop.png` })
  }
  assert.equal(await a.evaluate(() => window.buzzed.length), before + 4)
  await give(a, 'Kangen')
  await b.locator('.affection p').waitFor()
  assert.deepEqual(await uncovered(b), [])
  await sleep(1100)
  if (shots) await b.screenshot({ path: shots + '/missyou-phone.png' })
  // the menu of the picture has them too, and a second one right away is held back
  await b.locator('.peer .expand').click()
  if (shots) await b.screenshot({ path: shots + '/menu-phone.png' })
  await b.locator('#deviceMenu .affectionRow').getByRole('button', { name: 'Cium' }).click()
  const kisses = await sent(b, 'kiss')
  await heart(b).click()
  await b.locator('#deviceMenu .affectionRow').getByRole('button', { name: 'Cium' }).click()
  await says(b, 'Pelan-pelan')
  assert.equal(await sent(b, 'kiss'), kisses)
  for (const page of [a, b]) await gone(page)
  step('heart, hug, kiss and kangen play on the friend’s screen, clear of every control')

  // ---- the shared heart
  await sleep(1350)
  await hold(a)
  await says(b, 'Teman 1 lagi nahan hati')
  await b.locator('.affectionButton.asked').waitFor()
  await a.locator('.affectionButton.holding').waitFor()
  await sleep(1000)
  await hold(b)
  for (const page of [a, b]) await page.locator('.affection[data-what=both]').waitFor()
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
  await b.locator('.affectionButton.asked').waitFor()
  await a.keyboard.up('Enter')
  await b.locator('.affectionButton:not(.asked)').waitFor()
  await hold(b)
  await a.locator('.affectionButton.asked').waitFor()
  assert.equal(await a.locator('.affection').count(), 0)
  await b.mouse.up()
  await heart(a).focus()
  await a.keyboard.press('Enter')
  await a.locator('#deviceMenu:popover-open .affectionRow').waitFor()
  await a.keyboard.press('Escape')
  // the window loses the pointer: the hold must not go on for ever
  await sleep(1350)
  await hold(a)
  await b.locator('.affectionButton.asked').waitFor()
  await a.evaluate(() => dispatchEvent(new Event('blur')))
  await b.locator('.affectionButton:not(.asked)').waitFor()
  await a.mouse.up()
  step('both holding the heart shows one on both screens; letting go, losing focus and the keyboard work')

  // ---- what a page may be told, and what it may send
  const from = await a.evaluate(() => document.querySelector('.peer').id.slice(5))
  for (const m of [{ what: 'hug' }, { what: 'hug', from: 'x' }, { what: 'nope', from }, { what: '__proto__', from }, { from }])
    await a.evaluate((m) => window.hear({ type: 'affection', name: 'x', ...m }), m)
  assert.equal(await a.locator('.affection').count(), 0)
  await a.evaluate((from) => window.hear({ type: 'affection', what: 'hug', from, name: '<img src=x onerror=report("markup")>' + 'x'.repeat(5000) }), from)
  await a.locator('.affection p').waitFor()
  assert.equal(await a.locator('.affection img').count(), 0)
  await gone(a)
  const to = await b.evaluate(() => document.querySelector('.peer').id.slice(5))
  await sleep(1100)
  // the menus behind the heart, the camera button and "Filter" work from the keyboard
  const inside = (id) => b.waitForFunction((id) => document.querySelector(id).contains(document.activeElement), id)
  await heart(b).focus()
  await b.keyboard.press('Enter')
  await inside('#deviceMenu')
  await b.keyboard.press('Escape')
  assert.ok(await heart(b).evaluate((el) => el === document.activeElement), 'the focus does not go back to the heart')
  await b.focus('#camMenu')
  await b.keyboard.press('Enter')
  await inside('#deviceMenu')
  await b.locator('#deviceMenu button', { hasText: 'Filter' }).focus()
  await b.keyboard.press('Enter')
  await inside('#looks')
  await b.keyboard.press('Escape')
  await b.evaluate((to) => {
    for (let n = 0; n < 20; n++) window.sock.send(JSON.stringify({ type: 'affection', what: n ? 'kiss' : 'hug', to }))
    for (const m of [{}, { to: 1 }, { to, what: ['hug'] }, { to, what: 'both' }]) window.sock.send(JSON.stringify({ type: 'affection', ...m }))
  }, to)
  await a.locator('.affection[data-what=hug]').waitFor()
  await sleep(500)
  assert.equal(await a.locator('.affection').getAttribute('data-what'), 'hug', 'the flood behind it was dropped')
  assert.ok(await b.locator('#status.connected').count(), 'nobody is thrown out for it')
  await gone(a)
  step('malformed messages and a flood change nothing')

  // ---- chat switched off, an older server, less motion
  await a.locator('#reactions button').first().click()
  await a.locator('.float').first().waitFor()
  await a.evaluate(() => window.hear({ type: 'features', noChat: true }))
  assert.equal(await a.locator('.float').count(), 0)
  assert.ok(await heart(a).isHidden())
  await a.evaluate(() => window.hear({ type: 'features' }))
  await b.context().close()
  await a.waitForSelector('.peer', { state: 'detached' })
  const old = await enter(link, { edit: { affection: null }, reducedMotion: 'reduce' })
  await old.waitForSelector('.peer')
  await heart(old).click()
  await says(old, 'versi lama')
  assert.equal(await old.locator('#deviceMenu:popover-open').count(), 0)
  await give(a, 'Peluk')
  await old.locator('.affection p').waitFor()
  assert.equal(await old.evaluate(() => document.getAnimations().filter((x) => x.effect.target?.closest?.('.affection, .float')).length), 0)
  assert.deepEqual(await old.evaluate(() => window.buzzed), [])
  await a.locator('#reactions button').first().click()
  await old.locator('.float').first().waitFor()
  if (shots) await old.screenshot({ path: shots + '/reduced.png' })
  await gone(old)
  await old.context().close()
  step('quiet with the chat off, says so on an older server, and stands still with reduced motion')
}

const title = (page) => page.locator('dialog > h2').innerText()
async function home() {
  // half past eleven at night in Jakarta, the evening before an anniversary
  const store = { nobarAnniversary: '2024-12-30' }
  const page = await open(base, { store, now: new Date('2026-12-29T16:30:00Z'), timezoneId: 'Asia/Jakarta', locale: 'id-ID' })
  const line = page.locator('#anniversary p')
  assert.equal(await line.innerText(), 'Hari ke-730')
  assert.equal(await page.locator('#anniversary.party').count(), 0)
  await page.clock.fastForward(31 * 60000)
  await page.locator('#anniversary.party p', { hasText: 'Hari ke-731 · Selamat 2 tahun!' }).waitFor()
  await page.locator('.couple').scrollIntoViewIfNeeded()
  if (shots) await page.screenshot({ path: shots + '/home-party.png' })
  await page.click('#anniversary button')
  assert.equal(await page.inputValue('#anniversaryForm [name=date]'), '2024-12-30')
  await page.fill('#anniversaryForm [name=date]', '2027-01-04')
  await page.locator('.anniversaryNow', { hasText: '5 hari lagi' }).waitFor()
  await page.check('#anniversaryForm [name=card]')
  if (shots) await page.screenshot({ path: shots + '/anniversary.png' })
  await page.click('#anniversaryForm .primary')
  assert.equal(await line.innerText(), '5 hari lagi')
  await page.reload()
  assert.equal(await line.innerText(), '5 hari lagi')
  assert.deepEqual(await page.evaluate(() => [localStorage.nobarAnniversary, localStorage.nobarAnniversaryCard]), ['2027-01-04', '1'])
  await page.click('#anniversary button')
  // storage that is full
  await page.evaluate(() => (Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError') }))
  await page.click('#anniversaryForm .secondary')
  assert.equal(await line.innerText(), 'Pasang tanggal jadian kalian')
  assert.equal(await page.evaluate(() => localStorage.nobarAnniversary), undefined)
  await page.context().close()
  for (const junk of ['x', '2026-02-30', '<b>1</b>']) {
    const page = await open(base, { store: { nobarAnniversary: junk } })
    assert.equal(await page.locator('#anniversary p').innerText(), 'Pasang tanggal jadian kalian')
    await page.click('#anniversary button')
    assert.equal(await page.inputValue('#anniversaryForm [name=date]'), '')
    await page.context().close()
  }
  step('Hari jadian turns at midnight, celebrates, counts down, and survives junk')

  // ---- ideas: no chat on the home page, the chat of the room inside
  const lobby = await open(base, { ...devices['iPhone 13'], defaultBrowserType: undefined, theme: 'light' })
  await lobby.locator('.couple').scrollIntoViewIfNeeded()
  if (shots) await lobby.locator('.couple').screenshot({ path: shots + '/home-phone.png' })
  assert.ok(await lobby.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the page scrolls sideways')
  await lobby.click('#ideaOpen')
  const ready = (page) => page.getByRole('button', { name: 'Putar lagi' }).and(page.locator(':enabled')).waitFor()
  await ready(lobby)
  assert.ok(ideas.includes(await lobby.locator('.idea').textContent()))
  assert.equal(await lobby.getByRole('button', { name: 'Kirim ke chat' }).count(), 0)
  if (shots) await lobby.screenshot({ path: shots + '/idea-phone.png' })
  await lobby.context().close()
  const a = await enter(base),
    b = await enter(a.url(), { reducedMotion: 'reduce' })
  await a.waitForSelector('.peer')
  // the new button in the chat header, next to the longest name a room can have
  await a.click('#room')
  await a.fill('#content input', 'Nonton maraton bareng malam minggu y')
  await a.click('#content button')
  for (const [width, height] of [[360, 740], [844, 390], [1366, 768]]) {
    await a.setViewportSize({ width, height })
    if (await a.evaluate(() => document.body.classList.contains('closed'))) await a.click('#chat')
    assert.deepEqual(await a.evaluate(() => [...document.querySelectorAll('aside button')].filter((el) => {
      const r = el.getBoundingClientRect()
      return r.width && el.checkVisibility() && (r.left < 0 || r.right > innerWidth || r.bottom > innerHeight)
    }).map((el) => el.id || el.title).concat(document.documentElement.scrollWidth > innerWidth ? 'sideways' : [])), [], width + ' px')
  }
  // a phone on its side with a video has little room: still an animation, over no control
  const friend = await a.evaluate(() => document.querySelector('.peer').id.slice(5))
  await a.setViewportSize({ width: 844, height: 390 })
  await sleep(300) // the resize event comes later, and would put the hug right
  // the video starts right after the hug did: the controls come to where it is
  await a.evaluate((from) => {
    window.hear({ type: 'affection', what: 'hug', from, name: 'Bima' })
    window.sock.send(JSON.stringify({ type: 'state', src: 'demo', pos: 0, play: false }))
  }, friend)
  await a.waitForSelector('#player.demo')
  await a.locator('.affection').waitFor()
  assert.deepEqual(await uncovered(a), [], 'the hug stays where the controls are now')
  await gone(a)
  await a.evaluate((from) => window.hear({ type: 'affection', what: 'hug', from, name: 'Bima' }), friend)
  await a.locator('.affection').waitFor()
  assert.deepEqual(await uncovered(a), [])
  await sleep(1200)
  if (shots) await a.screenshot({ path: shots + '/hug-sideways.png' })
  await gone(a)
  await a.setViewportSize({ width: 1366, height: 768 })
  await a.click('#ideas')
  await ready(a)
  const idea = await a.locator('.idea').textContent()
  await a.getByRole('button', { name: 'Kirim ke chat' }).click()
  await b.locator('.msg', { hasText: idea }).waitFor()
  await b.click('#ideas')
  assert.ok(ideas.includes(await b.locator('.idea').textContent()), 'without motion it is there at once')
  await b.evaluate(() => window.hear({ type: 'features', noChat: true }))
  await b.getByRole('button', { name: 'Kirim ke chat' }).click()
  await b.locator('[data-lacks=chat]').waitFor()
  for (const page of [a, b]) await page.context().close()
  step('an idea is picked, and goes to the chat inside a room')
}

const cards = (page) => page.locator('.album li')
const done = '#booth [data-do=save]:visible'
async function shoot(page) {
  await page.click('#booth [data-do=start]')
  for (let n = 1; n <= 3; n++) {
    await page.locator('.boothStep', { hasText: 'Foto ' + n + ' ' }).waitFor()
    await page.click('#booth [data-do=next]')
  }
  await page.waitForSelector(done)
}
const kept = (page) => page.getByRole('button', { name: 'Tersimpan di Kenangan' }).waitFor()
async function look(page) {
  await page.getByRole('button', { name: 'Lihat Kenangan' }).click()
  await page.locator('.album ul').waitFor({ state: 'attached' })
}
// the switch for keeping every card lives in the album
async function autoKeep(page) {
  await look(page)
  await page.locator('.album .check').click()
  await page.click('#close')
}
// The booth from the keyboard, and photos that exist nowhere but in this page
async function booth() {
  const page = await enter(base)
  const focus = () => page.evaluate(() => document.activeElement.id || document.activeElement.className)
  await page.click('#cam')
  await page.focus('#boothOpen')
  await page.keyboard.press('Enter')
  await page.waitForSelector('#booth [data-do=start]:visible')
  assert.equal(await focus(), 'boothCard')
  for (let n = 0; n < 40; n++) {
    await page.keyboard.press('Tab')
    assert.ok(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement.closest('#booth')), 'the keyboard is behind the booth: ' + (await focus()))
  }
  // Escape takes the dialog on top first
  await page.evaluate(() => document.querySelector('.boothKeep .boothLink').click())
  await page.locator('dialog[open]').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('dialog[open]').waitFor({ state: 'detached' })
  assert.ok(await page.locator('#booth').isVisible(), 'Escape closed the booth along with the album')
  await page.keyboard.press('Escape')
  assert.ok(await page.locator('#booth').isHidden(), 'Escape leaves the booth open')
  assert.equal(await focus(), 'boothOpen')
  await page.click('#mic')
  step('the booth takes the keyboard, and gives it back')

  const asks = () => page.evaluate(() => !dispatchEvent(new Event('beforeunload', { cancelable: true })))
  assert.equal(await asks(), false)
  await page.click('#boothOpen')
  await shoot(page)
  const question = page.waitForEvent('dialog')
  await page.evaluate(() => void setTimeout(() => location.reload()))
  assert.equal((await question).type(), 'beforeunload')
  await (await question).dismiss()
  await page.getByRole('button', { name: 'Simpan ke Kenangan' }).click()
  await kept(page)
  assert.equal(await asks(), false, 'it asks about a card that is in the album')
  await look(page)
  await page.getByRole('button', { name: 'Hapus semua' }).click()
  await page.getByRole('button', { name: 'Yakin hapus 1 kartu?' }).click()
  await page.getByText('Belum ada kartu').waitFor()
  assert.ok(await asks(), 'the only copy was deleted')
  await page.click('#close')
  await page.keyboard.press('Escape')
  await page.click('#leave')
  await page.click('#content button')
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Unduh foto booth' }).click()])
  assert.equal((await readFile(await file.path())).subarray(1, 4).toString(), 'PNG')
  assert.equal(await asks(), false)
  await page.context().close()
  step('a card that was not saved is asked about, also after leaving')
}

async function album() {
  const today = new Date()
  const written = () => {
    window.written = []
    const real = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) {
      window.written.push(text)
      real.call(this, text, ...rest)
    }
  }
  const page = await open(base, { before: written, store: { nobarAnniversary: day(today), nobarAnniversaryCard: '1', nobarBooth: 'love', nobarBoothCount: '3' } })
  await page.click('#albumOpen')
  await page.getByText('Belum ada kartu').waitFor()
  await page.click('#close')
  await page.click('#boothRoom')
  await page.waitForSelector('#booth:not([hidden])')
  await page.evaluate(() => document.querySelector('#cam').click())
  await shoot(page)
  assert.ok(await page.evaluate(() => window.written.includes('Hari ke-1')), 'the card counts the days')
  if (shots) await page.screenshot({ path: shots + '/booth-done.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => (document.documentElement.dataset.theme = 'light'))
  await page.locator('.boothKeep .secondary').scrollIntoViewIfNeeded()
  assert.ok(await page.evaluate(() => document.querySelector('.boothCard').scrollWidth <= document.querySelector('.boothCard').clientWidth), 'the booth scrolls sideways')
  if (shots) await page.screenshot({ path: shots + '/booth-phone.png' })
  await look(page)
  assert.equal(await cards(page).count(), 0, 'nothing is kept without being asked')
  await page.click('#close')
  await page.getByRole('button', { name: 'Simpan ke Kenangan' }).click()
  await kept(page)
  // another frame is a new version of the same card, not a second one
  const theme = (n) => page.evaluate((n) => (document.querySelector('[data-tab=frame]').click(), document.querySelectorAll('.boothThemes button')[n].click()), n)
  await theme(1)
  await page.getByRole('button', { name: 'Simpan ke Kenangan' }).click()
  await kept(page)
  await autoKeep(page)
  // a frame picked right before the card is cleared away is still the one that is kept
  await theme(2)
  const frame = await page.evaluate(() => localStorage.nobarBooth)
  await page.click('#booth [data-do=again]')
  await page.waitForSelector('#booth [data-do=start]:visible')
  await shoot(page)
  await kept(page)
  await look(page)
  assert.equal(await cards(page).count(), 2, 'the second one was kept by itself')
  assert.ok(await page.locator('.album .check input').isChecked())
  if (shots) await page.screenshot({ path: shots + '/album-phone.png' })
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'))
  if (shots) await page.screenshot({ path: shots + '/album-desktop.png' })
  step('cards are kept on request, or by themselves, once each')

  await page.goto(base) // the room was in the hash
  await page.reload()
  await page.click('#albumOpen')
  await cards(page).first().waitFor()
  assert.equal(await cards(page).count(), 2)
  await cards(page).nth(1).locator('button').click()
  await page.waitForSelector('.albumCard')
  if (shots) await page.screenshot({ path: shots + '/album-card.png' })
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Unduh' }).click()])
  assert.ok(file.suggestedFilename().startsWith('nobars-' + frame + '-'), file.suggestedFilename())
  const png = await readFile(await file.path())
  assert.equal(png.subarray(1, 4).toString(), 'PNG')
  const wide = await page.evaluate(() => document.querySelector('.albumCard').width)
  assert.ok(png.readUInt32BE(16) >= wide && wide > 200)
  // a message is seen in front of the album, not behind it
  await page.evaluate(() => ((window.open_ = IDBFactory.prototype.open), (IDBFactory.prototype.open = () => { throw Error('x') })))
  await page.getByRole('button', { name: 'Hapus', exact: true }).click()
  await page.getByRole('button', { name: 'Yakin hapus?' }).click()
  await page.locator('dialog #toast', { hasText: 'Album nggak bisa dibuka' }).waitFor()
  assert.ok(await page.evaluate(() => {
    const r = document.querySelector('#toast').getBoundingClientRect()
    return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.id === 'toast' && r.bottom <= innerHeight
  }), 'the message cannot be read')
  await page.evaluate(() => (IDBFactory.prototype.open = window.open_))
  await page.getByRole('button', { name: 'Hapus', exact: true }).click()
  assert.ok(await page.locator('.albumCard').count(), 'one press only asks')
  await page.getByRole('button', { name: 'Yakin hapus?' }).click()
  await page.locator('.album ul').waitFor()
  assert.equal(await cards(page).count(), 1)
  step('the album survives a reload; view, download and delete one')

  // ---- the limit, then deleting everything
  const put = (size) =>
    page.evaluate(
      (size) =>
        new Promise((done) => {
          const open = indexedDB.open('nobar-kenangan', 1)
          open.onsuccess = () => {
            const tx = open.result.transaction('small', 'readwrite'),
              store = tx.objectStore('small')
            store.getAll().onsuccess = (e) => store.put({ ...e.target.result[0], id: 'big', size })
            tx.oncomplete = () => (open.result.close(), done())
          }
        }),
      size,
    )
  await put(149.99e6)
  await page.click('#close')
  await page.evaluate(() => (localStorage.nobarMemories = '0'))
  await page.click('#boothRoom')
  await page.waitForSelector('#booth:not([hidden])')
  await page.evaluate(() => document.querySelector('#cam').click())
  await shoot(page)
  const keep = page.getByRole('button', { name: 'Simpan ke Kenangan' })
  await keep.click()
  await says(page, 'Album penuh')
  assert.ok(await keep.isEnabled())
  await look(page)
  assert.equal(await cards(page).count(), 2)
  await page.getByRole('button', { name: 'Hapus semua' }).dblclick()
  await sleep(300)
  assert.equal(await cards(page).count(), 2, 'a double click wiped the album')
  await page.getByRole('button', { name: 'Yakin hapus 2 kartu?' }).click()
  await page.getByText('Belum ada kartu').waitFor()
  await page.click('#close')
  // ---- a full disk, as browsers report it: every write goes well, then the transaction is undone
  // (Chromium ignores Storage.overrideQuotaForOrigin here)
  await page.evaluate(() => {
    const { put } = IDBObjectStore.prototype,
      { error } = Object.getOwnPropertyDescriptors(IDBTransaction.prototype)
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args)
      if (this.name === 'small') request.onsuccess = () => this.transaction.abort()
      return request
    }
    Object.defineProperty(IDBTransaction.prototype, 'error', { configurable: true, get: () => new DOMException('full', 'QuotaExceededError') })
    window.roomAgain = () => {
      IDBObjectStore.prototype.put = put
      Object.defineProperty(IDBTransaction.prototype, 'error', error)
    }
  })
  await keep.click()
  await says(page, 'Penyimpanan perangkatmu penuh')
  await look(page)
  assert.equal(await cards(page).count(), 0, 'half a card was stored')
  await page.click('#close')
  await page.evaluate(() => window.roomAgain())
  await keep.click()
  await kept(page)
  await look(page)
  assert.equal(await cards(page).count(), 1)
  // deleted from the album, it can be kept again
  await page.getByRole('button', { name: 'Hapus semua' }).click()
  await page.getByRole('button', { name: 'Yakin hapus 1 kartu?' }).click()
  await page.getByText('Belum ada kartu').waitFor()
  await page.click('#close')
  await keep.click()
  await kept(page)
  // a card still waiting for its last yes when a friend starts the next one
  await autoKeep(page)
  await page.click('#booth [data-do=again]')
  await page.click('#booth [data-do=start]')
  for (let n = 1; n <= 3; n++) {
    await page.locator('.boothStep', { hasText: 'Foto ' + n + ' ' }).waitFor()
    await page.waitForSelector('#booth [data-do=next]:visible')
    if (n < 3) await page.click('#booth [data-do=next]')
  }
  await page.evaluate(() => window.hear({ ...window.lastBooth, session: 'dari-teman', only: undefined }))
  await page.locator('.boothStep', { hasText: 'Foto 1 ' }).waitFor()
  await page.evaluate(() => (document.querySelector('.boothShoot [data-do=close]').click(), window.hear({ type: 'noop' })))
  await page.goto(base)
  await page.reload()
  await page.click('#albumOpen')
  await cards(page).nth(1).waitFor()
  assert.equal(await cards(page).count(), 2)
  await page.context().close()
  step('a full album and a full disk say so, and lose nothing')

  // ---- no storage at all
  for (const before of [
    () => Object.defineProperty(window, 'indexedDB', { value: undefined }),
    () => Object.defineProperty(window, 'indexedDB', { get() { throw new DOMException('no', 'SecurityError') } }),
    () => { IDBFactory.prototype.open = function () { const r = {}; setTimeout(() => r.onerror({ target: { error: 'private' } })); return r } },
  ]) {
    const page = await open(base, { before })
    await page.click('#albumOpen')
    await page.getByText('Album nggak bisa dibuka').waitFor()
    assert.equal(await title(page), 'Kenangan')
    await page.context().close()
  }
  step('without storage the album says why')
}

try {
  if (wanted('room')) await room()
  if (wanted('home')) await home()
  if (wanted('album')) await album()
  if (wanted('booth')) await booth()

  assert.deepEqual(errors, [])
  console.log('Kenangan passed')
} finally {
  await browser.close()
}
