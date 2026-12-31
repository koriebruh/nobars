// The shared browser of the built app, for test.mjs and test-windows.mjs: downloads the real Firefox and opens a page.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { readFileSync, readdirSync, readlinkSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'

const wait = (ms) => new Promise((done) => setTimeout(done, ms))

// The programs that run from the home folder of this test, and copies of the app itself.
function running(bin, home) {
  let programs
  if (process.platform === 'win32') {
    const ask = 'Get-CimInstance Win32_Process | ForEach-Object { $_.ExecutablePath }'
    programs = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ask], { encoding: 'utf8' }).stdout.split(/\r?\n/)
  } else
    programs = readdirSync('/proc').map((pid) => {
      try {
        return /^\d+$/.test(pid) && !/^State:\s+Z/m.test(readFileSync(`/proc/${pid}/status`, 'utf8')) ? readlinkSync(`/proc/${pid}/exe`) : ''
      } catch {
        return '' // ended in the meantime, or somebody else's
      }
    })
  // by its last part: Windows has a short and a long way to write the rest
  return programs.filter((path) => path.includes(basename(home)) || path.toLowerCase() === bin.toLowerCase())
}

export async function testBrowser(bin, env, home, port) {
  env = { ...env, PORT: String(port) }
  const start = async (more) => {
    const app = spawn(bin, ['--local'], { env: { ...env, ...more }, stdio: ['ignore', 'pipe', 'inherit'] })
    let out = ''
    for await (const text of app.stdout.setEncoding('utf8').iterator({ destroyOnReturn: false })) if ((out += text).includes('Ctrl+C')) break
    return [app, out]
  }
  assert.deepEqual(running(bin, home), [])

  for (const how of ['--stop', 'crash']) {
    const [app, out] = await start()
    try {
      assert.match(out, /Browser bersama: AKTIF/)
      assert.equal(/Mengunduh Firefox/.test(out), how === '--stop', 'downloaded once')
      const base = 'localhost:' + port
      const socket = new WebSocket(`ws://${base}/room`, { headers: { Origin: 'http://' + base } })
      socket.binaryType = 'arraybuffer'
      const got = [0, 0, 0, 0, 0]
      let bytes = 0,
        error
      socket.onmessage = ({ data }) => {
        if (typeof data === 'string') {
          const message = JSON.parse(data)
          if (message.type === 'browser') error = message.error
          return
        }
        got[new Uint8Array(data)[0]]++
        socket.send(JSON.stringify({ type: 'ack', bytes: (bytes += data.byteLength) }))
      }
      await new Promise((done, failed) => ((socket.onopen = done), (socket.onerror = failed)))
      const hex = () => randomBytes(16).toString('hex')
      socket.send(JSON.stringify({ type: 'auth', token: hex(), room: hex(), create: true }))
      socket.send(JSON.stringify({ type: 'browser', action: 'navigate', url: 'https://example.com/' }))
      const from = Date.now()
      while (!(got[2] && got[3] && got[4])) {
        assert.ok(Date.now() - from < 60000, `no picture or sound within 60 s: ${got} ${error}`)
        await wait(100)
      }
      const after = Date.now() - from,
        before = [...got]
      await wait(5000)
      const rate = (...types) => (types.reduce((sum, type) => sum + got[type] - before[type], 0) / 5).toFixed(1)
      console.log(`ok H.264 and Opus after ${(after / 1000).toFixed(1)} s, then ${rate(3, 4)} pictures (a still page) and ${rate(2)} sounds a second`)
      assert.equal(got[0] + got[1], 0, 'VP8 that nobody asked for')
      assert.ok(running(bin, home).length > 2, 'Firefox is seen by this test')

      const gone = once(app, 'exit')
      if (how === 'crash') app.kill('SIGKILL')
      else {
        const { status, stdout } = spawnSync(bin, ['--stop'], { env, encoding: 'utf8' })
        assert.equal(status, 0, stdout)
      }
      await gone
      let left
      for (const end = Date.now() + 10000; (left = running(bin, home)).length && Date.now() < end; ) await wait(200)
      assert.deepEqual(left, [], how + ' leaves programs behind')
      console.log('ok nothing is left after', how)
    } finally {
      app.kill('SIGKILL')
    }
  }

  // the window was closed while Firefox was being unpacked, and now there is no internet
  const firefox = join(home, '.cache/nobars/firefox')
  const folder = join(firefox, readdirSync(firefox).find((name) => name.startsWith('firefox-')))
  rmSync(join(folder, 'INSTALLATION_COMPLETE'))
  rmSync(join(folder, 'firefox', process.platform === 'win32' ? 'firefox.exe' : 'firefox'))
  const [offline, out] = await start({ HTTPS_PROXY: 'http://127.0.0.1:9' })
  offline.kill('SIGKILL')
  assert.match(out, /Browser bersama: MATI\. Firefox gagal diunduh/)
  console.log('ok a cut off download is tried again, and a failed one does not stop the app')
}
