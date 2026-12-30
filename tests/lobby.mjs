// The home page: a name first, scheduled rooms, the photo booth button. Server on port 3000 (BASE_URL).
import { chromium, devices } from 'playwright'
import { build } from 'esbuild'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { calendarLink, goodName, icsFile, keepFor, left, parseLink, plans, retryAfter, roomLink, serverHost } from '../lobby.js'

const base = process.env.BASE_URL || 'http://localhost:3000'
const shots = process.env.SHOTS
const step = (text) => console.log('ok', text)
const MINUTE = 60000,
  HOUR = 60 * MINUTE,
  DAY = 24 * HOUR
const key = 'a1'.repeat(16)

// ---- links
{
  const now = Date.UTC(2027, 0, 5, 12),
    at = now + HOUR,
    m = at / MINUTE
  const parse = (s) => parseLink(s, now)
  for (const tail of ['.', '),', '%20', '%20yuk', ' yuk sini', '%E2%80%A6', '\u200b', '&'])
    assert.equal(parse('ab'.repeat(16) + tail)?.key, 'ab'.repeat(16), 'a link with ' + JSON.stringify(tail) + ' after it')
  assert.equal(parse('AB'.repeat(16)).key, 'ab'.repeat(16))
  for (const bad of ['ab'.repeat(15), 'ab'.repeat(16) + 'c', 'ab'.repeat(16) + '&at=', 'ab'.repeat(16) + '&server=.']) assert.equal(parse(bad), undefined, bad)
  const good = { key, host: '', server: '', at: 0 }
  assert.deepEqual(parse(key), good)
  assert.deepEqual(parse(`${key}&server=red-fox`), { ...good, server: 'red-fox' })
  assert.deepEqual(parse(`${key}&server=a1-2.serveo`), { ...good, server: 'a1-2.serveo' })
  assert.equal(serverHost('red-fox'), 'red-fox.trycloudflare.com')
  assert.equal(serverHost('a1-2.serveo'), 'a1-2.serveousercontent.com')
  for (const bad of ['a.serveo.evil', 'a.b.serveo', '.serveo', 'a/serveo', 'a.serveo:1']) assert.equal(parse(`${key}&server=${bad}`), undefined, bad)
  for (const order of [`${key}&at=${m}&server=red-fox`, `server=red-fox&at=${m}&${key}`, `at=${m}&${key}&server=red-fox`])
    assert.deepEqual(parse(order), { ...good, at, server: 'red-fox' }, order)
  assert.deepEqual(parse(`host=${'b'.repeat(64)}&server=x`), { ...good, key: '', host: 'b'.repeat(64), server: 'x' })
  assert.deepEqual(parse(''), { ...good, key: '' })
  assert.equal(parse(key.slice(1)), undefined, 'a key that was cut')
  assert.deepEqual(parse(key + '&utm=1'), good, 'something added by a messenger is ignored')
  assert.equal(parse(`${key}&at=${(now - 9 * DAY) / MINUTE}`).at, now - 9 * DAY, 'a past start is read, not refused')
  for (const bad of ['at=', 'at', 'at=1', 'at=-3000000', 'at=30000000.5', 'at=3e7', 'at=300000000', 'at=99999999', `at=%20${m}`, `at=${m}x`,
    `at=${m}&at=${m}`, `at=${m}&at=${m + 1}`, `at=${m}&at=`, key, 'server=a&server=b', 'server=evil.example', 'server=a/b', 'server=', 'host=12', 'amp;server=foo', 'amp;at=1', 'serve', 'a'])
    assert.equal(parse(key + '&' + bad), undefined, bad)
  assert.equal(parse(`${key}&at=${(now + 367 * DAY) / MINUTE}`), undefined, 'more than a year ahead')
  assert.ok(parse(`${key}&at=${(now + 365 * DAY) / MINUTE}`))
  assert.deepEqual(parse(roomLink({ key, at, server: 'red-fox' }, 'https://x.example').split('#')[1]), { ...good, at, server: 'red-fox' })

  // ---- names
  for (const name of ['', '   ', '\u200b\u200d', 'Kamu', 'teman', 'Admin', 'ａdmin satu', '🛡️ Admin', undefined]) assert.equal(goodName(name), '', String(name))
  assert.equal(goodName('  Ayu 💜 '), 'Ayu 💜')
  assert.equal(goodName('x'.repeat(40)).length, 24)

  // ---- calendar
  const title = 'Film; "seru", \\o/\r\nBEGIN:VEVENT\u0007 <b>&</b> 💜' + 'é'.repeat(60),
    link = roomLink({ key, at }, 'https://x.example')
  const ics = icsFile({ key, title, at, link }, now)
  assert.ok(!/[^\r]\n|\r[^\n]/.test(ics) && ics.endsWith('END:VCALENDAR\r\n'), 'every line ends with CRLF')
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75 && !line.includes('\ufffd'), line)
  const lines = ics.replaceAll('\r\n ', '').split('\r\n')
  assert.equal(lines.filter((l) => l === 'BEGIN:VEVENT').length, 1, 'a title cannot add an event')
  assert.ok(lines.includes('SUMMARY:Film\\; "seru"\\, \\\\o/\\nBEGIN:VEVENT <b>&</b> 💜' + 'é'.repeat(60)))
  for (const line of ['DTSTART:20270105T130000Z', 'DTEND:20270105T150000Z', 'DTSTAMP:20270105T120000Z', 'URL:' + link]) assert.ok(lines.includes(line), line)
  assert.ok(!ics.includes('UID:' + key), 'the whole key is not the id')
  const google = new URL(calendarLink({ title: 'a&text=b #1', at, link }))
  assert.equal(google.origin, 'https://calendar.google.com')
  assert.deepEqual(google.searchParams.getAll('text'), ['a&text=b #1'])
  assert.equal(google.searchParams.get('dates'), '20270105T130000Z/20270105T150000Z')
  assert.equal(google.searchParams.get('location'), link)

  // ---- the stored list, the clock and the back-off
  const plan = { key, at, title: 'x' }
  for (const junk of [undefined, '', '{', 'null', '{}', '[null,1,{}]', JSON.stringify([{ ...plan, key: 'x' }, { ...plan, title: 1 }, { ...plan, at: 'x' }])])
    assert.deepEqual(plans(junk, now), [])
  assert.deepEqual(plans(JSON.stringify([{ ...plan, at: at + 1 }, plan, { ...plan, at: now - keepFor }]), now).map((p) => p.at), [at, at + 1])
  assert.deepEqual([left(-5), left(1), left(HOUR), left(DAY), left(2 * DAY + 61000)], ['00:00:00', '00:00:01', '01:00:00', '1 hari 00:00:00', '2 hari 00:01:01'])
  const waits = Array.from({ length: 30 }, (_, i) => retryAfter(i + 1))
  assert.equal(waits.filter(Boolean).length, 9)
  assert.ok(Math.min(...waits.slice(0, 9)) >= 15000)
  step('links, names, calendar file, stored list and back-off')
}

