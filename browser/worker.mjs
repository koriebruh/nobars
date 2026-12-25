import { createTabs } from './tabs.mjs'
import { firefox } from 'playwright-core'
import { spawn, execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { once } from 'node:events'

const status = (data) => process.stderr.write('NOBAR ' + JSON.stringify(data) + '\n')
const width = 1280,
  height = 720
const browser = await firefox.launch({
  headless: false,
  proxy: { server: 'http://127.0.0.1:18080' },
  args: ['--kiosk'],
  firefoxUserPrefs: {
    'browser.fullscreen.autohide': true,
    'browser.fullscreen.animate': false,
    'browser.tabs.warnOnClose': false,
    'browser.shell.checkDefaultBrowser': false,
    'browser.translations.enable': false,
    'media.autoplay.default': 0,
    'media.autoplay.blocking_policy': 0,
    'media.peerconnection.enabled': false,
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
    'browser.sessionstore.resume_from_crash': false,
  },
})
const context = await browser.newContext({
  viewport: null,
  acceptDownloads: false,
  locale: 'id-ID',
  permissions: [],
})
const page = await context.newPage()
await page.bringToFront()
const fullscreen = () => innerWidth === 1280 && innerHeight === 720
await page.waitForTimeout(300)
if (!(await page.evaluate(fullscreen))) {
  execFileSync('xdotool', ['key', 'F11'])
  await page.waitForFunction(fullscreen, null, { timeout: 4000 }).catch(async () => {
    console.error('Viewport', await page.evaluate(() => [innerWidth, innerHeight, outerWidth, outerHeight]))
    process.exit(1)
  })
}
const tabs = await createTabs(context, page, status)
page.on('crash', () => process.exit(12))
page.on('close', () => process.exit(13))
page.on('download', (d) => d.cancel().catch(() => {}))
// One message per frame: [type][data] with type 0 = VP8 delta, 1 = VP8 key, 2 = Opus packet.
// Video and audio are separate processes so neither waits in a muxer for the other.
let encoders = []
function emit(type, data) {
  const header = Buffer.alloc(5)
  header.writeUInt32BE(data.length + 1)
  header[4] = type
  process.stdout.write(Buffer.concat([header, data]))
}
function ivf(buffered, start) {
  // 32 byte file header, then per frame: size (4), pts (8), payload.
  if (!start.done) {
    if (buffered.length < 32) return buffered
    buffered = buffered.subarray(32)
    start.done = true
  }
  while (buffered.length >= 12) {
    const size = buffered.readUInt32LE()
    if (buffered.length < 12 + size) break
    const frame = buffered.subarray(12, 12 + size)
    emit(frame[0] & 1 ? 0 : 1, frame)
    buffered = buffered.subarray(12 + size)
  }
  return buffered
}
function ogg(buffered, state) {
  while (buffered.length >= 27) {
    const count = buffered[26]
    if (buffered.length < 27 + count) break
    const lacing = buffered.subarray(27, 27 + count)
    const size = lacing.reduce((a, b) => a + b, 0)
    if (buffered.length < 27 + count + size) break
    let at = 27 + count,
      length = 0
    for (const part of lacing) {
      length += part
      if (part === 255) continue
      const packet = buffered.subarray(at, at + length)
      // The first two packets are the OpusHead and OpusTags headers.
      if (++state.packets > 2) emit(2, packet)
      at += length
      length = 0
    }
    buffered = buffered.subarray(27 + count + size)
  }
  return buffered
}
function encode(args, parse) {
  const proc = spawn('ffmpeg', ['-nostdin', '-loglevel', 'error', ...args, '-flush_packets', '1', 'pipe:1'], {
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const state = { packets: 0 }
  let pending = Buffer.alloc(0)
  proc.stdout.on('data', (data) => {
    if (!encoders.includes(proc)) return
    pending = parse(pending.length ? Buffer.concat([pending, data]) : data, state)
  })
  proc.on('exit', () => {
    if (encoders.includes(proc)) process.exit(1)
  })
  return proc
}
async function stream(bitrate = 5000) {
  const old = encoders
  encoders = []
  await Promise.all(
    old.map((proc) => {
      const stopped = once(proc, 'close')
      proc.kill('SIGKILL')
      return stopped
    }),
  )
  process.stdout.write(Buffer.alloc(4)) // empty message: viewers reset their decoders
  const input = ['-probesize', '32', '-analyzeduration', '0', '-thread_queue_size', '8']
  encoders = [
    encode(
      [
        ...input,
        ...['-f', 'x11grab', '-video_size', '1280x720', '-framerate', '60', '-draw_mouse', '0'],
        ...['-i', ':99', '-vf', 'format=yuv420p', '-c:v', 'libvpx', '-deadline', 'realtime'],
        ...['-cpu-used', '8', '-threads', '8', '-lag-in-frames', '0', '-auto-alt-ref', '0'],
        ...['-error-resilient', '1', '-g', '60', '-b:v', bitrate + 'k', '-f', 'ivf'],
      ],
      ivf,
    ),
    encode(
      [
        ...input,
        ...['-f', 'pulse', '-fragment_size', '1920', '-i', 'watch.monitor'],
        ...['-c:a', 'libopus', '-b:a', '96k', '-ac', '2', '-ar', '48000'],
        ...['-application', 'lowdelay', '-frame_duration', '20', '-page_duration', '20000', '-f', 'ogg'],
      ],
      ogg,
    ),
  ]
}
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
        await stream(m.bitrate)
        break
      case 'pointer':
        await mouse.move(m.x * (width - 1), m.y * (height - 1))
        if (m.phase === 'down' && !held) {
          held = true
          await mouse.down()
        }
        if (m.phase === 'up' && held) {
          held = false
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
