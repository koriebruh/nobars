// Match patterns in manifest.json cannot constrain the port.
if (location.origin === 'http://localhost:3000') {
  const send = (message) => chrome.runtime.sendMessage(message).catch(() => {})
  const post = (data) => window.postMessage(data, location.origin)
  let active = false
  chrome.runtime.onMessage.addListener((message) => {
    if (message.nobar === 'status') active = message.active
    if (['status', 'verify'].includes(message.nobar)) post(message)
  })
  window.addEventListener('message', ({ source, origin, data }) => {
    if (source !== window || origin !== location.origin) return
    if (data?.nobar === 'input' && active) send({ cmd: 'input', event: data.event })
    if (data?.nobar === 'capture') send({ cmd: 'capture', handle: data.handle })
    if (data?.nobar === 'stop') send({ cmd: 'stop' })
  })
  window.addEventListener('pagehide', () => send({ cmd: 'unregister' }))
  window.addEventListener('pageshow', () => send({ cmd: 'register' }))
}
