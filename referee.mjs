// "Main bareng": the rules of the small games, one per room. Used by rooms.mjs on both servers.
// Nothing here is stored. The questions stay on the server and go out as text, so a page and a
// server of different ages never disagree about them.
import { randomBytes } from 'node:crypto'
import { decks } from './questions.js'

// the decks each game draws from
const kinds = {
  pilih: ['pilih'],
  kenal: ['kenal'],
  berani: ['jujur', 'tantangan'], // the person whose turn it is chooses
  cerita: ['ringan', 'hangat', 'dalam'], // from light to deep, anybody chooses
}
export const modes = ['pasangan', 'teman']
const rounds = (players) => ({ 3: 9, 4: 8 })[players] || 10 // everybody gets as many turns

const here = (room, p) => [...room.members].some((c) => c.token === p.token)
const playerOf = (room, s) => room.game?.players.find((p) => p.token === s.token)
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
  // in truth or dare the person whose turn it is chooses the deck first
  fresh(room, g.game === 'berani' ? null : deal(room, kinds[g.game][g.level]))
}
function finish(room) {
  const g = room.game
  if (secret(g) ? g.score.of : g.cards) g.phase = 'end'
  else room.game = null // nothing was played: no result to show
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
}
function begin(room) {
  const g = room.game
  g.phase = 'play'
  if (secret(g)) g.total = rounds(g.game === 'kenal' ? g.players.length : 0)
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
export function play(room, s, m) {
  const g = room.game
  if (m.do === 'start') {
    if (typeof m.game !== 'string' || !Object.hasOwn(kinds, m.game) || !modes.includes(m.mode)) return false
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
