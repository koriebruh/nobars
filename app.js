import { directSource } from './media'
import { enterRoom, planNamed, planTitle, proofOf, randomId, roomLink, pipeOf } from './lobby'
import { createVolume, heard } from './volume'
import icons from './icons'
import { createAffection, reactions } from './affection'
import { photoBooth } from './booth'
import { createAlbum } from './memories'
import { dateIdeas } from './dates'
import { createFeedback } from './feedback'
import { version } from './package.json'
import { createRTC } from './rtc'
import { createGames } from './games'
import { setupDevices } from './devices'
import { createLooks } from './looks'
import { stickers } from './scenes'
import { remember } from './storage'
import { browserUI, needsVp8, soundControl } from './browser/client'
const $ = (s) => document.querySelector(s),
  all = (s) => document.querySelectorAll(s)
const icon = (name) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  node.setAttribute('viewBox', '0 0 24 24')
  node.setAttribute('aria-hidden', 'true')
  node.classList.add('lucide', 'lucide-' + name)
  node.innerHTML = icons[name] // static markup from icons.js
  return node
}
all('[data-i]').forEach((i) => i.replaceWith(icon(i.dataset.i)))
const dialog = $('dialog'),
  content = $('#content'),
  toast = $('#toast')
// an open dialog, or the element that fills the screen, hides everything outside it
function toastHome() {
  const home = dialog.open ? dialog : document.fullscreenElement || document.body
  if (toast.parentNode !== home) home.append(toast)
}
document.addEventListener('fullscreenchange', toastHome)
dialog.addEventListener('close', toastHome)
let timer
function notify(text) {
  clearTimeout(timer)
  toast.textContent = text
  toast.hidden = false
  toastHome()
  timer = setTimeout(() => (toast.hidden = true), 4000)
}
function modal(title, html) {
  $('dialog > h2').textContent = title
  content.innerHTML = html
  dialog.showModal()
  toastHome()
}
// What this server does not have (shared browser), or its admin switched off. Such a control stays in
// sight, crossed out by layout.css, and pressing it says why. True when it is not available.
const lacks = (what) => document.body.classList.contains('no' + what)
// Search and browsing are not offered where they cannot work; this one line stands in for them.
const lackNote = () =>
  lacks('browser')
    ? `<p class="lackNote">${lacks('search') ? 'Cari video dan browser bersama' : 'Browser bersama'} butuh server sendiri.</p>`
    : ''
function locked(what) {
  if (!lacks(what)) return false
  if (what === 'browser') {
    modal(
      'Browser bersama belum ada',
      `<p data-lacks="browser">Fitur ini butuh server sendiri, dan server ini belum punya. Mau pakai sekarang? Deploy sendiri di komputer atau VPS kamu. Di server demo, mungkin nanti menyusul.</p>
 <p>Nobar tetap bisa: tempel link YouTube, MP4, atau WebM.</p><button class="primary">Putar link video</button>`,
    )
    $('#content button').onclick = () => {
      dialog.close()
      $('#source').click()
      $('#content input')?.focus()
    }
    return true
  }
  const label = { chat: 'Chat', booth: 'Photo booth', share: 'Berbagi layar' }[what]
  modal(
    label + ' sedang dimatikan',
    `<p data-lacks="${what}">${label} dimatikan admin server untuk sementara. Tombolnya menyala lagi sendiri begitu admin mengaktifkannya.</p><button class="primary">Oke</button>`,
  )
  $('#content button').onclick = () => dialog.close()
  return true
}
$('#close').onclick = () => dialog.close()
dialog.onclick = (e) => {
  if (e.target === dialog) dialog.close()
}
function newRoom() {
  history.replaceState(null, '', '/')
  location.reload()
}
const canShare = !!navigator.mediaDevices?.getDisplayMedia // no phone has it
const album = createAlbum({ modal, notify })
const feedback = createFeedback({ modal, notify, version })
// `host`: a scheduled link whose room may not be open yet. `boothFirst`: came for the photo booth.
let { key, server, creatorKey, host, waited, booth: boothFirst } = await enterRoom({ modal, album, feedback, close: () => dialog.close() })
let invitation = roomLink({ key, server })
all('.invite').forEach(
  (b) =>
    (b.onclick = () => {
      modal(
        'Undang teman',
        `<p>Siapa pun dengan link ini bisa masuk selama masih ada tempat. Maksimal ${maxUsers} orang.</p><input readonly><button class="primary">Salin link</button>${navigator.share ? '<button class="secondary">Bagikan</button>' : ''}`,
      )
      if (navigator.share)
        $('#content .secondary').onclick = () =>
          navigator.share({ title: "Nobar's", text: 'Nobar bareng, yuk!', url: invitation }).catch(() => {})
      $('#content input').value = invitation
      $('#content button').onclick = async () => {
        try {
          await navigator.clipboard.writeText(invitation)
          dialog.close()
          notify('Link disalin')
        } catch {
          $('#content input').select()
          $('#content button').textContent = 'Salin manual dari kolom di atas'
        }
      }
    }),
)
let name = localStorage.nobarName || 'Kamu',
  peers = new Map(), // the other people in the room, by id
  maxUsers = 4,
  myId,
  local = { cam: false, mic: false, screen: false },
  remoteScreen = false,
  ice,
  ws,
  done = false,
  offset = 0
