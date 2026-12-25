const store = chrome.storage.session
const roomOrigin = 'http://localhost:3000'
const deliver = (doc, msg) => chrome.tabs.sendMessage(doc.tabId, msg, { documentId: doc.id })
const badge = (tabId, text) => chrome.action.setBadgeText({ tabId, text }).catch(() => {})

async function revoke(session) {
  if (!session) return
  await store.remove('session')
  await Promise.allSettled([
    badge(session.target.tabId, ''),
    deliver(session.target, { cmd: 'close' }),
    session.room && deliver(session.room, { nobar: 'status', active: false }),
  ])
}

// Serialize state changes including teardown during navigation.
let previous = Promise.resolve()
const queue = (task) => {
  previous = previous.then(task).catch(console.warn)
}

chrome.action.onClicked.addListener((tab) =>
  queue(async () => {
    const { session, rooms = {} } = await store.get(['session', 'rooms'])
    if (session) {
      await revoke(session)
      if (session.target.tabId === tab.id) return
    }
    if (!tab.url?.startsWith('https://') || new URL(tab.url).origin === roomOrigin) {
      await badge(tab.id, 'HTTPS')
      return
    }
    const [{ documentId, result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['target.js'],
    })
    if (!result) return
    const target = { tabId: tab.id, id: documentId }
    await store.set({ session: { target, token: result, expires: Date.now() + 8000 } })
    await badge(tab.id, '…')
    for (const room of Object.values(rooms)) {
      try {
        await deliver(room, { nobar: 'verify' })
      } catch {
        delete rooms[room.tabId]
      }
    }
    await store.set({ rooms })
  }),
)

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!sender.tab || sender.frameId !== 0) return
  const tabId = sender.tab.id,
    id = sender.documentId
  queue(async () => {
    const { session, rooms = {} } = await store.get(['session', 'rooms'])
    if (id === session?.target.id && msg.cmd === 'stop') return revoke(session)
    if (id === session?.target.id && msg.cmd === 'retry' && !session.room) {
      for (const room of Object.values(rooms)) await deliver(room, { nobar: 'verify' }).catch(() => {})
      return
    }
    if (sender.origin !== roomOrigin) return
    if (msg.cmd === 'register') {
      rooms[tabId] = { tabId, id }
      return store.set({ rooms })
    }
    if (id !== rooms[tabId]?.id) return
    if (msg.cmd === 'unregister') {
      delete rooms[tabId]
      await store.set({ rooms })
    }
    if (!session) return
    if (session.room) {
      if (id !== session.room.id) return
      if (
        ['stop', 'unregister'].includes(msg.cmd) ||
        (msg.cmd === 'capture' && msg.handle !== session.token)
      )
        return revoke(session)
      if (msg.cmd === 'input') {
        try {
          await deliver(session.target, { cmd: 'input', event: msg.event })
        } catch {
          await revoke(session)
        }
      }
    } else if (msg.cmd === 'capture' && msg.handle === session.token && Date.now() < session.expires) {
      session.room = rooms[tabId]
      await store.set({ session })
      try {
        await deliver(session.target, { cmd: 'active' })
        await deliver(session.room, { nobar: 'status', active: true })
        await badge(session.target.tabId, 'ON')
      } catch {
        await revoke(session)
      }
    }
  })
})

function cleanup(tabId) {
  queue(async () => {
    const { session, rooms = {} } = await store.get(['session', 'rooms'])
    if (session && [session.target.tabId, session.room?.tabId].includes(tabId)) await revoke(session)
    if (rooms[tabId]) {
      delete rooms[tabId]
      await store.set({ rooms })
    }
  })
}
chrome.tabs.onRemoved.addListener(cleanup)
chrome.tabs.onUpdated.addListener((id, changes) => {
  if (changes.status === 'loading') cleanup(id)
})
