// Logical tabs on one Firefox page: each tab is only a URL history, restored with goto on switch.
import { randomUUID } from 'node:crypto'

const MAX_TABS = 6
const MAX_HISTORY = 50
const OPTS = { waitUntil: 'commit', timeout: 20000 }

import { BLOCKED } from './filter.mjs'
// The checks of session.mjs again, for what the page itself asks for.
// DNS and IP checks are enforced by the egress relay.
function publicURL(value) {
  if (typeof value !== 'string' || value.length > 4096) return
  try {
    const u = new URL(value)
    const h = u.hostname
    if (
      u.protocol === 'https:' &&
      !u.port &&
      !u.username &&
      !u.password &&
      h.includes('.') &&
      !h.startsWith('[') &&
      !/^[\d.]+$/.test(h) &&
      !/(\.|\.localhost|\.local|\.internal)$/.test(h) &&
      u.href.length <= 4096
    )
      return u.href
  } catch {}
}

const clean = (s) =>
  String(s)
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .slice(0, 200)

export async function createTabs(context, firstPage, status) {
  const page = firstPage
  let nextId = 1
  const newTab = (url) => ({ id: nextId++, urls: url ? [url] : [], i: url ? 0 : -1, title: '' })
  const tabs = [newTab(publicURL(page.url()))]
  let selected = tabs[0]
  let shield = true,
    loading = false,
    pending = false,
    seq = 0

  const urlOf = (t) => t.urls[t.i] ?? ''
  const emit = (error) =>
    status({
      tabs: tabs.map((t) => ({ id: t.id, url: urlOf(t), title: t.title })),
      selected: selected.id,
      shield,

      url: urlOf(selected),
      loading,
      ...(error && { error }),
    })

  async function refreshTitle() {
    const tab = selected,
      at = seq
    const title = await page.title().catch(() => null)
    if (title === null || tab !== selected || at !== seq || pending) return
    if (tab.title !== clean(title)) {
      tab.title = clean(title)
      emit()
    }
  }

  function push(tab, url) {
    tab.urls.splice(tab.i + 1, Infinity, url)
    if (tab.urls.length > MAX_HISTORY) tab.urls.shift()
    tab.i = tab.urls.length - 1
  }

  // Never awaited by command(): the worker loop must keep handling input while pages load.
  function load(reload) {
    const at = ++seq,
      tab = selected,
      url = urlOf(tab)
    pending = true
    loading = !!url
    emit()
    ;(async () => {
      try {
        if (reload && page.url() === url) await page.reload(OPTS)
        else await page.goto(url || 'about:blank', OPTS)
        if (at !== seq) return
        pending = false
        const landed = publicURL(page.url())
        if (url && landed) tab.urls[tab.i] = landed // redirects
        emit()
        await page.waitForLoadState('domcontentloaded', { timeout: 20000 })
        if (at !== seq) return
        loading = false
        emit()
        await refreshTitle()
        if (at === seq && tab.resume?.url === urlOf(tab)) {
          const { time, y } = tab.resume
          tab.resume = null
          await page
            .evaluate(
              ({ time, y }) => {
                window.scrollTo(0, y)
                if (!Number.isFinite(time) || time < 1) return
                let tries = 0
                const timer = setInterval(() => {
                  const video = document.querySelector('video')
                  if (video && Number.isFinite(video.duration) && video.duration > time) {
                    video.currentTime = time
                    clearInterval(timer)
                  } else if (++tries > 18) clearInterval(timer)
                }, 250)
              },
              { time, y },
            )
            .catch(() => {})
        }
      } catch {
        if (at !== seq) return
        pending = loading = false
        emit('Halaman gagal dimuat. Cek alamat atau coba situs lain.')
      }
    })()
  }

  async function open(url) {
    if (tabs.length >= MAX_TABS) return emit('Maksimal 6 tab.')
    const t = selected
    await remember()
    if (t !== selected) return
    selected = newTab(url)
    tabs.push(selected)
    load()
  }

  page.on('framenavigated', (frame) => {
    if (frame !== page.mainFrame() || pending) return
    const url = publicURL(frame.url()),
      t = selected
    if (!url || url === urlOf(t)) return
    if (t.urls[t.i - 1] === url) t.i--
    else if (t.urls[t.i + 1] === url) t.i++
    else push(t, url)
    t.title = ''
    emit()
    setTimeout(refreshTitle, 500) // pushState fires no domcontentloaded
  })
  page.on('domcontentloaded', () => {
    if (pending) return
    loading = false
    emit()
    refreshTitle()
  })
  // Dismissing beforeunload would keep the old page and block tab switches.
  page.on('dialog', (d) => (d.type() === 'beforeunload' ? d.accept() : d.dismiss()).catch(() => {}))
  context.on('page', (other) => {
    if (other !== page) other.close().catch(() => {})
  })

  // The token stops page scripts from calling the binding to open tabs on their own.
  // It can be stolen, so a tab also needs a click of somebody in the room, one tab for each.
  const token = randomUUID()
  let clicked = 0
  await context.exposeBinding('__nobarOpen', (_source, key, href) => {
    const url = key === token && Date.now() - clicked < 1500 && publicURL(href)
    clicked = 0
    if (url && !(shield && BLOCKED.test(url))) open(url)
  })
  const script = (key) => {
    const openTab = window.__nobarOpen
    window.open = () => null
    window.addEventListener(
      'click',
      (e) => {
        if (!e.isTrusted || e.button !== 0) return
        const link = e.composedPath().find((n) => n.matches?.('a[href], area[href]'))
        // String(): SVG links carry an object here.
        if (String(link?.target).toLowerCase() !== '_blank') return
        e.preventDefault()
        openTab(key, String(link.href))
      },
      true,
    )
  }
  await context.addInitScript(script, token)
  await page.evaluate(script, token).catch(() => {}) // the already-open document

  // Save only a playback timestamp and scroll offset, never form fields.
  async function remember() {
    const t = selected
    if (pending || !urlOf(t)) return
    const snapshot = await Promise.race([
      page
        .evaluate(() => {
          const video = document.querySelector('video')
          return { y: scrollY, time: video && Number.isFinite(video.duration) ? video.currentTime : 0 }
        })
        .catch(() => null),
      new Promise((resolve) => setTimeout(() => resolve(null), 180)),
    ])
    if (snapshot) t.resume = { ...snapshot, url: urlOf(t) }
  }

  async function command(m) {
    const t = selected
    const url = publicURL(m.url)
    const target = tabs.find((x) => x.id === m.id)
    const invalid = () => emit('Alamat harus https publik.')
    switch (m.action) {
      case 'navigate':
        if (!url) return invalid()
        if (url !== urlOf(t)) {
          push(t, url)
          t.title = ''
        }
        return load()
      case 'back':
      case 'forward': {
        const i = t.i + (m.action === 'back' ? -1 : 1)
        if (!t.urls[i]) return
        t.i = i
        t.title = ''
        return load()
      }
      case 'reload':
        if (urlOf(t)) load(true)
        return
      case 'tabNew':
        if (m.url && !url) return invalid()
        return open(url)
      case 'tabSelect':
        if (!target || target === t) return
        await remember()
        selected = target
        return load()
      case 'tabClose': {
        if (!target || tabs.length === 1) return
        const index = tabs.indexOf(target)
        tabs.splice(index, 1)
        if (target !== t) return emit()
        selected = tabs[Math.min(index, tabs.length - 1)]
        return load()
      }
      case 'shield':
        shield = m.on === true
        return emit()
    }
  }

  emit()
  return { command, touched: () => (clicked = Date.now()) }
}
