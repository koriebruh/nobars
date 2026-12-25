;(() => {
  const origin = 'http://localhost:3000'
  const devices = navigator.mediaDevices
  if (!devices?.setCaptureHandleConfig) {
    alert('Kontrol tab perlu Chrome desktop yang mendukung Capture Handle.')
    return
  }
  if (
    !confirm(
      'Izinkan pemegang kontrol Nobar’s memakai pemutar, menggulir, dan mencari di tab ini? Gunakan tab tanpa data pribadi. Klik ikon ekstensi lagi untuk berhenti.',
    )
  )
    return

  const token = crypto.randomUUID()
  devices.setCaptureHandleConfig({ handle: token, permittedOrigins: [origin] })
  let active = false,
    ended = false
  const banner = document.createElement('button')
  banner.type = 'button'
  banner.textContent = 'Nobar’s · Memeriksa tab…'
  banner.style.cssText =
    'all:initial;position:fixed;top:10px;right:10px;z-index:2147483647;cursor:pointer;background:#402286;color:white;padding:10px 14px;border-radius:12px;font:600 14px system-ui'
  document.documentElement.append(banner)
  banner.onclick = (e) => {
    if (e.isTrusted) stop()
  }

  function stop(notify = true) {
    if (ended) return
    ended = true
    active = false
    clearInterval(timer)
    chrome.runtime.onMessage.removeListener(receive)
    window.removeEventListener('pagehide', stop)
    banner.remove()
    if (notify) chrome.runtime.sendMessage({ cmd: 'stop' }).catch(() => {})
    devices.setCaptureHandleConfig({ handle: '', permittedOrigins: [] })
  }
  function receive(msg) {
    if (msg.cmd === 'close') return stop(false)
    if (msg.cmd === 'active') {
      active = true
      banner.textContent = 'Nobar’s · Hentikan kontrol'
    }
    if (active && msg.cmd === 'input' && banner.isConnected) apply(msg.event)
  }
  chrome.runtime.onMessage.addListener(receive)
  window.addEventListener('pagehide', stop)
  const deadline = Date.now() + 8000
  let attempts = 0
  const timer = setInterval(() => {
    if (!banner.isConnected) return stop()
    if (!active && Date.now() >= deadline) {
      stop()
      alert('Tab tidak cocok. Bagikan tab ini lewat Nobar’s (pilih Tab Chrome), lalu coba lagi.')
    } else if (!active && ++attempts <= 5) {
      chrome.runtime.sendMessage({ cmd: 'retry' }).catch(() => {})
    }
  }, 700)

  const point = (n) => Number.isFinite(n) && n >= 0 && n <= 1
  const step = (n) => (Number.isFinite(n) ? Math.max(-600, Math.min(600, n)) : 0)
  const search = (el) =>
    el instanceof HTMLInputElement &&
    !el.disabled &&
    !el.readOnly &&
    (el.type === 'search' ||
      (el.type === 'text' && el.matches('[role=searchbox], [name=search_query], [name=q]'))) &&
    !el.form?.querySelector('input[type=password],input[autocomplete^="cc-"]') &&
    (!el.form || (el.form.method === 'get' && new URL(el.form.action).origin === location.origin))
  const media = () =>
    [...document.querySelectorAll('video,audio')].find((el) => el.getClientRects().length)
  const toggle = (el) => (el.paused ? el.play().catch(() => {}) : el.pause())

  function apply(event) {
    if (!event || typeof event !== 'object') return
    const { kind, x, y, dx, dy, key } = event
    if (kind === 'scroll') return window.scrollBy(step(dx), step(dy))
    if (kind === 'click' && point(x) && point(y)) {
      const el = document.elementFromPoint(x * innerWidth, y * innerHeight)
      if (!el || el === banner) return
      if (search(el)) return el.focus()
      if (el instanceof HTMLMediaElement) return toggle(el)
      const link = el.closest('a[href]')
      if (link) {
        const url = new URL(link.href, location.href)
        if (url.origin !== location.origin || url.protocol !== 'https:' || link.hasAttribute('download'))
          return
        if (confirm('Buka link dari teman? Kontrol akan berhenti.\n' + url.href))
          location.assign(url.href)
        return
      }
      // Do not relay arbitrary button clicks, form submissions or document keystrokes.
      const player = el.closest('#movie_player,.video-js,.plyr,[data-player],.html5-video-player')
      const video = player?.querySelector('video,audio')
      if (!video || el.closest('form, [contenteditable], input')) return
      if (el.closest('.ytp-mute-button,.vjs-mute-control,[data-plyr=mute]')) video.muted = !video.muted
      else if (el.closest('.ytp-progress-bar,.vjs-progress-holder') && Number.isFinite(video.duration)) {
        const box = el.closest('.ytp-progress-bar,.vjs-progress-holder').getBoundingClientRect()
        if (box.width)
          video.currentTime =
            video.duration * Math.max(0, Math.min(1, (x * innerWidth - box.left) / box.width))
      } else toggle(video)
    }
    if (kind !== 'key' || typeof key !== 'string') return
    const field = document.activeElement
    if (search(field)) {
      if (key === 'Enter') return field.form?.requestSubmit()
      const start = field.selectionStart,
        end = field.selectionEnd
      if (key === 'Backspace')
        field.setRangeText('', Math.max(0, start - (start === end ? 1 : 0)), end, 'end')
      else if (/^[^\p{C}]$/u.test(key) && field.value.length < 200)
        field.setRangeText(key, start, end, 'end')
      else return
      field.dispatchEvent(new Event('input', { bubbles: true }))
      return
    }
    const video = media()
    if (!video) return
    if (key === ' ' || key === 'k') toggle(video)
    if (key === 'm') video.muted = !video.muted
    if (key === 'ArrowLeft' || key === 'ArrowRight')
      video.currentTime = Math.max(0, video.currentTime + (key === 'ArrowLeft' ? -5 : 5))
    if (key === 'ArrowUp' || key === 'ArrowDown')
      video.volume = Math.max(0, Math.min(1, video.volume + (key === 'ArrowUp' ? 0.05 : -0.05)))
  }
  return token
})()
