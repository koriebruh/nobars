import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { WebSocketServer } from 'ws'
import { openBrowser, webURL, speeds } from './browser/session.mjs'
import { searchYouTube } from './yt.mjs'
import { createRooms } from './rooms.mjs'
import { timingSafeEqual } from 'node:crypto'
// People per room. Raise with NOBAR_MAX_USERS; video calls are peer to peer, so each extra person costs upload.
const maxUsers = Math.max(2, Number(process.env.NOBAR_MAX_USERS) || 4)
// the same headers and addresses (/admin) as on Vercel
const hosting = JSON.parse(await readFile(new URL('./vercel.json', import.meta.url), 'utf8'))
const security = hosting.headers[0].headers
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
const notFound = await readFile(new URL('./public/404.html', import.meta.url))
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
  const address = req.url.split('?')[0]
  const moved = hosting.redirects.find((r) => r.source === address)
  if (moved) {
    // the browser keeps what follows the # by itself
    res.writeHead(307, { Location: moved.destination + req.url.slice(address.length), 'Cache-Control': 'no-cache' })
    return res.end()
  }
  const path = hosting.rewrites.find((r) => r.source === address)?.destination || address
  const name = path === '/' ? 'index.html' : path.slice(1)
  const type = mime[name.split('.').pop()]
  if (type && /^((booth|home|vision)\/)?[\w-]+\.\w+$/.test(name))
    try {
      const data = await readFile(new URL('./public/' + name, import.meta.url))
      res.setHeader('Content-Type', type)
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
  res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' })
  res.end(notFound)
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
export const { rooms, accept } = createRooms({
  frames,
  iceServers,
  speeds,
  publicOrigin,
  creator,
  limits: { users: maxUsers, rooms: 8 },
  allowBrowser: !publicOrigin || process.env.NOBAR_BROWSER === 'enabled',
  openBrowser,
  webURL,
  searchYouTube,
})
ws.on('connection', (s) => {
  s.on('pong', () => (s.alive = true))
  s.alive = true
  accept(s)
})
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
server.listen(process.env.PORT || 3000, '127.0.0.1')
