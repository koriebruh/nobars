// The second way into a room. Some internet providers and ad blockers do not let people reach the room
// server's own address, so the page falls back to this Vercel function, on the address it was loaded from.
// It passes messages on to NOBAR_WS_ORIGIN, to nowhere else, and keeps nothing.
import http from 'node:http'
import { WebSocket, WebSocketServer } from 'ws'

const upstream = process.env.NOBAR_WS_ORIGIN
const limits = {
  sockets: 200, // per instance
  message: 64000, // what the room server accepts
  early: 20, // messages kept while the room server is being reached
  // Vercel ends a function after 300 seconds; closing before that lets the page come back in order
  life: 285000,
}
// 1005 and 1006 mean "no code": they cannot be sent on
const close = (socket, code) => (code === 1000 || (code >= 3000 && code < 5000) ? socket.close(code) : socket.close(1001))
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
  if (visitors.clients.size > limits.sockets) return visitor.close(1013)
  const room = new WebSocket(upstream + '/room', {
    origin: 'https://nobars.vercel.app',
    perMessageDeflate: false,
    handshakeTimeout: 8000,
    headers: {
      'User-Agent': String(req.headers['user-agent'] || '').slice(0, 300),
      // the room server counts per visitor; without the key it counts everybody here as one address
      ...(process.env.RELAY_KEY && { 'X-Relay-Key': process.env.RELAY_KEY, 'X-Relay-For': String(req.headers['x-real-ip'] || '') }),
    },
  })
  const early = []
  visitor.on('message', (data, binary) => {
    if (binary) return visitor.close(1003)
    if (room.readyState === WebSocket.OPEN) room.send(data.toString())
    else if (early.push(data.toString()) > limits.early) visitor.close(1008)
  })
  room.on('open', () => early.splice(0).forEach((text) => room.send(text)))
  room.on('message', (data, binary) => visitor.send(data, { binary }))
  room.on('error', (error) => console.error('room server:', error.message))
  const timer = setTimeout(() => visitor.close(1001), limits.life)
  room.on('close', (code) => close(visitor, code))
  visitor.on('close', () => {
    clearTimeout(timer)
    if (room.readyState === WebSocket.CONNECTING) room.terminate()
    else room.close(1000)
  })
})
export default server
