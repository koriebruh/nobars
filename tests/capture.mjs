// The shared Firefox itself: its picture, its sound, what its pages may not do, and that it ends.
// Starts everything it needs. Needs ffmpeg (to look at the stream) and Linux or macOS (`ps`).
import { execFileSync, spawnSync } from 'node:child_process'
import { createSocket } from 'node:dgram'
import { once } from 'node:events'
import { createServer, connect } from 'node:net'
import { networkInterfaces } from 'node:os'
import assert from 'node:assert/strict'

process.env.NOBAR_FIXTURE = new URL('./fixture/route.mjs', import.meta.url).href
const { openBrowser } = await import('../browser/session.mjs')
const { install } = await import('../browser/firefox.mjs')
await install(console.log)

const step = (text) => console.log('ok', text)
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
async function until(what, check, ms = 20000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (check()) return
  assert.fail('waited too long for ' + what)
}

// someone in the room who reads everything at once
const viewer = (vp8) => ({
  readyState: 1,
  bufferedAmount: 0,
  vp8,
  got: [],
  send(message) {
    this.acked = this.sent
    this.got.push({ at: performance.now(), type: message[0], data: Buffer.from(message.subarray(1)) })
  },
})
const host = viewer(false)
const room = { members: new Set([host]) }
let info = {}
const errors = []
const send = (_viewer, message) => {
  if (message.type !== 'browser') return
  info = message
  if (message.error) errors.push(message.error)
}
const ffmpeg = (input, ...args) => {
  const { status, stdout, stderr } = spawnSync('ffmpeg', ['-v', 'error', ...args, 'pipe:1'], { input, maxBuffer: 1e9 })
  assert.equal(status, 0, String(stderr))
  return stdout
}
// Opus packets in an Ogg file, a page for each packet
function ogg(packets) {
  const head = Buffer.from('OpusHead\x01\x02\0\0\x80\xbb\0\0\0\0\0', 'latin1'),
    tags = Buffer.from('OpusTags\0\0\0\0\0\0\0\0', 'latin1')
  return Buffer.concat(
    [head, tags, ...packets].map((packet, n) => {
      const page = Buffer.alloc(27)
      page.write('OggS')
      page[5] = n ? 0 : 2
      page.writeUInt32LE(Math.max(0, n - 1) * 960, 6)
      page.writeUInt32LE(n, 18)
      const sizes = [...Array(Math.floor(packet.length / 255)).fill(255), packet.length % 255]
      page[26] = sizes.length
      const whole = Buffer.concat([page, Buffer.from(sizes), packet])
      let crc = 0
      for (const byte of whole) {
        crc ^= byte << 24
        for (let bit = 0; bit < 8; bit++) crc = (crc << 1) ^ (crc < 0 ? 0x04c11db7 : 0)
      }
      whole.writeUInt32LE(crc >>> 0, 22)
      return whole
    }),
  )
}
function ivf(frames) {
  const head = Buffer.alloc(32)
  head.write('DKIF\0\0\x20\0VP80', 'latin1')
  head.writeUInt16LE(1280, 12)
  head.writeUInt16LE(720, 14)
  head.writeUInt32LE(60, 16)
  head.writeUInt32LE(1, 20)
  return Buffer.concat([
    head,
    ...frames.flatMap((frame, n) => {
      const size = Buffer.alloc(12)
      size.writeUInt32LE(frame.length)
      size.writeUInt32LE(n, 4)
      return [size, frame]
    }),
  ])
}