const send = (m) => {
  if (ws?.readyState === 1) ws.send(JSON.stringify(m))
}
// what the server calls a room that nobody named (rooms.mjs)
const NEW_ROOM = 'Movie Night'
let unnamed = false
const profile = () => send({ type: 'profile', name: name === 'Kamu' ? 'Teman' : name, ...local, sticker: rtc.worn() })
function edit(room) {
  modal(
    room ? 'Nama ruang' : 'Nama kamu',
    '<form><input required><button class="primary">Simpan</button></form>',
  )
  const input = $('#content input')
  input.maxLength = room ? 36 : 24
  input.value = room ? $('#room span').textContent : name
  input.select()
  $('#content form').onsubmit = (e) => {
    e.preventDefault()
    const value = input.value.trim()
    if (!value) return
    if (room) {
      if (value === NEW_ROOM && !server) planNamed(key)
      send({ type: 'title', title: value })
    } else {
      name = value
      remember('nobarName', name)
      profile()
      render()
    }
    dialog.close()
  }
}
$('#room').onclick = () => edit(true)
$('#me').onclick = () => edit(false)
$('#people').onclick = () => {
  modal('Peserta', '<div></div><button class="secondary">Undang teman</button>')
  $('#content div').textContent = [name, ...[...peers.values()].map((p) => p.name)].join(' · ')
  $('#content button').onclick = () => $('#add').click()
}
const tileOf = (id) => $('#peer-' + id)
function addPeer(p) {
  peers.set(p.id, p)
  if (tileOf(p.id)) return
  const tile = Object.assign(document.createElement('div'), { className: 'tile peer', id: 'peer-' + p.id })
  tile.innerHTML =
    '<video autoplay muted playsinline hidden></video><audio class="voice" autoplay></audio><div class="peerIcon"></div><span class="tag"><i></i><span></span></span><button class="expand" title="Menu orang ini"></button>'
  tile.dataset.uid = p.uid
  const video = tile.querySelector('video'),
    voice = tile.querySelector('.voice')
  // the avatar stays until there is a picture to show, never a black card
  video.onloadeddata = () => video.classList.add('ready')
  video.onemptied = () => video.classList.remove('ready')
  // a new track, or a reconnect, keeps the volume chosen for this person
  voice.onloadstart = () => hear(tile)
  hear(tile)
  tile.querySelector('.tag i').replaceWith(icon('micOff'))
  wireMenu(tile)
  $('#other').before(tile)
  addPin(tile)
  affection.addButton(tile)
  mountDevices.route(voice)
}
function removePeer(id) {
  if (document.body.dataset.pin === 'peer-' + id) pin('')
  peers.delete(id)
  if (tileOf(id)?.contains(accessButton)) $('#self').append(accessButton)
  if (tileOf(id)) hear.stop(tileOf(id))
  tileOf(id)?.remove()
}
function paint(tile, p) {
  const tag = tile.querySelector('.tag')
  tile.querySelector('video').hidden = !p.cam
  tag.querySelector('span').textContent = p.name
  tag.classList.toggle('live', p.mic)
  tag.firstElementChild.replaceWith(icon(p.mic ? 'mic' : 'micOff'))
}
let onAir = false
function render() {
  paint($('#self'), { ...local, name })
  for (const p of peers.values()) {
    const tile = tileOf(p.id)
    paint(tile, p)
    const badge = tile.querySelector('.peerIcon')
    badge.hidden = p.cam
    badge.textContent = p.name[0]?.toUpperCase() || ''
  }
  $('#self .avatar').hidden = local.cam
  // said until camera or microphone was used once on this device
  if ((local.cam || local.mic) && !onAir) remember('nobarOnAir', '1')
  onAir ||= local.cam || local.mic || !!localStorage.nobarOnAir
  $('#offNote').hidden = onAir
  $('#other').hidden = peers.size > 0 // later invites go through the people button
  // a guest in an empty room: whoever made it is probably still in the chat app the link was sent with
  $('#alone').hidden = roles.host !== false
  // two people who do not see each other can compare it; the link itself stays private
  $('#roomCode').textContent = 'Kode ruang ' + key.slice(0, 4).toUpperCase()
  $('#people span').textContent = peers.size + 1
  document.body.dataset.count = peers.size + 1 + ($('#other').hidden ? 0 : 1)
  lounge?.()
  for (const [id, on, off, label] of [
    ['mic', 'mic', 'micOff', 'mikrofon'],
    ['cam', 'video', 'videoOff', 'kamera'],
    ['screen', 'monitorUp', 'monitorUp', 'berbagi layar'],
  ]) {
    const b = $(id === 'screen' ? '#share' : '#' + id)
    b.classList.toggle('active', local[id])
    b.replaceChildren(icon(local[id] ? on : off))
    if (id === 'screen')
      b.append(
        Object.assign(document.createElement('span'), {
          textContent: local.screen ? 'Stop share' : 'Share layar',
        }),
      )
    b.title =
      id === 'screen'
        ? local.screen
          ? 'Berhenti berbagi'
          : lacks('share')
            ? 'Berbagi layar tidak tersedia'
            : 'Bagikan layar'
        : (local[id] ? 'Matikan ' : 'Nyalakan ') + label
  }
  const sharing = local.screen || remoteScreen
  $('#startPage').hidden = !!src || sharing || web.active
  $('#screen').hidden = !sharing
  $('#controls').hidden = sharing
  $('#sync').hidden = sharing || !$('#status').classList.contains('connected')
  $('#shareTools').hidden = !sharing
  $('#shareStatus').textContent = roles.armed ? 'Kontrol tab aktif' : 'Berbagi layar'
  $('#shareMute').hidden = $('#shareVolume').hidden = !remoteScreen
  $('#big').hidden = sharing || playing()
  navigation()
}
const rtc = createRTC({
  send,
  localVideo: $('#local'),
  videoFor: (id) => tileOf(id)?.querySelector('video'),
  audioFor: (id) => tileOf(id)?.querySelector('.voice'),
  screenVideo: $('#screen'),
  notify,
  askWithoutEffect,
  onSpeaking: (who, on) => (who === 'self' ? $('#self') : tileOf(who))?.classList.toggle('speaking', on),
  onChange: (info) => {
    if (local.screen && !info.screen) bridge('stop')
    local = info
    profile()
    render()
  },
})
// The camera is off because its background failed. Showing the room is the user's own decision.
function askWithoutEffect() {
  modal(
    'Latar belakang gagal',
    '<p>Kameramu dimatikan supaya ruanganmu tidak terlihat teman. Mau coba lagi, atau nyalakan kamera tanpa latar?</p><button class="primary">Coba lagi</button><button class="secondary">Tampilkan kamera asli</button>',
  )
  const [retry, bare] = content.querySelectorAll('button')
  retry.onclick = () => {
    dialog.close()
    if (!local.cam) rtc.toggleCam()
  }
  bare.onclick = async () => {
    dialog.close()
    await rtc.setEffect('')
    if (!local.cam) rtc.toggleCam()
  }
}
$('#mic').onclick = () => rtc.toggleMic()
$('#cam').onclick = () => rtc.toggleCam()
$('#share').onclick = () => {
  if (!local.screen && locked('share')) return
  if (web.active) return notify('Tutup sesi browser dengan tombol beranda sebelum berbagi layar.')
  return local.screen || can() ? rtc.toggleScreen() : access()
}
function chat(open) {
  if (open) document.body.classList.remove('cinema')
  document.body.classList.toggle('closed', !open)
  $('#chat').classList.toggle('active', open)
  if (open) {
    $('#chat').classList.remove('unread')
    $('#messages').scrollTop = 1e8
  }
  affection.moved()
}
$('#chat').onclick = () => {
  const closed = document.body.classList.contains('closed')
  if (!locked('chat')) return chat(closed)
  // the panel also holds the room's name and the people in it
  const panel = Object.assign(document.createElement('button'), {
    className: 'secondary',
    textContent: closed ? 'Buka panel ruang' : 'Tutup panel ruang',
  })
  panel.onclick = () => {
    dialog.close()
    chat(closed)
  }
  content.append(panel)
}
$('#hide').onclick = () => chat(false)
function message(text, mine, from) {
  $('#welcome')?.remove()
  const box = $('#messages'),
    div = document.createElement('div')
  div.className = 'msg'
  div.innerHTML = '<strong><time></time></strong>'
  div.firstChild.prepend(mine ? name : from || 'Teman')
  div.querySelector('time').textContent = new Date().toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  })
  div.append(text)
  box.append(div)
  if (box.childElementCount > 250) box.firstChild.remove()
  box.scrollTop = box.scrollHeight
  if (!mine && document.body.classList.contains('closed')) $('#chat').classList.add('unread')
  if (reactions.includes(text.trim())) affection.float(text.trim(), mine ? name : from || 'Teman')
}
let unsure = []
function post(text) {
  if (locked('chat') || !text.trim()) return
  if (ws.readyState !== 1) return notify('Menunggu koneksi…')
  message(text, true)
  const id = randomId()
  unsure.push({ id, text, at: Date.now() })
  send({ type: 'chat', id, text })
  return true
}
$('#ideas').onclick = () =>
  dateIdeas({
    modal,
    close: () => dialog.close(),
    post: (text) => post(text) && (notify('Ide kencan dikirim ke chat.'), true),
  })
