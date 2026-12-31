// Volume and mute of everything people watch: shared browser, YouTube, video file, shared screen.
// Needs the server on port 3000, but no shared browser and no network: the page is fed a made-up session.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { named } from './named.mjs'

const base = process.env.BASE_URL || 'http://localhost:3000'
const browser = await chromium.launch()
const errors = []
const step = (text) => console.log('ok', text)

async function open(url, { iphone = false, ...options }) {
  const page = await named(await (await browser.newContext(options)).newPage())
  page.setDefaultTimeout(15000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript((iphone) => {
    window.PlainContext = AudioContext
    window.WebSocket = class extends WebSocket {
      constructor(u) {
        super(u)
        window.sock = this
      }
    }
    // The real player is a cross-origin iframe. This one keeps what it was told, like the real one:
    // the volume does not touch the mute, and on iPhone the volume does nothing.
    window.YT = {
      Player: class {
        volume = 100
        muted = false
        constructor(id, { events }) {
          window.player = this
          setTimeout(() => events.onReady({ target: this }))
        }
        setVolume(v) {
          if (!iphone) this.volume = v
        }
        mute() {
          this.muted = true
        }
        unMute() {
          this.muted = false
        }
        // stale on phones, so the page must not rely on it
        isMuted = () => false
        getDuration = () => 600
        getCurrentTime = () => 1
        getPlaybackRate = () => 1
        getPlayerState = () => 1
        setPlaybackRate() {}
        seekTo() {}
        playVideo() {}
        pauseVideo() {}
        destroy() {}
      },
    }
    if (!iphone) return
    // iPhone: element.volume takes a write, then a later task puts it back to 1
    const written = new WeakMap()
    Object.defineProperty(HTMLMediaElement.prototype, 'volume', {
      get() {
        return written.get(this) ?? 1
      },
      set(v) {
        written.set(this, v)
        setTimeout(() => written.delete(this))
      },
    })
    // and sound starts only from a finished tap: a touch pointerdown does not count
    // (not navigator.userActivation: Playwright's evaluate counts as a gesture too)
    let tapped = -Infinity
    addEventListener('click', (e) => e.isTrusted && (tapped = performance.now()), true)
    const allowed = () => performance.now() - tapped < 1000
    window.AudioContext = class extends AudioContext {
      constructor(...args) {
        super(...args)
        super.suspend()
      }
      resume() {
        return allowed() ? super.resume() : new Promise(() => {})
      }
    }
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      return this.id !== 'webAudio' || allowed()
        ? play.call(this)
        : Promise.reject(new DOMException('blocked', 'NotAllowedError'))
    }
  }, iphone)
  await page.goto(url)
  if (await page.locator('#createRoom:visible').count()) await page.click('#createRoom')
  await page.waitForSelector('.connected', { state: 'attached' })
  await page.waitForTimeout(500) // the first messages, and the check for a fixed volume
  return page
}
const receive = (page, message) =>
  page.evaluate((m) => window.sock.onmessage({ data: JSON.stringify(m) }), message)

// A session of the shared browser that plays a steady tone, sent the way the server sends it.
async function tone(page) {
  await page.evaluate(async () => {
    const packets = []
    const encoder = new AudioEncoder({
      output(chunk) {
        const data = new Uint8Array(chunk.byteLength + 1)
        data[0] = 2
        chunk.copyTo(data.subarray(1))
        packets.push(data.buffer)
      },
      error: (e) => console.error(e),
    })
    encoder.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2 })
    const frames = 960
    for (let n = 0; n < 50; n++) {
      const data = new Float32Array(frames * 2)
      for (let i = 0; i < frames; i++)
        data[i] = data[i + frames] = 0.5 * Math.sin((2 * Math.PI * 440 * (n * frames + i)) / 48000)
      const timestamp = n * 20000
      encoder.encode(
        new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: frames, numberOfChannels: 2, timestamp, data }),
      )
    }
    await encoder.flush()
    const start = performance.now()
    let sent = 0
    window.feed = setInterval(() => {
      while (sent * 20 < performance.now() - start) window.sock.onmessage({ data: packets[sent++ % packets.length] })
    }, 10)
  })
  await receive(page, { type: 'browser', active: true, url: 'https://example.com/', tabs: [] })
  await receive(page, { type: 'streamReset' })
  await page.waitForSelector('#web:visible')
}
// loudest sample leaving the shared browser's <audio> element
const heard = (page) =>
  page.evaluate(async () => {
    const speaker = document.querySelector('#webAudio')
    if (speaker.paused || speaker.muted) return 0
    const context = new window.PlainContext()
    await context.resume()
    const analyser = context.createAnalyser()
    context.createMediaStreamSource(speaker.srcObject).connect(analyser)
    const data = new Float32Array(analyser.fftSize)
    await new Promise((r) => setTimeout(r, 300)) // what was queued before a change
    let peak = 0
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 30))
      analyser.getFloatTimeDomainData(data)
      for (const v of data) peak = Math.max(peak, Math.abs(v))
    }
    await context.close()
    return peak
  })
