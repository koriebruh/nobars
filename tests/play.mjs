// "Main bareng" without a browser: the questions, and what the server does with good, bad, early,
// late and foreign messages. Every check on secrecy reads what was really sent.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRooms } from '../rooms.mjs'
import { decks } from '../questions.js'
import { change, batch, size, limits } from '../sketch.js'

const key = 'a'.repeat(32)
const make = (staff, off) =>
  createRooms({ frames: {}, iceServers: [], speeds: [1], creator: () => true, limits: { users: 4, rooms: 8 }, staff, off })
function enter(rooms, token, create) {
  const on = {}
  const add = (event, fn) => (on[event] ||= []).push(fn)
  const s = { got: [], readyState: 1, on: add, once: add, close: (code) => (s.code = code), terminate() {} }
  s.send = (text) => s.got.push(text)
  rooms.accept(s)
  s.say = (m) => [...on.message].at(-1)(JSON.stringify(m))
  s.say({ type: 'auth', room: key, token: token.repeat(32), create })
  // the game as this person was last told
  s.game = () => s.got.map((t) => JSON.parse(t)).filter((m) => m.type === 'game' && 'play' in m).at(-1)?.play
  s.do = (what, extra) => s.say({ type: 'game', do: what, id: s.game()?.id, step: s.game()?.step, ...extra })
  s.count = () => s.got.filter((t) => t.includes('"type":"game"')).length
  return s
}
function table(t, tokens = 'bc') {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 1e12 })
  const rooms = make()
  return [rooms, ...[...tokens].map((token, i) => enter(rooms, token, !i))]
}
function started(t, game, tokens = 'bc', mode = 'friends') {
  const [rooms, ...people] = table(t, tokens)
  people[0].do('start', { game, mode })
  for (const p of people.slice(1)) p.do('join')
  assert.equal(people[0].game().phase, 'play')
  return [rooms, ...people]
}

const games = { choose: ['choose'], know: ['know'], dare: ['truth', 'challenge'], story: ['light', 'warm', 'deep'] }
test('every game has 60 or more different cards in each mode, well formed', () => {
  assert.deepEqual([...Object.values(games).flat(), 'draw'].sort(), Object.keys(decks).sort())
  for (const [game, names] of Object.entries(games)) {
    const texts = []
    for (const mode of ['couple', 'friends'])
      assert.ok(names.reduce((n, d) => n + decks[d].all.length + decks[d][mode].length, 0) >= 60, game + ' ' + mode)
    for (const name of names)
      for (const card of ['all', 'couple', 'friends'].flatMap((mode) => decks[name][mode])) {
        texts.push(card.text || card.options.join())
        if (game === 'choose' || game === 'know') {
          assert.equal(card.options.length, game === 'choose' ? 2 : 4, texts.at(-1))
          assert.equal(new Set(card.options).size, card.options.length, texts.at(-1))
        }
        if (game !== 'choose') assert.ok(card.text.trim(), name)
        if (game === 'know') assert.match(card.text, /\{\}/)
        for (const text of [card.text, ...(card.options || [])]) if (text) assert.ok(text.length <= 130, text)
      }
    assert.equal(new Set(texts).size, texts.length, game + ' has the same card twice')
  }
})

test('this or that: hidden until both have chosen, ten rounds, a score', (t) => {
  const [, a, b] = started(t, 'choose')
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
  const [rooms, a, b] = started(t, 'choose')
  const real = rooms.rooms.get(key).game
  const seen = [0, 1].map((choice) => {
    real.picks.clear()
    a.do('pick', { choice })
    return b.got.at(-1)
  })
  assert.equal(seen[0], seen[1])
})

test('how well do you know me: roles switch, only the guesser scores, the subject may skip', (t) => {
  const [, a, b] = started(t, 'know')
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
  const [rooms, a, b, c] = started(t, 'know', 'bcd')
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
  const [, a, b, c] = started(t, 'dare', 'bcd')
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
    assert.equal(card.deck, ['truth', 'challenge'][n % 2])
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
  const [, a, b] = started(t, 'story', 'bc', 'couple')
  assert.equal(a.game().card.deck, 'light')
  b.do('pick', { choice: 2 })
  assert.equal(a.game().card.deck, 'deep')
  const { step } = a.game()
  b.do('pick', { choice: 2 }) // already there
  b.do('pick', { choice: 3 })
  assert.equal(a.game().step, step)
  a.do('pick', { choice: 0 })
  assert.equal(b.game().card.deck, 'light')
  a.do('next')
  b.do('quit')
  assert.equal(a.game().phase, 'end')
  assert.deepEqual(a.game().score, { hit: 0, of: 0 })
  assert.equal(a.game().cards, 1)
})

