import { createTabs } from './tabs.mjs'
import { firefox } from 'playwright-core'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { createInterface } from 'node:readline'

const status = (data) => process.stderr.write('NOBAR ' + JSON.stringify(data) + '\n')
const width = 1280,
  height = 720
// Firefox sends its pictures here (capture.js), ready as messages for the room:
// [length][type][data] with type 0 = VP8 delta, 1 = VP8 key, 2 = Opus packet, 3 = H.264 delta, 4 = H.264 key.
const token = randomBytes(16).toString('hex')
let camera, settings
const film = createServer((socket) => {
  let pending = Buffer.alloc(0)
  socket.on('error', () => {})
  socket.on('data', (data) => {
    pending = pending.length ? Buffer.concat([pending, data]) : data
    if (socket !== camera) {
      if (camera || pending.length < token.length) return
      if (pending.toString('latin1', 0, token.length) !== token) return socket.destroy()
      camera = socket
      pending = pending.subarray(token.length)
      if (settings) camera.write(settings)
    }
    // whole messages only, because the sound goes out in between
    let end = 0
    while (pending.length >= end + 4 && pending.length >= end + 4 + pending.readUInt32BE(end)) end += 4 + pending.readUInt32BE(end)
    if (end) process.stdout.write(pending.subarray(0, end))
    pending = pending.subarray(end)
  })
  socket.on('close', () => socket === camera && process.exit(12))
})
film.listen(0, '127.0.0.1')
await once(film, 'listening')
const browser = await firefox.launch({
  headless: true,
  proxy: { server: 'http://127.0.0.1:' + process.env.NOBAR_PROXY },
  env: { ...process.env, NOBAR_CAPTURE: film.address().port + ':' + token },
  firefoxUserPrefs: {
    // Nothing is heard on this computer: the sound goes to the room only. Firefox does need a sound device.
    'media.volume_scale': '0.0',
    'media.cubeb.force_sample_rate': 48000,
    'media.getusermedia.audio.capture.enabled': true,
    'media.getusermedia.browser.enabled': true,
    'browser.translations.enable': false,
    'media.autoplay.default': 0,
    'media.autoplay.blocking_policy': 0,
    // these two would go around the proxy
    'media.peerconnection.enabled': false,
    'network.webtransport.enabled': false,
    'media.videocontrols.picture-in-picture.video-toggle.enabled': false,
    'dom.webnotifications.enabled': false,
    'dom.ipc.processCount': 2,
    'dom.ipc.processCount.webIsolated': 1,
    'dom.disable_open_during_load': true,
    'media.av1.enabled': false, // software AV1 decode is too slow here
    'network.prefetch-next': false,
    'network.dns.disablePrefetch': true,
    'network.http.http3.enable': false,
    'signon.rememberSignons': false,
    'browser.cache.disk.enable': false,
    'full-screen-api.warning.timeout': 0,
    'print.enabled': false, // a print dialog nobody sees blocks every later page
    'dom.quotaManager.temporaryStorage.fixedLimit': 204800, // KB a page may store on this computer
  },
})
browser.on('disconnected', () => process.exit(12))
const context = await browser.newContext({
  viewport: { width, height },
  acceptDownloads: false,
  locale: 'id-ID',
  permissions: [],
})
// The sound of the page, recorded inside it. A page can get hold of the way out, so what comes is limited:
// 50 packets a second of about 240 bytes are normal.
const hook = 'n' + randomBytes(12).toString('hex')
let packets = 0
setInterval(() => (packets = 0), 1000)
await context.exposeBinding(hook + 'Out', (_source, packet) => {
  if (++packets > 100 || typeof packet !== 'string' || packet.length > 1400) return
  const data = Buffer.from(packet, 'base64')
  if (!data.length) return
  const header = Buffer.alloc(5)
  header.writeUInt32BE(data.length + 1)
  header[4] = 2
  process.stdout.write(Buffer.concat([header, data]))
})
await context.addInitScript((hook) => {
  const out = window[hook + 'Out']
  delete window[hook + 'Out']
  if (window !== top || !navigator.mediaDevices) return
  const devices = navigator.mediaDevices,
    record = devices.getUserMedia.bind(devices),
    { AudioContext, AudioData, AudioEncoder } = window
  Object.defineProperty(window, hook, {
    configurable: true,
    value: async () => {
      delete window[hook]
      // in this order: with the context made second, the sound of video elements stayed silent
      const context = new AudioContext({ sampleRate: 48000 })
      const sound = await record({ audio: { mediaSource: 'audioCapture' } })
      const source = context.createMediaStreamSource(sound),
        tap = context.createScriptProcessor(1024, 2, 2)
      const encoder = new AudioEncoder({
        error() {},
        output(chunk) {
          const data = new Uint8Array(chunk.byteLength)
          chunk.copyTo(data)
          out(btoa(String.fromCharCode(...data)))
        },
      })
      encoder.configure({
        codec: 'opus',
        sampleRate: 48000,
        numberOfChannels: 2,
        bitrate: 96000,
        opus: { application: 'lowdelay', frameDuration: 20000 },
      })
      let frames = 0
      tap.onaudioprocess = ({ inputBuffer }) => {
        const size = inputBuffer.length,
          data = new Float32Array(size * 2)
        data.set(inputBuffer.getChannelData(0))
        data.set(inputBuffer.getChannelData(1), size)
        const piece = new AudioData({
          format: 'f32-planar',
          sampleRate: 48000,
          numberOfFrames: size,
          numberOfChannels: 2,
          timestamp: Math.round((frames / 48000) * 1e6),
          data,
        })
        frames += size
        encoder.encode(piece)
        piece.close()
      }
      source.connect(tap)
      // not to the speakers of the page: they are what is recorded, and Firefox silences a loop
      tap.connect(context.createMediaStreamDestination())
      // kept alive for as long as the page is
      sound.onended = () => tap.disconnect()
    },
  })
}, hook)
const page = await context.newPage()
page.on('framenavigated', (frame) => {
  if (frame === page.mainFrame()) page.evaluate((hook) => void window[hook]?.().catch(() => {}), hook).catch(() => {})
})
if (process.env.NOBAR_FIXTURE) await (await import(process.env.NOBAR_FIXTURE)).fixture(page)
await page.bringToFront()
const tabs = await createTabs(context, page, status)
page.on('crash', () => process.exit(12))
page.on('close', () => process.exit(13))
page.on('download', (d) => d.cancel().catch(() => {}))
function stream(bitrate = 5000, wanted = []) {
  // one video encoder per format somebody in the room needs
  const codecs = ['h264', 'vp8'].filter((codec) => wanted.includes?.(codec))
  settings = JSON.stringify({ bitrate, codecs: codecs.length ? codecs : ['h264'] }) + '\n'
  camera?.write(settings)
}
// A page that hangs would keep the room out of every other page: start again without it.
let answered = Date.now()
setInterval(() => {
  if (Date.now() - answered > 20000) process.exit(12)
  page.evaluate('1').then(() => (answered = Date.now()), () => {})
}, 5000)
const mouse = page.mouse
let held = false
async function run(m) {
  try {
    switch (m.action) {
      case 'navigate':
      case 'back':
      case 'forward':
      case 'reload':
      case 'tabNew':
      case 'tabClose':
      case 'tabSelect':
      case 'shield':
        if (held) {
          held = false
          await mouse.up().catch(() => {})
        }
        await tabs.command(m)
        break
      case 'stream':
        stream(m.bitrate, m.codecs)
        break
      case 'pointer':
        await mouse.move(m.x * (width - 1), m.y * (height - 1))
        if (m.phase === 'down' && !held) {
          held = true
          await mouse.down()
        }
        if (m.phase === 'up' && held) {
          held = false
          tabs.touched()
          await mouse.up()
        }
        break
      case 'release':
        if (held) await mouse.up()
        held = false
        break
      case 'scroll':
        await mouse.wheel(m.dx, m.dy)
        break
      case 'key':
        await page.keyboard.press(m.key)
        break
      case 'text':
        if (m.text.length === 1 && /^[a-zA-Z0-9]$/.test(m.text)) await page.keyboard.press(m.text)
        else await page.keyboard.insertText(m.text)
        break
      case 'speed': {
        const counts = await Promise.all(
          page.frames().map((f) =>
            f
              .locator('video,audio')
              .evaluateAll((els, speed) => {
                for (const el of els) el.playbackRate = speed
                return els.length
              }, m.speed)
              .catch(() => 0),
          ),
        )
        if (!counts.some(Boolean))
          status({ error: 'Belum ada video di halaman ini. Putar video dulu.', speed: 1 })
        break
      }
    }
  } catch {
    status({ error: 'Interaksi belum bisa diproses.' })
  }
}

// Only adjacent moves/scrolls are merged, so down/up/key/text keep their order.
const queue = []
let running = false
function enqueue(m) {
  const last = queue.at(-1)
  if (m.action === 'pointer' && m.phase === 'move' && last?.action === 'pointer' && last.phase === 'move')
    queue[queue.length - 1] = m
  else if (m.action === 'scroll' && last?.action === 'scroll') {
    last.dx += m.dx
    last.dy += m.dy
  } else queue.push(m)
}
async function drain() {
  if (running) return
  running = true
  while (queue.length) await run(queue.shift())
  running = false
}
createInterface({ input: process.stdin })
  .on('line', (line) => {
    try {
      enqueue(JSON.parse(line))
    } catch {
      return
    }
    drain()
  })
  .on('close', () => process.exit(0))
