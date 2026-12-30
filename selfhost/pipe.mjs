// The second way to the internet, for when Cloudflare gives a quick tunnel no address: this app keeps one
// connection to our own Worker, and friends reach it there (cloudflare/worker.js, `pipe`).
import { createHash, randomBytes } from 'node:crypto'
import { WebSocket } from 'ws'
import { BINARY, CLOSE, LARGEST, MARK, OPEN, TEXT, VISITORS, pack, unpack } from '../pipe.mjs'

const home = process.env.NOBAR_PIPE || 'wss://nobars.koriebruh.workers.dev' // changed by tests only
delete process.env.NOBAR_PIPE
const every = 75 // ms between messages: the free plan counts messages, not bytes
const full = 8e6 // bytes that may wait for a slow upload

const reasons = {
  4008: 'terlalu banyak server dari internet ini, atau terlalu sering mencoba',
  4012: 'jatah gratis hari ini habis, balik lagi jam 07.00 WIB',
}

// Resolves once friends can come in. After that it reconnects by itself, always under the same name.
export function openPipe(port, web, changed) {
  const secret = randomBytes(32).toString('hex')
  const name = createHash('sha256').update(secret).digest('hex').slice(0, 20)
  const visitors = new Map()
  let line, stopped, retry
  let waiting = [],
    size = 0,
    timer,
    sentAt = 0

  function flush() {
    timer = undefined
    sentAt = Date.now()
    const records = waiting
    waiting = []
    size = 0
    if (line.readyState !== WebSocket.OPEN) return
    if (line.bufferedAmount > full) return line.terminate()
    line.send(pack(records))
  }
  function push(kind, id, data) {
    // everybody in the room gets the same picture within the same moment
    const twin = kind === BINARY && waiting.findLast((r) => r.kind === kind && r.ids.length < VISITORS && !r.ids.includes(id) && data.equals(r.data))
    // not past something newer for this visitor: order matters to the video decoder
    if (twin && !waiting.slice(waiting.indexOf(twin) + 1).some((r) => r.ids.includes(id))) twin.ids.push(id)
    else {
      if (size + data.length > LARGEST / 2 || waiting.length === 1000) {
        clearTimeout(timer)
        flush()
      }
      size += data.length
      waiting.push({ kind, ids: [id], data })
    }
    timer ??= setTimeout(flush, Math.max(4, sentAt + every - Date.now()))
  }
  function arrive(id) {
    const local = new WebSocket(`ws://127.0.0.1:${port}/room`, { origin: web, perMessageDeflate: false, handshakeTimeout: 5000 })
    const visitor = { local, early: [] }
    visitors.set(id, visitor)
    local.on('open', () => visitor.early.splice(0).forEach((text) => local.send(text)))
    local.on('message', (data, binary) => push(binary ? BINARY : TEXT, id, data))
    local.on('error', () => {})
    local.on('close', (code) => {
      // already gone at the other end: nobody to tell
      if (visitors.get(id) === visitor && visitors.delete(id)) push(CLOSE, id, String(code >= 3000 && code < 5000 ? code : 1001))
    })
  }
  function receive({ kind, ids: [id], data }) {
    if (kind === OPEN) return arrive(id)
    if (kind === MARK) return push(MARK, 0, data) // the Worker asks whether we still read
    const visitor = visitors.get(id)
    if (!visitor) return
    if (kind === CLOSE) {
      visitors.delete(id)
      visitor.local.terminate()
    } else if (visitor.local.readyState === WebSocket.OPEN) visitor.local.send(data)
    else if (visitor.early.length < 20) visitor.early.push(data)
    else visitor.local.terminate()
  }

  return new Promise((resolve, reject) => {
    let ready = false,
      failures = 0
    const drop = () => line.terminate() // for the test
    const stop = () => {
      stopped = true
      clearTimeout(retry)
      line.terminate()
    }
    function connect() {
      const mine = (line = new WebSocket(home + '/pipe', {
        headers: { 'X-Pipe-Secret': secret },
        perMessageDeflate: false,
        handshakeTimeout: 10000,
        maxPayload: 1e6,
      }))
      let heard = Date.now(),
        why = '',
        beats = 0
      // an idle connection is kept, and one that died without a word is noticed
      const beat = setInterval(() => {
        if (Date.now() - heard > 12000) return mine.terminate()
        if (mine.readyState !== WebSocket.OPEN) return
        mine.ping()
        if (++beats % 5 === 0) mine.send(new Uint8Array()) // a ping is free, a message is not
      }, 4000)
      mine.on('pong', () => (heard = Date.now()))
      mine.on('error', (error) => (why = error.code || error.message))
      mine.on('message', (data) => {
        heard = Date.now()
        // the first message is empty and says that friends can come in
        failures = 0
        changed(true)
        if (!ready) {
          ready = true
          resolve({ origin: home.replace(/^ws/, 'http'), connected: true, ended: new Promise(() => {}), stop, drop, server: name + '.nobar', viaSite: true, piped: true })
        }
        try {
          unpack(data).forEach(receive)
        } catch {
          mine.terminate()
        }
      })
      mine.on('close', (code) => {
        clearInterval(beat)
        if (process.env.NOBAR_DEBUG) console.log(new Date().toISOString(), 'pipe closed', code, why, 'heard', Date.now() - heard, 'ms ago, waiting', mine.bufferedAmount, 'visitors', visitors.size)
        clearTimeout(timer)
        timer = undefined
        waiting = []
        size = 0
        for (const { local } of visitors.values()) local.terminate()
        visitors.clear()
        if (stopped) return
        changed(false)
        why = reasons[code] || why || 'kode ' + code
        if (!ready && (code === 4012 || ++failures === 3)) return reject(Error(`Link cadangan juga tidak bisa dibuka (${why}). Cek internetmu, lalu coba lagi.`))
        if (ready && failures++ === 0) console.log(`Link internetnya putus (${why}). Menyambung lagi, link-nya tetap sama...`)
        retry = setTimeout(connect, code === 4012 ? 600000 : Math.min(30000, 1000 * 2 ** failures))
      })
    }
    connect()
  })
}
