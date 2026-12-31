import { day, mountAnniversary } from './anniversary.js'
import { dateIdeas } from './dates.js'

const DAY = 86400000
// the names these had up to 1.3
try {
  for (const [old, now] of [['nobarJadian', 'nobarAnniversary'], ['nobarJadianKartu', 'nobarAnniversaryCard'], ['nobarKenangan', 'nobarMemories']])
    if (localStorage[old] !== undefined) {
      localStorage[now] ??= localStorage[old]
      localStorage.removeItem(old)
    }
} catch {} // storage is blocked, or this is not a browser
// a scheduled room stays in its maker's list, and guests keep trying to get in, this long after the start
export const keepFor = DAY / 2
export const randomId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) => v.toString(16).padStart(2, '0')).join('')

const parts = {
  key: /^([a-f0-9]{32})$/i,
  host: /^host=([a-f0-9]{64})$/,
  // the room lives on somebody's own computer, behind a tunnel of this name or our own Worker (roomServer)
  server: /^server=([a-z0-9-]{1,63}|[a-f0-9]{20}\.nobar)$/,
  at: /^at=([0-9]{8})$/, // when a scheduled room starts, in minutes since 1970
}
// What follows the # of a link, in any order. Undefined when a part we know is damaged or there twice:
// guessing could lead to the wrong server, or knock on a room that does not exist yet.
export function parseLink(fragment, now = Date.now()) {
  const link = { key: '', host: '', server: '', at: '' }
  // chat apps and people put a dot, a bracket or a word after a link; that is not part of it
  const clean = fragment.replace(/(\s|%20|%0a)[^]*$/i, '').replace(/([^a-z0-9%]|%[a-f8-9][a-f0-9])+$/i, '')
  for (const part of clean.split('&')) {
    const name = Object.keys(parts).find((name) => parts[name].test(part))
    // `amp;` and parts without a value are what a cut or badly copied link leaves behind
    if (name ? link[name] : /^(host|server|at)=|^amp;|^[^=]+$/.test(part)) return
    if (name) link[name] = parts[name].exec(part)[1].toLowerCase()
  }
  const at = link.at * 60000
  // the form goes up to a year ahead; a day more for a clock that is off
  if (at > now + 366 * DAY) return
  return { ...link, at }
}
// The name of a friend's server behind our Worker (selfhost/pipe.mjs), or ''.
export const pipeOf = (server) => (server.endsWith('.nobar') ? server.slice(0, -6) : '')
export const roomLink = ({ key, server, at }, origin = location.origin) =>
  origin + '/#' + key + (at ? '&at=' + at / 60000 : '') + (server ? '&server=' + server : '')

// The name to use, or '' when friends would see something else: the server gives Teman and Admin
// names of its own (type 'profile' in rooms.mjs, which decides), and Kamu is what we call yourself.
export function goodName(value) {
  const name = String(value ?? '').trim().slice(0, 24).trim()
  const bare = name.replaceAll('🛡', '').normalize('NFKC').replace(/[\p{Cf}\p{Mn}]/gu, '').trim()
  return bare && !/^(teman|kamu)$|^admin/i.test(bare) ? name : ''
}
// a name saved earlier is only asked again when it says nothing
const savedName = () => {
  const name = (localStorage.nobarName || '').trim()
  return name === 'Kamu' || name === 'Teman' ? '' : name
}