const temp = mkdtempSync(join(tmpdir(), 'nobars-lobby-'))
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] })
const errors = []
async function person({ name, now, app, ...options } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true, bypassCSP: !!app, ...options })
  ctx.setDefaultTimeout(15000)
  // about:blank has no storage
  if (name) await ctx.addInitScript((name) => location.origin !== 'null' && (localStorage.nobarName ??= name), name)
  if (app) await ctx.route('**/app.js', (route) => route.fulfill({ path: app, contentType: 'text/javascript' }))
  const page = await ctx.newPage()
  if (now) await page.clock.install({ time: now })
  page.sockets = 0
  page.sent = []
  page.on('websocket', (ws) => {
    page.sockets++
    ws.on('framesent', ({ payload }) => page.sent.push(String(payload)))
  })
  page.on('pageerror', (e) => errors.push(e.message))
  return page
}
const connected = (page) => page.waitForSelector('#status.connected', { state: 'attached' })
const message = (page, field) => page.$eval(field, (el) => el.validationMessage)
const roomName = (page) => page.locator('#room span').textContent()
async function rename(page, name) {
  await page.evaluate(() => document.querySelector('#room').click())
  await page.fill('#content input', name)
  await page.click('#content button')
  await until(async () => (await roomName(page)) === name, 'the room is called ' + name)
}
const names = (page) => page.locator('.peer .tag span')
const auths = (page) => page.sent.map((s) => JSON.parse(s)).filter((m) => m.type === 'auth')
async function invitation(page) {
  await page.locator('#add').click()
  const link = await page.inputValue('#content input')
  await page.click('#close')
  return link
}
const until = async (check, what) => {
  for (let i = 0; i < 60; i++) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 100))
  }
  assert.fail('timed out: ' + what)
}
// plans a room through the form, `ahead` from the page's own clock
async function plan(page, title, ahead) {
  await page.click('#planRoom')
  await page.fill('#planForm [name=title]', title)
  const [date, time] = await page.evaluate((ahead) => {
    const t = new Date(Date.now() + ahead),
      two = (n) => String(n).padStart(2, '0')
    return [`${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())}`, `${two(t.getHours())}:${two(t.getMinutes())}`]
  }, ahead)
  await page.fill('#planForm [name=date]', date)
  await page.fill('#planForm [name=time]', time)
  await page.click('#planForm button')
}

