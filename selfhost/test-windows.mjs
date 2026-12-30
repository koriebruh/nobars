// Checks the built app on Windows: node selfhost/test-windows.mjs nobars.exe (GitHub runs it, see .github)
// With --tunnel after it, it opens the real internet link for a moment, and checks that nothing of it stays behind.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const bin = resolve(process.argv[2] || 'dist/nobars.exe')
const home = mkdtempSync(join(tmpdir(), "nobars test's ")) // a space and a quote, as in some names
const env = { ...process.env, USERPROFILE: home, PORT: '' }
const note = join(home, '.cache/nobars/status-3200.json')
const run = (what, more) => {
  const { status, stdout, stderr } = spawnSync(bin, [what], { env: { ...env, ...more }, encoding: 'utf8', timeout: 60000 })
  assert.doesNotMatch(stdout + stderr, /[a-f0-9]{64}|\.\/nobars/, 'a key, or a command for Linux')
  return [status, stdout + stderr]
}
const start = async () => {
  const child = spawn(bin, ['--local'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
  let out = ''
  for await (const text of child.stdout.setEncoding('utf8').iterator({ destroyOnReturn: false })) if ((out += text).includes('Ctrl+C')) break
  assert.match(out, /http:\/\/localhost:3200\n/)
  assert.match(out, /belum ada di versi Windows/)
  return child
}
const has = ([code, text], wanted, words) => {
  assert.match(text, words)
  assert.equal(code, wanted, text)
}

has(run('--version'), 0, new RegExp(JSON.parse(readFileSync('package.json', 'utf8')).version.replaceAll('.', '\\.')))
has(run('--help'), 0, /\.\\nobars --status/)
has(run('--setup-browser'), 1, /belum ada di versi Windows/)
has(run('--status', { PORT: '33oo' }), 2, /PORT harus angka/)
has(run('--status'), 1, /TIDAK berjalan di port 3200\.\r?\nJalankan: \.\\nobars\r?\n.*\$env:PORT=3300; \.\\nobars --status/)
has(run('--status', { PORT: '3300' }), 1, /Jalankan: \$env:PORT=3300; \.\\nobars\r?\n.*\$env:PORT=3200; \.\\nobars --status/)
has(run('--stop'), 0, /memang tidak berjalan/)
console.log('ok version, help, and nothing running')

let app = await start()
try {
  for (const [path, file] of [['/', 'index.html'], ['/app.js', 'app.js'], ['/booth/layout.json', 'booth/layout.json'], ['/vision/vision_wasm_internal.wasm', 'vision/vision_wasm_internal.wasm']]) {
    const res = await fetch('http://localhost:3200' + path)
    assert.equal(res.status, 200, path)
    const body = Buffer.from(await res.arrayBuffer())
    if (existsSync('public/' + file) && /\.wasm|app\.js/.test(file)) assert.ok(body.equals(readFileSync('public/' + file)), path)
  }
  for (const path of ['/app.mjs', '/server.mjs', '/%2e%2e/app.mjs', '/..%5capp.mjs']) assert.equal((await fetch('http://localhost:3200' + path)).status, 404, path)
  const room = new WebSocket('ws://localhost:3200/room') // no Origin a browser would send: refused
  await new Promise((done) => (room.onerror = room.onclose = done))
  has(run('--status'), 0, /BERJALAN di port 3200, sejak[\s\S]*hanya untuk komputer ini[\s\S]*belum ada di versi Windows/)
  has(run('--local'), 1, /Port 3200 sedang dipakai.*\$env:PORT=3201; \.\\nobars/)
  has(run('--status'), 0, /BERJALAN/)
  console.log('ok the app answers, and a second one is refused')

  // a note about another process with that number, or a broken one: nothing is stopped
  const good = readFileSync(note, 'utf8')
  const bystander = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
  for (const text of [JSON.stringify({ ...JSON.parse(good), pid: bystander.pid }), JSON.stringify({ ...JSON.parse(good), born: '1' }), '{', '']) {
    writeFileSync(note, text)
    has(run('--stop'), 1, /Tidak ada yang dimatikan/)
  }
  assert.equal(bystander.exitCode ?? bystander.signalCode, null)
  assert.equal(app.exitCode ?? app.signalCode, null)
  bystander.kill()
  writeFileSync(note, good)
  console.log('ok it stops nothing that is not ours')

  const gone = once(app, 'exit')
  has(run('--stop'), 0, /sudah dimatikan/)
  await gone
  assert.equal(existsSync(note), false, 'the note stays behind')
  has(run('--status'), 1, /TIDAK berjalan/)
  // killed from the task manager, then started again
  app = await start()
  const dead = once(app, 'exit')
  app.kill()
  await dead
  has(run('--status'), 1, /TIDAK berjalan/)
  app = await start()
  has(run('--status'), 0, /BERJALAN/)
  has(run('--stop'), 0, /sudah dimatikan/)
  console.log('ok --stop, a crash, and starting again')
} finally {
  app.kill()
}

if (process.argv.includes('--tunnel')) {
  const tunnels = () => (spawnSync('tasklist', ['/FI', 'IMAGENAME eq cloudflared*'], { encoding: 'utf8' }).stdout.match(/cloudflared/gi) || []).length
  const until = async (check, what, seconds) => {
    for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((done) => setTimeout(done, 500))) if (await check()) return
    assert.fail(what)
  }
  const share = async () => {
    const child = spawn(bin, [], { env, stdio: ['ignore', 'pipe', 'inherit'] })
    let out = ''
    for await (const text of child.stdout.setEncoding('utf8').iterator({ destroyOnReturn: false })) if ((out += text).includes('Ctrl+C')) break
    const origin = out.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/)?.[0]
    assert.ok(origin, 'no address') // never print what the app says here: it holds the host key
    return { child, origin, connected: !out.includes('tunnel belum tersambung') }
  }
  assert.equal(tunnels(), 0)
  for (const how of ['--stop', 'crash']) {
    const { child, origin, connected } = await share()
    try {
      let seen
      const opens = async () => {
        try {
          const res = await fetch(origin, { signal: AbortSignal.timeout(8000) }),
            page = await res.text()
          seen = `HTTP ${res.status}, ${page.length} characters`
          return res.ok && page.includes('id="createRoom"')
        } catch (error) {
          seen = String(error.cause?.code || error.name)
        }
      }
      await until(opens, 'the internet link does not open', 60).catch(async (error) => {
        const { Resolver } = await import('node:dns/promises')
        const other = new Resolver()
        other.setServers(['1.1.1.1'])
        const known = await other.resolve4(new URL(origin).hostname).catch((e) => e.code)
        // now and then Cloudflare connects a quick tunnel but gives its name no address: not ours to fix
        if (!connected || known !== 'ENOTFOUND') throw Error(`${error.message}: ${seen}, connected ${connected}, ${known}`)
        console.log('SKIPPED opening the link: Cloudflare gives it no address')
      })
      has(run('--status'), 0, /BERJALAN/)
      assert.ok(tunnels() > 0)
      const dead = once(child, 'exit')
      if (how === 'crash') child.kill()
      else has(run('--stop'), 0, /sudah dimatikan/)
      await dead
      await until(() => tunnels() === 0, how + ': cloudflared stays behind', 10)
      console.log('ok the tunnel is gone after', how)
    } finally {
      child.kill()
    }
  }
}
