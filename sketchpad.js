// "Tebak gambar", the sheet of paper: drawing on it, and showing what somebody else draws. What a
// drawing is, and what the server accepts, is in sketch.js.
import { sheet, colors, widths, limits, change, size } from './sketch'

// draws the strokes since the sheet was last wiped, in the units of the sheet
export function paint(ctx, strokes) {
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, sheet.width, sheet.height)
  ctx.lineCap = ctx.lineJoin = 'round'
  for (const [color, width, ...p] of strokes.slice(strokes.findLastIndex((s) => !s.length) + 1)) {
    ctx.strokeStyle = colors[color][1]
    ctx.lineWidth = widths[width][1]
    ctx.beginPath()
    ctx.moveTo(p[0], p[1])
    // through the middles, so that corners between two points turn into curves
    for (let i = 2; i < p.length - 2; i += 2) ctx.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2)
    ctx.lineTo(p.at(-2), p.at(-1)) // a single point becomes a dot
    ctx.stroke()
  }
}

export function createPad({ send, full }) {
  const board = Object.assign(document.createElement('canvas'), { width: sheet.width, height: sheet.height, className: 'gameBoard' })
  board.setAttribute('role', 'img')
  const ctx = board.getContext('2d')
  let strokes = [],
    step = 0, // which drawing this is
    mine = false,
    color = 0,
    width = 1,
    pen = null, // the finger that draws; others are ignored
    queue = [], // drawn here, not sent yet
    sending = 0,
    coming = [], // drawn elsewhere, shown over the time it took
    due = 0,
    frame = 0

  function show() {
    frame ||= requestAnimationFrame((now) => {
      frame = 0
      const left = due - now
      for (let n = left > 17 ? Math.ceil((coming.length * 17) / left) : coming.length; n > 0; n--) strokes = change(strokes, coming.shift()) || strokes
      paint(ctx, strokes)
      if (coming.length) show()
    })
  }
  function flush() {
    sending = 0
    if (!queue.length) return
    const ops = []
    let load = 0
    while (queue.length && ops.length < limits.ops && load + queue[0].length <= 2 * limits.batch) {
      load += queue[0].length
      ops.push(queue.shift())
    }
    send(step, ops)
    sending = setTimeout(flush, limits.every)
  }
  function make(op) {
    const next = change(strokes, op)
    if (!next) return false
    if (op[0] !== 2 && size(next) > limits.points) {
      pen = null
      full()
      return false
    }
    strokes = next
    const last = queue.at(-1)
    if (op[0] === 1 && last && last[0] < 2 && last.length < 200) last.push(...op.slice(1))
    else queue.push(op)
    sending ||= setTimeout(flush)
    show()
    return true
  }

  const place = (e) => {
    const box = board.getBoundingClientRect()
    const unit = (at, from, length, max) => Math.min(max, Math.max(0, Math.round(((at - from) / length) * max)))
    return [unit(e.clientX, box.left, box.width, sheet.width), unit(e.clientY, box.top, box.height, sheet.height)]
  }
  board.addEventListener('pointerdown', (e) => {
    if (!mine || pen !== null || e.button !== 0) return
    e.preventDefault()
    pen = e.pointerId
    board.setPointerCapture(pen)
    make([0, color, width, ...place(e)])
  })
  board.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pen) return
    const events = e.getCoalescedEvents?.() || []
    for (const one of events.length ? events : [e]) {
      const [x, y] = place(one),
        last = strokes.at(-1)
      // closer than this cannot be seen, and would only cost points
      if (Math.hypot(x - last.at(-2), y - last.at(-1)) >= 4 && !make([1, x, y])) return
    }
  })
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    board.addEventListener(type, (e) => {
      if (e.pointerId === pen) pen = null
    })

  return {
    board,
    get step() {
      return step
    },
    get empty() {
      return !strokes.length
    },
    // another drawing, or this one as the server has it
    open(newStep, known = []) {
      step = newStep
      strokes = known
      queue = []
      coming = []
      pen = null
      show()
    },
    mine(on) {
      mine = on
      board.classList.toggle('mine', on)
      if (!on) pen = null
    },
    // point by point, so that it moves like the hand did
    receive(ops) {
      for (const op of ops) {
        const head = op[0] === 0 ? 5 : 3
        coming.push(op.slice(0, head))
        if (op[0] < 2) for (let i = head; i < op.length; i += 2) coming.push([1, op[i], op[i + 1]])
      }
      due = performance.now() + limits.every
      show()
    },
    tool: {
      get color() {
        return color
      },
      get width() {
        return width
      },
      set color(n) {
        color = n
      },
      set width(n) {
        width = n
      },
      undo() {
        pen = null
        if (strokes.length) make([2])
      },
      wipe() {
        pen = null
        if (strokes.at(-1)?.length) make([3])
      },
    },
  }
}