// the switched off field lets a press through to here
$('#composer').onclick = (e) => {
  if (locked('chat')) e.preventDefault()
}
$('#composer').onsubmit = (e) => {
  e.preventDefault()
  if (post($('#message').value)) $('#message').value = ''
}
function emojis(parent, list, fn) {
  for (const symbol of list.split(' ')) {
    const b = document.createElement('button')
    b.textContent = symbol
    b.onclick = () => fn(symbol)
    parent.append(b)
  }
}
emojis($('#reactions'), reactions.join(' '), post)
$('#emoji').onclick = () => {
  if ($('#picker')) return $('#picker').remove()
  const el = document.createElement('div')
  el.id = 'picker'
  $('aside').append(el)
  emojis(el, '🥰 😘 🤗 🙈 😭 🤣 😴 😎 🫶 🍿 🎬 💜 👍 👀 😱 🥹 ✨ 💕', (s) => {
    $('#message').value += s
    el.remove()
    $('#message').focus()
  })
}
const looks = createLooks({ rtc, notify, tile: $('#self'), popover: $('#looks') })
const mountDevices = setupDevices({
  rtc,
  notify,
  openLooks() {
    deviceMenu.hidePopover()
    looks.open()
  },
})
const affection = createAffection({
  send,
  icon,
  notify,
  may() {
    if (locked('chat')) return false
    const why = lacks('affection') ? 'Server ruang ini masih versi lama, jadi belum bisa kirim sayang.' : ws?.readyState !== 1 && 'Menunggu koneksi…'
    if (why) notify(why)
    return !why
  },
  openMenu(tile, button) {
    const who = tile.querySelector('.tag span').textContent,
      r = button.getBoundingClientRect()
    deviceMenu.replaceChildren(
      Object.assign(document.createElement('strong'), { textContent: 'Kirim sayang ke ' + who }),
      affection.row(tile.id.slice(5), who, () => deviceMenu.hidePopover()),
      Object.assign(document.createElement('p'), { textContent: 'Tahan tombol hatinya bareng-bareng, nanti hati kalian ketemu.' }),
    )
    showMenu(r.left - 180, r.bottom + 4)
  },
})
const hear = createVolume((el) => mountDevices.route(el))
$('#settings').onclick = () => {
  modal(
    'Pengaturan',
    `<button class="secondary" id="rename">Ubah nama kamu</button><p>Volume tiap teman diatur dari titik tiga di kotaknya.</p><label><input id="low" type="checkbox"> Hemat koneksi</label><p>Mode hemat membatasi kamera ke 12 fps dan berbagi layar ke 18 fps.</p>${navigator.vibrate ? '<label><input id="buzz" type="checkbox"> Getar waktu dikirimi sayang</label>' : ''}<p>Gunakan earphone untuk mengurangi gema saat nobar.</p><button class="secondary" id="feedback">Kasih masukan</button>`,
  )
  const slot = document.createElement('div')
  content.prepend(slot)
  mountDevices(slot)
  $('#low').checked = localStorage.nobarLow === '1'
  $('#low').onchange = (e) => rtc.economy(e.target.checked)
  if ($('#buzz')) {
    $('#buzz').checked = localStorage.nobarBuzz !== '0'
    $('#buzz').onchange = (e) => remember('nobarBuzz', e.target.checked ? '1' : '0')
  }
  $('#rename').onclick = () => edit(false)
  $('#feedback').onclick = feedback
}
const deviceMenu = $('#deviceMenu')
for (const kind of ['mic', 'cam'])
  $('#' + kind + 'Menu').onclick = async (e) => {
    const anchor = e.currentTarget.getBoundingClientRect()
    deviceMenu.replaceChildren()
    deviceMenu.showPopover()
    deviceMenu.style.top = 'auto'
    deviceMenu.style.bottom = innerHeight - anchor.top + 8 + 'px'
    await mountDevices.menu(deviceMenu, kind)
    deviceMenu.style.left =
      Math.max(8, Math.min(anchor.left - 60, innerWidth - deviceMenu.offsetWidth - 8)) + 'px'
    focusMenu()
  }
function exit(title) {
  done = true
  send({ type: 'exit' })
  ws.close()
  clearTimeout(giveUp)
  rtc.stop()
  booth.close()
  games.close()
  movie.pause()
  yt?.pauseVideo?.()
  modal(
    title,
    '<button class="primary">Ke beranda</button><button class="secondary">Gabung lagi</button>',
  )
  if (booth.unsaved()) {
    const b = Object.assign(document.createElement('button'), { className: 'secondary', textContent: 'Unduh foto booth' })
    b.onclick = booth.save
    content.append(b)
  }
  $('#content .primary').onclick = newRoom
  $('#content .secondary').onclick = () => location.reload()
  $('#close').hidden = true
  dialog.onclick = null
  dialog.onclose = () => dialog.showModal()
}
$('#leave').onclick = () => {
  modal('Keluar dari ruang?', '<button class="primary">Keluar</button>')
  $('#content button').onclick = () => exit('Kamu sudah keluar')
}
const player = $('#player'),
  movie = $('#movie'),
  screen = $('#screen'),
  timeline = $('#timeline')
// Without the server the room looks just like an empty one, so it has to say what is going on.
let offline
function online(yes) {
  document.body.classList.toggle('offline', !yes && !host)
  if (yes) {
    clearTimeout(offline)
    offline = null
    $('#offline').replaceChildren()
    return
  }
  if (host || offline) return // the page in front of a planned room says it itself
  $('#offline').innerHTML = '<strong>Menyambung ke ruang…</strong>'
  offline = setTimeout(() => {
    $('#offline').innerHTML =
      '<strong>Belum tersambung ke ruang</strong><p>Makanya temanmu nggak kelihatan. Kami terus coba menyambung.</p><p>Kalau lama, ganti internetmu: dari Wi-Fi ke data seluler, atau sebaliknya. Matikan juga VPN dan pemblokir iklan.</p>'
  }, 9000)
}
online(false)
// Nothing works before this file is here. On a bad connection it is asked for again, or the page would hang without a word.
async function loadSync() {
  for (;;) {
    const slow = new AbortController(),
      timer = setTimeout(() => slow.abort(), 10000)
    try {
      return (await WebAssembly.instantiateStreaming(fetch('sync.wasm', { signal: slow.signal }))).instance.exports
    } catch (error) {
      console.warn('sync.wasm', error)
      await new Promise((done) => setTimeout(done, 2000))
    } finally {
      clearTimeout(timer)
    }
  }
}
const sync = await loadSync()
let yt,
  ytReady = false,
  src = null,
  state,
  blocked = false,
  seeking = false,
  roles = {},
  loaded = false
let lastWeb = '', // last shared browser page that is not itself a direct video
  returnURL = '',
  webClosed = 0
const playDirect = (source) => {
  if (can()) update(0, true, source)
}
const web = browserUI({ playDirect, sync, send, notify, access, can: () => can(), fullscreen, icon, locked, thrifty: !!pipeOf(server) })
// the end of a tap is what counts as permission; iOS does not send a click for every tap
for (const type of ['click', 'pointerup'])
  document.addEventListener(type, () => {
    for (const v of all('.peer video, .peer audio, #screen'))
      if (v.srcObject && v.paused) v.play().catch(() => {})
    stayAwake()
  })
// the shared browser is a canvas, so a phone does not know anything is playing and locks itself
let wake
async function stayAwake() {
  if (done || document.hidden || (wake && !wake.released)) return
  if (!peers.size && !src && !web.active) return
  wake = await navigator.wakeLock?.request('screen').catch(() => undefined)
}
for (const id of ['#webSpeed', '#speed']) {
  for (const n of [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2])
    $(id).add(new Option(n + '×', String(n), n === 1, n === 1))
}
$('#speed').onchange = (e) => update(at(), state.play, src, +e.target.value)
const youtube = () => src?.startsWith('yt:')
const duration = () => (youtube() ? yt?.getDuration?.() || 0 : movie.duration || (!src ? 120 : 0))
const current = () => (youtube() ? yt?.getCurrentTime?.() || 0 : movie.currentTime)
const playing = () => state?.play && !blocked
const target = () =>
  sync.target(
    state.pos,
    Date.now() + offset - state.at,
    state.play ? 1 : 0,
    duration() || Infinity,
    state.speed || 1,
  )
const at = () => ((youtube() ? ytReady : loaded) && !blocked ? current() : target())
const can = () => roles.control && !roles.shared
function update(pos, play, url = src, speed = url === src ? state.speed || 1 : 1) {
  if (!can()) return notify('Kontrol dipegang temanmu')
  send({ type: 'state', src: url, pos, play, speed })
}

