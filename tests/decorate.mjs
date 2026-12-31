// "Hias foto": decorating the finished photo booth card. Server on port 3000 (BASE_URL).
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { named } from './named.mjs'

const base = process.env.BASE_URL || 'http://localhost:3000'
const shots = process.env.SHOTS || '/tmp'
const folder = await mkdtemp(join(tmpdir(), 'nobar-hias-'))
const step = (text) => console.log('ok', text)
const errors = []
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] })
async function open(url, options = {}) {
  const page = await named(await (await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true, ...options })).newPage())
  page.setDefaultTimeout(30000)
  page.files = []
  page.on('request', (r) => page.files.push(r.url()))
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => /Content Security Policy/.test(m.text()) && errors.push(m.text()))
  await page.goto(url)
  if (await page.locator('#createRoom:visible').count()) await page.click('#createRoom')
  await page.waitForSelector('.connected', { state: 'attached' })
  return page
}
const act = (page, what) => page.click(`#booth [data-do=${what}]`)
const deco = (page, what) => page.click(`.decoEditor [data-deco=${what}]`)
const tab = (page, name) => page.getByRole('tab', { name, exact: true }).click()
const press = (page, name) => page.locator('.decoEditor').getByRole('button', { name, exact: true }).click()
const verdict = (page, n) =>
  page.waitForFunction(
    (n) => document.querySelector('#booth [data-do=next]')?.offsetParent && document.querySelector('.boothStep').textContent.startsWith('Foto ' + n + ' '),
    n,
  )
const finished = (page) => page.waitForSelector('#booth [data-do=save]:visible')
async function shootAll(page, others = []) {
  await act(page, 'start')
  for (let n = 1; n <= 3; n++) {
    for (const one of [page, ...others]) await verdict(one, n)
    if (n < 3) await act(page, 'next')
  }
  for (const one of [page, ...others]) {
    await act(one, 'next')
    await finished(one)
  }
}
// the booth opens with the chosen frame in its list, and the card still on the screen
async function frameInView(page) {
  const seen = () =>
    page.evaluate(() => {
      const q = (s) => document.querySelector('#booth ' + s).getBoundingClientRect(),
        [frame, pane, row, foot, card] = ['.boothThemes [aria-pressed=true]', '.boothPane', '.boothThemes', '.boothFoot', '.boothStage canvas'].map(q)
      const middle = [frame.left + frame.width / 2, frame.top + frame.height / 2]
      return middle[0] > row.left && middle[0] < row.right && middle[1] > pane.top && middle[1] < foot.top && card.top >= 0
    })
  await page.waitForSelector('#booth .boothThemes [aria-pressed=true]')
  assert.ok(await seen(), 'the chosen frame is out of sight')
}
// the switch for keeping every card lives in the album
async function autoKeep(page) {
  await page.getByRole('button', { name: 'Lihat Kenangan' }).click()
  await page.locator('.album .check').click()
  await page.click('#close')
}
let files = 0
async function save(page, button = 'save') {
  const [download] = await Promise.all([page.waitForEvent('download'), act(page, button)])
  const path = join(folder, ++files + download.suggestedFilename())
  await download.saveAs(path)
  return path
}
// Where two saved cards differ, in parts of the card: the box around it, and how much of the card it is.
const compare = (one, two) =>
  JSON.parse(
    execFileSync('python3', [
      '-I',
      '-c',
      `import sys, json
from PIL import Image, ImageChops
a, b = (Image.open(p).convert('RGB') for p in sys.argv[1:3])
d = ImageChops.difference(a, b).convert('L').point(lambda v: 255 if v > 24 else 0)
box = d.getbbox()
w, h = a.size
print(json.dumps({'size': [w, h], 'same': a.size == b.size, 'much': d.histogram()[255] / (w * h), 'box': box and [box[0] / w, box[1] / h, box[2] / w, box[3] / h]}))`,
      one,
      two,
    ]).toString(),
  )
