// Small signs of affection: chat reactions that float up over the pictures, a hug or a kiss for one
// friend that crosses their screen, and the heart that two people hold at the same time.
export const reactions = ['❤️', '😂', '😮', '😢', '😍', '🔥']
// key: what the button shows, what it says, and what the friend reads (the server has the same keys)
const kinds = {
  heart: ['❤️', 'Hati', (who) => who + ' kirim hati buat kamu'],
  hug: ['🤗', 'Peluk', (who) => who + ' peluk kamu dari jauh'],
  kiss: ['😘', 'Cium', (who) => who + ' kirim cium buat kamu'],
  missyou: ['🥺', 'Kangen', (who) => who + ' kangen kamu'],
}
const crossing = { heart: '💗', hug: '✨', kiss: '💋', missyou: '💌', both: '❤️' }

const HOLD_AFTER = 350, // a shorter press is a tap
  HOLD_MAX = 10000, // the server forgets a hold a little later
  PAUSE = 1300, // the server takes one a second
  FLOAT = 2800,
  PLAY = 3800,
  PER_PICTURE = 5

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
// Safari before 17.4 has no checkVisibility
const visible = (el) => el?.offsetWidth > 0 && (el.checkVisibility?.({ visibilityProperty: true }) ?? getComputedStyle(el).visibility !== 'hidden')
const make = (tag, className, text = '') => Object.assign(document.createElement(tag), { className, textContent: text })

// The tallest strip between `left` and `right` without anything to press in it: [top, height].
function freeStrip(root, left, right) {
  const taken = [...root.querySelectorAll('button, input, select, a')]
    .filter(visible)
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.bottom > 0 && r.top < innerHeight && r.right > left && r.left < right)
    .sort((a, b) => a.top - b.top)
  let best = [0, 0],
    from = 0
  for (const { top, bottom } of [...taken, { top: innerHeight, bottom: innerHeight }]) {
    // a little apart: some buttons move when pointed at
    if (top - from > best[1] + 6) best = [from, top - from - 6]
    from = Math.max(from, bottom + 6)
  }
  return best
}

