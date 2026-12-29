// "Main bareng", the panel. The server keeps the game (referee.mjs) and sends it whole after every
// change; this only draws what it says. Everything from the server goes in as text, never as markup.
import { createPad, paint } from './sketchpad'
import { sheet, colors, widths } from './sketch'

const about = {
  pilih: { title: 'This or That', art: 'heart', text: 'Pilih diam-diam, buka bareng. Seberapa sehati kalian?' },
  kenal: { title: 'Seberapa kenal kamu', art: 'star', text: 'Satu jawab tentang dirinya, yang lain menebak.' },
  berani: { title: 'Truth or Dare', art: 'ticket', text: 'Jujur atau tantangan? Boleh ganti kartu kapan saja.' },
  cerita: { title: 'Deep talk', art: 'icon-chat', text: 'Dari yang ringan sampai yang dalam, satu kartu tiap kali.' },
  gambar: { title: 'Tebak gambar', art: 'sparkles', text: 'Satu menggambar, yang lain menebak. Waktunya 75 detik.' },
}
const modeNames = { pasangan: 'Pasangan', teman: 'Teman' }

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [name, value] of Object.entries(props))
    if (name in node && name !== 'role') node[name] = value
    else if (value !== undefined) node.setAttribute(name, value)
  node.append(...children.flat().filter((c) => c || c === 0))
  return node
}

