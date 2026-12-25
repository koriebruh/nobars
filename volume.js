// How loud each friend sounds on this device: 0 to 200 %, kept while the page is open.
// The plain <audio> element is used whenever it can do the job. Above 100 %, and on iPhone,
// where element.volume is ignored, the voice goes through a Web Audio gain instead.
const people = new Map()
export function heard(uid) {
  if (!people.has(uid)) people.set(uid, { level: 1, muted: false })
  return people.get(uid)
}

export function createVolume(route) {
  let context
  const probe = new Audio()
  probe.volume = 0.5
  // iPhone accepts the write and undoes it in a later task, so the answer has to wait
  let settable = true
  setTimeout(() => (settable = probe.volume === 0.5), 100)

  // a phone call or screen lock suspends the context: fall back to the plain element at once
  const hearAll = () => document.querySelectorAll('.tile.peer').forEach(hear)
  addEventListener('click', () => context && context.state !== 'running' && hearAll(), true)
  addEventListener('visibilitychange', () => !document.hidden && context && hearAll())

  function stopBoost(tile) {
    const boost = tile.boost
    if (!boost) return
    boost.source.disconnect()
    boost.node.disconnect()
    boost.out.pause()
    boost.out.srcObject.getTracks().forEach((t) => t.stop())
    boost.out.srcObject = null
    boost.out.remove()
    tile.boost = null
  }

  function hear(tile) {
    const voice = tile.querySelector('.voice'),
      { level, muted } = heard(tile.dataset.uid)
    tile.classList.toggle('silenced', muted || level === 0)
    const gain = !muted && voice.srcObject && level > 0 && (level > 1 || (!settable && level < 1))
    if (gain) {
      if (!context) {
        context = new AudioContext()
        context.onstatechange = hearAll
      }
      // without a running context the voice stays on the plain element, never silent
      if (context.state !== 'running') context.resume().catch(() => {})
    }
    if (!gain || context.state !== 'running') {
      stopBoost(tile)
      voice.muted = muted || level === 0
      voice.volume = Math.min(1, level)
      return
    }
    if (tile.boost?.stream !== voice.srcObject) {
      stopBoost(tile)
      const source = context.createMediaStreamSource(voice.srcObject),
        node = context.createGain(),
        sink = context.createMediaStreamDestination(),
        out = Object.assign(document.createElement('audio'), { autoplay: true, srcObject: sink.stream })
      source.connect(node).connect(sink)
      tile.append(out)
      route(out)
      tile.boost = { stream: voice.srcObject, source, node, out }
    }
    tile.boost.node.gain.value = level
    voice.muted = true
    const boost = tile.boost
    boost.out.play().catch(() => {
      // a newer boost, or none, has replaced this one: leave it alone
      if (tile.boost !== boost) return
      stopBoost(tile)
      voice.muted = false
    })
  }
  hear.stop = stopBoost
  return hear
}
