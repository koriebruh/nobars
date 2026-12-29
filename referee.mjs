// "Main bareng": the rules of the small games, one per room. Used by rooms.mjs on both servers.
// Nothing here is stored. The questions stay on the server and go out as text, so a page and a
// server of different ages never disagree about them.
import { randomBytes } from 'node:crypto'
import { decks } from './questions.js'
import { batch, limits } from './sketch.js'

// the decks each game draws from
const kinds = {
  pilih: ['pilih'],
  kenal: ['kenal'],
  berani: ['jujur', 'tantangan'], // the person whose turn it is chooses
  cerita: ['ringan', 'hangat', 'dalam'], // from light to deep, anybody chooses
  gambar: ['gambar'], // three words, the person who draws takes one
}
export const modes = ['pasangan', 'teman']
const rounds = (players) => ({ 3: 9, 4: 8 })[players] || 10 // everybody gets as many turns

const here = (room, p) => [...room.members].some((c) => c.token === p.token)
const playerOf = (room, s) => room.game?.players.find((p) => p.token === s.token)
const choosing = 20000,
  drawing = 75000
const secret = (g) => g.game === 'pilih' || g.game === 'kenal'

// a card nobody in this room has seen yet, until the deck runs out
function deal(room, deck) {
  const { mode } = room.game,
    piles = (room.piles ||= {}),
    key = deck + mode
  if (!piles[key]?.length) {
    const cards = [...decks[deck].semua, ...decks[deck][mode]]
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[cards[i], cards[j]] = [cards[j], cards[i]]
    }
    piles[key] = cards
  }
  return { deck, ...piles[key].pop() }
}

