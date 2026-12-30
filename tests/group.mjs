// A full room: four people see each other, a fifth is refused, and leaving frees the seat.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { named } from './named.mjs'
const base = process.env.BASE_URL || 'http://localhost:3000'
const shots = process.env.SHOTS || '/tmp'
const browser = await chromium.launch({
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--auto-select-desktop-capture-source=Entire screen'],
})
const errors = []
const open = async (url, viewport = { width: 1366, height: 768 }) => {
  const page = await named(await (await browser.newContext({ viewport, permissions: ['camera', 'microphone'] })).newPage())
  page.setDefaultTimeout(30000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  if (await page.locator('#createRoom:visible').count()) await page.click('#createRoom')
  return page
}
const inside = (p) => p.waitForSelector('.connected', { state: 'attached' })
const videos = (p, n) =>
  p.waitForFunction((n) => [...document.querySelectorAll('.peer video')].filter((v) => v.videoWidth > 0 && v.currentTime > 0.5).length === n, n)
try {
  const a = await open(base)
  await inside(a)
  const people = [a]
  for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }, { width: 1366, height: 768 }]) {
    const p = await open(a.url(), viewport)
    await inside(p)
    people.push(p)
  }
  await a.waitForTimeout(800)
  // Everyone starts with the camera off: initials and distinct names must show.
  assert.deepEqual((await a.locator('.peer .tag span').allTextContents()).sort(), ['Teman 2', 'Teman 3', 'Teman 4'])
  assert.equal(await a.locator('.peer .peerIcon:visible').count(), 3)
  await a.screenshot({ path: shots + '/group-camoff.png' })
  await people[2].screenshot({ path: shots + '/group-camoff-phone.png' })
  await people[2].click('#hide')
  for (const count of [4]) {
    const gap = await people[2].evaluate(() => innerHeight - Math.max(...[...document.querySelectorAll('.tile')].filter((t) => t.checkVisibility()).map((t) => t.getBoundingClientRect().bottom)))
    assert.ok(gap < 90, count + ' people, phone chat closed leaves ' + gap + 'px empty')
  }
  await people[2].screenshot({ path: shots + '/group-phone-closed.png' })
  if (await people[2].locator('#dockHandle:visible').count()) await people[2].click('#dockHandle')
  await people[2].click('#chat')
  for (const p of people) await p.click('#cam')
  for (const p of people) await videos(p, 3)
  console.log('four people, every camera reaches everyone')
  assert.equal(await a.locator('#other').isVisible(), false)
  assert.equal(await a.locator('#people span').textContent(), '4')

  const fifth = await open(a.url())
  await fifth.getByText('Ruang sudah penuh').waitFor()
  await fifth.close()
  console.log('fifth person refused')

  await people[2].fill('#message', 'halo semua')
  await people[2].press('#message', 'Enter')
  for (const p of [a, people[1], people[3]]) await p.getByText('halo semua').waitFor()
  await a.screenshot({ path: shots + '/group-desktop.png' })
  await people[2].screenshot({ path: shots + '/group-phone.png' })
  // the four of them play: every answer comes out with its face and name, on a card everybody can read
  await a.click('#gameOpen')
  await a.waitForTimeout(300)
  await a.click('#games [data-key="start-kenal"]')
  for (const p of people.slice(1)) await p.click('#games [data-key="join"]')
  for (const p of people) await p.waitForSelector('#games [data-key="pick-0"]')
  assert.equal(await a.locator('.gameSeats li').count(), 4)
  await a.screenshot({ path: shots + '/group-game.png' })
  await people[2].screenshot({ path: shots + '/group-game-phone.png' })
  // nobody has to scroll to see all the answers, and the check mark covers none of their letters
  const everyAnswer = async (label, list) => {
    const wrong = []
    for (const [p, width, height] of list) {
      await p.setViewportSize({ width, height })
      await p.waitForTimeout(300)
      const name = `${label}-${p === a ? 'own-' : ''}${width}x${height}`
      await p.screenshot({ path: `${shots}/group-${name}.png` })
      const found = await p.evaluate(() => {
        const edge = document.querySelector('.gameBody > .gameActions').getBoundingClientRect().top
        const options = [...document.querySelectorAll('.gameOption')]
        const hidden = options.filter((o) => o.getBoundingClientRect().bottom > edge + 1).length
        const marked = options.filter((o) => {
          const mark = getComputedStyle(o, '::before')
          if (mark.content === 'none') return false
          const box = o.getBoundingClientRect(),
            border = parseFloat(getComputedStyle(o).borderWidth),
            left = box.right - border - parseFloat(mark.right) - parseFloat(mark.width),
            bottom = box.top + border + parseFloat(mark.top) + parseFloat(mark.height)
          const words = document.createTreeWalker(o, NodeFilter.SHOW_TEXT)
          while (words.nextNode()) {
            const range = document.createRange()
            range.selectNodeContents(words.currentNode)
            if ([...range.getClientRects()].some((r) => r.right > left && r.top < bottom)) return true
          }
        }).length
        return [hidden && hidden + ' behind the bar', marked && 'the mark is on the words'].filter(Boolean)
      })
      if (found.length) wrong.push(name + ': ' + found)
    }
    assert.deepEqual(wrong, [])
  }
  const phone = people[2],
    windows = [[a, 844, 390], [a, 1366, 600], [a, 1366, 768], [phone, 360, 640], [phone, 844, 390], [phone, 390, 844]]
  await everyAnswer('ask', [...windows, [a, 320, 568], [phone, 320, 568]])
  for (const [i, p] of people.entries()) await p.click(`#games [data-key="pick-${i % 2}"]`)
  for (const p of people) await p.waitForFunction(() => document.querySelectorAll('.gameOption .gameWho').length === 4)
  await a.waitForTimeout(500)
  await a.screenshot({ path: shots + '/group-game-revealed.png' })
  await people[2].screenshot({ path: shots + '/group-game-phone-revealed.png' })
  const squeezed = await people[2].evaluate(() => {
    const panel = document.querySelector('#games').getBoundingClientRect(),
      next = document.querySelector('#games [data-key="next"]').getBoundingClientRect()
    const small = [...document.querySelectorAll('.tile')].filter((t) => t.checkVisibility() && Math.min(t.getBoundingClientRect().width, t.getBoundingClientRect().height) < 60).length
    return [small, next.bottom <= panel.bottom + 1, document.documentElement.scrollWidth <= innerWidth + 1]
  })
  assert.deepEqual(squeezed, [0, true, true], 'four people on a phone')
  await everyAnswer('two', windows)
  // on every phone, upright or on its side, all four faces are there, whole and beside each other
  for (const [width, height] of [[360, 640], [390, 664], [844, 390], [390, 844]]) {
    await people[2].setViewportSize({ width, height })
    await people[2].waitForTimeout(300)
    await people[2].screenshot({ path: `${shots}/group-game-${width}x${height}.png` })
    const wrong = await people[2].evaluate(() => {
      const faces = [...document.querySelectorAll('.tile')].filter((t) => t.checkVisibility()).map((t) => t.getBoundingClientRect())
      const over = faces.some((r, i) => faces.some((q, j) => i < j && r.left < q.right - 1 && q.left < r.right - 1 && r.top < q.bottom - 1 && q.top < r.bottom - 1))
      return [faces.length === 4 || faces.length + ' faces', !over || 'overlap', faces.every((r) => r.width < 3 * r.height && r.height > 55 && r.right <= innerWidth) || 'a strip'].filter((x) => x !== true)
    })
    assert.deepEqual(wrong, [], width + 'x' + height)
  }
  // the next card, and everybody picks something else
  await a.click('#games [data-key="next"]')
  for (const p of people) await p.waitForFunction(() => !document.querySelector('.gameOption .gameWho') && document.querySelector('.gameOption'))
  for (const [i, p] of people.entries()) await p.click(`#games [data-key="pick-${i}"]`)
  for (const p of people) await p.waitForFunction(() => document.querySelectorAll('.gameOption .gameWho').length === 4)
  await everyAnswer('each', windows)
  for (const p of people) await p.click('#games [data-key="minimise"]')
  await people[2].waitForSelector('#message', { state: 'visible' })
  console.log('four people play together')
  await a.locator('.peer .pin').nth(1).click({ force: true })
  await a.waitForTimeout(500)
  await a.screenshot({ path: shots + '/group-pinned.png' })
  await a.locator('.peer.stage .pin').click()
  await a.click('#hide')
  await a.waitForTimeout(500)
  await a.screenshot({ path: shots + '/group-closed.png' })
  if (await a.locator('#dockHandle:visible').count()) await a.click('#dockHandle')
  await a.click('#chat')

  // Host hands the controls to one chosen person, who can then share their screen to all.
  await a.click('#access')
  await a.getByText(/Berikan kontrol/).first().click()
  await people[1].waitForSelector('#self #access')
  await a.screenshot({ path: shots + '/group-handover.png' })
  await people[2].waitForSelector('.peer #access')
  await people[1].click('#share')
  for (const p of [a, people[2], people[3]])
    await p.waitForFunction(() => document.querySelector('#screen').videoWidth > 0)
  // A running share survives losing the controls and someone new joining.
  await a.click('#access')
  await a.getByRole('button', { name: 'Ambil kembali kontrol' }).click()
  await people[3].close()
  const late = await open(a.url())
  await inside(late)
  await late.waitForFunction(() => document.querySelector('#screen').videoWidth > 0)
  await a.waitForTimeout(1500)
  assert.ok(await people[2].locator('#screen').isVisible(), 'share stopped when someone joined')
  people[3] = late
  await late.click('#cam')
  console.log('share survives a newcomer')
  await people[1].click('#share')
  for (const p of [a, people[2], people[3]]) await p.waitForSelector('#screen[hidden]', { state: 'attached' })
  console.log('control handover and screen share reach all')

  await people[1].close()
  for (const p of [a, people[2], people[3]]) await videos(p, 2)
  await a.waitForFunction(() => document.querySelector('#people span').textContent === '3')
  await a.waitForSelector('#self #access')
  console.log('leaving frees the seat, the others stay connected')
  const again = await open(a.url())
  await inside(again)
  await again.click('#cam')
  await videos(again, 3)
  assert.deepEqual(errors, [])
  console.log('Group passed')
} finally {
  await browser.close()
}