// colours at places (parts of the card) in every frame of a picture
const colours = (path, places) =>
  JSON.parse(
    execFileSync('python3', [
      '-I',
      '-c',
      `import sys, json
from PIL import Image, ImageSequence
im = Image.open(sys.argv[1])
places = json.loads(sys.argv[2])
print(json.dumps([[f.getpixel((int(x * f.width), int(y * f.height))) for x, y in places] for f in (g.convert('RGB') for g in ImageSequence.Iterator(im))]))`,
      path,
      JSON.stringify(places),
    ]).toString(),
  )
const pinkish = ([r, g, b]) => r > 200 && g < 175 && b > 110 && r - g > 60
// the selected item as seen on the screen, in parts of the card
const seen = (page) =>
  page.evaluate(async () => {
    // after the next picture
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
    const [f, p] = ['.decoFrame', '.decoPaper'].map((s) => document.querySelector(s).getBoundingClientRect())
    return { x: (f.x + f.width / 2 - p.x) / p.width, y: (f.y + f.height / 2 - p.y) / p.height, wide: f.width / p.width, tall: f.height / p.height, hidden: document.querySelector('.decoFrame').hidden }
  })
const at = async (page, u, v) => {
  const p = await page.locator('.decoPaper').boundingBox()
  return [p.x + u * p.width, p.y + v * p.height]
}
async function drag(page, from, to) {
  await page.mouse.move(...from)
  await page.mouse.down()
  await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 5 })
  await page.mouse.move(...to, { steps: 5 })
  await page.mouse.up()
}
const close = (a, b, by, text) => assert.ok(Math.abs(a - b) < by, `${text}: ${a}, wanted ${b}`)

