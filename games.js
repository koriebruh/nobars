// "Main bareng", the panel. The server keeps the game (referee.mjs) and sends it whole after every
// change; this only draws what it says. Everything from the server goes in as text, never as markup.
import { createPad, paint } from './sketchpad'
import { sheet, colors, widths } from './sketch'

const about = {
  pilih: { title: 'This or That', art: 'game-pilih', text: 'Jangan bilang dulu. Pilihan kita sama nggak, ya?' },
  kenal: { title: 'Seberapa kenal kamu', art: 'game-kenal', text: 'Aku jawab, kamu tebak. Terus gantian.' },
  berani: { title: 'Truth or Dare', art: 'game-berani', text: 'Jujur atau tantangan? Mau ganti kartu juga boleh.' },
  cerita: { title: 'Deep talk', art: 'game-cerita', text: 'Satu kartu, gantian cerita. Mau mulai dari yang receh?' },
  gambar: { title: 'Tebak gambar', art: 'game-gambar', text: 'Aku gambar, kamu tebak. Cuma punya 75 detik!' },
}
const modeNames = { pasangan: 'Pasangan', teman: 'Teman' }
// where the panel takes the place of the chat; the same words as in games.css
const small = matchMedia('(max-width: 850px) and (orientation: portrait), (max-width: 639px), (max-height: 500px) and (orientation: landscape)')
const signs = {
  jujur: '<path fill="#ff8fb1" d="M12 20.5Q2.5 14 2.5 8.6 2.8 4 7 4 10.3 4 12 7.2 13.7 4 17 4 21.2 4 21.5 8.6 21.5 14 12 20.5Z"/>',
  tantangan: '<path fill="#ffca63" d="M13.5 2 5 13.5Q4.5 14.5 5.7 14.5H10.5L8.8 21.5Q9 22.8 10 21.8L19 10.5Q19.6 9.3 18.3 9.3H13.5L14.8 3Q14.8 1.2 13.5 2Z"/>',
  undo: '<path fill="none" stroke-width="2.8" d="M9 4 4 9 9 14M4.5 9H14Q20 9 20 14.5 20 20 14 20H9"/>',
}
function sign(name) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  for (const [key, value] of Object.entries({ viewBox: '0 0 24 24', class: 'gameSign', stroke: 'currentColor', 'stroke-width': 1.9, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'aria-hidden': true })) node.setAttribute(key, value)
  node.innerHTML = signs[name] // from the list above
  return node
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [name, value] of Object.entries(props))
    if (name in node && name !== 'role') node[name] = value
    else if (value !== undefined) node.setAttribute(name, value)
  node.append(...children.flat().filter((c) => c || c === 0))
  return node
}

