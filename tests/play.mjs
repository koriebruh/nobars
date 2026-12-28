// "Main bareng" without a browser: the questions, and what the server does with good, bad, early,
// late and foreign messages. Every check on secrecy reads what was really sent.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRooms } from '../rooms.mjs'
import { decks } from '../questions.js'

const key = 'a'.repeat(32)
const make = (staff) =>
  createRooms({ frames: {}, iceServers: [], speeds: [1], creator: () => true, limits: { users: 4, rooms: 8 }, staff })
function enter(rooms, token, create) {
  const on = {}
  const add = (event, fn) => (on[event] ||= []).push(fn)
  const s = { got: [], readyState: 1, on: add, once: add, close: (code) => (s.code = code), terminate() {} }
  s.send = (text) => s.got.push(text)
  rooms.accept(s)
  s.say = (m) => [...on.message].at(-1)(JSON.stringify(m))
  s.say({ type: 'auth', room: key, token: token.repeat(32), create })
  // the game as this person was last told
  s.game = () => s.got.map((t) => JSON.parse(t)).filter((m) => m.type === 'game' && !m.wait).at(-1)?.play
  s.do = (what, extra) => s.say({ type: 'game', do: what, id: s.game()?.id, step: s.game()?.step, ...extra })
  s.count = () => s.got.filter((t) => t.includes('"type":"game"')).length
  return s
}
function table(t, tokens = 'bc') {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 1e12 })
  const rooms = make()
  return [rooms, ...[...tokens].map((token, i) => enter(rooms, token, !i))]
}
function started(t, game, tokens = 'bc', mode = 'teman') {
  const [rooms, ...people] = table(t, tokens)
  people[0].do('start', { game, mode })
  for (const p of people.slice(1)) p.do('join')
  assert.equal(people[0].game().phase, 'play')
  return [rooms, ...people]
}

const games = { pilih: ['pilih'], kenal: ['kenal'], berani: ['jujur', 'tantangan'], cerita: ['ringan', 'hangat', 'dalam'] }
test('every game has 60 or more different cards in each mode, well formed', () => {
  assert.deepEqual(Object.values(games).flat().sort(), Object.keys(decks).sort())
  for (const [game, names] of Object.entries(games)) {
    const texts = []
    for (const mode of ['pasangan', 'teman'])
      assert.ok(names.reduce((n, d) => n + decks[d].semua.length + decks[d][mode].length, 0) >= 60, game + ' ' + mode)
    for (const name of names)
      for (const card of ['semua', 'pasangan', 'teman'].flatMap((mode) => decks[name][mode])) {
        texts.push(card.text || card.options.join())
        if (game === 'pilih' || game === 'kenal') {
          assert.equal(card.options.length, game === 'pilih' ? 2 : 4, texts.at(-1))
          assert.equal(new Set(card.options).size, card.options.length, texts.at(-1))
        }
        if (game !== 'pilih') assert.ok(card.text.trim(), name)
        if (game === 'kenal') assert.match(card.text, /\{\}/)
        for (const text of [card.text, ...(card.options || [])]) if (text) assert.ok(text.length <= 130, text)
      }
    assert.equal(new Set(texts).size, texts.length, game + ' has the same card twice')
  }
})

test('this or that: hidden until both have chosen, ten rounds, a score', (t) => {
  const [, a, b] = started(t, 'pilih')
  for (let n = 1; n <= 10; n++) {
    assert.equal(a.game().round, n)
    const from = b.got.length
    a.do('pick', { choice: 1 })
    assert.equal(a.game().mine, 1)
    // the friend learns that there is an answer, and nothing in the frames differs by what it is
    const early = b.got.slice(from).map((x) => JSON.parse(x).play)
    assert.equal(early.length, 1)
    assert.deepEqual(early[0].players.map((p) => p.done), [true, false])
    assert.ok(early[0].players.every((p) => !('pick' in p)) && !('answer' in early[0]))
    assert.ok(!('mine' in early[0]) && !early[0].revealed)
    b.do('pick', { choice: n % 2 })
    assert.deepEqual(b.game().players.map((p) => p.pick), [1, n % 2])
    assert.equal(b.game().matched, n % 2 === 1)
    a.do('next')
  }
  assert.equal(a.game().phase, 'end')
  assert.deepEqual(a.game().score, { hit: 5, of: 10 })
  assert.equal(a.game().same.length, 3)
  for (const p of [a, b]) assert.ok(!p.got.some((x) => x.includes('b'.repeat(32)) || x.includes('c'.repeat(32))), 'a seat token leaked')
})

