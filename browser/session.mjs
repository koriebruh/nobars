import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { BLOCKED } from './filter.mjs'
import { relay } from './relay.mjs'
import { readdirSync, readFileSync, statSync } from 'node:fs'

let active = 0
const bitrates = [5000, 3000, 1800, 1000]
// An Intel graphics chip encodes the shared browser's video far more cheaply than the processor.
// NOBAR_GPU=off keeps it away from the container, which runs pages from the internet.
function videoChip() {
  try {
    if (process.env.NOBAR_GPU === 'off') return []
    const name = readdirSync('/sys/class/drm').find(
      (n) => /^renderD\d+$/.test(n) && readFileSync(`/sys/class/drm/${n}/device/vendor`, 'utf8').trim() === '0x8086',
    )
    if (!name) return []
    const node = '/dev/dri/' + name
    return ['--device=' + node, '--group-add=' + statSync(node).gid]
  } catch {
    return []
  }
}

export const speeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]
export function webURL(value) {
  if (typeof value !== 'string' || value.length > 4096) return
  try {
    const url = new URL(value)
    if (
      url.protocol === 'https:' &&
      !url.port &&
      !url.username &&
      !url.password &&
      url.hostname.includes('.')
    )
      return url.href
  } catch {}
}
const unit = (v) => Number.isFinite(v) && v >= 0 && v <= 1
export function event(m) {
  const { action, phase, x, y, dx, dy, key, text, speed } = m
  if (action === 'tabNew' && (!m.url || webURL(m.url)))
    return { action, url: m.url || 'https://www.bing.com/' }
  if (['tabSelect', 'tabClose'].includes(action) && Number.isSafeInteger(m.id)) return { action, id: m.id }
  if (action === 'shield' && typeof m.on === 'boolean') return { action, on: m.on }
  if (['back', 'forward', 'reload'].includes(action)) return { action }
  if (action === 'pointer' && unit(x) && unit(y) && ['move', 'down', 'up'].includes(phase))
    return { action, phase, x, y }
  if (action === 'scroll' && [dx, dy].every((v) => Number.isFinite(v) && Math.abs(v) <= 4096))
    return { action, dx, dy }
  if (
    action === 'key' &&
    [
      'Enter',
      'Tab',
      'Escape',
      'Backspace',
      'Delete',
      'ArrowLeft',
      'ArrowRight',
      'ArrowUp',
      'ArrowDown',
      'Home',
      'End',
      'PageDown',
      'PageUp',
      'Space',
      'Control+a',
    ].includes(key)
  )
    return { action, key }
  if (action === 'text' && typeof text === 'string' && text.length <= 2048 && !/[\x00-\x1f]/.test(text))
    return { action, text }
  if (action === 'speed' && speeds.includes(speed)) return { action, speed }
}

