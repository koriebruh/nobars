// "Kasih masukan": the dialog on the home page and in a room, and the check of what it sends, which the
// server (cloudflare/worker.js) repeats. The admin page shows the names below.
import { randomId } from './lobby.js'

export const kinds = { rusak: 'Ada yang rusak', kurang: 'Kurang apa', suka: 'Suka banget' }
export const topics = { booth: 'Photobooth', main: 'Main bareng', nonton: 'Nonton', kamera: 'Kamera & suara', lain: 'Lainnya' }
// `sendiri`: came from a page that somebody's own server sent
export const pages = { beranda: 'beranda', ruang: 'ruang', sendiri: 'server sendiri' }
export const longest = { text: 1000, name: 24 }
const site = 'https://nobars.vercel.app'

// the kind of browser and system, nothing finer
export function deviceOf(agent) {
  const first = (list) => list.find(([pattern]) => pattern.test(agent))?.[1]
  const browser = first([
    [/Edg/, 'Edge'],
    [/OPR/, 'Opera'],
    [/SamsungBrowser/, 'Samsung Internet'],
    [/Firefox|FxiOS/, 'Firefox'],
    [/Chrome|CriOS/, 'Chrome'],
    [/Safari/, 'Safari'],
  ])
  const system = first([
    [/Android/, 'Android'],
    [/iPhone/, 'iPhone'],
    [/iPad/, 'iPad'],
    [/Windows/, 'Windows'],
    [/Macintosh/, 'Mac'],
    [/Linux/, 'Linux'],
  ])
  return (browser || 'Browser lain') + ' di ' + (system || 'perangkat lain')
}

// Without control characters and marks that turn the direction of the text around. A key of a room or a
// host, as in a pasted link, never goes along, nor the part of it that fits in a field.
const clean = (text) =>
  text
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, ' ')
    .replace(/[^\P{Cc}\n]|[\u202a-\u202e\u2066-\u2069]/gu, '')
    .replace(/[a-f0-9]{16,}/gi, '[kode dihapus]')
    .trim()
// The feedback in `sent` with only the fields we know, or null when something is wrong with it.
export function readFeedback(sent) {
  const { id, kind, topic, page, version, text, name } = sent || {}
  const known = (list, value) => typeof value === 'string' && Object.hasOwn(list, value)
  if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)) return null
  if (!known(kinds, kind) || !known(topics, topic) || !known(pages, page)) return null
  if (typeof version !== 'string' || !/^\d{1,4}(\.\d{1,4}){2}$/.test(version)) return null
  if (typeof text !== 'string' || text.length > longest.text) return null
  if (typeof name !== 'string' || name.length > longest.name) return null
  const story = clean(text)
  if (!/[\p{L}\p{N}\p{P}\p{S}]/u.test(story)) return null
  return { id, kind, topic, page, version, text: story, name: clean(name).replaceAll('\n', ' ') }
}