test('the frames before the reveal are the same whatever was chosen', (t) => {
  const [rooms, a, b] = started(t, 'pilih')
  const real = rooms.rooms.get(key).game
  const seen = [0, 1].map((choice) => {
    real.picks.clear()
    a.do('pick', { choice })
    return b.got.at(-1)
  })
  assert.equal(seen[0], seen[1])
})

test('how well do you know me: roles switch, only the guesser scores, the subject may skip', (t) => {
  const [, a, b] = started(t, 'kenal')
  const people = { [a.game().me]: a, [b.game().me]: b }
  const turns = []
  for (let n = 1; n <= 10; n++) {
    const subject = people[a.game().turn.uid],
      guesser = subject === a ? b : a
    turns.push(subject === a)
    if (n === 1) {
      guesser.do('skip') // not theirs to skip
      assert.equal(a.game().step, 1)
      guesser.do('pick', { choice: 3 })
      const { card } = a.game()
      subject.do('skip')
      assert.notDeepEqual(a.game().card, card)
      assert.ok(a.game().players.every((p) => !p.done), 'a guess for another question was kept')
      assert.equal(a.game().round, 1)
      guesser.do('pick', { choice: 4 }) // there is no fifth option
      assert.equal(guesser.game().mine, undefined)
    }
    subject.do('pick', { choice: 2 })
    assert.ok(!('pick' in guesser.game().players[0]) && !('pick' in guesser.game().players[1]))
    guesser.do('pick', { choice: guesser === a ? 2 : 0 })
    assert.equal(a.game().matched, guesser === a)
    a.do('next')
  }
  assert.deepEqual(turns, [true, false, true, false, true, false, true, false, true, false])
  assert.deepEqual(a.game().score, { hit: 5, of: 10 })
  assert.deepEqual(a.game().players.map((p) => [p.right, p.of]), [[5, 5], [0, 5]])
})

test('how well do you know me with three: equal turns, and one whose turn it was may vanish', (t) => {
  const [rooms, a, b, c] = started(t, 'kenal', 'bcd')
  assert.equal(a.game().total, 9)
  a.leave() // the first question was about them
  b.do('pick', { choice: 0 })
  b.do('next')
  assert.equal(b.game().round, 1)
  assert.notEqual(b.game().turn.uid, a.game().me)
  assert.ok(b.game().players.every((p) => !p.done))
  // whoever the question is about stops: the others get another one
  const [subject, other] = b.game().turn.uid === b.game().me ? [b, c] : [c, b]
  const back = enter(rooms, 'b')
  subject.do('quit')
  assert.equal(other.game().round, 1)
  assert.equal(other.game().players.length, 2)
  assert.equal(back.game().phase, 'play')
})

test('truth or dare: only the person whose turn it is chooses and swaps, turns go round', (t) => {
  const [, a, b, c] = started(t, 'berani', 'bcd')
  const people = Object.fromEntries([a, b, c].map((p) => [p.game().me, p]))
  const order = []
  for (let n = 0; n < 6; n++) {
    const now = people[a.game().turn.uid],
      idle = [a, b, c].find((p) => p !== now)
    order.push(now)
    assert.equal(a.game().card, null)
    idle.do('pick', { choice: 0 })
    idle.do('next') // nothing to finish yet
    now.do('skip')
    now.do('pick', { choice: 2 })
    assert.equal(a.game().card, null)
    now.do('pick', { choice: n % 2 })
    const { card } = idle.game()
    assert.equal(card.deck, ['jujur', 'tantangan'][n % 2])
    idle.do('skip')
    assert.deepEqual(a.game().card, card)
    now.do('skip')
    assert.notDeepEqual(a.game().card, card)
    assert.equal(a.game().card.deck, card.deck)
    t.mock.timers.setTime(1e12 + 11000 * (n + 1))
    ;(n % 2 ? now : idle).do('next')
  }
  assert.deepEqual(order.slice(0, 3), order.slice(3))
  assert.equal(new Set(order).size, 3)
  // the person whose turn it is drops out: the others go on, but not on their own
  people[a.game().turn.uid].leave()
  const [x, y] = [a, b, c].filter((p) => p !== people[a.game().turn.uid])
  x.do('next')
  assert.ok([x, y].some((p) => p.game().me === x.game().turn.uid))
  y.leave()
  x.do('quit')
  assert.equal(x.game().players.length, 2)
})