// whoever had the fewest turns; people who are away do not build up a backlog
function pass(room) {
  const g = room.game,
    present = g.players.filter((p) => here(room, p))
  g.turn = (present.length ? present : g.players).reduce((a, b) => (b.turns < a.turns ? b : a))
  g.turn.turns++
  for (const p of g.players) if (!present.includes(p)) p.turns = Math.max(p.turns, g.turn.turns)
}
function fresh(room, card) {
  const g = room.game
  g.step++
  g.picks.clear()
  g.revealed = false
  g.card = card
}
function round(room) {
  const g = room.game
  g.round++
  if (g.game !== 'pilih') pass(room)
  if (g.game === 'gambar') {
    fresh(room, null)
    const words = new Set()
    while (words.size < 3) words.add(deal(room, 'gambar').text)
    // never in `card`, which everybody gets
    return void Object.assign(g, { words: [...words], word: '', strokes: [], batches: 0, said: [], tries: new Map(), until: Date.now() + choosing })
  }
  // in truth or dare the person whose turn it is chooses the deck first
  fresh(room, g.game === 'berani' ? null : deal(room, kinds[g.game][g.level]))
}
function finish(room) {
  const g = room.game
  g.until = 0
  if (secret(g) || g.game === 'gambar' ? g.score.of : g.cards) g.phase = 'end'
  else room.game = null // nothing was played: no result to show
}
// the word is out: everybody guessed it, or the time is up
function unveil(room) {
  const g = room.game
  g.revealed = true
  g.step++
  g.until = 0
  g.score.of++
  g.matched = g.picks.size > 0
  if (g.matched) g.score.hit++
  for (const p of g.players)
    if (p !== g.turn && (g.picks.has(p.token) || here(room, p))) {
      p.of++
      if (g.picks.has(p.token)) p.right++
    }
  if (g.strokes.length) g.gallery.push({ name: g.turn.name, uid: g.turn.uid, word: g.word, strokes: g.strokes })
}
function choose(g, word) {
  g.word = word
  g.step++
  g.sheet = g.step
  g.until = Date.now() + drawing
}
// letters and digits only: case, spaces, accents and signs do not matter
const bare = (text) => text.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
function distance(a, b) {
  let row = [...Array(b.length + 1).keys()]
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]))
    row = next
  }
  return row[b.length]
}
// 'right', 'close' (says nearly everything, so the other guessers do not get to read it) or ''
function judge(guess, word) {
  const a = bare(guess),
    b = bare(word)
  if (a === b) return 'right'
  if (a.includes(b) || (a.length > 3 && b.includes(a)) || distance(a, b) <= (b.length > 5 ? 2 : 1)) return 'close'
  // one of its words, also with a typo
  const parts = word.split(/[ -]/).filter((part) => part.length > 3)
  return guess.split(/[\s-]+/).some((said) => parts.some((part) => distance(bare(said), part) <= (part.length > 4 ? 1 : 0))) ? 'close' : ''
}
function guess(room, s, me, text) {
  const g = room.game
  if (!g.word || g.revealed || g.turn === me || g.picks.has(s.token) || typeof text !== 'string') return false
  // \p{C}: control characters, and those that turn the direction of the line around
  text = text.slice(0, 200).replace(/\p{C}/gu, '').trim().slice(0, 40)
  if (!bare(text)) return false
  const tried = g.tries.get(s.token) || { count: 0, at: 0 }
  if (tried.count >= 40 || Date.now() - tried.at < 500) return 'wait'
  g.tries.set(s.token, { count: tried.count + 1, at: Date.now() })
  const verdict = judge(text, g.word)
  g.said.push({ n: (g.said.at(-1)?.n || 0) + 1, uid: me.uid, name: s.info.name, text, verdict })
  if (g.said.length > 30) g.said.shift()
  if (verdict === 'right') g.picks.set(s.token, true)
  settle(room)
  return true
}
function reveal(g) {
  g.revealed = true
  g.step++ // two people pressing "Lanjut dulu" must not skip the result
  g.answer = g.picks.get(g.turn?.token) // also after the person it is about has gone
  const { hit } = g.score
  if (g.game === 'pilih') {
    const chosen = [...g.picks]
    g.score.of++
    if (new Set(g.picks.values()).size === 1) {
      g.score.hit++
      g.same.push(g.card.options[chosen[0][1]])
    }
    for (const [i, [a, x]] of chosen.entries())
      for (const [b, y] of chosen.slice(i + 1)) {
        const pair = [a, b].sort().join()
        if (x === y) g.pairs.set(pair, (g.pairs.get(pair) || 0) + 1)
      }
  } else
    for (const p of g.players)
      if (p !== g.turn && g.picks.has(p.token)) {
        const right = g.picks.get(p.token) === g.answer
        p.of++
        g.score.of++
        if (right) p.right++, g.score.hit++
      }
  g.matched = g.score.hit > hit
}
// what follows by itself after somebody joined, answered or went
function settle(room) {
  const g = room.game
  if (!g) return
  if (g.phase === 'lobby') {
    const everybody = [...room.members].every((c) => c.staff || g.players.some((p) => p.token === c.token))
    if (everybody && g.players.filter((p) => here(room, p)).length > 1) begin(room)
  } else if (g.phase === 'play' && secret(g) && !g.revealed && g.players.every((p) => g.picks.has(p.token)))
    reveal(g)
  else if (g.phase === 'play' && g.word && !g.revealed && g.picks.size && g.players.every((p) => p === g.turn || g.picks.has(p.token)))
    unveil(room)
}
function begin(room) {
  const g = room.game
  g.phase = 'play'
  if (secret(g)) g.total = rounds(g.game === 'kenal' ? g.players.length : 0)
  if (g.game === 'gambar') g.total = { 4: 8, 5: 5 }[g.players.length] || 6
  round(room)
}
function join(room, s) {
  const g = room.game
  if (!g || g.phase === 'end' || playerOf(room, s)) return false
  if (g.players.length >= 5) {
    // seats kept for people who are gone make way for somebody who is here
    const gone = g.players.find((p) => !here(room, p))
    if (!gone) return false
    quit(room, gone.token)
  }
  g.players.push({
    token: s.token,
    uid: s.info.uid,
    name: s.info.name,
    turns: g.players.length ? Math.min(...g.players.map((p) => p.turns)) : 0,
    right: 0,
    of: 0,
  })
  settle(room)
  return true
}
function quit(room, token) {
  const g = room.game,
    p = g?.players.find((p) => p.token === token)
  if (!p || g.phase === 'end') return false
  if (g.phase === 'play' && g.players.length < 3) {
    // nobody left to play with: that is the end, and both get to see the result
    g.left = p.uid
    finish(room)
    return true
  }
  g.players.splice(g.players.indexOf(p), 1)
  g.picks.delete(token)
  if (g.phase === 'lobby') {
    if (!g.players.length) room.game = null
  } else if (g.turn === p && !g.revealed) {
    g.round-- // their question goes with them
    round(room)
  }
  settle(room)
  return true
}