// 20270105T130000Z
const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, '')
const LENGTH = 2 * 3600000
export function calendarLink({ title, at, link }) {
  const url = new URL('https://calendar.google.com/calendar/render?action=TEMPLATE')
  url.searchParams.set('text', title)
  url.searchParams.set('dates', stamp(at) + '/' + stamp(at + LENGTH))
  url.searchParams.set('details', 'Masuk ruang: ' + link)
  url.searchParams.set('location', link)
  return url.href
}
export function icsFile({ key, title, at, link }, now = Date.now()) {
  const text = (value) =>
    value
      .replace(/\r\n?/g, '\n')
      .replace(/[^\P{Cc}\n]/gu, '')
      .replace(/[\\;,]/g, '\\$&')
      .replace(/\n/g, '\\n')
  // the format allows 75 bytes a line; a continued line starts with a space
  const fold = (line) => {
    let out = '',
      size = 0
    for (const char of line) {
      const bytes = new TextEncoder().encode(char).length
      if (size + bytes > 75) {
        out += '\r\n '
        size = 1
      }
      out += char
      size += bytes
    }
    return out + '\r\n'
  }
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    "PRODID:-//Nobar's//Jadwal//ID",
    'BEGIN:VEVENT',
    'UID:' + key.slice(0, 8) + '-' + at / 60000 + '@nobars',
    'DTSTAMP:' + stamp(now),
    'DTSTART:' + stamp(at),
    'DTEND:' + stamp(at + LENGTH),
    'SUMMARY:' + text(title),
    'DESCRIPTION:' + text('Masuk ruang: ' + link),
    'LOCATION:' + text(link),
    'URL:' + link,
    'END:VEVENT',
    'END:VCALENDAR',
  ]
    .map(fold)
    .join('')
}

// The key of a planned room is made from a secret that stays in this browser: whoever has it is the host,
// also when somebody else with the link opened the room first (`planned` in rooms.mjs).
export async function newPlan() {
  const secret = randomId()
  // missing on a page without https: a plain key then, as before
  if (!crypto.subtle) return { key: randomId() }
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))
  return { key: Array.from(new Uint8Array(hash, 0, 16), (v) => v.toString(16).padStart(2, '0')).join(''), secret }
}
// The rooms this browser planned: [{ key, secret, at, title }]. Being in here is the right to open the room.
export function plans(stored, now = Date.now()) {
  let list
  try {
    list = JSON.parse(stored)
  } catch {}
  return (Array.isArray(list) ? list : [])
    .filter((p) => parts.key.test(p?.key) && Number.isFinite(p.at) && typeof p.title === 'string' && p.at + keepFor > now)
    .sort((a, b) => a.at - b.at)
}
const myPlans = () => plans(localStorage.nobarSchedule)
export const proofOf = (key) => myPlans().find((p) => p.key === key)?.secret
const savePlans = (list) => (localStorage.nobarSchedule = JSON.stringify(list))
// the name for the room of a plan of this browser, as long as the server takes it
export const planTitle = (key) => {
  const plan = myPlans().find((p) => p.key === key)
  // no half an emoji at the end
  return plan && !plan.named ? plan.title.slice(0, 36).replace(/[\uD800-\uDBFF]$/, '').trim() : ''
}
// somebody chose the name a new room has: from now on it is no longer a sign of a new room
export function planNamed(key) {
  try {
    if (planTitle(key)) savePlans(myPlans().map((p) => (p.key === key ? { ...p, named: true } : p)))
  } catch {} // full storage: at worst the title comes back
}

const when = (at, options = { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }) =>
  new Intl.DateTimeFormat('id-ID', options).format(at)
export function left(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000)),
    two = (n) => String(Math.floor(n)).padStart(2, '0')
  const clock = [s / 3600, (s / 60) % 60, s % 60]
  if (s >= 86400) clock[0] %= 24
  return (s >= 86400 ? Math.floor(s / 86400) + ' hari ' : '') + clock.map(two).join(':')
}
// How long to wait before trying again when the host is not there yet. Each try costs the demo server
// one of the connections an address has per day, so after ten it is up to the person.
export const retryAfter = (tries) => (tries > 9 ? 0 : Math.min(180, 15 * 1.5 ** (tries - 1)) * 1000)

const $ = (s) => document.querySelector(s)
function leaveLobby() {
  $('#lobby').remove()
  document.body.classList.remove('landing')
}
// reads the name field of a form; false, and a word about it, when it cannot be used
function takeName(field) {
  field.setCustomValidity('')
  const name = goodName(field.value)
  if (!name) {
    field.setCustomValidity(field.value.trim() ? 'Nama itu nggak bisa dipakai. Coba nama lain, ya.' : 'Isi namamu dulu, biar kelihatan ini siapa.')
    field.reportValidity()
    return false
  }
  try {
    localStorage.nobarName = name
  } catch {
    field.setCustomValidity('Penyimpanan browser penuh, namamu gagal disimpan. Hapus data situs yang nggak dipakai, lalu coba lagi.')
    field.reportValidity()
    return false
  }
  return true
}

