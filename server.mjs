import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { WebSocketServer } from 'ws'
import { openBrowser, webURL, speeds } from './browser/session.mjs'
import { searchYouTube } from './yt.mjs'
import { directSource } from './media.js'
import { createHash, randomBytes, timingSafeEqual, randomUUID } from 'node:crypto'
const rooms = new Map()
// People per room. Raise with NOBAR_MAX_USERS; video calls are peer to peer, so each extra person costs upload.
const maxUsers = Math.max(2, Number(process.env.NOBAR_MAX_USERS) || 4)
const security = JSON.parse(await readFile(new URL('./vercel.json', import.meta.url), 'utf8')).headers[0]
  .headers
const publicOrigin = process.env.NOBAR_PUBLIC_ORIGIN || ''
const webOrigin = process.env.NOBAR_WEB_ORIGIN || ''
const creatorKey = process.env.NOBAR_HOST_KEY || ''
if (
  publicOrigin &&
  (!publicOrigin.startsWith('https://') ||
    new URL(publicOrigin).origin !== publicOrigin ||
    !/^[a-f0-9]{64}$/.test(creatorKey))
)
  throw Error('Public mode requires an exact HTTPS NOBAR_PUBLIC_ORIGIN and random 64-hex NOBAR_HOST_KEY')
function allowed(req) {
  const local =
    ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) &&
    /^(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?$/.test(req.headers.host)
  // NOBAR_WEB_ORIGIN lets a hosted copy of the web app (Vercel) use this server too
  return publicOrigin
    ? req.headers.origin === publicOrigin || (!!webOrigin && req.headers.origin === webOrigin)
    : local && req.headers.origin === 'http://' + req.headers.host
}
function creator(value) {
  return (
    !publicOrigin ||
    (typeof value === 'string' &&
      /^[a-f0-9]{64}$/.test(value) &&
      timingSafeEqual(Buffer.from(value), Buffer.from(creatorKey)))
  )
}

