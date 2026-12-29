// Controls for what a server does not have, or its admin switched off: crossed out, and pressing one
// says why. The page is served by server.mjs on port 3302. Its rooms run on the demo server
// (`wrangler dev`, port 8787 or DEMO_PORT), and then on server.mjs itself, where nothing may be crossed out.
// Needs nothing else running.
import { chromium, devices } from 'playwright'
import { build } from 'esbuild'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { named } from './named.mjs'

const root = new URL('..', import.meta.url).pathname
const site = 'http://localhost:3302'
const port = process.env.DEMO_PORT || '8787'
const local = 'http://127.0.0.1:' + port
const film = 'https://media.example.com/film.webm'
const temp = mkdtempSync(join(tmpdir(), 'nobars-locked-'))
const vars = join(root, '.dev.vars')
const shots = process.env.SHOTS
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
async function until(check, what, ms = 20000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await check()) return
  assert.fail('timed out: ' + what)
}
async function bundle(backend) {
  const outfile = join(temp, backend ? 'demo.js' : 'own.js')
  await build({
    entryPoints: [join(root, 'app.js')],
    outfile,
    bundle: true,
    format: 'esm',
    define: { NOBAR_BACKEND: JSON.stringify(backend), NOBAR_CLOUD: String(!!backend), NOBAR_OPEN: String(!!backend) },
  })
  return outfile
}
const children = []
function start(command, args, env) {
  const child = spawn(command, args, { cwd: root, detached: true, stdio: 'ignore', env: { ...process.env, ...env } })
  children.push(child)
}
let browser, ownsVars
async function stop() {
  await browser?.close().catch(() => {})
  for (const child of children)
    try {
      process.kill(-child.pid, 'SIGTERM')
    } catch {} // already gone
  if (ownsVars) rmSync(vars, { force: true })
  await sleep(1500) // wrangler still writes its state
  rmSync(temp, { recursive: true, force: true })
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop().then(() => process.exit(1)))

const errors = []
// `older`: the server has no shared browser and does not say whether it can search
async function open(app, url, { older, ...options } = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    bypassCSP: true, // the demo server is on plain ws:// here
    ...options,
  })
  ctx.setDefaultTimeout(15000)
  await named(ctx)
  await ctx.route('**/app.js', (route) => route.fulfill({ path: app, contentType: 'text/javascript' }))
  await ctx.route(film, (route) =>
    route.fulfill({ contentType: 'video/webm', body: readFileSync(join(root, 'tests/playback.webm')) }),
  )
  if (older)
    await ctx.addInitScript(() => {
      window.WebSocket = class extends WebSocket {
        set onmessage(handle) {
          window.receive = (m) => handle({ data: JSON.stringify(m) })
          super.onmessage = (e) => {
            if (typeof e.data !== 'string') return handle(e)
            const m = JSON.parse(e.data)
            if (m.type === 'init') {
              m.noBrowser = true
              delete m.noSearch
            }
            window.receive(m)
          }
        }
      }
    })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  if (await page.locator('#createRoom').isVisible()) await page.click('#createRoom')
  await page.waitForSelector('#status.connected', { state: 'attached' })
  return page
}
async function invitation(page) {
  await page.click('#add')
  const link = await page.inputValue('#content input')
  await page.click('#close')
  return site + '/' + new URL(link).hash
}
const controls = { browser: '#webPower', chat: '#chat', booth: '#boothOpen', share: '#share' }
// a bar really drawn over the icon, not only a class
const crossed = (page) =>
  page.evaluate(
    (controls) =>
      Object.keys(controls).filter((name) => {
        const el = document.querySelector(controls[name])
        const { content, width } = getComputedStyle(el, '::before')
        return el.checkVisibility() && content !== 'none' && parseFloat(width) > 10
      }),
    controls,
  )
const become = (page, names, what) => until(async () => String(await crossed(page)) === String(names), what)
const title = (page) => page.locator('dialog[open] h2').innerText()
async function explains(page, selector, text) {
  await page.click(selector)
  assert.equal(await title(page), text, selector)
}
const close = (page) => page.click('#close')
const shot = (page, name) => shots && page.screenshot({ path: `${shots}/locked-${name}.png` })
const noBrowser = 'Browser bersama belum ada'

