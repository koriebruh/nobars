// The room server on Cloudflare's free plan: rooms.mjs inside one Durable Object. No shared browser.
// The free plan never bills; going over a daily quota only stops the server until 00:00 UTC, so
// the limits here keep one spammer from using up everybody's day.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { createRooms } from '../rooms.mjs'
import { speeds } from '../media.js'
import frames from '../public/booth/layout.json'

const defaults = { open: true, maxRooms: 20, maxUsers: 4 }
const limits = {
  socketsPerAddress: 8,
  connectsPerMinute: 30,
  roomsPerTenMinutes: 5,
  connectsPerDay: 5000,
  messagesPerDay: 1_000_000,
  // one address cannot use up everybody's day alone
  connectsPerAddressPerDay: 600,
  messagesPerAddressPerDay: 100_000,
}
// an IPv6 subscriber holds a whole /64, so that is what counts as one address
function addressKey(ip) {
  if (!ip.includes(':')) return ip
  const [head, tail = ''] = ip.split('::')
  const a = head ? head.split(':') : [],
    b = tail ? tail.split(':') : []
  return [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b].slice(0, 4).join(':')
}

// the seat the admin takes in a room: derived, so it needs no storage and nobody else can compute it
const adminSeat = (env, key) =>
  env.ADMIN_KEY ? createHmac('sha256', env.ADMIN_KEY).update(key).digest('hex').slice(0, 32) : undefined
function isAdmin(env, request) {
  const digest = (value) => createHash('sha256').update(value).digest()
  const given = request.headers.get('Authorization') || ''
  return !!env.ADMIN_KEY && timingSafeEqual(digest(given), digest('Bearer ' + env.ADMIN_KEY))
}
const cors = (env) => ({
  'Access-Control-Allow-Origin': env.WEB_ORIGIN,
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Cache-Control': 'no-store',
})

// a page for people who end up here in a browser; its look and artwork come from the web app
const page = (env, status, art, title, text) =>
  new Response(
    `<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} — Nobar's</title><link rel="stylesheet" href="${env.WEB_ORIGIN}/style.css"><link rel="stylesheet" href="${env.WEB_ORIGIN}/error.css"><body class="oops"><main><img src="${env.WEB_ORIGIN}/${art}" alt="" width="320" height="220"><h1>${title}</h1><p>${text}</p><a class="primary" href="${env.WEB_ORIGIN}/">Kembali ke beranda</a></main>`,
    {
      status,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': `default-src 'none'; style-src ${env.WEB_ORIGIN}; img-src ${env.WEB_ORIGIN}; font-src ${env.WEB_ORIGIN}; base-uri 'none'; frame-ancestors 'none'`,
      },
    },
  )

// what rooms.mjs expects of a `ws` socket, on top of a Cloudflare WebSocket
class Socket {
  constructor(ws, ip, onMessage, onClose) {
    this.ws = ws
    this.ip = ip
    this.readyState = 1
    // Workers do not say how much is still queued. Count what went out since the last word from the
    // page instead, so a page that stopped reading is cut.
    // ponytail: a client that talks but never reads is not caught (the sender's rate cap bounds it);
    // an in-band acknowledgement would catch it.
    this.bufferedAmount = 0
    this.seen = Date.now()
    this.handlers = { message: [], close: [], error: [] }
    this.gone = () => {
      if (this.readyState === 3) return
      this.readyState = 3
      for (const fn of [...this.handlers.close]) fn()
      onClose(this)
    }
    ws.addEventListener('message', ({ data }) => {
      if (this.readyState !== 1) return
      this.seen = Date.now()
      this.bufferedAmount = 0
      if (!onMessage()) return this.close(4012)
      if (typeof data !== 'string' || data.length > 64000) return this.close(4008)
      for (const fn of [...this.handlers.message]) fn(data)
    })
    ws.addEventListener('close', this.gone)
    ws.addEventListener('error', this.gone)
  }
  on(event, fn) {
    this.handlers[event]?.push(fn)
  }
  once(event, fn) {
    const wrapped = (data) => {
      this.handlers[event].splice(this.handlers[event].indexOf(wrapped), 1)
      fn(data)
    }
    this.on(event, wrapped)
  }
  send(text) {
    try {
      this.ws.send(text)
      this.bufferedAmount += text.length
    } catch {
      this.gone()
    }
  }
  close(code = 1000) {
    try {
      this.ws.close(code)
    } catch {}
    this.gone()
  }
  terminate() {
    this.close(1000)
  }
}