function toggle() {
  if (blocked && state.play) {
    blocked = false
    return apply(true)
  }
  if (!can()) return access()
  update(duration() && at() >= duration() - 0.2 ? 0 : at(), !state.play)
}
function load(url) {
  src = url
  blocked = false
  loaded = false
  movie.pause()
  movie.removeAttribute('src')
  movie.load()
  yt?.destroy?.()
  yt = null
  ytReady = false
  player.classList.toggle('ambient', !src)
  player.classList.toggle('demo', src === 'demo')
  $('#startPage').hidden = !!src || !!roles.shared || web.active
  movie.hidden = youtube() || !src || src === 'demo'
  if (!src) return
  if (!youtube()) {
    movie.preload = 'metadata'
    movie.src = src === 'demo' ? 'night.m4a' : src
    return
  }
  const id = src.slice(3)
  function create() {
    if (src !== 'yt:' + id) return
    if (!$('#youtube')) {
      const node = document.createElement('div')
      node.id = 'youtube'
      player.prepend(node)
    }
    yt = new window.YT.Player('youtube', {
      videoId: id,
      host: 'https://www.youtube.com',
      playerVars: { origin: location.origin, playsinline: 1, controls: 0, disablekb: 1, fs: 0, rel: 0 },
      events: {
        onReady: (event) => {
          if (event.target !== yt) return
          ytReady = true
          volume()
          apply(true)
        },
        onAutoplayBlocked: () => {
          blocked = true
          draw()
        },
        onError: (e) => {
          if (src !== 'yt:' + id) return
          // nothing to fall back to here: keep the video, so that it can be tried again, and say why
          if (lacks('browser'))
            return notify(
              'YouTube menolak memutar video ini di sini (' + e.data + '). Pilih video lain, atau pakai server sendiri yang punya browser bersama.',
            )
          // only one person starts the fallback, or two browsers are started and one is thrown away
          if (roles.holder !== myId) return notify('YouTube gagal diputar (' + e.data + ').')
          // Embed refused: open the watch page in the shared browser instead.
          notify('Video ini tidak bisa diputar langsung. Membuka lewat browser bersama…')
          send({ type: 'ytfail', src })
          update(0, false, '')
          web.open('https://www.youtube.com/watch?v=' + id, true)
        },
        onStateChange: (e) => {
          if (e.target !== yt) return
          if (e.data === 0 && can()) update(0, false)
        },
      },
    })
  }
  if (window.YT?.Player) create()
  else {
    window.onYouTubeIframeAPIReady = create
    const tag = document.createElement('script')
    tag.src = 'https://www.youtube.com/iframe_api'
    tag.onerror = () => notify('YouTube gagal dimuat')
    document.head.append(tag)
  }
}
function apply(force) {
  if (done) return // the exit dialog is up: nothing may start playing behind it
  if (!state || !src) {
    draw()
    return
  }
  const diff = target() - current(),
    rate = sync.rate(diff),
    over = duration() && target() >= duration() - 0.2
  if (youtube()) {
    if (!ytReady) {
      draw()
      return
    }
    if (yt.getPlaybackRate() !== (state.speed || 1)) yt.setPlaybackRate(state.speed || 1)
    if (Math.abs(diff) > (force ? 0.25 : 1.4)) yt.seekTo(target(), true)
    if (!state.play) yt.pauseVideo()
    else if (!blocked && !over && yt.getPlayerState() !== 1 && yt.getPlayerState() !== 3) yt.playVideo()
  } else {
    if (!rate || (force && Math.abs(diff) > 0.08)) movie.currentTime = target()
    movie.playbackRate = (state.speed || 1) * (rate || 1)
    if (!state.play) movie.pause()
    else if (movie.paused && !blocked && !over)
      movie.play().catch((e) => {
        if (e.name === 'NotAllowedError') {
          blocked = true
          draw()
        }
      })
  }
  draw()
}
movie.onloadedmetadata = () => {
  loaded = true
  apply(true)
}
movie.onended = () => {
  if (can()) update(0, false)
}
movie.onerror = () => {
  if (src && !youtube()) notify('Video gagal dimuat. Cek link langsung MP4/WebM.')
}
function time(v) {
  v = Math.floor(v) || 0
  return Math.floor(v / 60) + ':' + String(v % 60).padStart(2, '0')
}
function draw() {
  const active = !!playing()
  if (player.classList.contains('playing') !== active) {
    player.classList.toggle('playing', active)
    $('#play').replaceChildren(icon(active ? 'pause' : 'play'))
    $('#play').title = active ? 'Jeda' : 'Putar'
  }
  $('#big').hidden = !!roles.shared || active
  if (!seeking) {
    timeline.max = duration() || 120
    timeline.value = current()
    timeline.style.setProperty('--v', (timeline.value / timeline.max) * 100 + '%')
    $('#clock').innerHTML = time(current()) + ' <b>/</b> ' + time(duration())
  }
}
setInterval(() => {
  if (playing()) draw()
}, 400)
setInterval(() => {
  if (playing() && !seeking && (youtube() || loaded) && !roles.shared) apply(false)
}, 2500)
timeline.oninput = () => {
  seeking = true
  timeline.style.setProperty('--v', (timeline.value / timeline.max) * 100 + '%')
}
timeline.onchange = () => {
  seeking = false
  update(+timeline.value, state.play)
}
for (const s of ['#big', '#play']) $(s).onclick = toggle
// on a touch screen a tap on the picture only reveals the controls
movie.onclick = () => matchMedia('(hover: hover)').matches && toggle()
// iOS only moves a slider from near its thumb, so a tap elsewhere on the timeline seeks here
timeline.addEventListener('pointerup', (e) => {
  if (e.pointerType !== 'touch' || timeline.disabled) return
  const box = timeline.getBoundingClientRect()
  timeline.value = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * timeline.max
  timeline.onchange()
})
// iPhone ignores element.volume, also inside the YouTube player, but obeys muted: silence always
// uses muted, and the sliders are hidden there. A write reads back at first and is undone by a
// later task (setVolume in WebKit's HTMLMediaElement.cpp), so the answer has to wait.
// Files from other sites cannot go through Web Audio instead: without CORS they turn silent.
const probe = new Audio()
probe.volume = 0.5
setTimeout(() => document.body.classList.toggle('fixedVolume', probe.volume !== 0.5), 100)
const volume = soundControl({
  button: $('#sound'),
  slider: $('#volume'),
  icon,
  level: 0.8,
  apply(level, muted) {
    movie.volume = level
    movie.muted = muted
    if (!ytReady) return
    yt.setVolume(Math.round(level * 100))
    // isMuted() lags behind on phones, so never ask it
    if (muted) yt.mute()
    else yt.unMute()
  },
})
// A friend's shared screen has its own control: the player's is hidden while someone shares.
soundControl({
  button: $('#shareMute'),
  slider: $('#shareVolume'),
  icon,
  level: 0.8,
  apply(level, muted) {
    screen.volume = level
    screen.muted = muted
  },
})
function fullscreen(el) {
  if (document.fullscreenElement) return document.exitFullscreen()
  if (el.requestFullscreen) return el.requestFullscreen().catch(() => notify('Layar penuh tidak tersedia'))
  // iPhone has no fullscreen for anything but a camera video: fill the page instead
  const camera = el.classList.contains('tile') && el.querySelector('video')
  if (camera?.webkitEnterFullscreen) return camera.webkitEnterFullscreen()
  el.classList.add('fill')
  el.append(exitFull)
}
function unfill() {
  document.querySelector('.fill')?.classList.remove('fill')
  if (!document.fullscreenElement) exitFull.remove()
}
// One exit button that follows whatever element is fullscreen (player, browser, camera)
const exitFull = document.createElement('button')
exitFull.id = 'exitFull'
exitFull.title = 'Keluar layar penuh'
exitFull.append(icon('minimize'), 'Keluar layar penuh')
exitFull.onclick = (e) => {
  e.stopPropagation()
  if (document.fullscreenElement) document.exitFullscreen()
  else unfill()
}
document.addEventListener('fullscreenchange', () => {
  if (document.fullscreenElement) document.fullscreenElement.append(exitFull)
  else exitFull.remove()
  navigation()
})
function navigation() {
  const full = document.fullscreenElement === player,
    watching = !!src && !web.active && !roles.shared
  $('#back').hidden = !watching || !(full || can())
  lounge()
}
$('#back').onclick = async () => {
  if (!can()) return document.exitFullscreen()
  const url = returnURL,
    video = src.startsWith('yt:')
  if (document.fullscreenElement) await document.exitFullscreen()
  stageOpen = true
  update(0, false, '')
  if (url) web.open(url, true)
  else if (video) youtubeSearch()
}
$('#full').onclick = $('#shareFull').onclick = () => fullscreen(player)
$('#shareStatus').onclick = () => access()
$('#theater').onclick = () => chat(!document.body.classList.toggle('cinema'))
// YouTube search runs on the server: no shared browser needed to find a video.
let ytQuery = '',
  ytItems = [],
  ytTimer
const ytPage = () =>
  'https://www.youtube.com/results?search_query=' + encodeURIComponent(ytQuery)