test('no card comes twice before the deck is empty, also in the next game', (t) => {
  const [rooms, a, b] = started(t, 'story')
  const seen = []
  for (let n = 0; n < 24; n++) {
    t.mock.timers.setTime(1e12 + 11000 * (n + 1))
    if (n === 12) {
      b.do('quit')
      a.do('start', { game: 'story', mode: 'friends' })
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
    {}, { do: 'start' }, { do: 'start', game: 'choose' }, { do: 'start', game: 'catur', mode: 'friends' },
    { do: 'start', game: ['choose'], mode: 'friends' }, { do: 'start', game: 'choose', mode: ['friends'] },
    { do: 'start', game: '__proto__', mode: 'friends' }, { do: 'start', game: 'constructor', mode: 'friends' },
    { do: 'join' }, { do: 'pick', choice: 0 }, { do: ['start'], game: 'choose', mode: 'friends' },
  ]) a.say({ type: 'game', ...bad })
  assert.equal(a.game(), null)
  assert.equal(b.count(), 0)
  a.do('start', { game: 'choose', mode: 'friends' })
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
  const start = (p, mode) => p.say({ type: 'game', do: 'start', game: 'choose', mode })
  start(a, 'friends')
  start(a, 'friends') // a double click
  start(b, 'friends')
  assert.equal(a.game().players.length, 2)
  start(c, 'couple')
  assert.equal(c.game().mode, 'friends')
  assert.equal(c.game().players.length, 2)
  a.do('quit')
  b.do('quit')
  assert.equal(c.game(), null)
  // invitations cannot be fired in a row
  start(c, 'friends')
  assert.equal(JSON.parse(c.got.at(-1)).wait, true)
  assert.equal(rooms.rooms.get(key).game, null)
  t.mock.timers.setTime(1e12 + 2500)
  start(c, 'friends')
  assert.equal(b.game().players.length, 1)
})

test('leaving, coming back and joining late', (t) => {
  const [rooms, a, b] = started(t, 'choose')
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
  a.do('start', { game: 'choose', mode: 'friends' })
  a.leave()
  t.mock.timers.setTime(1e12 + 8000)
  again.do('start', { game: 'choose', mode: 'couple' })
  assert.equal(again.game().mode, 'couple')
})

test('two people going on without a third see the result, and one press does not skip it', (t) => {
  const [, a, b, c] = started(t, 'choose', 'bcd')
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
  a.do('start', { game: 'know', mode: 'friends' })
  b.do('join')
  const again = enter(rooms, 'd') // the same person, a new page
  assert.equal(c.code, 4010)
  assert.equal(a.game().phase, 'lobby')
  again.do('join')
  assert.equal(a.game().total, 9)
})

test('seats of people who are gone do not keep somebody out', (t) => {
  const [rooms, a] = started(t, 'choose')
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
  const [, a, b, c] = started(t, 'know', 'bcd')
  for (const p of [a, b, c]) p.do('pick', { choice: 1 })
  a.do('quit')
  assert.equal(b.game().answer, 1)
  assert.equal(b.game().matched, true)
  b.do('next')
  assert.equal(b.game().answer, undefined)
})

test('somebody the host removes is out of the game too', (t) => {
  const [, a, b, c] = started(t, 'choose', 'bcd')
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
  a.do('start', { game: 'choose', mode: 'friends' })
  b.do('join')
  assert.equal(a.game().phase, 'play')
})

test('a flood is answered once and then ignored, and passes', (t) => {
  const [, a, b] = started(t, 'choose')
  const sent = b.count()
  for (let n = 0; n < 200; n++) a.do('next')
  assert.equal(b.count(), sent)
  assert.ok(a.count() <= 45, a.count() + ' answers')
  t.mock.timers.setTime(1e12 + 11000)
  a.do('pick', { choice: 0 })
  assert.equal(a.game().mine, 0)
})

// --- Tebak gambar
const line = [0, 1, 1, 10, 10, 200, 200]
// the person who draws, and the others; the word is chosen
function sketching(t, tokens = 'bc', choice = 0) {
  const [rooms, ...people] = started(t, 'draw', tokens)
  const drawer = people.find((p) => p.game().turn.uid === p.game().me)
  const { words } = drawer.game()
  drawer.do('pick', { choice })
  return { rooms, people, drawer, others: people.filter((p) => p !== drawer), word: words[choice], words }
}
const kinds = (p) => p.got.map((x) => JSON.parse(x)).filter((m) => m.type === 'game')

