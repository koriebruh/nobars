// "Main bareng", the panel. The server keeps the game (referee.mjs) and sends it whole after every
// change; this only draws what it says. Everything from the server goes in as text, never as markup.
const about = {
  pilih: { title: 'This or That', art: 'heart', text: 'Pilih diam-diam, buka bareng. Seberapa sehati kalian?' },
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

export function createGames({ send, icon, notify, myName, people }) {
  const root = document.querySelector('#games'),
    news = document.querySelector('#gameNews'),
    dock = document.querySelector('#gameOpen')
  let g = null, // the game as the server last sent it
    open = false,
    mode = '',
    declined = '',
    closed = '', // the finished game whose result was put away
    drawn = '', // what was on screen, so that only something new is animated
    timer

  const live = () => g && g.phase !== 'end' && g.players.some((p) => !p.away)
  const playing = () => g?.players.some((p) => p.uid === g.me)
  const nameOf = (p) => (p.uid === g.me ? 'Kamu' : people().find((q) => q.uid === p.uid)?.name || p.name)
  const names = (list) => new Intl.ListFormat('id', { type: 'conjunction' }).format([...list].sort((a, b) => (b.uid === g.me) - (a.uid === g.me)).map(nameOf))
  const say = (text) => {
    if (news.textContent !== text) news.textContent = text
  }

  function ask(what, extra) {
    clearTimeout(timer)
    if (!send({ type: 'game', do: what, id: g?.id, step: g?.step, ...extra })) return notify('Menunggu koneksi…')
    // the server answers every message, also one that changes nothing
    timer = setTimeout(() => notify('Server belum menjawab. Coba tekan lagi.'), 6000)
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
        Object.entries(about).map(([key, { title, art: picture, text }]) =>
          button('start-' + key, 'gameCard', () => ask('start', { game: key, mode }), art(picture), el('strong', {}, title), el('span', {}, text)),
        ),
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
    const answer = g.game === 'kenal' && g.revealed ? g.players.find((p) => p.uid === g.turn.uid)?.pick : undefined
    return el(
      'div',
      { className: 'gameOptions', role: 'group', ariaLabel: 'Pilihan' },
      g.card.options.map((text, choice) => {
        const pickers = g.players.filter((p) => p.pick === choice)
        const b = button('pick-' + choice, 'gameOption', () => g.mine === undefined && !g.revealed && ask('pick', { choice }), el('span', {}, text))
        b.setAttribute('aria-pressed', g.mine === choice)
        if (g.mine !== undefined || g.revealed) b.setAttribute('aria-disabled', 'true')
        if (g.revealed && (g.game === 'kenal' ? choice === answer : g.matched && pickers.length)) b.classList.add('hit')
        if (pickers.length) b.append(el('small', {}, names(pickers)))
        return b
      }),
    )
  }
  const verdicts = {
    pilih: () => (g.matched ? 'Sehati! 💜' : g.players.length > 2 ? 'Beda-beda, jadi seru!' : 'Beda selera, saling melengkapi!'),
  }
  function secretRound() {
    const done = g.mine !== undefined
    const left = g.players.filter((p) => !p.done && !p.away && p.uid !== g.me)
    const status = g.revealed ? verdicts[g.game]() : done ? (left.length ? `Nunggu ${names(left)}…` : 'Sebentar…') : 'Pilih diam-diam, nanti dibuka bareng.'
    return [
      el('p', { className: 'gameAsk' }, 'Kamu tim mana?'),
      options(),
      el('div', { className: 'gameActions' }, el('p', { className: g.revealed ? 'verdict' : '' }, status), waiting(), g.revealed && nextButton(g.round === g.total ? 'Lihat hasil' : 'Lanjut')),
    ]
  }

  const share = () => (g.score.of ? g.score.hit / g.score.of : 0)
  const headline = () => (g.game === 'pilih' ? `${g.score.hit}/${g.score.of} sehati` : `${g.score.hit}/${g.score.of} tebakan tepat`)
  const comment = () =>
    share() >= 0.8 ? 'Jangan-jangan kalian satu otak.' : share() >= 0.5 ? 'Kompaknya pas, bedanya bikin seru.' : 'Beda terus, tapi tetap nongkrong bareng.'
  // the picture is drawn on this device from the text of the result, and goes nowhere by itself
  async function drawCard(canvas) {
    const ctx = canvas.getContext('2d'),
      { width: w, height: h } = canvas
    const hero = new Image()
    hero.src = 'home/hero.webp'
    await Promise.all([hero.decode().catch(() => {}), document.fonts.load('80px CherryBomb'), document.fonts.load('700 40px Grandstander')])
    const sky = ctx.createLinearGradient(0, 0, w, h)
    sky.addColorStop(0, '#efe6ff')
    sky.addColorStop(1, '#ffd6e6')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#ffffffb8'
    ctx.beginPath()
    ctx.roundRect(60, 60, w - 120, h - 120, 70)
    ctx.fill()
    ctx.textAlign = 'center'
    const line = (text, y, font, color, max = w - 220) => {
      ctx.font = font
      ctx.fillStyle = color
      ctx.fillText(text, w / 2, y, max)
    }
    line(about[g.game].title, 180, '54px CherryBomb', '#7152fc')
    if (hero.naturalWidth) ctx.drawImage(hero, 170, 225, 740, (740 * hero.naturalHeight) / hero.naturalWidth)
    line('Kalian', 830, '64px CherryBomb', '#31194e')
    line(headline(), 950, '118px CherryBomb', '#e8457c')
    line(comment(), 1015, '600 36px Grandstander', '#5b4778')
    line(g.players.map((p) => (p.uid === g.me ? myName() : nameOf(p))).join(' & '), 1090, '700 44px Grandstander', '#31194e')
    if (g.same?.length) line('Kompak: ' + g.same.join('  ·  '), 1165, '600 32px Grandstander', '#5b4778')
    line("Nobar's", 1245, '44px CherryBomb', '#7152fc')
  }
  function result() {
    const canvas = el('canvas', { width: 1080, height: 1350, role: 'img', 'aria-label': `Kartu hasil: kalian ${headline()}` })
    drawCard(canvas)
    const best = g.best && g.players.filter((p) => g.best.who.includes(p.uid))
    const again = g.game
    return [
      canvas,
      el(
        'div',
        { className: 'gameResult' },
        el('p', { className: 'gameScore' }, 'Kalian ' + headline()),
        el('p', {}, comment()),
        best?.length === 2 && el('p', {}, `Paling sehati: ${names(best)} (${g.best.hit} kali)`),
        el(
          'div',
          { className: 'gameActions' },
          button('save', 'primary', () => {
            canvas.toBlob((blob) => {
              if (!blob) return notify('Gambar gagal disimpan.')
              const link = el('a', { href: URL.createObjectURL(blob), download: `nobars-${again}-${Date.now()}.png` })
              link.click()
              setTimeout(() => URL.revokeObjectURL(link.href), 10000)
            }, 'image/png')
          }, 'Simpan gambar'),
          button('again', 'secondary', () => ask('start', { game: again, mode: g.mode }), 'Main lagi'),
          button('other', 'secondary', () => ((closed = g.id), render()), 'Game lain'),
        ),
      ),
    ]
  }

  // what a screen reader is told when something changed
  function headlineNews() {
    if (!live()) return g?.phase === 'end' && playing() && closed !== g.id ? 'Permainan selesai. Kalian ' + headline() : ''
    if (!playing()) return declined === g.id ? '' : invitation() + '. Buka tombol Main bareng untuk ikut.'
    if (g.phase === 'lobby') return 'Menunggu teman ikut.'
    if (g.revealed) return verdicts[g.game]() + ' ' + g.players.filter((p) => p.pick !== undefined).map((p) => `${nameOf(p)}: ${g.card.options[p.pick]}`).join('. ')
    if (g.mine !== undefined) return 'Jawabanmu tersimpan.'
    return `Ronde ${g.round}. ${g.card?.options.join(' atau ')}`
  }

  function render() {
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
    const myMove = live() && (playing() ? g.phase === 'play' && !g.revealed && g.mine === undefined : true)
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
      const body = invited ? invite() : !shown ? menu() : result_ ? result() : g.phase === 'lobby' ? lobby() : secretRound()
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
          inGame && g.phase === 'play' && el('span', { className: 'gameChip' }, g.total ? `${g.round}/${g.total}` : 'Kartu ' + g.round),
          el('div', { className: 'push' }),
          inGame && button('quit', 'secondary', () => ask('quit'), g.phase === 'lobby' ? 'Batal' : 'Udahan'),
          minimise,
        ),
        el('div', { className: 'gameBody ' + kind }, body),
      )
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
      g = null
      close()
    },
    // a new connection: the server sends the game again if there still is one
    reset() {
      clearTimeout(timer)
      g = null
      render()
    },
    receive(m) {
      clearTimeout(timer)
      if (m.wait) return notify('Pelan-pelan, coba lagi sebentar lagi.')
      const before = g,
        wasPlaying = playing()
      g = m.play && Object.hasOwn(about, m.play.game) ? m.play : null
      if (wasPlaying && before.phase !== 'end') {
        const gone = before.players.filter((p) => p.uid !== before.me && !g?.players.some((q) => q.uid === p.uid))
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
