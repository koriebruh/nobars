// The rooms themselves: seats, roles and every client message. Used by server.mjs on a computer of
// your own, and by cloudflare/worker.js, which has no shared browser.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { directSource } from './media.js'
import { scenes, stickers } from './scenes.js'
import { play, away, view, tick, drawings } from './referee.mjs'

export function createRooms({
  frames,
  iceServers,
  speeds,
  publicOrigin = '',
  creator,
  limits, // { users, rooms }: may be changed while running
  off = {}, // { noChat, noBooth, noShare }: may be changed while running, then call switched()
  allowBrowser = false,
  openBrowser = () => false,
  webURL = () => null,
  searchYouTube,
  admit = () => 0, // a close code refuses a new room
  onRoom = () => {}, // a room was made or its bans changed: what restore() needs to bring it back
  onDrop = () => {},
  log = () => {}, // who came and went, without names or addresses; the code is the one on the empty place in the room
  staff = () => false, // the server's admin: visible to everyone as such, and needs no free seat
}) {
// the shield is taken out of everybody else's name, so a lookalike spelling does not pass for this
const adminName = '🛡 Admin'
const rooms = new Map()
function drop(key) {
  const room = rooms.get(key)
  if (!room) return
  clearTimeout(room.timer)
  clearTimeout(room.clock)
  room.browser?.stop()
  rooms.delete(key)
  onDrop(key)
}
const saved = (room) => ({ host: room.host, at: room.at, banned: [...room.banned].slice(-1000) })
// out for as long as the room lives
function ban(room, target, code) {
  room.banned.set(target.token, code)
  room.guests.delete(target.token)
  if (rooms.get(room.key) === room) onRoom(room.key, saved(room))
  // out of the room now, not when the closing handshake is done
  target.leave()
  target.close(code)
  // a client that ignores the close is cut anyway
  setTimeout(() => target.terminate(), 1000).unref?.()
}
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
function endShare(room) {
  room.owner = null
  room.armed = false
  for (const c of room.members) send(c, { type: 'share', on: false })
  roles(room)
}
// everybody gets their own copy: an answer is hidden from the others until it is revealed
function tellGame(room, only) {
  const all = only ? [only] : [...room.members],
    g = room.game
  // the drawings go ahead of the end they are shown at, once
  if (!only && g?.phase === 'end' && !g.shown) {
    g.shown = true
    for (const c of all) tellDrawings(room, c)
  }
  for (const c of all) send(c, { type: 'game', play: view(room, c) })
  if (only) return
  wind(room)
}
// the clock of a drawing
function wind(room) {
  clearTimeout(room.clock)
  if (!room.game?.until || rooms.get(room.key) !== room) return
  room.clock = setTimeout(() => (tick(room) ? tellGame(room) : wind(room)), Math.max(0, room.game.until - Date.now()) + 20)
  room.clock.unref?.()
}
function tellDrawings(room, c) {
  const sheets = drawings(room)
  if (sheets) send(c, { type: 'game', ...sheets })
}
// `off` changed: tell every page, and end what is no longer allowed
function switched() {
  for (const room of rooms.values()) {
    for (const c of room.members) send(c, { type: 'features', ...off })
    if (!off.noShare || !room.owner) continue
    send(room.owner, { type: 'stopShare' })
    endShare(room)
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

function accept(s) {
  s.on('error', () => s.terminate())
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
      const refused = admit(s, key)
      if (refused) return s.close(refused)
      // at the limit, the oldest empty room makes way
      if (rooms.size >= limits.rooms)
        for (const [other, room] of rooms)
          if (!room.members.size) {
            drop(other)
            break
          }
      if (rooms.size >= limits.rooms) return s.close(4003)
    }
    s.vp8 = auth.vp8 === true
    s.rejoin = auth.rejoin === true
    s.tab = typeof auth.tab === 'string' && tokenPattern.test(auth.tab) ? auth.tab : ''
    join(s, key, auth.token, planned(key, auth.proof))
  })
}