test('draw and guess: 150 or more words in each mode, all different', () => {
  const bare = (word) => word.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  const { all: everybody, couple, friends } = decks.draw
  for (const mode of [couple, friends]) assert.ok(everybody.length + mode.length >= 150 && mode.length >= 20)
  const all = [...everybody, ...couple, ...friends].map(({ text }) => text)
  assert.equal(new Set(all.map(bare)).size, all.length)
  for (const word of all) assert.ok(/^[a-z -]{3,26}$/.test(word), word)
})

test('the word reaches nobody but the person who draws it, whatever is sent', (t) => {
  const { rooms, people, drawer, others, word, words } = sketching(t, 'bcd')
  const [b, c] = others
  assert.equal(drawer.game().word, word)
  drawer.do('draw', { ops: [line] })
  const typo = word.slice(0, -1) + (word.endsWith('x') ? 'y' : 'x')
  b.do('guess', { text: 'gambar ' + word }) // it holds the word: nearly right, and not for the others
  t.mock.timers.setTime(1e12 + 1000)
  b.do('guess', { text: typo })
  t.mock.timers.setTime(1e12 + 2000)
  b.do('guess', { text: 'zzzzzzzzzzzz' })
  t.mock.timers.setTime(1e12 + 3000)
  b.do('guess', { text: word })
  const late = enter(rooms, 'e') // not playing yet
  c.leave()
  const back = enter(rooms, people.indexOf(c) === 0 ? 'b' : people.indexOf(c) === 1 ? 'c' : 'd')
  back.do('next')
  back.do('pick', { choice: 0 })
  for (const p of [c, back, late])
    for (const text of p.got) for (const secret of [...words, typo]) assert.ok(!text.toLowerCase().includes(`"${secret}`) && !text.includes(secret + '"'), `${secret} in ${text}`)
  for (const m of b.got.slice(0, 4)) assert.ok(!m.includes(word))
  assert.deepEqual(back.game().said.map((s) => [s.text, s.verdict]), [[undefined, 'close'], [undefined, 'close'], ['zzzzzzzzzzzz', ''], [undefined, 'right']])
  assert.deepEqual(b.game().said.map((s) => s.verdict), ['close', 'close', '', 'right'])
  assert.equal(b.game().said[1].text, typo)
  assert.equal(back.game().players.filter((p) => p.done).length, 1)
  // the time is up: everybody gets it
  t.mock.timers.tick(75100)
  for (const p of [back, late, b]) assert.equal(p.game().word, word)
  assert.equal(back.game().said.at(-1).text, word)
})

test('before the choice the others only learn who draws, and the clock chooses for a sleeper', (t) => {
  const [, a, b] = started(t, 'draw')
  const [drawer, other] = a.game().turn.uid === a.game().me ? [a, b] : [b, a]
  assert.equal(drawer.game().words.length, 3)
  assert.equal(new Set(drawer.game().words).size, 3)
  for (const what of ['words', 'word']) assert.ok(!(what in other.game()))
  assert.equal(other.game().card, null)
  drawer.do('draw', { ops: [line] }) // nothing to draw yet
  other.do('guess', { text: 'apa' })
  other.do('pick', { choice: 0 })
  for (const choice of [3, -1, '0', 0.5, null, 'length']) drawer.do('pick', { choice })
  assert.equal(drawer.game().sheet, 0)
  const [first] = drawer.game().words
  t.mock.timers.tick(20100)
  assert.equal(drawer.game().word, first)
  assert.equal(drawer.game().ms, 75000)
})

test('guesses: case, spaces, accents and signs do not matter, nearly right says so', (t) => {
  const { rooms, drawer, others: [b] } = sketching(t)
  const g = rooms.rooms.get(key).game
  let now = 1e12
  const verdict = (word, text) => {
    g.word = word
    g.picks.clear()
    g.tries.clear()
    g.revealed = false
    g.phase = 'play'
    g.step = drawer.game().step
    t.mock.timers.setTime((now += 11000))
    b.do('guess', { text })
    return b.game().said.at(-1).verdict
  }
  g.players.push({ token: 'x', uid: 'x', name: 'x', turns: 9, right: 0, of: 0 }) // keeps the round open
  for (const text of ['es krim', 'ES KRIM', ' eskrim ', 'és-krïm!', 'E s  K r i m']) assert.equal(verdict('es krim', text), 'right', text)
  for (const text of ['es krin', 'eskrm', 'krim', 'es krim coklat']) assert.equal(verdict('es krim', text), 'close', text)
  for (const text of ['es', 'kucing', 'es teh manis']) assert.equal(verdict('es krim', text), '', text)
  assert.equal(verdict('api', 'topi'), '')
  // half of it, or a typo in one of its words, would tell the others too much
  for (const [word, text] of [['rumah sakit', 'rumah'], ['kura-kura', 'kura'], ['helikopter', 'helikop'], ['bunga matahari', 'matahri'], ['jalan-jalan sore', 'jalan yuk']])
    assert.equal(verdict(word, text), 'close', text)
})

