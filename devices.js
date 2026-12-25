// Device settings: microphone, camera, speaker, mirror, audio processing.

export const backgrounds = [
  ['', 'Asli'],
  ['blur', 'Buram'],
  ['#00b140', 'Green screen'],
  ['#c9b8ff', 'Ungu'],
  ['#ffd1e3', 'Pink'],
  ['scenery', 'Langit'],
  ['#fffaf0', 'Tanpa latar'],
  ['custom', 'Foto sendiri'],
]
// face add-ons, drawn from public/vision/sticker-<id>.svg
export const stickers = [
  ['', 'Tanpa hiasan'],
  ['cat', 'Telinga kucing'],
  ['santa', 'Topi Santa'],
  ['party', 'Topi pesta'],
  ['clown', 'Hidung badut'],
  ['blush', 'Pipi merona'],
  ['glasses', 'Kacamata'],
]

// Lets the user use their own picture as the backdrop. It is shrunk and kept on this device only.
export function chooseBackdrop(notify) {
  return new Promise((done) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' })
    input.oncancel = () => done(false)
    input.onchange = async () => {
      try {
        const picture = await createImageBitmap(input.files[0]),
          scale = Math.min(1, 960 / Math.max(picture.width, picture.height))
        const canvas = Object.assign(document.createElement('canvas'), {
          width: Math.round(picture.width * scale),
          height: Math.round(picture.height * scale),
        })
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = 'white'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(picture, 0, 0, canvas.width, canvas.height)
        localStorage.nobarBackdrop = canvas.toDataURL('image/jpeg', 0.85)
        done(true)
      } catch {
        notify('Gambar itu tidak bisa dipakai. Coba JPG atau PNG yang lain.')
        done(false)
      }
    }
    input.click()
  })
}
const sinkSupported = () => 'setSinkId' in HTMLMediaElement.prototype

