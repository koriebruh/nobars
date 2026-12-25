// Fixed transceiver order, identical on both peers
const slots = ['mic', 'cam', 'screen', 'screenAudio']
const presets = {
  normal: { cam: [640, 360, 24, 600000], screen: [1280, 720, 24, 2000000] },
  low: { cam: [426, 240, 12, 180000], screen: [854, 480, 18, 850000] },
}

export function createRTC({ send, localVideo, videoFor, screenVideo, onChange, onSpeaking, notify }) {
  const local = {},
    busy = {}
  let preset = localStorage.nobarLow === '1' ? presets.low : presets.normal
  function limits(name) {
    const [width, height, fps] = preset[name]
    return { width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: fps, max: fps } }
  }
  // '' means system default
  const deviceKeys = { mic: 'nobarMic', cam: 'nobarCam' }
  const preferred = (name) => localStorage[deviceKeys[name]] || ''
  const audioProcessing = () => ({
    echoCancellation: localStorage.nobar_echoCancellation !== '0',
    noiseSuppression: localStorage.nobar_noiseSuppression !== '0',
    autoGainControl: localStorage.nobar_autoGainControl !== '0',
  })
  function request(name, id) {
    const device = id ? { deviceId: { exact: id } } : {}
    return navigator.mediaDevices.getUserMedia(
      name === 'mic'
        ? { audio: { ...audioProcessing(), ...device } }
        : { video: { ...limits('cam'), ...device } },
    )
  }
  // A saved device may be gone: fall back to the default one
  async function acquire(name, id = preferred(name)) {
    try {
      return await request(name, id)
    } catch (e) {
      if (!id || !['OverconstrainedError', 'NotFoundError'].includes(e.name)) throw e
      const media = await request(name, '')
      notify('Perangkat tersimpan tidak tersedia, memakai perangkat default.')
      return media
    }
  }
  async function economy(low) {
    preset = low ? presets.low : presets.normal
    localStorage.nobarLow = low ? '1' : '0'
    for (const key of ['cam', 'screen'])
      if (local[key]) {
        await local[key]
          .applyConstraints(limits(key))
          .catch(() => notify('Perangkat tidak mendukung resolusi ini'))
      }
    for (const link of links.values()) await cap(link.pc)
  }
  // one peer connection per person in the room
  const links = new Map()
  let generation = 0
  // the server says who may show a screen; a peer's own claim is not enough
  let sharerId
  const remoteSharer = () => links.get(sharerId)
  // which slots are live, sent over 'rtc' because receiver.track.muted is unreliable
  const active = () => Object.fromEntries(slots.map((n) => [n, !!local[n]]))

  const changed = () => {
    onChange({ mic: !!local.mic, cam: !!local.cam, screen: !!local.screen })
    globalThis.dispatchEvent?.(new Event('nobar:devices'))
  }
  const rtc = (to, data) => send({ type: 'rtc', to, ...data })
  const stream = (tracks) => (tracks.length ? new MediaStream(tracks) : null)

  function showLocal() {
    localVideo.srcObject = stream(local.cam ? [local.cam] : [])
    showRemote()
  }
  // Only tracks the person is sending: a video track without frames can stall audio playback
  function live(link, ...ids) {
    const all = link.pc.getTransceivers()
    return ids
      .filter((i) => link.flags[slots[i]])
      .map((i) => all[i]?.receiver.track)
      .filter((t) => t?.readyState === 'live')
  }
  function assign(el, tracks) {
    if (!el) return
    const old = el.srcObject?.getTracks() ?? []
    if (old.length !== tracks.length || tracks.some((t) => !old.includes(t))) {
      el.srcObject = stream(tracks)
      if (tracks.length)
        el.play().catch((e) => {
          if (e.name === 'NotAllowedError') notify('Ketuk halaman untuk mengaktifkan audio dan video teman')
        })
    }
  }
  function showRemote() {
    for (const [id, link] of links) assign(videoFor(id), live(link, 0, 1))
    const sharer = remoteSharer()?.flags.screen && remoteSharer()
    // Own screen is previewed without audio, to avoid echo
    assign(screenVideo, local.screen ? [local.screen] : sharer ? live(sharer, 2, 3) : [])
  }

  async function cap(p) {
    const all = p.getTransceivers()
    for (const [i, name] of slots.entries()) {
      const sender = all[i]?.sender
      if (!preset[name] || !sender) continue
      const params = sender.getParameters()
      if (!params.encodings?.length) continue
      const [, , maxFramerate, maxBitrate] = preset[name]
      Object.assign(params.encodings[0], { maxBitrate, maxFramerate })
      await sender.setParameters(params).catch(() => {})
    }
  }
  function attach(name) {
    for (const { pc } of links.values())
      pc.getTransceivers()
        [slots.indexOf(name)]?.sender.replaceTrack(local[name] ?? null)
        .catch(() => {})
  }

  function set(name, track) {
    local[name]?.stop()
    local[name] = track
    if (track)
      track.onended = () => {
        if (local[name] !== track) return
        if (name === 'screen') stopScreen()
        else {
          set(name, null)
          changed()
          notify(name === 'mic' ? 'Mikrofon terputus.' : 'Kamera terputus.')
        }
      }
    attach(name)
    for (const id of links.keys()) rtc(id, { active: active() })
    showLocal()
  }
  function stopScreen() {
    if (!local.screen) return
    set('screen', null)
    set('screenAudio', null)
    send({ type: 'share', on: false })
    changed()
  }

  async function capture(key, request, use, error) {
    if (busy[key]) return false
    busy[key] = true
    const started = generation
    let ok = false
    try {
      const media = await request()
      if (started !== generation) media.getTracks().forEach((t) => t.stop())
      else {
        use(media)
        changed()
        ok = true
      }
    } catch {
      notify(error)
    }
    busy[key] = false
    return ok
  }
  // Background effects replace the camera track with a processed one that stops with it.
  const effect = () => localStorage.nobarEffect || ''
  let fx
  async function dressed(media) {
    const raw = media.getVideoTracks()[0]
    if (!raw || !effect()) return media
    try {
      const { createEffect } = await import(new URL('./vision/effects.js', import.meta.url).href)
      const made = await createEffect(raw, effect())
      const out = made.track,
        stop = out.stop.bind(out)
      out.stop = () => {
        made.stop()
        raw.stop()
        stop()
      }
      out.getSettings = () => raw.getSettings()
      out.applyConstraints = (c) => raw.applyConstraints(c)
      raw.onended = () => out.onended?.()
      fx = made
      return new MediaStream([out])
    } catch (error) {
      console.warn('background effect', error)
      notify('Efek latar gagal dimuat, kamera dipakai apa adanya.')
      return media
    }
  }
  const open = async (name, id) => {
    const media = await acquire(name, id)
    return name === 'cam' ? dressed(media) : media
  }
  async function setEffect(mode) {
    localStorage.nobarEffect = mode
    // a camera still opening would miss the choice, so wait for it
    while (busy.cam) await new Promise((done) => setTimeout(done, 100))
    if (!local.cam || effect() !== mode) return
    // switching between effects keeps the same track; on or off needs a new one
    const running = fx?.track === local.cam
    if (running && mode) return fx.setMode(mode)
    if (!running && !mode) return
    const id = local.cam.getSettings().deviceId
    await replace('cam', () => open('cam', id), 'Kamera gagal dibuka ulang.')
  }

  async function toggle(name, error) {
    if (local[name]) {
      set(name, null)
      return changed()
    }
    await capture(
      name,
      () => open(name),
      (m) => set(name, m.getTracks()[0]),
      error,
    )
  }

  // Swap the live track, unless the user switched it off while we were waiting
  const replace = (name, open, error) =>
    capture(
      name,
      open,
      (m) => (local[name] ? set(name, m.getTracks()[0]) : m.getTracks().forEach((t) => t.stop())),
      error,
    )

  async function setDevice(name, id) {
    if (busy[name]) {
      notify('Tunggu, perangkat masih dibuka.')
      return false
    }
    const save = () => (localStorage[deviceKeys[name]] = id)
    if (!local[name]) {
      save()
      return true
    }
    // open the new device first, so a failure keeps the old one running
    const ok = await replace(
      name,
      () => (name === 'cam' ? request(name, id).then(dressed) : request(name, id)),
      'Gagal mengganti perangkat. Perangkat lama tetap dipakai.',
    )
    if (ok) save()
    return ok
  }

  async function setAudioProcessing(key, on) {
    localStorage['nobar_' + key] = on ? '1' : '0'
    const old = local.mic
    if (busy.mic) {
      notify('Berlaku setelah mikrofon dimatikan lalu dinyalakan lagi.')
      return false
    }
    if (!old) return true
    const id = old.getSettings().deviceId
    // browsers reuse the running audio source, so it must be closed before reopening
    old.stop()
    const ok = await replace('mic', () => acquire('mic', id), 'Mikrofon gagal dibuka ulang.')
    if (!ok && local.mic === old) {
      set('mic', null)
      changed()
    }
    const applied = local.mic?.getSettings()[key]
    if (ok && applied !== undefined && applied !== on)
      notify('Browser atau perangkat tidak menerapkan pengaturan audio ini.')
    return ok
  }

  // Device in use when live, otherwise the saved choice
  const deviceState = () => ({
    mic: preferred('mic') && (local.mic?.getSettings().deviceId || preferred('mic')),
    cam: preferred('cam') && (local.cam?.getSettings().deviceId || preferred('cam')),
    audio: audioProcessing(),
  })

  async function toggleScreen() {
    if (local.screen) return stopScreen()
    if (remoteSharer()) return notify('Teman sedang berbagi layar.')
    // getDisplayMedia must run directly from the user's click: no await before it
    await capture(
      'screen',
      () =>
        navigator.mediaDevices.getDisplayMedia({
          video: limits('screen'),
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        }),
      (media) => {
        const video = media.getVideoTracks()[0],
          audio = media.getAudioTracks()[0]
        video.contentHint = 'motion'
        set('screen', video)
        set('screenAudio', audio)
        send({ type: 'share', on: true })
        if (!audio) notify('Audio layar tidak ikut. Centang "Bagikan audio" saat memilih layar.')
      },
      'Berbagi layar dibatalkan atau tidak didukung.',
    )
  }

  // Only the initiator offers, so offers never collide
  function restart(link) {
    if (links.get(link.id) !== link) return
    if (link.initiator) link.pc.restartIce()
    else rtc(link.id, { restart: true })
  }

  // Without an id every connection is closed
  function disconnect(id) {
    for (const key of id ? [id] : [...links.keys()]) {
      const link = links.get(key)
      if (!link) continue
      links.delete(key)
      clearTimeout(link.timer)
      link.pc.close()
      assign(videoFor(key), [])
    }
    showRemote()
  }

  // H.264 is encoded and decoded in hardware on phones, so they stay cool. Firefox asks for VP8:
  // its H.264 picture freezes when the sender swaps the track, as camera backgrounds do.
  function preferCodec(p) {
    const wanted = /Firefox\//.test(navigator.userAgent) ? 'video/VP8' : 'video/H264'
    const all = window.RTCRtpReceiver?.getCapabilities?.('video')?.codecs
    if (!all) return
    const sorted = [...all].sort((a, b) => (b.mimeType === wanted) - (a.mimeType === wanted))
    for (const t of p.getTransceivers())
      if (t.receiver.track.kind === 'video') t.setCodecPreferences?.(sorted)
  }

  function connect(iceServers, isInitiator, id) {
    disconnect(id)
    const p = new RTCPeerConnection({ iceServers })
    // promises of a closed pc may never settle, so every link has its own queue
    const link = { id, pc: p, initiator: isInitiator, flags: {}, lost: false, queue: Promise.resolve() }
    links.set(id, link)
    const current = () => links.get(id) === link
    p.onicecandidate = (e) => {
      if (current() && e.candidate) rtc(id, { candidate: e.candidate.toJSON() })
    }
    p.ontrack = ({ track }) => {
      track.onended = () => {
        if (current()) showRemote()
      }
      showRemote()
    }
    p.onconnectionstatechange = () => {
      if (!current()) return
      clearTimeout(link.timer)
      const state = p.connectionState
      if (state === 'connected') {
        if (link.lost) notify('Tersambung kembali.')
        link.lost = false
        cap(p)
      } else if (state === 'failed' || state === 'disconnected') {
        if (!link.lost) notify('Koneksi terputus, mencoba menyambung ulang…')
        link.lost = true
        // retry until the state changes; slow enough for the server's rate limit
        const retry = () => {
          restart(link)
          link.timer = setTimeout(retry, 10000)
        }
        link.timer = setTimeout(retry, state === 'failed' ? 1000 : 4000)
      }
    }
    if (isInitiator) {
      p.onnegotiationneeded = async () => {
        try {
          preferCodec(p)
          await p.setLocalDescription()
          if (current()) rtc(id, { description: p.localDescription.toJSON(), active: active() })
        } catch {
          if (current()) notify('Gagal memulai panggilan.')
        }
      }
      for (const name of slots) {
        const kind = name === 'mic' || name === 'screenAudio' ? 'audio' : 'video'
        p.addTransceiver(local[name] ?? kind, { direction: 'sendrecv' })
      }
    }
    // the server forgets the screen owner on reconnect, and newcomers never heard it
    if (local.screen) send({ type: 'share', on: true })
  }

  async function handle(link, { description, candidate, active: flags, restart: wanted }) {
    const p = link.pc,
      current = () => links.get(link.id) === link
    if (!current()) return
    if (flags) {
      link.flags = flags
      showRemote()
    }
    if (wanted) return restart(link)
    if (candidate) return p.addIceCandidate(candidate)
    if (!description) return
    await p.setRemoteDescription(description)
    if (!current()) return
    showRemote()
    if (description.type === 'offer') {
      // answerer reuses the transceivers created by the offer
      await Promise.all(
        p.getTransceivers().map((t, i) => {
          t.direction = 'sendrecv'
          return t.sender.replaceTrack(local[slots[i]] ?? null)
        }),
      )
      preferCodec(p)
      await p.setLocalDescription()
      if (!current()) return
      rtc(link.id, { description: p.localDescription.toJSON(), active: active() })
    }
    await cap(p)
  }

  // Takes relayed 'rtc' messages
  function signal(message) {
    const link = links.get(message.from)
    if (!link) return
    link.queue = link.queue.then(() => handle(link, message)).catch((e) => console.warn('rtc signal', e))
    return link.queue
  }

  function stop() {
    generation++
    stopScreen()
    set('mic', null)
    set('cam', null)
    disconnect()
    changed()
  }

  // Speaking indicator. The analyser is never connected to the speakers.
  // Polling the current tracks covers device switches and reconnects.
  let audio
  const meters = new Map()
  const wake = () => {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') audio.resume()
  }
  addEventListener('pointerdown', wake, true)
  addEventListener('keydown', wake, true)
  const samples = new Float32Array(512)
  setInterval(() => {
    const tracks = new Map([['self', local.mic]])
    for (const [id, link] of links) tracks.set(id, live(link, 0)[0])
    for (const who of new Set([...tracks.keys(), ...meters.keys()])) {
      const track = tracks.get(who)
      let meter = meters.get(who)
      if (meter && meter.track !== track) {
        meter.source.disconnect()
        if (meter.until) onSpeaking?.(who, false)
        meters.delete(who)
        meter = null
      }
      if (!track || !audio) continue
      if (!meter)
        try {
          const source = audio.createMediaStreamSource(new MediaStream([track])),
            analyser = audio.createAnalyser()
          analyser.fftSize = samples.length
          source.connect(analyser)
          meters.set(who, (meter = { track, source, analyser, until: 0 }))
        } catch {
          continue
        }
      meter.analyser.getFloatTimeDomainData(samples)
      const level = Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length)
      const was = meter.until > 0
      // ponytail: fixed threshold with 300 ms hold, make it adaptive if noisy rooms keep it lit
      if (level > 0.02) meter.until = Date.now() + 300
      else if (Date.now() > meter.until) meter.until = 0
      if (was !== meter.until > 0) onSpeaking?.(who, !was)
    }
  }, 100)

  return {
    connect,
    signal,
    sharer(id) {
      sharerId = id
      showRemote()
    },
    disconnect,
    toggleScreen,
    stop,
    economy,
    toggleMic: () => toggle('mic', 'Mikrofon tidak bisa diakses. Periksa izin browser.'),
    toggleCam: () => toggle('cam', 'Kamera tidak bisa diakses. Periksa izin browser.'),
    setDevice,
    setAudioProcessing,
    deviceState,
    setEffect,
    effect,
  }
}