const options = (list) => Object.entries(list).map(([value, label]) => `<option value="${value}">${label}</option>`).join('')
// Returns what opens the dialog. `ui` holds the dialog and the notice of app.js.
export function createFeedback({ modal, notify, version }) {
  // what was typed stays until it is sent, also when the dialog is closed by accident
  let draft = {}
  return () => {
    // only the site itself may send to the room server: a page from somebody's own server leads there
    if (!NOBAR_OPEN) {
      modal(
        'Kasih masukan',
        `<p>Halaman ini datang dari server sendiri, jadi masukannya ditulis di situs Nobar's. Kode ruangmu nggak ikut.</p><a class="secondary" href="${site}/?masukan=${version}" target="_blank" rel="noopener noreferrer">Buka situs Nobar's</a>`,
      )
      return
    }
    const own = /^\?masukan=([\d.]{5,14})$/.exec(location.search)?.[1]
    const from = own ? { page: 'sendiri', version: own } : { page: document.body.classList.contains('landing') ? 'beranda' : 'ruang', version }
    modal(
      'Kasih masukan',
      `<form id="feedbackForm">
<fieldset><legend>Ada cerita apa?</legend>${Object.entries(kinds)
        .map(([value, label]) => `<label><input type="radio" name="kind" value="${value}" required><img src="home/masukan-${value}.webp" alt="" width="160" height="160">${label}</label>`)
        .join('')}</fieldset>
<label>Soal apa?<select name="topic" required><option value="">Pilih dulu</option>${options(topics)}</select></label>
<label>Ceritain, ya<textarea name="text" required rows="4" maxlength="${longest.text}" placeholder="Apa yang terjadi, atau apa yang kamu mau?"></textarea></label>
<small class="count"></small>
<label>Namamu (boleh kosong)<input name="name" maxlength="${longest.name}" autocomplete="nickname"></label>
<div class="trap" aria-hidden="true"><label>Jangan diisi<input name="homepage" tabindex="-1" autocomplete="off"></label></div>
<small>Ikut terkirim: halaman (${pages[from.page]}), ${deviceOf(navigator.userAgent)}, dan versi <span></span>. Kode ruang, isi chat, dan alamat IP nggak ikut dicatat.</small>
<p role="status"></p>
<button class="primary">Kirim</button></form>`,
    )
    const form = document.querySelector('#feedbackForm'),
      { kind, topic, text, name, homepage } = form.elements,
      status = form.querySelector('[role=status]'),
      button = form.querySelector('button')
    form.querySelector('small span').textContent = from.version // it may come from the address
    kind.value = draft.kind || ''
    topic.value = draft.topic || ''
    text.value = draft.text || ''
    name.value = draft.name ?? (localStorage.nobarName || '')
    const count = () => (form.querySelector('.count').textContent = `${text.value.length} dari ${longest.text} huruf`)
    count()
    const read = (id) => (draft = { id, kind: kind.value, topic: topic.value, text: text.value, name: name.value })
    form.oninput = () => {
      read(randomId())
      status.textContent = ''
      text.setCustomValidity('')
      count()
    }
    form.onsubmit = async (e) => {
      e.preventDefault()
      if (button.disabled) return
      // sent again unchanged it keeps its id, so the server stores it once
      const sent = read(draft.id || randomId())
      const feedback = readFeedback({ ...sent, ...from })
      if (!feedback) {
        text.setCustomValidity('Tulis ceritanya dulu, ya.')
        return text.reportValidity()
      }
      const lock = (on) => {
        for (const field of form.elements) field.disabled = on
        button.textContent = on ? 'Mengirim…' : 'Kirim'
      }
      const body = JSON.stringify({ ...feedback, homepage: homepage.value })
      lock(true)
      status.textContent = 'Mengirim…'
      const problem = await fetch(NOBAR_BACKEND.replace(/^wss/, 'https') + '/feedback', {
        method: 'POST',
        body, // as plain text: the browser then needs no second request to ask whether it may
        signal: AbortSignal.timeout(12000),
      })
        .then(async (res) => (res.ok ? '' : (await res.json()).error))
        .catch(() => 'Server belum bisa dihubungi. Cek internetmu, lalu coba lagi.')
      lock(false)
      // the dialog may be closed by now, or show something else
      const visible = form.isConnected && form.closest('dialog').open
      if (problem) {
        status.textContent = `Belum terkirim. ${problem} Tulisanmu masih ada di sini.`
        if (visible) button.focus()
        else notify('Masukanmu belum terkirim. Buka lagi, tulisanmu masih ada.')
        return
      }
      if (draft === sent) draft = { name: sent.name }
      if (!visible) return notify('Masukanmu sudah terkirim. Makasih!')
      modal('Makasih, ya!', '<p id="thanks">Masukanmu sudah terkirim dan bakal dibaca yang bikin Nobar\'s.</p><button class="primary" aria-describedby="thanks">Oke</button>')
      const close = document.querySelector('#content button')
      close.onclick = () => close.closest('dialog').close()
      close.focus()
    }
  }
}
