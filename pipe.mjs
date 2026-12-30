// How a server on somebody's own computer and the Cloudflare Worker talk: one connection carries all
// visitors of that server. A message is a row of records: kind, number of visitors, their numbers,
// length, data. One record can be for several visitors, so a picture goes up only once.
// A message larger than this is refused: a single picture stays below 2 MB (browser/session.mjs).
export const LARGEST = 2_200_000
const most = 2000 // records in one message
export const TEXT = 0,
  BINARY = 1,
  CLOSE = 2, // data: the code, as text
  OPEN = 3,
  MARK = 4 // data: a word the server sends back once it has read that far; for nobody in particular
export const VISITORS = 12 // of one server

const encoder = new TextEncoder(),
  decoder = new TextDecoder()
export function pack(records) {
  const rows = records.map((r) => ({ ...r, data: typeof r.data === 'string' ? encoder.encode(r.data) : r.data }))
  const out = new Uint8Array(rows.reduce((size, r) => size + 6 + 4 * r.ids.length + r.data.length, 0)),
    view = new DataView(out.buffer)
  let at = 0
  for (const { kind, ids, data } of rows) {
    out[at] = kind
    out[at + 1] = ids.length
    at += 2
    for (const id of ids) {
      view.setUint32(at, id)
      at += 4
    }
    view.setUint32(at, data.length)
    out.set(data, at + 4)
    at += 4 + data.length
  }
  return out
}
// Throws when the message is cut off, too large or not one of ours: it comes from strangers.
export function unpack(bytes) {
  if (bytes.length > LARGEST) throw Error('message too large')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    records = []
  let at = 0
  while (at < bytes.length) {
    const kind = view.getUint8(at),
      ids = Array.from({ length: view.getUint8(at + 1) }, (_, n) => view.getUint32(at + 2 + 4 * n))
    at += 2 + 4 * ids.length
    const length = view.getUint32(at)
    at += 4
    if (kind > MARK || !ids.length || ids.length > VISITORS || new Set(ids).size < ids.length || records.length >= most || at + length > bytes.length) throw Error('damaged message')
    const data = bytes.subarray(at, at + length)
    at += length
    records.push({ kind, ids, data: kind === BINARY ? data : decoder.decode(data) })
  }
  return records
}