test('deep talk: anybody goes deeper or back, one card at a time, and it ends without a score', (t) => {
  const [, a, b] = started(t, 'cerita', 'bc', 'pasangan')
  assert.equal(a.game().card.deck, 'ringan')
  b.do('pick', { choice: 2 })
  assert.equal(a.game().card.deck, 'dalam')
  const { step } = a.game()
  b.do('pick', { choice: 2 }) // already there
  b.do('pick', { choice: 3 })
  assert.equal(a.game().step, step)
  a.do('pick', { choice: 0 })
  assert.equal(b.game().card.deck, 'ringan')
  a.do('next')
  b.do('quit')
  assert.equal(a.game().phase, 'end')
  assert.deepEqual(a.game().score, { hit: 0, of: 0 })
  assert.equal(a.game().cards, 1)
})

test('no card comes twice before the deck is empty, also in the next game', (t) => {
  const [rooms, a, b] = started(t, 'cerita')
  const seen = []
  for (let n = 0; n < 24; n++) {
    t.mock.timers.setTime(1e12 + 11000 * (n + 1))
    if (n === 12) {
      b.do('quit')
      a.do('start', { game: 'cerita', mode: 'teman' })
      b.do('join')
    } else a.do('next')
    seen.push(a.game().card.text)
  }
  assert.ok(new Set(seen).size >= 23) // 24 cards, one of them was already on the table at the start
  assert.ok(rooms)
})

test('malformed, early, late, repeated and foreign messages change nothing', (t) => {
  const [, a, b, c] = table(t, 'bcd')
  for (const bad of [
    {}, { do: 'start' }, { do: 'start', game: 'pilih' }, { do: 'start', game: 'catur', mode: 'teman' },
    { do: 'start', game: ['pilih'], mode: 'teman' }, { do: 'start', game: 'pilih', mode: ['teman'] },
    { do: 'start', game: '__proto__', mode: 'teman' }, { do: 'start', game: 'constructor', mode: 'teman' },
    { do: 'join' }, { do: 'pick', choice: 0 }, { do: ['start'], game: 'pilih', mode: 'teman' },
  ]) a.say({ type: 'game', ...bad })
  assert.equal(a.game(), null)
  assert.equal(b.count(), 0)
  a.do('start', { game: 'pilih', mode: 'teman' })
  a.do('begin') // alone
  assert.equal(a.game().phase, 'lobby')
  b.do('join')
  a.do('begin') // the third person has not decided
  const before = a.game()
  assert.equal(before.phase, 'play')
  t.mock.timers.setTime(1e12 + 11000)
  const sent = b.count()
  for (const choice of [2, -1, 0.5, '0', null, [0], NaN, 1e9, undefined]) a.do('pick', { choice })
  a.do('pick', { choice: 0, id: 'x' })
  a.do('pick', { choice: 0, step: before.step + 1 })
  a.do('pick', { choice: 0, step: String(before.step) })
  a.do('next') // before anybody answered
  a.do('skip')
  a.do('begin')
  a.do('hapus')
  c.do('pick', { choice: 0 }) // not playing
  c.do('next')
  c.do('quit')
  assert.deepEqual(a.game(), before)
  assert.equal(b.count(), sent, 'a refused message bothered somebody else')
  a.do('pick', { choice: 0 })
  a.do('pick', { choice: 1 }) // changed their mind too late
  b.do('pick', { choice: 0 })
  assert.deepEqual(a.game().players.map((p) => p.pick), [0, 0])
  b.do('pick', { choice: 1 })
  assert.equal(b.game().matched, true)
  // both press "Lanjut": one new round
  const { id, step } = a.game()
  for (const p of [a, b]) p.say({ type: 'game', do: 'next', id, step })
  assert.equal(a.game().round, 2)
})

test('two people start at once: one game, and the other gets the invitation or a seat', (t) => {
  const [rooms, a, b, c] = table(t, 'bcd')
  const start = (p, mode) => p.say({ type: 'game', do: 'start', game: 'pilih', mode })
  start(a, 'teman')
  start(a, 'teman') // a double click
  start(b, 'teman')
  assert.equal(a.game().players.length, 2)
  start(c, 'pasangan')
  assert.equal(c.game().mode, 'teman')
  assert.equal(c.game().players.length, 2)
  a.do('quit')
  b.do('quit')
  assert.equal(c.game(), null)
  // invitations cannot be fired in a row
  start(c, 'teman')
  assert.equal(JSON.parse(c.got.at(-1)).wait, true)
  assert.equal(rooms.rooms.get(key).game, null)
  t.mock.timers.setTime(1e12 + 2500)
  start(c, 'teman')
  assert.equal(b.game().players.length, 1)
})

