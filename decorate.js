// "Hias foto": stickers, a pen and text on the finished photo booth card. Loaded when it is first used.
//
// A decoration is { strokes, items } with places as parts of the card's width and height and sizes as
// parts of its scale (the root of width times height), so one decoration fits the preview, the saved
// picture, every frame of the GIF, and another frame. It is replaced, never changed.
import { stamps } from './stamps.js'

const LONGEST = 40, // letters in a text
  MOST = 60, // stickers and texts on a card
  STEPS = 100, // that can be undone
  LINE = 1.36, // height of a text, in font sizes: room for its white edge
  fonts = { bulat: '400 100px CherryBomb', santai: '800 100px Grandstander' },
  colours = [
    ['#ff4f93', 'Pink'],
    ['#e8304a', 'Merah'],
    ['#ff9b2f', 'Oranye'],
    ['#ffd23f', 'Kuning'],
    ['#35c77b', 'Hijau'],
    ['#3aa0ff', 'Biru'],
    ['#8d5cff', 'Ungu'],
    ['#ffffff', 'Putih'],
    ['#2b1d3a', 'Hitam'],
  ]

// ---- the decoration itself: no page needed, tests/decor.mjs runs it in Node

const clamp = (value, low, high) => Math.min(high, Math.max(low, value))

export function createDecor() {
  let now = { strokes: [], items: [] },
    past = [],
    future = []
  const step = (from, to) => {
    if (!from.length) return false
    to.push(now)
    now = from.pop()
    return true
  }
  return {
    get now() {
      return now
    },
    get empty() {
      return !now.items.length && now.strokes.every((s) => s.pen === 'erase')
    },
    get undoable() {
      return !!past.length
    },
    get redoable() {
      return !!future.length
    },
    commit(next) {
      if (next === now) return false
      past = [...past, now].slice(-STEPS)
      future = []
      now = next
      return true
    },
    undo: () => step(past, future),
    redo: () => step(future, past),
  }
}

export const cleanText = (text) =>
  [...String(text).replace(/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/gu, ' ')].slice(0, LONGEST).join('')

// nothing to see in it: spaces, and characters without a shape of their own
export const blank = (text) => !/[^\s\p{Default_Ignorable_Code_Point}]/u.test(text)

// From a place on the screen to parts of the card, whatever its size, zoom or scroll.
export const toCard = (x, y, rect) => [(x - rect.left) / rect.width, (y - rect.top) / rect.height]

// Where an item is on a card of w x h pixels: middle, size and turn. `ratio` is width by height.
// A text always stays on the card as a whole, a sticker with its middle.
export function box(item, w, h, ratio) {
  const unit = item.size * Math.sqrt(w * h),
    cos = Math.abs(Math.cos(item.turn)),
    sin = Math.abs(Math.sin(item.turn))
  let tall = item.text === undefined ? unit / Math.max(1, ratio) : unit,
    wide = tall * ratio,
    x = clamp(item.x, 0, 1) * w,
    y = clamp(item.y, 0, 1) * h
  if (item.text !== undefined) {
    const shrink = Math.min(1, (w * 0.98) / (wide * cos + tall * sin), (h * 0.98) / (wide * sin + tall * cos))
    wide *= shrink
    tall *= shrink
    const across = (wide * cos + tall * sin) / 2,
      down = (wide * sin + tall * cos) / 2
    x = clamp(x, across, w - across)
    y = clamp(y, down, h - down)
  }
  return { x, y, wide, tall, turn: item.turn }
}

// Is a point on it? `least` is the smallest reach, so a finger finds small things too.
export function hits({ x, y, wide, tall, turn }, px, py, least = 0) {
  const cos = Math.cos(-turn),
    sin = Math.sin(-turn),
    dx = px - x,
    dy = py - y
  return (
    Math.abs(dx * cos - dy * sin) <= Math.max(wide / 2, least) &&
    Math.abs(dx * sin + dy * cos) <= Math.max(tall / 2, least)
  )
}

const sized = (item, size) => ({ ...item, size: clamp(size, 0.03, 1.3) })

