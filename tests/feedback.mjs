// "Kasih masukan", from the page of a visitor to the list of the admin: the site is served from public/ with
// the headers of vercel.json, the server is `wrangler dev` on port 8787 (DEMO_PORT). Needs nothing else running.
import { chromium, devices } from 'playwright'
import { build } from 'esbuild'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const site = 'https://nobars.jamalkya.lol',
  worker = 'https://nobars.koriebruh.workers.dev'
const port = process.env.DEMO_PORT || '8787'
const local = 'http://127.0.0.1:' + port
const temp = mkdtempSync(join(tmpdir(), 'nobars-feedback-'))
const vars = join(root, '.dev.vars')
const shots = process.env.SHOTS
const step = (text) => console.log('ok', text)
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
async function until(check, what, ms = 20000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await check()) return
  assert.fail('timed out: ' + what)
}
async function bundle(name, open) {
  await build({
    entryPoints: [join(root, 'app.js')],
    outfile: join(temp, name),
    bundle: true,
    format: 'esm',
    define: { NOBAR_BACKEND: JSON.stringify(open ? worker.replace('https', 'wss') : ''), NOBAR_CLOUD: String(open), NOBAR_OPEN: String(open) },
  })
}
await bundle('site.js', true)
await bundle('own.js', false)

let wrangler, browser
async function stop() {
  await browser?.close().catch(() => {})
  if (wrangler) {
    const gone = wrangler.exitCode === null && new Promise((done) => wrangler.once('exit', done))
    try {
      process.kill(-wrangler.pid, 'SIGTERM')
      await Promise.race([gone, sleep(5000)])
      process.kill(-wrangler.pid, 'SIGKILL')
    } catch {} // already gone
    rmSync(vars, { force: true })
  }
  rmSync(temp, { recursive: true, force: true })
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop().then(() => process.exit(1)))

const errors = [],
  sent = [] // what pages asked of POST /feedback
const hosting = JSON.parse(readFileSync(join(root, 'vercel.json')))
const headers = Object.fromEntries(hosting.headers[0].headers.map((h) => [h.key, h.value]))
let people = 0
async function open(url, { app = 'site.js', name = 'Ayu', ...options } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce', ...options })
  ctx.setDefaultTimeout(15000)
  const ip = '203.0.113.' + ++people // everybody comes from an address of their own
  await ctx.exposeBinding('reportCsp', (_, text) => errors.push('CSP ' + text))
  await ctx.addInitScript((name) => {
    if (name) localStorage.nobarName ??= name
    addEventListener('securitypolicyviolation', (e) => window.reportCsp(`${e.effectiveDirective} ${e.blockedURI}`))
  }, name)
  await ctx.route(site + '/**', (route) => {
    const asked = new URL(route.request().url()).pathname
    const path = hosting.rewrites.find((r) => r.source === asked)?.destination || asked
    const file = path === '/app.js' ? join(temp, app) : join(root, 'public', path === '/' ? 'index.html' : path)
    return existsSync(file) ? route.fulfill({ path: file, headers }) : route.fulfill({ status: 404, headers })
  })
  await ctx.route(worker + '/**', async (route) => {
    const request = route.request(),
      given = request.headers(),
      path = new URL(request.url()).pathname
    if (path === '/feedback') sent.push({ method: request.method(), type: given['content-type'], body: request.postData() })
    const res = await fetch(local + path, {
      method: request.method(),
      headers: {
        'User-Agent': given['user-agent'],
        Origin: site,
        'Content-Type': given['content-type'] || 'text/plain',
        'X-Relay-Key': 'relaykey',
        'X-Relay-For': ip,
        ...(given.authorization && { Authorization: given.authorization }),
      },
      body: request.postData() ?? undefined,
    })
    await route.fulfill({ status: res.status, headers: { 'Access-Control-Allow-Origin': res.headers.get('access-control-allow-origin') }, body: await res.text() })
  })
  await ctx.routeWebSocket(/^wss?:/, () => {}) // no room is needed here
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push('page error ' + e.message))
  await page.goto(url)
  return page
}
const press = (page, name) => page.getByRole('button', { name, exact: true }).click()
async function fill(page, { kind = 'Ada yang rusak', topic = 'Photobooth', text }) {
  await page.getByRole('radio', { name: kind }).check()
  await page.getByLabel('Soal apa?').selectOption(topic)
  await page.getByLabel('Ceritain, ya').fill(text)
}
const thanks = (page) => page.getByRole('heading', { name: 'Makasih, ya!' }).waitFor()
const sideways = (page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('dialog[open]')].map((d) => d.scrollWidth - d.clientWidth)))
const nasty = '<img src=x onerror="window.hacked=1"><b>tebal</b>\nbaris dua <script>window.hacked=1</script>'