test('leaving, coming back and joining late', (t) => {
  const [rooms, a, b] = started(t, 'pilih')
  a.do('pick', { choice: 1 })
  b.leave()
  assert.deepEqual(a.game().players.map((p) => p.away), [false, true])
  a.do('next') // alone there is nothing to go on with
  assert.equal(a.game().round, 1)
  const again = enter(rooms, 'c')
  assert.equal(again.game().round, 1)
  assert.ok(!('pick' in again.game().players[0]))
  assert.deepEqual(a.game().players.map((p) => p.away), [false, false])
  // a third person sees the game and may take a seat in the middle of it
  const c = enter(rooms, 'd')
  assert.equal(c.game().players.length, 2)
  c.do('join')
  again.do('pick', { choice: 1 })
  assert.equal(a.game().revealed, false)
  c.leave()
  again.do('next')
  assert.equal(a.game().revealed, true, 'the others wait for ever for somebody who left')
  assert.deepEqual(a.game().players.map((p) => p.pick), [1, 1, undefined])
  again.do('quit')
  assert.equal(a.game().phase, 'play') // the third may still come back
  a.do('quit')
  assert.equal(a.game().phase, 'end')
  assert.deepEqual(a.game().score, { hit: 1, of: 1 })
  assert.equal(a.game().players.length, 2, 'whoever stops does not see the result')
  assert.equal(a.game().left, a.game().me)
  // nobody of an old game is here: it does not block a new one
  t.mock.timers.setTime(1e12 + 5000)
  a.do('start', { game: 'pilih', mode: 'teman' })
  a.leave()
  t.mock.timers.setTime(1e12 + 8000)
  again.do('start', { game: 'pilih', mode: 'pasangan' })
  assert.equal(again.game().mode, 'pasangan')
})

test('two people going on without a third see the result, and one press does not skip it', (t) => {
  const [, a, b, c] = started(t, 'pilih', 'bcd')
  a.do('pick', { choice: 0 })
  b.do('pick', { choice: 0 })
  c.leave()
  const { id, step } = a.game()
  for (const p of [a, b, a]) p.say({ type: 'game', do: 'next', id, step })
  assert.equal(b.game().revealed, true)
  assert.equal(b.game().round, 1)
})

test('a reload of somebody undecided does not start the game', (t) => {
  const [rooms, a, b, c] = table(t, 'bcd')
  a.do('start', { game: 'kenal', mode: 'teman' })
  b.do('join')
  const again = enter(rooms, 'd') // the same person, a new page
  assert.equal(c.code, 4010)
  assert.equal(a.game().phase, 'lobby')
  again.do('join')
  assert.equal(a.game().total, 9)
})

test('seats of people who are gone do not keep somebody out', (t) => {
  const [rooms, a] = started(t, 'pilih')
  for (const token of ['d', 'e', 'f']) {
    const s = enter(rooms, token)
    s.do('join')
    s.leave()
  }
  assert.equal(a.game().players.length, 5)
  const late = enter(rooms, '1')
  late.do('join')
  assert.ok(late.game().players.some((p) => p.uid === late.game().me))
  assert.equal(a.game().players.length, 5)
})

test('the answer stays when the person it is about stops after the reveal', (t) => {
  const [, a, b, c] = started(t, 'kenal', 'bcd')
  for (const p of [a, b, c]) p.do('pick', { choice: 1 })
  a.do('quit')
  assert.equal(b.game().answer, 1)
  assert.equal(b.game().matched, true)
  b.do('next')
  assert.equal(b.game().answer, undefined)
})

test('somebody the host removes is out of the game too', (t) => {
  const [, a, b, c] = started(t, 'pilih', 'bcd')
  a.do('pick', { choice: 0 })
  b.do('pick', { choice: 0 })
  a.say({ type: 'kick', to: JSON.parse(c.got[0]).id })
  assert.equal(c.code, 4009)
  assert.equal(a.game().players.length, 2)
  assert.equal(a.game().revealed, true)
})

test('the game does not wait for the server admin', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const rooms = make((_, token) => token[0] === 'e')
  const a = enter(rooms, 'b', true)
  const b = enter(rooms, 'c')
  enter(rooms, 'e')
  a.do('start', { game: 'pilih', mode: 'teman' })
  b.do('join')
  assert.equal(a.game().phase, 'play')
})

test('a flood is answered once and then ignored, and passes', (t) => {
  const [, a, b] = started(t, 'pilih')
  const sent = b.count()
  for (let n = 0; n < 200; n++) a.do('next')
  assert.equal(b.count(), sent)
  assert.ok(a.count() <= 45, a.count() + ' answers')
  t.mock.timers.setTime(1e12 + 11000)
  a.do('pick', { choice: 0 })
  assert.equal(a.game().mine, 0)
})
