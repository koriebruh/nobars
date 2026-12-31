// "Hari jadian": counts calendar days, never hours, so time zones and summer time cannot shift it.
// The day that was picked is day 1. Kept in this browser only.
const two = (n) => String(n).padStart(2, '0')
export const day = (date) => [String(date.getFullYear()).padStart(4, '0'), two(date.getMonth() + 1), two(date.getDate())].join('-')

const lastDay = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate()
// [year, month, day], or undefined for a date that does not exist
function parse(text) {
  const [, y, m, d] = /^(\d{4})-(\d\d)-(\d\d)$/.exec(text) || []
  if (y >= 1900 && m >= 1 && m <= 12 && d >= 1 && d <= lastDay(+y, +m)) return [+y, +m, +d]
}
const number = ([y, m, d]) => Date.UTC(y, m - 1, d) / 86400000

// { day } since then, { ahead } for a date to come; `years` or `months` on an anniversary.
export function together(start, today = day(new Date())) {
  const from = parse(start),
    now = parse(today)
  if (!from || !now) return
  const days = number(now) - number(from)
  if (days < 0) return { ahead: -days }
  const months = (now[0] - from[0]) * 12 + now[1] - from[1]
  // the 31st is celebrated on the last day of a shorter month, 29 February on the 28th
  if (!months || now[2] !== Math.min(from[2], lastDay(now[0], now[1]))) return { day: days + 1 }
  return months % 12 ? { day: days + 1, months } : { day: days + 1, years: months / 12 }
}
export function describe(found) {
  if (!found) return 'Pasang tanggal jadian kalian'
  if (found.ahead) return found.ahead + ' hari lagi'
  const party = found.years ? found.years + ' tahun' : found.months ? found.months + ' bulan' : ''
  return 'Hari ke-' + found.day + (party && ' · Selamat ' + party + '!')
}
// what the photo booth writes on a card
export function cardDate() {
  const found = localStorage.nobarAnniversaryCard === '1' && together(localStorage.nobarAnniversary)
  return found?.day ? 'Hari ke-' + found.day : new Date().toLocaleDateString('id-ID', { dateStyle: 'medium' })
}

// the card on the home page: `box` holds a line of text and a button
export function mountAnniversary(box, { modal, close }) {
  const line = box.querySelector('p')
  function show() {
    const found = together(localStorage.nobarAnniversary)
    line.textContent = describe(found)
    box.classList.toggle('party', !!(found?.years || found?.months))
  }
  show()
  // the page may stay open past midnight
  const timer = setInterval(() => (box.isConnected ? show() : clearInterval(timer)), 30000)
  box.querySelector('button').onclick = () => {
    modal(
      'Hari jadian',
      `<form id="anniversaryForm"><label>Mulai tanggal berapa?<input type="date" name="date" required min="1900-01-01" max="2999-12-31"></label>
<p class="anniversaryNow" role="status"></p>
<label class="check"><input type="checkbox" name="card"> Tulis “Hari ke-…” di kartu photo booth, gantinya tanggal</label>
<p>Tanggal jadian dihitung hari ke-1. Cuma disimpan di browser ini.</p>
<div class="row"><button class="primary">Simpan</button><button type="button" class="secondary">Hapus tanggal</button></div></form>`,
    )
    const form = document.querySelector('#anniversaryForm'),
      { date, card } = form.elements,
      remove = form.querySelector('.secondary')
    date.value = parse(localStorage.nobarAnniversary) ? localStorage.nobarAnniversary : ''
    card.checked = localStorage.nobarAnniversaryCard === '1'
    remove.hidden = !localStorage.nobarAnniversary
    const preview = () => (form.querySelector('.anniversaryNow').textContent = date.value ? describe(together(date.value)) : '')
    preview()
    form.oninput = () => {
      date.setCustomValidity('')
      preview()
    }
    form.onsubmit = (e) => {
      e.preventDefault()
      const refuse = (text) => {
        date.setCustomValidity(text)
        date.reportValidity()
      }
      if (!parse(date.value)) return refuse('Pilih tanggal yang benar.')
      try {
        localStorage.nobarAnniversary = date.value
        localStorage.nobarAnniversaryCard = card.checked ? '1' : '0'
      } catch {
        return refuse('Penyimpanan browser penuh, tanggalnya gagal disimpan.')
      }
      show()
      close()
    }
    remove.onclick = () => {
      localStorage.removeItem('nobarAnniversary')
      show()
      close()
    }
  }
}
