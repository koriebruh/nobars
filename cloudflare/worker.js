// The room server on Cloudflare's free plan: rooms.mjs inside one Durable Object. No shared browser.
// The free plan never bills; going over a daily quota only stops the server until 00:00 UTC, so
// the limits here keep one spammer from using up everybody's day. They cannot save Worker requests:
// whatever reaches this file, refused or not, has already cost one.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { createRooms } from '../rooms.mjs'
import { BINARY, CLOSE, LARGEST, MARK, OPEN, TEXT, VISITORS, pack, unpack } from '../pipe.mjs'
import { speeds } from '../media.js'
import { deviceOf, kinds, pages, readFeedback, topics } from '../feedback.js'
import frames from '../public/booth/layout.json'

// What the admin page may change: [default, lowest, highest]. Cloudflare's free quotas, per day and per
// account: 100,000 Worker requests, 100,000 Durable Object requests (one per connection or admin call,
// and one per 20 incoming messages), 100,000 rows written, 13,000 GB-s. The highest connection and
// message budgets together cost 60,000 requests and about 41,000 rows (a connection writes at most four:
// open a room, drop it, ban, and save the usage). One object awake all day costs 11,060 GB-s.
const numbers = {
  maxRooms: [20, 1, 50],
  maxUsers: [4, 2, 4],
  connectionsPerDay: [5000, 100, 10_000],
  messagesPerDay: [1_000_000, 10_000, 1_000_000],
  // one address cannot use up everybody's day alone
  connectionsPerAddress: [600, 20, 2000],
  messagesPerAddress: [100_000, 1000, 300_000],
  roomsPerAddress: [5, 1, 20], // in ten minutes
}
const switches = ['open', 'chat', 'booth', 'share']
const defaults = {
  ...Object.fromEntries(switches.map((name) => [name, true])),
  ...Object.fromEntries(Object.entries(numbers).map(([name, [value]]) => [name, value])),
}
const limits = {
  socketsPerAddress: 8,
  connectsPerMinute: 30,
  knocksPerMinute: 60, // counted before the Durable Object, which each knock would cost a request
}
// Servers on people's own computers, reached through here when they have no address of their own. All they
// and their visitors send is counted apart, at most 25,000 requests a day: with the 55,000 of the demo rooms
// at their usual settings that is where visitors stop (`quota`).
const pipes = {
  open: 10,
  perAddress: 2,
  messagesPerDay: 500_000,
  messagesPerAddress: 350_000, // of the server, with all its visitors
  messagesPerVisitor: 200_000, // of one address, so a visitor cannot use up the day of the server
  // An object has 128 MB. Workers do not say what is still queued, so both sides confirm what they read (`mark`).
  unread: 2e6, // bytes for one visitor; the server itself holds back at 400,000
  unreadTogether: 8e6, // for one address with servers and all their visitors, those who left too
  unreadEverywhere: 40e6, // for everybody
  answer: 20000, // ms a server has to confirm
  forget: 30000, // ms until the bytes of somebody who left are surely gone
  mark: 600_000, // bytes until the next question
  text: 64000, // bytes of one message of a visitor
  // in ten seconds: messages and bytes
  visitor: [600, 1e6],
  server: [1500, 25e6],
}
// "Kasih masukan". One that is let in writes at most three rows: itself, the usage, and the one it replaces.
const feedback = {
  bytes: 8000, // of one request
  perMinute: 10, // tries of one address, counted before the Durable Object
  perTenMinutes: 3,
  perAddress: 10, // a day
  perDay: 200, // of everybody
  stored: 500,
}
// Whatever the settings say, visitors stop at `stop`: the rest of the quota is for the admin page.
const quota = { requests: 100_000, stop: 80_000 }

