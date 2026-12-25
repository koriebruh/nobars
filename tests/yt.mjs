import test from 'node:test'
import assert from 'node:assert/strict'
import { parseResults } from '../yt.mjs'
import { directSource } from '../media.js'

const page = (data) => `<script>var ytInitialData = ${JSON.stringify(data)};</script>`
const video = (videoId, title) => ({
  videoRenderer: {
    videoId,
    title: { runs: [{ text: title }] },
    ownerText: { runs: [{ text: 'Kanal' }] },
    lengthText: { simpleText: '1:02' },
  },
})

test('parses video results, skips junk, caps at 20', () => {
  const list = Array.from({ length: 30 }, () => video('dQw4w9WgXcQ', 'A </b> "x"'))
  const items = parseResults(page({ a: [video('bad', 'no'), { adRenderer: {} }, ...list] }))
  assert.equal(items.length, 20)
  assert.deepEqual(items[0], { id: 'dQw4w9WgXcQ', title: 'A </b> "x"', channel: 'Kanal', duration: '1:02' })
  assert.throws(() => parseResults('<html>consent</html>'))
})

test('server can import directSource', () => {
  assert.equal(directSource('https://m.youtube.com/watch?v=dQw4w9WgXcQ'), 'yt:dQw4w9WgXcQ')
  assert.equal(directSource('https://www.youtube.com/results?search_query=x'), undefined)
})
