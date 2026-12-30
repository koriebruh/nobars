import { directSource } from '../media'
const $ = (selector) => document.querySelector(selector)
const supported = () => 'VideoDecoder' in window
// Firefox decodes H.264 but holds back about seven frames, putting the picture behind the sound.
export const needsVp8 = () => /Firefox\//.test(navigator.userAgent)
// Sound passes through the audio queue, so the picture waits this long to stay in sync with it.
const PICTURE_DELAY = 60

// A mute button with a slider. Muting keeps the level; dragging to zero is muting.
// waiting: the browser holds the sound back until a tap. It looks muted, and a tap brings sound.
export function soundControl({ button, slider, icon, level, apply, waiting = () => false }) {
  let muted = false,
    kept = level
  function show() {
    const silent = muted || waiting()
    apply(level, muted)
    slider.value = muted ? 0 : level
    slider.style.setProperty('--v', slider.value * 100 + '%')
    button.classList.toggle('silenced', silent)
    button.title = silent ? 'Suarakan' : 'Bisukan'
    button.replaceChildren(icon(silent ? 'volumeX' : 'volume2'))
  }
  button.onclick = () => {
    muted = !muted && !waiting()
    show()
  }
  slider.oninput = () => {
    muted = +slider.value === 0
    if (!muted) level = +slider.value
    show()
  }
  // a drag to zero passes every low level on the way: unmute goes back to where the drag began
  slider.onchange = () => (muted ? (level = kept) : (kept = level))
  show()
  return show
}