// true while `who` did this fewer than `max` times in the last `ms`
function allow(recent, who, ms, max) {
  const now = Date.now()
  if (recent.size > 5000) recent.clear()
  const times = (recent.get(who) || []).filter((t) => now - t < ms)
  if (times.length >= max) return false
  recent.set(who, [...times, now])
  return true
}
const digest = (value) => createHash('sha256').update(value).digest()
const same = (given, secret) => timingSafeEqual(digest(given || ''), digest(secret))
// api/room.js on the site passes visitors on; with our key it may say for whom, so the limits stay per person
function address(request, env) {
  const { headers } = request
  const relayed = env.RELAY_KEY && same(headers.get('X-Relay-Key'), env.RELAY_KEY) && headers.get('X-Relay-For')
  return addressKey((relayed || headers.get('CF-Connecting-IP') || 'local').slice(0, 45))
}
// ponytail: per isolate, so approximate; Cloudflare's rate limit binding counts per location instead
const knocks = new Map()
// the day's quota is used up: for a minute at a time nobody but the admin is let through to the object
let fullUntil = 0
// closing after accepting is the only way to tell a page why; it would retry a plain HTTP error
function turnAway(code, headers) {
  const [client, server] = Object.values(new WebSocketPair())
  server.accept()
  server.close(code)
  return new Response(null, { status: 101, webSocket: client, headers })
}
// the kind of device only, for the log
const device = (request) => /Android|iPhone|iPad|Windows|Macintosh|Linux/.exec(request.headers.get('User-Agent') || '')?.[0] || 'other'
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
  return !!env.ADMIN_KEY && same(request.headers.get('Authorization'), 'Bearer ' + env.ADMIN_KEY)
}
// WEB_ORIGIN lists the addresses of the web app, the main one first
const sites = (env) => env.WEB_ORIGIN.split(' ')
const cors = (env, origin) => ({
  'Access-Control-Allow-Origin': sites(env).includes(origin) ? origin : sites(env)[0],
  Vary: 'Origin',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Cache-Control': 'no-store',
  // each preflight is a request of its own
  'Access-Control-Max-Age': '7200',
})

