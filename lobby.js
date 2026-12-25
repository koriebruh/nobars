const token = /^[a-f0-9]{32}$/
export const randomId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) => v.toString(16).padStart(2, '0')).join('')

// Invitation and creator secrets live in fragments, never in HTTP request paths.
export function enterRoom() {
  // "<room>&server=<name>": the room lives on somebody's own computer, behind a quick tunnel
  const [fragment, ...rest] = location.hash.slice(1).split('&')
  const server = /^server=([a-z0-9-]{1,63})$/.exec(rest[0] || fragment)?.[1] || ''
  const suffix = server ? '&server=' + server : ''
  // a host key is only ever sent to the server its own link named
  const creatorKey = 'nobarCreator' + server
  const lobby = document.querySelector('#lobby')
  const incoming = token.test(fragment)
  if (/^host=[a-f0-9]{64}$/.test(fragment)) {
    sessionStorage[creatorKey] = fragment.slice(5)
    history.replaceState(null, '', server ? '/#server=' + server : '/')
  }
  addEventListener('hashchange', () => location.reload())
  if (incoming) {
    lobby.remove()
    document.body.classList.remove('landing')
    return Promise.resolve({ key: fragment, server, creatorKey })
  }
  const field = document.querySelector('#inviteURL')
  document.querySelector('#joinRoom').onsubmit = (e) => {
    e.preventDefault()
    const value = field.value.trim(),
      hash = value.split('#').pop()
    if (!token.test(hash.split('&')[0])) {
      field.setCustomValidity('Tempel link undangan Nobar yang lengkap.')
      field.reportValidity()
      return
    }
    location.hash = hash
  }
  field.oninput = () => field.setCustomValidity('')
  const create = document.querySelector('#createRoom')
  const open = NOBAR_OPEN && !server
  if (open) document.querySelector('#demoNote').hidden = false
  if (NOBAR_CLOUD && !open && !sessionStorage[creatorKey]) {
    create.hidden = true
    document.querySelector('#intro').textContent = 'Masukkan link undangan dari pembuat ruang.'
  }
  return new Promise((resolve) => {
    create.onclick = () => {
      const key = randomId()
      sessionStorage['create-' + key] = '1'
      history.replaceState(null, '', '/#' + key + suffix)
      lobby.remove()
      document.body.classList.remove('landing')
      resolve({ key, server, creatorKey })
    }
  })
}
