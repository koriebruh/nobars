// Admin page of the Cloudflare demo server (cloudflare/worker.js). Names come from strangers, so
// everything is set with textContent.
const api = 'https://nobars.koriebruh.workers.dev/admin/'
const $ = (selector) => document.querySelector(selector)
let timer, shownRooms, failure
let saved = null // the settings as the server last gave them
let turn = 0 // the newest question about the state: a slower, older answer is dropped
const number = (n) => n.toLocaleString('id-ID')
const fields = () => document.querySelectorAll('#config input')

async function call(path, body) {
  const key = sessionStorage.adminKey
  const res = await fetch(api + path, {
    signal: AbortSignal.timeout(12000),
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + key },
    body: body && JSON.stringify(body),
  }).catch(() => null)
  const data = await res?.json().catch(() => null)
  // signed out, or in with another key, while this was on its way: nobody waits for it any more
  if (key !== sessionStorage.adminKey) throw Object.assign(Error(), { stale: true })
  if (!data)
    throw Error('Server tidak bisa dihubungi. Kalau jatah harian Cloudflare habis, server hidup lagi pukul 07.00 WIB.')
  if (!res.ok) throw Object.assign(Error(data.error), { status: res.status })
  return data
}

// ---- what is on the screen: the sign-in form, "loading" or the dashboard
function view(name) {
  $('main').hidden = name !== 'main'
  $('#gate').hidden = name === 'main'
  $('#login').hidden = name !== 'login'
  $('#wait').hidden = name !== 'wait'
  $('#logout').hidden = name === 'login'
  document.body.classList.toggle('signedOut', name !== 'main')
}
let toastTimer
function toast(text, bad) {
  clearTimeout(toastTimer)
  $('#toast').textContent = text
  $('#toast').classList.toggle('bad', !!bad)
  toastTimer = setTimeout(() => ($('#toast').textContent = ''), bad ? 8000 : 4000)
}
// a refused key ends the session, whatever was asked; everything else is told by `tell`
const problem = (tell) => (error) => {
  if (error.stale) return
  if (error.status !== 401) return tell(error.message)
  signOut()
  $('#error').textContent = error.message
  $('#key').focus()
}
function signOut() {
  delete sessionStorage.adminKey
  clearInterval(timer)
  saved = shownRooms = null
  failure = ''
  $('#rooms').replaceChildren()
  feedback = { items: [], changed: 0 }
  listFeedback()
  $('#journal ol').replaceChildren()
  $('#journal').open = false
  $('#error').textContent = $('#alert').textContent = ''
  $('#ask').close()
  toast('')
  view('login')
}

// ---- rooms
const el = (tag, text, className) =>
  Object.assign(document.createElement(tag), { textContent: text, className: className || '' })
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('class', 'lucide')
  svg.setAttribute('aria-hidden', 'true')
  svg.append(document.createElementNS('http://www.w3.org/2000/svg', 'use'))
  svg.firstChild.setAttribute('href', '#i-' + name)
  return svg
}
function button(text, className, onclick) {
  return Object.assign(el('button', text, className), { type: 'button', onclick })
}
function ask(title, text, yes, action) {
  $('#askTitle').textContent = title
  $('#askText').textContent = text
  $('#askYes').textContent = yes
  $('#askYes').onclick = () => {
    $('#ask').close()
    action()
  }
  $('#ask').showModal()
}
const close = (body, done) =>
  call('close', body).then(
    () => {
      toast(done)
      refresh()
    },
    problem((text) => {
      toast(text, true)
      refresh()
    }),
  )
