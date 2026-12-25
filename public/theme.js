// Runs before first paint so the page never flashes the wrong theme.
let saved
try {
  saved = localStorage.getItem('nobar.theme')
} catch {}
const root = document.documentElement
root.dataset.theme = saved || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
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
