// Some apps write the # of a link as %23, which leads to the 404 page instead of the room.
if (/^\/%23[a-f0-9]{32}/i.test(location.pathname)) location.replace('/#' + location.pathname.slice(4) + location.hash)
// Runs before first paint so the page never flashes the wrong theme.
let saved
try {
  saved = localStorage.getItem('nobar.theme')
} catch {}
const root = document.documentElement
root.dataset.theme = saved || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
// somebody with a link to a room does not see the home page flash by (lobby.js)
if (/[#&][a-f0-9]{32}(?![a-z0-9=])/i.test(location.hash)) root.dataset.invited = ''
// keeps the room for "Jadwalku", so the page does not jump when lobby.js fills it in
try {
  const plans = JSON.parse(localStorage.getItem('nobarSchedule')).filter((p) => p.at + 43200000 > Date.now()).length
  if (plans) root.dataset.plans = plans
  root.style.setProperty('--plans', plans)
} catch {}
function label() {
  const text = root.dataset.theme === 'light' ? 'Gunakan tema gelap' : 'Gunakan tema terang'
  for (const b of document.querySelectorAll('.themeToggle')) {
    b.title = text
    b.setAttribute('aria-label', text)
  }
}
addEventListener('DOMContentLoaded', label)
addEventListener('click', (e) => {
  if (!e.target.closest('.themeToggle')) return
  root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light'
  try {
    localStorage.setItem('nobar.theme', root.dataset.theme)
  } catch {}
  label()
})
