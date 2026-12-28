// Photo booth and person menu with three people. Server on port 3000.
import { firefox } from 'playwright'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { named } from './named.mjs'
const shots = process.env.SHOTS || '/tmp'
const browser = await firefox.launch({
  firefoxUserPrefs: { 'media.navigator.streams.fake': true, 'media.navigator.permission.disabled': true },
})
const errors = []
async function open(url, viewport = { width: 1366, height: 768 }) {
  const page = await named(await (await browser.newContext({ viewport, acceptDownloads: true })).newPage())
  page.setDefaultTimeout(40000)
  // keep hold of the socket, to send what the buttons never would
  await page.addInitScript(() => {
    const Real = WebSocket
    window.WebSocket = class extends Real {
      constructor(...args) {
        super(...args)
        window.__ws = this
      }
    }
  })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  if (await page.locator('#createRoom:visible').count()) await page.click('#createRoom')
  await page.waitForSelector('.connected', { state: 'attached' })
  return page
}
const pick = (page, row, name) => page.locator(`#booth .booth${row}`).getByRole('button', { name, exact: true }).click()
const tab = (page, name) => page.getByRole('tab', { name }).click()
const pressed = (page) => page.locator('#booth .boothPeople button[aria-pressed=true]').allTextContents()
const shown = (page) => page.waitForSelector('#booth [data-do=save]:visible')
// the shooting screen is waiting for a verdict on photo `n`
const review = (page, n) =>
  page.waitForFunction(
    (n) => {
      const next = document.querySelector('#booth [data-do=next]')
      return next?.offsetParent && document.querySelector('.boothStep').textContent.startsWith('Foto ' + n + ' ')
    },
    n,
  )
// say yes to every photo: the first person moves the session on, then each looks at their card
async function approve(pages, total) {
  for (let n = 1; n <= total; n++) {
    for (const page of pages) await review(page, n)
    if (n < total) await pages[0].click('#booth [data-do=next]')
  }
  for (const page of pages) {
    await page.click('#booth [data-do=next]')
    await shown(page)
  }
}
async function save(page, button = 'save', file = 'booth-download.png') {
  const [download] = await Promise.all([page.waitForEvent('download'), page.click(`#booth [data-do=${button}]`)])
  await download.saveAs(`${shots}/${file}`)
  return readFile(`${shots}/${file}`)
}
// average colour near the top of each photo box of a downloaded card, and a fingerprint of its middle
const inspect = (page, png, key) =>
  page.evaluate(
    async ([data, key]) => {
      const layout = (await (await fetch('booth/layout.json')).json())[key]
      const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0))]))
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image, 0, 0)
      return layout.slots.map((s) => {
        const at = (u, v) => {
          const a = (s.r * Math.PI) / 180,
            x = (u - 0.5) * s.w,
            y = (v - 0.5) * s.h
          return [...ctx.getImageData(s.x + s.w / 2 + x * Math.cos(a) - y * Math.sin(a), s.y + s.h / 2 + x * Math.sin(a) + y * Math.cos(a), 1, 1).data].slice(0, 3)
        }
        const spots = []
        for (const u of [0.3, 0.45, 0.6, 0.7]) for (const v of [0.3, 0.5, 0.7]) spots.push(at(u, v))
        return { top: at(0.5, 0.25), mark: JSON.stringify(spots) }
      })
    },
    [png.toString('base64'), key],
  )