// The server sends one message per frame: [type][data], 0 = VP8 delta, 1 = VP8 key, 2 = Opus,
// 3 = H.264 delta, 4 = H.264 key.
// Frames are drawn as they arrive: no player buffer, no seeking.
function liveView(canvas, notify, onAudio, askVp8) {
  const draw = canvas.getContext('2d', { alpha: false, desynchronized: true })
  const h264 = 'avc1.640020' // High profile, level 3.2: 720p60
  let codec = '',
    checked = false,
    vp8 = false,
    errors = 0,
    good = 0
  let video, audio, context, gain, output, speaker, nextAudio, needKey, stamp, active
  let loudness = 1

  // remembered, because a reconnected socket has to ask again
  function needVp8() {
    vp8 = true
    askVp8()
  }
  function sound() {
    if (context) return resume()
    context = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' })
    context.onstatechange = report
    gain = context.createGain()
    gain.gain.value = loudness
    // Played through an <audio> element so the speaker picker can route it.
    output = context.createMediaStreamDestination()
    gain.connect(output)
    speaker = new Audio()
    speaker.id = 'webAudio'
    speaker.srcObject = output.stream
    speaker.onplaying = speaker.onpause = report
    document.body.append(speaker)
    resume()
  }
  // Sound needs both the context and the element; a browser can hold back either until a tap.
  const audible = () => context.state === 'running' && !speaker.paused
  function report() {
    if (audible() || active) onAudio(!audible())
  }
  function resume() {
    if (audible()) return
    context.resume().catch(() => {})
    speaker.play().catch(() => {})
    // resume() stays pending when autoplay is blocked, so look at the result instead.
    setTimeout(report, 800)
  }
  function play(data) {
    if (context.state === 'running') {
      const buffer = context.createBuffer(data.numberOfChannels, data.numberOfFrames, data.sampleRate)
      for (let i = 0; i < data.numberOfChannels; i++)
        data.copyTo(buffer.getChannelData(i), { planeIndex: i, format: 'f32-planar' })
      const now = context.currentTime
      if (nextAudio < now + 0.005) nextAudio = now + 0.025 // jitter cushion
      // Drop when the queue grows, so sound never falls behind the picture.
      if (nextAudio < now + 0.15) {
        const source = context.createBufferSource()
        source.buffer = buffer
        source.connect(gain)
        source.start(nextAudio)
        nextAudio += buffer.duration
      }
    }
    data.close()
  }
  function paint(frame) {
    if (active) {
      if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
        canvas.width = frame.displayWidth
        canvas.height = frame.displayHeight
      }
      draw.drawImage(frame, 0, 0)
      canvas.dataset.frames++
    }
    frame.close()
  }
  function close() {
    for (const decoder of [video, audio]) if (decoder && decoder.state !== 'closed') decoder.close()
    video = audio = null
  }
  function reset() {
    close()
    if (vp8) askVp8()
    else if (!checked && window.VideoDecoder) {
      checked = true
      if (needsVp8()) needVp8()
      else VideoDecoder.isConfigSupported({ codec: h264 }).then((r) => r.supported || needVp8(), needVp8)
    }
    active = true
    needKey = true
    stamp = nextAudio = 0
    canvas.dataset.frames = 0
    if (!supported()) return notify('Browser ini belum mendukung browser bersama. Pakai Chrome atau Firefox terbaru.')
    video = new VideoDecoder({
      output: (frame) => {
        // only a long healthy run forgives earlier errors
        if (++good === 300) errors = 0
        // Hidden tabs throttle timers, and held frames would stall the decoder.
        if (document.hidden) return frame.close()
        setTimeout(() => paint(frame), PICTURE_DELAY)
      },
      error: (e) => {
        console.warn('video decoder', codec, e.message)
        good = 0
        // one hiccup only restarts the decoder; a browser that keeps failing gets VP8
        if (codec === h264 && ++errors === 3) needVp8()
        reset()
      },
    })
    codec = '' // chosen by the first key frame
    if (window.AudioDecoder) {
      sound()
      audio = new AudioDecoder({ output: play, error: () => {} })
      audio.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2 })
    } else notify('Browser ini belum bisa memutar suara browser bersama.')
  }
  function receive(message) {
    if (!active) return
    const type = new Uint8Array(message, 0, 1)[0],
      data = new Uint8Array(message, 1),
      timestamp = (stamp += 1000)
    if (type === 2) {
      if (audio?.state === 'configured')
        audio.decode(new EncodedAudioChunk({ type: 'key', timestamp, data }))
      return
    }
    if (!video || video.state === 'closed') return
    // frames arrive in bursts; only a device half a second behind skips to the next key frame
    if (video.decodeQueueSize > 30) needKey = true
    const key = type === 1 || type === 4
    if (needKey && !key) return
    const wanted = type > 2 ? h264 : 'vp8'
    // the format can switch between key frames: wait for the next one instead of mixing them
    if (!key && wanted !== codec) return void (needKey = true)
    needKey = false
    if (codec !== wanted) video.configure({ codec: (codec = wanted), optimizeForLatency: true })
    video.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp, data }))
  }
  function clear() {
    active = false
    close()
    draw.clearRect(0, 0, canvas.width, canvas.height)
    canvas.dataset.frames = 0
  }
  function volume(value) {
    loudness = value
    if (gain) gain.gain.value = value
  }
  // Not pointerdown: on touch screens only the end of a tap counts as permission to make sound.
  for (const type of ['click', 'keydown'])
    addEventListener(type, () => active && context && resume(), true)
  return { receive, clear, reset, volume, sound }
}