// Joining is never hidden: everybody in the room sees "Admin" arrive.
function join(room) {
  // opened right away, or the browser blocks it as a popup
  const tab = open('about:blank')
  if (!tab) return toast('Browser memblokir tab baru. Izinkan pop-up untuk halaman ini.', true)
  call('attach', { room: room.id }).then(
    ({ room: key, token }) => {
      // the seat lives in that tab only, and the admin key does not go with it
      delete tab.sessionStorage.adminKey
      tab.sessionStorage['admin-' + key] = token
      tab.location = '/#' + key
    },
    (error) => {
      tab.close()
      problem((text) => toast(text, true))(error)
    },
  )
}
function roomCard(room) {
  const card = el('article', '', 'card room'),
    head = el('div', '', 'roomHead'),
    list = el('ul', ''),
    actions = el('div', '', 'actions')
  head.append(el('h3', room.title || 'Tanpa judul'), el('span', room.people.length + ' orang', 'chip'))
  for (const p of room.people) {
    const row = el('li', '', 'person')
    row.append(el('span', Array.from(p.name.trim())[0] || '?', 'initial'), el('bdi', p.name, 'name'))
    row.firstChild.setAttribute('aria-hidden', 'true')
    if (p.host) row.append(el('span', 'Host', 'chip'))
    for (const [on, name, text] of [[p.cam, 'video', 'kamera'], [p.mic, 'mic', 'mikrofon']]) {
      if (!on) continue
      const badge = el('span', '', 'on')
      badge.title = text + ' menyala'
      badge.append(icon(name), el('span', text, 'spoken'))
      row.append(badge)
    }
    // the host leaves only with the whole room
    if (!p.host)
      row.append(
        button('Keluarkan', 'danger', () =>
          ask('Keluarkan ' + p.name + '?', 'Browser itu tidak bisa masuk lagi ke ruang ini.', 'Ya, keluarkan', () =>
            close({ room: room.id, person: p.id }, p.name + ' dikeluarkan.'),
          ),
        ),
      )
    list.append(row)
  }
  const enter = button('Masuk ruang', 'secondary', () =>
    ask('Masuk ke ruang ini?', 'Semua orang di dalamnya akan melihat "Admin" bergabung.', 'Ya, masuk', () => join(room)),
  )
  enter.append(icon('arrowRight'))
  actions.append(
    enter,
    button('Tutup ruang', 'secondary danger', () =>
      ask('Tutup ruang ini?', 'Semua orang keluar, dan link-nya tidak bisa dipakai selama satu jam.', 'Ya, tutup', () =>
        close({ room: room.id }, 'Ruang ditutup.'),
      ),
    ),
  )
  card.append(head, room.people.length ? list : el('small', 'Sedang tidak ada orang di dalam.'), actions)
  return card
}

// ---- feedback from visitors: every text is a stranger's
let feedback = { items: [], changed: 0 },
  shownFeedback = 30
const feedbackCall = (body) =>
  call('feedback', body).then((answer) => {
    if (answer.changed < feedback.changed) return // a slower, older one
    feedback = answer
    const kind = $('#feedbackKind')
    if (kind.options.length === 1) kind.append(...Object.entries(answer.kinds).map(([id, label]) => new Option(label, id)))
    listFeedback()
  })
async function changeFeedback(body, done) {
  try {
    await feedbackCall(body)
    toast(done)
  } catch (error) {
    problem((text) => toast(text, true))(error)
    if (error.stale || error.status === 401) return
    refresh() // somebody else may have changed the list
  }
  // the button that was pressed may be gone
  if (document.activeElement === document.body) $('#feedbackTitle').focus()
}
function feedbackCard(one) {
  const card = el('li', '', 'card said'),
    head = el('div', '', 'saidHead'),
    picture = Object.assign(el('img'), { src: `/home/feedback-${one.kind}.webp`, alt: '', width: 40, height: 40 }),
    title = el('h3', feedback.kinds[one.kind]),
    time = el('time', new Date(one.at).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })),
    from = el('small', 'Dari '),
    actions = el('div', '', 'actions')
  time.dateTime = new Date(one.at).toISOString()
  head.append(picture, title, el('span', feedback.topics[one.topic], 'chip'), time)
  from.append(el('bdi', one.name || 'tanpa nama'), ` · ${one.device} · ${feedback.pages[one.page]} · versi ${one.version}`)
  actions.append(
    one.done
      ? button('Buka lagi', 'secondary', () => changeFeedback({ do: 'open', id: one.id }, 'Masukan dibuka lagi.'))
      : button('Selesai', 'secondary', () => changeFeedback({ do: 'done', id: one.id }, 'Ditandai selesai.')),
    button('Hapus', 'secondary danger', () =>
      ask('Hapus masukan ini?', 'Masukannya hilang dan tidak bisa dikembalikan.', 'Ya, hapus', () =>
        changeFeedback({ do: 'delete', id: one.id }, 'Masukan dihapus.'),
      ),
    ),
  )
  const text = el('p', one.text)
  text.dir = 'auto'
  card.append(head, text, from, actions)
  return card
}
function listFeedback() {
  const { items } = feedback,
    state = $('#feedbackState').value,
    kind = $('#feedbackKind').value,
    done = items.filter((one) => one.done).length
  const found = items.filter((one) => (state === 'all' || one.done === (state === 'done')) && (!kind || one.kind === kind))
  $('#feedbackFresh').textContent = items.length - done + ' baru'
  $('#feedbackClear').hidden = !done
  $('#feedback').replaceChildren(...found.slice(0, shownFeedback).map(feedbackCard))
  $('#feedbackMore').hidden = found.length <= shownFeedback
  $('#feedbackNone').hidden = found.length > 0
  $('#feedbackNone').textContent = items.length ? 'Tidak ada masukan di pilihan ini.' : 'Belum ada masukan.'
}