// `lacks` says what this server does not have, or its admin switched off
export function createGames({ send, icon, notify, myName, people, lacks }) {
  const root = document.querySelector('#games'),
    news = document.querySelector('#gameNews'),
    dock = document.querySelector('#gameOpen')
  let g = null, // the game as the server last sent it
    open = false,
    mode = '',
    declined = '',
    quitted = '', // the game this person ended: not a friend's doing
    closed = '', // the finished game whose result was put away
    drawn = '', // what was on screen, so that only something new is animated
    timer,
    seen = {}, // the game and step on screen: what a click is about, even if news came in since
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

  // who is in, and who has answered
  function seats() {
    return el(
      'ul',
      { className: 'gameSeats' },
      g.players.map((p) =>
        el(
          'li',
          { className: p.away ? 'away' : p.done ? 'done' : '' },
          nameOf(p),
          p.away ? ' · terputus' : g.phase === 'play' && 'pick' in p === false && p.done ? el('b', { ariaLabel: 'sudah menjawab' }, ' ✓') : '',
        ),
      ),
    )
  }
  function waiting() {
    const gone = g.players.filter((p) => p.away)
    const others = g.players.filter((p) => !p.away)
    const row = []
    if (gone.length && !g.revealed) {
      row.push(el('p', {}, names(gone) + ' terputus. Ditunggu sebentar, ya.'))
      const stuck = gone.some((p) => p.uid === g.turn?.uid && !p.done)
      if (others.length > 1 && (stuck || others.every((p) => p.done))) row.push(button('next', 'secondary', () => ask('next'), 'Lanjut dulu'))
    }
    return row
  }

  // --- Tebak gambar. While somebody draws or types, only the lines that change are replaced (refresh).
  const pad = createPad({
    send: (step, ops) => send({ type: 'game', do: 'draw', id: g?.id, step, ops }),
    full: () => notify('Kertasnya penuh. Hapus sedikit dulu, ya.'),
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
    if (lacks('chat')) return notify('Chat lagi dimatikan admin, jadi belum bisa menebak.')
    if (!ask('guess', { text })) return
    guess.value = ''
    tried = text
  }
  function tickClock() {
    const left = Math.max(0, Math.ceil((until - performance.now()) / 1000))
    clock.textContent = left + ' dtk'
    clock.classList.toggle('late', left <= 10)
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
      ...colors.map(([name, color], n) => choose('color', n, name, n === colors.length - 1 ? eraser() : swatch(color, 20))),
      ...widths.map(([name], n) => choose('width', n, name, swatch('currentColor', 6 + 5 * n))),
      act('undo', 'Batalkan goresan terakhir', '↶', pad.tool.undo),
      act('wipe', 'Bersihkan kertas', '✕', pad.tool.wipe),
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
      const verdict = { right: 'benar! 🎉', close: 'hampir!' }[said.verdict]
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
          ? el('p', { className: 'verdict' }, winners.length ? `${names(winners)} berhasil menebak! 💜` : 'Belum ketebak, tapi gambarnya juara!')
          : got && el('p', { className: 'verdict' }, 'Kamu benar! 🎉'),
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
        el('p', { className: 'gameAsk' }, myTurn() ? 'Kamu mau gambar apa?' : `${drawer()} lagi milih yang mau digambar…`),
        myTurn() &&
          el('div', { className: 'gameOptions three', role: 'group', ariaLabel: 'Pilihan kata' }, g.words.map((word, choice) => button('pick-' + choice, 'gameOption', () => ask('pick', { choice }), word))),
        el('div', { className: 'gameActions' }, !myTurn() && el('p', {}, 'Siap-siap menebak!'), waiting()),
      ]
    heard = 0
    feed.replaceChildren()
    pad.board.setAttribute('aria-label', myTurn() ? 'Kertas gambarmu' : 'Gambar dari ' + drawer())
    refresh()
    return el(
      'div',
      { className: 'gameSketch ' + (g.revealed ? 'shown' : myTurn() ? 'drawing' : 'guessing') },
      el('p', { className: 'gameAsk' }, g.revealed ? 'Jawabannya: ' + g.word : myTurn() ? 'Gambar: ' + g.word : `${drawer()} lagi gambar apa?`),
      pad.board,
      !g.revealed && myTurn() && tools(),
      feed,
      guessing,
      status,
    )
  }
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
        el('p', {}, scores()),
        el('div', { className: 'gameActions' }, list.length > 0 && button('save', 'primary', async () => save(await saveGallery(), 'gambar'), 'Simpan gambar'), again(), other()),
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
            const start = () => (shut ? notify('Tebak gambar butuh chat, yang lagi dimatikan admin.') : ask('start', { game: key, mode }))
            const b = button('start-' + key, 'gameCard', start, art(picture), el('strong', {}, title), el('span', {}, shut ? 'Butuh chat, yang lagi dimatikan admin.' : text))
            if (shut) b.setAttribute('aria-disabled', 'true')
            return b
          }),
      ),
      !people().length && el('p', {}, 'Belum ada teman di sini. Undang dulu, mainnya minimal berdua.'),
    ]
  }
  const invitation = () =>
    `${names(g.players.filter((p) => !p.away))} ${g.phase === 'lobby' ? 'ngajak' : 'lagi'} main ${about[g.game].title}`
  function invite() {
    return [
      art(about[g.game].art),
      el('p', {}, el('strong', {}, invitation()), ' · mode ' + modeNames[g.mode]),
      button('join', 'primary', () => ((open = true), ask('join'), render()), 'Ikut main'),
      !open && button('later', 'secondary', () => ((declined = g.id), render()), 'Nanti dulu'),
    ]
  }
  function lobby() {
    const ready = g.players.filter((p) => !p.away).length > 1
    return [
      el('p', { className: 'gameAsk' }, ready ? 'Udah bisa mulai!' : people().length ? 'Undangan terkirim. Nunggu temanmu ikut…' : 'Ruangnya masih sepi. Undang teman, nanti dia langsung diajak.'),
      seats(),
      el('div', { className: 'gameActions' }, ready && button('begin', 'primary', () => ask('begin'), 'Mulai sekarang')),
    ]
  }

  function options() {
    return el(
      'div',
      { className: 'gameOptions' + (g.card.options.length > 2 ? ' four' : ''), role: 'group', ariaLabel: 'Pilihan' },
      g.card.options.map((text, choice) => {
        const pickers = g.players.filter((p) => p.pick === choice)
        const b = button('pick-' + choice, 'gameOption', () => g.mine === undefined && !g.revealed && ask('pick', { choice }), el('span', {}, text))
        b.setAttribute('aria-pressed', g.mine === choice)
        if (g.mine !== undefined || g.revealed) b.setAttribute('aria-disabled', 'true')
        if (g.revealed && (g.game === 'kenal' ? choice === g.answer : g.matched && pickers.length)) b.classList.add('hit')
        if (pickers.length) b.append(el('small', {}, names(pickers)))
        return b
      }),
    )
  }
  const verdicts = {
    pilih: () => (g.matched ? 'Sehati! 💜' : g.players.length > 2 ? 'Beda-beda, jadi seru!' : 'Beda selera, saling melengkapi!'),
    kenal() {
      const right = g.players.filter((p) => p.uid !== g.turn.uid && p.pick !== undefined && p.pick === g.answer)
      return right.length ? `${names(right)} tepat! Kenal banget 💜` : 'Belum tepat. Jadi tahu hal baru!'
    },
  }
  // the server's text with the person it is about filled in
  const aboutTurn = () => g.card.text.replace('{}', () => turnName()) // a function: a name may hold $&
  const myTurn = () => g.turn?.uid === g.me
  const question = () => (g.game === 'pilih' ? 'Kamu tim mana?' : aboutTurn())
  const hint = () =>
    g.game === 'pilih' ? 'Pilih diam-diam, nanti dibuka bareng.' : myTurn() ? 'Ini tentang kamu. Jawab jujur, yang lain lagi menebak.' : `Tebak jawaban ${nameOf(g.turn)}.`
  function secretRound() {
    const done = g.mine !== undefined
    const left = g.players.filter((p) => !p.done && !p.away && p.uid !== g.me)
    const status = g.revealed ? verdicts[g.game]() : done ? (left.length ? `Nunggu ${names(left)}…` : 'Sebentar…') : hint()
    return [
      el('p', { className: 'gameAsk' }, question()),
      options(),
      el('div', { className: 'gameActions' }, el('p', { className: g.revealed ? 'verdict' : '' }, status), waiting(), g.game === 'kenal' && myTurn() && !g.revealed && button('skip', 'secondary', () => ask('skip'), 'Ganti pertanyaan'), g.revealed && nextButton(g.round === g.total ? 'Lihat hasil' : 'Lanjut')),
    ]
  }

  const turnName = () => (myTurn() ? 'kamu' : nameOf(g.turn))
  function dare() {
    const heading = el('p', { className: 'gameAsk' }, `Giliran ${turnName()}`)
    if (!g.card)
      return [
        heading,
        myTurn() &&
          el(
            'div',
            { className: 'gameOptions', role: 'group', ariaLabel: 'Jujur atau tantangan' },
            ['🤍 Jujur', '⚡ Tantangan'].map((text, choice) => button('pick-' + choice, 'gameOption', () => ask('pick', { choice }), text)),
          ),
        el('div', { className: 'gameActions' }, el('p', {}, myTurn() ? 'Pilih yang kamu mau.' : 'Lagi milih: jujur atau tantangan?'), waiting()),
      ]
    return [
      heading,
      paper(g.card.deck === 'jujur' ? 'Jujur' : 'Tantangan', g.card.text),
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
  const paper = (label, text) => el('div', { className: 'gamePaper ' + g.card.deck }, el('small', {}, label), el('p', {}, text))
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
      paper(levels[g.level], g.card.text),
      el(
        'div',
        { className: 'gameActions' },
        el('p', {}, `Mulai dari ${turnName()}, lalu gantian. Boleh lewat, kok.`),
        nextButton('Kartu berikutnya'),
      ),
    ]
  }

  const share = () => (g.score.of ? g.score.hit / g.score.of : 0)
  const headline = () => `${g.score.hit}/${g.score.of} ` + { pilih: 'sehati', kenal: 'tebakan tepat', gambar: 'gambar ketebak' }[g.game]
  const scores = () => g.players.filter((p) => p.of).map((p) => `${nameOf(p)} ${p.right}/${p.of}`).join(' · ')
  const comment = () =>
    g.game === 'kenal'
      ? share() >= 0.8 ? 'Hafal luar dalam!' : share() >= 0.5 ? 'Lumayan kenal, sisanya bikin penasaran.' : 'Masih banyak cerita yang bisa dibagi.'
    : share() >= 0.8 ? 'Jangan-jangan kalian satu otak.' : share() >= 0.5 ? 'Kompaknya pas, bedanya bikin seru.' : 'Beda terus, tapi tetap nongkrong bareng.'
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
    line(ctx, about[g.game].title, 180, '54px CherryBomb', '#7152fc')
    if (hero.naturalWidth) ctx.drawImage(hero, 170, 225, 740, (740 * hero.naturalHeight) / hero.naturalWidth)
    line(ctx, 'Kalian', 830, '64px CherryBomb', '#31194e')
    line(ctx, headline(), 950, '118px CherryBomb', '#e8457c')
    line(ctx, comment(), 1015, '600 36px Grandstander', '#5b4778')
    line(ctx, g.players.map((p) => (p.uid === g.me ? myName() : nameOf(p))).join(' & '), 1090, '700 44px Grandstander', '#31194e')
    if (g.same?.length) line(ctx, 'Kompak: ' + g.same.join('  ·  '), 1165, '600 32px Grandstander', '#5b4778')
    line(ctx, "Nobar's", 1245, '44px CherryBomb', '#7152fc')
  }
  function goodbye() {
    return [
      art(about[g.game].art),
      el(
        'div',
        { className: 'gameResult' },
        el('p', { className: 'gameScore' }, g.game === 'berani' ? 'Kalian berani semua!' : 'Makasih udah cerita'),
        el('p', {}, `${g.cards} kartu kalian buka bareng.`),
        el('div', { className: 'gameActions' }, again(), other()),
      ),
    ]
  }
  const again = () => {
    const { game, mode } = g
    return button('again', 'secondary', () => ask('start', { game, mode }), 'Main lagi')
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
    const canvas = el('canvas', { width: 1080, height: 1350, role: 'img', 'aria-label': `Kartu hasil: kalian ${headline()}` })
    drawCard(canvas)
    const best = g.best && g.players.filter((p) => g.best.who.includes(p.uid))
    const { game } = g
    return [
      canvas,
      el(
        'div',
        { className: 'gameResult' },
        el('p', { className: 'gameScore' }, 'Kalian ' + headline()),
        el('p', {}, comment()),
        g.game === 'kenal' && el('p', {}, scores()),
        best?.length === 2 && el('p', {}, `Paling sehati: ${names(best)} (${g.best.hit} kali)`),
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
    if (!live()) return g?.phase === 'end' && playing() && closed !== g.id ? 'Permainan selesai.' + (g.score.of ? ' Kalian ' + headline() : '') : ''
    if (!playing()) return declined === g.id ? '' : invitation() + '. Buka tombol Main bareng untuk ikut.'
    if (g.phase === 'lobby') return 'Menunggu teman ikut.'
    if (g.game === 'berani') return `Giliran ${turnName()}. ` + (g.card?.text || (myTurn() ? 'Pilih jujur atau tantangan.' : ''))
    if (g.game === 'gambar') {
      if (g.revealed) return `Jawabannya ${g.word}.`
      if (!g.sheet) return myTurn() ? `Giliran kamu menggambar. Pilih ${g.words.join(' atau ')}.` : `Giliran ${turnName()} menggambar.`
      return g.mine ? 'Kamu benar!' : myTurn() ? `Gambar ${g.word}.` : `${drawer()} mulai menggambar. Ketik tebakanmu.`
    }
    if (g.game === 'cerita') return `Tingkat ${levels[g.level]}. ${g.card.text}`
    if (g.revealed) return verdicts[g.game]() + ' ' + g.players.filter((p) => p.pick !== undefined).map((p) => `${nameOf(p)}: ${g.card.options[p.pick]}`).join('. ')
    if (g.mine !== undefined) return 'Jawabanmu tersimpan.'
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
    root.hidden = !open && !slim
    root.classList.toggle('slim', slim)
    document.body.classList.toggle('gaming', open)
    dock.classList.toggle('active', open)
    dock.setAttribute('aria-expanded', open)
    // put away, but somebody is waiting for this person
    const myMove = live() && (playing() ? needed() : true)
    dock.classList.toggle('unread', !open && !slim && !!myMove)
    say(headlineNews())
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
      const minimise = button('minimise', '', close, icon('chevronUp'))
      minimise.title = 'Kecilkan'
      minimise.classList.add('gameMin')
      root.replaceChildren(
        el(
          'div',
          { className: 'gameHead' },
          el('h2', { tabIndex: -1, 'data-key': 'title' }, shown ? about[g.game].title : 'Main bareng'),
          shown && el('span', { className: 'gameChip gameMode' }, modeNames[g.mode]),
          inGame && g.total > 0 && el('span', { className: 'gameChip' }, `${g.round}/${g.total}`),
          inGame && until > 0 && clock,
          el('div', { className: 'push' }),
          inGame && button('quit', 'secondary', () => ask('quit') && (quitted = g.id), g.phase === 'lobby' ? 'Batal' : 'Udahan'),
          minimise,
        ),
        el('div', { className: 'gameBody ' + kind }, body),
      )
      if (inGame && drawing()) sketched = looks()
    }
    if (held) (root.querySelector(`[data-key="${held}"]`) || root.querySelector('h2, button'))?.focus()
  }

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
        return notify('Pelan-pelan, coba lagi sebentar lagi.')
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