export function setupDevices({ rtc, notify }) {
  const media = navigator.mediaDevices
  let view, // nodes of the mounted panel
    renders = 0,
    outputs = null // last enumerated speaker ids, null while unknown

  const speaker = () => localStorage.nobarSpeaker || ''
  const mirrored = () => localStorage.nobarMirror !== '0'

  function mirror() {
    const video = document.querySelector('#local')
    if (video) video.style.transform = mirrored() ? 'scaleX(-1)' : 'none'
  }

  // Saved speaker if present, else the system default; the saved choice is kept
  const sink = () => (outputs && !outputs.includes(speaker()) ? '' : speaker())

  async function route(el, id = sink()) {
    if (!sinkSupported() || (el.sinkId ?? '') === id) return true
    try {
      await el.setSinkId(id)
      return true
    } catch {
      return false
    }
  }
  async function routeAll() {
    const elements = [...document.querySelectorAll('video, audio')]
    return (await Promise.all(elements.map((el) => route(el)))).every(Boolean)
  }

  function node(tag, text, props) {
    const el = Object.assign(document.createElement(tag), props)
    if (text) el.textContent = text
    return el
  }

  function fill(select, devices, value, noun) {
    select.replaceChildren(node('option', 'Default sistem', { value: '' }))
    devices
      .filter((d) => d.deviceId && d.deviceId !== 'default')
      .forEach((d, i) =>
        select.append(node('option', d.label || noun + ' ' + (i + 1), { value: d.deviceId })),
      )
    if (value && ![...select.options].some((o) => o.value === value))
      select.append(node('option', noun + ' tersimpan (tidak terdeteksi)', { value }))
    select.value = value
  }

  async function refresh() {
    const ticket = ++renders
    let list = null
    try {
      list = await media.enumerateDevices()
    } catch {}
    if (ticket !== renders) return
    const kind = (k) => (list ?? []).filter((d) => d.kind === k)
    const found = kind('audiooutput').filter((d) => d.deviceId)
    outputs = found.length ? found.map((d) => d.deviceId) : null
    routeAll()
    if (open?.panel.matches(':popover-open')) menu(open.panel, open.kind)
    if (!view?.root.isConnected) return
    const state = rtc.deviceState()
    fill(view.mic, kind('audioinput'), state.mic, 'Mikrofon')
    fill(view.cam, kind('videoinput'), state.cam, 'Kamera')
    fill(view.speaker, kind('audiooutput'), speaker(), 'Speaker')
    view.mic.disabled = view.cam.disabled = !list
    view.speaker.disabled = !sinkSupported()
    view.hint.textContent = !list
      ? 'Browser ini tidak bisa menampilkan daftar perangkat. Atur lewat pengaturan sistem.'
      : list.some((d) => d.label)
        ? ''
        : 'Nyalakan mikrofon atau kamera sekali (beri izin) agar nama perangkat muncul.'
    view.hint.hidden = !view.hint.textContent
  }

  async function testSpeaker() {
    const Context = window.AudioContext || window.webkitAudioContext
    if (!Context) return notify('Browser ini tidak bisa memutar nada tes.')
    let context
    try {
      context = new Context()
      const out = context.createMediaStreamDestination(),
        tone = context.createOscillator(),
        gain = context.createGain(),
        audio = new Audio()
      gain.gain.value = 0.15
      tone.frequency.value = 660
      tone.connect(gain).connect(out)
      audio.srcObject = out.stream
      if (!(await route(audio)))
        notify('Speaker pilihan tidak bisa dipakai. Nada diputar di speaker default.')
      await context.resume()
      tone.start()
      await audio.play()
      await new Promise((done) => setTimeout(done, 700))
      audio.pause()
    } catch {
      notify('Gagal memutar nada tes.')
    } finally {
      context?.close()
    }
  }

  async function chooseSpeaker(id) {
    const previous = speaker()
    localStorage.nobarSpeaker = id
    if (outputs && id && !outputs.includes(id)) outputs.push(id)
    if (await routeAll()) return
    localStorage.nobarSpeaker = previous
    await routeAll()
    notify('Speaker itu tidak bisa dipakai. Pilihan sebelumnya dipertahankan.')
  }

  function mount(container) {
    const root = node('fieldset')
    Object.assign(root.style, {
      display: 'grid',
      gap: '10px',
      border: '0',
      padding: '0',
      margin: '0',
      minWidth: '0',
    })
    root.append(node('legend', 'Perangkat audio dan video'))

    function picker(text, onPick) {
      const label = node('label', text),
        select = node('select')
      Object.assign(select.style, {
        display: 'block',
        width: '100%',
        marginTop: '6px',
        padding: '10px',
        borderRadius: '10px',
        border: '1px solid var(--line)',
        background: 'var(--bg)',
        color: 'inherit',
        font: 'inherit',
      })
      select.onchange = async () => {
        await onPick(select.value)
        refresh()
      }
      label.append(select)
      root.append(label)
      return select
    }
    function checkbox(text, checked, onToggle, disabled = false) {
      const label = node('label'),
        input = node('input', '', { type: 'checkbox', checked, disabled })
      // dialog inputs are full width by default
      input.style.width = 'auto'
      input.onchange = async () => {
        input.disabled = true
        await onToggle(input.checked)
        input.disabled = false
      }
      label.append(input, ' ' + text + (disabled ? ' (tidak didukung browser ini)' : ''))
      root.append(label)
    }
    const button = (text, onclick) =>
      root.append(node('button', text, { type: 'button', className: 'secondary', onclick }))

    const mic = picker('Mikrofon', (id) => rtc.setDevice('mic', id)),
      cam = picker('Kamera', (id) => rtc.setDevice('cam', id)),
      output = picker('Speaker / headset', chooseSpeaker),
      hint = node('p')
    root.append(hint)

    if (!sinkSupported())
      root.append(
        node('p', 'Browser ini tidak bisa memilih speaker. Ganti output lewat pengaturan sistem.'),
      )
    else {
      // some browsers only list speakers the user granted through this prompt
      if (media?.selectAudioOutput)
        button('Izinkan speaker lain…', async () => {
          try {
            const device = await media.selectAudioOutput()
            await chooseSpeaker(device.deviceId)
            refresh()
          } catch {
            notify('Pemilihan speaker dibatalkan atau ditolak.')
          }
        })
      root.append(node('p', 'Suara video YouTube tetap mengikuti speaker default sistem.'))
    }
    button('Tes speaker', testSpeaker)

    checkbox('Cerminkan video saya (hanya tampilan di layar ini)', mirrored(), (on) => {
      localStorage.nobarMirror = on ? '1' : '0'
      mirror()
    })
    const supported = media?.getSupportedConstraints?.() ?? {},
      audio = rtc.deviceState().audio
    for (const [key, text] of [
      ['echoCancellation', 'Peredam gema'],
      ['noiseSuppression', 'Peredam bising'],
      ['autoGainControl', 'Volume mikrofon otomatis'],
    ])
      checkbox(text, audio[key], (on) => rtc.setAudioProcessing(key, on), !supported[key])

    view = { root, mic, cam, speaker: output, hint }
    container.append(root)
    refresh()
  }

  // Dock popover: pick a device straight from a list. kind: 'mic' (with outputs) or 'cam'
  let open // { panel, kind }
  async function menu(panel, kind) {
    open = { panel, kind }
    let list = []
    try {
      list = await media.enumerateDevices()
    } catch {}
    if (open.panel !== panel || open.kind !== kind) return
    const state = rtc.deviceState(),
      nodes = []
    function section(title, type, current, pick, noun) {
      nodes.push(node('strong', title))
      const found = list.filter((d) => d.kind === type && d.deviceId && d.deviceId !== 'default')
      for (const [i, d] of [{ deviceId: '', label: 'Default sistem' }, ...found].entries()) {
        const button = node('button', d.label || noun + ' ' + i, { type: 'button' })
        button.setAttribute('aria-pressed', String(d.deviceId === (current || '')))
        button.onclick = async () => {
          await pick(d.deviceId)
          refresh()
        }
        nodes.push(button)
      }
    }
    if (kind === 'cam') {
      section('Kamera', 'videoinput', state.cam, (id) => rtc.setDevice('cam', id), 'Kamera')
      nodes.push(node('strong', 'Latar belakang'))
      for (const [mode, label] of backgrounds) {
        const button = node('button', label, { type: 'button' })
        button.setAttribute('aria-pressed', String(mode === rtc.effect()))
        button.onclick = async () => {
          if (mode === 'custom' && (mode === rtc.effect() || !localStorage.nobarBackdrop))
            if (!(await chooseBackdrop(notify))) return
          await rtc.setEffect(mode)
          menu(panel, kind)
        }
        nodes.push(button)
      }
      nodes.push(node('strong', 'Hiasan'))
      for (const [id, label] of stickers) {
        const button = node('button', label, { type: 'button' })
        button.setAttribute('aria-pressed', String(id === rtc.sticker()))
        button.onclick = async () => {
          await rtc.setSticker(id)
          menu(panel, kind)
        }
        nodes.push(button)
      }
    } else {
      section('Mikrofon', 'audioinput', state.mic, (id) => rtc.setDevice('mic', id), 'Mikrofon')
      if (sinkSupported()) {
        section('Speaker / headset', 'audiooutput', speaker(), chooseSpeaker, 'Speaker')
        if (media?.selectAudioOutput)
          nodes.push(
            node('button', 'Izinkan speaker lain…', {
              type: 'button',
              onclick: async () => {
                try {
                  await chooseSpeaker((await media.selectAudioOutput()).deviceId)
                  refresh()
                } catch {
                  notify('Pemilihan speaker dibatalkan atau ditolak.')
                }
              },
            }),
          )
        nodes.push(node('button', 'Tes speaker', { type: 'button', onclick: testSpeaker }))
      } else nodes.push(node('p', 'Ganti speaker lewat pengaturan sistem.'))
    }
    if (!list.some((d) => d.label))
      nodes.push(node('p', 'Nyalakan mikrofon atau kamera sekali agar nama perangkat muncul.'))
    panel.replaceChildren(...nodes)
  }

  mirror()
  media?.addEventListener?.('devicechange', refresh)
  addEventListener('nobar:devices', refresh)
  // covers media elements created after setup
  document.addEventListener('play', (e) => route(e.target), true)
  refresh()
  mount.menu = menu
  mount.route = (el) => route(el) // for media elements added after startup
  return mount
}