// Two fingers that went from `from` to `to`, both as two points in card pixels.
export function pinch(item, from, to, w, h) {
  const gap = ([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
    angle = ([a, b]) => Math.atan2(b[1] - a[1], b[0] - a[0]),
    middle = ([a, b]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
    [x0, y0] = middle(from),
    [x1, y1] = middle(to)
  return {
    ...sized(item, (item.size * gap(to)) / gap(from)),
    x: clamp(item.x + (x1 - x0) / w, 0, 1),
    y: clamp(item.y + (y1 - y0) / h, 0, 1),
    turn: item.turn + angle(to) - angle(from),
  }
}

// ---- drawing

const home = new URL('..', import.meta.url).href
const canvasOf = (width, height) => Object.assign(document.createElement('canvas'), { width, height })
const pictures = new Map() // id: { image, ratio }, or the promise of it

async function picture(src) {
  const image = new Image()
  image.src = src
  await image.decode()
  return image
}
const address = (source) =>
  Array.isArray(source)
    ? home + 'vision/sticker-' + source[0] + '.webp'
    : source[0] === '<'
    ? 'data:image/svg+xml,' + encodeURIComponent(source)
    : home + source
// the part of a face add-on, from a picture that may be smaller than the original
function part(image, [, x, y, w, h], width) {
  const scale = image.naturalWidth / 1000,
    out = canvasOf(width, Math.round((width * h) / w)),
    ctx = out.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, x * scale, y * scale, w * scale, h * scale, 0, 0, out.width, out.height)
  return out
}
function load(id) {
  if (!pictures.has(id)) {
    const source = stamps.find(([key]) => key === id)[2],
      loading = picture(address(source)).then((image) => {
        const done = Array.isArray(source) ? part(image, source, source[3]) : image,
          ratio = (done.naturalWidth || done.width) / (done.naturalHeight || done.height)
        if (pictures.get(id) === loading) pictures.set(id, { image: done, ratio })
        return { image: done, ratio }
      })
    pictures.set(id, loading)
    // tried again next time
    loading.catch(() => pictures.get(id) === loading && pictures.delete(id))
  }
  return pictures.get(id)
}
// everything a decoration needs before it can be drawn; rejects when a picture cannot be had
const ready = ({ items }) =>
  Promise.all(
    items.map((item) => (item.art ? load(item.art) : document.fonts.load(fonts[item.font], item.text).catch(() => {}))),
  )
// lets go of the pictures; they are fetched again when needed
export function free() {
  for (const { image } of pictures.values()) if (image?.getContext) image.width = 0
  pictures.clear()
}

const ruler = globalThis.document && canvasOf(1, 1).getContext('2d')
function ratioOf(item) {
  if (item.art) return pictures.get(item.art)?.ratio || 1
  ruler.font = fonts[item.font]
  return (ruler.measureText(item.text).width / 100 + 0.36) / LINE
}

function drawStroke(ctx, { points, pen, width, colour }, w, h) {
  const line = width * Math.sqrt(w * h),
    at = (i) => [points[i] * w, points[i + 1] * h],
    route = new Path2D()
  route.moveTo(...at(0))
  // through the middle of every two points, so a quick hand still draws a curve
  for (let i = 2; i < points.length - 2; i += 2) {
    const [x, y] = at(i),
      [nx, ny] = at(i + 2)
    route.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2)
  }
  // a hair further, or a single dot has no length and is not drawn
  const [endX, endY] = at(points.length - 2)
  route.lineTo(endX + 0.01, endY)
  ctx.save()
  ctx.lineCap = ctx.lineJoin = 'round'
  const pass = (thick, style, alpha = 1) => {
    ctx.lineWidth = line * thick
    ctx.strokeStyle = style
    ctx.globalAlpha = alpha
    ctx.stroke(route)
  }
  if (pen === 'erase') {
    ctx.globalCompositeOperation = 'destination-out'
    pass(1, 'black')
  } else if (pen === 'neon') {
    // a glow out of layers: canvas shadows differ between browsers and sizes
    for (const [thick, alpha] of [[3.4, 0.1], [2.7, 0.14], [2.1, 0.2], [1.5, 0.35], [1, 1]]) pass(thick, colour, alpha)
    pass(0.42, colour === '#ffffff' ? '#fff6c9' : 'white')
  } else pass(1, colour)
  ctx.restore()
}

function drawItem(ctx, item, w, h) {
  const { x, y, wide, tall, turn } = box(item, w, h, ratioOf(item))
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(turn)
  if (item.art) {
    const image = pictures.get(item.art)?.image
    // not there yet: only in the editor, which draws again when it is
    if (image) {
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(image, -wide / 2, -tall / 2, wide, tall)
    }
  } else {
    ctx.scale(tall / LINE / 100, tall / LINE / 100)
    ctx.font = fonts[item.font]
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    ctx.lineWidth = 20
    ctx.strokeStyle = item.colour === '#ffffff' ? '#ff4f93' : 'white'
    ctx.strokeText(item.text, 0, 4)
    ctx.fillStyle = item.colour
    ctx.fillText(item.text, 0, 4)
  }
  ctx.restore()
}

// The whole decoration on a see-through picture of w x h pixels, to lay over the card.
export async function overlay(state, w, h) {
  await ready(state)
  // let go of in the meantime: better no picture than one with a sticker missing
  if (state.items.some((item) => item.art && !pictures.get(item.art)?.image)) throw Error('sticker gone')
  const out = canvasOf(w, h),
    ctx = out.getContext('2d')
  // the doodle comes first, so the eraser cannot touch anything else
  for (const stroke of state.strokes) drawStroke(ctx, stroke, w, h)
  for (const item of state.items) drawItem(ctx, item, w, h)
  return out
}

// ---- the editor

const line = (d) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`
const icons = {
  undo: line('M8 5L3.5 9.5L8 14M4 9.5h10a5.5 5.5 0 0 1 0 11h-4'),
  redo: line('M16 5l4.5 4.5L16 14M20 9.5H10a5.5 5.5 0 0 0 0 11h4'),
  out: line('M4 10.5a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0-13 0M15.5 15.5L20.5 20.5M7.5 10.5h6'),
  in: line('M4 10.5a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0-13 0M15.5 15.5L20.5 20.5M7.5 10.5h6M10.5 7.5v6'),
  smaller: line('M5 12h14'),
  bigger: line('M5 12h14M12 5v14'),
  left: line('M4 5v5h5M4.5 10A8 8 0 1 1 4.5 15'),
  right: line('M20 5v5h-5M19.5 10A8 8 0 1 0 19.5 15'),
  front: line('M12 20V6M6 11l6-6l6 6M5 2.5h14'),
  other: line('M5 5h9v9H5zM10 18h9V9'),
  remove: line('M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5'),
}
const tool = (what, name) => `<button type="button" data-deco="${what}" title="${name}" aria-label="${name}">${icons[what]}</button>`
const choices = (name, label, list) =>
  `<div class="decoRow" role="group" aria-label="${label}">${list
    .map(([value, text, inside = text, look = '']) => `<button type="button" data-${name}="${value}" title="${text}" aria-label="${text}"${look}>${inside}</button>`)
    .join('')}</div>`
const swatches = (name) =>
  choices(name, 'Warna', colours.map(([value, text]) => [value, text, '', ` class="decoColour" style="--colour:${value}"`]))

let sheet
const style = () =>
  (sheet ??= new Promise((done, failed) => {
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: home + 'decorate.css', onload: done })
    link.onerror = () => {
      link.remove()
      sheet = null
      failed(Error('decorate.css'))
    }
    document.head.append(link)
  }))

// host: where it is shown; card: a picture of the card without decoration, which is emptied on closing
export async function openEditor({ host, decor, card, suggestions, onChange, onClose }) {
  await Promise.all([style(), ready(decor.now)])
  const root = document.createElement('div')
  root.className = 'decoEditor'
  root.tabIndex = -1 // a click beside the controls stays in here, not on the page behind
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-modal', 'true')
  root.setAttribute('aria-label', 'Hias foto')
  root.innerHTML = `
    <div class="decoTop">
      <h2>Hias foto</h2>
      ${tool('undo', 'Urungkan')}${tool('redo', 'Ulangi')}${tool('out', 'Perkecil tampilan')}${tool('in', 'Perbesar tampilan')}
      <button type="button" class="primary" data-deco="done">Selesai</button>
    </div>
    <div class="decoView"><div class="decoPaper">
      <canvas class="decoInk" tabindex="0" role="application" aria-label="Kartu foto. Panah menggeser stiker yang dipilih, Delete menghapus."></canvas>
      <div class="decoFrame" hidden><button type="button" class="decoTurn" tabindex="-1" aria-hidden="true"></button></div>
    </div></div>
    <button type="button" class="decoMore" data-deco="more" hidden>Masih ada di bawah ↓</button>
    <div class="decoTools">
      <p class="decoNote">Cuma di kartumu, temanmu menghias kartunya sendiri.</p>
      <div class="decoBar" role="group" aria-label="Yang dipilih">
        ${tool('other', 'Pilih yang lain')}${tool('smaller', 'Kecilkan')}${tool('bigger', 'Besarkan')}${tool('left', 'Putar ke kiri')}${tool('right', 'Putar ke kanan')}${tool('front', 'Taruh paling depan')}${tool('remove', 'Hapus')}
      </div>
      <div class="decoTabs" role="tablist" aria-label="Alat">
        <button type="button" role="tab" id="decoTab0" aria-controls="decoPanel0">Stiker</button>
        <button type="button" role="tab" id="decoTab1" aria-controls="decoPanel1">Coret</button>
        <button type="button" role="tab" id="decoTab2" aria-controls="decoPanel2">Teks</button>
      </div>
      <div class="decoPanel decoStamps" role="tabpanel" id="decoPanel0" aria-labelledby="decoTab0"></div>
      <div class="decoPanel" role="tabpanel" id="decoPanel1" aria-labelledby="decoTab1">
        ${choices('pen', 'Alat coret', [['pen', 'Pena'], ['neon', 'Neon'], ['erase', 'Penghapus']])}
        ${choices('width', 'Tebal', [[0.006, 'Tipis'], [0.013, 'Sedang'], [0.028, 'Tebal']].map(([v, t], i) => [v, t, `<i style="--dot:${6 + i * 6}px"></i>`]))}
        ${swatches('ink')}
        <button type="button" class="decoWipe" data-deco="wipe">Bersihkan coretan</button>
      </div>
      <form class="decoPanel" role="tabpanel" id="decoPanel2" aria-labelledby="decoTab2">
        <div class="decoRow"><input type="text" maxlength="${LONGEST}" placeholder="Tulis nama atau pesan…" aria-label="Tulisan" autocomplete="off" enterkeyhint="done"><button class="primary decoAdd">Tambah</button></div>
        <div class="decoRow decoIdeas"></div>
        ${choices('font', 'Huruf', [['bulat', 'Bulat'], ['santai', 'Santai']])}
        ${swatches('letters')}
      </form>
      <p class="decoSay" role="status"></p>
    </div>`
  const q = (s) => root.querySelector(s),
    all = (s) => [...root.querySelectorAll(s)],
    [view, paper, ink, frame, input] = ['.decoView', '.decoPaper', '.decoInk', '.decoFrame', 'input'].map(q),
    { width: w, height: h } = card,
    ctx = ink.getContext('2d'),
    doodle = canvasOf(w, h), // the finished strokes
    trial = canvasOf(w, h), // the same with the one being drawn
    pointers = new Map(),
    chosen = { pen: 'pen', width: 0.013, ink: colours[0][0], letters: colours[0][0], font: 'bulat' }
  ink.width = w
  ink.height = h
  card.className = 'decoCard'
  paper.prepend(card)
  let draft = null, // while something is dragged, drawn or typed: how it looks, before it counts as a step
    selected = null, // the id of an item
    mode = 0,
    gesture = null,
    zoom = 1,
    fit = 1, // width of the paper at zoom 1
    drawn = [], // the strokes on `doodle`
    due = 0,
    closed = false,
    lower = false, // the part below was seen
    serial = 0

  const state = () => draft ?? decor.now,
    item = () => state().items.find((it) => it.id === selected),
    name = (it) => (it.art ? stamps.find(([id]) => id === it.art)[1] : '"' + it.text + '"'),
    say = (text) => (q('.decoSay').textContent = text)

  // ---- picture on the screen
  function paint() {
    due = 0
    if (closed) return
    const { strokes, items } = state(),
      live = gesture?.kind === 'draw' ? gesture.stroke : null,
      done = live ? strokes.slice(0, -1) : strokes,
      flat = doodle.getContext('2d')
    // usually there is just one more than before
    if (!drawn.every((stroke, i) => stroke === done[i])) {
      flat.clearRect(0, 0, w, h)
      drawn = []
    }
    for (const stroke of done.slice(drawn.length)) drawStroke(flat, stroke, w, h)
    drawn = done.slice()
    let under = doodle
    if (live) {
      const now = trial.getContext('2d')
      now.globalCompositeOperation = 'copy'
      now.drawImage(doodle, 0, 0)
      now.globalCompositeOperation = 'source-over'
      drawStroke(now, live, w, h)
      under = trial
    }
    ctx.clearRect(0, 0, w, h)
    ctx.drawImage(under, 0, 0)
    for (const it of items) drawItem(ctx, it, w, h)
    const it = item()
    frame.hidden = !it
    if (!it) return
    const at = box(it, w, h, ratioOf(it))
    Object.assign(frame.style, {
      left: (at.x / w) * 100 + '%',
      top: (at.y / h) * 100 + '%',
      width: (at.wide / w) * 100 + '%',
      height: (at.tall / h) * 100 + '%',
      transform: `translate(-50%, -50%) rotate(${at.turn}rad)`,
    })
  }
  const repaint = () => (due ||= requestAnimationFrame(paint))

  function resize() {
    if (closed || !view.clientWidth || !view.clientHeight) return
    fit = Math.min(view.clientWidth, (view.clientHeight * w) / h)
    paper.style.width = fit * zoom + 'px'
    below()
  }
  // on a phone a long card starts at its top; says so until it is scrolled
  function below() {
    lower ||= view.scrollTop > 20
    q('.decoMore').hidden = lower || view.scrollHeight - view.clientHeight < 40
  }
  view.onscroll = below
  // keeps the point under (x, y) of the screen where it is
  function zoomTo(next, x, y) {
    const before = paper.getBoundingClientRect(),
      seen = view.getBoundingClientRect()
    x ??= seen.left + seen.width / 2
    y ??= seen.top + seen.height / 2
    const [u, v] = toCard(x, y, before)
    zoom = clamp(next, 1, Math.max(4, (view.clientWidth * 2) / fit))
    resize()
    const after = paper.getBoundingClientRect()
    view.scrollLeft += after.left + u * after.width - x
    view.scrollTop += after.top + v * after.height - y
    refresh()
  }

  // ---- state on the controls
  function refresh() {
    if (closed) return
    const it = item(),
      text = it?.text !== undefined ? it : null
    if (!it) selected = null
    q('[data-deco=undo]').disabled = !decor.undoable
    q('[data-deco=redo]').disabled = !decor.redoable
    q('[data-deco=out]').disabled = zoom <= 1
    q('[data-deco=wipe]').disabled = !state().strokes.length
    for (const what of ['smaller', 'bigger', 'left', 'right', 'front', 'remove']) q(`[data-deco=${what}]`).disabled = !it
    q('[data-deco=other]').disabled = !state().items.length
    all('.decoTabs button').forEach((tab, i) => {
      tab.setAttribute('aria-selected', i === mode)
      tab.tabIndex = i === mode ? 0 : -1
    })
    all('.decoPanel').forEach((panel, i) => (panel.hidden = i !== mode))
    const now = { ...chosen, ...(text && { letters: text.colour, font: text.font }) }
    for (const what in now) for (const b of all(`[data-${what}]`)) b.setAttribute('aria-pressed', b.dataset[what] === String(now[what]))
    q('.decoAdd').textContent = text ? 'Oke' : 'Tambah'
    if (text && document.activeElement !== input) input.value = text.text
    root.classList.toggle('drawing', mode === 1)
    repaint()
    // a button that has just been switched off gives the focus to the page behind
    if (document.activeElement?.disabled) ink.focus({ preventScroll: true })
  }
  function settle() {
    const next = draft
    draft = null
    if (next && decor.commit(next)) onChange()
    refresh()
  }
  const change = (next) => {
    draft = next
    settle()
  }
  const swap = (next) => ({ ...state(), items: state().items.map((it) => (it.id === next.id ? next : it)) })
  // Where a text ends up, and how big, is what is kept: or it would stick at the edge on the way back.
  function held(it) {
    const b = box(it, w, h, ratioOf(it))
    return { ...it, x: b.x / w, y: b.y / h, ...(it.text !== undefined && { size: b.tall / Math.sqrt(w * h) }) }
  }
  function pick(id) {
    if (id === selected) return
    // a text that was being typed is done; one that was emptied goes back to what it was
    settle()
    selected = id
    input.value = ''
    const it = item()
    if (it) say(name(it) + ' dipilih.')
    if (it?.text !== undefined) mode = 2
    else if (it && mode === 2) mode = 0
    refresh()
  }
  function add(it) {
    if (state().items.length >= MOST) return say('Sudah penuh, hapus sesuatu dulu.')
    // in the middle of what is on the screen, a little aside of the last one
    const seen = view.getBoundingClientRect(),
      [x, y] = toCard(seen.left + seen.width / 2, seen.top + seen.height / 2, paper.getBoundingClientRect()),
      shift = ((serial++ % 5) - 2) * 0.05
    const made = { id: Date.now() + '-' + serial, x: clamp(x + shift, 0.1, 0.9), y: clamp(y + shift / 2, 0.05, 0.95), turn: 0, ...it }
    // a sticker that took long to load: what is being drawn or dragged ends here
    gesture = null
    settle()
    change({ ...state(), items: [...state().items, made] })
    selected = mode === 1 ? null : made.id
    say(name(made) + ' ditambahkan.')
    refresh()
    ink.focus({ preventScroll: true })
  }
  async function stamp(id) {
    try {
      await load(id)
    } catch {
      return say('Stikernya gagal dimuat. Coba lagi.')
    }
    if (!closed) add({ art: id, size: 0.2 })
  }

  const actions = {
    undo: () => (settle(), decor.undo() && (onChange(), restored())),
    redo: () => (settle(), decor.redo() && (onChange(), restored())),
    out: () => zoomTo(zoom / 1.5),
    in: () => zoomTo(zoom * 1.5),
    done: () => close(),
    more() {
      view.scrollBy({ top: view.clientHeight * 0.8, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
      ink.focus({ preventScroll: true })
    },
    smaller: () => change(swap(held(sized(item(), item().size / 1.15)))),
    bigger: () => change(swap(held(sized(item(), item().size * 1.15)))),
    left: () => change(swap({ ...item(), turn: item().turn - Math.PI / 12 })),
    right: () => change(swap({ ...item(), turn: item().turn + Math.PI / 12 })),
    front: () => change({ ...state(), items: [...state().items.filter((it) => it.id !== selected), item()] }),
    remove() {
      const gone = item()
      change({ ...state(), items: state().items.filter((it) => it !== gone) })
      input.value = ''
      say(name(gone) + ' dihapus.')
      ink.focus({ preventScroll: true })
    },
    other() {
      const { items } = state()
      pick(items[(items.findIndex((it) => it.id === selected) + 1) % items.length].id)
    },
    wipe: () => change({ ...state(), strokes: [] }),
  }
  // a picture that came back may have been let go of
  function restored() {
    input.value = ''
    refresh()
    ready(state()).then(repaint, () => say('Ada stiker yang gagal dimuat.'))
  }

  root.addEventListener('click', (e) => {
    const b = e.target.closest('button')
    if (!b || (gesture && b.dataset.deco !== 'done')) return
    const { deco, art, idea } = b.dataset
    if (deco) actions[deco]()
    else if (art) stamp(art)
    else if (idea) addText(idea)
    else if (b.role === 'tab' || b.getAttribute('role') === 'tab') tab(all('.decoTabs button').indexOf(b))
    else
      for (const what in chosen)
        if (b.dataset[what] !== undefined) {
          chosen[what] = what === 'width' ? +b.dataset[what] : b.dataset[what]
          const it = item()
          if (it?.text !== undefined && what === 'letters') change(swap({ ...it, colour: chosen.letters }))
          if (it?.text !== undefined && what === 'font') change(swap({ ...it, font: chosen.font }))
          refresh()
        }
  })
  function tab(i) {
    mode = i
    // only what belongs to the tab stays picked
    if (i === 1 || (item() && (item().text !== undefined) !== (i === 2))) pick(null)
    refresh()
  }

  // ---- text
  function addText(value) {
    const text = cleanText(value).trim()
    if (blank(text)) return input.focus()
    if (item()?.text !== undefined) pick(null)
    add({ text, font: chosen.font, colour: chosen.letters, size: 0.09 })
    input.value = ''
  }
  input.oninput = () => {
    const it = item(),
      text = cleanText(input.value)
    if (it?.text === undefined) return
    // emptied: it stays as it was
    draft = !blank(text) ? swap({ ...it, text }) : null
    repaint()
  }
  input.onchange = () => {
    settle()
    // letters the font had not loaded for
    ready(state()).then(repaint, () => {})
  }
  q('form').onsubmit = (e) => {
    e.preventDefault()
    if (item()?.text !== undefined) pick(null)
    else addText(input.value)
  }

  // ---- fingers, pen and mouse
  const place = (e) => {
    const [x, y] = toCard(e.clientX, e.clientY, ink.getBoundingClientRect())
    return [x * w, y * h]
  }
  const points = () => [...pointers.values()]
  const screen = () => {
    const [a, b] = points().map((p) => p.at)
    return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, gap: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 }
  }
  const round = (n) => Math.round(clamp(n, -0.2, 1.2) * 1e4) / 1e4
  function ends() {
    gesture = null
    settle()
  }
  ink.onpointerdown = (e) => {
    if (e.pointerType === 'mouse' && e.button) return
    // the hand came down before the pen
    if (e.pointerType === 'pen' && !points().some((p) => p.pen)) {
      pointers.clear()
      gesture = draft = null
    }
    // the hand that rests next to a pen, and a third finger
    if (points().some((p) => p.pen) || pointers.size > 1) return
    e.preventDefault()
    ink.focus({ preventScroll: true })
    ink.setPointerCapture(e.pointerId)
    const at = place(e)
    pointers.set(e.pointerId, { card: at, at: [e.clientX, e.clientY], pen: e.pointerType === 'pen' })
    if (pointers.size === 2) {
      // a second finger: turn and size what the first one holds, or move the view
      const holds = gesture?.kind === 'move'
      if (gesture?.kind === 'draw' && gesture.stroke.points.length > 24) return
      draft = holds ? draft : null
      gesture = holds
        ? { kind: 'pinch', item: item(), from: points().map((p) => p.card) }
        : { kind: 'view', zoom, ...screen(), left: view.scrollLeft, top: view.scrollTop }
      return repaint()
    }
    if (mode === 1) {
      const stroke = { points: [round(at[0] / w), round(at[1] / h)], pen: chosen.pen, width: chosen.width * (chosen.pen === 'erase' ? 2 : 1), colour: chosen.ink }
      gesture = { kind: 'draw', stroke }
      draft = { ...state(), strokes: [...state().strokes, stroke] }
      return repaint()
    }
    const least = (22 * w) / paper.clientWidth,
      hit = state().items.findLast((it) => hits(box(it, w, h, ratioOf(it)), ...at, least))
    if (hit) {
      pick(hit.id)
      const b = box(hit, w, h, ratioOf(hit))
      gesture = { kind: 'move', item: item(), from: at, x: b.x, y: b.y }
    } else gesture = { kind: 'pan', x: e.clientX, y: e.clientY, left: view.scrollLeft, top: view.scrollTop }
  }
  ink.onpointermove = (e) => {
    const mine = pointers.get(e.pointerId)
    if (!mine) return
    // the button was let go of where the page could not see it
    if (e.pointerType === 'mouse' && !e.buttons) return ink.onpointerup(e)
    mine.card = place(e)
    mine.at = [e.clientX, e.clientY]
    const g = gesture
    if (!g) return
    if (g.kind === 'draw') {
      if (mine !== points()[0]) return
      const more = []
      for (const one of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
        const [x, y] = place(one),
          list = more.length ? more : g.stroke.points,
          [px, py] = list.slice(-2)
        // nearer than about a pixel and a half on the screen adds nothing
        if (Math.hypot(x - px * w, y - py * h) * (paper.clientWidth / w) > 1.5) more.push(round(x / w), round(y / h))
      }
      if (!more.length) return
      g.stroke = { ...g.stroke, points: g.stroke.points.concat(more) }
      draft = { ...draft, strokes: [...draft.strokes.slice(0, -1), g.stroke] }
    } else if (g.kind === 'move') {
      const [dx, dy] = [mine.card[0] - g.from[0], mine.card[1] - g.from[1]]
      // a tap that trembles is not a move
      if (!draft && Math.hypot(dx, dy) * (paper.clientWidth / w) < 4) return
      draft = swap(held({ ...g.item, x: (g.x + dx) / w, y: (g.y + dy) / h }))
    } else if (g.kind === 'pinch') draft = swap(held(pinch(g.item, g.from, points().map((p) => p.card), w, h)))
    else if (g.kind === 'pan') {
      view.scrollLeft = g.left - (e.clientX - g.x)
      view.scrollTop = g.top - (e.clientY - g.y)
      g.far ||= Math.hypot(e.clientX - g.x, e.clientY - g.y) > 6
    } else if (g.kind === 'view' && pointers.size === 2) {
      const now = screen()
      view.scrollLeft -= now.x - g.x
      view.scrollTop -= now.y - g.y
      zoomTo((zoom * now.gap) / g.gap, now.x, now.y)
      Object.assign(g, now)
    }
    repaint()
  }
  ink.onpointerup = ink.onpointercancel = (e) => {
    const first = points()[0]
    const mine = pointers.get(e.pointerId)
    if (!mine) return
    pointers.delete(e.pointerId)
    // the finger that joined a drawing hand
    if (gesture?.kind === 'draw' && mine !== first) return
    if (gesture?.kind === 'pan' && !gesture.far && e.type === 'pointerup') pick(null)
    ends()
  }
  const turner = q('.decoTurn')
  turner.onpointerdown = (e) => {
    e.preventDefault()
    e.stopPropagation()
    turner.setPointerCapture(e.pointerId)
    const it = item(),
      b = box(it, w, h, ratioOf(it))
    gesture = { kind: 'turn', item: it, middle: [b.x, b.y], from: place(e) }
  }
  turner.onpointermove = (e) => {
    if (gesture?.kind !== 'turn') return
    if (e.pointerType === 'mouse' && !e.buttons) return ends()
    const { middle, from } = gesture,
      next = pinch(gesture.item, [middle, from], [middle, place(e)], w, h)
    draft = swap(held({ ...next, x: gesture.item.x, y: gesture.item.y }))
    repaint()
  }
  turner.onpointerup = turner.onpointercancel = () => gesture?.kind === 'turn' && ends()

  // ---- keyboard
  root.addEventListener('keydown', (e) => {
    // nothing here is for the room behind
    e.stopPropagation()
    if (gesture && e.key !== 'Tab') return e.preventDefault()
    const typing = e.target === input,
      key = e.key.length === 1 ? e.key.toLowerCase() : e.key
    if (e.key === 'Escape') {
      e.preventDefault()
      return back()
    }
    if (e.key === 'Tab') {
      const stops = all('button, input, canvas[tabindex]').filter((s) => s.tabIndex >= 0 && !s.disabled && s.offsetParent),
        edge = e.shiftKey ? stops[0] : stops.at(-1)
      if (document.activeElement !== edge && !(e.shiftKey && document.activeElement === root)) return
      e.preventDefault()
      return (e.shiftKey ? stops.at(-1) : stops[0]).focus()
    }
    if (typing) return
    if ((e.ctrlKey || e.metaKey) && (key === 'z' || key === 'y')) {
      e.preventDefault()
      return actions[key === 'y' || e.shiftKey ? 'redo' : 'undo']()
    }
    const tabs = all('.decoTabs button'),
      from = tabs.indexOf(e.target)
    if (from >= 0) {
      const to = { ArrowRight: from + 1, ArrowLeft: from + 2, Home: 0, End: 2 }[e.key]
      if (to === undefined) return
      e.preventDefault()
      tab(to % 3)
      return tabs[to % 3].focus()
    }
    if (e.target !== ink || e.ctrlKey || e.metaKey || e.altKey || !item()) return
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key],
      does = { Delete: 'remove', Backspace: 'remove', '+': 'bigger', '=': 'bigger', '-': 'smaller' }[e.key]
    if (!move && !does) return
    e.preventDefault()
    if (does) return actions[does]()
    const by = Math.sqrt(w * h) * (e.shiftKey ? 0.05 : 0.01),
      b = box(item(), w, h, ratioOf(item()))
    change(swap(held({ ...item(), x: (b.x + move[0] * by) / w, y: (b.y + move[1] * by) / h })))
  })

  // ---- the shelf of stickers
  for (const [id, label, source] of stamps) {
    const b = Object.assign(document.createElement('button'), { type: 'button', title: label })
    b.dataset.art = id
    b.setAttribute('aria-label', label)
    if (Array.isArray(source))
      picture(home + 'vision/sticker-' + source[0] + '-thumb.webp').then(
        (image) => closed || b.append(part(image, source, 96)),
        () => (b.textContent = label),
      )
    else b.append(Object.assign(new Image(), { src: address(source), alt: '', loading: 'lazy', draggable: false }))
    q('.decoStamps').append(b)
  }
  for (const idea of suggestions) {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: idea })
    b.dataset.idea = idea
    q('.decoIdeas').append(b)
  }

  host.append(root)
  const watch = new ResizeObserver(() => {
    resize()
    repaint()
  })
  // first hides the other tabs, or there is no room left to measure
  refresh()
  resize()
  // a long strip would be too narrow to work on: start as wide as the screen allows
  if (fit < 220) zoom = clamp((view.clientWidth * 0.94) / fit, 1, 360 / fit)
  resize()
  watch.observe(view)
  refresh() // the zoom buttons
  q('.decoTabs button').focus({ preventScroll: true })
  // the first letters drawn with a font that is still loading would be another font
  for (const font of Object.values(fonts)) document.fonts.load(font).then(repaint, () => {})

  function close() {
    if (closed) return
    settle()
    closed = true
    cancelAnimationFrame(due)
    watch.disconnect()
    // phones are slow to give canvas memory back by themselves
    for (const c of [...all('canvas'), doodle, trial]) c.width = 0
    root.remove()
    onClose()
  }
  // Escape: first lets go of what is picked, then leaves
  function back() {
    if (gesture) return
    if (!selected) return close()
    pick(null)
    ink.focus({ preventScroll: true })
  }
  return {
    close,
    back,
    // something is being drawn, dragged or typed
    get busy() {
      return !!draft
    },
  }
}