test('guesses are cut, cleaned, counted and slowed down', (t) => {
  const { drawer, others: [b, c] } = sketching(t, 'bcd')
  const said = () => drawer.game().said
  b.do('guess', { text: '<b>' + 'q'.repeat(5000) })
  assert.equal(said().at(-1).text.length, 40)
  b.do('guess', { text: 'terlalu cepat' })
  assert.equal(JSON.parse(b.got.at(-1)).wait, true)
  t.mock.timers.setTime(1e12 + 1000)
  b.do('guess', { text: 'zz\u202Ezz\u0000\nz' })
  assert.equal(said().at(-1).text, 'zzzzz')
  for (const text of ['', '   ', '!!!', '\u200B', 7, null, undefined, ['kucing'], { a: 1 }]) c.do('guess', { text })
  drawer.do('guess', { text: 'aku tahu' })
  assert.equal(said().length, 2)
  for (let n = 2; n < 60; n++) {
    t.mock.timers.setTime(1e12 + 1100 * n)
    b.do('guess', { text: 'qqqqqqqqqqqq' + n })
  }
  assert.equal(said().at(-1).n, 40, 'more guesses than a round allows')
  assert.equal(said().length, 30)
})

test('only the person whose turn it is draws, and only with whole points on the sheet', (t) => {
  const { rooms, drawer, others: [b, c] } = sketching(t, 'bcd')
  const strokes = () => rooms.rooms.get(key).game.strokes
  let now = 1e12
  const refused = (ops, who = drawer) => {
    t.mock.timers.setTime((now += 400))
    const sent = c.count()
    who.do('draw', { ops })
    assert.deepEqual(strokes(), [], JSON.stringify(ops)?.slice(0, 80))
    assert.equal(c.count(), sent)
  }
  refused([line], b)
  for (const op of [
    null, 'garis', {}, [], [0], [0, 0, 0], [0, 0, 0, 1], [0, 0, 0, 1, 2, 3], [0, 7, 0, 1, 1], [0, -1, 0, 1, 1], [0, 0, 3, 1, 1], [0, 0, 0, 1001, 1],
    [0, 0, 0, 1, 751], [0, 0, 0, -1, 1], [0, 0, 0, 1.5, 1], [0, 0, 0, '1', 1], [0, 0, 0, null, 1], [0, '0', 0, 1, 1], [0, 0, 0, [1], 1], [1, 5, 5], [2, 1], [3, 1], [4], ['0', 0, 0, 1, 1],
  ]) refused([op])
  refused([line, [9]]) // all or nothing
  refused(undefined)
  refused([])
  refused({ length: 1, 0: line })
  refused(Array(41).fill([2]))
  refused([[0, 0, 0, ...Array(1000).fill(1)]])
  const old = drawer.game().step
  drawer.say({ type: 'game', do: 'draw', id: drawer.game().id, step: old - 1, ops: [line] })
  assert.deepEqual(strokes(), [])
  t.mock.timers.setTime((now += 11000))
  drawer.do('draw', { ops: [line, [1, 5, 6]] })
  assert.deepEqual(strokes(), [[1, 1, 10, 10, 200, 200, 5, 6]])
  assert.deepEqual(kinds(c).at(-1), { type: 'game', id: drawer.game().id, step: old, ink: [line, [1, 5, 6]] })
  assert.ok(!kinds(drawer).some((m) => m.ink), 'the drawing came back to its maker')
  drawer.do('next') // enough drawn
  t.mock.timers.setTime((now += 11000))
  drawer.do('draw', { ops: [line] })
  assert.equal(strokes().length, 1)
})

test('a drawing: undo, wipe, bring back, and an end to its size and messages', (t) => {
  let s = batch([], [[0, 0, 0, 1, 1], [0, 1, 1, 2, 2]])
  s = change(s, [3])
  assert.equal(change(s, [1, 5, 5]), null) // there is no stroke to go on with
  assert.deepEqual(change(change(s, [2]), [2]), [[0, 0, 1, 1]])
  assert.deepEqual(change([], [2]), [])
  let full = []
  while (batch(full, [[0, 0, 0, ...Array(200).fill(1)]])) full = batch(full, [[0, 0, 0, ...Array(200).fill(1)]])
  assert.equal(size(full), limits.points)
  assert.ok(batch(full, [[2]]))
  assert.deepEqual(batch(full, [[3], [0, 0, 0, 5, 5]]), [[], [0, 0, 5, 5]], 'no room after wiping a full sheet')
  const { rooms, drawer } = sketching(t)
  for (let n = 0; n < 230; n++) {
    t.mock.timers.setTime(1e12 + n * 300)
    drawer.do('draw', { ops: [[0, 0, 0, n, n]] })
  }
  assert.equal(rooms.rooms.get(key).game.strokes.length, limits.batches)
})