const seconds = 5
async function watch(who = host) {
  who.got = []
  await sleep(seconds * 1000)
  return who.got
}
// how many different pictures a second, and that they show the page with this colour
function checkPicture(got, color, least, vp8) {
  const [delta, key] = vp8 ? [0, 1] : [3, 4]
  const video = got.filter(({ type }) => type !== 2)
  assert.ok(video.every(({ type }) => type === delta || type === key), 'a format nobody asked for')
  const keys = video.filter(({ type }) => type === key)
  const gaps = keys.slice(1).map(({ at }, i) => at - keys[i].at)
  assert.ok(keys.length >= seconds - 1 && Math.max(...gaps) < 1600, `key frames after ${gaps.map(Math.round)} ms`)
  // whoever joins starts at a key frame, so that has to be enough
  const frames = video.slice(video.indexOf(keys[0])).map(({ data }) => data)
  const raw = ffmpeg(
    vp8 ? ivf(frames) : Buffer.concat(frames),
    ...['-f', vp8 ? 'ivf' : 'h264', '-i', 'pipe:0', '-fps_mode', 'passthrough', '-vf', 'crop=1280:720,scale=64:36:flags=area'],
    ...['-f', 'rawvideo', '-pix_fmt', 'rgb24'],
  )
  const size = 64 * 36 * 3
  const pictures = Array.from({ length: raw.length / size }, (_, n) => raw.subarray(n * size, (n + 1) * size))
  for (const corner of [0, size - 3])
    for (const picture of [pictures[0], pictures.at(-1)])
      picture.subarray(corner, corner + 3).forEach((value, i) => {
        const wanted = parseInt(color.slice(i * 2, i * 2 + 2), 16)
        assert.ok(Math.abs(value - wanted) < 40, `colour ${[...picture.subarray(corner, corner + 3)]}, not ${color}`)
      })
  const covered = (got.at(-1).at - keys[0].at) / 1000
  const rate = pictures.filter((picture, n) => !n || !picture.equals(pictures[n - 1])).length / covered
  assert.ok(rate > least, `only ${rate.toFixed(1)} pictures a second`)
  return `${rate.toFixed(0)} pictures a second, key frames at most ${Math.max(...gaps).toFixed(0)} ms apart`
}
function checkSound(got, tone) {
  const packets = got.filter(({ type }) => type === 2).map(({ data }) => data)
  const rate = packets.length / seconds
  assert.ok(rate > 45 && rate < 55, rate + ' sound packets a second')
  const raw = ffmpeg(ogg(packets), ...['-f', 'ogg', '-i', 'pipe:0', '-ac', '1', '-ar', '48000', '-f', 'f32le'])
  const samples = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)).subarray(4800)
  const peak = samples.reduce((a, b) => Math.max(a, Math.abs(b)), 0)
  assert.ok(peak > 0.05, 'silence, peak ' + peak)
  let waves = 0
  for (let i = 1; i < samples.length; i++) waves += samples[i - 1] < 0 && samples[i] >= 0
  const heard = (waves * 48000) / samples.length
  assert.ok(Math.abs(heard - tone) < tone * 0.05, `${heard.toFixed(0)} Hz, not ${tone}`)
  return `${rate} sound packets a second, ${heard.toFixed(0)} Hz`
}
async function open(url, ms) {
  await sleep(150) // the room ignores a second page within 120 ms
  if (info.active) room.browser.command({ action: 'navigate', url })
  else assert.ok(openBrowser(room, url, send), 'the shared browser does not start')
  // a page may add to its address at once
  await until(url, () => info.url.startsWith(url) && !info.loading, ms)
}
const click = (x, y) => {
  for (const phase of ['down', 'up']) room.browser.command({ action: 'pointer', phase, x, y })
}
async function go(url) {
  await open(url)
  host.got = []
  await until('picture and sound of ' + url, () => [2, 4].every((type) => host.got.some((m) => m.type === type)))
  await sleep(1500) // the first second of a page is allowed to stutter
}
const descendants = () => {
  const all = execFileSync('ps', ['-eo', 'pid=,ppid=,comm='], { encoding: 'utf8' })
    .trim()
    .split('\n')
    .map((line) => /(\d+)\s+(\d+)\s+(.*)/.exec(line).slice(1))
  const found = []
  for (const parents = [String(process.pid)]; parents.length; )
    for (const [pid, , name] of all.filter(([, parent]) => parent === parents[0]).concat([[parents.shift()]]))
      if (name && name !== 'ps') {
        found.push({ pid: +pid, name })
        parents.push(pid)
      }
  return found
}
const alive = ({ pid }) => {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}

// Counts whoever gets through to this computer: from itself, and by its address in the local network.
let visits = 0
const own = Object.values(networkInterfaces())
  .flat()
  .find((n) => n.family === 'IPv4' && !n.internal)?.address
const doors = []
const hosts = []
for (const address of ['127.0.0.1', '::1', own].filter(Boolean)) {
  const door = createServer((socket) => {
    visits++
    socket.on('error', () => {})
    socket.destroy()
  })
  door.on('error', (e) => console.log('not tried:', e.message))
  door.listen(0, address)
  if (!(await Promise.race([once(door, 'listening'), once(door, 'error')])).length) {
    const { port } = door.address()
    await once(connect(port, address), 'close')
    // WebTransport comes over UDP
    const hatch = createSocket(address.includes(':') ? 'udp6' : 'udp4').on('message', () => visits++)
    hatch.bind(port, address)
    await once(hatch, 'listening')
    hatch.send('knock', port, address)
    doors.push(hatch)
    hosts.push((address.includes(':') ? `[${address}]` : address) + ':' + port)
    if (address === '127.0.0.1') hosts.push('localhost:' + port)
    doors.push(door)
  }
}
await until('the counting of visits', () => visits === doors.length)
visits = 0