// `lacks` says what this server does not have, or its admin switched off
export function createGames({ send, icon, notify, myName, people, lacks, chat }) {
  const root = document.querySelector('#games'),
    news = document.querySelector('#gameNews'),
    dock = document.querySelector('#gameOpen'),
    main = document.querySelector('main')
  let g = null, // the game as the server last sent it
    open = false,
    mode = '',
    declined = '',
    quitted = '', // the game this person ended: not a friend's doing
    closed = '', // the finished game whose result was put away
    drawn = '', // what was on screen, so that only something new is animated
    timer,
    seen = {}, // the game and step on screen: what a click is about, even if news came in since
    chatWas = null, // on a phone: whether the chat was open before the game took its place
    gallery = null // the drawings of the game that ended

  const live = () => g && g.phase !== 'end' && g.players.some((p) => !p.away)
  const playing = () => g?.players.some((p) => p.uid === g.me)
  const nameOf = (p) => (p.uid === g.me ? 'Kamu' : people().find((q) => q.uid === p.uid)?.name || p.name)
  const names = (list) => new Intl.ListFormat('id', { type: 'conjunction' }).format([...list].sort((a, b) => (b.uid === g.me) - (a.uid === g.me)).map(nameOf))
  const say = (text) => {
    if (news.textContent !== text) news.textContent = text
  }

  function ask(what, extra) {
    clearTimeout(timer)
    if (!send({ type: 'game', do: what, ...seen, ...extra })) return void notify('Menunggu koneksi…')
    // the server answers every message, also one that changes nothing
    timer = setTimeout(() => notify('Server belum menjawab. Coba tekan lagi.'), 6000)
    return true
  }
  // `key` finds the same button again after a redraw, so that the keyboard does not lose its place
  const button = (key, className, onclick, ...children) =>
    el('button', { type: 'button', className, onclick, 'data-key': key }, ...children)
  const art = (name) => el('img', { src: `home/${name.includes('-') ? name : 'deco-' + name}.webp`, alt: '', width: 256, height: 256 })
  const nextButton = (text = 'Lanjut') => button('next', 'primary', () => ask('next'), text)

  // The camera tiles show the same two faces: the cat is always yourself. The ring tells friends apart.
  const rings = ['#8d6dff', '#ff7fae', '#f2a324', '#2fb98a', '#4aa3f5']
  function face(p, className = '') {
    const node = el('span', { className: 'gameFace ' + className }, el('img', { src: `avatar-${p.uid === g.me ? 1 : 2}.webp`, alt: '' }))
    node.style.setProperty('--ring', rings[Math.max(0, g.players.findIndex((q) => q.uid === p.uid)) % rings.length])
    return node
  }
  const person = (p, ...more) => [face(p), el('span', { className: 'gameName' }, nameOf(p)), ...more]
  // who is in, and who has answered: their card lies on the table, face down
  function seats() {
    return el(
      'ul',
      { className: 'gameSeats' },
      g.players.map((p) =>
        el(
          'li',
          { className: p.away ? 'away' : p.done ? 'done' : '' },
          person(p, p.away && ' · terputus', secret() && el('i', { className: 'gameMini', role: 'img', ariaLabel: p.done ? 'sudah menjawab' : 'belum menjawab' })),
        ),
      ),
    )
  }
  const secret = () => g.phase === 'play' && (g.game === 'pilih' || g.game === 'kenal')
  // long questions are easier to read in the plain font
  const asking = (text) => el('p', { className: 'gameAsk' + (text.length > 55 ? ' long' : '') }, text)
  function waiting() {
    const gone = g.players.filter((p) => p.away)
    const others = g.players.filter((p) => !p.away)
    const row = []
    if (gone.length && !g.revealed) {
      row.push(el('p', {}, names(gone) + ' terputus. Kita tunggu bentar, ya.'))
      const stuck = gone.some((p) => p.uid === g.turn?.uid && !p.done)
      if (others.length > 1 && (stuck || others.every((p) => p.done))) row.push(button('next', 'secondary', () => ask('next'), 'Lanjut dulu'))
    }
    return row
  }

  // --- Tebak gambar. While somebody draws or types, only the lines that change are replaced (refresh).
  const pad = createPad({
    send: (step, ops) => send({ type: 'game', do: 'draw', id: g?.id, step, ops }),
    full: () => notify('Kertasnya penuh. Hapus dikit dulu, ya.'),
  })
  const feed = el('ol', { className: 'gameFeed', role: 'log', ariaLabel: 'Tebakan' }),
    status = el('div', { className: 'gameActions' }),
    clock = el('span', { className: 'gameChip gameClock', role: 'timer' }),
    guess = el('input', { maxLength: 40, autocomplete: 'off', enterKeyHint: 'send', placeholder: 'Tebak di sini…', ariaLabel: 'Tebakanmu', 'data-key': 'guess' }),
    guessing = el('form', { className: 'gameGuess' }, guess, el('button', { className: 'primary', ariaLabel: 'Kirim tebakan' }, icon('sendHorizontal')))
  let heard = 0, // the last guess shown
    until = 0,
    ticking,
    tried = '' // the guess on its way
  guessing.onsubmit = (e) => {
    e.preventDefault()
    const text = guess.value.trim()
    if (!text) return
    if (lacks('chat')) return notify('Admin matiin chat, jadi belum bisa nebak.')
    if (!ask('guess', { text })) return
    guess.value = ''
    tried = text
  }
  function tickClock() {
    const left = Math.max(0, Math.ceil((until - performance.now()) / 1000))
    clock.textContent = left + ' dtk'
    clock.style.setProperty('--left', Math.min(1, left / (g?.sheet ? 75 : 20)))
    clock.classList.toggle('soon', left <= 15 && !!g?.sheet)
    clock.classList.toggle('late', left <= 5)
  }
  function tools() {
    const row = el('div', { className: 'gameTools', role: 'group', ariaLabel: 'Alat gambar' })
    const mark = () => {
      for (const b of row.children) if (b.dataset.kind) b.setAttribute('aria-pressed', pad.tool[b.dataset.kind] === +b.dataset.n)
    }
    const choose = (kind, n, name, dot) => {
      const b = button(kind + n, 'gameTool ' + kind, () => ((pad.tool[kind] = n), mark()), dot)
      b.title = name
      b.dataset.kind = kind
      b.dataset.n = n
      return b
    }
    const swatch = (color, size) => {
      const dot = el('i')
      dot.style.cssText = `background:${color};width:${size}px;height:${size}px`
      return dot
    }
    const act = (key, name, sign, run) => {
      const b = button(key, 'gameTool', run, sign)
      b.title = name
      return b
    }
    row.append(
      ...colors.slice(0, -1).map(([name, color], n) => choose('color', n, name, swatch(color, 24))),
      ...widths.map(([name], n) => choose('width', n, name, swatch('currentColor', 7 + 6 * n))),
      choose('color', colors.length - 1, colors.at(-1)[0], eraser()),
      act('undo', 'Batalkan goresan terakhir', sign('undo'), pad.tool.undo),
      act('wipe', 'Bersihkan kertas', icon('x'), pad.tool.wipe),
    )
    mark()
    return row
  }
  const eraser = () => el('b', { className: 'gameEraser' })
  const drawer = () => nameOf(g.turn)
  const drawing = () => g?.game === 'gambar' && g.phase === 'play' && g.sheet > 0
  function refresh() {
    for (const said of g.said) {
      if (said.n <= heard) continue
      heard = said.n
      const own = said.uid === g.me,
        who = own ? 'Kamu' : people().find((p) => p.uid === said.uid)?.name || said.name
      const verdict = { right: 'bener! 🎉', close: 'hampir!' }[said.verdict]
      feed.append(el('li', { className: said.verdict }, el('b', {}, who), ' ', said.text, said.text && verdict && ' · ', verdict))
    }
    while (feed.children.length > 30) feed.firstChild.remove()
    feed.scrollTop = feed.scrollHeight
    const got = g.mine !== undefined
    guessing.hidden = myTurn() || got || g.revealed
    guess.disabled = lacks('chat')
    guess.placeholder = lacks('chat') ? 'Chat dimatikan' : 'Tebak di sini…'
    // a button is held down right now: the lines around it wait, see render()
    if (pressing && status.childElementCount) return void (late = true)
    const winners = g.players.filter((p) => p.done && p.uid !== g.turn.uid)
    status.replaceChildren(
      ...[
        g.revealed
          ? el('p', { className: 'verdict' }, winners.length ? `${names(winners)} nebaknya bener! 💜` : 'Nggak ada yang nebak bener!')
          : got && el('p', { className: 'verdict' }, 'Kamu bener! 🎉'),
        waiting(),
        g.revealed && nextButton(g.round === g.total ? 'Lihat galeri' : 'Lanjut'),
        !g.revealed && myTurn() && button('next', 'secondary', () => ask('next'), 'Buka jawabannya'),
      ]
        .flat()
        .filter(Boolean),
    )
  }
  function sketch() {
    if (!g.sheet)
      return [
        !myTurn() && face(g.turn, 'big'),
        asking(myTurn() ? 'Mau gambar yang mana?' : `${drawer()} lagi milih kata…`),
        myTurn() &&
          el('div', { className: 'gameOptions three', role: 'group', ariaLabel: 'Pilihan kata' }, g.words.map((word, choice) => button('pick-' + choice, 'gameOption', () => ask('pick', { choice }), word))),
        el('div', { className: 'gameActions' }, !myTurn() && el('p', {}, 'Siap nebak?'), waiting()),
      ]
    heard = 0
    feed.replaceChildren()
    pad.board.setAttribute('aria-label', myTurn() ? 'Kertas gambarmu' : 'Gambar dari ' + drawer())
    refresh()
    return el(
      'div',
      { className: 'gameSketch ' + (g.revealed ? 'shown' : myTurn() ? 'drawing' : 'guessing') },
      pad.board,
      !g.revealed && myTurn() && tools(),
      feed,
      guessing,
      status,
    )
  }
  // beside the title, so that the sheet gets the height
  const task = () => el('p', { className: 'gameAsk' }, g.revealed ? 'Jawabannya: ' + g.word : myTurn() ? 'Gambar: ' + g.word : `${drawer()} lagi gambar apa?`)
  const canvasOf = ({ strokes }) => {
    const canvas = el('canvas', { width: sheet.width, height: sheet.height, role: 'img' })
    paint(canvas.getContext('2d'), strokes)
    return canvas
  }
  async function saveGallery() {
    const list = gallery.list,
      columns = list.length > 1 ? 2 : 1,
      wide = columns === 2 ? 480 : 700,
      high = wide * 0.75,
      row = high + 90
    const canvas = el('canvas', { width: 1080, height: 330 + Math.ceil(list.length / columns) * row })
    const ctx = await background(canvas)
    line(ctx, about.gambar.title, 150, '54px CherryBomb', '#7152fc')
    line(ctx, headline(), 215, '44px CherryBomb', '#e8457c')
    for (const [i, one] of list.entries()) {
      // an odd last one stands in the middle
      const alone = columns === 1 || (i === list.length - 1 && i % 2 === 0)
      const x = alone ? (1080 - wide) / 2 : i % 2 ? 550 : 50,
        y = 250 + Math.floor(i / columns) * row
      ctx.save()
      ctx.beginPath()
      ctx.roundRect(x, y, wide, high, 24)
      ctx.clip()
      ctx.drawImage(canvasOf(one), x, y, wide, high)
      ctx.restore()
      line(ctx, `${one.word} · ${artist(one, true)}`, y + high + 42, '700 30px Grandstander', '#31194e', wide, x + wide / 2)
    }
    line(ctx, "Nobar's", canvas.height - 75, '44px CherryBomb', '#7152fc')
    return canvas
  }
  const artist = ({ uid, name }, own) => (uid === g.me ? (own ? myName() : 'kamu') : people().find((p) => p.uid === uid)?.name || name)
  function exhibition() {
    const list = gallery?.id === g.id ? gallery.list : []
    return [
      el(
        'div',
        { className: 'gameResult' },
        el('p', { className: 'gameScore' }, headline()),
        scores(),
        el('div', { className: 'gameActions' }, list.length > 0 && button('save', 'primary', async () => save(await saveGallery(), 'gambar'), 'Simpan gambar'), again(!list.length), other()),
      ),
      list.length > 0 &&
        el(
          'ul',
          { className: 'gameGallery', tabIndex: 0, ariaLabel: 'Galeri gambar' },
          list.map((one) => {
            const canvas = canvasOf(one)
            canvas.setAttribute('aria-label', one.word)
            return el('li', {}, canvas, el('strong', {}, one.word), el('span', {}, 'oleh ' + artist(one)))
          }),
        ),
    ]
  }

  function menu() {
    mode ||= people().length > 1 ? 'teman' : 'pasangan'
    const pick = Object.entries(modeNames).map(([key, text]) => {
      const b = button('mode-' + key, '', () => ((mode = key), render()), text)
      b.setAttribute('aria-pressed', mode === key)
      return b
    })
    return [
      el('div', { className: 'gameModes', role: 'group', ariaLabel: 'Main sebagai' }, pick),
      el(
        'div',
        { className: 'gameList' },
        Object.entries(about)
          .filter(([key]) => key !== 'gambar' || !lacks('drawing'))
          .map(([key, { title, art: picture, text }]) => {
            const shut = key === 'gambar' && lacks('chat')
            const start = () => (shut ? notify('Tebak gambar perlu chat. Admin lagi matiin chat.') : ask('start', { game: key, mode }))
            const b = button('start-' + key, 'gameCard', start, art(picture), el('strong', {}, title), el('span', {}, shut ? 'Perlu chat. Admin lagi matiin chat.' : text))
            if (shut) b.setAttribute('aria-disabled', 'true')
            return b
          }),
      ),
      !people().length && el('p', {}, 'Masih sendirian. Ajak teman dulu, mainnya minimal berdua.'),
    ]
  }
  const invitation = () =>
    `${names(g.players.filter((p) => !p.away))} ${g.phase === 'lobby' ? 'ngajak kamu' : 'lagi'} main ${about[g.game].title}`
  function invite() {
    return [
      art(about[g.game].art),
      el('p', {}, el('strong', {}, invitation()), el('span', { className: 'gameHow' }, ' mode ' + modeNames[g.mode])),
      button('join', 'primary', () => ((open = true), ask('join'), render()), 'Ikut main'),
      !open && button('later', 'secondary', () => ((declined = g.id), render()), 'Nanti dulu'),
    ]
  }
  function lobby() {
    const ready = g.players.filter((p) => !p.away).length > 1
    return [
      art(about[g.game].art),
      asking(ready ? 'Mulai sekarang, yuk?' : people().length ? 'Udah diajak. Nunggu yang mau ikut…' : 'Ajak teman ke sini. Begitu masuk, dia langsung diajak main.'),
      seats(),
      el('div', { className: 'gameActions' }, ready && button('begin', 'primary', () => ask('begin'), 'Mulai sekarang')),
    ]
  }

  function options() {
    const settled = g.mine !== undefined || g.revealed
    return el(
      'div',
      { className: 'gameOptions ' + (g.game === 'kenal' ? 'four' : 'pair'), role: 'group', ariaLabel: 'Pilihan' },
      g.card.options.map((text, choice) => {
        const pickers = g.players.filter((p) => p.pick === choice)
        const [, emoji, label] = text.match(/^(\p{Extended_Pictographic}\S*)\s+(.+)$/u) || [, '', text]
        const b = button(
          'pick-' + choice,
          'gameOption',
          () => !settled && ask('pick', { choice }),
          emoji && el('span', { className: 'gameEmoji' }, emoji, ' '),
          el('span', {}, label),
          // the place is kept, so that nothing moves when the answers come out
          el('span', { className: 'gameSlot' }, pickers.map((p) => el('span', { className: 'gameWho' }, person(p)))),
        )
        b.setAttribute('aria-pressed', g.mine === choice)
        if (settled) b.setAttribute('aria-disabled', 'true')
        if (g.revealed) b.classList.add((g.game === 'kenal' ? choice === g.answer : g.matched && pickers.length) ? 'hit' : pickers.length ? 'taken' : 'rest')
        return b
      }),
    )
  }
  const verdicts = {
    pilih: () => (g.matched ? 'Sama! 💜' : g.players.length > 2 ? 'Nggak semuanya sama!' : 'Oh, kamu pilih yang itu?'),
    kenal() {
      const right = g.players.filter((p) => p.uid !== g.turn.uid && p.pick !== undefined && p.pick === g.answer)
      return right.length ? `${names(right)} bener! Kok tahu? 💜` : 'Nggak ada yang kena!'
    },
  }
  // the server's text with the person it is about filled in
  const aboutTurn = () => g.card.text.replace('{}', () => turnName()) // a function: a name may hold $&
  const myTurn = () => g.turn?.uid === g.me
  const question = () => (g.game === 'pilih' ? 'Kamu pilih mana?' : aboutTurn())
  const hint = () =>
    g.game === 'pilih' ? 'Jangan bocorin dulu. Kita buka bareng.' : myTurn() ? 'Jawab jujur, ya. Yang lain lagi nebak jawabanmu.' : `Kalau ${nameOf(g.turn)} pilih yang mana, ya?`
  function secretRound() {
    const done = g.mine !== undefined
    const left = g.players.filter((p) => !p.done && !p.away && p.uid !== g.me)
    const status = g.revealed ? verdicts[g.game]() : done ? (left.length ? `Tinggal ${names(left)}…` : 'Bentar…') : hint()
    return [
      g.game === 'kenal' ? el('div', { className: 'gamePaper gameAbout' }, face(g.turn, 'big'), asking(question())) : asking(question()),
      options(),
      !g.revealed && seats(),
      el('div', { className: 'gameActions' }, el('p', { className: g.revealed ? 'verdict' : '' }, status), waiting(), g.game === 'kenal' && myTurn() && !g.revealed && button('skip', 'secondary', () => ask('skip'), 'Ganti pertanyaan'), g.revealed && nextButton(g.round === g.total ? 'Lihat hasil' : 'Lanjut')),
    ]
  }

  const turnName = () => (myTurn() ? 'kamu' : nameOf(g.turn))
  function dare() {
    const heading = el('p', { className: 'gameAsk gameTurn' }, face(g.turn), `Giliran ${turnName()}`)
    if (!g.card)
      return [
        heading,
        myTurn()
          ? el(
              'div',
              { className: 'gameOptions pair', role: 'group', ariaLabel: 'Jujur atau tantangan' },
              ['Jujur', 'Tantangan'].map((text, choice) => button('pick-' + choice, 'gameOption gameDeck ' + text.toLowerCase(), () => ask('pick', { choice }), sign(text.toLowerCase()), el('span', {}, text))),
            )
          : el('div', { className: 'gameFan', ariaHidden: 'true' }, el('i', { className: 'jujur' }, sign('jujur')), el('i', { className: 'tantangan' }, sign('tantangan'))),
        el('div', { className: 'gameActions' }, el('p', {}, myTurn() ? 'Berani pilih yang mana?' : 'Bakal pilih yang mana, ya?'), waiting()),
      ]
    const jujur = g.card.deck === 'jujur'
    return [
      heading,
      paper(g.card.text, sign(jujur ? 'jujur' : 'tantangan'), jujur ? 'Jujur' : 'Tantangan'),
      el(
        'div',
        { className: 'gameActions' },
        waiting(),
        // the others can move on as well, should this person be stuck
        button('next', myTurn() ? 'primary' : 'secondary', () => ask('next'), myTurn() ? 'Udah, lanjut' : 'Giliran berikutnya'),
        myTurn() && button('skip', 'secondary', () => ask('skip'), 'Ganti kartu'),
      ),
    ]
  }
  const paper = (text, ...label) => el('div', { className: 'gamePaper drawn ' + g.card.deck }, label.length > 0 && el('small', {}, label), el('p', {}, text))
  const levels = ['Ringan', 'Hangat', 'Dalam']
  function talk() {
    return [
      el(
        'div',
        { className: 'gameModes', role: 'group', ariaLabel: 'Tingkat' },
        levels.map((text, choice) => {
          const b = button('pick-' + choice, '', () => g.level !== choice && ask('pick', { choice }), text)
          b.setAttribute('aria-pressed', g.level === choice)
          return b
        }),
      ),
      paper(g.card.text),
      el(
        'div',
        { className: 'gameActions' },
        el('p', {}, `Giliran ${turnName()} dulu, terus gantian. Boleh lewat.`),
        nextButton('Kartu berikutnya'),
      ),
    ]
  }

  const share = () => (g.score.of ? g.score.hit / g.score.of : 0)
  const headline = () => `${g.score.hit}/${g.score.of} ` + { pilih: 'jawaban sama', kenal: 'tebakan bener', gambar: 'gambar ketebak' }[g.game]
  const scores = () => el('ul', { className: 'gameSeats' }, g.players.filter((p) => p.of).map((p) => el('li', {}, person(p, el('strong', {}, ` ${p.right}/${p.of}`)))))
  const comment = () =>
    g.game === 'kenal'
      ? share() >= 0.8 ? 'Hafal banget, ya?' : share() >= 0.5 ? 'Yang meleset tadi gara-gara apa?' : 'Kayaknya perlu kenalan lagi.'
    : share() >= 0.8 ? 'Siapa yang nyontek, nih?' : share() >= 0.5 ? 'Tadi bedanya di mana aja, sih?' : 'Untung nggak lagi milih tempat makan.'
  // the picture is drawn on this device from the text of the result, and goes nowhere by itself
  function line(ctx, text, y, font, color, max = 860, x = 540) {
    ctx.font = font
    ctx.fillStyle = color
    ctx.fillText(text, x, y, max)
  }
  async function background(canvas) {
    const ctx = canvas.getContext('2d'),
      { width: w, height: h } = canvas
    await Promise.all([document.fonts.load('80px CherryBomb'), document.fonts.load('700 40px Grandstander')])
    const sky = ctx.createLinearGradient(0, 0, w, h)
    sky.addColorStop(0, '#efe6ff')
    sky.addColorStop(1, '#ffd6e6')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#ffffffb8'
    ctx.beginPath()
    const edge = canvas.height === 1350 ? 60 : 25
    ctx.roundRect(edge, edge, w - 2 * edge, h - 2 * edge, 70)
    ctx.fill()
    ctx.textAlign = 'center'
    return ctx
  }
  async function drawCard(canvas) {
    const hero = new Image()
    hero.src = 'home/hero.webp'
    const [ctx] = await Promise.all([background(canvas), hero.decode().catch(() => {})])
    // the answers they shared get a line each, and the rest moves up for them
    const same = g.same || [],
      wide = same.length ? 640 : 740,
      down = same.length ? 0 : 75
    line(ctx, about[g.game].title, 165 + down / 3, '54px CherryBomb', '#7152fc')
    if (hero.naturalWidth) ctx.drawImage(hero, (1080 - wide) / 2, 200 + down / 3, wide, (wide * hero.naturalHeight) / hero.naturalWidth)
    line(ctx, 'Skor kita', 705 + 1.6 * down, '58px CherryBomb', '#31194e')
    line(ctx, headline(), 815 + 1.8 * down, '112px CherryBomb', '#e8457c')
    line(ctx, comment(), 875 + 1.8 * down, '600 36px Grandstander', '#5b4778')
    line(ctx, g.players.map((p) => (p.uid === g.me ? myName() : nameOf(p))).join(' & '), 945 + 1.8 * down, '700 46px Grandstander', '#31194e')
    if (same.length) line(ctx, 'Sama-sama pilih:', 1015, '700 32px Grandstander', '#7152fc')
    for (const [i, text] of same.entries()) line(ctx, text, 1064 + 48 * i, '600 36px Grandstander', '#31194e')
    line(ctx, "Nobar's", 1255, '44px CherryBomb', '#7152fc')
  }
  function goodbye() {
    return [
      art(about[g.game].art),
      el(
        'div',
        { className: 'gameResult' },
        el('p', { className: 'gameScore' }, g.game === 'berani' ? 'Tadi siapa yang deg-degan?' : 'Udah segini aja dulu, ya?'),
        el('p', {}, `Kita udah buka ${g.cards} kartu.`),
        el('div', { className: 'gameActions' }, again(true), other()),
      ),
    ]
  }
  const again = (first) => {
    const { game, mode } = g
    return button('again', first ? 'primary' : 'secondary', () => ask('start', { game, mode }), 'Main lagi')
  }
  const other = () => button('other', 'secondary', () => ((closed = g.id), render()), 'Game lain')
  function save(canvas, game) {
    canvas.toBlob((blob) => {
      if (!blob) return notify('Gambar gagal disimpan.')
      const link = el('a', { href: URL.createObjectURL(blob), download: `nobars-${game}-${Date.now()}.png` })
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 10000)
    }, 'image/png')
  }
  function result() {
    if (g.game === 'gambar') return exhibition()
    if (!g.score.of) return goodbye()
    const canvas = el('canvas', { width: 1080, height: 1350, role: 'img', 'aria-label': `Skor kita: ${headline()}` })
    drawCard(canvas)
    const best = g.best && g.players.filter((p) => g.best.who.includes(p.uid))
    const { game } = g
    return [
      canvas,
      el(
        'div',
        { className: 'gameResult' },
        el('p', { className: 'gameScore' }, 'Skor kita: ' + headline()),
        el('p', {}, comment()),
        g.game === 'kenal' && scores(),
        best?.length === 2 && el('p', {}, `Paling sering sama: ${names(best)} (${g.best.hit} kali)`),
        el(
          'div',
          { className: 'gameActions' },
          button('save', 'primary', () => save(canvas, game), 'Simpan gambar'),
          again(),
          other(),
        ),
      ),
    ]
  }

  // what a screen reader is told when something changed
  function headlineNews() {
    if (!live()) return g?.phase === 'end' && playing() && closed !== g.id ? 'Udah selesai!' + (g.score.of ? ' Skor kita: ' + headline() : '') : ''
    if (!playing()) return declined === g.id ? '' : invitation() + '. Mau ikut? Buka Main bareng.'
    if (g.phase === 'lobby') return 'Nunggu teman ikut…'
    if (g.game === 'berani') return `Giliran ${turnName()}. ` + (g.card?.text || (myTurn() ? 'Mau jujur atau tantangan?' : ''))
    if (g.game === 'gambar') {
      if (g.revealed) return `Jawabannya ${g.word}.`
      if (!g.sheet) return myTurn() ? `Giliran kamu gambar. Pilih ${g.words.join(' atau ')}.` : `Giliran ${turnName()} gambar.`
      return g.mine ? 'Kamu bener!' : myTurn() ? `Gambar ${g.word}.` : `${drawer()} udah mulai gambar. Coba tebak!`
    }
    if (g.game === 'cerita') return `Tingkat ${levels[g.level]}. ${g.card.text}`
    if (g.revealed) return verdicts[g.game]() + ' ' + g.players.filter((p) => p.pick !== undefined).map((p) => `${nameOf(p)}: ${g.card.options[p.pick]}`).join('. ')
    if (g.mine !== undefined) return 'Jawabanmu udah masuk.'
    return `Ronde ${g.round}. ${question()} ${g.card.options.join(' atau ')}`
  }

  // whether the game stands still until this person does something
  function needed() {
    if (g.phase !== 'play' || g.game === 'cerita') return false
    if (g.game === 'gambar') return !g.revealed && (myTurn() || (g.sheet > 0 && g.mine === undefined))
    return g.game === 'berani' ? myTurn() : !g.revealed && g.mine === undefined
  }

  // a button replaced between press and release would swallow the click: a friend's answer waits for it
  let pressing = false,
    late = false
  root.addEventListener('pointerdown', (e) => (pressing = e.button === 0 && e.target !== pad.board)) // a context menu may never report the release
  for (const type of ['pointerup', 'pointercancel'])
    addEventListener(type, () => {
      if (!pressing) return
      // after the click, which on a touch screen comes a moment after the release
      setTimeout(() => {
        pressing = false
        if (late) render()
      }, 60)
    })

  const looks = () => [open, g?.id, g?.phase, g?.step, g?.revealed, playing()].join()
  let sketched = '' // the drawing on screen
  function render() {
    // nothing but lines around the drawing: the sheet under the hand and the guess being typed stay
    if (drawing() && looks() === sketched) {
      say(headlineNews())
      return refresh()
    }
    late = pressing
    if (late) return
    sketched = ''
    seen = { id: g?.id, step: g?.step }
    const result_ = g?.phase === 'end' && playing() && closed !== g.id
    const invited = live() && !playing()
    const slim = !open && invited && declined !== g.id
    const held = root.contains(document.activeElement) && (document.activeElement.dataset.key || 'title')
    // an invitation is a strip above the dock; the open panel belongs to the room
    if (open !== (root.parentElement === main)) open ? main.append(root) : main.after(root)
    root.hidden = !open && !slim
    tabs.hidden = !open
    arrange()
    root.classList.toggle('slim', slim)
    document.body.classList.toggle('gaming', open)
    dock.classList.toggle('active', open)
    dock.setAttribute('aria-expanded', open)
    // put away, but somebody is waiting for this person
    const myMove = live() && (playing() ? needed() : true)
    dock.classList.toggle('unread', !open && !slim && !!myMove)
    gameTab.classList.toggle('unread', !!myMove)
    say(headlineNews())
    root.dataset.game = (live() || g?.phase === 'end') && closed !== g.id ? g.game : ''
    if (root.hidden) return root.replaceChildren()
    const now = [open, slim, g?.id, g?.phase, g?.step, g?.revealed, result_, invited].join()
    root.classList.toggle('fresh', now !== drawn)
    drawn = now
    if (slim) root.replaceChildren(...invite().filter(Boolean))
    else {
      const inGame = (live() || g?.phase === 'play') && playing()
      const shown = inGame || result_ ? g : null
      const body = invited ? invite() : !shown ? menu() : result_ ? result() : g.phase === 'lobby' ? lobby() : (({ berani: dare, cerita: talk, gambar: sketch })[g.game] || secretRound)()
      const kind = invited ? 'invited' : !shown ? 'menu' : result_ ? 'result' : g.phase === 'lobby' ? 'lobby' : g.game
      const minimise = button('minimise', 'gameMin', close, el('span', {}, 'Kecilkan'), icon('chevronUp'))
      minimise.title = 'Kecilkan'
      const task_ = inGame && drawing() && task()
      root.replaceChildren(
        el(
          'div',
          { className: 'gameHead' + (task_ ? ' busy' : '') },
          shown && art(about[g.game].art),
          el('h2', { tabIndex: -1, 'data-key': 'title' }, shown ? about[g.game].title : 'Main bareng'),
          shown && el('span', { className: 'gameChip gameMode' }, modeNames[g.mode]),
          inGame && g.total > 0 && el('span', { className: 'gameChip' }, `${g.round}/${g.total}`),
          task_ || el('div', { className: 'push' }),
          inGame && until > 0 && clock,
          inGame && button('quit', 'secondary', () => ask('quit') && (quitted = g.id), g.phase === 'lobby' ? 'Batal' : 'Udahan'),
          minimise,
        ),
        ...(inGame && g.total > 0 ? [track()] : []),
        el('div', { className: 'gameBody ' + kind }, body),
      )
      if (inGame && drawing()) sketched = looks()
    }
    if (held) (root.querySelector(`[data-key="${held}"]`) || root.querySelector('h2, button'))?.focus()
  }

  const track = () => el('div', { className: 'gameTrack', ariaHidden: 'true' }, Array.from({ length: g.total }, (_, n) => el('i', { className: n + 1 < g.round ? 'past' : n + 1 === g.round ? 'now' : '' })))

  // On a phone the game and the chat share one place. A closed chat is what makes room for the game,
  // so the unread mark and the chat's own buttons work as they always do.
  const chatShown = () => !document.body.classList.contains('closed')
  const tab = (text, onclick, sign) => el('button', { type: 'button', onclick }, icon(sign), text)
  const gameTab = tab('Game', () => chat(false), 'dice'),
    chatTab = tab('Chat', () => chat(true), 'messageSquare')
  const tabs = el('div', { id: 'gameTabs', role: 'group', ariaLabel: 'Game atau chat', hidden: true }, gameTab, chatTab)
  main.append(tabs)
  chatTab.className = 'chat'
  const mark = () => {
    gameTab.setAttribute('aria-pressed', !chatShown())
    chatTab.setAttribute('aria-pressed', chatShown())
  }
  new MutationObserver(mark).observe(document.body, { attributeFilter: ['class'] })
  mark()
  function arrange() {
    const shared = open && small.matches
    if (shared === (chatWas !== null)) return
    if (shared) {
      chatWas = chatShown()
      chat(false)
    } else {
      const was = chatWas
      chatWas = null
      if (was) chat(true)
    }
  }
  small.addEventListener('change', arrange)
  // what a phone's dock does not need during a game waits behind one button
  const more = el('button', { type: 'button', id: 'dockMore', title: 'Tombol lain', ariaExpanded: 'false' }, icon('more'))
  more.onclick = () => more.setAttribute('aria-expanded', document.body.classList.toggle('dockAll'))
  dock.after(more)

  function close() {
    const inside = root.contains(document.activeElement)
    open = false
    render()
    if (inside) dock.focus()
  }
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && open) close()
  })

  return {
    toggle() {
      if (open && small.matches && chatShown()) return chat(false)
      if (open) return close()
      open = true
      render()
      root.querySelector('h2').focus()
    },
    close() {
      clearTimeout(timer)
      clearInterval(ticking)
      g = null
      close()
    },
    // the admin switched something on or off
    features: () => render(),
    // a new connection: the server sends the game again if there still is one
    reset() {
      clearTimeout(timer)
      clearInterval(ticking)
      g = null
      render()
    },
    receive(m) {
      if (m.ink) {
        if (m.step !== pad.step) pad.open(m.step)
        return pad.receive(m.ink)
      }
      if (m.sketch) return pad.open(m.step, m.sketch)
      if (m.gallery) return void (gallery = { id: m.id, list: m.gallery })
      clearTimeout(timer)
      if (m.wait) {
        guess.value ||= tried
        return notify('Tunggu bentar, terus coba lagi.')
      }
      tried = ''
      const before = g,
        wasPlaying = playing()
      g = m.play && Object.hasOwn(about, m.play.game) ? m.play : null
      if (!wasPlaying && playing()) quitted = '' // back in the same game
      clearInterval(ticking)
      until = g?.ms ? performance.now() + g.ms : 0
      if (until) {
        tickClock()
        ticking = setInterval(tickClock, 250)
      }
      // steps start again with every game, so the sheet is put away in between
      if (g?.phase !== 'end' && (g?.sheet || 0) !== pad.step) pad.open(g?.sheet || 0)
      pad.mine(drawing() && !g.revealed && myTurn())
      if (wasPlaying && before.phase !== 'end' && before.id !== quitted) {
        const gone = before.players.filter((p) => p.uid !== before.me && (g?.left === p.uid || !g?.players.some((q) => q.uid === p.uid)))
        if (gone.length && (!g || g.id === before.id)) {
          const now = g
          g = before // for the names
          notify(names(gone) + ' udahan mainnya.')
          g = now
        }
      }
      render()
    },
  }
}
