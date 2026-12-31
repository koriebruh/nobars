// The second way into a room. Some internet providers and ad blockers do not let people reach the room
// server's own address, so the page falls back to this Vercel function, on the address it was loaded from.
// It passes messages on to NOBAR_WS_ORIGIN, to nowhere else, and keeps nothing.
import http from 'node:http'
import { WebSocket, WebSocketServer } from 'ws'

const upstream = process.env.NOBAR_WS_ORIGIN
const key = (process.env.RELAY_KEY || '').trim()
if (!key) console.error('RELAY_KEY is not set: the room server counts all visitors from here as one address')
const limits = {
  sockets: 200, // per instance
  message: 64000, // what the room server accepts
  early: 20, // messages kept while the room server is being reached
  waiting: 1_000_000, // bytes a slow side may leave unread, as in the room server
  // Vercel ends a function after 300 seconds; closing before that lets the page come back in order
  life: 285000,
}
// 1005 and 1006 mean "no code": they cannot be sent on
function close(socket, code) {
  socket.close(code === 1000 || (code >= 3000 && code < 5000) ? code : 1001)
  // ws waits 30 seconds for the other side to agree
  setTimeout(() => socket.terminate(), 2000).unref()
}
const ours = ({ headers }) => {
  try {
    return new URL(headers.origin).host === headers.host
  } catch {
    return false
  }
}

const server = http.createServer((_, res) => res.writeHead(404).end('Not found'))
const visitors = new WebSocketServer({ server, maxPayload: limits.message, perMessageDeflate: false, verifyClient: ({ req }) => !!upstream && ours(req) })
visitors.on('connection', (visitor, req) => {
  visitor.on('error', () => {})
  if (visitors.clients.size > limits.sockets) return close(visitor, 1001)
  // a room on a friend's own computer, behind the same room server
  const pipe = /^\/api\/room\?pipe=([a-f0-9]{20})$/.exec(req.url)?.[1]
  const room = new WebSocket(upstream + (pipe ? '/pipe/' + pipe : '/room'), {
    origin: 'https://nobars.jamalkya.lol',
    perMessageDeflate: false,
    handshakeTimeout: 8000,
    headers: {
      'User-Agent': String(req.headers['user-agent'] || '').slice(0, 300),
      // the room server counts per visitor; without the key it counts everybody here as one address
      ...(key && { 'X-Relay-Key': key, 'X-Relay-For': String(req.headers['x-real-ip'] || '') }),
    },
  })
  const early = []
  visitor.on('message', (data, binary) => {
    // what still arrives while a socket closes is dropped
    if (visitor.readyState !== WebSocket.OPEN) return
    if (binary) return visitor.terminate()
    if (room.readyState === WebSocket.CONNECTING) {
      if (early.length >= limits.early) return visitor.terminate()
      early.push(data.toString())
    } else if (room.readyState === WebSocket.OPEN) {
      if (room.bufferedAmount > limits.waiting) return visitor.terminate()
      room.send(data.toString())
    }
  })
  room.on('open', () => early.splice(0).forEach((text) => room.send(text)))
  room.on('message', (data, binary) => {
    if (visitor.bufferedAmount > limits.waiting) visitor.terminate()
    else visitor.send(data, { binary })
  })
  room.on('error', (error) => console.error('room server:', error.message))
  const timer = setTimeout(() => close(visitor, 1001), limits.life)
  room.on('close', (code) => close(visitor, code))
  visitor.on('close', () => {
    clearTimeout(timer)
    early.length = 0
    if (room.readyState === WebSocket.CONNECTING) room.terminate()
    else close(room, 1000)
  })
})
export default server