export function browserUI({ sync, send, notify, access, can, fullscreen, icon, playDirect, locked, thrifty }) {
  const web = $('#web'),
    video = $('#webVideo'),
    address = $('#address'),
    search = $('#search')
  let blocked = false
  const view = liveView(video, notify, (on) => {
    if (on === blocked) return
    blocked = on
    showSound()
    if (blocked) notify('Klik halaman sekali untuk mengaktifkan suara.')
  }, () => send({ type: 'codec', vp8: true }))
  // A gain, not element.volume, so this slider works on iPhone too.
  const showSound = soundControl({
    button: $('#webMute'),
    slider: $('#webVolume'),
    icon,
    level: 1,
    apply: (level, muted) => view.volume(muted ? 0 : level),
    waiting: () => blocked,
  })
  // without a decoder there is no sound to control
  $('#webMute').hidden = $('#webVolume').hidden = !window.AudioDecoder
  const command = (action, extra = {}) => send({ type: 'browser', action, ...extra })
  let active = false,
    current = '',
    held = false,
    lastMove = 0,
    lastWheel = 0
  function open(raw, forceWeb = false) {
    const source = !forceWeb && directSource(raw.trim())
    if (!source && locked('browser')) return
    if (!can()) return access()
    if (source) return playDirect(source)
    if (!supported()) return notify('Untuk browser bersama gunakan Chrome atau Firefox terbaru.')
    view.sound() // created on a click, so the browser allows sound
    const value = raw.trim()
    if (!value) return
    let url
    try {
      url = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value)
      if (url.username || url.password) return notify('Gunakan alamat publik tanpa sandi atau port khusus.')
      if (!url.hostname.includes('.')) throw Error()
      if (url.port) return notify('Gunakan alamat publik tanpa sandi atau port khusus.')
      url.protocol = 'https:'
    } catch {
      // not an address we can read, but shaped like "name:password@host": it is not a search
      if (/^[^\s@]*:.*@/.test(value)) return notify('Gunakan alamat publik tanpa sandi atau port khusus.')
      // Bing: Google shows robot checks, DuckDuckGo is DNS-blocked by Indonesian ISPs.
      url = new URL('https://www.bing.com/search')
      url.searchParams.set('q', value)
    }
    command('navigate', { url: url.href })
  }
  for (const input of [address, search]) {
    input.form.onsubmit = (e) => {
      e.preventDefault()
      open(input.value)
      input.blur()
    }
    input.onfocus = () => input.select()
  }
  address.onblur = (e) => {
    if (!address.form.contains(e.relatedTarget)) address.value = current
  }
  $('#addressForm button').onmousedown = (e) => e.preventDefault()
  for (const b of document.querySelectorAll('[data-site]')) b.onclick = () => open(b.dataset.site)
  for (const b of document.querySelectorAll('[data-nav]')) b.onclick = () => command(b.dataset.nav)
  $('#webFull').onclick = () => fullscreen(web)
  // Local only: the session and its audio keep running.
  const minimize = (on) => document.body.classList.toggle('webmin', on)
  $('#webMin').onclick = () => minimize(true)
  $('#webRestore').onclick = () => minimize(false)
  $('#webSpeed').onchange = (e) => command('speed', { speed: +e.target.value })
  function pointer(e, phase) {
    if (!can()) return
    const w = video.width,
      h = video.height
    const r = video.getBoundingClientRect(),
      scale = Math.min(r.width / w, r.height / h)
    const x = sync.relative(e.clientX - r.left, r.width, w * scale),
      y = sync.relative(e.clientY - r.top, r.height, h * scale)
    if (phase !== 'up' && (x < 0 || y < 0 || x > 1 || y > 1)) return
    command('pointer', { phase, x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) })
  }
  let touch = null
  video.onpointerdown = (e) => {
    if (!can()) return access()
    if (e.button !== 0) return
    video.focus()
    video.setPointerCapture(e.pointerId)
    if (e.pointerType === 'touch') {
      touch = { x: e.clientX, y: e.clientY, scrolling: false }
      return
    }
    held = true
    pointer(e, 'down')
  }
  video.onpointermove = (e) => {
    if (performance.now() - lastMove < 35) return
    lastMove = performance.now()
    if (touch) {
      const dy = touch.y - e.clientY
      if (touch.scrolling || Math.abs(dy) > 6) {
        touch.scrolling = true
        touch.y = e.clientY
        command('scroll', { dx: 0, dy: (dy * 720) / video.clientHeight })
      }
      return
    }
    pointer(e, 'move')
  }
  video.onpointerup = video.onpointercancel = (e) => {
    if (touch && !touch.scrolling && e.type !== 'pointercancel') {
      pointer(e, 'down')
      pointer(e, 'up')
    }
    touch = null
    if (held) pointer(e, 'up')
    held = false
  }
  video.onwheel = (e) => {
    if (!can()) return
    e.preventDefault()
    if (performance.now() - lastWheel < 28) return
    lastWheel = performance.now()
    command('scroll', { dx: e.deltaX, dy: e.deltaY })
  }
  video.oncontextmenu = (e) => e.preventDefault()
  video.onkeydown = (e) => {
    if (!can() || e.isComposing || e.altKey || e.key === 'Tab') return
    if (e.ctrlKey || e.metaKey) {
      if (e.key === 'a') {
        e.preventDefault()
        command('key', { key: 'Control+a' })
      }
      return
    }
    e.preventDefault()
    if (e.key === ' ') command('key', { key: 'Space' })
    else if (e.key.length === 1) command('text', { text: e.key })
    else command('key', { key: e.key })
  }
  video.onpaste = (e) => {
    if (can()) {
      e.preventDefault()
      command('text', { text: e.clipboardData.getData('text').slice(0, 2048) })
    }
  }
  $('#webKeyboard').onclick = () => {
    const text = prompt('Teks untuk kolom yang dipilih di halaman. Kosongkan lalu OK untuk menekan Enter.')
    if (text === null) return
    if (!text) return command('key', { key: 'Enter' })
    // replaces what the field holds, so a typo is fixed by typing again
    command('key', { key: 'Control+a' })
    command('text', { text: text.slice(0, 2048) })
  }
  let tabsKey = '',
    controller = false,
    shield = true
  $('#newTab').onclick = () => command('tabNew')
  $('#shield').onclick = () => command('shield', { on: !shield })
  function showTabs(m) {
    shield = m.shield !== false
    $('#shield').setAttribute('aria-pressed', String(shield))
    $('#shield span').textContent = shield ? String(m.blocked || 0) : 'Off'
    $('#shield').title = shield
      ? 'Filter iklan aktif. Klik untuk menonaktifkan.'
      : 'Aktifkan filter iklan'
    const next = JSON.stringify([m.selected, m.tabs])
    if (tabsKey === next) return
    tabsKey = next
    const bar = $('#tabs')
    bar.replaceChildren()
    for (const tab of m.tabs || []) {
      const group = document.createElement('div')
      group.className = 'webTab' + (tab.id === m.selected ? ' current' : '')
      const button = document.createElement('button')
      button.textContent = tab.title || (tab.url ? new URL(tab.url).hostname : 'Tab baru')
      button.title = tab.url
      button.disabled = !controller
      button.onclick = () => command('tabSelect', { id: tab.id })
      group.append(button)
      if (m.tabs.length > 1) {
        const close = document.createElement('button')
        close.title = 'Tutup tab'
        close.disabled = !controller
        close.append(icon('x'))
        close.onclick = () => command('tabClose', { id: tab.id })
        group.append(close)
      }
      bar.append(group)
    }
    bar.querySelector('.current')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
    $('#newTab').hidden = (m.tabs?.length || 0) >= 6
  }
  function permissions(roles) {
    controller = roles.control
    for (const el of document.querySelectorAll(
      '#tabBar button:not(#webMute),#web [data-nav],#web select,#webKeyboard,#address,#addressForm button',
    ))
      el.disabled = !roles.control
    $('#webClose').disabled = !(roles.control || roles.host)
    video.classList.toggle('readonly', !roles.control)
    if (!roles.control) {
      held = false
      touch = null
    }
  }
  function status(m) {
    active = m.active
    web.hidden = !active
    if (active) {
      current = m.url
      showTabs(m)
      if (document.activeElement !== address) address.value = current
      $('#web').classList.toggle('loading', m.loading)
      $('#webSpeed').value = String(m.speed || 1)
    } else {
      tabsKey = ''
      minimize(false)
      view.clear()
      search.value = ''
      current = ''
    }
    if (m.error) notify(m.error)
  }
  // Tell the server how much has arrived, so it never queues seconds of video on a slow link.
  let received = 0,
    confirmed = 0
  // Sent from the receive path: background tabs slow timers down, not messages.
  let ackedAt = 0
  function acknowledge() {
    const now = performance.now()
    // through our own Worker each message counts against the free plan
    if (thrifty ? received - confirmed < 100000 && now - ackedAt < 400 : received - confirmed < 65536 && now - ackedAt < 50) return
    ackedAt = now
    send({ type: 'ack', bytes: (confirmed = received) })
  }
  return {
    disconnected: () => (received = confirmed = 0),
    status,
    open,
    permissions,
    reset: view.reset,
    receive: (data) => {
      received += data.byteLength
      acknowledge()
      if (active) view.receive(data)
    },
    get active() {
      return active
    },
  }
}