export function openBrowser(room, url, send, onURL) {
  if (active >= 1 || process.env.NOBAR_BROWSER === 'off') return false
  active++
  let attempts = 0,
    lastNavigation = 0,
    reported
  let proc,
    proxy,
    closed = false,
    timeout,
    debounce,
    lastReset = 0,
    running = '',
    name
  // viewers who only need their decoder reset, when the encoders can stay as they are
  const fresh = new Set()
  const info = {
    type: 'browser',
    active: true,
    url,
    loading: true,
    speed: 1,
    shield: true,
    blocked: 0,
  }
  const broadcast = (data) => {
    for (const s of room.members) send(s, data)
  }
  const write = (m) => {
    if (proc?.stdin.writable && proc.stdin.writableLength < 65536) proc.stdin.write(JSON.stringify(m) + '\n')
  }
  const refresh = () => {
    clearTimeout(timeout)
    timeout = setTimeout(() => stop('Browser ditutup setelah 2 jam tanpa interaksi.'), 7200000)
  }
  function stop(error) {
    if (closed) return
    closed = true
    clearTimeout(timeout)
    clearTimeout(debounce)
    clearInterval(recover)
    active--
    proc?.stdin.end()
    if (proc && proc.exitCode === null)
      setTimeout(() => {
        if (proc.exitCode !== null) return
        // killing the docker client alone would leave the container running
        spawn('docker', ['kill', name], { stdio: 'ignore' }).on('error', () => {})
        proc.kill('SIGKILL')
      }, 2500).unref()
    proxy?.close()
    proxy = null
    room.browser = null
    broadcast({ type: 'browser', active: false, error })
  }
  // Full quality until a viewer's connection cannot carry it.
  let rate = 0,
    lastDrop = 0,
    calm = 30000,
    raised = 0
  const recover = setInterval(() => {
    if (!rate || Date.now() - lastDrop < calm) return
    rate--
    raised = lastDrop = Date.now()
    stream()
  }, 5000)
  function slower() {
    if (rate >= bitrates.length - 1 || Date.now() - lastDrop < 6000) return
    // A step up that failed at once waits twice as long before the next try.
    calm = Date.now() - raised < 15000 ? Math.min(calm * 2, 300000) : 30000
    lastDrop = Date.now()
    rate++
    stream()
  }
  function stream(viewer) {
    if (!proc) return
    if (viewer) fresh.add(viewer)
    if (debounce) return
    debounce = setTimeout(
      () => {
        debounce = null
        lastReset = Date.now()
        const codecs = [...new Set([...room.members].map((s) => (s.vp8 ? 'vp8' : 'h264')))]
        const wanted = codecs.sort().join() + bitrates[rate]
        // a restart makes everybody's picture blink, so a newcomer joins the running encoders
        if (wanted === running) for (const s of fresh) send(s, { type: 'streamReset' })
        else write({ action: 'stream', bitrate: bitrates[rate], codecs })
        running = wanted
        fresh.clear()
      },
      Math.max(0, lastReset + 1400 - Date.now()),
    )
  }
  room.browser = {
    stop,
    stream,
    info,
    write,
    command(m) {
      refresh()
      if (['tabNew', 'tabSelect', 'tabClose', 'reload', 'navigate', 'forward', 'back'].includes(m.action)) {
        if (Date.now() - lastNavigation < 120) return
        lastNavigation = Date.now()
      }
      if (m.action === 'navigate') {
        const next = webURL(m.url)
        if (!next) return
        info.url = next
        info.loading = true
        info.speed = 1
        broadcast(info)
        write({ action: 'navigate', url: next })
      } else {
        const cmd = event(m)
        if (cmd) {
          if (cmd.action === 'shield') {
            info.shield = cmd.on
            broadcast(info)
          }
          if (cmd.action === 'speed') {
            info.speed = cmd.speed
            broadcast(info)
          }
          write(cmd)
        }
      }
    },
  }
  refresh()
  broadcast(info)
  async function start() {
    let counterTimer
    running = ''
    proxy = await relay((host) => {
      if (!info.shield || !BLOCKED.test('https://' + host + '/')) return false
      info.blocked++
      counterTimer ??= setTimeout(() => {
        counterTimer = null
        if (!closed) broadcast(info)
      }, 750)
      return true
    })
    if (closed) return proxy.close()
    const uid = process.getuid() || 1000
    proc = spawn('docker', [
      'run',
      '--rm',
      '--name=' + (name = 'nobar-' + process.pid + '-' + Date.now()),
      '-i',
      '--init',
      '--pull=never',
      '--network=none',
      '--read-only',
      '--security-opt=no-new-privileges',
      '--cap-drop=ALL',
      '--user=' + uid + ':' + uid,
      '--pids-limit=1024',
      '--memory=3072m',
      '--memory-swap=3072m',
      '--shm-size=512m',
      ...videoChip(),
      '--tmpfs=/tmp:rw,nosuid,nodev,size=384m,mode=1777',
      '-v',
      proxy.dir + ':/relay:ro,Z',
      process.env.NOBAR_FIXTURE === '1' ? 'nobar-gecko:test' : 'nobar-gecko:local',
    ])
    proc.stdin.on('error', () => {})
    const child = proc
    const fail = (code) => {
      if (closed || child !== proc) return
      console.warn('Nobar worker stopped', code?.code || code)
      if ([12, 13, 137, 1].includes(code) && attempts++ === 0) {
        proxy.close()
        proxy = null
        proc = null
        clearTimeout(debounce)
        debounce = null
        info.loading = true
        broadcast({ ...info, error: 'Firefox terputus, mencoba membuka ulang halaman…' })
        setTimeout(() => {
          if (!closed) start().catch(() => stop('Gagal memulihkan Firefox.'))
        }, 800)
        return
      }
      stop(
        code === 137
          ? 'Batas memori Firefox tercapai. Coba pemutar langsung.'
          : 'Firefox berhenti. Coba lagi atau gunakan pemutar langsung.',
      )
    }
    proc.on('error', fail)
    proc.on('close', fail)
    createInterface({ input: proc.stderr }).on('line', (line) => {
      if (closed) return
      if (!line.startsWith('NOBAR ')) {
        if (process.env.NOBAR_DEBUG) console.error(line.slice(0, 500))
        return
      }
      try {
        const data = JSON.parse(line.slice(6))
        if (webURL(data.url)) info.url = data.url
        if (Array.isArray(data.tabs)) {
          info.tabs = data.tabs
            .slice(0, 6)
            .map((t) => ({ id: t.id, url: webURL(t.url) || '', title: String(t.title).slice(0, 160) }))
          info.selected = data.selected
          info.shield = data.shield !== false
        }
        if (typeof data.loading === 'boolean') info.loading = data.loading
        if (data.speed === 1) info.speed = 1
        const page = webURL(data.url)
        if (page && page !== reported) onURL?.((reported = page))
        if (closed) return // onURL may have moved the room off the browser
        broadcast({ ...info, error: data.error })
      } catch {}
    })
    let pending = Buffer.alloc(0)
    proc.stdout.on('data', (part) => {
      if (closed) return
      pending = pending.length ? Buffer.concat([pending, part]) : part
      while (pending.length >= 4) {
        const len = pending.readUInt32BE()
        if (len > 2 * 1024 * 1024) return fail()
        if (pending.length < 4 + len) return
        if (len === 0) {
          broadcast({ type: 'streamReset' })
        } else deliver(pending.subarray(4, 4 + len))
        pending = pending.subarray(4 + len)
      }
    })
    function deliver(data) {
      if (closed) return
      const key = data[0] === 1 || data[0] === 4
      for (const s of room.members) {
        if (s.readyState !== 1) continue
        if (s.bufferedAmount > 8e6) {
          s.terminate()
          continue
        }
        // types 0 and 1 are VP8, 3 and 4 are H.264: each viewer gets only the one it asked for
        if (data[0] !== 2 && data[0] < 2 !== !!s.vp8) continue
        // A slow viewer skips video (never sound) until the next key frame, so delay cannot pile up.
        // Sent but not yet confirmed covers the queues bufferedAmount cannot see (kernel, tunnel, ISP).
        const inflight = Math.max(s.bufferedAmount, (s.sent || 0) - (s.acked || 0))
        if (inflight > 400000) {
          if (!s.lagging) slower()
          s.lagging = true
        } else if (key && inflight < 200000) s.lagging = false
        if (!s.lagging || data[0] === 2) {
          s.sent = (s.sent || 0) + data.length
          s.send(data, { binary: true })
        }
      }
    }
    write({ action: 'navigate', url: info.url })
    stream()
  }
  start().catch(() => stop('Browser tidak dapat dimulai.'))
  return true
}
