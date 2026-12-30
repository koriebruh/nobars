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
    // an empty chat says its lines whole or not at all
    for (const line of document.querySelectorAll('#welcome :is(strong, p)')) {
      const r = line.getBoundingClientRect(),
        m = document.querySelector('#messages').getBoundingClientRect()
      if (r.height && chat.checkVisibility() && (r.top < m.top - 1 || r.bottom > m.bottom + 1)) out.push('cut off: ' + line.textContent)
    }
    // nobody's avatar is behind a button
    if (document.body.classList.contains('gaming'))
      for (const face of document.querySelectorAll('.tile :is(.avatar, .peerIcon)')) {
        const r = face.getBoundingClientRect()
        if (!face.checkVisibility() || !r.width) continue
        if (r.width < 24) out.push('a face of ' + Math.round(r.width))
        const card = face.closest('.tile').getBoundingClientRect()
        if (r.top < card.top || r.bottom > card.bottom) out.push('a face cut off by its card')
        for (const [x, y] of [[0.5, 0.35], [0.25, 0.5], [0.75, 0.5]]) {
          const top = document.elementFromPoint(r.left + r.width * x, r.top + r.height * y)
          if (top?.closest('.tile button, .tag') && face.closest('.tile').contains(top)) out.push('a face behind ' + (top.closest('button, .tag').className || top.id))
        }
      }
    // the button to go on is in sight without scrolling
    const panel = document.querySelector('#games').getBoundingClientRect()
    for (const b of document.querySelectorAll('#games .gameBody:not(.result) > .gameActions button')) {
      const r = b.getBoundingClientRect()
      if (r.height && r.bottom > panel.bottom + 1) out.push('below the fold: ' + b.textContent)
    }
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
  await text(b, 'Rani ngajak kamu main This or That')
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
  // on the phone the game has the place of the chat, and a message leaves a mark
  const marked = (selector) => b.evaluate((s) => getComputedStyle(document.querySelector(s), '::after').content !== 'none', selector)
  assert.ok(await b.locator('aside').isHidden(), 'the chat takes room from the game')
  await a.fill('#message', 'ayo')
  await a.press('#message', 'Enter')
  await b.waitForSelector('#chat.unread', { state: 'attached' })
  assert.ok(await marked('#gameTabs .chat'), 'an unread message without a mark')
  await b.click('#gameTabs .chat')
  await b.locator('.msg', { hasText: 'ayo' }).waitFor()
  assert.ok((await b.locator('#games').isHidden()) && (await b.locator('#message').isVisible()))
  assert.ok(!(await marked('#gameTabs .chat')), 'read, but still marked')
  await tidy(b, 'phone-chat')
  // it is this person's move: marked on the other half
  assert.ok(await marked('#gameTabs button:first-child'))
  await b.click('#dockMore')
  assert.ok(await b.locator('#settings').isVisible())
  await tidy(b, 'phone-more')
  await b.click('#dockMore')
  await b.click('#gameTabs button:first-child')
  await b.waitForSelector(key('pick-0'))
  step('a phone switches between game and chat')

  // by keyboard, and a double click
  assert.equal(await a.locator('.gameMini').count(), 2)
  await a.focus(key('pick-0'))
  await a.keyboard.press('Enter')
  await a.keyboard.press('Enter')
  await text(a, 'Tinggal Bima')
  assert.equal(await a.evaluate(() => document.activeElement.dataset.key), 'pick-0', 'the keyboard lost its place')
  await a.keyboard.press('Space')
  await b.waitForFunction(() => JSON.parse(window.frames_.filter((f) => f.includes('"type":"game"')).at(-1)).play.players[0].done)
  assert.ok(!(await b.evaluate(() => window.frames_.some((f) => /"pick":|"mine":/.test(f)))), 'the choice was sent before the reveal')
  assert.ok(await b.evaluate(() => document.querySelector('#player').classList.contains('playing')), 'the film stopped')
  await b.dblclick(key('pick-0'))
  await text(b, 'Sama!')
  assert.match(await a.textContent('#gameNews'), /Sama/)
  for (const p of [a, b]) assert.deepEqual((await p.locator('.gameOption.hit .gameWho').allTextContents()).sort(), p === a ? ['Bima', 'Kamu'] : ['Kamu', 'Rani'])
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
      await text(a, 'Sama!')
    } else {
      await a.click(key('pick-0'))
      await b.click(key('pick-0'))
    }
    if (n % 2) await a.click(key('next'))
    else await b.click(key('next'))
  }
  for (const p of [a, b]) await text(p, 'Skor kita: 9/10 jawaban sama')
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
  // pressed in the page: waiting for a steady button lets the faster one take the other's away
  await Promise.all([a, b].map((p) => p.evaluate((s) => document.querySelector(s).click(), key('start-pilih'))))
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
  await text(b, 'Tinggal Sari')
  await c.close()
  await text(a, 'Sari terputus')
  await a.click(key('next'))
  await text(b, 'Nggak semuanya sama')
  step('a third person can join late and drop out')

  // who stopped and came back is told again when somebody else stops
  await a.click(key('quit'))
  await a.click(key('join'))
  await a.waitForSelector(key('quit'))
  await a.evaluate(() => (document.querySelector('#toast').textContent = ''))
  await b.click(key('quit'))
  await b.waitForSelector(key('join'))
  await a.waitForFunction(() => document.querySelector('#toast').textContent === 'Bima udahan mainnya.')
  await b.click(key('join'))
  await b.waitForSelector(key('quit'))
  step('coming back to a game')

  // how well do you know me, a few rounds
  await a.click(key('quit')) // Sari's place is still kept, so Bima is asked too
  await a.waitForSelector(key('join'))
  await b.click(key('quit'))
  await b.locator('.gameScore', { hasText: '0/1 jawaban sama' }).waitFor()
  await b.click(key('other'))
  await start(a, 'kenal', 'teman')
  await b.waitForSelector(key('join'))
  await b.click(key('join'))
  await text(a, 'Jawab jujur, ya')
  await text(b, 'Kalau Rani pilih yang mana')
  assert.match(await b.textContent('.gameAsk'), /Rani/)
  assert.match(await a.textContent('.gameAsk'), /kamu/)
  await tidy(a, 'kenal')
  await tidy(b, 'phone-kenal')
  assert.ok(await b.evaluate(() => { const h = document.querySelector('#games h2'); return h.scrollWidth <= h.clientWidth }), 'the title is cut off')
  const asked = [await a.textContent('.gameAsk'), await b.textContent('.gameAsk')]
  await a.click(key('skip'))
  for (const [i, p] of [a, b].entries()) await p.waitForFunction((t) => document.querySelector('.gameAsk').textContent !== t, asked[i])
  await a.click(key('pick-1'))
  await text(b, 'Kalau Rani pilih yang mana')
  await b.click(key('pick-1'))
  await text(b, 'Kamu bener!')
  await text(a, 'Bima bener!')
  await tidy(b, 'phone-kenal-revealed')
  await a.click(key('next'))
  await text(a, 'Kalau Bima pilih yang mana')
  // a name is text, also where it goes into a question
  await a.click('#me')
  await a.fill('#content input', "$& Kamuflase $`")
  await a.click('#content button')
  await b.waitForFunction(() => document.querySelector('.peer .tag span').textContent.startsWith('$&'))
  await a.click(key('pick-0'))
  await b.click(key('pick-0'))
  await b.click(key('next'))
  await text(b, 'Kalau $& Kamuflase $` pilih yang mana')
  assert.ok((await b.textContent('.gameAsk')).includes('$& Kamuflase $`'), await b.textContent('.gameAsk'))
  await a.click('#me')
  await a.fill('#content input', 'Rani')
  await a.click('#content button')
  await b.waitForFunction(() => document.querySelector('.peer .tag span').textContent === 'Rani')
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
  for (const p of [a, b]) await text(p, 'Kita udah buka 1 kartu')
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
  await text(b, 'Udah segini aja dulu, ya?')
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
  assert.ok(await b.locator('#message').isVisible(), 'the chat did not come back')
  await a.click(key('pick-0'))
  await b.waitForSelector('#gameOpen.unread')
  await b.click('#gameOpen')
  await b.click(key('quit'))
  for (const p of [a, b]) await p.locator('.gameScore', { hasText: '1/1 tebakan bener' }).waitFor()
  await a.getByText('Bima udahan mainnya.').waitFor()
  // ended before anything was answered: the one who stopped is not told that the friend did
  for (const p of [a, b]) await p.click(key('other'))
  await start(a, 'berani')
  await b.click(key('join'))
  await b.waitForSelector(key('quit'))
  await b.evaluate(() => (document.querySelector('#toast').textContent = ''))
  await a.evaluate(() => (document.querySelector('#toast').textContent = ''))
  await b.click(key('quit'))
  await a.getByText('Bima udahan mainnya.').waitFor()
  // nothing was played, so there is no result: back to the list of games
  await b.waitForSelector(key('start-berani'))
  assert.equal(await b.locator('#toast').textContent(), '')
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
  for (const [width, height] of [[844, 390], [740, 360], [667, 375]]) {
    await a.setViewportSize({ width, height })
    await a.waitForTimeout(300)
    const row = await a.evaluate(() =>
      [...document.querySelectorAll('#controls .row > :not(.push)')].filter((e) => e.checkVisibility()).map((e) => [e.id, e.getBoundingClientRect().left, e.getBoundingClientRect().right]),
    )
    assert.ok(['play', 'sound', 'full', ...(width > 700 ? ['speed'] : [])].every((id) => row.some(([shown]) => shown === id)) && !row.some(([id]) => id === 'theater'), `player buttons at ${width}: ${row}`)
    for (const [i, [id, x]] of row.slice(1).entries()) assert.ok(x >= row[i][2] + 2, `${row[i][0]} touches ${id} at ${width}`)
    assert.ok(row.every(([, x, y]) => y - x > 16), `squeezed at ${width}: ${row}`)
    assert.ok(await inside('#full'), 'the full screen button is cut off on its side')
    if (shots) await a.screenshot({ path: `${shots}/games-film-side-${width}.png` })
  }
  await a.setViewportSize({ width: 1366, height: 768 })
  step('sizes from 320 px to full HD')

  // draw and guess: Rani with the mouse, Bima with a finger
  for (const p of [a, b]) if (await p.locator(key('other')).isVisible()) await p.click(key('other'))
  const word = (p) => p.evaluate(() => JSON.parse(window.frames_.filter((f) => f.includes('"play"')).at(-1)).play.word)
  // a small copy of the sheet as it is shown
  const sheet = (p) =>
    p.evaluate(() => {
      const small = Object.assign(document.createElement('canvas'), { width: 40, height: 30 }).getContext('2d')
      small.drawImage(document.querySelector('.gameBoard'), 0, 0, 40, 30)
      return [...small.getImageData(0, 0, 40, 30).data]
    })
  const ink = async (p) => (await sheet(p)).filter((v, i) => i % 4 < 3 && v < 200).length
  const same = async () => {
    await a.waitForTimeout(1100)
    const [x, y] = [await sheet(a), await sheet(b)]
    assert.ok(Math.max(...x.map((v, i) => Math.abs(v - y[i]))) < 60, 'the two drawings differ')
  }
  await start(a, 'gambar')
  await b.click(key('join'))
  await text(b, 'lagi milih')
  await tidy(a, 'gambar-choose')
  await a.click(key('pick-1'))
  await a.waitForSelector('.drawing .gameBoard')
  await b.waitForSelector('.guessing .gameBoard')
  const secret = await word(a)
  const box = await a.locator('.gameBoard').boundingBox()
  const at = (x, y) => [box.x + box.width * x, box.y + box.height * y]
  const stroke = async (...points) => {
    await a.mouse.move(...at(...points[0]))
    await a.mouse.down()
    for (const p of points.slice(1)) await a.mouse.move(...at(...p), { steps: 8 })
  }
  await b.fill('.gameGuess input', 'belum sel')
  await b.evaluate(() => (window.typing = document.activeElement))
  await stroke([0.2, 0.3], [0.5, 0.1], [0.8, 0.3], [0.8, 0.8], [0.2, 0.8], [0.2, 0.3])
  await b.waitForFunction(() => window.frames_.some((f) => f.includes('"ink"')))
  await b.waitForTimeout(600)
  assert.ok((await ink(b)) > 50, 'a drawing arrives only when the pen is lifted')
  // a guess in the middle of a stroke disturbs neither the hand nor the typing
  await b.fill('.gameGuess input', 'zebra cross')
  await b.press('.gameGuess input', 'Enter')
  await a.locator('.gameFeed').getByText('zebra cross').waitFor()
  await a.mouse.move(...at(0.5, 0.5), { steps: 8 })
  await a.mouse.up()
  assert.equal(await b.evaluate(() => document.activeElement === window.typing && window.typing.isConnected), true)
  await a.click(key('color1'))
  await a.click(key('width2'))
  await stroke([0.45, 0.6], [0.55, 0.6])
  await a.mouse.up()
  await same()
  const drawn = await ink(a)
  await tidy(a, 'gambar-draw')
  await tidy(b, 'phone-gambar-guess')
  await a.click(key('wipe'))
  await a.waitForTimeout(100)
  assert.equal(await ink(a), 0)
  await a.click(key('undo'))
  await same()
  assert.equal(await ink(a), drawn)
  // the word is nowhere in what the other page was sent, and a new page gets the drawing so far
  assert.ok(!(await b.evaluate((w) => window.frames_.some((f) => f.includes(`"${w}"`)), secret)), 'the word was sent too early')
  await b.reload()
  await b.waitForSelector('.connected', { state: 'attached' })
  if (!(await b.locator('.gameBoard').isVisible())) await b.click('#gameOpen')
  await same()
  await b.waitForTimeout(500)
  await b.fill('.gameGuess input', secret.slice(0, -1) + 'x')
  await b.press('.gameGuess input', 'Enter')
  await b.locator('.gameFeed .close', { hasText: 'hampir!' }).waitFor()
  await b.waitForTimeout(550)
  await b.fill('.gameGuess input', secret.toUpperCase())
  await b.press('.gameGuess input', 'Enter')
  for (const p of [a, b]) await text(p, 'Jawabannya: ' + secret)
  await text(b, 'Kamu nebaknya bener')
  await tidy(b, 'phone-gambar-shown')
  await tidy(a, 'gambar-shown')
  await a.click(key('next'))

  await b.locator(key('pick-0')).press('Enter')
  await a.waitForSelector('.guessing .gameBoard')
  await b.waitForSelector('.drawing .gameBoard')
  assert.ok(await b.evaluate(() => !!document.activeElement.closest('#games')), 'the keyboard is lost when the word is picked')
  const touch = await b.context().newCDPSession(b)
  const area = await b.locator('.gameBoard').boundingBox()
  const finger = (type, x, y) =>
    touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: area.x + area.width * x, y: area.y + area.height * y }] })
  const scrolled = () => b.evaluate(() => [scrollY, document.querySelector('#games').scrollTop, visualViewport.pageTop])
  const before = await scrolled()
  await finger('touchStart', 0.3, 0.9)
  for (let y = 0.9; y > 0.05; y -= 0.05) {
    await finger('touchMove', 0.3 + (0.9 - y) / 2, y)
    await b.waitForTimeout(20)
  }
  await finger('touchEnd')
  assert.deepEqual(await scrolled(), before, 'the page scrolls under the drawing finger')
  await same()
  assert.ok((await ink(a)) > 10, 'nothing arrived from the phone')
  await tidy(b, 'phone-gambar-draw')
  await tidy(a, 'gambar-guess')
  // the keyboard is up: the drawing stays large enough to guess from, and the field is in sight
  await a.setViewportSize({ width: 360, height: 380 })
  await a.focus('.gameGuess input')
  await a.waitForTimeout(300)
  const sheetBox = await a.locator('.gameBoard').boundingBox(),
    field = await a.locator('.gameGuess input').boundingBox()
  assert.ok(sheetBox.height > 150 && field.y + field.height <= 380, `keyboard: a sheet of ${sheetBox.height}, a field at ${field.y}`)
  if (shots) await a.screenshot({ path: `${shots}/games-keyboard.png` })
  // the smallest phone, a phone on its side, a tablet: the same drawing, all tools within reach
  for (const [width, height] of [[320, 568], [390, 844], [844, 390], [820, 1180]]) {
    for (const p of [a, b]) await p.setViewportSize({ width, height })
    await tidy(b, 'gambar-draw-' + width)
    await tidy(a, 'gambar-guess-' + width)
    for (const p of [a, b]) {
      const { width: w, height: h } = await p.locator('.gameBoard').boundingBox()
      assert.ok(Math.abs(w / h - 4 / 3) < 0.02 && h > 100, `${width}: a sheet of ${w} x ${h}`)
    }
    const out = await b.evaluate(() => {
      const panel = document.querySelector('#games').getBoundingClientRect()
      return [...document.querySelectorAll('.gameTool, .gameBoard')].filter((e) => {
        const r = e.getBoundingClientRect()
        return r.right > panel.right || r.bottom > panel.bottom || r.top < panel.top
      }).length
    })
    assert.equal(out, 0, width + ': tools or paper outside the panel')
  }
  await a.setViewportSize({ width: 1366, height: 768 })
  await b.setViewportSize(phone.viewport)
  // the admin switches chat off, and on again
  const features = (noChat) => a.evaluate((noChat) => window.sock.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type: 'features', noChat }) })), noChat)
  await features(true)
  assert.ok(await a.locator('.gameGuess input').isDisabled())
  await features(false)
  assert.ok(await a.locator('.gameGuess input').isEnabled())
  // the word comes out while the button is held down: that click is not about the next round
  await b.evaluate(() => (window.hold = document.querySelector('#games [data-key=next]')).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })))
  await a.waitForTimeout(550)
  await a.fill('.gameGuess input', await word(b))
  await a.press('.gameGuess input', 'Enter')
  await text(a, 'Kamu nebaknya bener')
  await b.evaluate(() => {
    window.hold.click()
    window.hold.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }))
  })
  await text(b, 'Rani nebaknya bener')
  await b.waitForTimeout(300)
  await text(a, 'Jawabannya')
  await b.click(key('quit'))
  for (const p of [a, b]) await p.locator('.gameScore', { hasText: '2/2 gambar ketebak' }).waitFor()
  assert.equal(await b.locator('.gameGallery li').count(), 2)
  await tidy(a, 'gambar-end')
  await tidy(b, 'phone-gambar-end')
  const [saved] = await Promise.all([a.waitForEvent('download'), a.click(key('save'))])
  assert.match(saved.suggestedFilename(), /^nobars-gambar-\d+\.png$/)
  const picture = await readFile(await saved.path())
  assert.equal(picture.readUInt32BE(16), 1080)
  if (shots) await saved.saveAs(shots + '/gambar-gallery.png')
  // the next game starts with an empty sheet
  for (const p of [a, b]) await p.click(key('other'))
  await start(a, 'gambar')
  await b.click(key('join'))
  const [maker, watcher] = (await a.locator(key('pick-0')).isVisible().catch(() => false)) || (await a.waitForSelector(key('pick-0'), { timeout: 1500 }).catch(() => null)) ? [a, b] : [b, a]
  await maker.click(key('pick-0'))
  await watcher.waitForSelector('.guessing')
  await same()
  assert.equal(await ink(a), 0, 'the drawing of the last game is still there')
  await a.click(key('quit'))
  step('one draws with mouse or finger, the other sees it live and guesses, and a gallery at the end')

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
