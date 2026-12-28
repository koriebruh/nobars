// "Main bareng" with two and three real pages, a desktop and phones 360 px wide. Needs the server on
// port 3000 (BASE_URL). What the server refuses is in tests/play.mjs.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const base = process.env.BASE_URL || 'http://localhost:3000'
const shots = process.env.SHOTS
const browser = await chromium.launch({
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
})
const errors = []
const step = (text) => console.log('ok', text)
const key = (k) => `#games [data-key="${k}"]`
async function open(url, name, options = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, permissions: ['camera', 'microphone'], ...options })
  ctx.setDefaultTimeout(10000)
  await ctx.addInitScript((name) => {
    localStorage.nobarName ??= name
    window.WebSocket = class extends WebSocket {
      constructor(u) {
        super(u)
        window.sock = this
        window.frames_ = []
        this.addEventListener('message', (e) => typeof e.data === 'string' && window.frames_.push(e.data))
      }
    }
  }, name)
  const page = await ctx.newPage()
  pages.push(page)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  if (await page.locator('#createRoom:visible').count()) await page.click('#createRoom')
  await page.waitForSelector('.connected', { state: 'attached' })
  return page
}
const phone = { viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' }
const text = (page, wanted) => page.locator('#games').getByText(wanted).first().waitFor()
// nothing overlaps, sticks out, or is squeezed away while the panel is open
async function tidy(page, name) {
  await page.waitForTimeout(450)
  if (shots) await page.screenshot({ path: `${shots}/games-${name}.png` })
  const bad = await page.evaluate(() => {
    const out = [],
      shown = [...document.querySelectorAll('#player, .tile, aside, footer, #games')]
        .filter((e) => e.checkVisibility({ visibilityProperty: true }))
        .map((e) => [e.id || e.tagName, e.getBoundingClientRect()])
        .filter(([, r]) => r.width > 1)
    if (document.documentElement.scrollWidth > innerWidth + 1) out.push('sideways scroll')
    for (const [i, [a, x]] of shown.entries()) {
      if (x.left < -1 || x.right > innerWidth + 1 || x.bottom > innerHeight + 1 || x.top < -1) out.push(a + ' off screen')
      if (x.height < 40) out.push(a + ' only ' + Math.round(x.height) + ' high')
      for (const [b, y] of shown.slice(i + 1))
        if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 2 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 2)
          out.push(a + ' overlaps ' + b)
    }
    for (const b of document.querySelectorAll('footer button, #games button')) {
      const r = b.getBoundingClientRect()
      if (r.width && (r.left < 0 || r.right > innerWidth)) out.push('button outside: ' + (b.title || b.textContent))
      if (r.width && b.closest('#games') && Math.min(r.width, r.height) < 32) out.push('small button: ' + b.textContent)
    }
    const chat = document.querySelector('aside'),
      box = document.querySelector('#message').getBoundingClientRect()
    if (chat.checkVisibility() && (box.height < 10 || box.bottom > chat.getBoundingClientRect().bottom + 1)) out.push('no room to type in the chat')
    return out
  })
  assert.deepEqual(bad, [], name)
}
const start = async (page, game, mode = 'pasangan') => {
  if (!(await page.locator('#games .gameHead').isVisible())) await page.click('#gameOpen')
  await page.click(key('mode-' + mode))
  await page.waitForTimeout(2000) // invitations are held back this long, and this script is quicker than people
  await page.click(key('start-' + game))
}