// The page in front of a room that was opened with a link: name, countdown, waiting for the host.
function gate(title, text) {
  delete document.documentElement.dataset.invited
  $('#home').hidden = true
  $('#gate').hidden = false
  $('#gateTitle').textContent = title
  $('#gateText').textContent = text
  for (const id of ['gateName', 'gateClock', 'gateWhen', 'gateButton']) $('#' + id).hidden = true
}
function askName(at) {
  gate('Kamu diundang nobar!', 'Siapa namamu? Ini yang kelihatan di ruang nanti.')
  const form = $('#gateName'),
    field = form.querySelector('input')
  form.hidden = false
  form.querySelector('button').textContent = at > Date.now() ? 'Lanjut' : 'Masuk ruang'
  field.oninput = () => field.setCustomValidity('')
  field.focus()
  return new Promise((done) => {
    form.onsubmit = (e) => {
      e.preventDefault()
      if (takeName(field)) done()
    }
  })
}
// nothing is sent to the server here; true when the time came, not a press on the button
function countdown(at, mine) {
  gate(
    'Nobarnya belum mulai',
    mine
      ? 'Ini jadwalmu. Kamu bisa buka ruangnya duluan.'
      : 'Biarkan halaman ini terbuka. Nanti kamu masuk sendiri begitu waktunya. Kalau host buka duluan, minta link dari dalam ruangnya.',
  )
  const clock = $('#gateClock'),
    button = $('#gateButton')
  clock.hidden = $('#gateWhen').hidden = false
  $('#gateWhen').textContent = when(at)
  button.hidden = !mine
  button.textContent = 'Buka sekarang'
  return new Promise((done) => {
    // compared with the clock every time: a laptop that slept, or a timer beyond 24 days, is still right
    const tick = () => {
      clock.textContent = left(at - Date.now())
      if (Date.now() >= at) finish(true)
    }
    const timer = setInterval(tick, 1000)
    const finish = (onTime) => {
      clearInterval(timer)
      done(onTime)
    }
    button.onclick = () => finish(false)
    tick()
  })
}
// The room of a scheduled link is not there yet, or `offline`. `connect` tries once more.
function hostWatch() {
  let tries = 0,
    timer
  return {
    // still on the page in front of the room
    waiting: false,
    absent(connect, offline) {
      this.waiting = true
      const wait = retryAfter(++tries)
      gate(
        offline ? 'Belum tersambung' : 'Host belum datang',
        offline
          ? wait
            ? 'Cek koneksi internetmu. Kami coba lagi sebentar lagi.'
            : 'Cek koneksi internetmu, lalu coba lagi.'
          : wait
          ? 'Udah waktunya, tapi ruangnya belum dibuka. Kami cek lagi sebentar-sebentar.'
          : 'Ruangnya masih belum dibuka. Coba kabari host, lalu cek lagi.',
      )
      const button = $('#gateButton')
      button.hidden = false
      button.textContent = 'Cek sekarang'
      button.disabled = true
      setTimeout(() => (button.disabled = false), 5000)
      const again = () => {
        clearTimeout(timer)
        button.disabled = true
        this.waiting = false
        connect()
      }
      button.onclick = again
      // friends who came at the same second do not all knock at the same second again
      if (wait) timer = setTimeout(again, wait * (1 + Math.random() / 5))
    },
    arrived: leaveLobby,
  }
}

