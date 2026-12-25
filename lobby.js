const token = /^[a-f0-9]{32}$/
export const randomId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) => v.toString(16).padStart(2, '0')).join('')

// Invitation and creator secrets live in fragments, never in HTTP request paths.
export function enterRoom() {
  const fragment = location.hash.slice(1)
  const lobby = document.querySelector('#lobby')
  const incoming = token.test(fragment)
  if (/^host=[a-f0-9]{64}$/.test(fragment)) {
    sessionStorage.nobarCreator = fragment.slice(5)
    history.replaceState(null, '', '/')
  }
  addEventListener('hashchange', () => location.reload())
  if (incoming) {
    lobby.remove()
    document.body.classList.remove('landing')
    return Promise.resolve(fragment)
  }
  const field = document.querySelector('#inviteURL')
  document.querySelector('#joinRoom').onsubmit = (e) => {
    e.preventDefault()
    const value = field.value.trim(),
      id = value.split('#').pop()
    if (!token.test(id)) {
      field.setCustomValidity('Tempel link undangan Nobar yang lengkap.')
      field.reportValidity()
      return
    }
    location.hash = id
  }
  field.oninput = () => field.setCustomValidity('')
  const create = document.querySelector('#createRoom')
  if (NOBAR_CLOUD && !sessionStorage.nobarCreator) {
    create.hidden = true
    document.querySelector('#intro').textContent = 'Masukkan link undangan dari pembuat ruang.'
  }
  return new Promise((resolve) => {
    create.onclick = () => {
      const key = randomId()
      sessionStorage['create-' + key] = '1'
      history.replaceState(null, '', '/#' + key)
      lobby.remove()
      document.body.classList.remove('landing')
      resolve(key)
    }
  })
}