let processes = []
try {
  const first = 'https://nobar.test/capture?tone=440&color=204080&hosts=' + hosts
  await go(first)
  processes = descendants()
  assert.ok(processes.some(({ name }) => /firefox/i.test(name)), 'no Firefox among ' + processes.map(({ name }) => name))
  let got = await watch()
  step('picture: ' + checkPicture(got, '204080', 40))
  step('sound: ' + checkSound(got, 440))

  // in the frame, then next to it
  click(145 / 1280, 120 / 720)
  click(0.5, 0.9)
  await until('the answers of the page', () => info.url.includes('answers='))
  const answers = JSON.parse(new URL(info.url).searchParams.get('answers'))
  console.log(answers)
  for (const [place, all] of Object.entries(answers))
    for (const [what, answer] of Object.entries(all)) assert.equal(answer, 'NotAllowedError', `${what} (${place})`)
  step('no recording by a page or a frame in it')
  assert.equal(visits, 0, 'a page reached this computer')
  step('no way to ' + hosts.join(', '))

  await go('https://other.test/capture?tone=880&color=802040')
  got = await watch()
  step('another site: ' + checkPicture(got, '802040', 40) + ', ' + checkSound(got, 880))

  // the sound of a video takes another way through Firefox than the tones above
  for (const page of ['video', 'late']) {
    await go('https://nobar.test/' + page)
    await sleep(2000) // the late one has to have started
    step(`a video${page === 'late' ? ' added later' : ''}: ` + checkSound(await watch(), 660))
  }

  await open('https://nobar.test/still')
  await sleep(2000)
  got = await watch()
  const sent = got.filter(({ type }) => type !== 2).length / seconds
  assert.ok(sent < 10, sent + ' pictures a second of a page where nothing moves')
  step(`a still page: ${sent} pictures a second, ` + checkPicture(got, 'ddeeff', 0))

  const guest = viewer(true)
  room.members.add(guest)
  room.browser.stream(guest)
  await go('https://nobar.test/capture?tone=440&color=208040')
  processes.push(...descendants())
  got = await watch(guest)
  step('a viewer with VP8: ' + checkPicture(got, '208040', 24, true) + ', ' + checkSound(got, 440))
  room.members.delete(guest)

  const evil = (what) => open('https://nobar.test/evil?do=' + what)
  const outcome = async () => {
    await until('what came of ' + info.url, () => info.url.includes('&what='))
    return new URL(info.url).searchParams.get('what')
  }
  await evil('print')
  await outcome()
  await open('https://nobar.test/still')
  step('printing does not hold up the next page')

  await evil('flood')
  assert.equal(await outcome(), 'flooding')
  const sounds = (await watch()).filter(({ type }) => type === 2).length / seconds
  // more than a page has by itself, or there was no flood; the limit counts whole seconds
  assert.ok(sounds > 70 && sounds <= 120, sounds + ' sound packets a second')
  step(`a page that floods the room gets ${sounds} packets a second through`)

  await evil('store')
  const stored = await outcome()
  assert.match(stored, /^QuotaExceededError after \d+ MB$/)
  step('a page that stores 300 MB: ' + stored)

  await evil('thief')
  const before = info.tabs.length
  click(0.5, 0.5)
  assert.equal(await outcome(), '__nobarOpen')
  await sleep(3000)
  assert.equal(info.tabs.length, before + 1, 'a page opened tabs by itself')
  click(0.5, 0.5) // now the key does work, once: it was the right one
  await until('the tab after a click', () => info.tabs.length === before + 2, 5000)
  await sleep(3000)
  assert.equal(info.tabs.length, before + 2, 'more than one tab for a click')
  step('a stolen key opens no tab without a click')

  await evil('loop')
  await sleep(2000)
  errors.length = 0
  const hung = Date.now()
  await open('https://nobar.test/still', 45000)
  assert.ok(errors.some((e) => e.includes('terputus')), 'nobody was told: ' + errors)
  processes.push(...descendants())
  step(`a page that hangs is left behind after ${Math.round((Date.now() - hung) / 1000)} s`)
} finally {
  room.browser?.stop()
  for (const door of doors) door.close()
}
await until('Firefox to end', () => !processes.some(alive), 8000).catch((e) => {
  throw Error(e.message + ': ' + processes.filter(alive).map(({ pid, name }) => pid + ' ' + name))
})
assert.deepEqual(descendants(), [])
step(`${new Set(processes.map(({ pid }) => pid)).size} processes, none left`)