try {
  const a = await open(base)
  const b = await open(a.url())
  await a.click('#cam')
  await a.waitForSelector('.peer', { state: 'attached' })
  await a.click('#boothOpen')
  await frameInView(a)
  // another number of photos: the button that was pressed stays where it is
  const narrow = a.viewportSize()
  await a.setViewportSize({ width: 1366, height: 768 })
  for (const count of ['4 foto', '3 foto']) {
    await a.evaluate(() => (document.querySelector('.boothPane').scrollTop = 0))
    const top = () => a.getByRole('button', { name: count, exact: true }).evaluate((b) => b.getBoundingClientRect().top)
    const before = await top()
    await a.getByRole('button', { name: count, exact: true }).click()
    assert.equal(await top(), before, count + ' moved away under the pointer')
  }
  await a.setViewportSize(narrow)
  await shootAll(a, [b])
  assert.ok(!a.files.some((f) => /decorate/.test(f)), 'the editor was loaded before anybody asked for it')
  assert.ok(await a.locator('.boothDressed').isHidden())
  const plain = await save(a)
  step('nothing of the editor is loaded for a room or a card')

  // ---- one sticker, dragged over the first photo
  await act(a, 'decorate')
  await a.waitForSelector('.decoEditor')
  await press(a, 'Hati')
  await a.waitForSelector('.decoFrame:not([hidden])')
  await a.waitForTimeout(200)
  const start = await seen(a)
  await drag(a, await at(a, start.x, start.y), await at(a, 0.4, 0.27))
  await a.waitForTimeout(100)
  const heart = await seen(a)
  close(heart.x, 0.4, 0.02, 'dragged to')
  close(heart.y, 0.27, 0.02, 'dragged to')
  await a.screenshot({ path: shots + '/hias-desktop.png' })
  await deco(a, 'done')
  await a.waitForSelector('.decoEditor', { state: 'detached' })
  const one = await save(a),
    first = compare(plain, one)
  assert.ok(first.same && Math.max(...first.size) === 2350, 'the decorated card is not full size: ' + first.size)
  close((first.box[0] + first.box[2]) / 2, heart.x, 0.01, 'saved at x')
  close((first.box[1] + first.box[3]) / 2, heart.y, 0.01, 'saved at y')
  close(first.box[2] - first.box[0], heart.wide, 0.03, 'saved width')
  step('a sticker is saved at full size, exactly where it was put')

  // ---- the GIF: over a photo that moves
  const spot = [heart.x, heart.y]
  const frames = colours(await save(a, 'gif'), [spot])
  assert.ok(frames.length >= 10)
  for (const [i, [colour]] of frames.entries()) assert.ok(pinkish(colour), `GIF frame ${i} lost the sticker: ${colour}`)
  step(`it is in all ${frames.length} frames of the GIF`)

  // ---- the card without it stays available
  await a.getByLabel('Pakai hiasan').uncheck()
  assert.equal(compare(plain, await save(a)).box, null, 'the plain card is not plain')
  assert.ok(!colours(await save(a, 'gif'), [spot]).some(([c]) => pinkish(c)), 'the plain GIF is not plain')
  await a.getByLabel('Pakai hiasan').check()
  step('the plain card and GIF are one switch away')

  // ---- keyboard: select, move, delete, undo, redo
  await act(a, 'decorate')
  await deco(a, 'other')
  await a.locator('.decoInk').focus()
  const before = await seen(a)
  for (let i = 0; i < 5; i++) await a.keyboard.press('ArrowRight')
  await a.keyboard.press('Shift+ArrowDown')
  await a.waitForTimeout(100)
  const after = await seen(a)
  assert.ok(after.x - before.x > 0.03 && after.y - before.y > 0.02, 'the arrows do not move it')
  await a.keyboard.press('Delete')
  await a.waitForTimeout(100)
  assert.ok((await seen(a)).hidden)
  await a.keyboard.press('Control+z')
  await deco(a, 'other')
  await a.waitForTimeout(100)
  close((await seen(a)).x, after.x, 0.001, 'undo brings it back')
  for (let i = 0; i < 6; i++) await deco(a, 'undo')
  await a.waitForTimeout(100)
  close((await seen(a)).x, before.x, 0.001, 'undone')
  await a.locator('.decoInk').focus()
  await a.keyboard.press('Control+Shift+z')
  await a.waitForTimeout(100)
  assert.ok((await seen(a)).x > before.x)
  step('the keyboard moves, deletes, undoes and redoes')

  // ---- the pen, and an eraser that leaves the sticker alone
  await tab(a, 'Coret')
  await press(a, 'Biru')
  await press(a, 'Tebal')
  const inkAt = (page, u, v) =>
    page.evaluate(([u, v]) => {
      const c = document.querySelector('.decoInk')
      return [...c.getContext('2d').getImageData(u * c.width, v * c.height, 1, 1).data]
    }, [u, v])
  await drag(a, await at(a, 0.1, 0.27), await at(a, 0.9, 0.27))
  await a.waitForTimeout(100)
  assert.deepEqual(await inkAt(a, 0.85, 0.27), [58, 160, 255, 255])
  await press(a, 'Penghapus')
  await drag(a, await at(a, 0.35, 0.27), await at(a, 0.95, 0.27))
  await a.waitForTimeout(100)
  assert.equal((await inkAt(a, 0.85, 0.27))[3], 0, 'the eraser does not erase')
  assert.ok((await inkAt(a, 0.15, 0.27))[3] === 255, 'the eraser took too much')
  assert.ok(pinkish(await inkAt(a, ...spot)), 'the eraser touched the sticker')
  await press(a, 'Neon')
  await press(a, 'Hijau')
  await drag(a, await at(a, 0.2, 0.62), await at(a, 0.8, 0.66))
  // undo while the pen is down waits its turn, and the line goes on
  await a.mouse.move(...(await at(a, 0.2, 0.75)))
  await a.mouse.down()
  await a.mouse.move(...(await at(a, 0.4, 0.75)), { steps: 4 })
  await a.keyboard.press('Control+z')
  await a.mouse.move(...(await at(a, 0.8, 0.75)), { steps: 4 })
  await a.mouse.up()
  await a.waitForTimeout(100)
  assert.equal((await inkAt(a, 0.7, 0.75))[3], 255, 'undo during a line cut it off')
  await deco(a, 'undo')
  // a click beside the controls must not hand the keyboard to the room, where it steers the film
  await a.click('.decoEditor h2')
  assert.ok(await a.evaluate(() => !!document.activeElement.closest('.decoEditor')), 'the focus left the editor')
  // a single tap is a dot
  await a.mouse.click(...(await at(a, 0.5, 0.9)))
  await a.waitForTimeout(100)
  assert.equal((await inkAt(a, 0.5, 0.9))[3], 255, 'a tap leaves no dot')
  step('the pen, the neon and the eraser work, the eraser on the doodle only')

  // ---- text
  await tab(a, 'Teks')
  await a.getByLabel('Tulisan').fill('Ani & Budi <3 dari jauh tapi dekat 💜 selalu')
  await press(a, 'Tambah')
  await a.waitForTimeout(200)
  for (let i = 0; i < 12; i++) await deco(a, 'bigger')
  for (const to of [[0.99, 0.99], [0.01, 0.01]]) {
    const now = await seen(a)
    await drag(a, await at(a, now.x, now.y), await at(a, ...to))
    await a.waitForTimeout(100)
    const text = await seen(a)
    assert.ok(text.x - text.wide / 2 > -0.001 && text.x + text.wide / 2 < 1.001 && text.y - text.tall / 2 > -0.001 && text.y + text.tall / 2 < 1.001, 'the text runs off the card: ' + JSON.stringify(text))
  }
  // typing changes the picked text
  await a.getByLabel('Tulisan').fill('Kangen')
  await a.waitForTimeout(100)
  const short = await seen(a)
  await a.getByLabel('Tulisan').press('Tab')
  assert.ok(await a.evaluate(() => document.activeElement.matches('.decoAdd')), 'Tab after typing went somewhere else')
  // emptied letter by letter: it stays as it was
  await a.getByLabel('Tulisan').focus()
  for (let i = 0; i < 6; i++) await a.keyboard.press('Backspace')
  assert.equal(await a.getByLabel('Tulisan').inputValue(), '')
  await a.waitForTimeout(100)
  close((await seen(a)).wide, short.wide, 0.001, 'an emptied text')
  await press(a, 'Oke')
  assert.ok(short.wide < 0.98)
  assert.ok(await a.getByRole('tab', { name: 'Teks' }).isVisible())
  await a.screenshot({ path: shots + '/decorate-all.png' })
  step('a text stays on the card and can be changed')

  // ---- closing lets go of the memory; the booth keeps the decoration
  const canvases = await a.evaluateHandle(() => [...document.querySelectorAll('.decoEditor .decoPaper canvas')])
  await a.keyboard.press('Escape')
  await a.waitForSelector('.decoEditor', { state: 'detached' })
  assert.deepEqual(await canvases.evaluate((list) => list.map((c) => c.width)), [0, 0])
  await a.click('.boothCard > .boothClose')
  await a.click('#boothOpen')
  await finished(a)
  const full = await save(a),
    everything = compare(plain, full)
  assert.ok(everything.much > first.much * 1.5)
  step('closing frees the canvases and loses nothing')

  // ---- a retake keeps it
  const size = await a.locator('#booth .boothStage canvas').boundingBox()
  await a.locator('#booth .boothStage canvas').click({ position: { x: size.width / 2, y: size.height * 0.27 } })
  await act(a, 'retake')
  await verdict(a, 1)
  await act(a, 'next')
  await finished(a)
  await verdict(b, 1)
  await act(b, 'next')
  await finished(b)
  const again = await save(a)
  assert.ok(compare(full, again).box, 'the photo was not taken again')
  for (const [name, path] of [['before', full], ['after', again]]) assert.ok(pinkish(colours(path, [spot])[0][0]), name + ' the retake the sticker is missing')
  step('a retake changes the photo and keeps the decoration')

  // ---- another frame: still on the card, at the same place
  await a.locator('#booth .boothThemes').getByRole('button', { name: 'Film', exact: true }).click()
  const film = await save(a)
  assert.ok(pinkish(colours(film, [spot])[0][0]), 'another frame lost the decoration')
  await a.locator('#booth .boothThemes').getByRole('button', { name: 'Love', exact: true }).click()

  // ---- a friend starts a new card while the editor is open, with something not saved yet
  await act(a, 'decorate')
  await press(a, 'Bintang')
  await a.waitForSelector('.decoFrame:not([hidden])')
  await a.waitForTimeout(200)
  const star = await seen(a)
  await deco(a, 'done')
  // the album keeps cards by itself: a change to the decoration is a new version of the same card
  const albumCards = () =>
    a.evaluate(async () => {
      const db = await new Promise((done) => (indexedDB.open('nobar-kenangan').onsuccess = (e) => done(e.target.result)))
      const all = await new Promise((done) => (db.transaction('small').objectStore('small').getAll().onsuccess = (e) => done(e.target.result)))
      db.close()
      return all.map((c) => [c.id, c.size])
    })
  await autoKeep(a)
  await a.getByRole('button', { name: 'Tersimpan di Kenangan' }).waitFor()
  const [decorated] = await albumCards()
  await a.getByLabel('Pakai hiasan').uncheck()
  await a.getByRole('button', { name: 'Simpan ke Kenangan' }).waitFor()
  await a.getByRole('button', { name: 'Tersimpan di Kenangan' }).waitFor()
  const kept = await albumCards()
  assert.equal(kept.length, 1, 'a second card instead of a new version')
  assert.equal(kept[0][0], decorated[0])
  assert.notEqual(kept[0][1], decorated[1], 'the album missed the decoration')
  await a.getByLabel('Pakai hiasan').check()
  await a.getByRole('button', { name: 'Simpan ke Kenangan' }).waitFor()
  await a.getByRole('button', { name: 'Tersimpan di Kenangan' }).waitFor()
  assert.equal((await albumCards())[0][1], decorated[1])
  step('the album keeps the card as it is on the screen')
  // closing the booth with a change that is not saved, and a connection that fails afterwards
  await autoKeep(a)
  await act(a, 'decorate')
  await press(a, 'Dua hati')
  await a.waitForSelector('.decoFrame:not([hidden])')
  await deco(a, 'done')
  await a.click('.boothCard > .boothClose')
  await a.route('**/deco-*.webp', (r) => r.abort())
  await a.click('#boothOpen')
  await finished(a)
  // pressed twice: one editor
  await a.evaluate(() => { for (let i = 0; i < 2; i++) document.querySelector('[data-do=decorate]').click() })
  await a.waitForSelector('.decoEditor')
  await a.waitForTimeout(300)
  assert.equal(await a.locator('.decoEditor').count(), 1, 'two editors')
  await act(b, 'again')
  await shootAll(b, [a])
  assert.ok(await a.locator('.decoEditor').count() === 0)
  assert.ok(await a.locator('.boothDressed').isHidden(), 'the new card has the old decoration')
  const old = await save(a, 'previous')
  assert.ok(pinkish(colours(old, [spot])[0][0]), 'the card from before lost its decoration')
  assert.ok(compare(again, old).much > 0.002, 'what was not saved yet is lost')
  close(star.x, 0.5, 0.2, 'star')
  assert.ok(await b.locator('.boothDressed').isHidden(), 'the friend got the decoration')
  step('a new card by a friend closes the editor and keeps the decorated card')

  await a.unroute('**/deco-*.webp')

  // ---- a saved card whose stickers do not load any more: said once, and no card without them
  await autoKeep(a)
  await act(a, 'decorate')
  await press(a, 'Bintang')
  await a.waitForSelector('.decoFrame:not([hidden])')
  await deco(a, 'done')
  await a.getByRole('button', { name: 'Tersimpan di Kenangan' }).waitFor()
  await save(a)
  await a.click('.boothCard > .boothClose')
  let refused = 0
  await a.route('**/deco-*.webp', (r) => (refused++, r.abort()))
  await a.click('#boothOpen')
  await finished(a)
  await a.getByText('Hiasan gagal dimuat.', { exact: true }).waitFor()
  const tries = refused
  await a.waitForTimeout(3000)
  assert.ok(tries > 0 && refused === tries, 'it keeps asking: ' + refused)
  const nothing = a.waitForEvent('download', { timeout: 2500 }).then(() => false, () => true)
  await act(a, 'save')
  await a.getByText('Hiasan gagal dimuat. Coba simpan lagi.').waitFor()
  assert.ok(await nothing, 'a card without its stickers was saved')
  await a.unroute('**/deco-*.webp')
  step('stickers that do not load any more are said, not left out')

  // ---- Escape with the keyboard outside the editor: the pick, then the editor, never the booth with it
  const asks = () => a.evaluate(() => !dispatchEvent(new Event('beforeunload', { cancelable: true })))
  const blur = () => a.evaluate(() => document.activeElement.blur())
  const add = async (name) => {
    await act(a, 'decorate')
    await press(a, name)
    await a.waitForSelector('.decoFrame:not([hidden])')
  }
  await act(a, 'decorate')
  await deco(a, 'other')
  await blur()
  await a.keyboard.press('Escape')
  await a.waitForTimeout(100)
  assert.ok(await a.locator('.decoFrame').isHidden() && (await a.locator('.decoEditor').count()) === 1)
  await blur()
  await a.keyboard.press('Escape')
  assert.equal(await a.locator('.decoEditor').count(), 0)
  assert.ok(await a.locator('#booth .boothCard').isVisible(), 'Escape closed the booth along with the editor')
  assert.equal(await a.evaluate(() => document.activeElement.dataset.do), 'decorate')
  step('Escape leaves the editor, not the booth')

  // ---- only the decoration is unsaved, and the album has the card without it
  // by hand, so it is certain what is in the album
  await autoKeep(a)
  assert.equal(await asks(), false)
  await add('Hati')
  assert.ok(await asks(), 'nobody asks about a decoration that is not saved')
  const last = await seen(a)
  await deco(a, 'done')
  await a.getByLabel('Pakai hiasan').uncheck()
  await a.getByRole('button', { name: 'Simpan ke Kenangan' }).click()
  await a.getByRole('button', { name: 'Tersimpan di Kenangan' }).waitFor()
  assert.ok(await asks(), 'the plain card in the album counts as saving the decoration')
  await a.getByLabel('Pakai hiasan').check()
  await a.getByRole('button', { name: 'Simpan ke Kenangan' }).click()
  await a.getByRole('button', { name: 'Tersimpan di Kenangan' }).waitFor()
  assert.equal(await asks(), false)
  step('a plain card in the album does not count as saving the decoration')

  // ---- a friend repeats a photo while the editor is open: the keyboard stays in the booth, and goes back after it
  await act(a, 'decorate')
  await a.waitForSelector('.decoEditor')
  const stage = await b.locator('#booth .boothStage canvas').boundingBox()
  await b.locator('#booth .boothStage canvas').click({ position: { x: stage.width / 2, y: stage.height * 0.27 } })
  await act(b, 'retake')
  await a.waitForSelector('.decoEditor', { state: 'detached' })
  assert.ok(await a.evaluate(() => !!document.activeElement.closest('#booth')), 'the keyboard left the booth')
  for (const page of [a, b]) {
    await verdict(page, 1)
    await act(page, 'next')
    await finished(page)
  }
  await a.getByLabel('Pakai hiasan').uncheck()
  const undecorated = await save(a)
  await a.click('.boothCard > .boothClose')
  assert.equal(await a.evaluate(() => document.activeElement.id), 'boothOpen')
  assert.equal(await a.locator('main').evaluate((el) => el.inert), false)
  step('the keyboard stays in the booth and goes back to its button')

  // ---- leaving the room: the last chance to download has the decoration on it, also when it was not shown
  await a.click('#leave')
  await a.click('#content button')
  const [goodbye] = await Promise.all([a.waitForEvent('download'), a.getByRole('button', { name: 'Unduh foto booth' }).click()])
  const farewell = join(folder, 'farewell.png')
  await goodbye.saveAs(farewell)
  const parting = compare(undecorated, farewell)
  assert.ok(parting.box && parting.box[0] < last.x && parting.box[2] > last.x && parting.box[1] < last.y && parting.box[3] > last.y, 'the goodbye photo lost its decoration')
  assert.equal(await asks(), false)
  step('the photo offered after leaving has the decoration')

  // ---- the editor on the new card
  await act(b, 'decorate')
  await b.waitForSelector('.decoEditor')

  // ---- a sticker that cannot be loaded
  await b.route('**/deco-ticket.webp', (r) => r.abort())
  await press(b, 'Tiket')
  await b.getByText('Stikernya gagal dimuat').waitFor()
  assert.ok(await b.locator('.decoFrame').isHidden())
  await deco(b, 'done')
  step('a sticker that does not load is not added')

  // ---- a mouse button let go of outside the page: the line ends there
  await act(b, 'decorate')
  await tab(b, 'Coret')
  await b.mouse.move(...(await at(b, 0.2, 0.5)))
  await b.mouse.down()
  await b.mouse.move(...(await at(b, 0.3, 0.5)), { steps: 3 })
  await b.locator('.decoInk').evaluate((el) => el.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', buttons: 0, bubbles: true })))
  await b.mouse.move(...(await at(b, 0.8, 0.5)), { steps: 3 })
  await b.waitForTimeout(100)
  assert.equal((await inkAt(b, 0.25, 0.5))[3], 255)
  assert.equal((await inkAt(b, 0.7, 0.5))[3], 0, 'it draws without a button')
  await b.mouse.up()
  await deco(b, 'done')

  // ---- "Hias foto" right after "Sesi baru": no editor on a card that is being put away
  await b.evaluate(() => ['again', 'decorate'].forEach((what) => document.querySelector(`#booth [data-do=${what}]`).click()))
  await b.waitForSelector('#booth [data-do=start]:visible')
  await b.waitForTimeout(500)
  assert.equal(await b.locator('.decoEditor').count(), 0, 'the editor opened on a card that is gone')
  assert.ok(await b.locator('#booth [data-do=previous]').isVisible())
  step('a lost mouse button and a card that is being put away do no harm')
  for (const page of [a, b]) await page.context().close()

  // ---- fingers, on a small phone
  const p = await open(base, { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
  await p.evaluate(() => document.querySelector('#boothOpen').click())
  await frameInView(p)
  await shootAll(p)
  // ---- the finished card: one main button, and a picked photo leaves only taking it again, in view
  const actions = () => p.locator('.boothFoot button:visible:not([role=group] button)').allTextContents()
  assert.deepEqual(await actions(), ['Hias foto', 'Unduh foto', 'Unduh GIF', 'Simpan ke Kenangan', 'Lihat Kenangan', 'Sesi baru'])
  assert.equal(await p.locator('.boothFoot .primary:visible').count(), 1)
  assert.ok(await p.locator('.boothTabs').isHidden(), 'tabs that change nothing on a finished card')
  const tapFirst = async () => {
    const card = await p.locator('#booth .boothStage canvas').boundingBox()
    await p.touchscreen.tap(card.x + card.width / 2, card.y + card.height * 0.27)
  }
  await tapFirst()
  await p.locator('[data-do=retake]:visible').waitFor()
  assert.deepEqual(await actions(), ['Ulang foto 1'])
  assert.ok((await p.locator('#booth .boothStage canvas').boundingBox()).y >= 0, 'the picked photo scrolled away')
  await tapFirst()
  assert.equal((await actions()).length, 6, 'a second tap does not let go of the photo')
  // the same from the keyboard, which stays where it was
  await p.getByRole('button', { name: 'Foto 2', exact: true }).focus()
  for (const picked of [true, false]) {
    await p.keyboard.press('Enter')
    assert.equal(await p.locator('[data-do=retake]').isVisible(), picked)
    assert.equal(await p.evaluate(() => document.activeElement.ariaLabel), 'Foto 2', 'the keyboard lost its place')
  }
  await p.setViewportSize({ width: 740, height: 360 })
  const [beside, choice, foot] = await Promise.all(
    ['.boothStage canvas', '.boothThemes button', '.boothFoot'].map((s) => p.locator('#booth ' + s).first().boundingBox()),
  )
  assert.ok(beside.x + beside.width <= foot.x && foot.y + foot.height <= 360 && choice.y < foot.y, 'on its side the frames are out of reach')
  await p.screenshot({ path: shots + '/selesai-samping.png' })
  await p.setViewportSize({ width: 320, height: 568 })
  step('a finished card on a phone asks one thing at a time')
  await act(p, 'decorate')
  await p.waitForSelector('.decoEditor')
  // a long card starts at its top: says that there is more, until that was seen
  const more = p.getByRole('button', { name: 'Masih ada di bawah' })
  await more.tap()
  await more.waitFor({ state: 'hidden' })
  await p.waitForFunction(() => document.querySelector('.decoView').scrollTop > 60)
  await p.waitForTimeout(500)
  await p.evaluate(() => (document.querySelector('.decoView').scrollTop = 0))
  await p.waitForTimeout(100)
  assert.ok(await more.isHidden(), 'the note comes back')
  await p.locator('.decoEditor').getByRole('button', { name: 'Hati', exact: true }).tap()
  await p.waitForSelector('.decoFrame:not([hidden])')
  await p.waitForTimeout(200)
  await p.screenshot({ path: shots + '/hias-320.png' })
  const cdp = await p.context().newCDPSession(p)
  const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
  const small = await seen(p),
    [x, y] = await at(p, small.x, small.y)
  // both fingers start on the sticker, and end twice as far apart and turned
  await touch('touchStart', [x - 12, y])
  await touch('touchStart', [x - 12, y], [x + 12, y])
  for (let i = 1; i <= 6; i++) await touch('touchMove', [x - 12, y - i * 3], [x + 12, y + i * 3])
  await touch('touchEnd')
  await p.waitForTimeout(100)
  const big = await p.evaluate(() => [document.querySelector('.decoFrame').offsetWidth, document.querySelector('.decoFrame').style.transform, document.querySelector('.decoPaper').offsetWidth])
  close(big[0] / big[2] / small.wide, Math.hypot(24, 36) / 24, 0.1, 'pinched to')
  close(parseFloat(big[1].match(/rotate\((.*)rad/)[1]), Math.atan2(36, 24), 0.05, 'turned to')
  // drawing up and down moves the pen, not the page or the card
  await p.locator('.decoEditor').getByRole('tab', { name: 'Coret' }).tap()
  const scroll = () => p.evaluate(() => [scrollY, document.querySelector('.decoView').scrollTop, document.querySelector('.boothCard').scrollTop])
  const still = await scroll(),
    view = await p.locator('.decoView').boundingBox(),
    line = view.x + view.width * 0.3
  await touch('touchStart', [line, view.y + 20])
  for (let i = 1; i <= 8; i++) await touch('touchMove', [line, view.y + 20 + (i * (view.height - 40)) / 8])
  await touch('touchEnd')
  await p.waitForTimeout(100)
  assert.deepEqual(await scroll(), still, 'the page scrolled while drawing')
  assert.ok(await p.locator('[data-deco=wipe]').isEnabled(), 'the finger drew nothing')
  // two fingers move the view instead
  const middle = view.y + view.height / 2
  await touch('touchStart', [line, middle])
  await touch('touchStart', [line, middle], [line + 60, middle])
  for (let i = 1; i <= 6; i++) await touch('touchMove', [line, middle - i * 8], [line + 60, middle - i * 8])
  await touch('touchEnd')
  assert.ok((await scroll())[1] > still[1] + 20, 'two fingers do not move the view')
  await deco(p, 'undo')
  await deco(p, 'undo')
  assert.ok(await p.locator('[data-deco=wipe]').isDisabled(), 'two fingers left a line')
  await p.screenshot({ path: shots + '/hias-320-coret.png' })
  step('on a phone one finger draws without scrolling, two size a sticker or move the view')

  assert.deepEqual(errors, [])
  console.log('Hias foto passed')
} finally {
  await browser.close()
  await rm(folder, { recursive: true, force: true })
}
