// Photo booth: the chosen people count down together and each device composes its own card from the
// video it already has, so no photo is ever uploaded.
import { GIFEncoder, quantize, applyPalette } from 'gifenc'
import { scenes } from './scenes.js'
import { cardDate } from './anniversary.js'
import { remember } from './storage.js'

const counts = [3, 4, 6]
const timers = [3, 5, 10]
const SHOT = [800, 600],
  // frames for the moving picture: small, grabbed during the last second of each countdown
  CLIP = [400, 300],
  CLIP_FRAMES = 10,
  PREVIEW = 900

export function photoBooth({
  send,
  faces,
  setMirror,
  mountLooks,
  icon,
  notify,
  album,
}) {
  const root = document.createElement('div')
  root.id = 'booth'
  root.hidden = true
  root.innerHTML = `<div class="boothCard" role="dialog" aria-label="Photo booth" tabindex="-1">
    <div class="boothStage"><canvas></canvas></div>
    <div class="boothSide">
      <h2>Photo booth</h2>
      <p class="boothNote">Hasilnya cuma ada di perangkat masing-masing.</p>
      <div class="boothTabs" role="tablist">
        <button type="button" role="tab" data-tab="frame">Bingkai</button>
        <button type="button" role="tab" data-tab="people">Isi kotak</button>
        <button type="button" role="tab" data-tab="camera">Kamera</button>
      </div>
      <div class="boothPane">
        <section data-pane="frame">
          <div role="group"><span>Jumlah foto</span><div class="boothCounts"></div></div>
          <div role="group"><span>Bingkai</span><div class="boothThemes"></div></div>
        </section>
        <section data-pane="people">
          <div role="group" class="boothPresetRow"><span>Atur sekaligus</span><div class="boothPresets"></div></div>
          <div role="group"><span>Pilih kotak (atau tap di gambar)</span><div class="boothSlots"></div></div>
          <div role="group"><span class="boothAsk"></span><div class="boothPeople"></div></div>
          <div role="group"><span>Latar bareng</span><div class="boothScenes"></div></div>
          <p class="boothSceneHint" aria-live="polite"></p>
        </section>
        <section data-pane="camera">
          <video class="boothMe" muted autoplay playsinline hidden></video>
          <button type="button" class="secondary boothMirror" data-do="mirror">Cermin</button>
          <div class="boothLooks"></div>
        </section>
      </div>
      <div class="boothFoot">
        <p class="boothSummary" aria-live="polite"></p>
        <div role="group" class="boothAgain"><span>Mau ulang foto?</span><div class="boothRetakes"></div></div>
        <div role="group" class="boothTimerRow"><span>Hitung mundur</span><div class="boothTimers"></div></div>
        <button type="button" class="primary" data-do="start">Mulai foto</button>
        <div class="boothDone">
          <button type="button" class="primary" data-do="retake">Ulang foto</button>
          <label class="boothDressed"><input type="checkbox" checked> Pakai hiasan</label>
          <button type="button" class="secondary" data-do="decorate">Hias foto</button>
          <button type="button" class="primary" data-do="save">Unduh foto</button>
          <button type="button" class="secondary" data-do="gif">Unduh GIF</button>
          <div class="boothKeep" hidden></div>
          <button type="button" class="boothLink" data-do="again">Sesi baru</button>
        </div>
        <button type="button" class="boothLink" data-do="previous" hidden>Unduh foto sebelumnya</button>
      </div>
    </div>
    <button type="button" data-do="close" class="boothClose" title="Tutup photo booth" aria-label="Tutup photo booth"></button>
    <div class="boothShoot" hidden>
      <p class="boothStep" aria-live="polite"></p>
      <div class="boothView"><div><canvas width="800" height="600"></canvas><span class="count"></span></div></div>
      <div class="boothStrip"></div>
      <div class="boothVerdict">
        <button type="button" class="secondary" data-do="redo">Ulang foto ini</button>
        <button type="button" class="primary" data-do="next">Oke, lanjut</button>
      </div>
      <button type="button" class="boothLink" data-do="abort">Batalkan sesi</button>
      <button type="button" data-do="close" class="boothClose" title="Tutup photo booth" aria-label="Tutup photo booth"></button>
    </div>
  </div>`
  document.body.append(root)
  const q = (s) => root.querySelector(s),
    canvas = q('.boothStage canvas'),
    view = q('.boothView canvas'),
    count = q('.count'),
    art = new Map()
  for (const b of root.querySelectorAll('.boothClose')) b.append(icon('x'))
  // for telling the backgrounds apart without reading
  const person = '<svg viewBox="0 0 64 48"><circle cx="32" cy="19" r="10"/><path d="M12 48c2-14 9-19 20-19s18 5 20 19z"/></svg>'

  let theme = localStorage.nobarBooth || 'love',
    total = counts.includes(+localStorage.nobarBoothCount) ? +localStorage.nobarBoothCount : 3,
    seconds = timers.includes(+localStorage.nobarBoothTimer) ? +localStorage.nobarBoothTimer : 3,
    // who is in each photo box; an empty entry means "the first three in the room"
    plan = [],
    selected = null,
    // the background everyone in a box shares; '' leaves them in their own rooms
    scene = '',
    // finds the people for it, a promise; kept only while a card is being shot
    cutter,
    // the newest cut-out of each camera, for the preview; whoever has none stands on it in a frame
    cuts = new Map(),
    cutting = false,
    // a first look was taken, so the cutter is ready
    looked = false,
    rest = 0,
    // nobody can be cut out on this device
    trouble = false,
    // the background asked for, until the server answers; the clock says that it never did
    asked,
    unanswered,
    // the people of a photo that was just taken, while they are being cut out
    held = null,
    tab = 'frame',
    // the chosen frame is still to be scrolled to
    aim = false,
    layouts = {},
    shots = [],
    clips = [],
    // the box on the shooting screen: counting down, or waiting for a yes or a redo
    step = null,
    session = null,
    pace = 3,
    refreshLooks,
    busy = false,
    making = false,
    unsaved = false,
    previous,
    // "Hias foto" (decorate.js): what was put on the card, whether it is shown, and the open editor
    decor = null,
    dressed = true,
    editor = null,
    opening = false,
    // cards on their way out: what is added to one now would be lost
    putting = 0,
    decorateTools = null,
    // the decoration at preview size, and of which card it is
    trim = null,
    timer,
    run = 0

  const complete = () => !busy && shots.filter(Boolean).length === total
  const missing = () => [...Array(total).keys()].find((i) => !shots[i])
  const label = (f) => (f.self ? 'Aku' : f.name)

  // one photo window fits three people
  function boxPeople(i, all = faces()) {
    return (plan[i] ? all.filter((f) => plan[i].includes(f.id)) : all).slice(0, 3)
  }
  // A box whose people all left goes back to everyone; says whether there was one.
  function dropLeavers() {
    const here = faces().map((f) => f.id),
      left = (ids) => ids && !ids.some((id) => here.includes(id)),
      any = plan.some(left)
    if (any) plan = plan.map((ids) => (left(ids) ? null : ids))
    return any
  }
  // Nobody left to photograph: the countdown ends rather than taking a picture of someone else.
  function abandoned() {
    if (!busy || held || boxPeople(step).length) return false
    stop()
    dropCutter()
    dropLeavers()
    update()
    notify('Orang di kotak ini keluar, jadi fotonya dibatalkan. Cek lagi isi tiap kotak.')
    return true
  }

  // Only the two layers on screen are kept, rasterised at preview size: caching every frame at
  // full size would cost about a gigabyte.
  function layer(name) {
    let entry = art.get(name)
    if (!entry) {
      entry = { img: new Image(), bitmap: null }
      art.set(name, entry)
      entry.img.onload = () => {
        const { naturalWidth: w, naturalHeight: h } = entry.img,
          scale = Math.min(1, PREVIEW / Math.max(w, h))
        const c = Object.assign(document.createElement('canvas'), {
          width: Math.round(w * scale),
          height: Math.round(h * scale),
        })
        c.getContext('2d').drawImage(entry.img, 0, 0, c.width, c.height)
        entry.bitmap = c
        if (!root.hidden) paint()
      }
      entry.img.src = 'booth/' + name
    }
    return entry
  }

  // Crop to fill the box without stretching anyone.
  function cover(ctx, source, sw, sh, x, y, w, h, mirrored) {
    const scale = Math.max(w / sw, h / sh),
      cw = w / scale,
      ch = h / scale
    ctx.save()
    ctx.translate(x + (mirrored ? w : 0), y)
    if (mirrored) ctx.scale(-1, 1)
    ctx.drawImage(source, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, w, h)
    ctx.restore()
  }
  const filming = (person) => person.on && !!person.video?.videoWidth
  function group(ctx, w, h, people) {
    const cw = w / people.length
    ctx.fillStyle = '#e9e4ff'
    ctx.fillRect(0, 0, w, h)
    ctx.save()
    // an outstretched arm stays inside the photo
    ctx.beginPath()
    ctx.rect(0, 0, w, h)
    ctx.clip()
    if (scene) backdrop(ctx, w, h)
    people.forEach((person, i) => {
      const x = i * cw,
        source = person.still || (filming(person) && person.video),
        // a photo has its own cut-outs (null: not found), the preview the newest ones
        cut = scene && source && (person.cut === undefined ? cuts.get(person.id) : person.cut)
      if (cut) stand(ctx, cut, person.mirrored, x, cw, h, w)
      else if (source) (scene ? framed : cover)(ctx, source, source.videoWidth || source.width, source.videoHeight || source.height, x, 0, cw, h, person.mirrored)
      else {
        ctx.fillStyle = '#c9b8ff'
        ctx.fillRect(x + 4, 4, cw - 8, h - 8)
        ctx.fillStyle = '#35205e'
        ctx.font = Math.round(h / 11) + 'px CherryBomb, sans-serif'
        ctx.textAlign = 'center'
        ctx.fillText(person.name, x + cw / 2, h / 2 + h / 30, cw - 30)
      }
    })
    ctx.restore()
  }

  // Somebody who is not cut out: their camera as a picture hung on the shared background.
  function framed(ctx, source, sw, sh, x, y, w, h, mirrored) {
    const edge = w * 0.07,
      wide = w - edge * 2,
      tall = Math.min(h - edge * 2, wide * 1.2),
      top = y + (h - tall) / 2
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(x + edge, top, wide, tall, edge)
    ctx.lineWidth = edge * 0.7
    ctx.strokeStyle = 'white'
    ctx.stroke()
    ctx.clip()
    cover(ctx, source, sw, sh, x + edge, top, wide, tall, mirrored)
    ctx.restore()
  }

  let scenery = new Image(),
    sceneryOf = ''
  // fetched as soon as it is chosen; one that failed is fetched again the next time
  function loadScenery() {
    if (!scene || scene.startsWith('#') || (sceneryOf === scene && !(scenery.complete && !scenery.naturalWidth))) return
    sceneryOf = scene
    scenery = new Image()
    scenery.onload = () => root.hidden || paint()
    scenery.src = scene + '.webp'
  }
  function backdrop(ctx, w, h) {
    if (scene.startsWith('#')) {
      ctx.fillStyle = scene
      return ctx.fillRect(0, 0, w, h)
    }
    // not there yet, or not to be had: the plain colour underneath
    if (sceneryOf !== scene || !scenery.naturalWidth) return
    // day and night have a drawn couple on the right, so only their left is used
    const { naturalWidth: sw, naturalHeight: sh } = scenery,
      part = scene === 'day' || scene === 'night' ? 0.66 : 1,
      scale = Math.max(w / (sw * part), h / sh),
      left = part < 1 ? 0 : (sw - w / scale) / 2
    ctx.drawImage(scenery, left, 0, w / scale, h / scale, 0, 0, w, h)
  }
  // One cut-out person in their part of the box. They may reach into their neighbour's part, as
  // shoulders do. `box` is the width of the whole box.
  const faded = document.createElement('canvas')
  function stand(ctx, cut, mirrored, x, cw, h, box) {
    const { picture } = cut,
      scale = Math.max(cw / picture.width, h / picture.height),
      w = picture.width * scale,
      tall = picture.height * scale,
      middle = (mirrored ? 1 - cut.middle : cut.middle) * w,
      clamp = (value, low, high) => Math.min(high, Math.max(low, value))
    const left = clamp(x + cw / 2 - middle, x + cw - w, x),
      soft = w * 0.12
    // an arm or shoulder that leaves the camera picture ends in the middle of the box: fade it out there
    let shown = picture
    if (left > 1 || left + w < box - 1) {
      if (faded.width !== Math.ceil(w) || faded.height !== Math.ceil(tall)) {
        faded.width = Math.ceil(w)
        faded.height = Math.ceil(tall)
      }
      const ink = faded.getContext('2d'),
        fade = ink.createLinearGradient(0, 0, w, 0),
        [start, end] = mirrored ? [left + w < box - 1, left > 1] : [left > 1, left + w < box - 1]
      fade.addColorStop(0, start ? 'transparent' : 'black')
      fade.addColorStop(soft / w, 'black')
      fade.addColorStop(1 - soft / w, 'black')
      fade.addColorStop(1, end ? 'transparent' : 'black')
      ink.globalCompositeOperation = 'copy'
      ink.drawImage(picture, 0, 0, w, tall)
      ink.globalCompositeOperation = 'destination-in'
      ink.fillStyle = fade
      ink.fillRect(0, 0, faded.width, faded.height)
      shown = faded
    }
    ctx.save()
    ctx.translate(left, clamp(h * 0.06 - cut.top * tall, h - tall, 0))
    if (mirrored) ctx.transform(-1, 0, 0, 1, w, 0)
    ctx.drawImage(shown, 0, 0, w, tall)
    ctx.restore()
  }

  // Copies of the cameras in a box: finding the people may take a while, the pose must not change.
  const freeze = (people, tallest) =>
    people.map((person) => {
      if (!filming(person)) return person
      const v = person.video,
        scale = Math.min(1, tallest / v.videoHeight),
        still = Object.assign(document.createElement('canvas'), {
          width: Math.round(v.videoWidth * scale),
          height: Math.round(v.videoHeight * scale),
        })
      still.getContext('2d').drawImage(v, 0, 0, still.width, still.height)
      return { ...person, still }
    })
  const loadCutter = () =>
    (cutter ??= import(new URL('./vision/effects.js', import.meta.url).href).then((m) => m.createCutter()))
  function dropCutter() {
    cutter?.then((c) => c.stop()).catch(() => {})
    cutter = null
    looked = false
    cuts.clear()
  }
  // Everybody on the card cut out a few times a second, so the background is seen before the
  // countdown. It rests as long as it works, which leaves a slow phone room for the call.
  async function follow() {
    if (cutting || trouble || !scene || held || performance.now() < rest) return
    const shown = new Map()
    for (const i of step === null ? Array(total).keys() : busy ? [step] : [])
      for (const person of boxPeople(i)) if (filming(person)) shown.set(person.id, person)
    // a camera that comes back starts afresh
    const on = new Set(faces().filter(filming).map((person) => person.id))
    for (const id of cuts.keys()) if (!on.has(id)) cuts.delete(id)
    if (!shown.size || (step === null && complete())) return
    cutting = true
    const began = performance.now(),
      mine = loadCutter()
    try {
      const { cut } = await mine
      for (const person of shown.values()) {
        // the photo goes first
        if (held || mine !== cutter) break
        if (!filming(person)) continue
        const [{ still }] = freeze([person], 360),
          found = await cut(still, person.sticker),
          old = cuts.get(person.id)
        still.width = 0
        if (mine !== cutter) break
        looked = true
        // one missed look does not make somebody jump into a frame and back
        if (!found && !(old && performance.now() - old.at > 1000)) continue
        if (old) old.picture.width = 0
        if (found) cuts.set(person.id, { ...found, at: performance.now() })
        else cuts.delete(person.id)
      }
    } catch (error) {
      if (mine === cutter) {
        console.warn('shared background', error)
        dropCutter()
        trouble = true
      }
    }
    cutting = false
    rest = performance.now() + Math.min(1000, performance.now() - began)
    sceneHint()
  }
  function sceneHint() {
    const text = !scene
      ? shots.length ? '' : 'Semua dipotong dari kamarnya dan ditaruh di satu latar.'
      : trouble
      ? 'Perangkat ini gagal memotong kalian dari kamar, jadi kalian tampil di bingkai di atas latar.'
      : looked
      ? 'Begini jadinya nanti. Yang tidak kebaca kamera tampil di bingkai.'
      : faces().some(filming)
      ? 'Menyiapkan potongan kalian… sementara ini tampil di bingkai.'
      : 'Nyalakan kamera biar kalian kelihatan di latar ini.'
    // only on a change, or a screen reader says it over and over
    if (q('.boothSceneHint').textContent !== text) q('.boothSceneHint').textContent = text
  }
  // The photo and the moments before it, with everyone cut out. The background always stays: whoever
  // is not found, or not in time, gets `cut: null` and is drawn in a frame on it.
  async function share([photo, ...moments]) {
    const mine = run
    let failed
    const cutOut = async (people, until) => {
      const all = []
      for (const person of people) {
        let cut = null,
          timer
        if (person.still && !failed && mine === run)
          try {
            const late = new Promise((_, fail) => (timer = setTimeout(() => fail(Error('timeout')), until - performance.now())))
            cut = await Promise.race([loadCutter().then((c) => c.cut(person.still, person.sticker)), late])
          } catch (error) {
            failed = error
            // a slow first download goes on, for the next photo
            if (mine === run) console.warn('shared background', error)
            if (mine === run && error.message !== 'timeout') {
              dropCutter()
              trouble = true
            }
          }
        clearTimeout(timer)
        all.push(person.still ? { ...person, cut } : person)
      }
      return all
    }
    const done = [await cutOut(photo, performance.now() + 30000)],
      lost = done[0].filter((person) => person.cut === null).map(label)
    if (mine !== run) return done
    if (failed?.message === 'timeout') notify('Pemotong latarnya belum siap: ' + lost.join(', ') + ' tampil di bingkai. Coba ulang foto ini sebentar lagi.')
    else if (failed) notify('Perangkat ini gagal memotong kalian dari kamar, jadi kalian tampil di bingkai.')
    else if (lost.length) notify(lost.join(', ') + ' tidak kebaca kamera, jadi tampil di bingkai.')
    // The GIF gets what a slow phone manages in a while; moments that do not match the photo are left out.
    const until = performance.now() + 8000
    for (const people of moments) {
      if (mine !== run || performance.now() > until) break
      const next = await cutOut(people, until)
      if (next.every((p) => !p.cut === !done[0].find((other) => other.id === p.id)?.cut)) done.push(next)
    }
    return done
  }

  const current = () => layouts[theme + '-' + total]
  // A frame is either two vector layers around the photos, or one picture with holes to lay over them.
  const bg = (key) => (layouts[key]?.art ? null : 'booth-' + key + '-bg.svg'),
    fg = (key) => 'booth-' + key + (layouts[key]?.art ? '.webp' : '-fg.svg')
  // a picture frame comes in one photo count; asking for another falls back to the default frame
  const settle = () => {
    if (!current() && Object.keys(layouts).length) theme = 'love'
  }

  // a picture is taken in the shape of its box: nobody is stretched, and the screen shows what lands
  const shaped = (i, [width, height]) => {
    const slot = current()?.slots[i]
    return [width, slot ? Math.round((width * slot.h) / slot.w) : height]
  }

  // Draws the whole card. `size` caps the long side; `picture(i)` overrides what a box shows;
  // `guides` adds the box numbers and selection, which never end up in a download.
  function compose(target, size, { picture, guides, trimming } = {}) {
    const key = theme + '-' + total,
      layout = layouts[key]
    if (!layout) return false
    // the saved picture is drawn from the vectors themselves, so it stays sharp
    const part = (name) => {
      if (!name) return null
      const entry = layer(name)
      if (size <= PREVIEW) return entry.bitmap
      return entry.img.complete && entry.img.naturalWidth ? entry.img : null
    }
    const back = part(bg(key)),
      front = part(fg(key)),
      { card, date } = layout,
      draw = target.getContext('2d', picture ? { willReadFrequently: true } : undefined)
    const scale = Math.min(1, size / Math.max(layout.width, layout.height)),
      width = Math.round(layout.width * scale),
      height = Math.round(layout.height * scale)
    if (target.width !== width) target.width = width
    if (target.height !== height) target.height = height
    draw.setTransform(scale, 0, 0, scale, 0, 0)
    draw.clearRect(0, 0, layout.width, layout.height)
    if (back) draw.drawImage(back, 0, 0, layout.width, layout.height)
    const all = faces()
    layout.slots.forEach((slot, i) => {
      draw.save()
      draw.translate(slot.x + slot.w / 2, slot.y + slot.h / 2)
      draw.rotate((slot.r * Math.PI) / 180)
      draw.translate(-slot.w / 2, -slot.h / 2)
      if (card) {
        draw.beginPath()
        draw.roundRect(-card.pad, -card.pad, slot.w + card.pad * 2, slot.h + card.pad + card.bottom, card.radius)
        // canvas shadows ignore the transform, so they are scaled by hand
        draw.shadowColor = '#1b0c3355'
        draw.shadowBlur = 26 * scale
        draw.shadowOffsetY = 12 * scale
        draw.fillStyle = card.color
        draw.fill()
        draw.shadowColor = 'transparent'
        if (card.edge) {
          draw.strokeStyle = card.edge
          draw.lineWidth = 3
          draw.stroke()
        }
      }
      if (slot.radius) {
        draw.beginPath()
        draw.roundRect(0, 0, slot.w, slot.h, slot.radius)
        draw.clip()
      }
      if (slot.clip) {
        // a tilted window: the photo stays off the one next to it
        draw.beginPath()
        for (const [x, y] of slot.clip) draw.lineTo(x, y)
        draw.clip()
      }
      const taken = picture ? picture(i) : shots[i]
      if (taken) cover(draw, taken, taken.width, taken.height, 0, 0, slot.w, slot.h)
      else group(draw, slot.w, slot.h, boxPeople(i, all))
      draw.restore()
    })
    if (front) draw.drawImage(front, 0, 0, layout.width, layout.height)
    if (date) {
      draw.save()
      draw.translate(date.x, date.y)
      draw.rotate((date.r * Math.PI) / 180)
      draw.fillStyle = date.color
      draw.font = date.size + 'px CherryBomb, sans-serif'
      draw.textAlign = 'center'
      draw.textBaseline = 'middle'
      draw.fillText(cardDate(), 0, 0)
      draw.restore()
    }
    if (trimming) draw.drawImage(trimming, 0, 0, layout.width, layout.height)
    if (guides) layout.slots.forEach((slot, i) => guide(draw, slot, i, all))
    return !!(front && (back || !bg(key)))
  }

  // box number, who is in it, and an outline on the picked one
  function guide(draw, slot, i, all) {
    draw.save()
    draw.translate(slot.x + slot.w / 2, slot.y + slot.h / 2)
    draw.rotate((slot.r * Math.PI) / 180)
    draw.translate(-slot.w / 2, -slot.h / 2)
    if (i === selected) {
      draw.strokeStyle = '#7c3aed'
      draw.lineWidth = slot.w / 30
      draw.strokeRect(0, 0, slot.w, slot.h)
    }
    const text = i + 1 + (shots[i] ? '' : ' · ' + boxPeople(i, all).map(label).join(' + '))
    const size = Math.round(slot.h / 11)
    draw.font = size + 'px CherryBomb, sans-serif'
    draw.textBaseline = 'middle'
    const width = Math.min(draw.measureText(text).width, slot.w - size * 2)
    draw.beginPath()
    draw.roundRect(size * 0.4, size * 0.4, width + size, size * 1.5, size * 0.75)
    draw.fillStyle = i === selected ? '#7c3aed' : '#241a3dcc'
    draw.fill()
    draw.fillStyle = 'white'
    draw.textAlign = 'left'
    draw.fillText(text, size * 0.9, size * 1.15, width)
    draw.restore()
  }

  function paint() {
    if (step !== null) {
      const [width, height] = shaped(step, SHOT)
      if (view.height !== height) view.height = height
      view.parentElement.style.setProperty('--shape', width / height)
      const ctx = view.getContext('2d')
      // live while counting, then the photo that was taken
      if (busy) group(ctx, view.width, view.height, held || boxPeople(step))
      else if (shots[step])
        cover(ctx, shots[step], shots[step].width, shots[step].height, 0, 0, view.width, view.height)
      return
    }
    const key = theme + '-' + total
    for (const name of art.keys()) if (name !== bg(key) && name !== fg(key)) art.delete(name)
    compose(canvas, PREVIEW, { guides: true, trimming: trimmed(key) })
  }

  const loadDecorate = async () => (decorateTools ??= await import(new URL('./booth/decorate.js', import.meta.url).href))
  // The decoration to lay over a card drawn at `size`, or nothing. It is only asked for with a card done.
  async function trimming(size) {
    if (!decor || decor.empty) return
    const { now } = decor,
      { width, height } = current(),
      scale = Math.min(1, size / Math.max(width, height))
    return (await loadDecorate()).overlay(now, Math.round(width * scale), Math.round(height * scale))
  }
  // the same for the preview: made once, shown as soon as it is there
  function trimmed(key) {
    if (!decor || !dressed || !current()) return
    if (trim?.now === decor.now && trim.key === key) return trim.canvas
    dropTrim()
    const mine = (trim = { now: decor.now, key })
    trimming(PREVIEW).then(
      (made) => {
        if (trim !== mine) return made && (made.width = 0)
        mine.canvas = made
        paint()
      },
      (error) => {
        console.warn('decoration', error)
        // stays marked as asked for: tried again after a change or when the booth is opened again, not on every paint
        if (trim === mine && !root.hidden) notify('Hiasan gagal dimuat.')
      },
    )
  }
  function dropTrim() {
    if (trim?.canvas) trim.canvas.width = 0
    trim = null
  }
  async function decorate() {
    if (opening || editor || putting) return
    opening = true
    const now = run,
      { width, height } = current(),
      key = theme + '-' + total,
      still = () => now === run && !putting && !root.hidden && complete() && step === null && key === theme + '-' + total
    try {
      const [{ createDecor, openEditor }] = await Promise.all([loadDecorate(), artReady()])
      if (!still()) return
      const card = document.createElement('canvas')
      // sharp enough to zoom in on, small enough for a phone to hold a few of them
      if (!compose(card, Math.max(width, height) * Math.min(1, Math.sqrt(1.5e6 / (width * height))))) {
        art.clear() // fetched again next time
        throw Error('frame art')
      }
      decor ??= createDecor()
      const names = [...new Set([...Array(total).keys()].flatMap((i) => boxPeople(i)).map((f) => f.name))].filter((name) => name !== 'Kamu')
      const opened = await openEditor({
        host: root,
        decor,
        card,
        suggestions: [
          ...(names.length > 1 ? [names.slice(0, 2).join(' ♡ ')] : names),
          new Date().toLocaleDateString('id-ID', { dateStyle: 'medium' }),
          'Kangen kamu',
        ],
        onChange() {
          unsaved = dressed = true
        },
        onClose() {
          editor = null
          update()
          if (!root.hidden) q('[data-do=decorate]').focus({ preventScroll: true })
        },
      })
      editor = opened
      // a new photo, card or frame came while it was opening
      if (!still()) opened.close()
    } catch (error) {
      console.warn('decorate', error)
      notify('Hias foto gagal dibuka. Coba lagi.')
    } finally {
      opening = false
    }
  }

  const probe = document.createElement('canvas').getContext('2d')
  function inside(points, x, y) {
    probe.beginPath()
    for (const [px, py] of points) probe.lineTo(px, py)
    return probe.isPointInPath(x, y)
  }
  // which box is under a click; the last drawn lies on top
  function boxAt(x, y) {
    const layout = current()
    if (!layout) return null
    for (let i = layout.slots.length - 1; i >= 0; i--) {
      const s = layout.slots[i],
        a = (-s.r * Math.PI) / 180,
        dx = x - (s.x + s.w / 2),
        dy = y - (s.y + s.h / 2)
      if (
        Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) <= s.w / 2 &&
        Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) <= s.h / 2 &&
        (!s.clip || inside(s.clip, x - s.x, y - s.y))
      )
        return i
    }
    return null
  }
  canvas.onclick = (e) => {
    const layout = current()
    if (busy || !layout) return
    const box = canvas.getBoundingClientRect()
    const hit = boxAt(
      ((e.clientX - box.left) / box.width) * layout.width,
      ((e.clientY - box.top) / box.height) * layout.height,
    )
    if (hit === null) return
    const done = complete() && step === null
    if (done) pickAgain(hit)
    else {
      selected = hit
      tab = 'people'
    }
    update()
    // on a finished card the photo that was picked stays in view
    if (!done) reveal()
  }
  // the second time lets go of it
  function pickAgain(i) {
    selected = i === selected ? null : i
    tab = 'people'
  }
  // on a phone the card scrolls and the footer covers its end: bring the settings into view
  const reveal = () => tab === 'people' && q('.boothPeople').scrollIntoView({ block: 'nearest' })

  function update() {
    controls()
    paint()
  }
  function choice(box, text, pressed, pick) {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: text })
    b.setAttribute('aria-pressed', pressed)
    b.disabled = busy
    b.onclick = () => {
      pick()
      update()
    }
    box.append(b)
    return b
  }

  // toggle one person in the picked box, or in every box at once
  function toggle(id) {
    const boxes = selected === null ? Array.from({ length: total }, (_, i) => i) : [selected]
    const now = boxes.map((i) => boxPeople(i).map((f) => f.id))
    const same = now.every((ids) => ids.join() === now[0].join())
    let ids
    if (!same) ids = [id]
    else if (!now[0].includes(id)) ids = [...now[0], id]
    else ids = now[0].filter((other) => other !== id)
    if (!ids.length) return notify('Tiap kotak foto perlu minimal 1 orang.')
    if (ids.length > 3) return notify('Satu kotak foto muat maksimal 3 orang.')
    for (const i of boxes) plan[i] = ids
  }

  function presets(people) {
    const each = (fill) => () => {
      plan = []
      for (let i = 0; i < total; i++) plan[i] = fill(i)
      selected = null
    }
    const n = people.length
    const list = [
      ['Semua bareng', each(() => null)],
      ['Aku saja', each(() => [people[0].id])],
      ['Gantian', each((i) => [people[i % n].id])],
      // me, then them, then together
      ['Gantian + bareng', each((i) => (i % (n + 1) < n ? [people[i % (n + 1)].id] : null))],
    ]
    for (const [text, apply] of list) choice(q('.boothPresets'), text, false, apply).removeAttribute('aria-pressed')
  }

  function controls() {
    const people = faces(),
      me = people.find((f) => f.self),
      done = complete() && step === null
    if (selected !== null && selected >= total) selected = null
    // a finished card has only its frame left to choose; who and how matter again for a retake
    const settled = done && selected === null
    if (settled) tab = 'frame'
    q('.boothTabs').hidden = settled
    // one card, one number of photos and one background
    for (const box of ['.boothCounts', '.boothScenes']) q(box).parentElement.hidden = shots.length > 0
    for (const b of root.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', b.dataset.tab === tab)
    for (const pane of root.querySelectorAll('[data-pane]')) pane.hidden = pane.dataset.pane !== tab
    // rebuilt every time, so remember where the list was and what had the keyboard
    const list = q('.boothPane'),
      scrolled = list.scrollTop,
      row = q('.boothThemes'),
      along = row.scrollLeft,
      focused = root.contains(document.activeElement) && document.activeElement.closest('[class^=booth] > button'),
      spot = focused && [focused.parentElement.className, [...focused.parentElement.children].indexOf(focused)]
    for (const box of ['Counts', 'Themes', 'Presets', 'Slots', 'Retakes', 'People', 'Scenes', 'Timers'])
      q('.booth' + box).replaceChildren()

    for (const n of counts) {
      const b = choice(q('.boothCounts'), n + ' foto', n === total, () => {
        total = n
        aim = 'row' // these buttons stay under the finger
        remember('nobarBoothCount', n)
        settle()
      })
      // photos already taken belong to this count
      b.disabled = busy || shots.length > 0
    }
    for (const [key, layout] of Object.entries(layouts)) {
      if (!key.endsWith('-' + total)) continue
      const name = key.slice(0, key.lastIndexOf('-'))
      const b = choice(q('.boothThemes'), '', name === theme, () => {
        theme = name
        remember('nobarBooth', name)
      })
      // a tiny picture of the frame, from the same files the card is drawn with
      const thumb = document.createElement('span')
      thumb.style.aspectRatio = layout.width + ' / ' + layout.height
      // a picture frame has a small copy for this: full size ones would fill a phone's memory
      for (const file of layout.art ? ['booth-' + key + '-thumb.webp'] : [bg(key), fg(key)])
        thumb.append(Object.assign(new Image(), { src: 'booth/' + file, alt: '', loading: 'lazy' }))
      b.append(thumb, layout.title || name)
    }

    q('.boothPresetRow').hidden = people.length < 2 || done
    if (people.length > 1) presets(people)
    const slot = (text, value) => {
      const b = choice(q('.boothSlots'), text, selected === value, () => (selected = value))
      b.addEventListener('click', reveal)
    }
    slot('Semua', null)
    for (let i = 0; i < total; i++) slot(String(i + 1), i)
    // on a finished card these pick the photo to take again, and let go of it; the card itself needs a pointer
    q('.boothSlots').parentElement.hidden = done
    q('.boothAgain').hidden = !done
    for (let i = 0; done && i < total; i++)
      choice(q('.boothRetakes'), String(i + 1), selected === i, () => pickAgain(i)).setAttribute('aria-label', 'Foto ' + (i + 1))
    q('.boothAsk').textContent =
      (selected === null ? 'Siapa di semua kotak?' : 'Siapa di kotak ' + (selected + 1) + '?') + ' (maks. 3)'
    const boxes = selected === null ? Array.from({ length: total }, (_, i) => i) : [selected]
    for (const person of people)
      choice(
        q('.boothPeople'),
        label(person),
        boxes.every((i) => boxPeople(i, people).some((f) => f.id === person.id)),
        () => toggle(person.id),
      )

    for (const [key, text] of scenes) {
      const b = choice(q('.boothScenes'), '', key === scene, () => {
        scene = key
        trouble = false
        loadScenery()
      })
      // one card, one background
      b.disabled = busy || shots.length > 0
      b.className = 'boothSwatch'
      const look = Object.assign(document.createElement('i'), { innerHTML: person + person, ariaHidden: 'true' })
      look.dataset.back = key.startsWith('#') ? 'color' : key || 'none'
      if (key.startsWith('#')) look.style.background = key
      b.append(look, text)
    }

    sceneHint()

    const mirror = q('[data-do=mirror]')
    mirror.setAttribute('aria-pressed', !!me?.mirrored)
    mirror.textContent = me?.mirrored ? 'Cermin: ya' : 'Cermin: tidak'
    // the own camera, so a background can be judged right where it is picked
    const mine = q('.boothMe'),
      stream = me?.on && tab === 'camera' ? me.video.srcObject : null
    mine.hidden = !stream
    if (mine.srcObject !== stream) mine.srcObject = stream
    mine.style.transform = me?.mirrored ? 'scaleX(-1)' : ''
    // filled on first use; it draws from the camera, so only while it is seen
    if (tab === 'camera') (refreshLooks ??= mountLooks(q('.boothLooks')))()

    for (const n of timers)
      choice(q('.boothTimers'), n + ' dtk', n === seconds, () => {
        seconds = n
        remember('nobarBoothTimer', n)
      })
    const inside = new Set()
    for (let i = 0; i < total; i++) for (const f of boxPeople(i, people)) inside.add(f)
    const off = [...inside].filter((f) => !f.on).map(label)
    q('.boothSummary').textContent = done
        ? 'Nggak jadi diulang? Tap fotonya lagi.'
        : total +
          ' foto · ' +
          (current()?.title || theme) +
          ' · ' +
          seconds +
          ' dtk' +
          (scene ? ' · Latar bareng: ' + scenes.find(([key]) => key === scene)[1] : '') +
          (off.length ? ' · Kamera mati: ' + off.join(', ') : '')
    // on a finished card the countdown only matters once there is a box to retake
    q('.boothTimerRow').hidden = settled
    q('.boothSummary').hidden = settled
    const start = q('[data-do=start]')
    start.hidden = done
    q('.boothDone').hidden = !done
    q('.boothDone').classList.toggle('picked', selected !== null)
    // what the card is made of: another photo, frame or decoration makes it a new version of the same card
    keeping.show(complete() && [session, theme, dressed && decor && !decor.empty ? decor.now : null, ...shots], done)
    const retake = q('[data-do=retake]')
    retake.hidden = selected === null
    retake.textContent = 'Ulang foto ' + (selected + 1)
    const gif = q('[data-do=gif]')
    gif.disabled = making
    gif.textContent = making ? 'Membuat GIF…' : 'Unduh GIF'
    q('[data-do=previous]').hidden = !previous || busy
    q('.boothDressed').hidden = !decor || decor.empty
    q('.boothDressed input').checked = dressed

    shooting()

    list.scrollTop = scrolled
    row.scrollLeft = along
    const chosen = aim && tab === 'frame' && q('.boothThemes [aria-pressed=true]')
    if (chosen) {
      // only the list itself: scrollIntoView would also push the card off a phone
      const [a, b, c] = [chosen, list, row].map((el) => el.getBoundingClientRect())
      if (aim !== 'row') list.scrollTop += a.top + a.height / 2 - b.top - b.height / 2
      row.scrollLeft += a.left + a.width / 2 - c.left - c.width / 2
      aim = false
    }
    if (spot) q('.' + spot[0])?.children[spot[1]]?.focus({ preventScroll: true })
  }

  // the full screen where photos are taken and approved one at a time
  function shooting() {
    q('.boothShoot').hidden = step === null
    if (step === null) return
    q('.boothStep').textContent = held
      ? 'Menempelkan kalian ke latar…'
      : 'Foto ' + (step + 1) + ' dari ' + total + ' · ' + boxPeople(step).map(label).join(' + ')
    q('.boothStrip').replaceChildren(
      ...Array.from({ length: total }, (_, i) => {
        const b = Object.assign(document.createElement('button'), { type: 'button', title: 'Foto ' + (i + 1) })
        b.setAttribute('aria-pressed', i === step)
        b.disabled = busy || !shots[i]
        if (shots[i]) {
          const small = Object.assign(document.createElement('canvas'), { width: 96, height: 72 })
          cover(small.getContext('2d'), shots[i], shots[i].width, shots[i].height, 0, 0, 96, 72)
          b.append(small)
        } else b.textContent = i + 1
        b.onclick = () => {
          step = i
          update()
        }
        return b
      }),
    )
    const next = missing()
    q('.boothVerdict').hidden = busy
    q('[data-do=next]').textContent = next === undefined ? 'Oke, lihat hasil' : 'Oke, lanjut foto ' + (next + 1)
    q('[data-do=abort]').hidden = shots.filter(Boolean).length === total
  }

  const wait = (ms) => new Promise((done) => setTimeout(done, ms))
  function grab(people, [width, height]) {
    const c = Object.assign(document.createElement('canvas'), { width, height })
    group(c.getContext('2d'), width, height, people)
    return c
  }
  // One countdown, one photo; what comes next is up to whoever is looking at it. A box keeps its
  // old photo until the new one is taken.
  // a new photo or card: what was made in the editor is kept, and the keyboard stays in the booth
  function leaveEditor() {
    if (!editor) return
    editor.close()
    q('.boothCard').focus({ preventScroll: true })
  }
  async function shoot(i, delay) {
    leaveEditor()
    const mine = ++run
    busy = true
    step = i
    pace = delay
    selected = null
    update()
    // whatever failed before is tried again for every photo
    trouble = false
    if (scene) loadScenery()
    // on a shared background these are the frozen people, drawn after the photo
    let clip = []
    for (let n = delay; n > 0; n--) {
      count.textContent = n
      const end = performance.now() + 1000
      if (n === 1)
        // by the clock, so a throttled background tab takes fewer frames, not more time
        while (performance.now() < end - 150 && clip.length < CLIP_FRAMES - 1) {
          clip.push(scene ? freeze(boxPeople(i), CLIP[1]) : grab(boxPeople(i), shaped(i, CLIP)))
          await wait(100)
          if (mine !== run) return
        }
      await wait(Math.max(0, end - performance.now()))
      if (mine !== run) return
    }
    if (abandoned()) return
    count.textContent = ''
    let people = boxPeople(i)
    if (scene) {
      held = people = freeze(people, 1080)
      update()
      // the picture itself may still be on its way; without it the colour underneath is used
      if (!scene.startsWith('#')) await Promise.race([scenery.decode().catch(() => {}), wait(5000)])
      if (mine !== run) return
      ;[people, ...clip] = await share([people, ...clip])
      if (mine !== run) return
      clip = clip.map((moment) => grab(moment, shaped(i, CLIP)))
      held = null
    }
    shots[i] = grab(people, shaped(i, SHOT))
    clips[i] = [...clip, grab(people, shaped(i, CLIP))]
    busy = false
    // somebody in a frame may want to repeat this one, so a cutter that is still loading goes on
    if (missing() === undefined && people.every((person) => person.cut !== null)) dropCutter()
    unsaved = true
    root.classList.add('flash')
    update()
    q('[data-do=next]').focus({ preventScroll: true })
    await wait(350)
    if (mine === run) root.classList.remove('flash')
  }
  function stop() {
    run++
    busy = false
    held = null
    count.textContent = ''
    root.classList.remove('flash')
    // an unfinished card comes back to its last photo, to carry on from there
    const last = shots.findLastIndex(Boolean)
    step = last < 0 || shots.filter(Boolean).length === total ? null : last
  }
  // the cutter stays: it may still be loading, for the card that starts now
  function clear() {
    shots = []
    clips = []
    session = null
    step = null
    unsaved = false
    decor = null
    dressed = true
    dropTrim()
  }

  // the room under the booth cannot be seen, so the keyboard does not go there either
  let before
  function behind(on) {
    if (on) before = document.activeElement
    for (const el of document.querySelectorAll('main, footer, #games, #dockHandle')) el.inert = on
    if (on) q('.boothCard').focus({ preventScroll: true })
    else (before?.isConnected && before !== document.body ? before : document.querySelector('#boothOpen')).focus({ preventScroll: true })
  }
  document.addEventListener('keydown', (e) => {
    // an open dialog or menu lies on top and takes it first
    if (e.key === 'Escape' && !e.defaultPrevented && !root.hidden && !document.querySelector('dialog[open], :popover-open'))
      editor ? editor.back() : close()
  })
  // photos exist nowhere else until they are downloaded or in the album
  const atRisk = () => (unsaved || !!editor?.busy) && complete()
  addEventListener('beforeunload', (e) => atRisk() && e.preventDefault())

  async function open() {
    if (!root.hidden) return
    root.hidden = false
    behind(true)
    aim = true
    controls()
    if (!Object.keys(layouts).length)
      layouts = await fetch('booth/layout.json')
        .then((r) => r.json())
        .catch(() => (notify('Bingkai gagal dimuat.'), {}))
    if (root.hidden) return
    settle()
    update()
    // live preview, only while the booth is on screen
    let known = ''
    clearInterval(timer)
    timer = setInterval(() => {
      abandoned()
      follow()
      const now = faces()
        .map((f) => f.id + f.name + f.on + f.mirrored + (f.self ? f.video.srcObject?.id : ''))
        .join()
      if (now !== known) {
        // a box whose people all left would quietly fill with everyone else
        if (dropLeavers()) notify('Ada yang keluar, cek lagi isi tiap kotak.')
        known = now
        controls()
        paint()
      } else if (busy || (step === null && !complete())) paint()
    }, 100)
  }
  function close() {
    editor?.close()
    stop()
    dropTrim()
    // not while they are needed for a card that is not saved: they might not load again
    if (!unsaved) decorateTools?.free()
    dropCutter()
    trouble = false
    art.clear()
    if (!root.hidden) {
      root.hidden = true
      behind(false)
    }
    clearInterval(timer)
  }

  // the booth may be closed, which lets go of the frame art
  const artReady = () => {
    const key = theme + '-' + total
    return Promise.all([bg(key), fg(key)].filter(Boolean).map((n) => layer(n).img.decode())).catch(() => {})
  }
  // the card as a file, with or without what was put on it
  async function render(withDecor = true) {
    await artReady()
    const out = document.createElement('canvas')
    let over,
      undressed
    if (withDecor)
      try {
        over = await trimming(Infinity)
      } catch (error) {
        console.warn('decoration', error)
        undressed = true
      }
    // without its frame art the card is marked bare: still worth keeping as a backup of the photos, not
    // worth saving as the card. Dropping the broken pictures lets a retry load them.
    const bare = !compose(out, Infinity, { trimming: over })
    if (over) over.width = 0
    if (bare) art.clear()
    return new Promise((done) =>
      out.toBlob((blob) => {
        out.width = 0
        done(blob && { blob, bare, undressed, name: 'nobars-' + theme + '-' + Date.now() + '.png' })
      }, 'image/png'),
    )
  }
  // every box moves; drawn there and back so it loops without a jump
  async function animate() {
    const size = 900,
      out = document.createElement('canvas'),
      // a new session or retake while this runs must not mix into it
      moving = clips.slice(),
      name = 'nobars-' + theme + '-' + Date.now() + '.gif',
      made = theme + '-' + total,
      over = dressed ? await trimming(size) : undefined
    const frame = (k) => {
      if (made !== theme + '-' + total) throw Error('card changed')
      if (!compose(out, size, { picture: (i) => moving[i][Math.floor((k / CLIP_FRAMES) * moving[i].length)], trimming: over })) {
        art.clear() // a picture that failed to load is fetched again next time
        throw Error('frame art not ready')
      }
      return out.getContext('2d').getImageData(0, 0, out.width, out.height).data
    }
    // one palette for every frame, so colours do not flicker; the last entry means "unchanged"
    const samples = [0, 5, 9].map(frame),
      mixed = new Uint8ClampedArray(samples[0].length)
    for (let p = 0; p < mixed.length; p += 4) mixed.set(samples[(p / 4) % 3].subarray(p, p + 4), p)
    const colours = quantize(mixed, 255),
      palette = [...colours]
    while (palette.length < 256) palette.push([0, 0, 0])
    const gif = GIFEncoder(),
      order = [...Array(CLIP_FRAMES).keys()]
    order.push(...order.slice(1, -1).reverse())
    let shown
    for (const [at, k] of order.entries()) {
      const index = applyPalette(frame(k), colours),
        next = index.slice()
      if (shown) for (let p = 0; p < index.length; p++) if (index[p] === shown[p]) index[p] = 255
      shown = next
      gif.writeFrame(index, out.width, out.height, {
        palette: at ? undefined : palette,
        delay: 110,
        transparent: at > 0,
        transparentIndex: 255,
        // keep the previous frame underneath
        dispose: 1,
      })
      // let the page breathe between frames
      await wait(0)
    }
    if (over) over.width = 0
    gif.finish()
    return { blob: new Blob([gif.bytes()], { type: 'image/gif' }), name }
  }
  // the card is shown without the decoration it has
  const plain = () => !dressed && !!decor && !decor.empty
  let filed
  const keeping = album.mount(q('.boothKeep'), async () => {
    // as it is on the screen, and never without a decoration that failed to load
    filed = decor?.now
    const file = await render(dressed)
    return file?.undressed ? null : file
  }, (kept) => {
    // without its decoration it does not count, and neither does one that changed in the meantime
    if (!kept) unsaved = true
    else if (!plain() && filed === decor?.now) unsaved = false
  })
  function download(file) {
    if (!file) return notify('Foto gagal disimpan.')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file.blob)
    link.download = file.name
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 10000)
  }

  for (const b of root.querySelectorAll('[data-tab]'))
    b.onclick = () => {
      tab = b.dataset.tab
      controls()
      q('.boothPane').scrollTop = 0
      reveal()
    }
  for (const b of root.querySelectorAll('[data-do=close]')) b.onclick = close
  q('[data-do=mirror]').onclick = () => {
    setMirror(!faces().find((f) => f.self).mirrored)
    update()
  }
  const who = () => Array.from({ length: total }, (_, i) => boxPeople(i).map((f) => f.id))
  q('[data-do=start]').onclick = () => {
    asked = scene
    clearTimeout(unanswered)
    unanswered = setTimeout(() => {
      asked = undefined
      notify('Server tidak menjawab. Coba lagi, atau pilih latar dan bingkai lain.')
    }, 4000)
    send({ type: 'booth', template: theme, count: total, seconds, who: who(), scene })
  }
  q('[data-do=retake]').onclick = () => shootBox(selected, seconds)
  const shootBox = (only, delay) =>
    send({ type: 'booth', template: theme, count: total, seconds: delay, who: who(), scene, session, only })
  q('[data-do=redo]').onclick = () => shootBox(step, pace)
  q('[data-do=next]').onclick = () => {
    const next = missing()
    if (next !== undefined) return shootBox(next, pace)
    step = null
    update()
  }
  q('[data-do=abort]').onclick = () => {
    // also ends a countdown that is under way, and a photo that waits for the cutter
    stop()
    dropCutter()
    clear()
    update()
  }
  q('[data-do=again]').onclick = async () => {
    putting++
    try {
      if (unsaved) {
        const file = await render()
        if (file?.undressed) return notify('Hiasan gagal dimuat. Coba lagi.')
        previous = file
      }
      await keeping.settle()
      clear()
    } finally {
      putting--
    }
    selected = null
    update()
  }
  async function saveCard(withDecor) {
    const whole = withDecor || !plain(),
      at = decor?.now,
      turn = run,
      file = await render(withDecor)
    if (file?.bare) return notify('Bingkai gagal dimuat. Coba simpan lagi.')
    if (file?.undressed) return notify('Hiasan gagal dimuat. Coba simpan lagi.')
    // the card without its decoration does not count as saving the decoration
    // and neither does a card that changed in the meantime
    if (file && whole && at === decor?.now && turn === run) unsaved = false
    download(file)
  }
  q('[data-do=save]').onclick = () => saveCard(dressed)
  q('[data-do=decorate]').onclick = decorate
  q('.boothDressed input').onchange = (e) => {
    dressed = e.target.checked
    update()
  }
  q('[data-do=gif]').onclick = async () => {
    making = true
    controls()
    try {
      download(await animate())
    } catch (error) {
      console.warn('gif', error)
      notify('GIF gagal dibuat, coba lagi.')
    }
    making = false
    controls()
  }
  q('[data-do=previous]').onclick = () => download(previous)

  // the server tells everyone at once, so the countdowns line up
  async function begin(message) {
    const { template, count: n, only } = message
    if (!counts.includes(n)) return
    if (only !== undefined) {
      // the next or repeated photo only makes sense on the card it was asked for
      if (message.session !== session)
        return notify((message.from || 'Teman') + ' lanjut foto dari kartu yang tidak ada di layarmu.')
      plan[only] = message.who[only]
      const run = generation
      await open()
      if (run !== generation) return
      return shoot(only, message.seconds)
    }
    // someone else starting again must not wipe a card that was never saved
    leaveEditor()
    putting++
    try {
      if (unsaved && complete()) {
        previous = await render()
        if (previous?.undressed) previous = await render()
        if (previous?.undressed) notify('Hiasan di foto sebelumnya gagal dimuat.')
      }
      await keeping.settle()
      clear()
    } finally {
      putting--
    }
    theme = template
    total = n
    plan = message.who.slice()
    session = message.session
    scene = scenes.some(([key]) => key === message.scene) ? message.scene : ''
    // a server from before the shared backgrounds leaves it out: whoever asked still gets theirs
    if (message.scene === undefined && asked) {
      scene = asked
      notify('Server ini versi lama, jadi latar bareng cuma ada di perangkatmu.')
    }
    asked = undefined
    selected = null
    const run = generation
    await open()
    if (run !== generation) return
    await shoot(0, message.seconds)
  }

  // A slower device may still be counting down when the next photo is asked for, so requests
  // wait their turn and none is lost.
  let queue = Promise.resolve(),
    generation = 0
  return {
    open,
    unsaved: atRisk,
    // the last chance to have it, so with everything that is on it
    save: () => saveCard(true),
    // leaving the room: requests still waiting must not bring the booth back
    close() {
      generation++
      clearTimeout(unanswered)
      close()
    },
    start(message) {
      clearTimeout(unanswered)
      if (message.wait) {
        asked = undefined
        return notify('Sebentar, photo booth baru saja dipakai. Coba lagi.')
      }
      const now = generation
      queue = queue.then(() => now === generation && begin(message)).catch((error) => console.warn('booth', error))
    },
  }
}