// ---- settings
const valueOf = (input) => (input.type === 'checkbox' ? input.checked : +input.value)
const changes = () =>
  Object.fromEntries([...(saved ? fields() : [])].map((i) => [i.id, valueOf(i)]).filter(([id, v]) => v !== saved[id]))
function fill(input, config) {
  input[input.type === 'checkbox' ? 'checked' : 'value'] = config[input.id]
}
// what the server has now; a field that was changed here and not saved keeps its value
function adopt(config) {
  for (const input of fields()) if (!saved || valueOf(input) === saved[input.id]) fill(input, config)
  saved = config
  mark()
}
function mark() {
  const changed = changes(),
    count = Object.keys(changed).length
  for (const input of fields()) input.closest('.field').classList.toggle('changed', input.id in changed)
  $('#saveBar').hidden = !count
  $('#saveBar').classList.toggle('bad', !!failure)
  const text = failure || count + ' perubahan belum disimpan'
  if ($('#saved').textContent === text) return
  $('#saved').textContent = text
  // the bar may have come up, or grown, over the field in use
  if (count) document.activeElement.closest('.field')?.scrollIntoView({ block: 'nearest' })
}

// ---- the state of the server
const happened = { in: 'masuk', back: 'tersambung lagi', out: 'keluar', 'call-failed': 'gagal nyambung kamera/suara', 'call-disconnected': 'kamera/suara putus' }
const warningAt = 0.9
function stat(id, used, max, stop) {
  const card = $(`[data-stat=${id}]`),
    meter = card.querySelector('meter')
  card.querySelector('p').replaceChildren(el('strong', number(used)), ` dari ${number(max)}`)
  meter.max = max
  meter.high = stop * warningAt
  meter.value = used
  const left = Math.max(0, max - used)
  card.querySelector('small').textContent = id === 'maxRooms' ? `Sisa ${left} ruang` : 'Sisa ' + number(left)
  card.classList.toggle('full', used >= stop)
  card.classList.toggle('near', used >= stop * warningAt)
}
const healthy = 'Server lancar'
function status({ config, usage, quota }) {
  const peak = Math.max(
    usage.requests / quota.stop,
    usage.connectionsPerDay / config.connectionsPerDay,
    usage.messagesPerDay / config.messagesPerDay,
  )
  if (peak >= 1) return 'Kuota pengunjung habis'
  if (!config.open) return 'Ruang baru dimatikan'
  if (usage.maxRooms >= config.maxRooms) return 'Ruang sudah penuh'
  if (peak >= warningAt) return 'Kuota hampir habis'
  return healthy
}

function eventRow({ at, code, what, here, device }) {
  const row = el('li', '')
  const date = new Date(at)
  const stamp = date.toLocaleString('id-ID', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit',
  })
  const time = el('time', stamp)
  time.dateTime = date.toISOString()
  const info = el('div', '')
  info.append(
    el('strong', code + ' · '),
    device && device !== 'other' ? device : 'Perangkat lain',
    ' ' + (happened[what] || what),
    el('small', here + ' orang di ruang'),
  )
  row.append(time, info)
  return row
}