// One message from somebody in the room. True: the game changed, tell everybody. 'wait': too soon.
// False: nothing changed (invalid, late, or done twice); the sender is sent the game as it is.
// 'ink': m.ops was drawn, pass on only that.
// `chat`: whether people may write to each other here, which guessing is
export function play(room, s, m, chat = true) {
  const g = room.game
  if (m.do === 'start') {
    if (typeof m.game !== 'string' || !Object.hasOwn(kinds, m.game) || !modes.includes(m.mode)) return false
    if (m.game === 'gambar' && !chat) return false
    if (g && g.phase !== 'end' && g.players.some((p) => here(room, p)))
      // two people had the same idea at the same moment: that is one game
      return g.phase === 'lobby' && g.game === m.game && g.mode === m.mode && join(room, s)
    if (Date.now() - (room.lastGame || 0) < 2000) return 'wait'
    room.lastGame = Date.now()
    room.game = {
      id: randomBytes(6).toString('hex'),
      game: m.game,
      mode: m.mode,
      phase: 'lobby', // then play, then end
      step: 0, // counts every new card and reveal: an action for an older one is refused
      round: 0,
      total: 0, // 0: until they stop
      level: 0,
      card: null,
      turn: null,
      picks: new Map(), // token to choice; leaves the server only once revealed
      revealed: false,
      matched: false,
      players: [],
      score: { hit: 0, of: 0 },
      same: [],
      pairs: new Map(),
      cards: 0,
      until: 0, // when the clock ends this part, see tick()
      gallery: [],
    }
    return join(room, s)
  }
  if (!g || m.id !== g.id) return false
  if (m.do === 'join') return join(room, s)
  const me = playerOf(room, s)
  if (!me) return false
  if (m.do === 'quit') return quit(room, s.token)
  const present = g.players.filter((p) => here(room, p))
  if (m.do === 'begin') {
    if (g.phase !== 'lobby' || present.length < 2) return false
    begin(room)
    return true
  }
  if (g.phase !== 'play' || m.step !== g.step) return false
  if (g.game === 'gambar') {
    const mine = g.turn === me
    if (m.do === 'guess') return chat && guess(room, s, me, m.text)
    if (m.do === 'draw') {
      if (!mine || !g.word || g.revealed || g.batches >= limits.batches) return false
      const strokes = batch(g.strokes, m.ops)
      if (!strokes) return false
      g.strokes = strokes
      g.batches++
      return 'ink'
    }
    if (m.do === 'pick') {
      if (!mine || g.word || !Number.isInteger(m.choice) || !Object.hasOwn(g.words, m.choice)) return false
      choose(g, g.words[m.choice])
      return true
    }
    if (m.do !== 'next') return false
    if (g.revealed) g.round >= g.total ? finish(room) : round(room)
    else if (mine && g.word) unveil(room) // enough drawn
    else if (!present.includes(g.turn) && present.length > 1) {
      g.round--
      round(room)
    } else return false
    return true
  }
  if (m.do === 'pick') {
    const max = secret(g) ? g.card.options.length : kinds[g.game].length
    if (!Number.isInteger(m.choice) || m.choice < 0 || m.choice >= max) return false
    if (secret(g)) {
      if (g.revealed || g.picks.has(s.token)) return false
      g.picks.set(s.token, m.choice)
      settle(room)
    } else if (g.game === 'berani') {
      if (g.card || g.turn !== me) return false
      fresh(room, deal(room, kinds.berani[m.choice]))
    } else {
      if (g.level === m.choice) return false
      g.level = m.choice
      fresh(room, deal(room, kinds.cerita[m.choice]))
    }
    return true
  }
  if (m.do === 'skip') {
    // another card for the same person, as often as they like
    if (g.turn !== me || !g.card || g.revealed || g.game === 'cerita') return false
    fresh(room, deal(room, g.card.deck))
    return true
  }
  if (m.do === 'next') {
    const absent = g.turn && !present.includes(g.turn)
    if (secret(g) ? !g.revealed : !g.card) {
      // waiting for somebody who dropped out: the others may go on without them
      if (present.length < 2) return false
      if (secret(g) && !(absent && !g.picks.has(g.turn.token))) {
        if (present.length === g.players.length || !present.every((p) => g.picks.has(p.token))) return false
        reveal(g)
        return true
      }
      if (!absent) return false
      g.round--
    } else if (!secret(g)) g.cards++
    if (g.total && g.round >= g.total) finish(room)
    else round(room)
    return true
  }
  return false
}
// somebody's connection ended. They keep their place, unless they were removed from the room.
export function away(room, s) {
  const p = playerOf(room, s)
  if (p) p.name = s.info.name
  // a reload also looks like this, so nothing starts or is revealed because of it
  if (p && room.banned.has(s.token)) quit(room, s.token)
}
// the clock of the drawing game ran out; rooms.mjs calls this at `until`
export function tick(room) {
  const g = room.game
  if (!g?.until || Date.now() < g.until) return false
  if (g.word) unveil(room)
  else if (!here(room, g.turn) && g.players.some((p) => here(room, p))) {
    g.round--
    round(room)
  } else choose(g, g.words[0]) // also with nobody here: that ends at the reveal, and waits there
  return true
}
// what does not travel with every change: the drawing so far, or all of them at the end
export function drawings(room) {
  const g = room.game
  if (g?.game !== 'gambar') return null
  if (g.phase === 'end') return { id: g.id, gallery: g.gallery }
  return g.word ? { id: g.id, step: g.sheet, sketch: g.strokes } : null
}
// the word goes to the person who draws it, and to the others only when it is out
function sketchView(g, s) {
  const mine = g.turn.token === s.token,
    { uid } = s.info
  return {
    sheet: g.word ? g.sheet : 0,
    ms: g.until && Math.max(0, g.until - Date.now()),
    words: mine && !g.word ? g.words : undefined,
    word: (mine || g.revealed) && g.word ? g.word : undefined,
    // a right or nearly right guess would give it away to those who are still guessing
    said: g.said.map((said) => (mine || g.revealed || said.uid === uid || !said.verdict ? said : { ...said, text: undefined })),
  }
}
// the game as this person may see it: who has answered, but not what
export function view(room, s) {
  const g = room.game
  if (!g) return null
  const { id, game, mode, phase, step, round, total, level, card, revealed, matched, score, cards } = g
  const best = g.players.length > 2 && [...g.pairs].sort((a, b) => b[1] - a[1])[0]
  return {
    id, game, mode, phase, step, round, total, level, card, revealed, matched, score, cards,
    me: s.info.uid,
    mine: g.picks.get(s.token),
    left: g.left,
    ...(game === 'gambar' && phase === 'play' && sketchView(g, s)),
    answer: revealed ? g.answer : undefined,
    turn: g.turn && { uid: g.turn.uid, name: g.turn.name },
    same: phase === 'end' ? g.same.slice(0, 3) : undefined,
    best:
      phase === 'end' && best
        ? { who: g.players.filter((p) => best[0].includes(p.token)).map((p) => p.uid), hit: best[1] }
        : undefined,
    players: g.players.map((p) => ({
      uid: p.uid,
      name: [...room.members].find((c) => c.token === p.token)?.info.name || p.name,
      away: !here(room, p),
      done: g.picks.has(p.token),
      pick: revealed ? g.picks.get(p.token) : undefined,
      right: p.right,
      of: p.of,
    })),
  }
}