// the gain in effect: settled, because on iPhone a written volume is undone a moment later
const gain = async (page, selector) => {
  await page.waitForTimeout(50)
  return page.$eval(selector, (el) => (el.muted ? 0 : el.volume))
}
const youtube = (page) => page.evaluate(() => (window.player.muted ? 0 : window.player.volume / 100))
const silenced = (page, id) => page.$eval(id, (b) => b.classList.contains('silenced'))
const near = (value, wanted, what) =>
  assert.ok(Math.abs(value - wanted) < 0.12, `${what}: ${value}, expected about ${wanted}`)

const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
try {
  const desktop = await open(base, { viewport: { width: 1280, height: 720 } })
  const devices = [
    ['desktop', desktop, false],
    ['touch phone', await open(base, phone), false],
    // joins by link, so nothing has been tapped yet and the sound starts blocked
    ['iPhone-like', await open(desktop.url(), { ...phone, iphone: true }), true],
  ]
  for (const [name, page, iphone] of devices) {
    const touch = page !== desktop
    // hidden player controls take no taps. The corner, because the middle would play or pause.
    const reveal = async () => {
      if (touch) return page.dispatchEvent('#player', 'pointerup', { pointerType: 'touch' })
      const { x, y } = await page.locator('#player').boundingBox()
      await page.mouse.move(x + 3, y + 3)
    }
    // held for a moment, like a real press: the icon used to be swapped in between, losing the click
    const press = async (id) => {
      await reveal()
      await (touch ? page.tap(id) : page.click(id, { delay: 150 }))
    }
    const slide = async (id, part) => {
      await reveal()
      const { width, height } = await page.locator(id).boundingBox()
      assert.ok(!touch || height >= 28, `${id} is too thin for a finger`)
      const position = { x: width * part, y: height / 2 }
      await (touch ? page.tap(id, { position }) : page.click(id, { position }))
      return +(await page.inputValue(id))
    }
    // mute, unmute, and the level survives; then the slider, if this device has one
    const check = async (what, button, slider, level, fixed) => {
      const before = await level()
      assert.ok(before > 0.05, `${name} ${what} starts silent`)
      await press(button)
      assert.ok((await level()) < 0.01, `${name} ${what} still plays after mute`)
      assert.ok(await silenced(page, button), `${name} ${what} icon does not show the mute`)
      await press(button)
      near((await level()) / before, 1, `${name} ${what} after unmute`)
      assert.ok(!(await silenced(page, button)), `${name} ${what} icon still shows a mute`)
      assert.equal(await page.locator(slider).isVisible(), !fixed, `${name} ${what} slider`)
      if (fixed) return step(`${name}: ${what} mutes, and shows no slider that cannot work`)
      const full = before / +(await page.inputValue(slider))
      const low = await slide(slider, 0.35)
      assert.ok(low > 0.1 && low < 0.6, `${name} ${what} slider went to ${low}`)
      near((await level()) / full, low, `${name} ${what} lowered`)
      await press(button)
      assert.ok((await level()) < 0.01, `${name} ${what} mute at a low level`)
      await press(button)
      near((await level()) / full, low, `${name} ${what} forgot its level`)
      if (!touch) {
        // dragged down to zero: unmute goes back to the level from before the drag
        const box = await page.locator(slider).boundingBox()
        const y = box.y + box.height / 2
        await page.mouse.move(box.x + box.width * 0.35, y)
        await page.mouse.down()
        await page.mouse.move(box.x - 5, y, { steps: 10 })
        await page.mouse.up()
        assert.ok((await level()) < 0.01, `${name} ${what} still plays at zero`)
        assert.ok(await silenced(page, button), `${name} ${what} icon at zero`)
        await press(button)
        near((await level()) / full, low, `${name} ${what} after a drag to zero`)
      }
      step(`${name}: ${what} mutes, comes back, and goes down to ${Math.round(low * 100)} %`)
    }

    await tone(page)
    if (iphone) {
      await page.waitForFunction(() => document.querySelector('#webMute').classList.contains('silenced'))
      await press('#webMute')
      await page.waitForFunction(() => !document.querySelector('#webMute').classList.contains('silenced'))
      assert.ok((await heard(page)) > 0.05, 'the tap that allows sound muted it instead')
      step(`${name}: one tap on the blocked speaker brings sound`)
    }
    await check('shared browser', '#webMute', '#webVolume', () => heard(page), false)
    // muted stays muted, whatever else is tapped and whenever the stream restarts
    await press('#webMute')
    await press('#messages')
    await receive(page, { type: 'streamReset' })
    await page.waitForTimeout(1000)
    assert.ok((await heard(page)) < 0.01, `${name} a tap or a restart undid the mute`)
    assert.ok(await silenced(page, '#webMute'))
    await press('#webMute')
    step(`${name}: a tap elsewhere and a restarted stream keep the mute`)
    const inside = await page.evaluate(() =>
      ['#webMute', '#webVolume', '#shield', '#newTab'].every((s) => {
        const r = document.querySelector(s).getBoundingClientRect()
        return r.left >= 0 && r.right <= innerWidth
      }),
    )
    assert.ok(inside, `${name} tab bar runs off the screen`)
    await page.evaluate(() => clearInterval(window.feed))
    await receive(page, { type: 'browser', active: false })

    const play = (src) =>
      receive(page, { type: 'state', state: { src, pos: 1, at: Date.now(), play: true, speed: 1 } })
    await play('yt:M7lc1UVf-VE')
    await page.waitForFunction(() => window.player)
    await page.waitForTimeout(200)
    await check('YouTube', '#sound', '#volume', () => youtube(page), iphone)

    // a new video keeps the mute, and a file obeys the same control
    await press('#sound')
    const file = await page.evaluate(() => {
      const rate = 8000,
        size = rate * 60,
        wav = new DataView(new ArrayBuffer(44 + size)),
        text = (at, s) => [...s].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt()))
      text(0, 'RIFF')
      wav.setUint32(4, 36 + size, true)
      text(8, 'WAVEfmt ')
      wav.setUint32(16, 16, true)
      wav.setUint16(20, 1, true)
      wav.setUint16(22, 1, true)
      wav.setUint32(24, rate, true)
      wav.setUint32(28, rate, true)
      wav.setUint16(32, 1, true)
      wav.setUint16(34, 8, true)
      text(36, 'data')
      wav.setUint32(40, size, true)
      for (let i = 0; i < size; i++) wav.setUint8(44 + i, 128 + 60 * Math.sin((2 * Math.PI * 440 * i) / rate))
      return URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }))
    })
    await play(file)
    await page.waitForFunction(() => !document.querySelector('#movie').paused)
    assert.equal(await gain(page, '#movie'), 0, `${name} the next video lost the mute`)
    await press('#sound')
    await check('video file', '#sound', '#volume', () => gain(page, '#movie'), iphone)

    // muting the player must not silence a friend's screen, whose own button could not undo it
    await press('#sound')
    await receive(page, { type: 'roles', control: true, host: true, shared: 'peer' })
    await page.waitForSelector('#shareMute:visible')
    await check('shared screen', '#shareMute', '#shareVolume', () => gain(page, '#screen'), iphone)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