// a page for people who end up here in a browser; its look and artwork come from the web app
const page = (env, status, art, title, text) => {
  const site = sites(env)[0]
  return new Response(
    `<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} — Nobar's</title><link rel="stylesheet" href="${site}/style.css"><link rel="stylesheet" href="${site}/error.css"><body class="oops"><main><img src="${site}/${art}" alt="" width="320" height="220"><h1>${title}</h1><p>${text}</p><a class="primary" href="${site}/">Kembali ke beranda</a></main>`,
    {
      status,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': `default-src 'none'; style-src ${site}; img-src ${site}; font-src ${site}; base-uri 'none'; frame-ancestors 'none'`,
      },
    },
  )
}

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
    this.limits = {}
    this.off = {}
    this.pipes = new Map() // name: the connection of a server and its visitors
    this.unread = 0 // bytes sent through pipes and not confirmed
    this.owing = new Map() // the same per address of the server
    this.closed = new Map() // rooms the admin closed: the invite link must not reopen them at once
    ctx.blockConcurrencyWhile(() => this.load())
  }
  async load() {
    const said = await this.ctx.storage.list({ prefix: 'feedback:' })
    this.feedback = new Map([...said.values()].sort((a, b) => a.at - b.at).map((one) => [one.id, one])) // the oldest first
    this.feedbackChanged = Date.now()
    this.config = { ...defaults, ...(await this.ctx.storage.get('config')) }
    // written by an older version, it may lack a count
    const { journal = [], ...usage } = (await this.ctx.storage.get('usage')) || {}
    this.journal = journal
    this.usage = { connections: 0, messages: 0, piped: 0, requests: 0, by: {}, feedback: {}, ...usage }
    this.apply()
    this.hub = createRooms({
      frames,
      iceServers: [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }],
      speeds,
      // no publicOrigin: a page invites with the address it was opened on
      creator: () => true, // anyone may open a room here
      limits: this.limits,
      off: this.off,
      staff: (key, token) => token === adminSeat(this.env, key),
      admit: (s, key) =>
        Date.now() - this.closed.get(key) < 3600000
          ? 4013
          : !this.config.open
            ? 4011
            : allow(this.recent, 'room ' + s.ip, 600000, this.config.roomsPerAddress)
              ? 0
              : 4008,
      // rooms survive a restart of this object, so an invite link keeps working
      onRoom: (key, room) => this.ctx.storage.put('room:' + key, room),
      onDrop: (key) => this.ctx.storage.delete('room:' + key),
      // for the admin page: why did two people not meet? Kept in memory, written along with the usage.
      log: (entry) => {
        this.journal = [...this.journal, { at: Date.now(), ...entry }].slice(-60)
      },
    })
    const saved = [...(await this.ctx.storage.list({ prefix: 'room:' }))].sort((a, b) => b[1].at - a[1].at)
    const kept = []
    for (const [name, room] of saved) {
      const { at, closed } = room,
        key = name.slice(5),
        age = Date.now() - at
      if (closed && age < 3600000) this.closed.set(key, at)
      else if (!closed && age < 86400000 && kept.length < this.limits.rooms) kept.push([key, room])
      else await this.ctx.storage.delete(name)
    }
    for (const [key, room] of kept.reverse()) this.hub.restore(key, room)
  }
  apply() {
    this.limits.users = this.config.maxUsers
    this.limits.rooms = this.config.maxRooms
    this.off.noChat = !this.config.chat
    this.off.noBooth = !this.config.booth
    this.off.noShare = !this.config.share
  }
  today() {
    const day = new Date().toISOString().slice(0, 10)
    if (this.usage.day !== day) this.usage = { day, connections: 0, messages: 0, piped: 0, requests: 0, by: {}, feedback: {} }
    return this.usage
  }
  save() {
    return this.ctx.storage.put('usage', { ...this.usage, journal: this.journal })
  }
  async fetch(request) {
    const { pathname } = new URL(request.url)
    if (++this.today().requests % 500 === 0) this.save()
    if (pathname.startsWith('/admin/')) return this.admin(request, pathname)
    if (pathname === '/feedback') return this.hearFeedback(await request.json())
    const ip = address(request, this.env)
    if (pathname === '/pipe') return this.pipe(ip, request.headers.get('X-Pipe-Secret'))
    return this.join(ip, device(request), pathname.split('/')[2])
  }
  // Durable Object requests used today, as Cloudflare counts them
  spent() {
    const usage = this.today()
    return usage.requests + Math.ceil((usage.messages + usage.piped) / 20)
  }
  // `sendFeedback` below has checked it. `sender` stands for the address, which is not known here.
  async hearFeedback({ sender, ...one }) {
    const usage = this.today(),
      now = Date.now(),
      mine = usage.feedback[sender] || []
    if (this.spent() >= quota.stop) return answer(503, 'Server lagi penuh. Coba lagi besok, ya.', { 'X-Full': '1' })
    // sent again because the first answer got lost
    if (this.feedback.has(one.id)) return answer(200)
    if (mine.length >= feedback.perAddress) return answer(429, 'Masukanmu hari ini sudah banyak. Lanjut besok, ya.')
    if (mine.filter((at) => now - at < 600000).length >= feedback.perTenMinutes)
      return answer(429, 'Masukanmu barusan sudah beberapa. Coba lagi 10 menit lagi, ya.')
    if (Object.values(usage.feedback).flat().length >= feedback.perDay)
      return answer(429, 'Masukan hari ini sudah penuh. Coba lagi besok, ya.')
    const work = []
    if (this.feedback.size >= feedback.stored) {
      const oldest = [...this.feedback.values()].find(({ done }) => done)
      if (!oldest) return answer(503, 'Kotak masukannya lagi penuh. Coba lagi lain hari, ya.')
      work.push(this.dropFeedback(oldest.id))
    }
    // kept with the usage, because this object is often gone again within ten minutes
    usage.feedback[sender] = [...mine, now]
    work.push(this.keepFeedback({ ...one, at: now, done: false }), this.save())
    await Promise.all(work)
    return answer(200)
  }
  keepFeedback(one) {
    this.feedback.set(one.id, one)
    this.feedbackChanged = Date.now()
    return this.ctx.storage.put('feedback:' + one.id, one)
  }
  dropFeedback(id) {
    this.feedback.delete(id)
    this.feedbackChanged = Date.now()
    return this.ctx.storage.delete('feedback:' + id)
  }
  // a server says something every 20 seconds
  dropSilent() {
    for (const pipe of this.pipes.values()) if (Date.now() - pipe.seen > 90000) pipe.drop()
  }
  // What a server sends to one of its visitors. Every so often the page has to repeat a word it can only
  // know by reading that far, so a page that does not read is cut however much it says.
  deliver(pipe, socket, content) {
    if (!this.owe(socket, content, pipe.ip)) return socket.close(1001)
    socket.send(content)
    if (socket.mark || socket.unread < pipes.mark) return
    socket.mark = { word: JSON.stringify({ type: 'mark', n: randomBytes(8).toString('hex') }), size: socket.unread }
    socket.send(socket.mark.word)
  }
  // Counts what is about to be sent as not confirmed. False, and not counted, when that is too much.
  owe(reader, content, ip) {
    const size = Buffer.byteLength(content) + 100,
      owing = (this.owing.get(ip) || 0) + size
    if (reader.unread + size > pipes.unread || owing > pipes.unreadTogether || this.unread + size > pipes.unreadEverywhere) return false
    reader.unread += size
    this.unread += size
    this.owing.set(ip, owing)
    return true
  }
  paid(reader, size, ip) {
    reader.unread -= size
    this.unread -= size
    const owing = this.owing.get(ip) - size
    if (owing) this.owing.set(ip, owing)
    else this.owing.delete(ip)
  }
  // What was sent to somebody who left can still be waiting here.
  forget(reader, ip) {
    if (reader.unread) setTimeout(() => this.paid(reader, reader.unread, ip), pipes.forget)
  }
  // false when somebody says more than an honest page or server would
  calm(speaker, size, [messages, bytes]) {
    const now = Date.now()
    if (now - (speaker.since || 0) > 10000) Object.assign(speaker, { since: now, said: 0, bytes: 0 })
    speaker.bytes += size
    return ++speaker.said <= messages && speaker.bytes <= bytes
  }
  // What a visitor says to the server. False when it is not to be passed on.
  hears(pipe, socket, text) {
    if (text === socket.mark?.word) {
      this.paid(socket, socket.mark.size, pipe.ip)
      socket.mark = null
      return false
    }
    const size = Buffer.byteLength(text)
    if (size <= pipes.text && this.calm(socket, size, pipes.visitor)) return true
    socket.close(4008)
    return false
  }
  // counts a message for a server; false when its share of the day is used up
  piped(ip) {
    const usage = this.today(),
      by = (usage.by[ip] ||= { connections: 0, messages: 0 })
    by.piped = (by.piped || 0) + 1
    if (++usage.piped % 20000 === 0) this.save()
    return !this.pipedOut(ip)
  }
  pipedOut(ip) {
    const usage = this.today()
    return usage.piped >= pipes.messagesPerDay || (usage.by[ip]?.piped || 0) >= pipes.messagesPerAddress || this.spent() >= quota.stop
  }
  // A server on somebody's own computer. Its name follows from a secret, so nobody else can take it.
  pipe(ip, secret) {
    const name = digest(secret).toString('hex').slice(0, 20)
    if (this.pipedOut(ip)) return turnAway(4012)
    this.pipes.get(name)?.drop()
    this.dropSilent()
    const mine = [...this.pipes.values()].filter((pipe) => pipe.ip === ip).length
    if (this.pipes.size >= pipes.open || mine >= pipes.perAddress || !allow(this.recent, 'pipe ' + ip, 60000, 10)) return turnAway(4008)
    const [client, server] = Object.values(new WebSocketPair())
    server.accept()
    server.binaryType = 'arraybuffer'
    const pipe = {
      ip,
      seen: Date.now(),
      unread: 0, // bytes it has not confirmed
      visitors: new Map(),
      next: 0,
      tell: (kind, id, data = '') => {
        if (this.pipes.get(name) !== pipe) return // closed, and accounted for
        const message = pack([{ kind, ids: [id], data }])
        // that somebody came or left is always told: it is small, and the server would keep a ghost
        if (!this.owe(pipe, message, ip) && kind === TEXT) {
          // the server stopped reading, or visitors say more than it can take: then who speaks now goes
          if (Date.now() - pipe.mark?.at > pipes.answer) pipe.drop()
          else pipe.visitors.get(id)?.close(4008)
          return
        }
        try {
          server.send(message)
          if (pipe.mark || pipe.unread < pipes.mark) return
          pipe.mark = { word: randomBytes(8).toString('hex'), size: pipe.unread, at: Date.now() }
          server.send(pack([{ kind: MARK, ids: [0], data: pipe.mark.word }]))
        } catch {
          pipe.drop()
        }
      },
      drop: (code = 1001) => {
        if (this.pipes.get(name) !== pipe) return
        this.pipes.delete(name)
        this.forget(pipe, ip)
        for (const socket of [...pipe.visitors.values()]) socket.close(1001)
        try {
          server.close(code)
        } catch {}
        this.save()
      },
    }
    this.pipes.set(name, pipe)
    server.addEventListener('message', ({ data }) => {
      if (this.pipes.get(name) !== pipe) return
      pipe.seen = Date.now()
      if (!this.piped(ip)) return pipe.drop(4012)
      if (typeof data === 'string' || data.byteLength > LARGEST || !this.calm(pipe, data.byteLength, pipes.server)) return pipe.drop(4008)
      try {
        for (const { kind, ids, data: content } of unpack(new Uint8Array(data))) {
          if (kind === MARK) {
            if (content !== pipe.mark?.word) continue
            this.paid(pipe, pipe.mark.size, ip)
            pipe.mark = null
            continue
          }
          for (const id of ids) {
            const socket = pipe.visitors.get(id)
            if (!socket) continue
            if (kind === CLOSE) socket.close(+content >= 3000 && +content < 5000 ? +content : 1001)
            else if (kind === TEXT || kind === BINARY) this.deliver(pipe, socket, content)
          }
        }
      } catch {
        pipe.drop(4008)
      }
    })
    const gone = () => pipe.drop()
    server.addEventListener('close', gone)
    server.addEventListener('error', gone)
    server.send(new Uint8Array()) // friends can come in
    return new Response(null, { status: 101, webSocket: client })
  }
  join(ip, device, name) {
    const usage = this.today(),
      config = this.config
    // an address is remembered only once let in, so refused strangers cannot grow the stored map
    const mine = usage.by[ip] || { connections: 0, messages: 0 }
    if (this.spent() >= quota.stop) return turnAway(4012, { 'X-Full': '1' })
    if (
      usage.connections >= config.connectionsPerDay ||
      usage.messages >= config.messagesPerDay ||
      mine.connections >= config.connectionsPerAddress ||
      mine.messages >= config.messagesPerAddress
    )
      return turnAway(4012)
    if (
      [...this.sockets].filter((s) => s.ip === ip).length >= limits.socketsPerAddress ||
      this.sockets.size >= this.limits.rooms * this.limits.users + 8 + pipes.open * VISITORS ||
      !allow(this.recent, 'connect ' + ip, 60000, limits.connectsPerMinute)
    )
      return turnAway(4008)
    this.dropSilent()
    const pipe = this.pipes.get(name)
    if (name && !pipe) return turnAway(4014)
    if (pipe?.visitors.size >= VISITORS) return turnAway(4002)
    const [client, server] = Object.values(new WebSocketPair())
    server.accept()
    usage.by[ip] = mine
    mine.connections++
    if (++usage.connections % 20 === 0) this.save()
    const socket = new Socket(
      server,
      ip,
      () => {
        // counted for the server it visits, not against the demo rooms
        if (pipe) {
          const by = (this.today().by[ip] ||= { connections: 0, messages: 0 })
          by.visited = (by.visited || 0) + 1
          return by.visited <= pipes.messagesPerVisitor && this.piped(pipe.ip)
        }
        const usage = this.today()
        const mine = (usage.by[ip] ||= { connections: 0, messages: 0 })
        if (++usage.messages % 2000 === 0) this.save()
        return (
          ++mine.messages <= this.config.messagesPerAddress &&
          usage.messages <= this.config.messagesPerDay &&
          this.spent() <= quota.stop
        )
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
    socket.device = device
    this.sockets.add(socket)
    // there is no protocol ping here: a page sends one every 12 seconds, or once a minute when hidden
    this.reaper ||= setInterval(() => {
      for (const s of this.sockets) if (Date.now() - s.seen > 90000) s.close(1000)
    }, 30000)
    if (pipe) {
      const id = ++pipe.next
      pipe.visitors.set(id, socket)
      Object.assign(socket, { unread: 0, mark: null })
      socket.on('message', (text) => this.hears(pipe, socket, text) && pipe.tell(TEXT, id, text))
      socket.on('close', () => {
        this.forget(socket, pipe.ip)
        if (pipe.visitors.delete(id)) pipe.tell(CLOSE, id)
      })
      pipe.tell(OPEN, id)
    } else this.hub.accept(socket)
    return new Response(null, { status: 101, webSocket: client })
  }
  // today's usage under the name of the setting that limits it; of the addresses only the busiest
  used() {
    const usage = this.today(),
      busiest = (what) => Object.values(usage.by).reduce((most, one) => Math.max(most, one[what]), 0)
    return {
      requests: this.spent(),
      connectionsPerDay: usage.connections,
      messagesPerDay: usage.messages,
      connectionsPerAddress: busiest('connections'),
      messagesPerAddress: busiest('messages'),
      maxRooms: this.hub.rooms.size,
    }
  }
  // the outer Worker has already checked the admin key
  async admin(request, path) {
    const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: cors(this.env, request.headers.get('Origin')) })
    const digest = (value) => createHash('sha256').update(value).digest()
    // the room key is the invitation secret: lists carry its hash, only joining reveals it
    const id = (key) => digest(key).toString('hex').slice(0, 10)
    if (request.method === 'GET' && path === '/admin/state')
      return reply(200, {
        config: this.config,
        bounds: numbers,
        usage: this.used(),
        quota,
        journal: this.journal,
        // the list itself is only asked for when this changes
        feedback: { changed: this.feedbackChanged },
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
    const feedbackList = () => reply(200, { kinds, topics, pages, changed: this.feedbackChanged, items: [...this.feedback.values()].reverse() })
    if (request.method === 'GET' && path === '/admin/feedback') return feedbackList()
    const body = request.method === 'POST' ? await request.json().catch(() => null) : null
    if (request.method === 'POST' && (!body || typeof body !== 'object')) return reply(400, { error: 'Permintaan tidak terbaca' })
    if (path === '/admin/config' && body) {
      const config = { ...this.config }
      for (const name of switches)
        if (name in body) {
          if (typeof body[name] !== 'boolean') return reply(400, { error: name + ' harus nyala atau mati' })
          config[name] = body[name]
        }
      for (const [name, [, min, max]] of Object.entries(numbers))
        if (name in body) {
          if (!Number.isInteger(body[name]) || body[name] < min || body[name] > max)
            return reply(400, { error: `${name} harus angka ${min} sampai ${max}` })
          config[name] = body[name]
        }
      this.config = config
      this.apply()
      this.hub.switched()
      await this.ctx.storage.put('config', this.config)
      return reply(200, this.config)
    }
    if (path === '/admin/feedback' && body) {
      if (body.do === 'clear') {
        await Promise.all([...this.feedback.values()].filter(({ done }) => done).map(({ id }) => this.dropFeedback(id)))
        return feedbackList()
      }
      const one = this.feedback.get(body.id)
      if (!one) return reply(404, { error: 'Masukan itu sudah tidak ada' })
      if (body.do === 'done' || body.do === 'open') await this.keepFeedback({ ...one, done: body.do === 'done' })
      else if (body.do === 'delete') await this.dropFeedback(one.id)
      else return reply(400, { error: 'Permintaan tidak dikenal' })
      return feedbackList()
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
          // they reconnected since the list was drawn: say so instead of claiming they are gone
          if (!target) return reply(404, { error: 'Orang itu sudah tidak ada di daftar, coba lagi' })
          this.hub.ban(room, target, 4013)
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

const answer = (status, error, headers) => new Response(JSON.stringify(error ? { error } : {}), { status, headers })
// at most `max` bytes, whatever the request says about its length; null when there is more
async function shortBody(request, max) {
  const parts = []
  let size = 0
  for await (const part of request.body || []) {
    if ((size += part.length) > max) return null
    parts.push(part)
  }
  return Buffer.concat(parts).toString()
}
// Feedback from a page of the site. Everything is checked here, before it costs the Durable Object anything.
async function takeFeedback(request, env) {
  if (Date.now() < fullUntil) return answer(503, 'Server lagi penuh. Coba lagi nanti, ya.')
  const ip = address(request, env)
  if (!allow(knocks, 'feedback ' + ip, 60000, feedback.perMinute)) return answer(429, 'Pelan-pelan, ya. Coba lagi semenit lagi.')
  const text = await shortBody(request, feedback.bytes)
  if (text === null) return answer(413, 'Masukannya kepanjangan.')
  let sent
  try {
    sent = JSON.parse(text)
  } catch {}
  const one = readFeedback(sent)
  if (!one) return answer(400, 'Masukannya belum lengkap.')
  // a field no person sees: whoever fills it in is a machine, and need not know it was caught
  if (sent.homepage) return answer(200)
  // The limits need to tell people apart, not to know who they are: the address itself is not kept.
  const day = new Date().toISOString().slice(0, 10)
  const sender = createHmac('sha256', env.ADMIN_KEY).update(`feedback ${day} ${ip}`).digest('base64url').slice(0, 16)
  const device = deviceOf(request.headers.get('User-Agent') || '')
  const response = await hub(env).fetch(
    new Request('https://hub/feedback', { method: 'POST', body: JSON.stringify({ ...one, device, sender }) }),
  )
  if (response.headers.has('X-Full')) fullUntil = Date.now() + 60000
  return response
}
const hub = (env) => env.HUB.get(env.HUB.idFromName('hub'), { locationHint: 'apac' })

async function route(request, env) {
  const { pathname } = new URL(request.url)
  if (pathname === '/feedback') {
    const origin = request.headers.get('Origin')
    // without an admin key nobody could read it
    if (request.method !== 'POST' || !env.ADMIN_KEY || !sites(env).includes(origin)) return new Response('Not found', { status: 404 })
    const { status, body } = await takeFeedback(request, env)
    return new Response(body, { status, headers: cors(env, origin) })
  }
  // strangers are turned away here, before they cost the Durable Object anything
  if (pathname.startsWith('/admin/')) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env, request.headers.get('Origin')) })
    if (!isAdmin(env, request))
      return new Response('{"error":"Kunci admin salah"}', { status: 401, headers: cors(env, request.headers.get('Origin')) })
  } else if (pathname === '/pipe') {
    if (request.headers.get('Upgrade') !== 'websocket' || !/^[a-f0-9]{64}$/.test(request.headers.get('X-Pipe-Secret')))
      return new Response('Not found', { status: 404 })
  } else if (pathname !== '/room' && !/^\/pipe\/[a-f0-9]{20}$/.test(pathname))
    return page(env, 404, '404.svg', 'Filmnya nggak ketemu', 'Halaman yang kamu cari tidak ada di server ini.')
  else if (request.headers.get('Upgrade') !== 'websocket' || !sites(env).includes(request.headers.get('Origin')))
    return new Response('Not found', { status: 404 })
  if (!pathname.startsWith('/admin/')) {
    if (Date.now() < fullUntil) return turnAway(4012)
    if (!allow(knocks, address(request, env), 60000, limits.knocksPerMinute)) return turnAway(4008)
  }
  const response = await hub(env).fetch(request)
  if (response.headers.has('X-Full')) fullUntil = Date.now() + 60000
  return response
}