test('six rounds, turns switch, a late page gets the drawing so far and the gallery', (t) => {
  const [rooms, a, b] = started(t, 'draw', 'bc', 'couple')
  assert.equal(a.game().total, 6)
  const order = []
  for (let n = 1; n <= 6; n++) {
    const [drawer, other] = a.game().turn.uid === a.game().me ? [a, b] : [b, a]
    order.push(drawer === a)
    drawer.do('pick', { choice: 1 })
    drawer.do('draw', { ops: [[0, 0, 0, n, n]] })
    if (n === 1) {
      const watcher = enter(rooms, 'd')
      assert.deepEqual(kinds(watcher)[0], { type: 'game', id: a.game().id, step: drawer.game().sheet, sketch: [[0, 0, 1, 1]] })
      watcher.leave()
    }
    if (n % 2) other.do('guess', { text: drawer.game().word })
    else t.mock.timers.tick(75100)
    assert.equal(a.game().revealed, true)
    assert.equal(a.game().matched, n % 2 === 1)
    const { id, step } = a.game()
    for (const p of [a, b]) p.say({ type: 'game', do: 'next', id, step })
    assert.equal(a.game().round, Math.min(6, n + 1))
    t.mock.timers.setTime(Date.now() + 11000)
  }
  assert.deepEqual(order, [true, false, true, false, true, false])
  assert.equal(a.game().phase, 'end')
  assert.deepEqual(a.game().score, { hit: 3, of: 6 })
  assert.deepEqual(a.game().players.map((p) => [p.right, p.of]), [[0, 3], [3, 3]])
  const shown = kinds(b).filter((m) => m.gallery)
  assert.equal(shown.length, 1)
  assert.equal(shown[0].gallery.length, 6)
  assert.ok(kinds(b).indexOf(shown[0]) < kinds(b).findIndex((m) => m.play?.phase === 'end'))
  assert.equal(kinds(enter(rooms, 'd'))[0].gallery.length, 6)
})

test('the person who draws drops out: the clock goes on, and a room without anybody comes to rest', (t) => {
  const { rooms, drawer, others: [b], word } = sketching(t)
  drawer.leave()
  assert.equal(b.game().revealed, false)
  t.mock.timers.tick(75100)
  assert.equal(b.game().word, word)
  b.do('next')
  assert.equal(b.game().turn.uid, b.game().me)
  b.leave()
  const g = rooms.rooms.get(key).game
  t.mock.timers.tick(20100)
  t.mock.timers.tick(75100)
  const { step } = g
  t.mock.timers.tick(600000)
  assert.equal(g.step, step)
  assert.equal(g.revealed, true)
})

test('somebody who leaves before choosing loses the turn, and stopping ends the drawing', (t) => {
  const [rooms, a, b, c] = started(t, 'draw', 'bcd')
  const people = [a, b, c]
  const first = people.find((p) => p.game().turn.uid === p.game().me)
  first.leave()
  t.mock.timers.tick(20100)
  const [x, y] = people.filter((p) => p !== first)
  assert.equal(x.game().round, 1)
  const [now, other] = x.game().turn.uid === x.game().me ? [x, y] : [y, x]
  now.do('pick', { choice: 0 })
  now.do('quit')
  assert.equal(other.game().round, 1)
  assert.equal(other.game().sheet, 0)
  assert.ok(rooms)
})

test('without chat there is nothing to guess with', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 1e12 })
  const off = { noChat: true }
  const rooms = make(undefined, off)
  const a = enter(rooms, 'b', true),
    b = enter(rooms, 'c')
  a.do('start', { game: 'draw', mode: 'friends' })
  assert.equal(a.game(), null)
  off.noChat = false
  a.do('start', { game: 'draw', mode: 'friends' })
  b.do('join')
  const [drawer, other] = a.game().turn.uid === a.game().me ? [a, b] : [b, a]
  drawer.do('pick', { choice: 0 })
  off.noChat = true
  other.do('guess', { text: drawer.game().word })
  assert.deepEqual(drawer.game().said, [])
  drawer.do('draw', { ops: [line] })
  assert.ok(kinds(other).some((m) => m.ink))
})