try {
  assert.ok(!(await fetch(local).catch(() => null)), 'port ' + port + ' is in use')
  assert.ok(!(await fetch(site).catch(() => null)), 'port 3302 is in use')
  writeFileSync(vars, 'ADMIN_KEY=testkey\n', { flag: 'wx' }) // never overwrites somebody's own
  ownsVars = true
  start(
    'npx',
    ['--yes', 'wrangler@4', 'dev', '--port', port, '--ip', '127.0.0.1', '--persist-to', join(temp, 'state'), '--var', `WEB_ORIGIN:${site}`],
    { WRANGLER_SEND_METRICS: 'false' },
  )
  start(process.execPath, ['server.mjs'], { PORT: '3302' })
  await until(() => fetch(local).then((r) => r.status === 404, () => false), 'wrangler dev', 90000)
  await until(() => fetch(site).then((r) => r.ok, () => false), 'server.mjs')
  const admin = async (config) => {
    const res = await fetch(local + '/admin/config', {
      method: 'POST',
      headers: { Authorization: 'Bearer testkey' },
      body: JSON.stringify(config),
    })
    assert.equal(res.status, 200)
  }
  browser = await chromium.launch({
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--auto-select-tab-capture-source-by-title=Nobar'],
  })

  const demo = await bundle('ws://127.0.0.1:' + port)
  const host = await open(demo, site)
  const phone = await open(demo, await invitation(host), devices['iPhone 13'])
  const pages = [
    [host, 'desktop'],
    [phone, 'phone'],
  ]

  // ---- the shared browser
  for (const [page, name] of pages) {
    await become(page, ['browser'], 'only the globe is crossed out on the ' + name)
    await explains(page, '#webPower', noBrowser)
    await shot(page, name + '-browser-popup')
    await close(page)
    await shot(page, name + '-browser')
  }
  await host.click('#webPower')
  await host.getByRole('button', { name: 'Putar link video' }).click()
  assert.ok(await host.locator('#browse').isHidden())
  await shot(host, 'desktop-link')
  await host.keyboard.type(film) // the field has the focus
  await host.keyboard.press('Enter')
  for (const [page] of pages) await until(() => page.evaluate((film) => document.querySelector('#movie').src === film, film), 'the film arrives')
  assert.deepEqual(await crossed(host), [], 'the button closes the film')
  await host.click('#webPower')
  await host.waitForSelector('body.lounge')
  console.log('ok the globe explains, a video link is one press away, and the button still clears the stage')

  await host.click('#source')
  await host.fill('#content input', 'example.com')
  await host.press('#content input', 'Enter')
  assert.equal(await title(host), noBrowser)
  await close(host)
  // pinning somebody and letting go again shows the start page
  const noSearch = 'Cari video dan browser bersama butuh server sendiri.'
  for (const [page, name] of pages) {
    await page.evaluate(() => document.querySelector('#self .pin').click())
    await page.evaluate(() => document.querySelector('#self .pin').click())
    // nothing to press that cannot work: one line instead, and the field takes a link
    await page.locator('#search').waitFor()
    assert.equal(await page.locator('.sites button:visible').count(), 0)
    assert.equal(await page.locator('#startPage .lackNote').innerText(), noSearch)
    assert.equal(await page.getAttribute('#search', 'placeholder'), 'Tempel link YouTube, MP4, atau WebM')
    await page.fill('#search', 'kucing lucu')
    await page.press('#search', 'Enter')
    assert.equal(await title(page), noBrowser)
    await close(page)
    if (page === phone) continue // without control
    await page.click('#source')
    await shot(page, name + '-pick')
    assert.equal(await page.locator('#content .lackNote').innerText(), noSearch)
    // (the first one is the form's own)
    assert.deepEqual(await page.locator('#content button').allInnerTexts(), ['Buka', 'Bagikan tab dari perangkat ini', 'Langit Senja · Piano 2 menit'])
    await close(page)
  }
  await shot(host, 'desktop-start')
  await shot(phone, 'phone-start')
  // back from a YouTube video used to open its search
  await host.click('#source')
  await host.fill('#content input', 'https://youtu.be/aqz-KE-bpKQ')
  await host.press('#content input', 'Enter')
  await until(() => host.evaluate(() => !document.querySelector('#back').hidden), 'the YouTube video is on the stage')
  await host.evaluate(() => document.querySelector('#back').click())
  assert.equal(await title(host), 'Pilih tontonan')
  await close(host)
  await host.fill('#search', film)
  await host.press('#search', 'Enter')
  await until(() => phone.evaluate((film) => document.querySelector('#movie').src === film, film), 'a link on the start page plays')
  await host.click('#webPower')
  await until(() => phone.evaluate(() => !document.querySelector('#startPage').hidden), 'the film is gone on the phone')
  await phone.click('#webPower') // its own start page
  assert.ok(await host.locator('#web').isHidden())
  console.log('ok every other way into the shared browser gives the same answer, also without control')

  // ---- the admin's switches, while the room is open
  await host.click('#share')
  await until(() => phone.evaluate(() => document.querySelector('#screen').videoWidth > 0), 'the shared screen arrives')
  await admin({ chat: false, booth: false, share: false })
  await phone.waitForSelector('#screen[hidden]', { state: 'attached' })
  // a phone has no screen share to switch off
  const shares = await phone.locator('#share').isVisible()
  await become(host, ['browser', 'chat', 'booth', 'share'], 'all are crossed out on the desktop')
  await become(phone, ['browser', 'chat', 'booth', ...(shares ? ['share'] : [])], 'all are crossed out on the phone')
  for (const [page, name] of pages) {
    await shot(page, name + '-all')
    await explains(page, '#boothOpen', 'Photo booth sedang dimatikan')
    await close(page)
    assert.ok(await page.locator('#booth').isHidden())
    if (page === host || shares) {
      await explains(page, '#share', 'Berbagi layar sedang dimatikan')
      await close(page)
    }
    for (const spot of ['#message', '#composer .primary']) {
      const box = await page.locator(spot).boundingBox()
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      assert.equal(await title(page), 'Chat sedang dimatikan', spot)
      await close(page)
    }
    // the room's name and its people stay reachable
    await page.click('#hide')
    await explains(page, '#chat', 'Chat sedang dimatikan')
    await shot(page, name + '-chat-popup')
    await page.getByRole('button', { name: 'Buka panel ruang' }).click()
    assert.ok(await page.locator('#people').isVisible())
  }
  await host.click('#source')
  await shot(host, 'desktop-source')
  await explains(host, '#tab', 'Berbagi layar sedang dimatikan')
  await admin({ share: true })
  await host.waitForSelector('dialog:not([open])', { state: 'attached' })
  await become(host, ['browser', 'chat', 'booth'], 'screen share is back, and its explanation is gone')
  await admin({ chat: true, booth: true })
  for (const [page, name] of pages) await become(page, ['browser'], 'everything is back on the ' + name)
  await phone.fill('#message', 'nyala lagi')
  await phone.press('#message', 'Enter')
  await host.locator('#messages .msg', { hasText: 'nyala lagi' }).waitFor()
  await host.click('#boothOpen')
  await host.locator('#booth').waitFor()
  console.log('ok chat, photo booth and screen share are crossed out, explained and back, live')

  // ---- no shared browser, but YouTube search: also what a server that sends no flag looks like
  const older = await open(await bundle(''), site, { older: true, ...devices['iPhone 13'] })
  await become(older, ['browser'], 'the globe is crossed out')
  await older.evaluate(() => document.querySelector('#self .pin').click())
  await older.evaluate(() => document.querySelector('#self .pin').click())
  assert.deepEqual((await older.locator('.sites button:visible').allInnerTexts()).map((t) => t.trim()), ['YouTube'])
  assert.equal(await older.locator('#startPage .lackNote').innerText(), 'Browser bersama butuh server sendiri.')
  await shot(older, 'phone-search')
  await older.click('[data-site*=youtube]')
  assert.ok(await older.locator('#youtubeInput').isVisible())
  assert.equal(await older.locator('#browseYoutube').count(), 0)
  await shot(older, 'phone-youtube')
  // no answer found: no way out through the browser that is not there
  await older.evaluate(() => window.receive({ type: 'ytresults', q: '', items: [] }))
  await older.getByText('Tidak ada hasil.').waitFor()
  assert.equal(await older.locator('.browseSearch').count(), 0)
  await close(older)
  await older.click('#source')
  assert.ok(await older.locator('#searchYoutube').isVisible())
  assert.equal(await older.locator('#browse').count(), 0)
  await close(older)
  console.log('ok search stays on a server that has it, or does not say')

  // ---- a server of your own
  const own = await open(await bundle(''), site)
  assert.deepEqual(await crossed(own), [])
  await own.click('#webPower')
  assert.equal(await own.getAttribute('#search', 'placeholder'), 'Cari di Bing atau masukkan alamat situs')
  assert.equal(await own.getAttribute('#webPower', 'title'), 'Tutup browser')
  await own.click('#source')
  assert.ok(await own.locator('#browse').isVisible())
  assert.ok(await own.locator('#searchYoutube').isVisible())
  assert.equal(await own.locator('.lackNote').count(), 0)
  assert.match(await own.locator('#content').innerText(), /Situs lain terbuka di browser bersama/)
  await close(own)
  await own.click('#chat')
  assert.ok(await own.locator('aside').isHidden())
  await own.click('#boothOpen')
  await own.locator('#booth').waitFor()
  console.log('ok nothing is crossed out on a server of your own')
  assert.deepEqual(errors, [])
} finally {
  await stop()
}
