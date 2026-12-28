import { firefox } from 'playwright'
import assert from 'node:assert/strict'
import { named } from './named.mjs'
const browser = await firefox.launch()
const base = process.env.BASE_URL || 'http://localhost:3000'
const id = process.env.VIDEO_ID || 'M7lc1UVf-VE'
const errors = []
async function client(url) {
  const p = await named(await browser.newPage({ viewport: { width: 1300, height: 850 } }))
  p.setDefaultTimeout(25000)
  p.on('pageerror', (e) => errors.push(e))
  await p.goto(url)
  if (await p.locator('#createRoom:visible').count()) await p.click('#createRoom')
  await p.waitForSelector('.connected', { state: 'attached' })
  return p
}
const inspect = async (p) => {
  const frame = p.frames().find((f) => f.url().includes('/embed/'))
  return frame
    ?.evaluate(() => {
      const v = document.querySelector('video')
      return (
        v && {
          time: v.currentTime,
          paused: v.paused,
          muted: v.muted,
          volume: v.volume,
          width: v.videoWidth,
          frames: v.getVideoPlaybackQuality().totalVideoFrames,
        }
      )
    })
    .catch(() => null)
}
async function until(p, fn) {
  for (let n = 0; n < 50; n++) {
    const media = await inspect(p)
    if (media && fn(media)) return media
    if (await p.locator('#big:visible').count()) await p.click('#big', { timeout: 1200 }).catch(() => {})
    await p.waitForTimeout(500)
  }
  throw Error(
    JSON.stringify({ media: await inspect(p), toast: await p.locator('#toast').textContent() }),
  )
}
try {
  const a = await client(base)
  const b = await client(a.url())
  await a.click('#webPower')
  await a.click('[data-site="https://www.youtube.com/"]')
  await a.fill('#youtubeInput', 'https://www.youtube.com/watch?v=' + id)
  await a.press('#youtubeInput', 'Enter')
  const pair = [a, b]
  const first = await Promise.all(
    pair.map((p) => until(p, (v) => v.time > 2 && v.width > 0 && !v.paused)),
  )
  console.log('Playback started', first)
  await a.waitForTimeout(12000)
  const last = await Promise.all(pair.map(inspect))
  console.log('Playback after 12s', last)
  for (const [i, x] of last.entries()) {
    assert.ok(
      x.time > first[i].time + 8 &&
        x.frames > first[i].frames + 100 &&
        !x.paused &&
        !x.muted &&
        x.volume > 0,
    )
  }
  assert.ok(Math.abs(last[0].time - last[1].time) < 2)
  await a.click('#play')
  await b.waitForTimeout(750)
  assert.ok((await inspect(b)).paused)
  await a.click('#access')
  await a.getByText(/Berikan kontrol/).click()
  await b.waitForSelector('#self #access')
  await b.click('#big')
  await Promise.all(pair.map((p) => until(p, (v) => v.time > last[0].time + 1 && !v.paused)))
  assert.deepEqual(errors, [])
  console.log('Both YouTube players advanced, paused and resumed after handoff')
} finally {
  await Promise.all(
    browser.contexts().map((c, i) =>
      c
        .pages()[0]
        .screenshot({ path: '/tmp/nb-youtube-' + i + '.jpg' })
        .catch(() => {}),
    ),
  )
  await browser.close()
}