// the booth frames that exist, as listed for the browser
const frames = JSON.parse(await readFile(new URL('./public/booth/layout.json', import.meta.url), 'utf8'))
const mime = {
  txt: 'text/plain',
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  woff2: 'font/woff2',
  webp: 'image/webp',
  wasm: 'application/wasm',
  svg: 'image/svg+xml',
  json: 'application/json',
  tflite: 'application/octet-stream',
  m4a: 'audio/mp4',
}
const server = createServer(async (req, res) => {
  for (const { key, value } of security) res.setHeader(key, value)
  if (publicOrigin) {
    res.writeHead(404)
    return res.end()
  }
  const path = req.url.split('?')[0]
  const name = path === '/' ? 'index.html' : path.slice(1)
  const type = mime[name.split('.').pop()]
  if (type && /^((booth|vision)\/)?[\w-]+\.\w+$/.test(name))
    try {
      const data = await readFile(new URL('./public/' + name, import.meta.url))
      res.setHeader('Content-Type', type)
      res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
      // the segmentation model and runtime are big and change only with a dependency upgrade
      res.setHeader('Cache-Control', name.startsWith('vision/') && /\.(wasm|tflite)$/.test(name) ? 'max-age=86400' : 'no-cache')
      res.setHeader('Accept-Ranges', 'bytes')
      const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/)
      if (range) {
        const start = +range[1],
          end = Math.min(+range[2] || data.length - 1, data.length - 1)
        if (start > end) {
          res.writeHead(416)
          return res.end()
        }
        res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${data.length}` })
        return res.end(data.subarray(start, end + 1))
      }
      return res.end(data)
    } catch {}
  res.writeHead(404)
  res.end()
})
const ws = new WebSocketServer({ noServer: true, maxPayload: 64000, perMessageDeflate: false })
let upgrades = 0
setInterval(() => (upgrades = 0), 10000).unref()
server.on('upgrade', (req, socket, head) => {
  if (req.url !== '/room' || !allowed(req) || ws.clients.size >= maxUsers * 9 || ++upgrades > 40 + maxUsers * 8)
    return socket.destroy()
  ws.handleUpgrade(req, socket, head, (s) => ws.emit('connection', s, req))
})
const iceServers = [{ urls: 'stun:stun.l.google.com:19302' }]
if (process.env.TURN_URL)
  iceServers.push({
    urls: process.env.TURN_URL,
    username: process.env.TURN_USER,
    credential: process.env.TURN_PASSWORD,
  })
const tokenPattern = /^[a-f0-9]{32}$/
function validSource(src) {
  if (typeof src !== 'string' || src.length >= 2048) return false
  if (src === 'demo' || src === '' || /^yt:[\w-]{11}$/.test(src)) return true
  if (!/^https:\/\//.test(src)) return false
  try {
    const url = new URL(src)
    return (
      !url.username &&
      !url.password &&
      !url.port &&
      url.hostname.includes('.') &&
      !/^[\d.]+$/.test(url.hostname) &&
      !/\.(local|internal|localhost)$/i.test(url.hostname) &&
      /\.(mp4|webm)$/i.test(url.pathname)
    )
  } catch {
    return false
  }
}
// a connection that cannot take what it is sent is cut, not buffered without end
const send = (client, data) =>
  client.bufferedAmount > 8e6 ? client.terminate() : client.send(JSON.stringify(data))
function roles(room) {
  for (const c of room.members) {
    send(c, {
      type: 'roles',
      host: c.token === room.host,
      // the owner keeps control even while somebody else has it too
      control: c.token === room.controller || c.token === room.host,
      shared: !room.owner ? '' : c === room.owner ? 'me' : 'peer',
      holder: [...room.members].find((m) => m.token === room.controller)?.id,
      sharer: room.owner?.id,
      armed: room.armed,
    })
  }
}
// A watch page in the shared browser moves to the direct player, unless its embed already refused.
function autoDirect(room, url) {
  const src = directSource(url)
  if (!room.browser || !src?.startsWith('yt:') || room.noDirect.has(src)) return
  room.browser.stop()
  room.state = { src, pos: 0, play: true, at: Date.now(), speed: 1 }
  for (const c of room.members) send(c, { type: 'state', state: room.state })
}
function inputEvent(e) {
  if (!e) return
  const unit = (n) => Number.isFinite(n) && n >= 0 && n <= 1
  const delta = (n) => Number.isFinite(n) && Math.abs(n) <= 4096
  const { kind, x, y, dx, dy, key } = e
  if (kind === 'click' && unit(x) && unit(y)) return { kind, x, y }
  if (kind === 'scroll' && delta(dx) && delta(dy)) return { kind, dx, dy }
  if (
    kind === 'key' &&
    typeof key === 'string' &&
    /^(?:[^\p{C}]|Enter|Backspace|ArrowUp|ArrowDown|ArrowLeft|ArrowRight)$/u.test(key)
  ) {
    return { kind, key }
  }
}

ws.on('connection', (s, req) => {
  s.on('error', () => s.terminate())
  s.on('pong', () => (s.alive = true))
  s.alive = true
  const deadline = setTimeout(() => s.close(4003), 8000)
  s.once('close', () => clearTimeout(deadline))
  s.once('message', (raw) => {
    clearTimeout(deadline)
    let auth
    try {
      auth = JSON.parse(raw)
    } catch {
      return s.close(4003)
    }
    if (auth?.type !== 'auth' || typeof auth.token !== 'string' || !tokenPattern.test(auth.token))
      return s.close(4003)
    const key = auth.room
    if (typeof key !== 'string' || !tokenPattern.test(key)) return s.close(4003)
    if (!rooms.has(key)) {
      if (auth.create !== true) return s.close(4005)
      // nothing changes for somebody who may not create a room
      if (!creator(auth.creator)) return s.close(4003)
      // at the limit, the oldest empty room makes way
      if (rooms.size >= 8)
        for (const [other, room] of rooms)
          if (!room.members.size) {
            clearTimeout(room.timer)
            room.browser?.stop()
            rooms.delete(other)
            break
          }
      if (rooms.size >= 8) return s.close(4003)
    }
    s.vp8 = auth.vp8 === true
    s.rejoin = auth.rejoin === true
    s.tab = typeof auth.tab === 'string' && tokenPattern.test(auth.tab) ? auth.tab : ''
    join(s, key, auth.token)
  })
})

const diagnostics = new Set(['call-failed', 'call-disconnected', 'camera-stalled', 'camera-muted'])

function join(s, key, token) {
  const room = rooms.get(key) ?? {
    members: new Set(),
    title: 'Movie Night',
    state: { src: '', pos: 0, at: Date.now(), play: false },
    allowBrowser: !publicOrigin || process.env.NOBAR_BROWSER === 'enabled',
    host: token,
    controller: token,
    owner: null,
    armed: false,
    noDirect: new Set(),
    guests: new Set(),
    banned: new Set(),
    tabs: new Map(),
  }
  if (room.banned.has(token)) return s.close(4009)
  const old = [...room.members].find((c) => c.token === token)
  // a page reconnecting after another tab of the same person took over stays out
  if (s.rejoin && room.tabs.has(token) && room.tabs.get(token) !== s.tab) return s.close(4010)
  if (old) {
    old.leave()
    old.close(4010)
    setTimeout(() => old.terminate(), 1000).unref()
  }
  // Keep the creator's seat available even during a temporary disconnect.
  if (token !== room.host) {
    if (room.hostTimer && !room.guests.has(token)) return s.close(4002)
    // one seat always stays free for the host
    if ([...room.members].filter((c) => c.token !== room.host).length >= maxUsers - 1) return s.close(4002)
  }
  s.token = token
  if (s.tab) room.tabs.set(token, s.tab)
  s.id = randomBytes(6).toString('hex')
  const host = token === room.host
  if (host) {
    clearTimeout(room.hostTimer)
    room.hostTimer = null
  } else if (room.guests.size < 100) room.guests.add(token)
  rooms.set(key, room)
  clearTimeout(room.timer)
  const broadcast = (data, all = false) =>
    room.members.forEach((c) => {
      if (all || s !== c) send(c, data)
    })
  const taken = new Set([...room.members].map((c) => c.seat))
  s.seat = 1
  while (taken.has(s.seat)) s.seat++
  const fallback = s.seat === 1 ? 'Teman' : 'Teman ' + s.seat
  // the same for this person across reconnects, without giving their seat token away
  const uid = createHash('sha256').update(token).digest('hex').slice(0, 12)
  s.info = { id: s.id, uid, name: fallback, mic: false, cam: false }
  send(s, {
    type: 'init',
    publicOrigin,
    title: room.title,
    state: room.state,
    id: s.id,
    peers: [...room.members].map((c) => c.info),
    max: maxUsers,
    now: Date.now(),
    iceServers,
  })
  room.members.add(s)
  broadcast({ type: 'join', peer: s.info })
  roles(room)
  if (room.browser) {
    send(s, room.browser.info)
    room.browser.stream(s)
  }
  let count = 0,
    bytes = 0
  const reset = setInterval(() => {
    count = 0
    bytes = 0
  }, 1000)
  s.on('message', (raw) => {
    if (s.readyState !== 1) return
    if (++count > 240 || (bytes += raw.length) > 192000) return s.close(4008)
    try {
      const m = JSON.parse(raw),
        type = m.type
      const control = room.controller === token || host
      if (type === 'ack' && Number.isSafeInteger(m.bytes)) return void (s.acked = m.bytes)
      if (type === 'ping') return send(s, { type, now: Date.now(), time: m.time })
      if (type === 'profile') {
        const given = String(m.name).trim().slice(0, 24)
        s.info = { id: s.id, uid, name: given && given !== 'Teman' ? given : fallback, mic: !!m.mic, cam: !!m.cam }
        broadcast({ type, peer: s.info })
      }
      if (type === 'title' && host && m.title.trim())
        broadcast({ type, title: (room.title = m.title.trim().slice(0, 36)) }, true)
      if (type === 'chat' && m.text.trim()) broadcast({ type, text: m.text.trim().slice(0, 800), name: s.info.name })
      if (type === 'rtc') {
        // signalling goes to one person only
        const target = [...room.members].find((c) => c !== s && c.id === m.to)
        if (target)
          send(target, {
            type,
            from: s.id,
            candidate: m.candidate,
            description: m.description,
            active: m.active,
            restart: m.restart,
          })
      }
      // this viewer's browser needs the shared browser in VP8 instead of H.264
      if (type === 'codec' && m.vp8 === true && !s.vp8) {
        s.vp8 = true
        room.browser?.stream(s)
      }
      if (type === 'askControl' && !control && Date.now() - (s.lastAsk || 0) > 5000) {
        s.lastAsk = Date.now()
        const boss = [...room.members].find((c) => c.token === room.host)
        if (boss && boss !== s) send(boss, { type, id: s.id, name: s.info.name })
      }
      if (type === 'booth' && Object.hasOwn(frames, m.template + '-' + m.count)) {
        const retake = m.only !== undefined
        // one list of people per photo box, one to three in each
        const boxes =
          Array.isArray(m.who) &&
          m.who.length === m.count &&
          m.who.every(
            (box) =>
              Array.isArray(box) &&
              box.length >= 1 &&
              box.length <= 3 &&
              new Set(box).size === box.length &&
              box.every((id) => [...room.members].some((c) => c.id === id)),
          )
        const valid =
          boxes &&
          [3, 5, 10].includes(m.seconds) &&
          (!retake ||
            (Number.isInteger(m.only) &&
              m.only >= 0 &&
              m.only < m.count &&
              typeof m.session === 'string' &&
              m.session.length <= 40))
        // one countdown at a time; whoever is too early is told, so the button never seems dead
        if (valid && Date.now() - (room.lastBooth || 0) <= 2500) send(s, { type, wait: true })
        else if (valid) {
          room.lastBooth = Date.now()
          const who = new Set(m.who.flat())
          const session = retake ? m.session : randomUUID()
          // only the chosen people, and whoever started it, get the countdown
          for (const c of room.members)
            if (c === s || who.has(c.id))
              send(c, {
                type,
                template: m.template,
                count: m.count,
                seconds: m.seconds,
                who: m.who,
                session,
                only: retake ? m.only : undefined,
                from: s.info.name,
              })
        }
      }
      if (type === 'ytsearch') {
        const q = typeof m.q === 'string' ? m.q.trim() : ''
        if (!control || !q || q.length > 200 || Date.now() - (s.lastSearch || 0) < 1500) return
        s.lastSearch = Date.now()
        const reply = (items, error) => {
          if (s.readyState === 1) send(s, { type: 'ytresults', q: m.q, items, error })
        }
        searchYouTube(q).then(
          (items) => reply(items),
          () => reply([], 'Pencarian YouTube gagal. Coba lagi atau buka lewat browser.'),
        )
      }
      if (type === 'ytfail' && control && /^yt:[\w-]{11}$/.test(m.src)) {
        if (room.noDirect.size >= 50) room.noDirect.delete(room.noDirect.values().next().value)
        room.noDirect.add(m.src)
      }
      if (type === 'exit' && host) {
        room.browser?.stop()
        return
      }
      if (type === 'browser') {
        if (m.action === 'close' && (control || host)) {
          room.browser?.stop()
          return
        }
        if (!control || room.owner) return
        if (room.browser) return room.browser.command(m)
        if (m.action !== 'navigate') return
        // the owner pays for the machine: nobody starts the browser while the owner is away
        if (![...room.members].some((c) => c.token === room.host))
          return send(s, { type: 'browser', active: false, error: 'Tunggu pemilik ruang tersambung lagi.' })
        const url = webURL(m.url)
        const reject = (error) => send(s, { type: 'browser', active: false, error })
        if (!url) return reject('Gunakan alamat HTTPS tanpa kredensial atau port khusus.')
        if (!room.allowBrowser) return reject('Browser bersama butuh server di laptop atau VPS. Buat ruang lewat link server itu.')
        if (!openBrowser(room, url, send, (next) => autoDirect(room, next)))
          return reject('Browser sedang dipakai ruang lain atau dinonaktifkan.')
        if (room.state.play) {
          const now = Date.now()
          room.state.pos += (Math.max(0, now - room.state.at) / 1000) * (room.state.speed || 1)
          room.state.at = now
          room.state.play = false
          broadcast({ type: 'state', state: room.state }, true)
        }
        return
      }
      if (type === 'grant' && host && typeof m.to === 'string') {
        const target = [...room.members].find((c) => c.id === m.to)
        if (target) {
          room.browser?.write({ action: 'release' })
          room.controller = target.token
          roles(room)
        }
      }
      if (type === 'diag' && diagnostics.has(m.what) && Date.now() - (s.lastDiag || 0) > 10000) {
        s.lastDiag = Date.now()
        console.warn(new Date().toISOString(), 'seat', s.seat, m.what)
      }
      if (type === 'kick' && host && typeof m.to === 'string') {
        const target = [...room.members].find((c) => c.id === m.to && c.token !== room.host)
        if (target) {
          room.banned.add(target.token)
          room.guests.delete(target.token)
          // out of the room now, not when the closing handshake is done
          target.leave()
          target.close(4009)
          // a client that ignores the close is cut anyway
          setTimeout(() => target.terminate(), 1000).unref()
        }
      }
      if (type === 'share' && m.on === true) {
        if (room.owner !== s && (!control || room.browser || room.owner))
          return send(s, { type: 'stopShare' })
        room.owner = s
        if (room.state.play) {
          const now = Date.now()
          room.state.pos += (Math.max(0, now - room.state.at) / 1000) * (room.state.speed || 1)
          room.state.at = now
          room.state.play = false
          broadcast({ type: 'state', state: room.state }, true)
        }
        broadcast({ type: 'share', on: true })
        roles(room)
      }
      if (
        (type === 'share' && m.on === false && room.owner === s) ||
        (type === 'stopShare' && host && room.owner)
      ) {
        if (type === 'stopShare') send(room.owner, { type: 'stopShare' })
        room.owner = null
        room.armed = false
        broadcast({ type: 'share', on: false }, true)
        roles(room)
      }
      if (type === 'arm' && s === room.owner) {
        room.armed = m.on === true
        roles(room)
      }
      if (type === 'input' && room.controller === s.token && room.owner && s !== room.owner && room.armed) {
        const event = inputEvent(m.event)
        if (event) send(room.owner, { type, event })
      }
      if (
        type === 'state' &&
        control &&
        (m.src !== '' || !m.play) &&
        !room.owner &&
        Number.isFinite(m.pos) &&
        m.pos >= 0 &&
        validSource(m.src)
      ) {
        room.browser?.stop()
        room.state = {
          src: m.src,
          pos: m.pos,
          play: !!m.play,
          at: Date.now(),
          speed: speeds.includes(m.speed) ? m.speed : 1,
        }
        broadcast({ type, state: room.state }, true)
      }
    } catch {}
  })
  s.on('close', () => s.leave())
  s.leave = () => {
    clearInterval(reset)
    if (!room.members.delete(s)) return
    room.browser?.write({ action: 'release' })
    // stop encoding a format nobody has come back for; a phone that only dropped costs no restart
    setTimeout(() => {
      const left = [...room.members]
      if (left.length && !left.some((c) => !!c.vp8 === !!s.vp8)) room.browser?.stream()
    }, 30000).unref()
    if (host && room.browser) {
      room.hostTimer = setTimeout(() => {
        room.browser?.stop()
        room.hostTimer = null
      }, 30000)
    }
    if (room.owner === s) {
      room.owner = null
      broadcast({ type: 'share', on: false })
    }
    if (!room.owner) room.armed = false
    if (room.controller === token) room.controller = room.host
    broadcast({ type: 'leave', id: s.id })
    roles(room)
    // whoever leaves last, an empty room must not keep a browser running. The room itself stays:
    // a phone that switched apps to send the invitation has to find it again.
    if (!room.members.size)
      room.timer = setTimeout(() => {
        room.browser?.stop()
        room.timer = setTimeout(() => rooms.delete(key), 29 * 60000)
      }, 60000)
  }
}
setInterval(
  () =>
    ws.clients.forEach((s) => {
      if (!s.alive) return s.terminate()
      s.alive = false
      s.ping()
    }),
  // a phone that froze or lost its signal is gone within 20 seconds
  10000,
).unref()
// Without this the Firefox container outlives the server and keeps its memory.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
  process.once(signal, () => {
    server.close() // free the port right away
    const open = [...rooms.values()].filter((room) => room.browser)
    for (const room of open) room.browser.stop()
    setTimeout(() => process.exit(0), open.length ? 3000 : 0)
  })
// a hosting platform needs NOBAR_LISTEN=0.0.0.0; at home only the tunnel may reach the server
server.listen(process.env.PORT || 3000, process.env.NOBAR_LISTEN || '127.0.0.1')
