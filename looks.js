// The looks picker ("Percantik"): colour filters, face add-ons and backgrounds for the own camera,
// chosen by their picture. createLooks() makes the popover of the camera tile; its mount() puts the
// same content anywhere else.
import { createFilter, filters } from './filters'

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
// face add-ons, drawn from public/vision/sticker-<id>.webp, with a small -thumb.webp for the picker
export const stickers = [
  ['', 'Tanpa'],
  ['cat', 'Kucing'],
  ['bunny', 'Kelinci'],
  ['puppy', 'Puppy'],
  ['bear', 'Beruang'],
  ['blush', 'Merona'],
  ['freckles', 'Pipi love'],
  ['hearts', 'Hati'],
  ['sparkle', 'Kilau'],
  ['flowers', 'Bunga'],
  ['butterfly', 'Kupu-kupu'],
  ['tiara', 'Tiara'],
  ['bow', 'Pita'],
  ['heartglasses', 'Kacamata love'],
  ['glasses', 'Kacamata'],
  ['strawberry', 'Stroberi'],
  ['frog', 'Kodok'],
  ['halo', 'Malaikat'],
  ['party', 'Pesta'],
  ['santa', 'Santa'],
  ['clown', 'Badut'],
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

const make = (tag, className, props) => Object.assign(document.createElement(tag), { className, ...props })
const load = (src) =>
  new Promise((done, failed) => {
    const picture = new Image()
    picture.onload = () => done(picture)
    picture.onerror = failed
    picture.src = src
  })

// One frame of the plain camera, or null. The picture on the tile already wears the effects.
async function frame(track) {
  if (!track || track.muted || track.readyState !== 'live') return null
  const video = make('video', '', { muted: true, playsInline: true, srcObject: new MediaStream([track]) })
  try {
    const ready = new Promise((done, failed) => {
      video.onloadeddata = done
      setTimeout(failed, 3000)
    })
    await video.play()
    await ready
    const height = 160,
      picture = make('canvas', '', { width: Math.round((height * video.videoWidth) / video.videoHeight) || height, height })
    picture.getContext('2d').drawImage(video, 0, 0, picture.width, height)
    return picture
  } catch {
    return null
  } finally {
    video.srcObject = null
  }
}

let count = 0

export function createLooks({ rtc, notify, tile, popover }) {
  const mirrored = () => localStorage.nobarMirror !== '0'
  const kinds = [
    { name: 'Filter', list: filters, value: rtc.filter, set: rtc.setFilter, look: filterLook },
    { name: 'Hiasan', list: stickers, value: rtc.sticker, set: rtc.setSticker, look: stickerLook },
    { name: 'Latar', list: backgrounds, value: rtc.effect, set: rtc.setEffect, look: backLook },
  ]
  function filterLook() {
    return make('canvas', '', { width: 192, height: 144 })
  }
  function stickerLook(id) {
    // small things on the face are shown from close by
    const look = make('i', 'looksFace' + (/blush|freckles|sparkle|glasses|clown/.test(id) ? ' looksClose' : ''))
    if (id) look.append(make('img', '', { src: 'vision/sticker-' + id + '-thumb.webp', alt: '', loading: 'lazy' }))
    return look
  }
  function backLook(mode) {
    const look = make('i', 'looksFace looksBack')
    look.dataset.back = mode.startsWith('#') ? 'color' : mode || 'none'
    if (mode.startsWith('#')) look.style.backgroundColor = mode
    return look
  }

  // Puts tabs and pictures into a box; returns a function that brings them up to date
  function mount(box) {
    const id = 'looks' + ++count,
      tabs = make('div', 'looksTabs', { role: 'tablist', ariaLabel: 'Percantik kamera' }),
      offer = make('div', 'looksOffer'),
      status = make('p', 'looksStatus', { role: 'status' }),
      parts = []
    let shown = 0,
      waiting = 0,
      painted // the camera track on the filter pictures, null for the sample face
    offer.append(
      make('span', '', { textContent: 'Kameramu mati. Pilihanmu langsung dipakai begitu nyala.' }),
      make('button', 'primary', { type: 'button', textContent: 'Nyalakan kamera', onclick: () => rtc.camera() || rtc.toggleCam() }),
    )
    for (const [i, kind] of kinds.entries()) {
      const tab = make('button', '', { type: 'button', role: 'tab', id: id + 'tab' + i, textContent: kind.name }),
        grid = make('div', 'looksGrid ' + kind.name.toLowerCase(), { role: 'tabpanel', id: id + 'panel' + i })
      tab.setAttribute('aria-controls', grid.id)
      grid.setAttribute('aria-labelledby', tab.id)
      tab.onclick = () => show(i)
      tab.onkeydown = (e) => {
        const to = { ArrowRight: i + 1, ArrowLeft: i + kinds.length - 1, Home: 0, End: kinds.length - 1 }[e.key]
        if (to === undefined) return
        e.preventDefault()
        show(to % kinds.length)
        parts[shown].tab.focus()
      }
      const choices = kind.list.map(([value, label]) => {
        const button = make('button', '', { type: 'button' })
        button.append(kind.look(value), make('span', '', { textContent: label }))
        button.onclick = () => choose(kind, value)
        grid.append(button)
        return { value, button }
      })
      tabs.append(tab)
      parts.push({ kind, tab, grid, choices })
    }
    box.append(tabs, offer, ...parts.map((p) => p.grid), status)

    function show(i) {
      shown = i
      for (const [n, { tab, grid }] of parts.entries()) {
        tab.setAttribute('aria-selected', n === i)
        tab.tabIndex = n === i ? 0 : -1
        grid.hidden = n !== i
      }
      refresh()
    }
    async function choose(kind, value) {
      // the upload is asked for when there is none yet, or when tapped again to change it
      if (value === 'custom' && (kind.value() === value || !localStorage.nobarBackdrop))
        if (!(await chooseBackdrop(notify))) return
      waiting++
      const applied = kind.set(value)
      refresh()
      await applied.catch((error) => console.warn('looks', error))
      waiting--
      refresh()
    }
    async function paint() {
      const track = rtc.camera() ?? null
      if (painted === track) return
      painted = track
      const own = await frame(track),
        picture = own || (await load('face.svg'))
      if (painted !== track) return
      const canvases = parts[0].choices.map((c) => c.button.querySelector('canvas'))
      for (const [i, { value }] of parts[0].choices.entries()) {
        const { width, height } = canvases[i],
          ctx = canvases[i].getContext('2d')
        ctx.save()
        if (own) {
          if (mirrored()) ctx.transform(-1, 0, 0, 1, width, 0)
          const s = Math.max(width / own.width, height / own.height)
          ctx.drawImage(own, (width - own.width * s) / 2, (height - own.height * s) / 2, own.width * s, own.height * s)
        } else {
          const room = ctx.createLinearGradient(0, 0, width, height)
          room.addColorStop(0, '#bfe3ff')
          room.addColorStop(1, '#ffe2c4')
          ctx.fillStyle = room
          ctx.fillRect(0, 0, width, height)
          ctx.drawImage(picture, 16, -35, 160, 179)
        }
        ctx.restore()
        createFilter(ctx)(value)
      }
    }
    function refresh() {
      offer.hidden = !!rtc.camera()
      for (const { kind, tab, choices } of parts) {
        const now = kind.value()
        tab.classList.toggle('on', !!now)
        for (const { value, button } of choices) {
          button.setAttribute('aria-pressed', value === now)
          if (value !== 'custom') continue
          const look = button.firstChild
          look.style.backgroundImage = localStorage.nobarBackdrop ? `url(${localStorage.nobarBackdrop})` : ''
          look.classList.toggle('looksAdd', !localStorage.nobarBackdrop)
        }
      }
      status.textContent = waiting && rtc.camera()
        ? 'Memasang…'
        : rtc.effect() === 'custom' && shown === 2
          ? 'Tap "Foto sendiri" lagi buat ganti gambarnya.'
          : ''
      if (shown === 0) paint().catch(() => (painted = undefined))
    }
    show(0)
    return refresh
  }

  // The popover next to the own camera. Filled on first use, so nothing loads before that.
  let refresh, preview
  function place() {
    const gap = 10,
      { width, height } = popover.getBoundingClientRect(),
      seen = tile.getBoundingClientRect(),
      wide = innerWidth >= 640
    // the face is in the middle of the tile: its sides may be covered
    const left = seen.left + seen.width * 0.2,
      right = seen.right - seen.width * 0.2,
      within = (v, size, room) => Math.max(gap, Math.min(v, room - size - gap))
    let x, y
    if (wide) {
      y = within(seen.top + seen.height / 2 - height / 2, height, innerHeight)
      if (right + width + gap <= innerWidth) x = Math.max(right, Math.min(seen.right + gap, innerWidth - width - gap))
      else if (left - width >= gap) x = Math.min(left - width, Math.max(gap, seen.left - width - gap))
      else x = seen.left + seen.width / 2 < innerWidth / 2 ? innerWidth - width - gap : gap
    } else {
      // a phone: a sheet over the half without the face
      x = 0
      y = seen.width && seen.top + seen.height / 2 > innerHeight / 2 ? 0 : innerHeight - height
    }
    popover.style.left = x + 'px'
    // a sheet stays on the edge when another tab is shorter
    popover.style.top = wide || !y ? y + 'px' : 'auto'
    popover.style.bottom = wide || !y ? 'auto' : '0'
    const over = x < right && x + width > left && y < seen.bottom && y + height > seen.top
    return over || seen.width < 200 || seen.height < 120
  }
  function update() {
    if (!popover.matches(':popover-open')) return
    refresh()
    // a face that is covered or tiny is shown inside the panel too
    const stream = tile.querySelector('video').srcObject
    preview.hidden = true
    if (place() && stream) {
      preview.hidden = false
      place()
    }
    if (preview.srcObject !== (preview.hidden ? null : stream)) preview.srcObject = preview.hidden ? null : stream
    preview.style.transform = mirrored() ? 'scaleX(-1)' : 'none'
  }
  popover.addEventListener('toggle', (e) => {
    if (e.newState !== 'open') {
      if (preview) preview.srcObject = null
      return
    }
    if (!refresh) {
      const close = make('button', 'looksShut', { type: 'button', title: 'Tutup', textContent: '✕', onclick: () => popover.hidePopover() })
      preview = make('video', 'looksMe', { autoplay: true, muted: true, playsInline: true, hidden: true })
      popover.append(preview, close)
      refresh = mount(popover)
    }
    update()
  })
  addEventListener('nobar:devices', update)
  addEventListener('resize', update)
  return { mount, open: () => popover.showPopover() }
}
