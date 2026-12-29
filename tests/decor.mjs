// "Hias foto" without a page: places on the card, undo, and texts that stay on the card.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank, box, cleanText, createDecor, hits, pinch, toCard } from '../decorate.js'
import { stamps } from '../stamps.js'

const near = (a, b, text) => assert.ok(Math.abs(a - b) < 1e-6, `${text}: ${a}, wanted ${b}`)

test('a place on the screen is the same place on the card at any size, zoom and scroll', () => {
  const want = [0.25, 0.8]
  for (const [left, top, width, height] of [[0, 0, 300, 1050], [-120.5, -400, 900, 3150], [33, 12, 82, 287]]) {
    const [x, y] = toCard(left + want[0] * width, top + want[1] * height, { left, top, width, height })
    near(x, want[0], 'x')
    near(y, want[1], 'y')
  }
  // and the same part of the card in the preview, the GIF and the saved picture
  const item = { art: 'heart', x: 0.25, y: 0.8, size: 0.2, turn: 0.3 }
  const small = box(item, 257, 900, 1.5),
    full = box(item, 899.5, 3150, 1.5)
  for (const key of ['x', 'y', 'wide', 'tall']) near(small[key] * 3.5, full[key], key)
})

test('undo, redo, and a new change after undoing', () => {
  const decor = createDecor(),
    step = (n) => decor.commit({ strokes: [], items: [{ id: n }] }),
    now = () => decor.now.items[0]?.id
  assert.ok(decor.empty && !decor.undoable && !decor.undo() && !decor.redo())
  step(1)
  step(2)
  step(3)
  assert.equal(decor.commit(decor.now), false, 'nothing changed, so there is nothing to undo')
  decor.undo()
  decor.undo()
  assert.equal(now(), 1)
  decor.redo()
  assert.equal(now(), 2)
  step(4)
  assert.equal(decor.redo(), false, 'what was undone is gone after a new change')
  decor.undo()
  assert.equal(now(), 2)
  while (decor.undo());
  assert.ok(decor.empty)
  for (let i = 0; i < 500; i++) step(i)
  let steps = 0
  while (decor.undo()) steps++
  assert.equal(steps, 100)
})

test('only an eraser leaves nothing to save', () => {
  const decor = createDecor()
  decor.commit({ strokes: [{ pen: 'erase', points: [0, 0] }], items: [] })
  assert.ok(decor.empty)
  decor.commit({ strokes: [{ pen: 'pen', points: [0, 0] }], items: [] })
  assert.ok(!decor.empty)
})

test('a text never runs off the card, however long, big, turned or misplaced', () => {
  for (const [w, h] of [[900, 3148], [2300, 1000], [1024, 1536]])
    for (const ratio of [0.5, 4, 20])
      for (const size of [0.03, 0.2, 1.3])
        for (const turn of [0, 0.7, Math.PI / 2, 4])
          for (const [x, y] of [[0, 0], [1, 1], [0.5, 0.5], [-3, 9]]) {
            const b = box({ text: 'x', x, y, size, turn }, w, h, ratio),
              across = (b.wide * Math.abs(Math.cos(turn)) + b.tall * Math.abs(Math.sin(turn))) / 2,
              down = (b.wide * Math.abs(Math.sin(turn)) + b.tall * Math.abs(Math.cos(turn))) / 2
            assert.ok(b.x - across > -0.01 && b.x + across < w + 0.01 && b.y - down > -0.01 && b.y + down < h + 0.01)
            assert.ok(b.wide > 0 && b.tall > 0)
          }
  // a sticker may hang over the edge, but not get lost
  const b = box({ art: 'heart', x: -5, y: 7, size: 0.5, turn: 0 }, 900, 900, 1)
  assert.deepEqual([b.x, b.y], [0, 900])
})

test('text is one short line without tricks', () => {
  assert.equal(cleanText('Ani\n\tBudi\u202e'), 'Ani  Budi ')
  assert.equal([...cleanText('💜'.repeat(90))].length, 40)
  for (const nothing of ['', '  ', '\u200b', '\u200d \u2060', '\u3164']) assert.ok(blank(nothing))
  for (const text of ['a', '\u200bhai', '❤️', '👩‍❤️‍👨', 'أحبك']) assert.ok(!blank(text), text)
  assert.equal(cleanText('<b>&amp;'), '<b>&amp;') // drawn as it is, never markup
})

test('two fingers size, turn and move at once', () => {
  const item = { art: 'heart', x: 0.5, y: 0.5, size: 0.2, turn: 0 }
  // twice as far apart, a quarter turn, and 10 to the right
  const next = pinch(item, [[40, 50], [60, 50]], [[60, 30], [60, 70]], 100, 100)
  near(next.size, 0.4, 'size')
  near(next.turn, Math.PI / 2, 'turn')
  near(next.x, 0.6, 'x')
  near(next.y, 0.5, 'y')
  // both fingers on one spot
  const same = pinch(item, [[5, 5], [5, 5]], [[5, 5], [5, 5]], 100, 100)
  assert.ok(Number.isFinite(same.size) && Number.isFinite(same.turn))
})

test('a turned sticker is found where it is seen', () => {
  const b = { x: 100, y: 100, wide: 100, tall: 10, turn: Math.PI / 2 }
  assert.ok(hits(b, 100, 140))
  assert.ok(!hits(b, 140, 100))
  assert.ok(hits(b, 115, 100, 20), 'a finger may miss by a little')
})

test('enough stickers, each once', () => {
  assert.ok(stamps.length >= 24)
  assert.equal(new Set(stamps.map(([id]) => id)).size, stamps.length)
})
