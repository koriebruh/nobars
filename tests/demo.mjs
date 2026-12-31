// The hosted site (nobars.jamalkya.lol) with the free demo server, both run locally: the frontend is
// served from public/ with the headers of vercel.json, the server is `wrangler dev` on port 8787 (DEMO_PORT).
// Needs nothing else running. Not covered: Cloudflare's own network and connect-src for the socket,
// which Playwright replaces before the page's policy is asked.
import { chromium, devices } from 'playwright'
import { build } from 'esbuild'
import WebSocket from 'ws'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { named } from './named.mjs'

const root = new URL('..', import.meta.url).pathname
const site = 'https://nobars.jamalkya.lol'
const port = process.env.DEMO_PORT || '8787'
const local = 'http://127.0.0.1:' + port
const film = 'https://media.example.com/film.webm'
const temp = mkdtempSync(join(tmpdir(), 'nobars-demo-'))
const shots = process.env.SHOTS
const step = (text) => console.log('ok', text)
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
// polls from here: waitForFunction needs eval, which the site's policy forbids
async function until(check, what, ms = 20000) {
  const end = Date.now() + ms
  let last
  do {
    if ((last = await check())) return last
    await sleep(150)
  } while (Date.now() < end)
  assert.fail('timed out: ' + what)
}

await build({
  entryPoints: [join(root, 'app.js')],
  outfile: join(temp, 'app.js'),
  bundle: true,
  format: 'esm',
  minify: true,
  define: { NOBAR_BACKEND: '"wss://demo.invalid"', NOBAR_CLOUD: 'true', NOBAR_OPEN: 'true' },
})

let wrangler, browser
const vars = join(root, '.dev.vars')
async function startServer() {
  assert.ok(!(await fetch(local).catch(() => null)), 'port ' + port + ' is in use')
  writeFileSync(vars, 'ADMIN_KEY=testkey\nRELAY_KEY=relaykey\n', { flag: 'wx' }) // never overwrites somebody's own
  // its own state, so earlier rooms, limits and settings do not leak in
  wrangler = spawn(
    'npx',
    ['--yes', 'wrangler@4', 'dev', '--port', port, '--ip', '127.0.0.1', '--persist-to', join(temp, 'state')],
    { cwd: root, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } },
  )
  let log = ''
  for (const out of [wrangler.stdout, wrangler.stderr]) out.on('data', (d) => (log += d))
  await until(() => {
    assert.equal(wrangler.exitCode, null, log)
    return fetch(local).then((r) => r.status === 404, () => false)
  }, 'wrangler dev', 90000).catch((e) => assert.fail(e.message + '\n' + log))
}
async function stopServer() {
  if (wrangler) {
    const gone = wrangler.exitCode === null && new Promise((done) => wrangler.once('exit', done))
    try {
      process.kill(-wrangler.pid, 'SIGTERM')
      await Promise.race([gone, sleep(5000)])
      process.kill(-wrangler.pid, 'SIGKILL')
    } catch {} // already gone
    rmSync(vars, { force: true })
  }
}
async function stop() {
  await browser?.close().catch(() => {})
  relay.close()
  relay.closeAllConnections()
  await stopServer()
  rmSync(temp, { recursive: true, force: true })
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop().then(() => process.exit(1)))

