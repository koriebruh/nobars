// "Kenangan": finished photo booth cards, in IndexedDB of this browser and nowhere else. Small
// pictures have a store of their own, so the list never reads every full card.
const LIMIT = 150e6
const mega = (bytes) => (bytes / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' MB'
const FULL = `Album penuh (batasnya ${mega(LIMIT)}). Hapus beberapa kartu dulu, ya.`
const NO_ROOM = 'Penyimpanan perangkatmu penuh, jadi kartunya gagal disimpan. Unduh fotonya aja, atau hapus beberapa kenangan.'
const NO_ALBUM = 'Album nggak bisa dibuka di browser ini, mungkin karena mode privat. Unduh fotonya aja, ya.'

const problem = (text, cause) => Object.assign(Error(text, { cause }), { said: true })
// something to show for every way this can go wrong
const words = (error) => {
  console.warn('album', error.cause || error)
  return error.said ? error.message : 'Album lagi bermasalah. Coba lagi, atau unduh fotonya.'
}

function database() {
  return new Promise((done, fail) => {
    const no = (e) => fail(problem(NO_ALBUM, e?.target?.error || e))
    setTimeout(no, 8000, 'timeout') // some browsers never answer
    try {
      // the name it has had since the first album: another one would lose the cards people saved
      const open = indexedDB.open('nobar-kenangan', 1)
      open.onupgradeneeded = () => {
        for (const store of ['cards', 'small']) open.result.createObjectStore(store, { keyPath: 'id' })
      }
      open.onsuccess = () => done(open.result)
      open.onerror = open.onblocked = no
    } catch (error) {
      no(error) // blocked, or not there at all
    }
  })
}
// Runs `work(cards, small, refuse)` in one transaction. Done only when it is really written: a full
// disk may be noticed after every single request went well.
async function transact(mode, work) {
  const db = await database()
  try {
    return await new Promise((done, fail) => {
      const tx = db.transaction(['cards', 'small'], mode)
      let refused, answer
      const refuse = (error) => {
        refused = error
        tx.abort()
      }
      tx.oncomplete = () => done(answer?.result)
      tx.onabort = () =>
        fail(refused || (tx.error?.name === 'QuotaExceededError' ? problem(NO_ROOM, tx.error) : tx.error || Error('aborted')))
      answer = work(tx.objectStore('cards'), tx.objectStore('small'), refuse)
    })
  } finally {
    db.close()
  }
}
const list = async () => (await transact('readonly', (_, small) => small.getAll())).sort((a, b) => b.at - a.at)
const read = (id) => transact('readonly', (cards) => cards.get(id))
const remove = (id) =>
  transact('readwrite', (cards, small) => {
    for (const store of [cards, small]) id === undefined ? store.clear() : store.delete(id)
  })

// draws it no larger than `size` on its long side; the site's policy has no room for blob: pictures
async function paint(canvas, blob, size) {
  const picture = await createImageBitmap(blob),
    scale = Math.min(1, size / Math.max(picture.width, picture.height))
  canvas.width = Math.round(picture.width * scale)
  canvas.height = Math.round(picture.height * scale)
  canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height)
  picture.close()
  return canvas
}
// the same `id` again replaces the card: one photo was taken again, or the frame changed
async function save({ id, blob, name }) {
  const canvas = await paint(document.createElement('canvas'), blob, 360),
    thumb = await new Promise((done) => canvas.toBlob(done, 'image/webp', 0.8))
  // plain bytes: Safari has lost stored blobs
  const [bytes, look] = await Promise.all([blob, thumb].map((b) => b.arrayBuffer()))
  await transact('readwrite', (cards, small, refuse) => {
    const all = small.getAll()
    all.onsuccess = () => {
      const others = all.result.filter((card) => card.id !== id)
      if (others.reduce((sum, card) => sum + card.size, blob.size) > LIMIT) return refuse(problem(FULL))
      const at = all.result.find((card) => card.id === id)?.at || Date.now()
      cards.put({ id, bytes, type: blob.type })
      small.put({ id, at, name, size: blob.size, look, type: thumb.type })
    }
  })
}

const make = (tag, props, ...inside) => {
  const el = Object.assign(document.createElement(tag), props)
  el.append(...inside)
  return el
}
const auto = () => localStorage.nobarMemories === '1'
function autoSwitch(notify, changed) {
  const box = make('input', { type: 'checkbox', checked: auto() })
  box.onchange = () => {
    try {
      localStorage.nobarMemories = box.checked ? '1' : '0'
      changed?.()
    } catch {
      box.checked = auto()
      notify('Penyimpanan browser penuh, pilihannya gagal disimpan.')
    }
  }
  return make('label', { className: 'check' }, box, 'Simpan otomatis tiap kartu jadi')
}
// a second press within a few seconds is the confirmation
function sure(button, text, act) {
  const label = button.textContent
  let timer
  const calm = () => {
    clearTimeout(timer)
    delete button.dataset.sure
    button.textContent = label
  }
  button.onclick = (e) => {
    if (e.detail > 1) return // the other half of a double click is no answer
    if (button.dataset.sure) return calm(), act()
    button.dataset.sure = '1'
    button.textContent = text
    timer = setTimeout(calm, 4000)
  }
}