async function refresh() {
  const mine = ++turn
  try {
    const { config, bounds, usage, quota, rooms, journal = [], feedback: said } = await call('state')
    if (mine !== turn) return
    $('#error').textContent = $('#alert').textContent = ''
    const title = status({ config, usage, quota })
    if ($('#todayTitle').textContent !== title) $('#todayTitle').textContent = title
    $('#todayTitle').classList.toggle('warning', title !== healthy)
    $('#emptyHint').textContent = config.open ? 'Yang lagi nobar bakal muncul di sini.' : 'Nyalakan ruang baru di pengaturan.'
    $('#updated').textContent = 'Dicek ' + new Date().toLocaleTimeString('id-ID')
    $('#remaining').textContent = 'Sisa ' + number(Math.max(0, quota.stop - usage.requests))
    $('#stop').textContent = number(quota.stop)
    stat('requests', usage.requests, quota.requests, quota.stop)
    for (const id of ['connectionsPerDay', 'messagesPerDay', 'maxRooms']) stat(id, usage[id], config[id], config[id])
    for (const input of fields()) {
      const [, min, max] = bounds[input.id] || []
      if (max) Object.assign(input, { min, max })
    }
    adopt(config)
    for (const note of document.querySelectorAll('[data-usage]')) {
      const id = note.dataset.usage,
        [, min, max] = bounds[id]
      const now = { maxRooms: 'Sekarang', connectionsPerAddress: 'Terbanyak hari ini', messagesPerAddress: 'Terbanyak hari ini' }
      note.textContent =
        `Bisa ${number(min)} sampai ${number(max)}.` +
        (id in usage ? ` ${now[id] || 'Hari ini'}: ${number(usage[id])} dari ${number(config[id])}.` : '')
    }
    const entries = journal.length ? [...journal].reverse().map(eventRow) : [el('li', 'Belum ada aktivitas.')]
    $('#journal ol').replaceChildren(...entries)
    // Keep buttons under the finger or keyboard focus when nothing changed.
    if (shownRooms !== JSON.stringify(rooms)) {
      shownRooms = JSON.stringify(rooms)
      $('#rooms').replaceChildren(...rooms.map(roomCard))
      $('#empty').hidden = rooms.length > 0
    }
    view('main')
    // not there on a server from before this feature
    if (said && said.changed !== feedback.changed) await feedbackCall()
  } catch (error) {
    if (mine !== turn) return
    problem((text) => {
      if (!$('main').hidden) {
        $('#todayTitle').textContent = 'Status belum pasti'
        $('#todayTitle').classList.add('warning')
        $('#alert').textContent = text + ' Ini data terakhir yang berhasil dimuat.'
        return
      }
      $('#error').textContent = text
      $('#waitTitle').textContent = 'Belum tersambung'
      $('#wait button').hidden = false
    })(error)
  }
}
function start() {
  clearInterval(timer)
  $('#error').textContent = ''
  $('#waitTitle').textContent = 'Lagi cek server…'
  $('#wait button').hidden = true
  view('wait')
  refresh()
  // only while somebody looks: every request counts against the daily quota
  timer = setInterval(() => document.hidden || refresh(), 15000)
}
// "#key=..." signs in from a saved link; the key never reaches a server in the address
function keyFromLink() {
  if (!location.hash.startsWith('#key=')) return
  signOut()
  sessionStorage.adminKey = location.hash.slice(5)
  history.replaceState(null, '', location.pathname)
}

$('#login').onsubmit = (e) => {
  e.preventDefault()
  sessionStorage.adminKey = $('#key').value.trim()
  $('#key').value = ''
  start()
}
$('#config').oninput = () => {
  failure = ''
  mark()
}
$('#config').onsubmit = (e) => {
  e.preventDefault()
  const config = changes()
  if (!Object.keys(config).length) return
  // a field changed while its old value is on the way would be overwritten by the answer
  const lock = (on) => [...fields(), $('#save'), $('#undo')].forEach((i) => (i.disabled = on))
  lock(true)
  $('#save').textContent = 'Menyimpan…'
  failure = ''
  toast('')
  turn++ // an answer from before the change must not put the old values back
  call('config', config)
    .then(
      (now) => {
        adopt(now)
        toast('Tersimpan dan langsung berlaku.')
        refresh()
      },
      problem((text) => {
        failure = 'Gagal menyimpan. ' + text
        mark()
      }),
    )
    .finally(() => {
      lock(false)
      $('#save').textContent = 'Simpan'
    })
}
$('#feedbackState').onchange = $('#feedbackKind').onchange = () => {
  shownFeedback = 30
  listFeedback()
}
$('#feedbackMore').onclick = () => {
  shownFeedback += 30
  listFeedback()
}
$('#feedbackClear').onclick = () =>
  ask('Hapus semua yang selesai?', 'Semua masukan yang sudah selesai hilang dan tidak bisa dikembalikan.', 'Ya, hapus semua', () =>
    changeFeedback({ do: 'clear' }, 'Masukan yang selesai dihapus.'),
  )
$('#undo').onclick = () => {
  failure = ''
  for (const input of fields()) fill(input, saved)
  mark()
}
for (const b of document.querySelectorAll('[data-refresh]')) b.onclick = () => ($('main').hidden ? start() : refresh())
$('#logout').onclick = signOut
addEventListener('beforeunload', (e) => Object.keys(changes()).length && e.preventDefault())
addEventListener('hashchange', () => {
  keyFromLink()
  if (sessionStorage.adminKey && $('main').hidden) start()
})
keyFromLink()
if (sessionStorage.adminKey) start()