const errors = []
const hosting = JSON.parse(readFileSync(join(root, 'vercel.json')))
const headers = Object.fromEntries(
  hosting.headers[0].headers.map((h) => [h.key, h.value]),
)
const types = { '.webm': 'video/webm', '.m4a': 'audio/mp4' }
function media(route, path, extra) {
  const data = readFileSync(path),
    range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || '')
  const from = range ? +range[1] : 0,
    to = range?.[2] ? Math.min(+range[2], data.length - 1) : data.length - 1
  return route.fulfill({
    status: range ? 206 : 200,
    headers: {
      ...extra,
      'Content-Type': types[extname(path)],
      'Accept-Ranges': 'bytes',
      ...(range && { 'Content-Range': `bytes ${from}-${to}/${data.length}` }),
    },
    body: data.subarray(from, to + 1),
  })
}
// api/room.js as Vercel runs it, for a visitor whose internet blocks the room server's own address
process.env.NOBAR_WS_ORIGIN = local.replace('http', 'ws')
process.env.RELAY_KEY = 'relaykey'
const { default: relay } = await import('../api/room.js')
await new Promise((done) => relay.listen(0, '127.0.0.1', done))
const detour = 'ws://127.0.0.1:' + relay.address().port + '/api/room'
let detours = 0
async function context({ blocked, ...options } = {}) {
  const ctx = await named(await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true, ...options }))
  ctx.setDefaultTimeout(20000)
  await ctx.exposeBinding('reportCsp', (_, text) => errors.push('CSP ' + text))
  await ctx.addInitScript(() => {
    if (window === top)
      addEventListener('securitypolicyviolation', (e) =>
        window.reportCsp(`${e.effectiveDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`),
      )
  })
  await ctx.route(site + '/**', (route) => {
    const asked = new URL(route.request().url()).pathname
    const path = hosting.rewrites.find((r) => r.source === asked)?.destination || asked
    const file = path === '/app.js' ? join(temp, 'app.js') : join(root, 'public', path === '/' ? 'index.html' : path)
    if (!existsSync(file)) return route.fulfill({ status: 404, headers })
    return types[extname(file)] ? media(route, file, headers) : route.fulfill({ path: file, headers })
  })
  await ctx.route(film, (route) => media(route, join(root, 'tests/playback.webm')))
  await ctx.route('https://nobars.koriebruh.workers.dev/**', async (route) => {
    const request = route.request(),
      url = new URL(request.url())
    const { authorization = '', 'content-type': type = 'text/plain' } = request.headers()
    const res = await fetch(local + url.pathname, {
      method: request.method(),
      headers: { Authorization: authorization, 'Content-Type': type, Origin: site },
      body: request.postData() ?? undefined,
    })
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() })
  })
  await ctx.routeWebSocket(/^wss:\/\/(demo\.invalid|nobars\.jamalkya\.lol)\//, (page) => {
    const around = page.url().startsWith('wss://nobars.')
    if (around) detours++
    else if (blocked === 'refused') return page.close()
    else if (blocked) return // never an answer
    const up = around
      ? new WebSocket(detour, { origin: site, headers: { Host: new URL(site).host, 'X-Real-IP': '203.0.113.7' } })
      : new WebSocket(local.replace('http', 'ws') + new URL(page.url()).pathname, { origin: site })
    const early = []
    page.onMessage((m) => (up.readyState === 1 ? up.send(m) : early.push(m)))
    page.onClose(() => up.close())
    up.on('open', () => early.splice(0).forEach((m) => up.send(m)))
    up.on('message', (data, binary) => page.send(binary ? data : data.toString()))
    up.on('error', () => {})
    up.on('close', (code) => {
      // 1005 and 1006 mean "no code": they cannot be sent on
      page.close(code === 1000 || code >= 3000 ? { code } : {}).catch(() => {})
    })
  })
  return ctx
}
async function open(ctx, url) {
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push('page error ' + e.message))
  page.on('dialog', (d) => d.accept())
  await page.goto(url)
  return page
}
const connected = (page) => page.waitForSelector('#status.connected', { state: 'attached' })
const peers = (page) => page.locator('.tile.peer').count()
const press = (page, name) => page.getByRole('button', { name, exact: true }).click()
const says = (page, text) => page.getByText(text).first().waitFor()
const sees = (page) =>
  until(
    () =>
      page.evaluate(async () => {
        const v = document.querySelector('.peer video')
        if (!v?.videoWidth || v.paused || v.hidden) return false
        const before = v.currentTime
        await new Promise((r) => setTimeout(r, 400))
        return v.currentTime > before
      }),
    'the friend’s camera plays',
    30000,
  )
// loudest sample received from the friend
const hears = (page) =>
  until(
    () =>
      page.evaluate(async () => {
        const voice = document.querySelector('.peer .voice')
        if (!voice?.srcObject || voice.paused || voice.muted) return false
        const audio = new AudioContext(),
          analyser = audio.createAnalyser(),
          data = new Float32Array(analyser.fftSize)
        await audio.resume()
        audio.createMediaStreamSource(voice.srcObject).connect(analyser)
        let peak = 0
        for (let i = 0; i < 40; i++) {
          await new Promise((r) => setTimeout(r, 50))
          analyser.getFloatTimeDomainData(data)
          for (const v of data) peak = Math.max(peak, Math.abs(v))
        }
        await audio.close()
        return peak > 0.01
      }),
    'the friend’s voice arrives',
    30000,
  )
async function pickSource(page, value) {
  await page.click('#source')
  await page.fill('#content input', value)
  await press(page, 'Buka')
}
const movie = (page) =>
  page.evaluate(() => {
    const v = document.querySelector('#movie')
    return { at: v.currentTime, paused: v.paused, src: v.src, error: v.error?.message }
  })
async function raw(message, origin = site) {
  const ws = new WebSocket(local.replace('http', 'ws') + '/room', { origin })
  return new Promise((done) => {
    ws.on('open', () => ws.send(JSON.stringify(message)))
    ws.on('unexpected-response', (_, res) => (done(res.statusCode), ws.terminate()))
    ws.on('close', done)
    ws.on('error', () => {})
    ws.on('message', () => (done('joined'), ws.close()))
  })
}