export function createAlbum({ modal, notify }) {
  const when = (at) => new Date(at).toLocaleDateString('id-ID', { dateStyle: 'medium' })
  let forget = () => {},
    autoKeep = () => {}
  async function open() {
    modal('Kenangan', '<div class="album"><p role="status">Membuka album…</p></div>')
    const root = document.querySelector('#content .album')
    let cards
    try {
      cards = await list()
    } catch (error) {
      return void (root.firstChild.textContent = words(error))
    }
    const grid = make('ul', {})
    for (const card of cards) {
      const canvas = document.createElement('canvas')
      paint(canvas, new Blob([card.look], { type: card.type }), 360).catch((error) => console.warn('album', error))
      const b = make('button', { type: 'button', ariaLabel: 'Buka kartu ' + when(card.at) }, canvas, when(card.at))
      b.onclick = () => view(root, card)
      grid.append(make('li', {}, b))
    }
    const total = cards.reduce((sum, card) => sum + card.size, 0)
    root.replaceChildren(
      make('p', { role: 'status' }, cards.length ? `${cards.length} kartu · ${mega(total)} dari ${mega(LIMIT)}` : 'Belum ada kartu. Foto dulu di photo booth, lalu simpan ke sini.'),
      grid,
      // the card that is in the booth right now counts too
      autoSwitch(notify, async () => {
        await autoKeep()
        // unless a card was opened or the album closed in the meantime
        if (!grid.isConnected || !root.closest('dialog').open) return
        await open()
        document.querySelector('#content .album .check input')?.focus()
      }),
      make('p', { className: 'albumNote' }, 'Cuma ada di browser ini, nggak dikirim ke mana pun. Kalau data situsnya dihapus, albumnya ikut hilang, jadi unduh yang penting.'),
    )
    if (!cards.length) return
    const all = make('button', { type: 'button', className: 'secondary' }, 'Hapus semua')
    sure(all, `Yakin hapus ${cards.length} kartu?`, () => drop(root))
    root.append(make('div', { className: 'row' }, all))
  }
  async function drop(root, id) {
    try {
      await remove(id)
      forget(id)
      notify(id === undefined ? 'Semua kenangan dihapus.' : 'Kartu dihapus.')
      if (root.isConnected && root.closest('dialog').open) open()
    } catch (error) {
      notify(words(error))
    }
  }
  async function view(root, card) {
    try {
      const full = await read(card.id)
      // another tab may have deleted it
      if (!full) return open()
      const blob = new Blob([full.bytes], { type: full.type }),
        canvas = await paint(make('canvas', { className: 'albumCard', role: 'img', ariaLabel: 'Kartu ' + when(card.at) }), blob, 1600)
      const [back, get, del] = [['secondary', 'Kembali'], ['primary', 'Unduh'], ['secondary', 'Hapus']].map(([className, text]) => make('button', { type: 'button', className }, text))
      back.onclick = open
      get.onclick = () => {
        const link = make('a', { href: URL.createObjectURL(blob), download: card.name })
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 10000)
      }
      sure(del, 'Yakin hapus?', () => drop(root, card.id))
      root.replaceChildren(canvas, make('p', {}, when(card.at)), make('div', { className: 'row' }, back, get, del))
    } catch (error) {
      notify(words(error))
    }
  }

  // The row under a finished card in the booth. `render` gives { blob, name, bare }; `show` is told
  // whenever the booth redraws: [id, ...what the card is made of] once it is complete, and whether the
  // row is on screen.
  // `saved` hears whether the card on screen is in the album.
  function mount(box, render, saved) {
    const button = make('button', { type: 'button', className: 'secondary' }),
      look = make('button', { type: 'button', className: 'boothLink' }, 'Lihat Kenangan')
    let now, kept, tried, timer
    let writing = Promise.resolve()
    const same = (a, b) => !!a && !!b && a.length === b.length && a.every((part, i) => part === b[i])
    const label = () => {
      button.disabled = same(now, kept)
      button.textContent = button.disabled ? 'Tersimpan di Kenangan' : 'Simpan ke Kenangan'
    }
    const keep = () => {
      clearTimeout(timer)
      timer = null
      const made = (tried = now)
      // one after the other, or an older version of a card could land last
      return (writing = writing.then(async () => {
        if (!made || same(made, kept)) return
        try {
          const file = await render()
          if (!file || file.bare) throw problem('Bingkainya gagal dimuat, jadi kartunya belum disimpan. Coba lagi.')
          await save({ ...file, id: made[0] })
          kept = made
          if (same(made, now)) saved(true)
          notify('Kartu disimpan di Kenangan.')
        } catch (error) {
          notify(words(error))
        }
        label()
      }))
    }
    autoKeep = () => {
      if (!now || !auto() || same(now, tried)) return
      clearTimeout(timer)
      // the first time at once; somebody trying frames is waited for
      if (!same(now.slice(0, 1), tried?.slice(0, 1))) return keep()
      timer = setTimeout(keep, 1200)
    }
    forget = (id) => {
      if (!kept || (id !== undefined && kept[0] !== id)) return
      kept = undefined
      saved(false)
      label()
    }
    button.onclick = keep
    look.onclick = open
    box.append(button, look)
    return {
      show(parts, onScreen) {
        box.hidden = !onScreen
        // cleared away: nothing left to keep
        now = parts || undefined
        if (!parts) return
        label()
        autoKeep()
      },
      // right before the card is cleared away; storage that hangs does not stop the next session
      settle: () => Promise.race([timer ? keep() : writing, new Promise((done) => setTimeout(done, 10000))]),
    }
  }
  return { open, mount }
}