function ytShow(error) {
  clearTimeout(ytTimer)
  const box = $('#ytResults')
  if (!box) return
  box.replaceChildren()
  const note = (text) => box.append(Object.assign(document.createElement('p'), { textContent: text }))
  for (const item of ytItems) {
    if (!/^[\w-]{11}$/.test(item.id)) continue
    const card = document.createElement('button'),
      img = document.createElement('img'),
      title = document.createElement('strong'),
      info = document.createElement('small')
    card.type = 'button'
    img.src = 'https://i.ytimg.com/vi/' + item.id + '/mqdefault.jpg'
    img.alt = ''
    img.loading = 'lazy'
    title.textContent = item.title
    info.textContent = [item.channel, item.duration].filter(Boolean).join(' · ')
    card.append(img, title, info)
    card.onclick = () => {
      dialog.close()
      playDirect('yt:' + item.id)
    }
    box.append(card)
  }
  if (!error && box.childElementCount) return
  note(error || 'Tidak ada hasil.')
  if (lacks('browser')) return
  const fallback = Object.assign(document.createElement('button'), {
    type: 'button',
    className: 'secondary browseSearch',
    textContent: 'Cari lewat browser bersama',
  })
  fallback.onclick = () => {
    dialog.close()
    web.open(ytPage(), true)
  }
  box.append(fallback)
}
function youtubeSearch() {
  if (!can()) return access()
  // a link can still be pasted there
  if (lacks('search')) return $('#source').click()
  modal(
    'YouTube',
    `<form><input required maxlength="200" id="youtubeInput" placeholder="Cari judul atau tempel link YouTube" autocomplete="off"><button class="primary">Cari</button></form>
 <div id="ytResults"></div>
 ${lackNote() || '<button class="secondary" id="browseYoutube">Jelajahi YouTube di browser bersama</button>'}`,
  )
  const input = $('#youtubeInput')
  input.value = ytQuery
  input.focus()
  if (ytItems.length) ytShow()
  if ($('#browseYoutube'))
    $('#browseYoutube').onclick = () => {
      dialog.close()
      web.open('https://www.youtube.com/', true)
    }
  $('#content form').onsubmit = (e) => {
    e.preventDefault()
    const value = input.value.trim()
    if (!value) return
    const source = directSource(value)
    if (source) {
      dialog.close()
      return playDirect(source)
    }
    input.blur() // or the keyboard stays over the results
    ytQuery = value
    ytItems = []
    $('#ytResults').textContent = 'Mencari…'
    clearTimeout(ytTimer)
    ytTimer = setTimeout(() => ytShow('Pencarian belum dijawab server.'), 12000)
    send({ type: 'ytsearch', q: value })
  }
}
$('[data-site="https://www.youtube.com/"]').onclick = youtubeSearch
$('#pickVideo').onclick = () => $('#source').click()
$('#source').onclick = () => {
  if (!can()) return access()
  modal(
    'Pilih tontonan',
    `<form><input required maxlength="2048" placeholder="${lacks('browser') ? 'Tempel link video…' : 'Cari atau tempel link video…'}"><button class="primary">Buka</button></form>
 <p>Link YouTube, MP4, dan WebM bisa diputar langsung di semua perangkat.${lacks('browser') ? '' : ' Situs lain terbuka di browser bersama.'}</p>
 ${lacks('search') ? '' : '<button id="searchYoutube" class="secondary">Cari di YouTube</button>'}
 ${lacks('browser') ? '' : '<button id="browse" class="secondary">Beranda browser</button>'}
 ${canShare ? '<button id="tab" class="secondary">Bagikan tab dari perangkat ini</button>' : ''}
 <button id="demo" class="secondary">Langit Senja · Piano 2 menit</button>
 ${lackNote() || '<p>Halaman dan isian browser terlihat oleh semua peserta. Hindari memasukkan data pribadi. Konten DRM mungkin tidak tersedia.</p>'}`,
  )
  if ($('#searchYoutube'))
    $('#searchYoutube').onclick = () => {
      dialog.close()
      youtubeSearch()
    }
  if ($('#browse'))
    $('#browse').onclick = () => {
      dialog.close()
      update(0, false, '')
    }
  if (canShare)
    $('#tab').onclick = () => {
      dialog.close()
      $('#share').click()
    }
  $('#demo').onclick = () => {
    dialog.close()
    update(0, false, 'demo')
  }
  $('#content form').onsubmit = (e) => {
    e.preventDefault()
    const val = $('#content input').value.trim()
    dialog.close()
    let u
    try {
      u = new URL(/^https?:\/\//i.test(val) ? val : 'https://' + val)
    } catch {
      return web.open(val)
    }
    // never pass a password on, to the others or to a search
    if (u.username || u.password) return notify('Gunakan link tanpa nama pengguna atau kata sandi.')
    const source = directSource(val.replace(/^http:/i, 'https:'))
    if (source) update(0, false, source)
    else web.open(val)
  }
}
const accessButton = document.createElement('button')
accessButton.id = 'access'
accessButton.append(icon('game'), document.createElement('span'))
$('#self').append(accessButton)
function access() {
  modal('Kontrol ruang', '<p></p>')
  $('#content p').textContent =
    (roles.holder === myId
      ? 'Kamu memegang kontrol. '
      : roles.host
        ? 'Kontrol dipegang temanmu, kamu tetap bisa mengatur. '
        : 'Kontrol dipegang temanmu. ') +
    (roles.host
      ? 'Sebagai host, kamu bisa memberikan atau mengambil kembali kontrol kapan saja.'
      : roles.holder === myId
        ? 'Hanya host yang bisa memindahkan kontrol.'
        : 'Yang pegang kontrol yang memilih dan menjeda video. Mau gantian? Minta ke host.')
  function action(text, fn) {
    const b = document.createElement('button')
    b.className = 'secondary'
    b.textContent = text
    b.onclick = () => {
      fn()
      dialog.close()
    }
    content.append(b)
  }
  if (roles.host) {
    if (roles.holder !== myId) action('Ambil kembali kontrol', () => send({ type: 'grant', to: myId }))
    for (const p of peers.values())
      if (p.id !== roles.holder)
        action('Berikan kontrol ke ' + p.name, () => send({ type: 'grant', to: p.id }))
  } else if (roles.holder !== myId) action('Minta kontrol', askControl)
  if (!peers.size) action('Undang teman', () => setTimeout(() => $('#add').click()))
  if (roles.shared) {
    const note = document.createElement('p')
    note.textContent = roles.armed
      ? 'Kontrol tab aktif. Pemegang kontrol bisa klik, gulir, dan mengetik di tab yang dibagikan.'
      : 'Berbagi layar hanya untuk menonton. Untuk mengizinkan interaksi, pemilik layar perlu mengaktifkan ekstensi Nobar’s di tab yang dibagikan.'
    content.append(note)
    if (local.screen && roles.armed)
      action('Cabut izin tab', () => {
        bridge('stop')
        send({ type: 'arm', on: false })
      })
    if (roles.host || local.screen)
      // only the host may stop somebody else's screen; your own stops here
      action('Hentikan berbagi', () => (local.screen ? rtc.toggleScreen() : send({ type: 'stopShare' })))
  }
}
accessButton.onclick = access
function askControl() {
  send({ type: 'askControl' })
  notify('Permintaan kontrol dikirim ke pemilik ruang.')
}
function bridge(nobar, extra = {}) {
  window.postMessage({ nobar, ...extra }, location.origin)
}
function capture() {
  const track = local.screen && screen.srcObject?.getVideoTracks()[0]
  bridge('capture', { handle: track?.getCaptureHandle?.()?.handle || '' })
  if (track) track.oncapturehandlechange = capture
}
addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.source !== window || !local.screen) return
  if (e.data?.nobar === 'verify') capture()
  if (e.data?.nobar === 'status') send({ type: 'arm', on: e.data.active === true })
})
screen.tabIndex = 0
function interactive() {
  return roles.holder === myId && roles.shared === 'peer' && roles.armed
}
screen.onclick = (e) => {
  if (!interactive()) return fullscreen(player)
  const w = screen.videoWidth,
    h = screen.videoHeight,
    scale = Math.min(screen.clientWidth / w, screen.clientHeight / h)
  const x = 0.5 + (e.offsetX - screen.clientWidth / 2) / (w * scale),
    y = 0.5 + (e.offsetY - screen.clientHeight / 2) / (h * scale)
  send({ type: 'input', event: { kind: 'click', x, y } })
}
let lastScroll = 0
screen.onwheel = (e) => {
  if (!interactive()) return
  e.preventDefault()
  if (Date.now() - lastScroll < 32) return
  lastScroll = Date.now()
  send({ type: 'input', event: { kind: 'scroll', dx: e.deltaX, dy: e.deltaY } })
}
screen.onkeydown = (e) => {
  if (!interactive() || e.ctrlKey || e.altKey || e.metaKey || e.key === 'Tab' || e.key === 'Escape')
    return
  e.preventDefault()
  send({ type: 'input', event: { kind: 'key', key: e.key } })
}
function permissions(m) {
  roles = m
  web.permissions(m)
  $('#watchOnly').hidden = m.control
  $('#speed').disabled = !m.control
  remoteScreen = m.shared === 'peer'
  accessButton.querySelector('span').textContent = m.control || peers.size ? 'Kontrol' : 'Penonton'
  accessButton.title = 'Kontrol ruang'
  ;((m.holder !== myId && tileOf(m.holder)) || $('#self')).append(accessButton)
  timeline.disabled = !m.control
  $('#room').disabled = !m.host
  $('#source').title = m.shared ? 'Kontrol layar' : m.control ? 'Pilih tontonan' : 'Kontrol ruang'
  screen.style.cursor = interactive() ? 'pointer' : 'zoom-in'
  render()
}
document.addEventListener('keydown', (e) => {
  if (
    e.target !== document.body ||
    dialog.open ||
    roles.shared ||
    web.active ||
    !src ||
    !can() ||
    e.ctrlKey ||
    e.altKey ||
    e.metaKey
  )
    return
  if (e.code === 'Space') {
    e.preventDefault()
    toggle()
  }
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault()
    update(Math.max(0, Math.min(duration() || Infinity, at() + (e.key === 'ArrowRight' ? 5 : -5))), state.play)
  }
})
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    stayAwake()
    checkLine()
    if (state && playing()) apply(true)
  }
})
addEventListener('pageshow', () => checkLine())
addEventListener('online', () => checkLine())
// a phone that changed networks can hold a socket that is dead but not closed
let unanswered = 0,
  heardAt = 0,
  retry,
  lineTimer