try {
  await startServer()
  browser = await chromium.launch({
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      // a tab of this browser, never the owner's desktop
      '--auto-select-tab-capture-source-by-title=Nobar',
    ],
  })

  // Playwright answers preflights itself, so the server's own answers are checked here
  const preflight = await fetch(local + '/admin/state', { method: 'OPTIONS' })
  assert.equal(preflight.status, 204)
  assert.match(preflight.headers.get('access-control-allow-headers'), /authorization/i)
  const refused = await fetch(local + '/admin/state')
  assert.equal(refused.status, 401)
  for (const res of [preflight, refused]) assert.equal(res.headers.get('access-control-allow-origin'), site)
  assert.equal(await raw({}, 'https://evil.example'), 404)
  const missing = await fetch(local + '/nope')
  assert.equal(missing.status, 404)
  assert.match(missing.headers.get('content-type'), /text\/html/)
  step('the server answers this site only, and the admin API needs the key')

  // ---- lobby and invitation
  const hostCtx = await context()
  let host = await open(hostCtx, site)
  await host.locator('#createRoom').waitFor()
  await host.locator('#demoNote').waitFor()
  await host.click('#createRoom')
  await connected(host)
  await host.click('#add')
  const invitation = await host.inputValue('#content input')
  assert.match(invitation, /^https:\/\/nobars\.jamalkya\.lol\/#[a-f0-9]{32}$/)
  await host.click('#close')
  const phoneCtx = await context(devices['iPhone 13'])
  const phone = await open(phoneCtx, invitation)
  await connected(phone)
  await until(async () => (await peers(host)) === 1 && (await peers(phone)) === 1, 'both see each other')
  step('anybody can create a room, and a phone joins from the invite link')

  assert.equal(detours, 0, 'the second way is only for those who need it')
  for (const blocked of ['refused', 'silent']) {
    const phone = await context({ ...devices['Pixel 7'], blocked }),
      start = Date.now()
    const page = await open(phone, invitation)
    // back from another app while the first try hangs: one new connection, not two
    if (blocked === 'silent') await sleep(1000).then(() => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange'))))
    await page.waitForSelector('.tile.peer', { timeout: 15000 })
    console.log(`   ${blocked}: in the room after ${Date.now() - start} ms`)
    await page.fill('#message', 'lewat jalan lain ' + blocked)
    await page.press('#message', 'Enter')
    await says(host, 'lewat jalan lain ' + blocked)
    assert.equal(await page.locator('#offline').isVisible(), false)
    if (blocked === 'silent') await sleep(9000) // the server drops a connection that says nothing after 8 s
    assert.equal(await peers(page), 2)
    assert.equal(detours, blocked === 'silent' ? 2 : 1)
    await phone.close()
    await until(async () => (await peers(host)) === 1, 'the phone is gone again')
  }
  assert.ok(detours >= 2)
  // only this site may use it, and a room that does not exist is refused with the same code
  for (const [origin, room, expected] of [['https://evil.example', 'a'.repeat(32), 1006], [site, 'b'.repeat(32), 4005]]) {
    const socket = new WebSocket(detour, { origin, headers: { Host: new URL(site).host } })
    socket.on('error', () => {})
    socket.on('open', () => socket.send(JSON.stringify({ type: 'auth', room, token: 'c'.repeat(32) })))
    assert.equal(await new Promise((done) => socket.on('close', done)), expected)
  }
  step('a phone whose internet blocks the room server gets in by the second way')

  // ---- calls and chat
  for (const [page, act] of [[host, 'click'], [phone, 'tap']])
    for (const id of ['#cam', '#mic']) await page[act](id)
  for (const page of [host, phone]) await sees(page)
  for (const page of [host, phone]) await hears(page)
  step('camera and sound arrive both ways')

  if (await phone.evaluate(() => document.body.classList.contains('closed'))) await phone.tap('#chat')
  for (const [from, to, text] of [[host, phone, 'halo dari laptop'], [phone, host, 'halo <b>dari</b> hp']]) {
    await from.fill('#message', text)
    await from.press('#message', 'Enter')
    await to.locator('#messages .msg', { hasText: text }).waitFor()
  }
  if (shots) await phone.screenshot({ path: shots + '/demo-phone.png' })
  step('chat both ways')

  await phone.locator('.peer .affectionButton').tap()
  await phone.locator('#deviceMenu .affectionRow').getByRole('button', { name: 'Peluk' }).tap()
  await host.locator('.affection p', { hasText: 'peluk kamu' }).waitFor()
  step('a hug crosses the friend’s screen')

  // ---- what this server cannot do has to say so
  await host.click('#webPower')
  await says(host, 'Browser bersama belum ada')
  assert.ok(await host.locator('#web').isHidden())
  step('the shared browser explains that it needs another server')

  await press(host, 'Putar link video')
  assert.equal(await host.locator('#content .lackNote').innerText(), 'Cari video dan browser bersama butuh server sendiri.')
  assert.equal(await host.getByRole('button', { name: 'Cari di YouTube' }).count(), 0)
  await host.click('#close')
  step('YouTube search is not offered, and says it needs another server')

  // ---- watching together
  await pickSource(host, film)
  await until(async () => (await movie(phone)).src === film, 'the link reaches the phone')
  await host.click('#big')
  await until(async () => (await movie(host)).at > 2 && (await movie(phone)).at > 2, 'the film plays on both')
  await sleep(1500)
  const [a, b] = await Promise.all([movie(host), movie(phone)])
  assert.ok(!a.paused && !b.paused && a.at > 3 && b.at > 3, `stopped: ${JSON.stringify([a, b])}`)
  assert.ok(Math.abs(a.at - b.at) < 1, `out of step: ${a.at} and ${b.at}`)
  // ---- a game beside it: this server plays by the same rules, and the film goes on
  const game = (page, key) => page.locator(`#games [data-key="${key}"]`)
  await host.click('#gameOpen')
  const before = (await movie(host)).at
  await game(host, 'start-choose').click()
  await game(phone, 'join').tap()
  await game(host, 'pick-0').click()
  await phone.locator('.gameAsk', { hasText: 'Kamu pilih mana?' }).waitFor()
  assert.equal(await phone.locator('.gameOption .gameWho').count(), 0)
  await game(phone, 'pick-0').tap()
  for (const page of [host, phone]) await page.getByText('Sama!').first().waitFor()
  await until(async () => (await movie(host)).at > before + 0.5 && !(await movie(phone)).paused, 'the film goes on during a game')
  if (shots) await phone.screenshot({ path: shots + '/demo-game-phone.png' })
  await game(host, 'next').click()
  await game(host, 'pick-0').click()
  await game(host, 'quit').click()
  for (const page of [host, phone]) await page.locator('.gameScore', { hasText: '1/1 jawaban sama' }).waitFor()
  await host.click('#gameOpen')
  await phone.tap('#gameOpen')
  step('a game runs on this server while the film plays')

  await host.hover('#player')
  await host.click('#play')
  await until(async () => (await movie(host)).paused && (await movie(phone)).paused, 'pause reaches both')
  step(`a pasted video plays in step (${a.at.toFixed(2)} and ${b.at.toFixed(2)} s) and pauses on both`)

  await host.click('#gameOpen')
  await game(host, 'other').click()
  await game(host, 'start-draw').click()
  await phone.tap('#gameOpen')
  await game(phone, 'join').tap()
  await game(host, 'pick-0').click()
  await phone.locator('.guessing .gameBoard').waitFor()
  const word = (await host.locator('.gameAsk', { hasText: 'Gambar: ' }).textContent()).replace('Gambar: ', '')
  const paper = await host.locator('.gameBoard').boundingBox()
  await host.mouse.move(paper.x + 40, paper.y + 40)
  await host.mouse.down()
  await host.mouse.move(paper.x + 150, paper.y + 120, { steps: 10 })
  await host.mouse.up()
  await until(
    () => phone.evaluate(() => document.querySelector('.gameBoard').getContext('2d').getImageData(0, 0, 1000, 750).data.some((v, i) => i % 4 === 0 && v < 100)),
    'the drawing reaches the phone',
  )
  await phone.fill('.gameGuess input', word)
  await phone.press('.gameGuess input', 'Enter')
  for (const page of [host, phone]) await page.getByText('Jawabannya: ' + word).waitFor()
  await game(host, 'quit').click()
  for (const page of [host, phone]) await page.locator('.gameGallery li').waitFor()
  await host.click('#gameOpen')
  await phone.tap('#gameOpen')
  step('a drawing travels through this server, and is guessed')

  await host.click('#source')
  await host.click('#demo')
  await until(async () => (await movie(phone)).src.endsWith('/night.m4a'), 'the demo reaches the phone')
  await host.click('#big')
  await phone.waitForSelector('#player.playing.demo')
  if (await host.evaluate(() => !!document.createElement('video').canPlayType('audio/mp4; codecs="mp4a.40.2"'))) {
    await until(async () => (await movie(host)).at > 1 && (await movie(phone)).at > 1, 'the demo plays on both')
    step('the demo plays on both')
  } else step('the demo starts on both (this Chromium has no AAC, so its sound was not checked)')

  await pickSource(host, 'https://youtu.be/aqz-KE-bpKQ')
  for (const page of [host, phone]) await page.waitForSelector('iframe#youtube[src*="aqz-KE-bpKQ"]', { state: 'attached' })
  await host.click('#webPower') // clears the stage again
  await phone.waitForSelector('body.lounge')
  step('a YouTube link opens its player on both')

  // ---- screen share
  await host.click('#share')
  await until(
    () => phone.evaluate(() => document.querySelector('#screen').videoWidth > 0 && document.querySelector('#screen').currentTime > 1),
    'the shared screen plays on the phone',
  )
  await host.click('#share')
  await phone.waitForSelector('#screen[hidden]', { state: 'attached' })
  step('screen share arrives and stops')

  // ---- photo booth
  await host.click('#boothOpen')
  await host.getByRole('tab', { name: 'Bingkai' }).click()
  await host.locator('#booth .boothCounts').getByRole('button', { name: '3 foto' }).click()
  await host.locator('#booth .boothThemes').getByRole('button', { name: 'Love', exact: true }).click()
  await host.click('#booth [data-do=start]')
  const next = '#booth [data-do=next]'
  for (let n = 1; n <= 3; n++) {
    for (const page of [host, phone])
      await until(
        () =>
          page.evaluate(
            (n) =>
              document.querySelector('#booth [data-do=next]').offsetParent &&
              document.querySelector('.boothStep').textContent.startsWith('Foto ' + n + ' '),
            n,
          ),
        'photo ' + n,
      )
    if (n < 3) await host.click(next)
  }
  for (const [page, act] of [[host, 'click'], [phone, 'tap']]) {
    await page[act](next)
    await page.locator('#booth [data-do=save]').waitFor()
    const [download] = await Promise.all([page.waitForEvent('download'), page[act]('#booth [data-do=save]')])
    const png = readFileSync(await download.path())
    assert.match(download.suggestedFilename(), /\.png$/)
    // the fake camera is green, a box without a camera is lilac: the share of green in each box
    const card = await page.evaluate(async (data) => {
      const { width, height, slots } = (await (await fetch('booth/layout.json')).json())['love-3']
      const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]))
      const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')
      ctx.drawImage(image, 0, 0)
      return {
        size: [image.width, image.height],
        wanted: [width, height],
        green: slots.map((s) => {
          let green = 0,
            all = 0
          for (let x = 0.2; x < 0.8; x += 0.05)
            for (let y = 0.2; y < 0.8; y += 0.05)
            {
              const [r, g, b] = ctx.getImageData(s.x + s.w * x, s.y + s.h * y, 1, 1).data
              all++
              if (g > r + 40 && g > b + 40) green++
            }
          return green / all
        }),
      }
    }, png.toString('base64'))
    if (shots) writeFileSync(`${shots}/demo-booth-${act}.png`, png)
    assert.deepEqual(card.size, card.wanted)
    assert.ok(card.green.every((part) => part > 0.6), 'photo box without a camera: ' + card.green)
    await page[act]('#booth .boothCard > [data-do=close]')
    if (await page.locator('#booth').isVisible()) await page[act]('#booth .boothCard > [data-do=close]')
  }
  step('photo booth: both download a card with three photos')

  // ---- reload and a second tab
  await host.reload()
  await connected(host)
  await until(async () => (await peers(host)) === 1 && (await peers(phone)) === 1, 'one friend each after a reload')
  await sees(host) // the phone's camera kept running
  const newer = await open(hostCtx, invitation)
  await says(host, 'Ruang ini sekarang dibuka di tab lain')
  await connected(newer)
  await sleep(2500)
  assert.equal(await peers(phone), 1)
  await host.close()
  host = newer
  await sees(host)
  step('a reload and a second tab keep one seat, and the friend’s camera comes back')

  // ---- kick
  await host.locator('.peer .expand').click()
  await press(host, 'Keluarkan dari ruang')
  await press(host, 'Keluarkan')
  await says(phone, 'Kamu dikeluarkan dari ruang oleh host')
  await until(async () => !(await peers(host)), 'the kicked friend disappears')
  await phone.getByRole('button', { name: 'Gabung lagi' }).tap()
  await says(phone, 'Kamu dikeluarkan dari ruang oleh host')
  await phoneCtx.close()
  step('a kicked friend is out, disappears, and cannot come back')

  // ---- admin page
  const admin = await open(await context(), site + '/admin')
  const signIn = async (key) => {
    await admin.fill('#key', key)
    await press(admin, 'Masuk')
  }
  const people = () => admin.locator('.person').count()
  await signIn('wrong')
  await says(admin, 'Kunci admin salah')
  assert.ok(await admin.locator('main').isHidden())
  // guessing must not lock the owner out
  for (let i = 0; i < 12; i++)
    assert.equal((await fetch(local + '/admin/state', { headers: { Authorization: 'Bearer no' + i } })).status, 401)
  await signIn('testkey')
  await admin.locator('.room').waitFor()
  assert.equal(await people(), 1)
  assert.match(await admin.locator('.person').innerText(), /Host/)
  step('admin: a wrong key is refused, the right one lists the room')

  // ---- a full room, and the admin on top of it
  assert.equal(await admin.getAttribute('#maxUsers', 'max'), '4')
  const small = await open(await context(devices['iPhone 13']), invitation)
  const third = await open(await context(), invitation)
  const pretender = await context()
  await pretender.addInitScript(() => (localStorage.nobarName = '🛡️ Admin palsu'))
  const fourth = await open(pretender, invitation)
  const all = [host, small, third, fourth]
  for (const page of all) await connected(page)
  for (const page of all) await until(async () => (await peers(page)) === 3, 'four people')
  await sleep(500)
  const names = (page) => page.locator('.peer .tag span').allTextContents()
  assert.ok(!(await names(host)).some((name) => /admin/i.test(name)), 'somebody passes for the admin')
  const fifth = await open(await context(), invitation)
  await says(fifth, 'Ruang sudah penuh')
  await fifth.context().close()
  step('four people fit, a fifth is refused, and nobody can be called Admin')

  await admin.reload()
  const [boss] = await Promise.all([admin.waitForEvent('popup'), press(admin, 'Masuk ruang').then(() => press(admin, 'Ya, masuk'))])
  boss.on('pageerror', (e) => errors.push('page error ' + e.message))
  await connected(boss)
  all.push(boss)
  assert.equal(await boss.evaluate(() => sessionStorage.adminKey), undefined, 'the admin key went to the room tab')
  assert.ok(await admin.locator('#login').isHidden(), 'the login form stays after signing in')
  for (const page of all) await until(async () => (await peers(page)) === 4, 'the admin joins the full room')
  for (const page of all.slice(0, 4)) assert.ok((await names(page)).includes('🛡 Admin'), 'the admin is not shown as such')
  assert.ok(!/key|testkey/.test(boss.url()), boss.url())
  for (const page of all) await page.evaluate(() => document.querySelector('#cam').click())
  const pictures = (page) =>
    page.evaluate(() => [...document.querySelectorAll('.peer video')].filter((v) => v.videoWidth && v.currentTime > 0.5).length)
  for (const [i, page] of all.entries())
    await until(async () => (await pictures(page)) === 4, `person ${i + 1} sees four cameras`, 45000)
  step('the admin joins a full room, everybody sees "Admin", and all five cameras work')

  const crowded = []
  async function layout(page, name) {
    await sleep(700)
    if (shots) await page.screenshot({ path: `${shots}/demo-five-${name}.png` })
    const bad = await page.evaluate(() => {
      const out = [],
        shown = [...document.querySelectorAll('.tile, #player, aside, footer')]
          .filter((el) => el.checkVisibility({ visibilityProperty: true }))
          .map((el) => [el.id || el.tagName, el.getBoundingClientRect(), el])
          .filter(([, r]) => r.width > 1 && r.height > 1)
      if (document.documentElement.scrollWidth > innerWidth + 1) out.push('horizontal scroll')
      const tiles = shown.filter(([, , el]) => el.matches('.tile'))
      if (tiles.length !== 5) out.push(tiles.length + ' of 5 people shown')
      for (const [id, r] of tiles) {
        if (r.height < 60 || r.width < 60) out.push(`${id} is only ${Math.round(r.width)}x${Math.round(r.height)}`)
        if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1)
          out.push(`${id} off screen (${[r.left, r.top, r.right, r.bottom].map(Math.round)})`)
      }
      const box = document.querySelector('#message').getBoundingClientRect()
      const chat = shown.find(([, , el]) => el.matches('aside'))?.[1]
      if (chat && (box.height < 10 || box.bottom > chat.bottom + 1 || box.top < chat.top)) out.push('no room to type in the chat')
      for (const [i, [a, ra]] of shown.entries())
        for (const [b, rb, el] of shown.slice(i + 1)) {
          if (el.matches('footer') && getComputedStyle(el).position === 'fixed') continue
          if (Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left) > 2 && Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top) > 2)
            out.push(a + ' overlaps ' + b)
        }
      return out
    })
    console.log('  layout', name.padEnd(24), bad.join('; ') || 'fine')
    crowded.push(...bad.map((text) => name + ': ' + text))
  }
  const views = async (state) => {
    for (const [page, device] of [[host, 'desktop'], [small, 'phone']]) {
      await layout(page, `${device}-${state}`)
      await page.evaluate(() => document.querySelector('#hide').click())
      await layout(page, `${device}-${state}-no-chat`)
      await page.evaluate(() => document.querySelector('#chat').click())
    }
  }
  await views('lounge')
  await pickSource(host, film)
  await until(async () => (await movie(small)).src === film, 'the film reaches the phone')
  await views('video')
  // clear the stage again
  await host.evaluate(() => document.querySelector('#webPower').click())
  await host.waitForSelector('body.lounge')
  for (const page of all.slice(1)) await (page === boss ? page.close() : page.context().close())
  await until(async () => !(await peers(host)), 'everybody left')
  step('five people were laid out on desktop and phone')

  // bare sockets, so that no page says goodbye: one is cut off, one is closed by the server
  for (const [how, end, code] of [
    ['loses the connection', (ws) => ws.terminate(), 1006],
    ['is closed by the server for sending too much', (ws) => ws.send('x'.repeat(64001)), 4008],
  ]) {
    const ws = new WebSocket(local.replace('http', 'ws') + '/room', { origin: site })
    const closed = new Promise((done) => ws.on('close', done))
    ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', room: invitation.split('#')[1], token: 'b'.repeat(32) })))
    await until(async () => (await peers(host)) === 1, 'the next friend joins')
    await admin.reload()
    await until(async () => (await people()) === 2, 'the admin sees two people')
    end(ws)
    assert.equal(await closed, code)
    await until(async () => !(await peers(host)), 'they disappear for the host')
    await admin.reload()
    await until(async () => (await people()) === 1, 'they disappear for the admin')
    step(`somebody who ${how} disappears for the host and the admin`)
  }

  const guest = await open(await context(), invitation)
  await connected(guest)
  await guest.click('#cam')
  await until(async () => (await peers(host)) === 1, 'a new friend joins')
  await until(async () => {
    await admin.reload()
    await admin.locator('.person').first().waitFor()
    return /kamera/.test(await admin.locator('.person').last().innerText())
  }, 'the admin sees who has a camera on')
  await admin.locator('.person', { hasNotText: 'Host' }).getByRole('button', { name: 'Keluarkan' }).click()
  await press(admin, 'Ya, keluarkan')
  await says(guest, 'Dikeluarkan oleh admin')
  await until(async () => !(await peers(host)), 'a removed friend disappears for the host')
  await until(async () => (await people()) === 1, 'a removed friend disappears for the admin')
  await press(guest, 'Gabung lagi')
  await guest.locator('dialog[open]').waitFor()
  const back = await guest.locator('dialog h2').innerText()
  assert.match(back, /dikeluarkan/i)
  assert.equal(await peers(host), 0)
  step(`admin removes one person: gone for host and admin, and kept out ("${back}")`)

  await press(admin, 'Tutup ruang')
  await press(admin, 'Ya, tutup')
  await says(host, 'Dikeluarkan oleh admin')
  await says(admin, 'Belum ada ruang.')
  await press(host, 'Gabung lagi')
  await says(host, 'Link sudah kedaluwarsa atau ruang belum dibuat')
  const key = invitation.split('#')[1]
  assert.equal(await raw({ type: 'auth', room: key, create: true, token: 'a'.repeat(32) }), 4013)
  step('admin closes the room, and its link cannot open it again')

  // ---- settings
  const server = async (path, body) => {
    const res = await fetch(local + '/admin/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer testkey' },
      body: body && JSON.stringify(body),
    })
    return { status: res.status, ...(await res.json()) }
  }
  const save = async (values) => {
    for (const [id, value] of Object.entries(values))
      if (typeof value === 'boolean') await admin.setChecked('#' + id, value)
      else await admin.fill('#' + id, String(value))
    await press(admin, 'Simpan')
    await says(admin, 'Tersimpan dan langsung berlaku.')
  }
  const { config: original, journal } = await server('state')
  assert.ok(journal.some((l) => l.what === 'in' && l.code === key.slice(0, 4).toUpperCase() && l.here === 2), 'joins are not in the journal')
  assert.ok(!JSON.stringify(journal).includes(key), 'the journal gives a room link away')
  await admin.click('#journal summary')
  await says(admin, key.slice(0, 4).toUpperCase() + ' · ')
  step('the admin sees who came and went, without names or links')
  for (const bad of [
    { maxUsers: 5 },
    { maxRooms: 0 },
    { messagesPerDay: 1_000_001 },
    { connectionsPerDay: 10_001 },
    { connectionsPerAddress: '600' },
    { roomsPerAddress: 1.5 },
    { messagesPerAddress: null },
    { chat: 'no' },
    { open: false, maxUsers: 99 },
    'text',
  ])
    assert.equal((await server('config', bad)).status, 400, JSON.stringify(bad))
  assert.deepEqual((await server('state')).config, original)
  await admin.fill('#maxRooms', '51')
  await press(admin, 'Simpan')
  assert.ok(!(await admin.evaluate(() => document.querySelector('#config').checkValidity())))
  assert.equal(await admin.locator('#saved').innerText(), '1 perubahan belum disimpan')
  assert.deepEqual((await server('state')).config, original)
  await press(admin, 'Batalkan')
  assert.equal(await admin.inputValue('#maxRooms'), '20')
  assert.ok(await admin.locator('#saveBar').isHidden())
  await admin.route('**/admin/config', (route) => route.abort())
  await admin.fill('#maxRooms', '30')
  await press(admin, 'Simpan')
  await says(admin, 'Gagal menyimpan.')
  const again = admin.waitForResponse('**/admin/state')
  await press(admin, 'Muat ulang')
  await again
  await sleep(300)
  assert.equal(await admin.inputValue('#maxRooms'), '30', 'a refresh threw away what was typed')
  assert.ok(await admin.getByText('Gagal menyimpan.').isVisible(), 'a refresh hid the failure')
  await admin.unroute('**/admin/config')
  await press(admin, 'Batalkan')
  step('admin: unsaved changes can be undone, and a failed save says so and keeps them')

  // every switch and field by itself, from the page to the server; what each limit then does is in quota.mjs
  const other = {
    ...{ open: false, chat: false, booth: false, share: false, maxRooms: 1, maxUsers: 2, roomsPerAddress: 1 },
    ...{ connectionsPerDay: 9000, messagesPerDay: 20_000, connectionsPerAddress: 700, messagesPerAddress: 2000 },
  }
  assert.deepEqual(Object.keys(other).sort(), Object.keys(original).sort(), 'a setting is missing here')
  for (const [id, value] of Object.entries(other)) {
    await save({ [id]: value })
    assert.deepEqual((await server('state')).config, { ...original, [id]: value })
    await save({ [id]: original[id] })
  }
  assert.deepEqual((await server('state')).config, original)
  step('admin: each of the 11 settings reaches the server, alone')

  await save({ roomsPerAddress: 20 })
  await admin.reload()
  await until(async () => (await admin.inputValue('#roomsPerAddress')) === '20', 'the setting is still there after a reload')
  assert.match(await admin.locator('[data-usage=connectionsPerDay]').innerText(), /Hari ini: [1-9]\d* dari 5\.000/)
  assert.match(await admin.locator('#usage').innerText(), /dari 100\.000/)
  step('admin: settings out of bounds are refused as a whole, good ones are kept, usage is shown next to them')

  if (shots) await admin.screenshot({ path: shots + '/admin-desktop.png', fullPage: true })
  await admin.setViewportSize({ width: 360, height: 740 })
  assert.ok(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the admin page scrolls sideways')
  if (shots) await admin.screenshot({ path: shots + '/admin-phone.png', fullPage: true })

  // ---- switching features off while a room is in use
  await host.goto('about:blank')
  await host.goto(site)
  await host.click('#createRoom')
  await connected(host)
  await host.click('#add')
  const second = await host.inputValue('#content input')
  await host.click('#close')
  const friend = await open(await context(), second)
  await connected(friend)
  await until(async () => (await peers(host)) === 1, 'the friend is in the new room')
  await host.click('#access')
  await host.getByRole('button', { name: /^Berikan kontrol ke/ }).click()
  await until(() => friend.evaluate(() => !document.querySelector('#share').classList.contains('locked')), 'control moved')
  const showing = (page) => page.evaluate(() => !document.querySelector('#screen').hidden && document.querySelector('#screen').videoWidth > 0)
  const sharing = async () => {
    await friend.click('#share')
    await until(() => showing(host), 'the friend’s screen arrives')
  }
  await sharing()
  await friend.click('#access')
  await press(friend, 'Hentikan berbagi')
  await until(async () => !(await showing(host)) && !(await showing(friend)), 'a guest stops their own screen')
  step('a guest’s "Hentikan berbagi" stops their screen')

  await sharing()
  await save({ share: false })
  await until(async () => !(await showing(host)) && !(await showing(friend)), 'the admin’s switch ends a running share')
  await friend.click('#boothOpen')
  await friend.locator('#booth').waitFor()
  await save({ booth: false, chat: false })
  await friend.locator('#booth').waitFor({ state: 'hidden' })
  for (const page of [host, friend]) {
    await until(() => page.locator('#message').isDisabled(), 'the chat is off') // the look: locked.mjs
    assert.ok(await page.locator('#reactions').isHidden())
  }
  if (shots) await host.screenshot({ path: shots + '/demo-off.png' })
  // a page that ignores all that gets nowhere
  async function wire(room, letter, create) {
    const ws = new WebSocket(local.replace('http', 'ws') + '/room', { origin: site }),
      inbox = []
    ws.on('message', (data) => inbox.push(JSON.parse(data)))
    ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', room, create, token: letter.repeat(32) })))
    const init = await until(() => inbox.find((m) => m.type === 'init'), 'a bare socket joins')
    return { ws, inbox, init, send: (m) => ws.send(JSON.stringify(m)), got: (type) => inbox.filter((m) => m.type === type) }
  }
  const one = await wire('e'.repeat(32), '1', true),
    two = await wire('e'.repeat(32), '2')
  assert.deepEqual([one.init.noChat, one.init.noBooth, one.init.noShare], [true, true, true])
  const forbidden = () => {
    one.send({ type: 'chat', text: 'halo' })
    one.send({ type: 'booth', template: 'love', count: 3, seconds: 3, who: Array(3).fill([one.init.id]) })
    one.send({ type: 'share', on: true })
    one.send({ type: 'ping', time: 0 })
  }
  forbidden()
  await until(() => one.got('ping').length, 'the server has read it all')
  await sleep(200)
  assert.deepEqual([two.got('chat').length, one.got('booth').length, two.got('share').length, one.got('stopShare').length], [0, 0, 0, 1])
  await save({ share: true, booth: true, chat: true })
  await until(() => two.got('features').at(-1)?.noChat === false, 'the switches reach open rooms')
  forbidden()
  await until(() => two.got('chat').length && one.got('booth').length && two.got('share').length, 'everything works again')
  one.ws.close()
  two.ws.close()
  for (const page of [host, friend]) {
    await page.locator('#boothOpen').waitFor()
    assert.ok(await page.locator('#share').isVisible())
  }
  await friend.fill('#message', 'nyala lagi')
  await friend.press('#message', 'Enter')
  await host.locator('#messages .msg', { hasText: 'nyala lagi' }).waitFor()
  step('chat, photo booth and screen share switch off and on in open rooms, on the page and in the server')

  // ---- a video YouTube does not allow elsewhere
  await friend.route('https://www.youtube.com/iframe_api', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `window.YT = { Player: class {
        constructor(id, { events }) { setTimeout(() => events.onError({ target: this, data: 150 }), 200) }
        destroy() {} setVolume() {} mute() {} unMute() {} getCurrentTime() { return 0 } getDuration() { return 0 }
      } }
      window.onYouTubeIframeAPIReady()`,
    }),
  )
  await pickSource(friend, 'https://youtu.be/aqz-KE-bpKQ')
  await says(friend, 'YouTube menolak memutar video ini di sini (150)')
  await sleep(1000)
  assert.ok(await friend.locator('#startPage').isHidden(), 'the video was cleared')
  assert.ok(await host.locator('#startPage').isHidden(), 'the video was cleared for the host')
  step('a refused YouTube video stays, with the reason')

  // ---- the Durable Object restarts
  await host.locator('.peer .expand').click()
  await press(host, 'Keluarkan dari ruang')
  await press(host, 'Keluarkan')
  await says(friend, 'Kamu dikeluarkan dari ruang oleh host')
  await sleep(1000)
  await stopServer()
  await startServer()
  await friend.getByRole('button', { name: 'Gabung lagi' }).click()
  await sleep(500)
  await says(friend, 'Kamu dikeluarkan dari ruang oleh host')
  await until(() => host.locator('#status.connected').count(), 'the host is back by itself', 40000)
  assert.equal(await peers(host), 0)
  assert.equal(await raw({ type: 'auth', room: second.split('#')[1], token: '3'.repeat(32) }), 'joined')
  assert.equal((await server('state')).config.roomsPerAddress, 20)
  step('after a restart the room is there, a kicked friend stays out, and the settings are kept')

  // ---- budgets
  await admin.reload()
  await admin.locator('.room').first().waitFor()
  await save({ connectionsPerAddress: 20 })
  const unlucky = await open(await context(), second)
  await says(unlucky, 'Jatah harian server demo habis')
  assert.ok(await host.locator('#status.connected').count(), 'people already inside stay')
  await save({ connectionsPerAddress: 600 })
  await unlucky.getByRole('button', { name: 'Gabung lagi' }).click()
  await connected(unlucky)
  await unlucky.context().close()
  step('a used up budget turns visitors away but not the admin, and raising it works at once')

  // ---- signing out while an answer is on its way
  let release, asked
  const held = new Promise((done) => (release = done))
  const waiting = new Promise((done) => (asked = done))
  await admin.route('**/admin/state', async (route) => {
    asked()
    await held
    await route.fallback()
  })
  await admin.reload()
  await waiting
  await admin.evaluate(() => document.querySelector('#logout').click())
  const answered = admin.waitForResponse('**/admin/state')
  release()
  await answered
  await sleep(500)
  assert.ok(await admin.locator('main').isHidden(), 'the dashboard came back after signing out')
  assert.ok(await admin.locator('#login').isVisible())
  assert.equal(await admin.locator('#error').innerText(), '')
  await admin.unroute('**/admin/state')
  await signIn('testkey')
  await admin.locator('#config').waitFor()
  await until(async () => (await admin.inputValue('#maxRooms')) === '20', 'signed in again')
  step('a late answer does not bring the dashboard back after signing out')

  await admin.uncheck('#open')
  await press(admin, 'Simpan')
  await until(
    async () => {
      const res = await fetch(local + '/admin/state', { headers: { Authorization: 'Bearer testkey' } })
      return (await res.json()).config.open === false
    },
    'the setting is saved',
  )
  const late = await open(await context(), site)
  await late.click('#createRoom')
  await says(late, 'Server demo sedang tidak menerima ruang baru')
  step('admin stops new rooms, and a visitor is told so')

  assert.deepEqual(errors, [])
  step('no page errors and no policy violations')
  assert.deepEqual(crowded, [])
  step('five people fit on every screen')
} catch (error) {
  if (errors.length) console.error('page problems:', errors)
  throw error
} finally {
  await stop()
}