// The key of a scheduled room is the start of the SHA-256 of a secret that only the planner's browser has
// (newPlan in lobby.js). Whoever knows it is the host, also when a guest was quicker to open the room.
const planned = (key, proof) =>
  typeof proof === 'string' && tokenPattern.test(proof) && createHash('sha256').update(proof).digest('hex').slice(0, 32) === key

function newRoom(key, token, at = Date.now(), banned = []) {
  return {
    key,
    at,
    members: new Set(),
    title: 'Movie Night',
    state: { src: '', pos: 0, at: Date.now(), play: false },
    allowBrowser,
    host: token,
    controller: token,
    owner: null,
    armed: false,
    noDirect: new Set(),
    said: new Set(), // ids of the latest chat messages
    guests: new Set(),
    banned: new Map(banned), // token to close code
    tabs: new Map(),
  }
}

// what one person can send another; both holding the heart at the same time makes it a shared one
const affections = new Set(['heart', 'hug', 'kiss', 'missyou', 'hold', 'release'])
const diagnostics = new Set(['call-failed', 'call-disconnected', 'camera-stalled', 'camera-muted'])

function join(s, key, token, proven) {
  const room = rooms.get(key) ?? newRoom(key, token)
  s.staff = staff(key, token)
  // the admin's own seat never becomes the host
  const claims = proven && !s.staff && token !== room.host
  // a guest who took the planner's place may have thrown them out; the admin of the server still can
  if (room.banned.has(token) && !(claims && room.banned.get(token) === 4009)) return s.close(room.banned.get(token))
  const old = [...room.members].find((c) => c.token === token)
  // a page reconnecting after another tab of the same person took over stays out
  if (s.rejoin && room.tabs.has(token) && room.tabs.get(token) !== s.tab) return s.close(4010)
  if (claims) {
    // whoever was thrown out was thrown out by somebody who had no right to
    for (const [out, code] of room.banned) if (code === 4009) room.banned.delete(out)
    const others = [...room.members].filter((c) => c.token !== token && !c.staff),
      before = others.find((c) => c.token === room.host)
    if (room.guests.size < 100) room.guests.add(room.host)
    room.host = room.controller = token
    room.lent = null
    // in a full room the seat of the host is the one to give up
    if (before && others.length >= limits.users) {
      before.leave()
      before.close(4002)
      setTimeout(() => before.terminate(), 1000).unref?.()
    }
    room.browser?.write({ action: 'release' })
    onRoom(key, saved(room))
  }
  if (old) {
    old.leave()
    old.close(4010)
    setTimeout(() => old.terminate(), 1000).unref?.()
  }
  // Keep the creator's seat available even during a temporary disconnect.
  if (token !== room.host && !s.staff) {
    if (room.hostTimer && !room.guests.has(token)) return s.close(4002)
    // one seat always stays free for the host
    if ([...room.members].filter((c) => c.token !== room.host && !c.staff).length >= limits.users - 1) return s.close(4002)
  }
  s.token = token
  if (s.tab) room.tabs.set(token, s.tab)
  s.id = randomBytes(6).toString('hex')
  // asked every time: the planner may take the room over
  const isHost = () => token === room.host
  if (isHost()) {
    clearTimeout(room.hostTimer)
    room.hostTimer = null
  } else if (room.guests.size < 100) room.guests.add(token)
  if (!rooms.has(key)) onRoom(key, saved(room))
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
  s.info = { id: s.id, uid, name: s.staff ? adminName : fallback, mic: false, cam: false }
  send(s, {
    type: 'init',
    publicOrigin,
    title: room.title,
    state: room.state,
    id: s.id,
    peers: [...room.members].map((c) => c.info),
    affection: true, // an older server does not say, and would never answer
    max: limits.users,
    noBrowser: !room.allowBrowser,
    noSearch: !searchYouTube,
    games: true, // an older server does not say, and would never answer
    drawing: true, // "Tebak gambar" came later
    ...off,
    now: Date.now(),
    iceServers,
  })
  room.members.add(s)
  const note = (what) => log({ what, code: key.slice(0, 4).toUpperCase(), seat: s.seat, here: room.members.size, device: s.device })
  note(s.rejoin ? 'back' : 'in')
  broadcast({ type: 'join', peer: s.info })
  if (room.lent?.token === token) {
    if (Date.now() - room.lent.at < 120000) room.controller = token
    room.lent = null
  }
  roles(room)
  if (room.game) {
    tellDrawings(room, s)
    tellGame(room)
  }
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
      const control = room.controller === token || isHost()
      if (type === 'ack' && Number.isSafeInteger(m.bytes)) return void (s.acked = m.bytes)
      if (type === 'ping') return send(s, { type, now: Date.now(), time: m.time })
      if (type === 'profile') {
        const given = String(m.name).replaceAll('🛡', '').trim().slice(0, 24)
        // judged without what cannot be seen (zero width, variation selectors), shown as typed
        const bare = given.normalize('NFKC').replace(/[\p{Cf}\p{Mn}]/gu, '').trim()
        const own = bare && bare !== 'Teman' && !/^admin/i.test(bare) ? given : fallback
        // the face add-on, which the photo booth of the others needs to know
        const sticker = stickers.some(([key]) => key === m.sticker) ? m.sticker : ''
        s.info = { id: s.id, uid, name: s.staff ? adminName : own, mic: !!m.mic, cam: !!m.cam, sticker }
        broadcast({ type, peer: s.info })
      }
      if (type === 'title' && isHost() && m.title.trim())
        broadcast({ type, title: (room.title = m.title.trim().slice(0, 36)) }, true)
      if (type === 'chat' && !off.noChat && m.text.trim()) {
        // a page resends what it is not sure arrived
        const id = typeof m.id === 'string' && tokenPattern.test(m.id) ? token + m.id : ''
        if (id && room.said.has(id)) return
        if (id) room.said.add(id)
        if (room.said.size > 200) room.said.delete(room.said.values().next().value)
        broadcast({ type, text: m.text.trim().slice(0, 800), name: s.info.name })
      }
      if (type === 'affection' && !off.noChat && affections.has(m.what)) {
        const now = Date.now(),
          target = [...room.members].find((c) => c !== s && c.id === m.to),
          tell = (to, by, what) => send(to, { type, what, from: by.id, name: by.info.name })
        if (m.what === 'release') {
          // only what is held can be let go, so this is as rare as holding
          if (target && s.holding?.to === target.id) tell(target, s, m.what)
          s.holding = null
        } else if (target && now - (s.lastSayang || 0) >= 1000) {
          s.lastSayang = now
          if (m.what !== 'hold') return tell(target, s, m.what)
          s.holding = { to: target.id, at: now }
          // a page lets go after 10 seconds by itself
          if (target.holding?.to !== s.id || now - target.holding.at > 12000) return tell(target, s, m.what)
          s.holding = target.holding = null
          tell(target, s, 'both')
          tell(s, target, 'both')
        }
      }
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
      if (type === 'booth' && !off.noBooth && Object.hasOwn(frames, m.template + '-' + m.count)) {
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
          (m.scene === undefined || scenes.some(([key]) => key === m.scene)) &&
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
                scene: m.scene,
                session,
                only: retake ? m.only : undefined,
                from: s.info.name,
              })
        }
      }
      if (type === 'game') {
        const now = Date.now()
        if (now - (s.gameSince || 0) > 10000) {
          s.gameSince = now
          s.gameCount = 0
        }
        // forty in ten seconds is more than any hand does; said once, then silence
        if (++s.gameCount > 40) return void (s.gameCount === 41 && send(s, { type, wait: true }))
        const changed = play(room, s, m, !off.noChat)
        if (changed === 'ink') broadcast({ type, id: m.id, step: m.step, ink: m.ops })
        else if (changed === 'wait') send(s, { type, wait: true })
        else tellGame(room, changed ? undefined : s)
      }
      if (type === 'ytsearch') {
        const q = typeof m.q === 'string' ? m.q.trim() : ''
        if (!control || !q || q.length > 200 || Date.now() - (s.lastSearch || 0) < 1500) return
        s.lastSearch = Date.now()
        const reply = (items, error) => {
          if (s.readyState === 1) send(s, { type: 'ytresults', q: m.q, items, error })
        }
        if (!searchYouTube)
          return reply([], 'Cari YouTube butuh server di laptop atau VPS. Tempel link videonya saja.')
        searchYouTube(q).then(
          (items) => reply(items),
          () => reply([], 'Pencarian YouTube gagal. Coba lagi' + (room.allowBrowser ? ' atau buka lewat browser.' : ', atau tempel link videonya.')),
        )
      }
      if (type === 'ytfail' && control && /^yt:[\w-]{11}$/.test(m.src)) {
        if (room.noDirect.size >= 50) room.noDirect.delete(room.noDirect.values().next().value)
        room.noDirect.add(m.src)
      }
      if (type === 'exit' && isHost()) {
        room.browser?.stop()
        return
      }
      if (type === 'browser') {
        if (m.action === 'close' && control) {
          room.browser?.stop()
          return
        }
        if (!control || room.owner) return
        room.lent = null
        if (room.browser) return room.browser.command(m)
        if (m.action !== 'navigate') return
        // the owner pays for the machine: nobody starts the browser while the owner is away
        if (![...room.members].some((c) => c.token === room.host))
          return send(s, { type: 'browser', active: false, error: 'Tunggu pemilik ruang tersambung lagi.' })
        const url = webURL(m.url)
        const reject = (error) => send(s, { type: 'browser', active: false, error })
        if (!room.allowBrowser) return reject('Browser bersama butuh server di laptop atau VPS. Buat ruang lewat link server itu.')
        if (!url) return reject('Gunakan alamat HTTPS tanpa kredensial atau port khusus.')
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
      if (type === 'grant' && isHost() && typeof m.to === 'string') {
        const target = [...room.members].find((c) => c.id === m.to)
        if (target) {
          room.browser?.write({ action: 'release' })
          room.controller = target.token
          room.lent = null
          roles(room)
        }
      }
      if (type === 'diag' && diagnostics.has(m.what) && Date.now() - (s.lastDiag || 0) > 10000) {
        s.lastDiag = Date.now()
        console.warn(new Date().toISOString(), 'seat', s.seat, m.what)
        note(m.what)
      }
      if (type === 'kick' && isHost() && typeof m.to === 'string') {
        const target = [...room.members].find((c) => c.id === m.to && c.token !== room.host)
        if (target) ban(room, target, 4009)
      }
      if (type === 'share' && m.on === true) {
        if (off.noShare || (room.owner !== s && (!control || room.browser || room.owner)))
          return send(s, { type: 'stopShare' })
        room.owner = s
        room.lent = null // a screen shared since then was never theirs to control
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
        (type === 'stopShare' && isHost() && room.owner)
      ) {
        if (type === 'stopShare') send(room.owner, { type: 'stopShare' })
        endShare(room)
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
    note('out')
    room.browser?.write({ action: 'release' })
    // stop encoding a format nobody has come back for; a phone that only dropped costs no restart
    setTimeout(() => {
      const left = [...room.members]
      if (left.length && !left.some((c) => !!c.vp8 === !!s.vp8)) room.browser?.stream()
    }, 30000).unref?.()
    if (isHost() && room.browser) {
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
    if (room.controller === token && !isHost()) {
      room.controller = room.host
      room.lent = { token, at: Date.now() }
    }
    broadcast({ type: 'leave', id: s.id })
    roles(room)
    if (room.game) {
      away(room, s)
      tellGame(room)
    }
    // whoever leaves last, an empty room must not keep a browser running. The room itself stays:
    // a phone that switched apps to send the invitation has to find it again.
    if (!room.members.size)
      room.timer = setTimeout(() => {
        room.browser?.stop()
        room.timer = setTimeout(() => drop(key), 29 * 60000)
      }, 60000)
  }
  // gone while it was being let in: nobody was listening for that yet, and it would stay as a ghost
  if (s.readyState !== 1) s.leave()
}

// a room kept across a restart of the host process; nobody is in it yet
function restore(key, { host, at, banned }) {
  if (rooms.has(key)) return
  const room = newRoom(key, host, at, banned)
  room.timer = setTimeout(() => drop(key), 30 * 60000)
  rooms.set(key, room)
}
return { rooms, accept, restore, drop, ban, switched }
}