// `may` says why nothing can be sent now, and returns false then.
export function createAffection({ send, may, icon, notify, openMenu }) {
  const layer = make('div', 'affection'),
    // always there, so that a screen reader notices the words
    spoken = make('p', 'affectionSpoken')
  layer.ariaHidden = 'true'
  spoken.setAttribute('role', 'status')
  document.body.append(spoken)
  let playing,
    last = -PAUSE,
    held // the heart this person is holding: { id, button, sent, timers }

  // removed by the clock: an animation that never runs never ends either
  function float(symbol, who) {
    const page = document.querySelector('#web .viewport'),
      start = document.querySelector('#startPage')
    const stage = [page, start].find(visible) || document.querySelector('#player')
    for (const host of [stage, ...document.querySelectorAll('.tile:not(.empty)')]) {
      if (!visible(host) || host.querySelectorAll(':scope > .float').length >= PER_PICTURE) continue
      const el = make('span', 'float', symbol)
      el.ariaHidden = 'true' // the chat has it as text
      el.style.setProperty('--x', 12 + Math.random() * 60 + '%')
      el.append(make('small', '', who))
      // above the picture and below what comes after it: the controls
      if (host.id === 'player') host.querySelector('#screen').after(el)
      else host.append(el)
      setTimeout(() => el.remove(), FLOAT)
    }
  }

  function clear() {
    clearTimeout(playing)
    layer.remove()
    layer.replaceChildren()
  }
  // finds room for it, also when the page changes underneath; false when there is none
  function place() {
    const root = document.fullscreenElement || document.body
    let left = 0,
      right = innerWidth,
      [top, free] = freeStrip(root, left, right)
    // a phone on its side: buttons at every height somewhere, but the video itself has room
    if (free < 90) {
      const stage = document.querySelector('.stage').getBoundingClientRect(),
        inside = freeStrip(root, stage.left, stage.right)
      if (stage.width && inside[1] > free) [left, right, [top, free]] = [stage.left, stage.right, inside]
    }
    const height = Math.min(free, 320)
    if (free < 34) return clear(), false
    // symbol and words next to each other: a phone on its side, playing a video
    layer.classList.toggle('slim', height < 90)
    layer.style.top = top + (free - height) / 2 + 'px'
    layer.style.height = height + 'px'
    layer.style.left = left + 'px'
    layer.style.width = right - left + 'px'
    if (layer.parentNode !== root) root.append(layer)
    return true
  }
  const again = () => layer.isConnected && place()
  document.addEventListener('fullscreenchange', again)
  addEventListener('resize', again)
  // a video that starts or a chat that opens moves the controls without a word to the window
  const moved = new ResizeObserver(again)
  for (const el of document.querySelectorAll('.stage, #player, #controls, aside')) moved.observe(el)
  function play(what, text) {
    clear()
    if (!still() && localStorage.nobarBuzz !== '0')
      navigator.vibrate?.(what === 'both' ? [90, 60, 90, 60, 200] : [70, 50, 70])
    // no room for it without covering something
    if (!place()) return notify(text)
    layer.dataset.what = what
    const middle = make('div', 'affectionMiddle'),
      symbol = what === 'both' ? '💖' : kinds[what][0]
    middle.append(make('span', '', symbol))
    if (what === 'hug' || what === 'both') middle.append(make('span', '', symbol))
    for (let n = 0; n < 14; n++) {
      const el = make('i', '', crossing[what])
      el.style.cssText = `--x:${(n * 100) / 14 + Math.random() * 4}%;--d:${((n * 5) % 14) * 0.1}s;--s:${0.7 + Math.random() * 0.6}`
      layer.append(el)
    }
    layer.append(middle, make('p', '', text))
    spoken.textContent = text
    document.querySelector('#toast').hidden = true // an older word would lie over this one
    playing = setTimeout(clear, PLAY)
  }

  function give(id, what, who) {
    if (!may()) return
    if (performance.now() - last < PAUSE) return notify('Pelan-pelan, yang tadi masih di jalan.')
    last = performance.now()
    send({ type: 'affection', to: id, what })
    notify(kinds[what][1] + ' terkirim ke ' + who + ' ' + kinds[what][0])
  }
  // the four to choose from, for a menu
  function row(id, who, done) {
    const box = make('div', 'affectionRow')
    for (const [what, [symbol, label]] of Object.entries(kinds)) {
      const b = make('button', '')
      b.type = 'button'
      b.append(make('span', '', symbol), label)
      b.onclick = () => {
        done()
        give(id, what, who)
      }
      box.append(b)
    }
    return box
  }

  function release() {
    if (!held) return false
    const { id, button, sent, timers } = held
    held = null
    timers.forEach(clearTimeout)
    button.classList.remove('holding')
    if (sent) send({ type: 'affection', to: id, what: 'release' })
    return sent
  }
  function press(id, button) {
    release()
    const mine = (held = { id, button, sent: false, timers: [] })
    const start = () => {
      if (!may()) return release()
      last = performance.now()
      mine.sent = true
      button.classList.add('holding')
      send({ type: 'affection', to: id, what: 'hold' })
      mine.timers.push(setTimeout(release, HOLD_MAX))
    }
    mine.timers.push(setTimeout(start, Math.max(HOLD_AFTER, last + PAUSE - performance.now())))
  }
  addEventListener('blur', release)

  // the heart on a friend's picture: a tap offers the four, holding it is the shared heart
  function addButton(tile) {
    const id = tile.id.slice(5),
      b = make('button', 'affectionButton')
    b.type = 'button'
    b.title = 'Kirim sayang (tahan bareng untuk hati berdua)'
    b.append(icon('heart'))
    let pressed = 0,
      ignore = false
    const down = () => {
      ignore = false
      pressed = performance.now()
      press(id, b)
    }
    const up = () => {
      // not only a hold that was sent: also one that was refused or already ran out
      ignore = performance.now() - pressed >= HOLD_AFTER
      release()
    }
    b.onpointerdown = (e) => {
      if (e.button) return
      b.setPointerCapture(e.pointerId)
      down()
    }
    b.onpointerup = b.onpointercancel = up
    // a long press must not open the menu of the picture
    b.oncontextmenu = (e) => {
      e.preventDefault()
      e.stopPropagation()
    }
    b.onkeydown = (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return
      e.preventDefault()
      if (!e.repeat) down()
    }
    b.onkeyup = (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return
      e.preventDefault()
      up()
      b.click()
    }
    b.onclick = () => {
      if (ignore) return void (ignore = false)
      if (may()) openMenu(tile, b)
    }
    tile.append(b)
  }

  return {
    float,
    row,
    addButton,
    moved: again,
    // chat was switched off, or the room was left
    quiet() {
      release()
      clear()
      document.querySelectorAll('.float').forEach((el) => el.remove())
      document.querySelectorAll('.affectionButton.asked').forEach((b) => b.classList.remove('asked'))
    },
    // whatever a friend's server sends: the name is only ever set as text
    receive({ what, from, name }) {
      const who = String(name).slice(0, 24),
        button = document.getElementById('peer-' + from)?.querySelector('.affectionButton')
      if (!button) return
      button.classList.toggle('asked', what === 'hold')
      if (what === 'hold') notify(who + ' lagi nahan hati. Tahan hati di kotaknya juga, yuk!')
      else if (what === 'both') play('both', 'Hati kamu dan ' + who + ' ketemu!')
      else if (Object.hasOwn(kinds, what)) play(what, kinds[what][2](who))
    },
  }
}