function showPlan(plan, { modal }) {
  const link = roomLink(plan)
  modal(
    'Nobar terjadwal',
    `<p class="planWhen"><strong></strong><span></span></p>
<input readonly aria-label="Link undangan">
<div class="row"><button class="primary" data-do="copy">Salin link</button><button class="secondary" data-do="share">Bagikan</button></div>
<div class="row"><a class="secondary" data-do="google" target="_blank" rel="noopener noreferrer">Google Calendar</a><button class="secondary" data-do="ics">File kalender (.ics)</button></div>
<p>Ruangnya cuma bisa dibuka dari browser ini, jadi pakai perangkat yang sama dan jangan hapus data situsnya. Jadwalnya ada di “Jadwalku” di beranda.</p>`,
  )
  const q = (s) => $('#content ' + s),
    field = q('input')
  q('strong').textContent = plan.title
  q('span').textContent = when(plan.at)
  field.value = link
  q('[data-do=copy]').onclick = async (e) => {
    const button = e.currentTarget
    try {
      await navigator.clipboard.writeText(link)
      button.textContent = 'Link disalin'
    } catch {
      field.select()
      button.textContent = 'Salin manual dari kolom di atas'
    }
  }
  q('[data-do=share]').hidden = !navigator.share
  q('[data-do=share]').onclick = () =>
    navigator.share({ title: plan.title, text: `${plan.title} · ${when(plan.at)}`, url: link }).catch(() => {})
  q('[data-do=google]').href = calendarLink({ ...plan, link })
  q('[data-do=ics]').onclick = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([icsFile({ ...plan, link })], { type: 'text/calendar' }))
    a.download = 'nobar.ics'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  }
}
function askPlan(ui, changed) {
  ui.modal(
    'Jadwalkan nobar',
    `<form id="planForm">
<label>Judul<input name="title" required maxlength="60" autocomplete="off" placeholder="Misalnya: Malam minggu berdua"></label>
<div class="planTime"><label>Tanggal<input name="date" type="date" required></label><label>Jam<input name="time" type="time" required></label></div>
<p></p>
<button class="primary">Buat jadwal</button></form>`,
  )
  const form = $('#planForm'),
    { title, date, time } = form.elements
  const start = new Date()
  start.setHours(20, 0, 0, 0)
  if (start - Date.now() < 1800000) start.setDate(start.getDate() + 1)
  date.value = day(start)
  time.value = '20:00'
  date.min = day(new Date())
  date.max = day(new Date(Date.now() + 365 * DAY))
  const zone = () => {
    const at = new Date(date.value + 'T' + time.value)
    const { timeZone } = Intl.DateTimeFormat().resolvedOptions()
    const short = isNaN(at) ? '' : when(at, { timeZoneName: 'short' }).split(' ').pop()
    form.querySelector('p').textContent = `Zona waktumu: ${timeZone}${short ? ` (${short})` : ''}. Yang kamu undang melihat jamnya di zona mereka.`
  }
  zone()
  form.oninput = () => {
    title.setCustomValidity('')
    time.setCustomValidity('')
    zone()
  }
  form.onsubmit = async (e) => {
    e.preventDefault()
    const at = new Date(date.value + 'T' + time.value).getTime(),
      name = title.value.trim()
    const refuse = (field, text) => {
      field.setCustomValidity(text)
      field.reportValidity()
    }
    if (!name) return refuse(title, 'Kasih judul dulu.')
    if (!(at > Date.now())) return refuse(time, 'Waktunya sudah lewat.')
    if (at > Date.now() + 366 * DAY) return refuse(time, 'Paling jauh setahun dari sekarang.')
    if (myPlans().length >= 20) return refuse(title, 'Sudah ada 20 jadwal. Hapus satu dulu.')
    const button = form.querySelector('button')
    button.disabled = true // pressed twice is still one plan
    const plan = { ...(await newPlan()), at, title: name }
    button.disabled = false
    try {
      savePlans([...myPlans(), plan])
    } catch {
      // without it this browser could never open the room
      return refuse(title, 'Penyimpanan browser penuh, jadwalnya gagal disimpan.')
    }
    changed()
    $('dialog').close()
    showPlan(plan, ui)
  }
}

