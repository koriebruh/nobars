import { createTabs } from './tabs.mjs'
import { firefox } from 'playwright-core'
import { spawn, execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { readdirSync } from 'node:fs'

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
// One message per frame: [type][data] with type 0 = VP8 delta, 1 = VP8 key, 2 = Opus packet,
// 3 = H.264 delta, 4 = H.264 key.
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
// x264 writes FLV because every frame comes length-prefixed, so it is sent the moment it is encoded.
// Viewers get plain Annex B (start codes, parameter sets before each key frame).
const startCode = Buffer.from([0, 0, 0, 1])
function flv(buffered, state) {
  if (!state.done) {
    if (buffered.length < 13) return buffered
    buffered = buffered.subarray(13)
    state.done = true
  }
  while (buffered.length >= 11) {
    const size = buffered.readUIntBE(1, 3)
    if (buffered.length < 15 + size) break
    const video = buffered[0] === 9,
      body = buffered.subarray(11, 11 + size)
    buffered = buffered.subarray(15 + size)
    if (!video) continue
    if (body[1] === 0) {
      // AVC configuration record: SPS list, then PPS list
      const sets = []
      let at = 10
      for (let list = 0; list < 2; list++) {
        let count = body[at++] & (list ? 0xff : 0x1f)
        while (count--) {
          const length = body.readUInt16BE(at)
          sets.push(startCode, body.subarray(at + 2, at + 2 + length))
          at += 2 + length
        }
      }
      state.sets = Buffer.concat(sets)
    } else if (body[1] === 1) {
      const key = body[0] >> 4 === 1,
        parts = key ? [state.sets] : []
      for (let at = 5; at + 4 <= body.length; ) {
        const length = body.readUInt32BE(at)
        parts.push(startCode, body.subarray(at + 4, at + 4 + length))
        at += 4 + length
      }
      emit(key ? 4 : 3, Buffer.concat(parts))
    }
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
// One parser per output: the first on stdout, a second one on file descriptor 3.
function encode(args, parsers, failed) {
  const proc = spawn('ffmpeg', ['-nostdin', '-loglevel', 'error', ...args], {
    stdio: ['ignore', 'pipe', 'inherit', ...(parsers.length > 1 ? ['pipe'] : [])],
  })
  parsers.forEach((parse, i) => {
    const state = { packets: 0 }
    let pending = Buffer.alloc(0)
    proc.stdio[i ? 3 : 1].on('data', (data) => {
      if (!encoders.includes(proc)) return
      pending = parse(pending.length ? Buffer.concat([pending, data]) : data, state)
    })
  })
  proc.on('exit', () => {
    if (encoders.includes(proc)) failed ? failed() : process.exit(1)
  })
  return proc
}
// Only changed pictures are encoded (at least two a second): a still page or a 24 fps film must not
// make every viewer decode 60 frames a second. A key frame still comes every second.
// The machine's video chip, when the server passed one in, takes H.264 off the processor. It is
// tried once at start: without a chip, or when it refuses, the processor encodes as before.
let chip = (() => {
  try {
    const node = '/dev/dri/' + readdirSync('/dev/dri').find((n) => n.startsWith('renderD'))
    // recent Intel chips only have the low power encoder, older ones only the other
    for (const lowPower of ['1', '0'])
      try {
        execFileSync(
          'ffmpeg',
          [
            ...['-loglevel', 'quiet', '-vaapi_device', node, '-f', 'lavfi', '-i', 'color=s=1280x720'],
            ...['-frames:v', '5', '-vf', 'format=nv12,hwupload', '-c:v', 'h264_vaapi'],
            ...['-low_power', lowPower, '-rc_mode', 'CBR', '-b:v', '5000k', '-f', 'null', '-'],
          ],
          { timeout: 8000 },
        )
        return { node, lowPower }
      } catch {}
  } catch {}
})()
const changed = 'mpdecimate=max=30:hi=0:lo=0:frac=1,format='
const colour = ['-color_primaries', 'smpte170m', '-color_trc', 'smpte170m', '-colorspace', 'smpte170m']
// H.264 is decoded by hardware on phones; VP8 is for a viewer whose browser cannot play H.264
const codecs = {
  h264: (rate) => [
    ...(chip
      ? ['-c:v', 'h264_vaapi', '-low_power', chip.lowPower, '-rc_mode', 'CBR', '-bf', '0', '-level', '32']
      : ['-c:v', 'libx264', '-preset', 'superfast', '-tune', 'zerolatency', '-coder', '0', '-level', '3.2']),
    ...['-profile:v', 'high', '-threads', '4', ...colour, '-b:v', rate, '-maxrate', rate, '-bufsize', rate],
    ...['-f', 'flv'],
  ],
  vp8: (rate) => [
    ...['-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-threads', '2'],
    ...['-lag-in-frames', '0', '-auto-alt-ref', '0', '-error-resilient', '1', '-b:v', rate, '-f', 'ivf'],
  ],
}
async function stream(bitrate = 5000, wanted = []) {
  // one video encoder per format somebody in the room needs
  const formats = Object.keys(codecs).filter((codec) => wanted.includes?.(codec))
  if (!formats.length) formats.push('h264')
  const old = encoders
  encoders = []
  // one that already ended will not say 'close' again, and waiting for it would hang the queue
  await Promise.all(
    old.filter((proc) => proc.exitCode === null && proc.signalCode === null).map((proc) => {
      const stopped = once(proc, 'close')
      proc.kill('SIGKILL')
      return stopped
    }),
  )
  process.stdout.write(Buffer.alloc(4)) // empty message: viewers reset their decoders
  const input = ['-probesize', '32', '-analyzeduration', '0', '-thread_queue_size', '8']
  const hardware = chip && formats.includes('h264')
  // The screen is grabbed and compared once, however many formats are encoded from it.
  const graph =
    // converted once: straight to what the chip reads when it is the only output
    '[0:v]' + changed + (hardware && formats.length === 1 ? 'nv12' : 'yuv420p') +
    (formats.length > 1 ? ',split=2' : ',null') +
    formats.map((codec) => '[' + codec + 'in]').join('') +
    formats
      .map((codec) => ';[' + codec + 'in]' + (hardware && codec === 'h264' ? 'format=nv12,hwupload' : 'null') + '[' + codec + ']')
      .join('')
  encoders = [
    encode(
      [
        ...(hardware ? ['-vaapi_device', chip.node] : []),
        // one filter thread: split over every core they mostly wait on each other, at 3x the CPU
        ...['-filter_complex_threads', '1'],
        ...input,
        ...['-f', 'x11grab', '-video_size', '1280x720', '-framerate', '60', '-draw_mouse', '0', '-i', ':99'],
        ...['-filter_complex', graph],
        ...formats.flatMap((codec, i) => [
          ...['-map', '[' + codec + ']', '-fps_mode', 'passthrough', '-g', '60'],
          ...['-force_key_frames', 'expr:gte(t,n_forced*1)'],
          ...codecs[codec](bitrate + 'k'),
          ...['-flush_packets', '1', i ? 'pipe:3' : 'pipe:1'],
        ]),
      ],
      formats.map((codec) => (codec === 'h264' ? flv : ivf)),
      // a chip that passed the trial can still refuse the real stream: carry on without it
      hardware &&
        (() => {
          console.error('video chip failed, encoding on the processor')
          chip = undefined
          enqueue({ action: 'stream', bitrate, codecs: wanted })
          drain()
        }),
    ),
    encode(
      [
        ...input,
        ...['-f', 'pulse', '-fragment_size', '1920', '-i', 'watch.monitor'],
        ...['-c:a', 'libopus', '-b:a', '96k', '-ac', '2', '-ar', '48000'],
        ...['-application', 'lowdelay', '-frame_duration', '20', '-page_duration', '20000', '-f', 'ogg'],
        ...['-flush_packets', '1', 'pipe:1'],
      ],
      [ogg],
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
        await stream(m.bitrate, m.codecs)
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
