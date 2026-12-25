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

async function call(path, body) {
  const res = await fetch(api + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + sessionStorage.adminKey },
    body: body && JSON.stringify(body),
  })
  const data = await res.json()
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
  $('#error').textContent = error.message || 'Server tidak bisa dihubungi'
  if (error.status === 401) signOut()
}
function signOut() {
  delete sessionStorage.adminKey
  clearInterval(timer)
  $('main').hidden = true
  $('#login').hidden = false
}
async function refresh() {
  try {
    const { config, usage, limits, rooms } = await call('state')
    $('#error').textContent = ''
    $('#login').hidden = true
    $('main').hidden = false
    $('#usage').textContent =
      `Hari ini (UTC): ${usage.connections}/${limits.connections} koneksi, ${usage.messages}/${limits.messages} pesan`
    if (!dirty) {
      $('#open').checked = config.open
      $('#maxRooms').value = config.maxRooms
      $('#maxUsers').value = config.maxUsers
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
$('#config').oninput = () => (dirty = true)
$('#config').onsubmit = (e) => {
  e.preventDefault()
  call('config', {
    open: $('#open').checked,
    maxRooms: +$('#maxRooms').value,
    maxUsers: +$('#maxUsers').value,
  }).then(() => {
    dirty = false
    refresh()
  }, show)
}
$('#logout').onclick = signOut
if (sessionStorage.adminKey) start()