try {
  // ---- the name
  const ayu = await person()
  await ayu.goto(base)
  await ayu.click('#createRoom')
  assert.match(await message(ayu, '#myName'), /Isi namamu/)
  await ayu.fill('#myName', 'Admin')
  await ayu.click('#createRoom')
  assert.match(await message(ayu, '#myName'), /nggak bisa dipakai/)
  assert.equal(ayu.sockets, 0)
  await ayu.fill('#myName', ' Ayu ')
  await ayu.click('#createRoom')
  await connected(ayu)
  const link = await invitation(ayu)
  assert.match(link, /\/#[a-f0-9]{32}$/)

  const bima = await person()
  await bima.goto(link)
  await bima.locator('#gateName').waitFor()
  assert.ok(await bima.locator('#home').isHidden())
  assert.equal(await bima.locator('#createRoom:visible').count(), 0)
  await bima.click('#gateName button')
  assert.match(await message(bima, '#gateName input'), /Isi namamu/)
  assert.equal(bima.sockets, 0, 'nobody enters without a name')
  await bima.fill('#gateName input', 'Bima')
  await bima.press('#gateName input', 'Enter')
  await connected(bima)
  await until(async () => (await names(ayu).allTextContents()).join() === 'Bima', 'the host sees the name')
  assert.deepEqual(await names(bima).allTextContents(), ['Ayu'])
  assert.ok(!/Bima|Ayu/i.test(bima.url() + ayu.url()), 'a name in the address')
  await bima.reload()
  await connected(bima)
  await until(async () => (await names(ayu).allTextContents()).join() === 'Bima', 'the name survives a reload')
  step('a name is asked on the home page and behind an invitation, once')

  const admin = await person()
  await admin.addInitScript((key) => (sessionStorage['admin-' + key] = 'c'.repeat(32)), link.split('#')[1])
  await admin.goto(link)
  await connected(admin)
  await admin.context().close()
  await bima.goto(base)
  assert.equal(await bima.inputValue('#myName'), 'Bima')
  await bima.fill('#inviteURL', 'https://example.com/')
  await bima.click('#joinRoom button')
  assert.match(await message(bima, '#inviteURL'), /lengkap/)
  await bima.fill('#inviteURL', link)
  await bima.click('#joinRoom button')
  await connected(bima)
  await bima.goto(base)
  await bima.goto(link + '&at=12') // the page reloads itself
  await bima.getByText('rusak atau terpotong').waitFor()
  // a room made from here would be another one, with nobody in it
  assert.equal(await bima.locator('#createRoom').isVisible(), false)
  // what chat apps make of a link still leads to the same room
  for (const sent of [link + '.', link + '%20yuk%20sini', link.replace('#', '%23'), link.replace(/#.*/, (key) => key.toUpperCase()) + ')']) {
    await bima.goto('about:blank')
    await bima.goto(sent)
    await connected(bima)
    await bima.waitForSelector('.tile.peer')
  }
  await bima.context().close()
  await ayu.context().close()
  step('the admin is not asked; joining by link and a damaged link')

  // ---- a full storage: a word about it, not a dead button
  const full = await person()
  await full.goto(base)
  await full.evaluate(() => {
    let text = 'x'.repeat(1e6)
    for (let n = 0; text; n++)
      try {
        localStorage['fill' + n] = text
      } catch {
        text = text.slice(0, text.length >> 1)
      }
  })
  await full.fill('#myName', 'Dodi')
  await full.click('#createRoom')
  assert.match(await message(full, '#myName'), /penuh/)
  await full.evaluate(() => {
    localStorage.removeItem('fill0')
    localStorage.nobarName = 'Dodi'
    for (let text = 'x'.repeat(1e6), n = 0; text; n++)
      try {
        localStorage['more' + n] = text
      } catch {
        text = text.slice(0, text.length >> 1)
      }
  })
  await full.reload()
  await full.click('#createRoom')
  await connected(full)
  // a choice that cannot be kept still counts now
  await full.click('#me')
  await full.fill('#content input', 'Dodi Nama Panjang Sekali')
  await full.click('#content button')
  await until(async () => full.sent.some((s) => s.includes('Dodi Nama Panjang Sekali')), 'the new name is sent')
  await full.locator('dialog[open]').waitFor({ state: 'detached' })
  await full.click('#boothOpen')
  await full.click('#booth [data-tab=frame]')
  await full.locator('#booth .boothThemes button').nth(3).click()
  assert.equal(await full.locator('#booth .boothThemes button').nth(3).getAttribute('aria-pressed'), 'true')
  await full.context().close()
  step('a full storage is explained, and somebody with a name still gets in')

  // ---- the sample cards: one for every game, both sides, and nothing sent
  const curious = await person({ viewport: { width: 390, height: 844 } })
  await curious.goto(base)
  const face = curious.locator('.sample .face[aria-hidden=false]')
  const seen = new Set()
  for (const game of await curious.locator('[data-game]').all()) {
    await game.click()
    assert.equal(await game.getAttribute('aria-pressed'), 'true')
    assert.equal(await curious.locator('[data-game][aria-pressed=true]').count(), 1)
    assert.ok((await face.innerText()).includes('Contoh · ' + (await game.textContent()).trim()))
    for (const side of ['question', 'answer']) {
      seen.add(await face.locator('strong').innerText())
      if (side === 'question') await curious.click('.sample button')
    }
  }
  assert.equal(seen.size, 10)
  // pressed again and again it still shows one side only
  for (let i = 0; i < 5; i++) await curious.click('.sample button', { delay: 0 })
  assert.equal(await face.count(), 1)
  // the whole card is the button, corners included
  for (const card of await curious.locator('.couple li').all()) {
    await card.scrollIntoViewIfNeeded()
    const { width, height } = await card.boundingBox()
    await card.click({ position: { x: 12, y: height - 10 } })
    await curious.locator('dialog[open]').waitFor()
    await curious.click('#close')
    await card.click({ position: { x: width - 12, y: 10 } })
    await curious.locator('dialog[open]').waitFor()
    await curious.click('#close')
  }
  assert.equal(curious.sockets, 0)
  await curious.context().close()
  step('a sample card of every game turns, and the cards of Buat kalian are pressed anywhere')

  // ---- photo booth
  const cici = await person({ name: 'Cici' })
  await cici.goto(base)
  await cici.click('#boothRoom')
  await cici.locator('#booth').waitFor()
  await cici.keyboard.press('Escape')
  await cici.evaluate(() => (document.querySelector('#booth').hidden = true))
  await cici.reload()
  await connected(cici)
  await cici.waitForTimeout(500)
  assert.ok(await cici.locator('#booth').isHidden(), 'the booth opens once, not after every reload')
  await cici.context().close()
  step('the photo booth button makes a room and opens the booth')

  // ---- a scheduled room
  const evil = '<img src=x onerror=alert(1)>, "a"; b'
  const now = Date.now()
  const host = await person({ name: 'Ayu', now })
  await host.goto(base)
  await host.click('#planRoom')
  assert.match(await host.locator('#planForm p').innerText(), /Zona waktumu: \S+/)
  await host.click('#close')
  await plan(host, 'Kemarin', -2 * MINUTE)
  assert.ok((await message(host, '#planForm [name=time]')) || (await message(host, '#planForm [name=date]')), 'a past start')
  await host.click('#close')
  await plan(host, evil, HOUR)
  const planned = await host.inputValue('#content input')
  assert.match(planned, /\/#[a-f0-9]{32}&at=\d{8}$/)
  assert.equal(await host.locator('.planWhen strong').innerText(), evil)
  assert.equal(await host.locator('dialog h2').innerText(), 'Nobar terjadwal')
  if (shots) await host.screenshot({ path: shots + '/plan.png' })
  const [file] = await Promise.all([host.waitForEvent('download'), host.click('[data-do=ics]')])
  assert.equal(file.suggestedFilename(), 'nobar.ics')
  assert.match(readFileSync(await file.path(), 'utf8').replaceAll('\r\n ', ''), /SUMMARY:<img src=x onerror=alert\(1\)>\\, "a"\\; b\r\n/)
  assert.equal(new URL(await host.getAttribute('[data-do=google]', 'href')).searchParams.get('text'), evil)
  await host.click('#close')
  assert.ok(await host.locator('#plans').isVisible())
  assert.equal(await host.locator('#plans h2').innerText(), 'Jadwalku')
  assert.equal(await host.locator('#plans strong').innerText(), evil)
  assert.equal(await host.locator('#lobby img[src=x], dialog img').count(), 0, 'the title became markup')
  if (shots) await host.locator('#plans').screenshot({ path: shots + '/plans.png' })
  assert.equal(host.sockets, 0, 'planning costs the server nothing')

  const guest = await person({ now, ...devices['iPhone 13'] })
  await guest.goto(planned)
  await guest.fill('#gateName input', 'Bima')
  await guest.click('#gateName button')
  await guest.locator('#gateClock').waitFor()
  // what is left until the time in the link, also when the minute turned while planning
  const { shown, rest } = await guest.evaluate((at) => ({ shown: document.querySelector('#gateClock').textContent, rest: at * 60000 - Date.now() }), +planned.match(/at=(\d+)/)[1])
  assert.match(shown, /^0[01]:\d\d:\d\d$/)
  const [h, m, s] = shown.split(':').map(Number)
  assert.ok(Math.abs((h * 60 + m) * 60 + s - rest / 1000) < 2, `the clock says ${shown}, ${rest} ms are left`)
  assert.ok(!(await guest.locator('#gate').innerText()).includes('img'), 'the title is not in the link')
  assert.ok(await guest.locator('#gateButton').isHidden(), 'a guest cannot start early')
  if (shots) await guest.screenshot({ path: shots + '/early.png' })
  await guest.clock.fastForward(30 * MINUTE)
  await guest.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  assert.equal(guest.sockets, 0, 'an early guest does not touch the server')
  step('scheduling, and an early guest makes no connection')

  // ---- the host is late
  await guest.clock.fastForward(31 * MINUTE)
  await guest.getByText('Host belum datang').waitFor()
  assert.equal(guest.sockets, 1)
  if (shots) await guest.screenshot({ path: shots + '/late.png' })
  for (let i = 0; i < 5; i++) await guest.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await guest.waitForTimeout(300)
  assert.equal(guest.sockets, 1, 'coming back to the tab does not skip the wait')
  for (let tries = 2; tries <= 10; tries++) {
    await guest.clock.fastForward(220000)
    await until(() => guest.sockets >= tries, 'try ' + tries)
    // the answer needs real time, the next wait starts only then
    await guest.locator('#gateButton', { hasText: 'Cek sekarang' }).waitFor()
    await guest.waitForTimeout(150)
    assert.equal(guest.sockets, tries, 'one connection for each wait')
  }
  await guest.getByText('masih belum dibuka').waitFor()
  await guest.clock.fastForward(2 * HOUR)
  await guest.waitForTimeout(300)
  assert.equal(guest.sockets, 10, 'then it stops by itself')
  await guest.click('#gateButton')
  await until(() => guest.sockets === 11, 'the button tries once more')
  // without a network the page says so, and keeps to the same limit
  await guest.waitForTimeout(300)
  await guest.clock.fastForward(6000)
  await guest.evaluate(() => {
    window.Real = WebSocket
    window.WebSocket = class {
      constructor() {
        setTimeout(() => this.onclose({ code: 1006 }))
      }
    }
  })
  await guest.click('#gateButton')
  await guest.clock.fastForward(10)
  await guest.getByText('Belum tersambung').waitFor()
  await guest.evaluate(() => (window.WebSocket = window.Real))
  await guest.clock.fastForward(6000)
  assert.ok(await guest.locator('#gateButton').isEnabled())
  step('a late host: ten tries, further and further apart, then only by hand')

  await host.locator('#plans li button').first().click()
  await connected(host)
  assert.equal(await invitation(host), planned.replace(/&at=\d+/, ''), 'the invitation in the room is for now')
  await guest.waitForTimeout(300)
  await guest.clock.fastForward(6000)
  await guest.click('#gateButton')
  await connected(guest)
  assert.ok(!guest.url().includes('at='), 'a reload goes straight back in')
  assert.ok(auths(guest).every((m) => m.create !== true), 'a guest asked to create the room')
  await until(async () => (await names(host).allTextContents()).join() === 'Bima', 'both in the room')
  await guest.reload()
  await connected(guest)
  await host.context().close()
  await guest.context().close()
  step('the host opens it from the list, the guest gets in and never asks to create it')

  // ---- the title of the plan is the name of the room, until somebody chooses another
  const titled = await person({ name: 'Rani' })
  await titled.goto(base)
  await plan(titled, 'Malam minggu berdua di rumah nenek 💜 sampai pagi', 3 * HOUR)
  await titled.click('#close')
  for (const [width, height] of [[1366, 768], [390, 844], [390, 664], [360, 640]]) {
    await titled.setViewportSize({ width, height })
    const at = await titled.evaluate(() => [scrollY, document.querySelector('#plans strong').getBoundingClientRect().bottom, document.querySelector('.strips').getBoundingClientRect().top])
    assert.ok(at[0] === 0 && at[1] < height && at[1] < at[2], `the plan is out of sight at ${width}: ${at}`)
  }
  // but a message is still told
  await titled.goto('about:blank')
  await titled.goto(base + '/#abc123')
  await titled.getByText('rusak atau terpotong').waitFor()
  await titled.goto('about:blank')
  await titled.goto(base)
  step('a planned date is on the first screen')
  await titled.locator('#plans li button').first().click()
  await connected(titled)
  await until(async () => (await roomName(titled)) === 'Malam minggu berdua di rumah nenek', 'the room has the title of the plan')
  const titles = () => titled.sent.map((s) => JSON.parse(s)).filter((m) => m.type === 'title').length
  assert.equal(titles(), 1)
  const visitor = await person({ name: 'Bima' })
  await visitor.goto(titled.url())
  await connected(visitor)
  assert.equal(await roomName(visitor), 'Malam minggu berdua di rumah nenek')
  assert.ok(!visitor.sent.some((s) => JSON.parse(s).type === 'title'))
  // also the name every new room has
  for (const name of ['Film horor', 'Movie Night']) {
    await rename(titled, name)
    const before = titles()
    await titled.reload()
    await connected(titled)
    await until(() => titled.locator('#room').isEnabled(), 'the host is back')
    await titled.waitForTimeout(500)
    assert.equal(await roomName(titled), name, 'a chosen name was overwritten after a reload')
    assert.equal(titles(), before)
  }
  for (const page of [titled, visitor]) await page.context().close()
  step('the title of a plan names the room once, and never over a chosen name')

  // ---- opened early, and the list
  const early = await person({ name: 'Ayu', now })
  await early.goto(base)
  await plan(early, 'Awal', 3 * HOUR)
  const future = await early.inputValue('#content input')
  await early.goto('about:blank')
  await early.goto(future)
  await early.getByText('Ini jadwalmu').waitFor()
  assert.equal(early.sockets, 0)
  // the same link left open in a second tab
  const forgotten = await early.context().newPage()
  await forgotten.goto(future)
  await forgotten.getByText('Ini jadwalmu').waitFor()
  await early.click('#gateButton')
  await connected(early)
  await early.clock.fastForward(3 * HOUR + MINUTE) // one clock for both tabs
  await forgotten.getByText('sekarang dibuka di tab lain').waitFor()
  await forgotten.close()
  assert.ok(await early.locator('#status.connected').count(), 'the forgotten tab took over the room')
  await early.reload()
  await connected(early)
  const friend = await person({ name: 'Bima', now })
  await friend.goto(await invitation(early))
  await connected(friend)
  await friend.context().close()
  await early.goto(base)
  await early.locator('#plans li').waitFor()
  await early.getByRole('button', { name: 'Hapus' }).click()
  await early.click('#content button')
  assert.ok(await early.locator('#plans').isHidden())
  await plan(early, 'Lama', 2 * MINUTE)
  await early.click('#close')
  await early.clock.fastForward(HOUR)
  await early.reload()
  assert.match(await early.locator('#plans li').innerText(), /Sudah mulai/, 'a late host can still open it')
  await early.clock.setSystemTime(now + 20 * HOUR)
  await early.reload()
  await early.locator('#createRoom').waitFor()
  assert.equal(await early.evaluate(() => localStorage.nobarSchedule), '[]', 'old ones go away')
  await early.context().close()
  const stale = await person({ name: 'Bima' })
  await stale.goto(roomLink({ key: 'd4'.repeat(16), at: Math.floor((now - DAY) / MINUTE) * MINUTE }, base))
  await stale.getByText('Link sudah kedaluwarsa').waitFor()
  assert.equal(stale.sockets, 1)
  await stale.context().close()
  step('the host opens early, friends follow without a countdown; delete, clean up, an old link')

  // ---- a guest was quicker, and kept the room
  const planner = await person({ name: 'Ayu', now }),
    thief = await person({ name: 'Maling' })
  await planner.goto(base)
  await plan(planner, 'Punya Ayu', MINUTE)
  const taken = await planner.inputValue('#content input')
  const [{ key: takenKey, secret }] = await planner.evaluate(() => JSON.parse(localStorage.nobarSchedule))
  assert.match(secret, /^[a-f0-9]{32}$/)
  assert.ok(taken.includes(takenKey))
  const [invite] = await Promise.all([planner.waitForEvent('download'), planner.click('[data-do=ics]')])
  for (const text of [readFileSync(await invite.path(), 'utf8').replaceAll('\r\n ', ''), await planner.content(), await planner.getAttribute('[data-do=google]', 'href'), taken])
    assert.ok(!text.includes(secret), 'the secret is shown or shared')
  await thief.addInitScript((key) => (sessionStorage['create-' + key] = '1'), takenKey)
  await thief.goto(base + '/#' + takenKey)
  await connected(thief)
  assert.ok(await thief.locator('#room').isEnabled(), 'the first one in is the host')
  await rename(thief, 'Punya si tamu')
  await planner.click('#close')
  await planner.locator('#plans li button').first().click()
  await connected(planner)
  await until(() => thief.locator('#room').isDisabled(), 'the guest is still the host')
  await planner.waitForTimeout(500)
  assert.equal(await roomName(planner), 'Punya si tamu', 'the title of the plan replaced a chosen name')
  assert.ok(await planner.locator('#room').isEnabled())
  assert.equal(auths(planner).at(-1).proof, secret)
  await planner.reload()
  await connected(planner)
  await until(() => planner.locator('#room').isEnabled(), 'the planner is still the host after a reload')
  // a link that names another server gets nothing
  const other = await planner.context().newPage()
  await other.addInitScript(() => {
    window.WebSocket = class {
      constructor(url) {
        window.asked = url
        this.readyState = 1
        setTimeout(() => this.onopen())
      }
      send(text) {
        ;(window.told ||= []).push(text)
      }
      close() {}
    }
  })
  await other.goto(base + '/#' + takenKey + '&server=red-fox')
  await other.waitForFunction(() => window.told)
  const elsewhere = await other.evaluate(() => window.told)
  assert.match(await other.evaluate(() => window.asked), /red-fox/)
  assert.ok(!elsewhere.join().includes(secret), 'another server was told the secret')
  await planner.context().close()
  await thief.context().close()
  // a plan from before there was a secret still opens
  const older = await person({ name: 'Ayu' })
  await older.addInitScript((plan) => (localStorage.nobarSchedule ??= JSON.stringify([plan])), { key: 'e7'.repeat(16), at: Date.now() + HOUR, title: 'Lama' })
  await older.goto(base)
  await older.locator('#plans li button').first().click()
  await connected(older)
  assert.equal(auths(older)[0].proof, undefined)
  await older.context().close()
  step('the planner gets the room back from a guest who opened it first, and the secret stays home')

  // ---- a browser that refuses to store anything
  for (const hash of ['', '#' + 'd5'.repeat(16)]) {
    const blocked = await person()
    await blocked.addInitScript(() => {
      for (const name of ['localStorage', 'sessionStorage'])
        Object.defineProperty(window, name, {
          get() {
            throw new DOMException('denied', 'SecurityError')
          },
        })
    })
    await blocked.goto(base + '/' + hash)
    await blocked.getByText('Penyimpanan browser diblokir').waitFor()
    assert.ok(await blocked.locator('#home').isHidden())
    assert.equal(blocked.sockets, 0)
    if (shots) await blocked.screenshot({ path: shots + '/blocked.png' })
    await blocked.context().close()
  }
  step('a browser with its storage blocked is told so')

  // ---- only where it can work
  const variant = async (cloud, open) => {
    const outfile = join(temp, `${cloud}-${open}.js`)
    await build({
      entryPoints: [new URL('../app.js', import.meta.url).pathname],
      outfile,
      bundle: true,
      format: 'esm',
      define: { NOBAR_BACKEND: JSON.stringify(base.replace('http', 'ws')), NOBAR_CLOUD: String(cloud), NOBAR_OPEN: String(open) },
    })
    return outfile
  }
  const offers = async (app, hash = '') => {
    const page = await person({ name: 'Ayu', app })
    await page.goto(base + '/' + hash)
    await page.waitForFunction(() => document.querySelector('#joinRoom').onsubmit)
    const seen = await page.evaluate(() => ['#createRoom', '#boothRoom', '#boothRoom2', '#planRoom'].filter((s) => document.querySelector(s).checkVisibility()))
    await page.context().close()
    return seen
  }
  const [demo, closed] = await Promise.all([variant(true, true), variant(true, false)])
  const make = ['#createRoom', '#boothRoom', '#boothRoom2']
  assert.deepEqual(await offers(demo), [...make, '#planRoom'])
  assert.deepEqual(await offers(demo, '#server=red-fox'), [])
  assert.deepEqual(await offers(demo, `#host=${'b'.repeat(64)}&server=red-fox`), make)
  assert.deepEqual(await offers(closed), [])
  assert.deepEqual(await offers(closed, '#host=' + 'b'.repeat(64)), make)
  step('scheduling is offered only where the room can be opened later')

  // ---- how it looks
  for (const [width, height] of [[360, 740], [768, 1024], [1366, 768], [1920, 1080]])
    for (const colorScheme of ['dark', 'light']) {
      // as on the real site: the demo note, and somebody with a plan
      const page = await person({ name: 'Ayu', app: demo, viewport: { width, height }, colorScheme, reducedMotion: 'reduce' })
      await page.addInitScript((key) => (localStorage.nobarSchedule = JSON.stringify([{ key, at: Date.now() + 7200000, title: 'Malam minggu berdua' }])), key)
      const images = new Set()
      page.on('request', (r) => r.resourceType() === 'image' && images.add(new URL(r.url()).pathname))
      await page.addInitScript(() => {
        window.shift = 0
        new PerformanceObserver((list) => list.getEntries().forEach((e) => (window.shift += e.value))).observe({ type: 'layout-shift', buffered: true })
      })
      // hold the script back, to compare the page before and after it
      let go
      await page.route('**/app.js', (route) => (go = () => route.fallback()))
      await page.goto(base, { waitUntil: 'commit' })
      const top = () => page.evaluate(() => document.querySelector('.strips').getBoundingClientRect().top)
      await page.locator('.strips').waitFor()
      await page.evaluate(() => Promise.all([...document.fonts].map((f) => f.load())))
      const before = await top()
      await until(() => go, 'the script is asked for')
      go()
      await page.locator('#plans li').waitFor()
      assert.ok(await page.locator('#demoNote').isVisible())
      console.log('   strips move', (await top()) - before)
      assert.ok(Math.abs((await top()) - before) < 3, `the page jumps by ${(await top()) - before}px`)
      await page.waitForLoadState('networkidle')
      const size = [...images].reduce((sum, path) => sum + readFileSync(new URL('../public' + path, import.meta.url)).length, 0)
      const look = await page.evaluate(() => ({
        shift: window.shift,
        sideways: document.documentElement.scrollWidth - innerWidth,
        moving: document.getAnimations().filter((a) => a.playState === 'running').length,
      }))
      console.log(`   ${width} ${colorScheme}: ${images.size} images, ${Math.round(size / 1000)} KB, shift ${look.shift.toFixed(3)}`)
      assert.ok(size > 100_000 && size < 500_000, 'images on the first view: ' + size)
      assert.ok(look.shift < 0.02, 'the page jumps: ' + look.shift)
      assert.equal(look.sideways, 0, 'scrolls sideways')
      assert.equal(look.moving, 0, 'moves although less motion is asked')
      if (shots) {
        await page.evaluate(() => Promise.all([...document.images].map((i) => ((i.loading = 'eager'), i.decode().catch(() => {})))))
        await page.screenshot({ path: `${shots}/home-${width}-${colorScheme}.png`, fullPage: true })
      }
      await page.context().close()
    }
  // the page clips what sticks out, so scrollWidth says nothing here
  const fits = (page) =>
    page.evaluate(() => [...document.querySelectorAll('.enter, #plans, .couple li, .strips > div:first-child, .play li, .features, .foot, .brandMark, .gateCard, .gateCard > *')].every((el) => el.getBoundingClientRect().right <= innerWidth))
    for (const colorScheme of ['dark', 'light']) {
      const page = await person({ colorScheme, viewport: { width: 360, height: 740 }, reducedMotion: 'reduce' })
      const shot = async (name) => {
        assert.ok(await fits(page), name + ' sticks out')
        if (shots) await page.screenshot({ path: `${shots}/${name}-${colorScheme}.png` })
      }
      await page.goto(roomLink({ key, at: Math.ceil((Date.now() + DAY) / MINUTE) * MINUTE }, base))
      await page.locator('#gateName').waitFor()
      await shot('name')
      await page.fill('#gateName input', 'Bima')
      await page.press('#gateName input', 'Enter')
      await page.locator('#gateClock').waitFor()
      await shot('early')
      // one line, whatever the digits: it would jump every second
      assert.ok(await page.$eval('#gateClock', (el) => ((el.textContent = '88 hari 08:08:08'), el.offsetHeight < 40)))
      await page.click('#gate .brandMark')
      await page.click('#planRoom')
      await shot('form')
      assert.ok(await page.evaluate(() => document.querySelector('dialog').scrollWidth <= document.querySelector('dialog').clientWidth))
      await page.fill('#planForm [name=title]', 'Malam minggu berdua')
      await page.click('#planForm button')
      await page.locator('[data-do=ics]').waitFor()
      await shot('result')
      await page.context().close()
    }
  step('light to load, nothing jumps, no sideways scrolling, still when asked')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  rmSync(temp, { recursive: true, force: true })
}