const pages = []
try {
  const a = await open(base, 'Rani')
  const b = await open(a.url(), 'Bima', phone)
  await a.waitForSelector('.peer')
  for (const p of [a, b]) await p.click('#cam')
  await a.click('#source')
  await a.click('#demo')
  await a.click('#big')
  await b.waitForSelector('#player.playing')

  await a.click('#gameOpen')
  await tidy(a, 'menu')
  await start(a, 'pilih')
  await b.waitForSelector('#games.slim')
  await text(b, 'Rani ngajak main This or That')
  assert.equal(await b.locator('body.gaming').count(), 0, 'an invitation opened the panel by itself')
  await tidy(b, 'phone-invitation')
  await b.fill('#message', 'bentar')
  await b.click(key('later'))
  await b.waitForSelector('#games', { state: 'hidden' })
  assert.equal(await b.inputValue('#message'), 'bentar')
  await b.click('#gameOpen')
  await b.click(key('join'))
  step('a friendly invitation, which can wait')

  await a.waitForSelector(key('pick-0'))
  await tidy(a, 'pilih')
  await tidy(b, 'phone-pilih')
  // by keyboard, and a double click
  await a.focus(key('pick-0'))
  await a.keyboard.press('Enter')
  await a.keyboard.press('Enter')
  await text(a, 'Nunggu Bima')
  assert.equal(await a.evaluate(() => document.activeElement.dataset.key), 'pick-0', 'the keyboard lost its place')
  await a.keyboard.press('Space')
  await b.waitForFunction(() => JSON.parse(window.frames_.filter((f) => f.includes('"type":"game"')).at(-1)).play.players[0].done)
  assert.ok(!(await b.evaluate(() => window.frames_.some((f) => /"pick":|"mine":/.test(f)))), 'the choice was sent before the reveal')
  assert.ok(await b.evaluate(() => document.querySelector('#player').classList.contains('playing')), 'the film stopped')
  await b.dblclick(key('pick-0'))
  await text(b, 'Sehati!')
  assert.match(await a.textContent('#gameNews'), /Sehati/)
  await tidy(b, 'phone-pilih-revealed')
  step('choices stay secret until both have answered')

  // the friend reloads in the middle of a round
  await a.click(key('next'))
  await a.click(key('pick-1'))
  await b.reload()
  await b.waitForSelector('.connected', { state: 'attached' })
  await b.click('#gameOpen')
  await b.waitForSelector(key('pick-0') + '[aria-pressed=false]')
  assert.ok(!(await b.evaluate(() => window.frames_.some((f) => f.includes('"pick":')))), 'a reload shows the answer')
  await b.click(key('pick-0'))
  await a.click(key('next'))
  step('a reload keeps the seat and the secret')
  for (let n = 3; n <= 10; n++) {
    await a.getByText(n + '/10').waitFor()
    if (n === 3) {
      // the friend's answer arrives while the mouse button is down: the click still counts
      await a.hover(key('pick-0'))
      await a.mouse.down()
      await b.click(key('pick-0'))
      await a.waitForFunction(() => JSON.parse(window.frames_.filter((f) => f.includes('"type":"game"')).at(-1)).play.players[1].done)
      await a.waitForTimeout(100)
      await a.mouse.up()
      await text(a, 'Sehati!')
    } else {
      await a.click(key('pick-0'))
      await b.click(key('pick-0'))
    }
    if (n % 2) await a.click(key('next'))
    else await b.click(key('next'))
  }
  for (const p of [a, b]) await text(p, 'Kalian 9/10 sehati')
  await a.waitForTimeout(500)
  await tidy(a, 'pilih-result')
  await tidy(b, 'phone-pilih-result')
  const [file] = await Promise.all([a.waitForEvent('download'), a.click(key('save'))])
  assert.match(file.suggestedFilename(), /^nobars-pilih-\d+\.png$/)
  const png = await readFile(await file.path())
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1080, 1350])
  assert.ok(png.length > 200000, 'the card looks empty')
  if (shots) await file.saveAs(shots + '/games-card.png')
  step('ten rounds, a score and a picture of it')

  // both press start at the same moment: one game
  for (const p of [a, b]) await p.click(key('other'))
  await a.waitForTimeout(2000)
  await Promise.all([a.click(key('start-pilih')), b.click(key('start-pilih'))])
  for (const p of [a, b]) await p.waitForSelector(key('pick-0'))
  step('two people starting at once end up in one game')

  // a third person arrives, takes a seat, and leaves without a word
  const c = await open(a.url(), 'Sari', { ...phone, viewport: { width: 390, height: 844 } })
  await text(c, 'lagi main This or That')
  await c.click(key('join'))
  await c.waitForSelector(key('pick-0'))
  await tidy(c, 'phone-three')
  await tidy(a, 'three')
  await a.click(key('pick-0'))
  await b.click(key('pick-1'))
  await text(b, 'Nunggu Sari')
  await c.close()
  await text(a, 'Sari terputus')
  await a.click(key('next'))
  await text(b, 'Beda-beda')
  step('a third person can join late and drop out')

  // how well do you know me, a few rounds
  await a.click(key('quit')) // Sari's place is still kept, so Bima is asked too
  await a.waitForSelector(key('join'))
  await b.click(key('quit'))
  await b.locator('.gameScore', { hasText: '0/1 sehati' }).waitFor()
  await b.click(key('other'))
  await start(a, 'kenal', 'teman')
  await b.waitForSelector(key('join'))
  await b.click(key('join'))
  await text(a, 'Ini tentang kamu')
  await text(b, 'Tebak jawaban Rani')
  assert.match(await b.textContent('.gameAsk'), /Rani/)
  assert.match(await a.textContent('.gameAsk'), /kamu/)
  await tidy(a, 'kenal')
  await tidy(b, 'phone-kenal')
  assert.ok(await b.evaluate(() => { const h = document.querySelector('#games h2'); return h.scrollWidth <= h.clientWidth }), 'the title is cut off')
  await a.click(key('skip'))
  await b.waitForFunction(() => JSON.parse(window.frames_.at(-1)).play?.step === 2)
  await a.click(key('pick-1'))
  await text(b, 'Tebak jawaban Rani')
  await b.click(key('pick-1'))
  await text(b, 'Kamu tepat!')
  await text(a, 'Bima tepat!')
  await tidy(b, 'phone-kenal-revealed')
  await a.click(key('next'))
  await text(a, 'Tebak jawaban Bima')
  step('one answers, the other guesses, and the roles switch')

  // truth or dare, then deep talk
  await b.click(key('quit'))
  for (const p of [a, b]) await p.click(key('other'))
  await start(b, 'berani')
  await a.click(key('join'))
  await b.waitForSelector(key('pick-1'))
  assert.equal(await a.locator(key('pick-1')).count(), 0, 'somebody else can choose for them')
  await text(a, 'Giliran Bima')
  await tidy(b, 'phone-berani-choose')
  await b.click(key('pick-1'))
  await text(a, 'Tantangan')
  const paper = await a.textContent('.gamePaper p')
  await b.click(key('skip'))
  await a.waitForFunction((t) => document.querySelector('.gamePaper p').textContent !== t, paper)
  await tidy(b, 'phone-berani')
  await tidy(a, 'berani')
  await b.click(key('next'))
  await text(a, 'Giliran kamu')
  await a.click(key('quit'))
  for (const p of [a, b]) await text(p, '1 kartu kalian buka bareng')
  await tidy(b, 'phone-berani-end')
  step('truth or dare takes turns, and cards can be swapped')
  for (const p of [a, b]) await p.click(key('other'))
  for (const p of [a, b]) await p.evaluate(() => (document.documentElement.dataset.theme = 'dark'))
  await start(a, 'cerita')
  await b.click(key('join'))
  await b.click(key('pick-2'))
  await a.waitForSelector('.gamePaper.dalam')
  await tidy(a, 'cerita')
  await tidy(b, 'phone-cerita')
  await a.click(key('next'))
  await a.click(key('quit'))
  await text(b, 'Makasih udah cerita')
  step('deep talk goes from light to deep')
  for (const p of [a, b]) await p.click(key('other'))
  await start(a, 'kenal')
  await b.click(key('join'))
  await a.waitForSelector(key('pick-0'))
  await a.click(key('pick-0'))
  await b.click(key('pick-0'))
  await a.click(key('next'))
  await a.waitForSelector(key('pick-0') + '[aria-pressed=false]')

  // put away: the room is as before, and the dock says when it is this person's move
  await b.focus(key('minimise'))
  await b.keyboard.press('Escape')
  await b.waitForSelector('#games', { state: 'hidden' })
  assert.equal(await b.evaluate(() => document.activeElement.id), 'gameOpen')
  await a.click(key('pick-0'))
  await b.waitForSelector('#gameOpen.unread')
  await b.click('#gameOpen')
  await b.click(key('quit'))
  for (const p of [a, b]) await p.locator('.gameScore', { hasText: '1/1 tebakan tepat' }).waitFor()
  await a.getByText('Bima udahan mainnya.').waitFor()
  step('minimise, badge and stopping halfway')

  // chat closed: the dock that floats over a film must not cover the game
  await a.click('#hide')
  await tidy(a, 'chat-closed')
  await a.click('#chat')
  await a.setViewportSize({ width: 844, height: 390 })
  await tidy(a, 'landscape')
  for (const [width, height] of [[320, 568], [430, 932], [820, 1180], [1920, 1080]]) {
    await a.setViewportSize({ width, height })
    await tidy(a, 'size-' + width)
  }
  await a.setViewportSize({ width: 1366, height: 768 })
  await a.click('#source')
  await a.click('#demo')
  await a.setViewportSize({ width: 360, height: 640 })
  await tidy(a, 'phone-film')
  const inside = (id) =>
    a.evaluate((id) => document.querySelector(id).getBoundingClientRect().right <= document.querySelector('#player').getBoundingClientRect().right, id)
  assert.ok(await inside('#full'), 'the full screen button is cut off')
  await a.setViewportSize({ width: 1366, height: 768 })
  step('sizes from 320 px to full HD')

  // a server from before the games: explained at once, nothing hangs
  const old = await browser.newContext()
  await old.addInitScript(() => {
    localStorage.nobarName = 'Tamu'
    window.WebSocket = class extends WebSocket {
      set onmessage(handle) {
        super.onmessage = (e) => handle(typeof e.data === 'string' ? { data: e.data.replace('"games":true,', '') } : e)
      }
    }
  })
  const page = await old.newPage()
  await page.goto(base)
  await page.click('#createRoom')
  await page.waitForSelector('.connected', { state: 'attached' })
  await page.click('#gameOpen')
  await page.getByText('Main bareng belum ada').waitFor()
  assert.ok(await page.locator('#games').isHidden())
  step('an older server is explained')

  assert.deepEqual(errors, [])
  console.log('Games passed')
} catch (e) {
  for (const p of pages)
    if (!p.isClosed()) console.log(await p.evaluate(() => [document.querySelector('#games').innerText, window.frames_?.filter((f) => f.includes('"type":"game"')).at(-1)]).catch(String))
  throw e
} finally {
  await browser.close()
}