const lilac = (c) => Math.abs(c[0] - 201) + Math.abs(c[1] - 184) + Math.abs(c[2] - 255) < 12
try {
  const a = await open(process.env.BASE_URL || 'http://localhost:3000')
  const b = await open(a.url())
  const c = await open(a.url(), { width: 390, height: 844 })
  for (const page of [a, b]) await page.click('#cam')
  await a.waitForFunction(() => document.querySelectorAll('.peer').length === 2)

  // person menu: volume, control both ways, asking for control
  await a.click('.peer >> nth=0', { button: 'right' })
  await a.getByRole('button', { name: 'Kasih kontrol' }).click()
  await b.waitForSelector('#self #access')
  await c.click('#self', { button: 'right' })
  await c.getByRole('button', { name: 'Minta kontrol' }).click()
  await a.locator('dialog').getByRole('button', { name: 'Kasih kontrol' }).click()
  await c.waitForSelector('#self #access')
  await a.click('#self', { button: 'right' })
  await a.getByRole('button', { name: 'Ambil kembali kontrol' }).click()
  await a.waitForSelector('#self #access')
  console.log('control can be given, asked for and taken back')

  await a.click('#boothOpen')
  await tab(a, 'Isi kotak')
  assert.equal((await pressed(a)).length, 3)
  await tab(a, 'Bingkai')
  await a.waitForSelector('#booth .boothThemes button')
  // the drawn themes come with 3, 4 and 6 photos, each picture frame with one of those
  const layouts = Object.keys(await a.evaluate(async () => (await fetch('booth/layout.json')).json()))
  let drawn = 0
  for (const n of [3, 4, 6]) {
    await pick(a, 'Counts', n + ' foto')
    const themes = await a.locator('#booth .boothThemes button').allTextContents()
    assert.equal(themes.length, layouts.filter((key) => key.endsWith('-' + n)).length)
    for (const theme of themes) {
      await pick(a, 'Themes', theme)
      await a.waitForTimeout(500)
      await a.locator('#booth .boothStage canvas').screenshot({ path: `${shots}/booth-${theme}-${n}.png` })
      drawn++
    }
  }
  assert.equal(drawn, layouts.length)
  console.log('every frame draws')

  // alone, then her, then together: one card, different people in each box
  await pick(a, 'Themes', 'Love')
  await pick(a, 'Counts', '4 foto')
  await tab(a, 'Isi kotak')
  await pick(a, 'Presets', 'Gantian + bareng')
  const expected = [['Aku'], ['Teman 2'], ['Teman 3'], ['Aku', 'Teman 2', 'Teman 3']]
  for (let i = 0; i < 4; i++) {
    await pick(a, 'Slots', String(i + 1))
    assert.deepEqual(await pressed(a), expected[i])
  }
  // the last person of a box cannot be removed
  await pick(a, 'Slots', '1')
  await pick(a, 'People', 'Aku')
  assert.deepEqual(await pressed(a), ['Aku'])
  // clicking a box on the card selects it
  await tab(a, 'Kamera')
  const layout = await a.evaluate(async () => (await (await fetch('booth/layout.json')).json())['love-4'])
  const clickBox = async (page, i) => {
    const s = layout.slots[i],
      size = await page.locator('#booth .boothStage canvas').boundingBox()
    await page.locator('#booth .boothStage canvas').click({
      position: { x: ((s.x + s.w / 2) / layout.width) * size.width, y: ((s.y + s.h / 2) / layout.height) * size.height },
    })
  }
  await clickBox(a, 2)
  assert.deepEqual(await pressed(a), ['Teman 3'])
  await a.screenshot({ path: shots + '/booth-people.png' })
  await tab(a, 'Kamera')
  await a.screenshot({ path: shots + '/booth-camera.png' })

  // what the buttons never send must not start a countdown
  await a.evaluate(() => {
    const send = (extra) =>
      window.__ws.send(JSON.stringify({ type: 'booth', template: 'love', count: 3, seconds: 3, ...extra }))
    send({ who: [['x'], ['x'], ['x']] })
    send({ who: [[], [], []] })
    send({ who: ['a', 'b', 'c'] })
    send({ who: [] })
    send({ who: null })
    send({ count: 5, who: [['x']] })
  })
  await a.waitForTimeout(700)
  assert.ok(await b.locator('#booth').isHidden(), 'a bad booth message opened the booth')
  console.log('each box takes its own people; bad messages are ignored')

  await a.click('#booth [data-do=start]')
  for (const page of [a, b, c]) await page.waitForSelector('#booth:not([hidden])')
  await a.waitForTimeout(1000)
  await a.screenshot({ path: shots + '/booth-shooting.png' })
  for (const page of [a, b, c]) await review(page, 1)
  // nothing moves on by itself
  await a.waitForTimeout(5000)
  await review(a, 1)
  await a.screenshot({ path: shots + '/booth-review.png' })
  // a photo can be redone on the spot, and it is still photo 1 afterwards
  await a.click('#booth [data-do=redo]')
  for (const page of [a, b, c]) await page.waitForSelector('#booth [data-do=next]', { state: 'hidden' })
  await approve([a, b, c], 4)
  const first = await inspect(a, await save(a), 'love-4')
  const theirs = await inspect(b, await save(b, 'save', 'booth-b.png'), 'love-4')
  for (const card of [first, theirs]) {
    assert.ok(!lilac(card[0].top), 'box 1 should show a camera')
    assert.ok(!lilac(card[1].top), 'box 2 should show a camera')
    assert.ok(lilac(card[2].top), 'box 3 should hold only the person without a camera')
  }
  await a.screenshot({ path: shots + '/booth-done.png' })
  console.log('four photos with their own people, on every device')

  const gif = await save(a, 'gif', 'booth.gif')
  const info = execFileSync('python3', [
    '-I',
    '-c',
    `import sys
from PIL import Image, ImageSequence
im = Image.open(sys.argv[1])
frames = [f.convert('RGB').tobytes() for f in ImageSequence.Iterator(im)]
im.seek(5); im.convert('RGB').save(sys.argv[2])
print(len(frames), len(set(frames)), im.size[0], im.size[1], im.info.get('loop'))`,
    `${shots}/booth.gif`,
    `${shots}/booth-gif-frame.png`,
  ])
    .toString()
    .split(' ')
  assert.ok(+info[0] >= 10 && +info[1] > 1, 'the GIF does not move: ' + info)
  console.log(`GIF: ${info[0]} frames, ${info[1]} different, ${info[2]}x${info[3]}, ${(gif.length / 1e6).toFixed(1)} MB`)

  // retake box 3 alone, now with that person's camera on
  await c.click('#booth [data-do=close]')
  await c.click('#cam')
  await a.waitForTimeout(3000)
  await clickBox(a, 2)
  await a.click('#booth [data-do=retake]')
  for (const page of [a, b, c]) {
    await review(page, 3)
    await page.click('#booth [data-do=next]')
    await shown(page)
  }
  const second = await inspect(a, await save(a), 'love-4')
  assert.ok(!lilac(second[2].top), 'the retake did not replace box 3')
  for (const i of [0, 1, 3]) assert.equal(second[i].mark, first[i].mark, `retake changed box ${i + 1}`)
  // the person who had closed the booth still has the other photos
  const mine = await inspect(c, await save(c, 'save', 'booth-c.png'), 'love-4')
  assert.ok(!lilac(mine[0].top) && !lilac(mine[2].top))
  // and straight again
  await a.waitForTimeout(500)
  await clickBox(a, 0)
  await a.click('#booth [data-do=retake]')
  await review(a, 1)
  await a.click('#booth [data-do=next]')
  await shown(a)
  for (const page of [b, c]) {
    await review(page, 1)
    await page.click('#booth [data-do=next]')
  }
  const third = await inspect(a, await save(a), 'love-4')
  for (const i of [1, 2, 3]) assert.equal(third[i].mark, second[i].mark, `second retake changed box ${i + 1}`)
  console.log('one photo can be retaken, twice in a row, without touching the others')

  // alone, on a phone
  for (const page of [a, b, c]) await shown(page)
  await c.click('#booth [data-do=again]')
  await a.click('#booth [data-do=close]')
  await tab(c, 'Isi kotak')
  await pick(c, 'Presets', 'Aku saja')
  await tab(c, 'Bingkai')
  await c.screenshot({ path: shots + '/booth-phone.png' })
  await c.click('#booth [data-do=start]')
  await review(c, 1)
  await c.screenshot({ path: shots + '/booth-phone-review.png' })
  await approve([c], 4)
  assert.ok(await a.locator('#booth').isHidden(), 'a solo photo opened on someone else')
  await c.screenshot({ path: shots + '/booth-phone-done.png' })
  console.log('solo photo stays private to its owner')
  // pressed twice before the server answers: the second is refused out loud
  await c.click('#booth [data-do=again]')
  await c.waitForTimeout(3000)
  await c.evaluate(() => {
    const start = document.querySelector('#booth [data-do=start]')
    start.click()
    start.click()
  })
  await c.getByText('baru saja dipakai').waitFor()
  await review(c, 1)
  // leaving in the middle keeps what was taken; coming back carries on from there
  await c.click('.boothShoot [data-do=close]')
  await c.click('#boothOpen')
  await review(c, 1)
  await c.click('#booth [data-do=abort]')
  await c.waitForSelector('#booth [data-do=start]:visible')

  // cancelling in the middle of a countdown leaves nothing behind
  await c.waitForTimeout(3000)
  await c.click('#booth [data-do=start]')
  await c.waitForSelector('#booth [data-do=abort]:visible')
  await c.click('#booth [data-do=abort]')
  await c.waitForTimeout(4500)
  assert.ok(await c.locator('.boothShoot').isHidden(), 'the cancelled countdown kept going')
  await tab(c, 'Bingkai')
  assert.ok(await c.locator('#booth .boothCounts button').first().isEnabled(), 'a stray photo was kept')

  // a slow device that is still loading when "next" is pressed must not miss a photo
  const d = await open(a.url())
  await d.route('**/booth/layout.json', async (route) => {
    await new Promise((done) => setTimeout(done, 6000))
    await route.continue()
  })
  await a.waitForFunction(() => document.querySelectorAll('.peer').length === 3)
  await a.click('#boothOpen')
  await a.click('#booth [data-do=again]').catch(() => {})
  await tab(a, 'Isi kotak')
  await pick(a, 'Presets', 'Gantian')
  await a.waitForTimeout(3000)
  await a.click('#booth [data-do=start]')
  await review(a, 1)
  await a.click('#booth [data-do=next]')
  await review(a, 2)
  await review(d, 2)
  assert.equal(await d.locator('.boothStrip canvas').count(), 2, 'the slow device lost a photo')
  console.log('cancel stops the countdown; a slow device keeps every photo')
  await a.click('#booth [data-do=abort]')
  await a.click('.boothCard > .boothClose')
  await d.close()
  await a.waitForFunction(() => document.querySelectorAll('.peer').length === 2)

  // the only person of a box leaves while it counts down: no photo of whoever is left
  const e = await open(a.url())
  await a.waitForFunction(() => document.querySelectorAll('.peer').length === 3)
  await a.click('#boothOpen')
  await tab(a, 'Isi kotak')
  await pick(a, 'Presets', 'Aku saja')
  await pick(a, 'Slots', 'Semua')
  const others = await a.locator('#booth .boothPeople button').allTextContents()
  await pick(a, 'People', others.at(-1))
  await pick(a, 'People', 'Aku')
  assert.deepEqual(await pressed(a), [others.at(-1)])
  await pick(a, 'Timers', '10 dtk')
  await a.click('#booth [data-do=start]')
  await a.waitForSelector('.boothShoot:not([hidden])')
  await a.waitForTimeout(1500)
  await e.close()
  await a.getByText('fotonya dibatalkan').waitFor()
  await a.waitForSelector('#booth [data-do=start]:visible')
  await tab(a, 'Bingkai')
  assert.ok(await a.locator('#booth .boothCounts button').first().isEnabled(), 'a photo of the wrong people was kept')
  await pick(a, 'Timers', '3 dtk')
  console.log('a box whose people left cancels the countdown')

  // Shared background. The fake camera shows nobody, so this is the way out: said aloud, normal
  // photo, on every device. (Cutting real people out was checked by eye.)
  await tab(a, 'Isi kotak')
  await pick(a, 'Presets', 'Semua bareng')
  await pick(a, 'Scenes', 'Langit')
  await a.waitForTimeout(3000)
  await a.click('#booth [data-do=start]')
  for (const page of [a, b]) await page.getByText('tanpa latar bareng').waitFor()
  for (const page of [a, b]) await review(page, 1)
  assert.equal(await b.locator('#booth .boothScenes button[aria-pressed=true]').textContent(), 'Langit')
  assert.ok(await b.locator('#booth .boothScenes button').first().isDisabled(), 'the background changed mid-card')
  // and when the model cannot be loaded at all
  await a.route('**/selfie_segmenter.tflite', (route) => route.abort())
  await a.click('#booth [data-do=abort]')
  await a.waitForTimeout(3000)
  await a.click('#booth [data-do=start]')
  await a.getByText('gagal dimuat, jadi foto ini').waitFor()
  await review(a, 1)
  await a.unroute('**/selfie_segmenter.tflite')
  // cancelled while people are being cut out: nothing is kept, nothing is complained about
  await a.route('**/selfie_segmenter.tflite', async (route) => {
    await new Promise((done) => setTimeout(done, 8000))
    await route.continue().catch(() => {})
  })
  await a.click('#booth [data-do=abort]')
  await a.waitForTimeout(3000)
  await a.click('#booth [data-do=start]')
  await a.getByText('Menempelkan kalian').waitFor()
  await a.click('#booth [data-do=abort]')
  await a.waitForTimeout(6000)
  assert.ok(await a.locator('.boothShoot').isHidden(), 'the cancelled photo came back')
  assert.ok(await a.locator('#booth .boothScenes button').first().isEnabled(), 'a cancelled photo was kept')
  assert.ok(await a.locator('#toast').isHidden(), 'cancelling was reported as a failure')
  await a.unroute('**/selfie_segmenter.tflite')
  await pick(a, 'Scenes', 'Masing-masing')
  await a.click('.boothCard > .boothClose')
  console.log('shared background: everyone gets the choice, and a normal photo when it fails')

  // own picture as the backdrop, offered in the booth; the friend sees it
  await writeFile(shots + '/red.png', Buffer.from(await a.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 1600, height: 1200 })
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#e01010'
    ctx.fillRect(0, 0, 1600, 1200)
    return canvas.toDataURL().split(',')[1]
  }), 'base64'))
  await a.click('#boothOpen')
  await tab(a, 'Kamera')
  const [chooser] = await Promise.all([a.waitForEvent('filechooser'), pick(a, 'Backs', 'Foto sendiri')])
  await chooser.setFiles(shots + '/red.png')
  const red = (want) => {
    const video = [...document.querySelectorAll('.peer video')][0]
    if (!video?.videoWidth) return false
    const ctx = Object.assign(document.createElement('canvas'), { width: 10, height: 10 }).getContext('2d')
    ctx.drawImage(video, 0, 0, 10, 10)
    const [r, g, bl] = ctx.getImageData(1, 1, 1, 1).data
    return (r > 170 && g < 70 && bl < 70) === want
  }
  // b may still be on the shooting screen of that session
  if (await b.locator('.boothShoot').isVisible()) await b.click('.boothShoot [data-do=close]')
  else if (await b.locator('#booth').isVisible()) await b.click('.boothCard > .boothClose')
  await b.waitForFunction(red, true, { timeout: 40000 })
  const kept = await a.evaluate(() => localStorage.nobarBackdrop.length)
  assert.ok(kept > 100 && kept < 500000)
  await pick(a, 'Backs', 'Asli')
  await b.waitForFunction(red, false)
  await pick(a, 'Backs', 'Foto sendiri')
  await b.waitForFunction(red, true)
  console.log('own backdrop reaches the friend, and is remembered')
  assert.deepEqual(errors, [])
  console.log('Booth passed')
} finally {
  await browser.close()
}