function ping() {
  if (ws?.readyState !== 1) return
  if (++unanswered > 3) return hangUp()
  send({ type: 'ping', time: Date.now() })
}
// does what the browser does when it notices by itself that a socket is gone
function hangUp() {
  const dead = ws,
    lost = dead.onclose
  dead.onopen = dead.onclose = dead.onmessage = null
  dead.close()
  lost({ code: 1006 })
}
function reconnect() {
  if (done || host?.waiting) return
  clearTimeout(retry)
  connect()
}
// Back from another app, or on another network: the socket may be closed, or dead without saying so.
// Until that is found out, everybody here looks alone in the room.
function checkLine() {
  if (!ws || done || host?.waiting) return
  if (ws.readyState === 3) return reconnect()
  if (ws.readyState !== 1) return
  const asked = ws,
    since = Date.now()
  ping()
  clearTimeout(lineTimer)
  lineTimer = setTimeout(() => {
    if (ws !== asked || ws.readyState !== 1 || done || heardAt >= since) return
    hangUp()
    reconnect()
  }, 4000)
}
// what the server's admin switched off; a server that does not say has everything on
function features({ noChat, noBooth, noShare }) {
  const { classList } = document.body
  classList.toggle('nochat', noChat === true)
  classList.toggle('nobooth', noBooth === true)
  classList.toggle('noshare', noShare === true)
  $('#message').disabled = noChat === true
  $('#message').placeholder = noChat === true ? 'Chat dimatikan' : 'Ketik pesan...'
  $('#chat').title = noChat === true ? 'Chat tidak tersedia' : 'Chat'
  $('#boothOpen').title = noBooth === true ? 'Photo booth tidak tersedia' : 'Photo booth'
  if (noBooth === true) booth.close()
  games.features()
  if (noChat === true) affection.quiet()
  // an explanation still on screen is wrong once the feature is back
  const why = content.querySelector('[data-lacks]')
  if (why && !lacks(why.dataset.lacks)) dialog.close()
}
let asked = !!waited,
  retryDelay = 1200,
  giveUp
const tabId = randomId()
// The room server's address does not open on every internet connection. After a try without any answer
// the page takes the other way there (api/room.js), on its own address, and the two take turns.
let detour = false,
  unreached = 0