export class Hub {
  constructor(ctx, env) {
    this.ctx = ctx
    this.env = env
    this.sockets = new Set()
    this.recent = new Map() // per address: timestamps of what is rate limited
    this.limits = { users: defaults.maxUsers, rooms: defaults.maxRooms }
    this.closed = new Map() // rooms the admin closed: the invite link must not reopen them at once
    ctx.blockConcurrencyWhile(() => this.load())
  }
  async load() {
    this.config = { ...defaults, ...(await this.ctx.storage.get('config')) }
    this.usage = (await this.ctx.storage.get('usage')) || {}
    this.apply()
    this.hub = createRooms({
      frames,
      iceServers: [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }],
      speeds,
      publicOrigin: this.env.WEB_ORIGIN,
      creator: () => true, // anyone may open a room here
      limits: this.limits,
      staff: (key, token) => token === adminSeat(this.env, key),
      admit: (s, key) =>
        Date.now() - this.closed.get(key) < 3600000
          ? 4013
          : !this.config.open
            ? 4011
            : this.allow(s.ip, 'room', 600000, limits.roomsPerTenMinutes)
              ? 0
              : 4008,
      // rooms survive a restart of this object, so an invite link keeps working
      onRoom: (key, host) => this.ctx.storage.put('room:' + key, { host, at: Date.now() }),
      onDrop: (key) => this.ctx.storage.delete('room:' + key),
    })
    const saved = [...(await this.ctx.storage.list({ prefix: 'room:' }))].sort((a, b) => b[1].at - a[1].at)
    const kept = []
    for (const [name, { host, at, closed }] of saved) {
      const key = name.slice(5),
        age = Date.now() - at
      if (closed && age < 3600000) this.closed.set(key, at)
      else if (!closed && age < 86400000 && kept.length < this.limits.rooms) kept.push([key, host])
      else await this.ctx.storage.delete(name)
    }
    for (const [key, host] of kept.reverse()) this.hub.restore(key, host)
  }
  apply() {
    this.limits.users = this.config.maxUsers
    this.limits.rooms = this.config.maxRooms
  }
  // true while this address did `what` fewer than `max` times in the last `ms`
  allow(ip, what, ms, max) {
    const key = what + ' ' + ip,
      now = Date.now()
    if (this.recent.size > 5000) this.recent.clear()
    const times = (this.recent.get(key) || []).filter((t) => now - t < ms)
    if (times.length >= max) return false
    this.recent.set(key, [...times, now])
    return true
  }
  today() {
    const day = new Date().toISOString().slice(0, 10)
    if (this.usage.day !== day) this.usage = { day, connections: 0, messages: 0, by: {} }
    return this.usage
  }
  save() {
    return this.ctx.storage.put('usage', this.usage)
  }
  async fetch(request) {
    const url = new URL(request.url)
    const ip = addressKey(request.headers.get('CF-Connecting-IP') || 'local')
    return url.pathname.startsWith('/admin/') ? this.admin(request, url.pathname) : this.join(ip)
  }
  join(ip) {
    const usage = this.today()
    const [client, server] = Object.values(new WebSocketPair())
    server.accept()
    usage.by ||= {}
    // an address is remembered only once let in, so refused strangers cannot grow the stored map
    const mine = usage.by[ip] || { connections: 0, messages: 0 }
    const refused =
      usage.connections >= limits.connectsPerDay ||
      usage.messages >= limits.messagesPerDay ||
      mine.connections >= limits.connectsPerAddressPerDay ||
      mine.messages >= limits.messagesPerAddressPerDay
        ? 4012
        : [...this.sockets].filter((s) => s.ip === ip).length >= limits.socketsPerAddress ||
            this.sockets.size >= this.limits.rooms * this.limits.users + 8 ||
            !this.allow(ip, 'connect', 60000, limits.connectsPerMinute)
          ? 4008
          : 0
    if (refused) server.close(refused)
    else {
      usage.by[ip] = mine
      mine.connections++
      if (++usage.connections % 20 === 0) this.save()
      const socket = new Socket(
        server,
        ip,
        () => {
          const usage = this.today()
          usage.by ||= {}
          const mine = (usage.by[ip] ||= { connections: 0, messages: 0 })
          if (++usage.messages % 2000 === 0) this.save()
          return ++mine.messages <= limits.messagesPerAddressPerDay && usage.messages <= limits.messagesPerDay
        },
        (s) => {
          this.sockets.delete(s)
          if (!this.sockets.size) {
            clearInterval(this.reaper)
            this.reaper = null
            this.save()
          }
        },
      )
      this.sockets.add(socket)
      // there is no protocol ping here: a page sends one every 12 seconds, or once a minute when hidden
      this.reaper ||= setInterval(() => {
        for (const s of this.sockets) if (Date.now() - s.seen > 90000) s.close(1000)
      }, 30000)
      this.hub.accept(socket)
    }
    return new Response(null, { status: 101, webSocket: client })
  }
  // the outer Worker has already checked the admin key
  async admin(request, path) {
    const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: cors(this.env) })
    const digest = (value) => createHash('sha256').update(value).digest()
    // the room key is the invitation secret: lists carry its hash, only joining reveals it
    const id = (key) => digest(key).toString('hex').slice(0, 10)
    if (request.method === 'GET' && path === '/admin/state')
      return reply(200, {
        config: this.config,
        usage: { connections: this.today().connections, messages: this.today().messages },
        limits: { connections: limits.connectsPerDay, messages: limits.messagesPerDay },
        rooms: [...this.hub.rooms].map(([key, room]) => ({
          id: id(key),
          title: room.title,
          people: [...room.members].map((s) => ({
            id: s.id,
            name: s.info.name,
            mic: s.info.mic,
            cam: s.info.cam,
            host: s.token === room.host,
          })),
        })),
      })
    const body = request.method === 'POST' ? await request.json().catch(() => null) : null
    if (path === '/admin/config' && body) {
      const within = (value, min, max, old) => (Number.isInteger(value) && value >= min && value <= max ? value : old)
      this.config = {
        open: typeof body.open === 'boolean' ? body.open : this.config.open,
        maxRooms: within(body.maxRooms, 1, 50, this.config.maxRooms),
        maxUsers: within(body.maxUsers, 2, 4, this.config.maxUsers),
      }
      this.apply()
      await this.ctx.storage.put('config', this.config)
      return reply(200, this.config)
    }
    if (path === '/admin/attach' && body) {
      for (const key of this.hub.rooms.keys())
        if (id(key) === body.room) return reply(200, { room: key, token: adminSeat(this.env, key) })
      return reply(404, { error: 'Ruang tidak ditemukan' })
    }
    if (path === '/admin/close' && body) {
      for (const [key, room] of this.hub.rooms) {
        if (id(key) !== body.room) continue
        if (body.person) {
          const target = [...room.members].find((c) => c.id === body.person)
          // without its host nobody has control, so the host leaves only with the whole room
          if (target?.token === room.host) return reply(400, { error: 'Pemilik ruang hanya bisa keluar dengan menutup ruang' })
          if (target) this.hub.ban(room, target, 4013)
        } else {
          for (const c of [...room.members]) c.close(4013)
          this.hub.drop(key)
          this.closed.set(key, Date.now())
          await this.ctx.storage.put('room:' + key, { at: Date.now(), closed: true })
        }
        return reply(200, {})
      }
      return reply(404, { error: 'Ruang tidak ditemukan' })
    }
    return reply(404, { error: 'Tidak ada' })
  }
}

export default {
  async fetch(request, env) {
    try {
      return await route(request, env)
    } catch (error) {
      console.error(error)
      return page(env, 500, 'error.svg', 'Proyektornya ngadat', 'Ada yang salah di server. Coba lagi sebentar lagi.')
    }
  },
}

function route(request, env) {
  const { pathname } = new URL(request.url)
  // strangers are turned away here, before they cost the Durable Object anything
  if (pathname.startsWith('/admin/')) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env) })
    if (!isAdmin(env, request))
      return new Response('{"error":"Kunci admin salah"}', { status: 401, headers: cors(env) })
  } else if (pathname !== '/room')
    return page(env, 404, '404.svg', 'Filmnya nggak ketemu', 'Halaman yang kamu cari tidak ada di server ini.')
  else if (
    request.headers.get('Upgrade') !== 'websocket' ||
    request.headers.get('Origin') !== env.WEB_ORIGIN
  )
    return new Response('Not found', { status: 404 })
  return env.HUB.get(env.HUB.idFromName('hub'), { locationHint: 'apac' }).fetch(request)
}