try {
  assert.ok(!(await fetch(local).catch(() => null)), 'port ' + port + ' is in use')
  writeFileSync(vars, 'ADMIN_KEY=testkey\nRELAY_KEY=relaykey\n', { flag: 'wx' }) // never overwrites somebody's own
  wrangler = spawn('npx', ['--yes', 'wrangler@4', 'dev', '--port', port, '--ip', '127.0.0.1', '--persist-to', join(temp, 'state')], {
    cwd: root, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
  })
  let log = ''
  for (const out of [wrangler.stdout, wrangler.stderr]) out.on('data', (d) => (log += d))
  await until(() => {
    assert.equal(wrangler.exitCode, null, log)
    return fetch(local).then((r) => r.status === 404, () => false)
  }, 'wrangler dev', 90000)
  browser = await chromium.launch()

  // ---- the server itself
  const good = { id: 'a'.repeat(32), kind: 'love', topic: 'main', page: 'home', version: '1.0.0', text: 'halo', name: '' }
  const post = (body, origin = site) => fetch(local + '/feedback', { method: 'POST', headers: origin ? { Origin: origin } : {}, body })
  for (const origin of ['https://evil.example', '']) assert.equal((await post(JSON.stringify(good), origin)).status, 404)
  assert.equal((await fetch(local + '/feedback', { headers: { Origin: site } })).status, 404)
  // many small pieces and no word about the length
  const endless = new ReadableStream({ start: (c) => (Array.from({ length: 20 }, () => c.enqueue(new TextEncoder().encode(' '.repeat(1000)))), c.close()) })
  const long = await fetch(local + '/feedback', { method: 'POST', headers: { Origin: site }, body: endless, duplex: 'half' })
  assert.equal(long.status, 413)
  assert.equal(long.headers.get('access-control-allow-origin'), site)
  assert.equal((await post('{"kind":')).status, 400)
  const list = (key) => fetch(local + '/admin/feedback', { headers: { Authorization: 'Bearer ' + key } })
  for (const init of [{}, { method: 'POST', body: '{"do":"clear"}' }]) {
    const res = await fetch(local + '/admin/feedback', { ...init, headers: { Authorization: 'Bearer wrong' } })
    assert.equal(res.status, 401)
    assert.deepEqual(Object.keys(await res.json()), ['error'])
  }
  assert.deepEqual((await (await list('testkey')).json()).items, [])
  step('strangers, other sites, wrong and endless requests are refused, and the list needs the key')

  // ---- from the home page
  const page = await open(site)
  await page.locator('#feedbackOpen').waitFor()
  assert.ok(await page.locator('dialog').isHidden(), 'the dialog comes up by itself')
  await press(page, 'Kasih masukan')
  await page.getByRole('dialog', { name: 'Kasih masukan' }).waitFor()
  assert.equal(await page.getByLabel('Namamu (boleh kosong)').inputValue(), 'Ayu')
  assert.match(await page.locator('#feedbackForm').innerText(), /halaman \(beranda\), Chrome di Linux, dan versi \d+\.\d+\.\d+\./)
  await press(page, 'Kirim')
  assert.equal(sent.length, 0, 'an empty form was sent')
  await fill(page, { text: '   ' })
  await press(page, 'Kirim')
  assert.equal(sent.length, 0, 'spaces were sent')
  await page.getByLabel('Ceritain, ya').fill(nasty)
  // the dialog closes by accident: nothing is lost
  await page.keyboard.press('Escape')
  await press(page, 'Kasih masukan')
  assert.equal(await page.getByLabel('Ceritain, ya').inputValue(), nasty)
  assert.ok(await page.getByRole('radio', { name: 'Ada yang rusak' }).isChecked())
  // the server cannot be reached, then it can, but its answer gets lost: stored once
  await page.route(worker + '/feedback', (route) => route.abort(), { times: 1 })
  await press(page, 'Kirim')
  await page.getByText('Belum terkirim.').waitFor()
  assert.equal(await page.getByLabel('Ceritain, ya').inputValue(), nasty)
  await page.route(worker + '/feedback', async (route) => {
    const res = await fetch(local + '/feedback', { method: 'POST', headers: { Origin: site, 'User-Agent': 'Chrome Linux' }, body: route.request().postData() })
    assert.equal(res.status, 200)
    await sleep(500)
    await route.abort()
  }, { times: 1 })
  await press(page, 'Kirim')
  await page.getByRole('button', { name: 'Mengirim…' }).waitFor()
  await page.getByText('Belum terkirim.').waitFor()
  await press(page, 'Kirim')
  await thanks(page)
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Oke')
  assert.equal((await (await list('testkey')).json()).items.length, 1, 'one piece of feedback is stored twice')
  assert.equal(sent[0].type, 'text/plain;charset=UTF-8', 'the browser would ask first, which costs a request')
  await press(page, 'Oke')
  step('sending from the home page: empty, closed by accident, failed, lost answer, sent')

  // ---- with the keyboard alone, until the limit
  for (let n = 2; n <= 4; n++) {
    await page.locator('#feedbackOpen').focus()
    await page.keyboard.press('Enter')
    assert.equal(await page.getByLabel('Ceritain, ya').inputValue(), '', 'the last one is still there')
    await page.getByRole('radio', { name: 'Ada yang rusak' }).focus()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Tab')
    await page.keyboard.type('Main')
    await page.keyboard.press('Tab')
    await page.keyboard.type('Tambah game nomor ' + n)
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Kirim', 'Tab stops somewhere it should not')
    await page.keyboard.press('Enter')
    await thanks(page)
    await page.keyboard.press('Enter')
  }
  // the first one was counted for the address of this test, so these were three
  await press(page, 'Kasih masukan')
  await fill(page, { text: 'satu lagi' })
  await press(page, 'Kirim')
  await page.getByText('Coba lagi 10 menit lagi').waitFor()
  assert.equal(await page.getByLabel('Ceritain, ya').inputValue(), 'satu lagi')
  step('the keyboard is enough, and after three in ten minutes it says to wait and keeps the text')

  // ---- from a room, on a phone
  const key = 'c0ffee'.repeat(6).slice(0, 32)
  const phone = await open(site + '/#' + key, { ...devices['Pixel 7'], name: 'Bima' })
  await phone.locator('#settings').tap()
  await phone.getByRole('button', { name: 'Kasih masukan' }).tap()
  assert.match(await phone.locator('#feedbackForm').innerText(), /halaman \(ruang\), Chrome di Android/)
  await fill(phone, { kind: 'Suka banget', topic: 'Lainnya', text: 'Asyik! ' + site + '/#' + key })
  await phone.locator('#feedbackForm button').tap()
  await thanks(phone)
  assert.ok(!sent.some(({ body }) => body.includes(key)), 'the key of the room was sent')
  step('sending from a room on a phone, without the key of the room')

  // ---- a page from somebody's own server leads to the site
  const own = await open(site, { app: 'own.js' })
  await press(own, 'Kasih masukan')
  const there = await own.getByRole('link', { name: "Buka situs Nobar's" }).getAttribute('href')
  assert.match(there, /^https:\/\/nobars\.jamalkya\.lol\/\?feedback=\d+\.\d+\.\d+$/)
  await own.context().close()
  const guest = await open(site + '/?feedback=1.0.7')
  assert.match(await guest.locator('#feedbackForm').innerText(), /halaman \(server sendiri\).*versi 1\.0\.7\./)
  await fill(guest, { topic: 'Nonton', text: 'Dari server sendiri' })
  // what a machine does
  await guest.locator('[name=homepage]').evaluate((field) => (field.value = 'https://spam.example'))
  const before = (await (await list('testkey')).json()).items.length
  await press(guest, 'Kirim')
  await thanks(guest)
  assert.equal((await (await list('testkey')).json()).items.length, before, 'the trap does not work')
  await guest.context().close()
  step('a page from an own server leads to the site, and a machine is ignored')

  // ---- the admin
  const admin = await open(site + '/admin')
  await admin.fill('#key', 'wrong')
  await press(admin, 'Masuk')
  await admin.getByText('Kunci admin salah').waitFor()
  assert.equal(await admin.locator('.said').count(), 0)
  await admin.fill('#key', 'testkey')
  await press(admin, 'Masuk')
  const cards = admin.locator('.said')
  await until(async () => (await cards.count()) === 5, 'the admin sees all five')
  assert.equal(await admin.locator('#feedbackFresh').innerText(), '5 baru')
  const first = cards.last()
  assert.equal(await first.locator('p').evaluate((p) => p.textContent), nasty)
  assert.equal(await admin.locator('.said p *').count(), 0, 'text became HTML')
  assert.equal(await admin.evaluate(() => window.hacked), undefined)
  assert.match(await cards.first().innerText(), /Suka banget[^]*Lainnya[^]*Asyik! [^]*#\[kode dihapus\][^]*Bima · Chrome di Android · ruang · versi/)
  assert.ok(!(await admin.locator('#feedback').innerText()).includes('203.0.113.'))
  await admin.getByLabel('Jenis').selectOption('Kurang apa')
  assert.equal(await cards.count(), 3)
  await admin.getByLabel('Jenis').selectOption('Semua jenis')
  step('the admin sees who said what, HTML stays text, a wrong key sees nothing')

  await first.getByRole('button', { name: 'Selesai' }).click()
  await until(async () => (await cards.count()) === 4, 'a done one leaves the new ones')
  await admin.getByLabel('Status').selectOption('Selesai')
  assert.equal(await cards.count(), 1)
  await press(admin, 'Buka lagi')
  await admin.getByText('Tidak ada masukan di pilihan ini.').waitFor()
  assert.equal(await admin.evaluate(() => document.activeElement.id), 'feedbackTitle')
  await admin.getByLabel('Status').selectOption('Baru')
  assert.equal(await cards.count(), 5)
  await cards.first().getByRole('button', { name: 'Hapus' }).click()
  await press(admin, 'Batal')
  assert.equal(await cards.count(), 5)
  await cards.first().getByRole('button', { name: 'Hapus' }).click()
  await press(admin, 'Ya, hapus')
  await until(async () => (await cards.count()) === 4, 'deleted')
  await first.getByRole('button', { name: 'Selesai' }).click()
  await until(async () => (await cards.count()) === 3, 'done')
  if (shots)
    for (const width of [360, 390, 1280])
      for (const colorScheme of ['dark', 'light']) {
        await admin.setViewportSize({ width, height: 800 })
        await admin.evaluate((theme) => (document.documentElement.dataset.theme = theme), colorScheme)
        assert.equal(await sideways(admin), 0)
        await admin.locator('section', { has: admin.locator('#feedback') }).screenshot({ path: `${shots}/admin-${width}-${colorScheme}.png` })
      }
  await press(admin, 'Hapus yang selesai')
  await press(admin, 'Ya, hapus semua')
  await admin.locator('#feedbackClear').waitFor({ state: 'hidden' })
  await admin.reload()
  await until(async () => (await cards.count()) === 3, 'the rest is still there after a reload')
  const { items } = await (await list('testkey')).json()
  assert.ok(items.every((one) => !one.done))
  await press(admin, 'Keluar')
  assert.equal(await cards.count(), 0, 'the list stays after signing out')
  step('done, open again, delete after asking, delete all done, and nothing left after signing out')

  // ---- how it looks
  for (const width of [360, 390, 1280])
    for (const colorScheme of ['dark', 'light']) {
      const look = await open(site, { viewport: { width, height: 800 }, colorScheme })
      await look.locator('.say').scrollIntoViewIfNeeded()
      assert.equal(await sideways(look), 0, width + ' scrolls sideways')
      if (shots) {
        await look.evaluate(() => Promise.all([...document.images].map((i) => ((i.loading = 'eager'), i.decode().catch(() => {})))))
        await look.locator('.say').screenshot({ path: `${shots}/home-${width}-${colorScheme}.png` })
      }
      await press(look, 'Kasih masukan')
      await fill(look, { text: 'Fotonya kepotong di hp' })
      assert.equal(await sideways(look), 0, width + ': the dialog scrolls sideways')
      if (shots) await look.screenshot({ path: `${shots}/form-${width}-${colorScheme}.png` })
      await look.context().close()
    }
  step('fits on 360, 390 and 1280 pixels, dark and light')
  assert.deepEqual(errors, [])
} finally {
  await stop()
}