const pipe = pipeOf(server)
const hasDetour = NOBAR_CLOUD && (!server || !!pipe)
let missing = 0 // times in a row that a friend's server was not there
let spare
function seat(id) {
  try {
    return (localStorage[id] ??= randomId())
  } catch {
    return (spare ??= randomId()) // a full storage: the seat lasts as long as this page
  }
}
function connect() {
  if (done) return
  online(false)
  unanswered = 0
  const backend = server && !pipe
    ? 'wss://' + server + '.trycloudflare.com'
    : (!detour && NOBAR_BACKEND) || (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host
  ws = new WebSocket(backend + (detour ? '/api/room' + (pipe && '?pipe=' + pipe) : pipe ? '/pipe/' + pipe : '/room'))
  let answered = false
  // a connection that never gets an answer is given up, not waited for
  const fresh = ws
  const slow = setTimeout(() => ws === fresh && !done && hangUp(), hasDetour && !detour ? 6000 : 12000)
  // the token is a secret of one server: a link naming another one must not receive it
  const id = 'seat-' + (server ? server + '-' : '') + key
  ws.onopen = () => {
    send({
      type: 'auth',
      room: key,
      create: sessionStorage['create-' + key] === '1',
      creator: sessionStorage['create-' + key] === '1' ? sessionStorage[creatorKey] : undefined,
      // one seat per person and browser, so a new or reloaded tab never shows up twice
      // the admin page leaves a seat of its own in the tab it opens (demo server only)
      token: (!server && sessionStorage['admin-' + key]) || seat(id),
      tab: tabId,
      // a room planned here belongs to us; the secret is for our own server only
      proof: server ? undefined : proofOf(key),
      vp8: needsVp8(),
      // an automatic retry takes over its own dead socket, but never the seat of a newer tab,
      // even when that happens before the first answer
      rejoin: asked,
    })
    asked = true
  }
  ws.binaryType = 'arraybuffer'
  ws.onmessage = (e) => {
    clearTimeout(slow)
    answered = true
    unanswered = 0
    heardAt = Date.now()
    if (typeof e.data !== 'string') return web.receive(e.data)
    const m = JSON.parse(e.data)
    switch (m.type) {
      case 'init':
        clearTimeout(giveUp)
        giveUp = null
        retryDelay = 1200
        missing = 0
        if (host) {
          host.arrived()
          host = null
          history.replaceState(null, '', roomLink({ key, server }))
        }
        delete sessionStorage['create-' + key]
        if (NOBAR_CLOUD) delete sessionStorage.nobarCreator
        // a room on a friend's server is invited from the page we are on, which names that server
        if (m.publicOrigin && !server) invitation = m.publicOrigin + '/#' + key
        offset = m.now - Date.now()
        ice = m.iceServers
        myId = m.id
        unnamed = m.title === NEW_ROOM
        // a number, whatever a friend's server sends: it ends up in markup
        maxUsers = Number(m.max) || 4
        document.body.classList.toggle('nobrowser', m.noBrowser === true)
        // finding videos needs no shared browser; a server that does not say is asked, and answers
        document.body.classList.toggle('nosearch', m.noSearch === true)
        $('#startPage .lackNote')?.remove()
        $('.sites').insertAdjacentHTML('afterend', lackNote())
        if (m.noBrowser === true) {
          $('#search').placeholder = $('#search').ariaLabel = 'Tempel link YouTube, MP4, atau WebM'
          $('#searchForm button').title = 'Putar'
        }
        features(m)
        document.body.classList.toggle('noaffection', m.affection !== true)
        document.body.classList.toggle('nogames', m.games !== true)
        document.body.classList.toggle('nodrawing', m.drawing !== true)
        games.reset()
        rtc.disconnect()
        for (const id of [...peers.keys()]) removePeer(id)
        online(true)
        $('#status').classList.add('connected')
        $('#status span').textContent = 'Terhubung'
        for (const p of m.peers) {
          addPeer(p)
          rtc.connect(ice, false, p.id)
        }
        profile()
        for (const { id, text } of unsure) send({ type: 'chat', id, text })
        ping()
        render()
        if (boothFirst) $('#boothOpen').click()
        boothFirst = false
        break
      case 'join':
        addPeer(m.peer)
        rtc.connect(ice, true, m.peer.id)
        profile()
        render()
        notify(m.peer.name + ' bergabung')
        break
      case 'leave': {
        const gone = peers.get(m.id)?.name || 'Teman'
        rtc.disconnect(m.id)
        removePeer(m.id)
        // your own camera, mic and share stay as they are: the friend may be back in a moment
        notify(gone + ' keluar.')
        render()
        break
      }
      case 'profile':
        addPeer(m.peer)
        render()
        break
      case 'roles':
        rtc.sharer(m.sharer)
        permissions(m)
        // a planned room gets the title of the plan, unless somebody named it already
        if (m.host && unnamed && !server && planTitle(key)) send({ type: 'title', title: planTitle(key) })
        if (m.host) unnamed = false
        break
      case 'features':
        features(m)
        render()
        break
      case 'streamReset':
        web.reset()
        break
      case 'browser':
        if (!m.active) webClosed = Date.now()
        else if (m.url && !directSource(m.url)) lastWeb = m.url
        web.status(m)
        render()
        break
      case 'rtc':
        rtc.signal(m)
        break
      case 'input':
        if (local.screen && roles.armed) bridge('input', { event: m.event })
        break
      case 'stopShare':
        if (local.screen) rtc.toggleScreen()
        break
      // our Worker asks whether we still read (`deliver` there)
      case 'mark':
        ws.send(e.data)
        break
      case 'ping':
        unsure = unsure.filter((u) => u.at > m.time)
        offset = m.now - (Date.now() + m.time) / 2
        $('#status span').textContent = 'Terhubung · ' + (Date.now() - m.time) + ' ms'
        break
      case 'game':
        games.receive(m)
        break
      case 'booth':
        booth.start(m)
        break
      case 'askControl':
        modal('Minta kontrol', '<p></p><button class="primary">Kasih kontrol</button>')
        $('#content p').textContent = m.name + ' mau ikut ngendaliin.'
        $('#content button').onclick = () => {
          send({ type: 'grant', to: m.id })
          dialog.close()
        }
        break
      case 'ytresults':
        if (m.q !== ytQuery) break
        ytItems = m.items || []
        ytShow(m.error)
        break
      case 'chat':
        message(m.text, false, m.name)
        break
      case 'affection':
        affection.receive(m)
        break
    }
    if (m.title) {
      if (m.type === 'title') unnamed = false
      $('#room span').textContent = m.title
      document.title = "Nobar's — " + m.title
    }
    if (m.state) {
      state = m.state
      // the server closes the shared browser right before it sends the new source,
      // which may be the same video the player already had
      if (m.type === 'state') {
        returnURL = state.src && Date.now() - webClosed < 1500 ? lastWeb : ''
        webClosed = 0
      }
      $('#speed').value = String(state.speed || 1)
      if (state.src !== src || movie.error) load(state.src)
      if (!state.play) blocked = false
      apply(true)
      navigation()
    }
  }
  ws.onclose = (e) => {
    clearTimeout(slow)
    web.disconnected()
    web.status({ active: false })
    if (done) return
    if (hasDetour && e.code < 4000) {
      if (!answered) {
        if (!detour) unreached++
        detour = !detour
        if (detour) {
          clearTimeout(retry)
          retry = setTimeout(connect) // a timer, so that reconnect() can take its place
          return
        }
      } else if (unreached < 2) detour = false // it may have been one bad moment: the direct way has no time limit
    }
    // it may be restarting its connection; each try costs our own server something, so not for ever
    if (e.code === 4014 && ++missing > 14) return exit('Server temanmu sudah mati. Minta link yang baru.')
    if (e.code === 4010) return exit('Ruang ini sekarang dibuka di tab lain')
    if (e.code === 4009) return exit('Kamu dikeluarkan dari ruang oleh host')
    if (e.code === 4011) return exit('Server demo sedang tidak menerima ruang baru')
    if (e.code === 4012) return exit('Jatah harian server demo habis. Coba lagi besok.')
    if (e.code === 4013) return exit('Dikeluarkan oleh admin')
    if (e.code === 4008) return exit('Terlalu banyak permintaan. Coba gabung lagi.')
    if (e.code === 4005 && host) return host.absent(connect)
    if (e.code === 4005) return exit('Link sudah kedaluwarsa atau ruang belum dibuat')
    if (e.code === 4002 || e.code === 4003)
      return exit(e.code === 4002 ? 'Ruang sudah penuh' : 'Akses ditolak')
    if (host) return host.absent(connect, true)
    // only the calls drop; camera and mic keep running for the reconnect, but not for ever
    giveUp ??= setTimeout(() => rtc.stop(), 120000)
    if ($('#status').classList.contains('connected')) notify('Koneksi terputus, menyambung ulang…')
    online(false)
    rtc.disconnect()
    for (const id of [...peers.keys()]) removePeer(id)
    render()
    $('#status').classList.remove('connected')
    $('#status span').textContent = 'Menyambung ulang…'
    clearTimeout(retry)
    retry = setTimeout(connect, retryDelay)
    retryDelay = Math.min(15000, retryDelay * 1.7)
  }
}
setInterval(() => (document.hidden ? ping() : checkLine()), 12000)
connect()

// Touch screens have no hover, so a tap shows the player controls for a moment.
let revealTimer
$('#player').addEventListener('pointerup', (e) => {
  if (e.pointerType === 'mouse') return
  $('#player').classList.add('reveal')
  clearTimeout(revealTimer)
  revealTimer = setTimeout(() => $('#player').classList.remove('reveal'), 4000)
})

// Focus one person: they take the stage, the shared screen moves into the side. Only on this device.
function pin(who) {
  if (who && document.body.classList.contains('lounge')) {
    stageOpen = true
    lounge()
  }
  if (who) document.body.dataset.pin = who
  else delete document.body.dataset.pin
  $('#player').classList.toggle('stage', !who)
  for (const tile of all('.tile')) {
    const on = tile.id === who,
      b = tile.querySelector('.pin')
    tile.classList.toggle('stage', on)
    if (!b) continue
    b.setAttribute('aria-pressed', on)
    b.title = on ? 'Lepas pin' : 'Pin ke layar utama'
    b.replaceChildren(icon(on ? 'pinOff' : 'pin'))
  }
}
function addPin(tile) {
  const b = Object.assign(document.createElement('button'), { className: 'pin', type: 'button' })
  b.append(icon('pin'))
  b.title = 'Pin ke layar utama'
  b.setAttribute('aria-pressed', false)
  b.onclick = () => pin(document.body.dataset.pin === tile.id ? '' : tile.id)
  tile.append(b)
}
addPin($('#self'))
pin('')
$('#player').addEventListener('click', (e) => {
  if (!document.body.dataset.pin) return
  e.stopPropagation()
  pin('')
}, true)

// Nothing on the stage means the room is just the faces. The browser button pops the stage open
// in the middle, and closes whatever is on it again.
let stageOpen = false
function lounge() {
  const busy = !!src || web.active || !!roles.shared || local.screen || remoteScreen
  const resting = !stageOpen && !busy
  if (resting && document.body.dataset.pin) pin('')
  document.body.classList.toggle('lounge', resting)
  // nothing on the stage: theater mode and a filled player would leave a blank page
  const filled = document.querySelector('.fill')
  if (filled && (filled.hidden || (filled === player && (web.active || (!src && !roles.shared))))) unfill()
  if (!src || web.active || roles.shared) document.body.classList.remove('cinema')
  const button = $('#webPower')
  button.classList.toggle('active', !resting)
  button.title = lacks('browser')
    ? resting
      ? 'Browser bersama tidak tersedia'
      : 'Tutup tontonan'
    : resting
      ? 'Buka browser'
      : 'Tutup browser'
  if (button.dataset.state !== String(resting)) {
    button.dataset.state = resting
    button.replaceChildren(icon(resting ? 'globe' : 'power'))
  }
}
$('#webPower').onclick = () => {
  // right after a share stops the server has not said so yet: an empty stage is opened, not closed
  const empty = !(src || web.active || local.screen || remoteScreen || stageOpen)
  if (document.body.classList.contains('lounge') || empty) {
    if (locked('browser')) return
    stageOpen = true
    pin('')
    return lounge()
  }
  if ((src || web.active || remoteScreen) && !can()) return access()
  stageOpen = false
  if (local.screen) rtc.toggleScreen()
  if (web.active) $('#webClose').click()
  if (src) update(0, false, '')
  lounge()
}
$('#webClose').addEventListener('click', () => (stageOpen = false))
// closed by anyone in the room, the stage goes away for everyone
new MutationObserver(() => {
  if (!web.active) stageOpen = false
  lounge()
}).observe($('#web'), { attributes: true, attributeFilter: ['hidden'] })

// Right click (or the three dots, or a long press) on a person.
function menuButton(text, fn) {
  const b = Object.assign(document.createElement('button'), { type: 'button', textContent: text })
  b.onclick = () => {
    deviceMenu.hidePopover()
    fn()
  }
  deviceMenu.append(b)
}
function tileMenu(tile, x, y) {
  const self = tile.id === 'self',
    id = self ? myId : tile.id.slice(5),
    who = self ? name : tile.querySelector('.tag span').textContent
  deviceMenu.replaceChildren(Object.assign(document.createElement('strong'), { textContent: who }))
  if (!self) {
    deviceMenu.append(affection.row(id, who, () => deviceMenu.hidePopover()))
    const uid = tile.dataset.uid,
      sound = heard(uid)
    const label = Object.assign(document.createElement('label'), { className: 'volumeLabel' }),
      slider = Object.assign(document.createElement('input'), { type: 'range', min: 0, max: 200, step: 5 })
    let mute
    const show = () => {
      label.textContent = 'Volume ' + (sound.muted ? 0 : Math.round(sound.level * 100)) + '%'
      if (mute) mute.textContent = sound.muted ? 'Suarakan lagi' : 'Bisukan untukku'
    }
    slider.value = sound.muted ? 0 : sound.level * 100
    slider.style.setProperty('--v', slider.value / 2 + '%')
    slider.setAttribute('aria-label', 'Volume ' + who)
    slider.oninput = () => {
      // zero means muted, so unmuting returns to the level before
      sound.muted = !+slider.value
      if (+slider.value) sound.level = slider.value / 100
      slider.style.setProperty('--v', slider.value / 2 + '%')
      show()
      hear(tile)
    }
    show()
    deviceMenu.append(label, slider)
    menuButton('Bisukan untukku', () => {
      sound.muted = !sound.muted
      hear(tile)
    })
    mute = deviceMenu.lastElementChild
    show()
  } else {
    menuButton(local.mic ? 'Matikan mikrofon' : 'Nyalakan mikrofon', () => rtc.toggleMic())
    menuButton(local.cam ? 'Matikan kamera' : 'Nyalakan kamera', () => rtc.toggleCam())
    const mirrored = localStorage.nobarMirror !== '0'
    menuButton(mirrored ? 'Jangan cerminkan videoku' : 'Cerminkan videoku', () => {
      remember('nobarMirror', mirrored ? '0' : '1')
      $('#local').style.transform = mirrored ? 'none' : 'scaleX(-1)'
    })
    menuButton('Ganti nama', () => edit(false))
  }
  if (self && roles.holder !== myId)
    if (roles.host) menuButton('Ambil kembali kontrol', () => send({ type: 'grant', to: myId }))
    else
      menuButton('Minta kontrol', askControl)
  if (!self && roles.host)
    if (roles.holder === id) menuButton('Ambil kembali kontrol', () => send({ type: 'grant', to: myId }))
    else
      menuButton('Kasih kontrol', () => {
        send({ type: 'grant', to: id })
        notify(who + ' sekarang memegang kontrol.')
      })
  menuButton(document.body.dataset.pin === tile.id ? 'Lepas pin' : 'Pin ke layar utama', () => {
    pin(document.body.dataset.pin === tile.id ? '' : tile.id)
  })
  menuButton('Layar penuh', () => fullscreen(tile))
  if (!self && roles.host)
    menuButton('Keluarkan dari ruang', () => {
      modal('Keluarkan teman?', '<p></p><button class="primary">Keluarkan</button>')
      $('#content p').textContent = who + ' tidak bisa masuk lagi dari browser yang sama.'
      $('#content button').onclick = () => {
        send({ type: 'kick', to: id })
        dialog.close()
      }
    })
  showMenu(x, y)
}
// the menu is at the end of the page: a keyboard would never reach it. Escape goes back by itself.
function focusMenu() {
  if (deviceMenu.matches(':popover-open')) deviceMenu.querySelector('button, input, select')?.focus({ preventScroll: true })
}
function showMenu(x, y) {
  deviceMenu.showPopover()
  deviceMenu.style.bottom = 'auto'
  deviceMenu.style.left = Math.max(8, Math.min(x, innerWidth - deviceMenu.offsetWidth - 8)) + 'px'
  deviceMenu.style.top = Math.max(8, Math.min(y, innerHeight - deviceMenu.offsetHeight - 8)) + 'px'
  focusMenu()
}
function wireMenu(tile) {
  const more = tile.querySelector('.expand')
  more.title = 'Menu orang ini'
  more.replaceChildren(icon('more'))
  more.onclick = () => {
    const r = more.getBoundingClientRect()
    tileMenu(tile, r.left - 180, r.bottom + 4)
  }
  tile.oncontextmenu = (e) => {
    e.preventDefault()
    const show = () => tileMenu(tile, e.clientX, e.clientY)
    // Linux fires this on press; opening before the release would let that release dismiss the menu.
    if (e.buttons & 2) addEventListener('pointerup', () => setTimeout(show), { once: true })
    else show()
  }
}
wireMenu($('#self'))

const booth = photoBooth({
  album,
  send,
  icon,
  notify,
  mountLooks: looks.mount,
  setMirror: (on) => {
    remember('nobarMirror', on ? '1' : '0')
    $('#local').style.transform = on ? 'scaleX(-1)' : 'none'
  },
  faces: () => [
    { id: myId, self: true, video: $('#local'), name, on: local.cam, sticker: rtc.worn(), mirrored: localStorage.nobarMirror !== '0' },
    ...[...peers.values()].map((p) => ({
      id: p.id,
      name: tileOf(p.id)?.querySelector('.tag span').textContent || p.name,
      video: tileOf(p.id)?.querySelector('video'),
      on: p.cam,
      // it ends up in an address, whatever a friend's server sends
      sticker: stickers.some(([id]) => id === p.sticker) ? p.sticker : '',
    })),
  ],
})
$('#boothOpen').onclick = () => locked('booth') || booth.open()
const games = createGames({ send: (m) => ws?.readyState === 1 && (send(m), true), icon, notify, myName: () => name, people: () => [...peers.values()], lacks, chat })
$('#gameOpen').onclick = () => {
  if (!lacks('games')) return games.toggle()
  modal('Main bareng belum ada', '<p data-lacks="games">Server ruang ini masih versi lama. Begitu server diperbarui, tombolnya langsung bisa dipakai.</p><button class="primary">Oke</button>')
  $('#content button').onclick = () => dialog.close()
}
lounge()

// The floating dock comes back when the pointer nears the bottom edge or the handle is tapped.
let dockTimer
function showDock() {
  document.body.classList.add('dockOpen')
  clearTimeout(dockTimer)
  dockTimer = setTimeout(() => {
    if ($('footer').matches(':hover') || deviceMenu.matches(':popover-open')) return showDock()
    document.body.classList.remove('dockOpen')
  }, 4000)
}
$('#dockHandle').onclick = showDock
addEventListener('pointermove', (e) => e.clientY > innerHeight - 70 && showDock(), { passive: true })

// Short landscape screens start with the chat closed only when there is no room for it.
if (matchMedia('(max-height: 500px) and (orientation: landscape)').matches) chat(false)
if (!canShare) $('#share').hidden = true