// Invitation and creator secrets live in fragments, never in HTTP request paths.
// `ui` holds the dialog of app.js.
export async function enterRoom(ui) {
  try {
    void (localStorage.length + sessionStorage.length)
  } catch {
    // names, seats and planned rooms all live there: say so instead of showing buttons that do nothing
    gate('Penyimpanan browser diblokir', 'Nobar butuh penyimpanan situs buat ingat nama dan kursimu. Izinkan cookie dan data situs untuk alamat ini di pengaturan browser, lalu muat ulang.')
    return new Promise(() => {})
  }
  const fragment = location.hash.slice(1),
    link = parseLink(fragment)
  const { key, host, server, at } = link || {}
  // a host key is only ever sent to the server its own link named
  const creatorKey = 'nobarCreator' + (server || '')
  if (host && !key) {
    sessionStorage[creatorKey] = host
    history.replaceState(null, '', server ? '/#server=' + server : '/')
  }
  addEventListener('hashchange', () => location.reload())
  for (const field of document.querySelectorAll('#lobby input[name=name]')) field.value = savedName()
  if (key) {
    const admin = !server && sessionStorage['admin-' + key]
    const mine = !server && myPlans().some((p) => p.key === key)
    // the server ignores this for a room that is already there
    if (mine) sessionStorage['create-' + key] = '1'
    if (!admin && !savedName()) await askName(at)
    // `waited`: this tab goes in by itself, so it must not push out one that is already in the room
    const waited = at > Date.now() && (await countdown(at, mine))
    const room = { key, server, creatorKey, waited }
    if (at && !mine && Date.now() - at < keepFor) {
      gate('Sebentar, ya', 'Menyambungkan ke ruang…')
      return { ...room, host: hostWatch() }
    }
    // open now, whatever the clock says: a reload goes straight back in
    if (at) history.replaceState(null, '', roomLink({ key, server }))
    leaveLobby()
    return room
  }
  return home(ui, { broken: !link, server: server || '', creatorKey })
}

// One made-up card for each game, a look at what is played inside the room: what it asks, and the back.
const samples = {
  choose: ['This or That', 'Popcorn asin atau popcorn manis?', 'Dua-duanya pilih manis. Sehati!'],
  know: ['Seberapa kenal kamu', 'Camilan apa yang selalu dia beli?', 'Keripik pedas. Tebakanmu bener!'],
  dare: ['Truth or Dare', 'Truth: kapan terakhir kamu ketawa sampai nangis?', 'Dare: tirukan ketawa temanmu 10 detik.'],
  story: ['Deep talk', 'Hal kecil apa yang bikin harimu langsung enak?', 'Di sini nggak ada skor. Gantian cerita aja.'],
  draw: ['Tebak gambar', 'Ini gambar apa, hayo?', 'Payung! Ketebak dalam 12 detik.'],
}
function mountGames(box) {
  const card = box.querySelector('.sample button'),
    faces = card.querySelectorAll('.face'),
    games = box.querySelectorAll('[data-game]')
  let turns = 0,
    game,
    asking
  // what comes is written on the side that is out of sight, then the card turns
  function show(id, question, still) {
    if (!still) turns++
    ;[game, asking] = [id, question]
    const [name, front, back] = samples[id]
    const face = faces[turns % 2]
    const line = (tag, text) => Object.assign(document.createElement(tag), { textContent: text })
    face.replaceChildren(line('small', 'Contoh · ' + name), line('strong', question ? front : back), line('small', question ? 'Pencet buat balik kartunya' : 'Pencet buat balik lagi'))
    // the drawing to guess, or the picture of the game
    if (id === 'draw' && question) face.children[0].insertAdjacentHTML('afterend', '<svg aria-hidden="true"><use href="#c-umbrella" /></svg>')
    else face.children[0].after(box.querySelector(`[data-game=${id}] img`).cloneNode())
    face.classList.toggle('answer', !question)
    faces.forEach((f) => f.setAttribute('aria-hidden', f !== face))
    card.style.setProperty('--turns', turns)
    for (const b of games) b.setAttribute('aria-pressed', b.dataset.game === id)
  }
  for (const b of games) b.onclick = () => b.dataset.game !== game && show(b.dataset.game, true)
  card.onclick = () => show(game, !asking)
  show('choose', true, true)
}
// the photos on the rope swing once, when they come into sight
function swing(box) {
  new IntersectionObserver(
    ([entry], observer) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      box.classList.add('swing')
    },
    { threshold: 0.3 },
  ).observe(box)
}

