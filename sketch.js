// "Tebak gambar": what a drawing is, for the page and for the server. A drawing is a list of strokes,
// a stroke is [colour, width, x, y, x, y, ...] in whole units of the sheet, so it looks the same on
// every screen. An empty stroke is a wiped sheet, which lets "undo" bring the drawing back.
export const sheet = { width: 1000, height: 750 }
// the last colour is the paper itself: the eraser
export const colors = [['Hitam', '#2b2140'], ['Merah', '#e5484d'], ['Kuning', '#f7b52c'], ['Hijau', '#3aa757'], ['Biru', '#3b82f6'], ['Cokelat', '#96603a'], ['Penghapus', '#ffffff']]
export const widths = [['Tipis', 6], ['Sedang', 16], ['Tebal', 40]]
// one batch of changes every `every` ms, so 75 seconds of drawing without a pause is 188 messages
export const limits = { every: 400, batches: 200, ops: 40, batch: 300, points: 3000 }

const within = (n, max) => Number.isInteger(n) && n >= 0 && n < max
const points = (list) =>
  list.length > 1 && list.length % 2 === 0 && list.every((n, i) => within(n, (i % 2 ? sheet.height : sheet.width) + 1))
// what a drawing costs to keep and to send
export const size = (strokes) => strokes.reduce((sum, s) => sum + Math.max(1, (s.length - 2) / 2), 0)

// One change: [0, colour, width, x, y, ...] a new stroke, [1, x, y, ...] more of the last one, [2] undo,
// [3] wipe. Gives the new list and leaves the old one alone; null for anything else.
export function change(strokes, op) {
  if (!Array.isArray(op)) return null
  const [kind, ...rest] = op,
    last = strokes.at(-1)
  if (kind === 0 && within(rest[0], colors.length) && within(rest[1], widths.length) && points(rest.slice(2))) return [...strokes, rest]
  if (kind === 1 && last?.length && points(rest)) return [...strokes.slice(0, -1), [...last, ...rest]]
  if (kind === 2 && !rest.length) return strokes.slice(0, -1)
  // a big drawing is not kept behind the wiped sheet: it would leave no room for the next
  if (kind === 3 && !rest.length) return size(strokes) > limits.points / 2 ? [[]] : [...strokes, []]
  return null
}
// a batch from somebody's page: all of it or nothing
export function batch(strokes, ops) {
  if (!Array.isArray(ops) || !ops.length || ops.length > limits.ops) return null
  if (ops.reduce((sum, op) => sum + (op?.length || 0), 0) > 2 * limits.batch + 3 * limits.ops) return null
  for (const op of ops) if (!(strokes = change(strokes, op))) return null
  return size(strokes) <= limits.points ? strokes : null
}
