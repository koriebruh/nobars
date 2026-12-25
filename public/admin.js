// Admin page of the Cloudflare demo server (cloudflare/worker.js). Names come from strangers, so
// everything is set with textContent.
const api = 'https://nobars.koriebruh.workers.dev/admin/'
const $ = (selector) => document.querySelector(selector)
// "#key=..." signs in from a saved link; the key never reaches a server in the address
if (location.hash.startsWith('#key=')) {
  sessionStorage.adminKey = location.hash.slice(5)
  history.replaceState(null, '', location.pathname)
}
let timer, dirty
let turn = 0 // the newest question about the state: a slower, older answer is dropped
const number = (n) => n.toLocaleString('id-ID')
const fields = () => document.querySelectorAll('#config input')

async function call(path, body) {
  const key = sessionStorage.adminKey
  const res = await fetch(api + path, {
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
const el = (tag, text, className) =>
  Object.assign(document.createElement(tag), { textContent: text, className: className || '' })
function button(text, question, body) {
  const b = el('button', text)
  b.type = 'button'
  b.onclick = () => confirm(question) && call('close', body).then(refresh, show)
  return b
}
// Joining is never hidden: everybody in the room sees "Admin" arrive.
function join(room) {
  const b = el('button', 'Masuk ruang')
  b.type = 'button'
  b.onclick = () => {
    if (!confirm('Masuk ke ruang ini? Semua orang di dalamnya akan melihat "Admin" bergabung.')) return
    // opened right away, or the browser blocks it as a popup
    const tab = open('about:blank')
    call('attach', { room: room.id }).then(
      ({ room: key, token }) => {
        // the seat lives in that tab only, and the admin key does not go with it
        delete tab.sessionStorage.adminKey
        tab.sessionStorage['admin-' + key] = token
        tab.location = '/#' + key
      },
      (error) => {
        tab.close()
        show(error)
      },
    )
  }
  return b
}
function show(error) {
  if (error.stale) return
  $('#error').textContent = error.message
  if (error.status === 401) signOut()
}
function signOut() {
  delete sessionStorage.adminKey
  clearInterval(timer)
  dirty = false
  $('#saved').textContent = ''
  $('main').hidden = true
  $('#login').hidden = false
}
async function refresh() {
  const mine = ++turn
  try {
    const { config, bounds, usage, quota, rooms } = await call('state')
    if (mine !== turn) return
    $('#error').textContent = ''
    $('#login').hidden = true
    $('main').hidden = false
    $('#usage').textContent =
      `Jatah Cloudflare hari ini: sekitar ${number(usage.requests)} dari ${number(quota.requests)}. ` +
      `Di ${number(quota.stop)} pengunjung dihentikan, sisanya untuk halaman ini. Mulai lagi dari nol pukul 07.00 WIB. ` +
      'Permintaan yang sudah ditolak di depan tidak terhitung di sini, tapi tetap memakan jatah.'
    $('#spent').max = quota.requests
    $('#spent').value = usage.requests
    for (const input of fields()) {
      const [, min, max] = bounds[input.id] || []
      if (max) Object.assign(input, { min, max })
      if (!dirty) input[max ? 'value' : 'checked'] = config[input.id]
    }
    for (const note of document.querySelectorAll('[data-usage]')) {
      const id = note.dataset.usage,
        [, min, max] = bounds[id]
      const now = { maxRooms: 'Sekarang', connectionsPerAddress: 'Terbanyak hari ini', messagesPerAddress: 'Terbanyak hari ini' }
      note.textContent =
        `Bisa ${number(min)} sampai ${number(max)}.` +
        (id in usage ? ` ${now[id] || 'Hari ini'}: ${number(usage[id])} dari ${number(config[id])}.` : '')
    }
    $('#rooms').replaceChildren(
      ...rooms.map((room) => {
        const card = el('div', '', 'room')
        card.append(el('strong', `${room.title} (${room.people.length} orang)`))
        for (const p of room.people) {
          const row = el('div', '', 'person')
          row.append(
            el('span', `${p.name}${p.host ? ' (host)' : ''}${p.cam ? ' · kamera' : ''}${p.mic ? ' · mikrofon' : ''}`),
          )
          if (!p.host) row.append(button('Keluarkan', 'Keluarkan ' + p.name + '?', { room: room.id, person: p.id }))
          card.append(row)
        }
        card.append(join(room), button('Tutup ruang', 'Tutup ruang ini untuk semua orang?', { room: room.id }))
        return card
      }),
    )
    if (!rooms.length) $('#rooms').replaceChildren(el('p', 'Belum ada ruang.'))
  } catch (error) {
    show(error)
  }
}
function start() {
  clearInterval(timer)
  refresh()
  // only while somebody looks: every request counts against the daily quota
  timer = setInterval(() => document.hidden || refresh(), 15000)
}
$('#login').onsubmit = (e) => {
  e.preventDefault()
  sessionStorage.adminKey = $('#key').value.trim()
  $('#key').value = ''
  start()
}
$('#config').oninput = () => {
  dirty = true
  $('#saved').textContent = ''
}
$('#config').onsubmit = (e) => {
  e.preventDefault()
  const config = {}
  for (const input of fields()) config[input.id] = input.type === 'checkbox' ? input.checked : +input.value
  dirty = false // what is typed while this is saved is a new change
  turn++ // an answer from before the change must not put the old values back
  call('config', config).then(
    () => {
      $('#saved').textContent = 'Tersimpan dan langsung berlaku.'
      refresh()
    },
    (error) => {
      if (!error.stale) dirty = true
      show(error)
    },
  )
}
$('#logout').onclick = signOut
if (sessionStorage.adminKey) start()