function home(ui, { broken, server, creatorKey }) {
  delete document.documentElement.dataset.invited
  const name = $('#myName'),
    field = $('#inviteURL')
  const refuse = (text) => {
    field.setCustomValidity(text)
    field.reportValidity()
  }
  name.oninput = () => name.setCustomValidity('')
  field.oninput = () => field.setCustomValidity('')
  const named = () => name.value.trim() === savedName() && !!savedName() || takeName(name)
  mountAnniversary($('#anniversary'), ui)
  mountGames($('.play'))
  swing($('.strips'))
  $('#albumOpen').onclick = ui.album.open
  $('#ideaOpen').onclick = () => dateIdeas(ui)
  $('#feedbackOpen').onclick = ui.feedback
  // somebody came for this from a page of their own server (feedback.js)
  if (location.search.startsWith('?feedback=')) ui.feedback()
  $('#joinRoom').onsubmit = (e) => {
    e.preventDefault()
    const link = parseLink(field.value.trim().split('#').pop())
    if (!link?.key) return refuse('Tempel link undangan Nobar yang lengkap.')
    if (named()) location.hash = roomLink(link).split('#')[1]
  }
  // a message in place of the introduction stays in sight, also with a date planned (home.css)
  const say = (text) => {
    $('#intro').textContent = text
    $('#intro').classList.add('says')
  }
  const open = NOBAR_OPEN && !server
  $('#demoNote').hidden = !open
  if (NOBAR_CLOUD && !open && !sessionStorage[creatorKey]) {
    $('#makeRoom').hidden = $('#boothRoom2').hidden = true
    say('Masukkan link undangan dari pembuat ruang.')
  }
  if (broken) {
    // a room made here would be another one, with nobody in it
    $('#makeRoom').hidden = $('#boothRoom2').hidden = true
    say('Link undangannya rusak atau terpotong. Minta link baru ke temanmu, ya.')
  }
  // The room is made when it starts, so the server must still be there then and must still let this
  // person make one: not a quick tunnel, and not a server that wants a host key.
  const own = !NOBAR_CLOUD && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  const canPlan = !server && (open || own)
  $('#planRoom').hidden = !canPlan
  return new Promise((resolve) => {
    const enter = (key, booth) => {
      sessionStorage['create-' + key] = '1'
      history.replaceState(null, '', roomLink({ key, server }))
      leaveLobby()
      resolve({ key, server, creatorKey, booth })
    }
    $('#createRoom').onclick = () => named() && enter(randomId())
    $('#boothRoom').onclick = $('#boothRoom2').onclick = () => named() && enter(randomId(), true)
    const list = () => {
      const mine = canPlan ? myPlans() : []
      $('#plans').hidden = !mine.length
      $('#plans ul').replaceChildren(
        ...mine.map((plan) => {
          const row = document.createElement('li')
          // the title is only ever set as text
          row.innerHTML =
            '<div><strong></strong><span></span></div><button class="primary">Buka</button><button class="secondary">Link</button><button class="secondary">Hapus</button>'
          row.querySelector('strong').textContent = plan.title
          row.querySelector('span').textContent = (plan.at < Date.now() ? 'Sudah mulai · ' : '') + when(plan.at)
          const [go, share, remove] = row.querySelectorAll('button')
          go.onclick = () => named() && enter(plan.key)
          share.onclick = () => showPlan(plan, ui)
          remove.onclick = () => {
            ui.modal('Hapus jadwal?', '<p>Link yang sudah kamu bagikan nggak bakal bisa dipakai lagi.</p><button class="primary">Hapus</button>')
            $('#content button').onclick = () => {
              savePlans(myPlans().filter((p) => p.key !== plan.key))
              $('dialog').close()
              list()
            }
          }
          return row
        }),
      )
    }
    if (localStorage.nobarSchedule) savePlans(myPlans())
    list()
    delete document.documentElement.dataset.plans
    // another tab planned or removed one
    addEventListener('storage', (e) => e.key === 'nobarSchedule' && $('#plans') && list())
    $('#planRoom').onclick = () => askPlan(ui, list)
  })
}
