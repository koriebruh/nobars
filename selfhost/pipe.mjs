// The second way to the internet, for when Cloudflare gives a quick tunnel no address: this app keeps a
// quiet line to our own Worker, hears there of each friend, and fetches a socket that leads to that friend
// (cloudflare/worker.js, `pipe`).
import { createHash, randomBytes } from 'node:crypto'
import { WebSocket } from 'ws'

const home = process.env.NOBAR_PIPE || 'wss://nobars.koriebruh.workers.dev' // changed by tests only
delete process.env.NOBAR_PIPE
const limits = {
  visitors: 24,
  early: 20, // messages kept while the room is being reached
  unsent: 8e6, // bytes that may wait for a slow connection, as in rooms.mjs
  silence: 90000, // ms: an open page says something every 12 seconds, a hidden one every minute
}
const reasons = {
  4008: 'terlalu banyak server dari internet ini, atau terlalu sering mencoba',
  4012: 'jatah gratis hari ini habis, balik lagi jam 07.00 WIB',
}

// Resolves once friends can come in. After that it reconnects by itself, always under the same name.
export function openPipe(port, web, changed) {
  const secret = randomBytes(32).toString('hex')
  const name = createHash('sha256').update(secret).digest('hex').slice(0, 20)
  const options = { perMessageDeflate: false, handshakeTimeout: 10000, maxPayload: 64000 }
  const friends = new Set()
  let line, stopped, retry

  function fetchFriend(visitor) {
    if (friends.size >= limits.visitors) return // the Worker turns them away
    const far = new WebSocket(home + '/pipe', { ...options, headers: { 'X-Pipe-Secret': secret, 'X-Pipe-Visitor': visitor } })
    const near = new WebSocket(`ws://127.0.0.1:${port}/room`, { origin: web, perMessageDeflate: false, handshakeTimeout: 5000 })
    friends.add(far)
    let heard = Date.now()
    const silent = setInterval(() => Date.now() - heard > limits.silence && far.terminate(), 10000)
    for (const [from, to] of [[far, near], [near, far]]) {
      const early = []
      from.on('message', (data, binary) => {
        if (from === far) heard = Date.now()
        if (to.readyState === WebSocket.CONNECTING && early.length < limits.early) early.push([data, binary])
        else if (to.readyState === WebSocket.OPEN && to.bufferedAmount < limits.unsent) to.send(data, { binary })
        else from.terminate()
      })
      to.on('open', () => early.splice(0).forEach(([data, binary]) => to.send(data, { binary })))
      from.on('error', () => {})
      from.on('close', (code) => {
        clearInterval(silent)
        friends.delete(far)
        if (to.readyState === WebSocket.CONNECTING) return to.terminate()
        // the reason of a refusal goes along
        to.close(code >= 3000 && code < 5000 ? code : 1001)
        setTimeout(() => to.terminate(), 2000).unref()
      })
    }
  }

  return new Promise((resolve, reject) => {
    let ready = false,
      failures = 0
    const drop = () => line.terminate() // for the test
    const stop = () => {
      stopped = true
      clearTimeout(retry)
      line.terminate()
      for (const far of friends) far.terminate()
    }
    function connect() {
      const mine = (line = new WebSocket(home + '/pipe', { ...options, headers: { 'X-Pipe-Secret': secret } }))
      let heard = Date.now(),
        why = '',
        beats = 0
      // an idle line is kept, and one that died without a word is noticed
      const beat = setInterval(() => {
        if (Date.now() - heard > 12000) return mine.terminate()
        if (mine.readyState !== WebSocket.OPEN) return
        mine.ping()
        if (++beats % 5 === 0) mine.send('') // a ping is free, a message is not
      }, 4000)
      mine.on('pong', () => (heard = Date.now()))
      mine.on('error', (error) => (why = error.code || error.message))
      mine.on('message', (data) => {
        heard = Date.now()
        const visitor = String(data)
        if (/^[a-f0-9]{16}$/.test(visitor)) return fetchFriend(visitor)
        // the first message is empty and says that friends can come in
        failures = 0
        changed(true)
        if (ready) return
        ready = true
        resolve({ origin: home.replace(/^ws/, 'http'), connected: true, ended: new Promise(() => {}), stop, drop, server: name + '.nobar', viaSite: true, piped: true })
      })
      mine.on('close', (code) => {
        clearInterval(beat)
        if (stopped) return
        changed(false)
        why = reasons[code] || why || 'kode ' + code
        if (!ready && (code === 4012 || ++failures === 3))
          return reject(Error(`Link cadangan juga tidak bisa dibuka (${why}). Cek internetmu, lalu coba lagi.`))
        if (ready && failures++ === 0) console.log(`Link internetnya putus (${why}). Menyambung lagi, link-nya tetap sama...`)
        retry = setTimeout(connect, code === 4012 ? 600000 : Math.min(30000, 1000 * 2 ** failures))
      })
    }
    connect()
  })
}
