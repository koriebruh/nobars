// Camera backgrounds, colour filters and face add-ons. Runs on the sender, so friends and the photo booth see the result.
// Loaded only when an effect is switched on (MediaPipe is several megabytes).
//
// Finding the person runs in a worker, and each mask is laid on the frame it was made from. A
// slow machine draws the live camera with the newest mask instead, trading a trailing outline
// for a picture that does not stutter.

import { createFilter } from './filters.js'
import { createMender, createStickers } from './stickers.js'

const base = new URL('.', import.meta.url).href
const canvas = (width, height) => Object.assign(document.createElement('canvas'), { width, height })

// mode: the background, '' for none (it cannot be switched between none and some while running)
// onFail: the background stopped working after it had started. Nothing more is drawn by then.
export async function createEffect(track, { mode, filter, sticker, onFail, onStickerFail }) {
  const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true })
  video.srcObject = new MediaStream([track])
  try {
    // a camera without a picture would keep this waiting for ever
    await Promise.race([
      video.play(),
      new Promise((_, late) => setTimeout(late, 15000, Error('no picture from the camera'))),
    ])
  } catch (error) {
    video.srcObject = null
    throw error
  }
  const scale = Math.min(1, 640 / video.videoWidth),
    out = canvas(Math.round(video.videoWidth * scale), Math.round(video.videoHeight * scale)),
    ctx = out.getContext('2d'),
    small = canvas(256, Math.round((256 * out.height) / out.width)),
    smallCtx = small.getContext('2d'),
    mask = canvas(small.width, small.height),
    maskCtx = mask.getContext('2d'),
    soft = canvas(160, Math.round((160 * out.height) / out.width)),
    softCtx = soft.getContext('2d'),
    scenery = new Image()
  // the sky or the user's own picture; read again on every change, as the upload may be new
  function backdrop() {
    const src = mode === 'custom' ? localStorage.nobarBackdrop || '' : base + '../day.webp'
    if (src && scenery.src !== new URL(src, base).href) scenery.src = src
  }
  backdrop()

  const tint = createFilter(ctx),
    stickers = createStickers(video, onStickerFail)
  const worker = mode ? new Worker(base + 'worker.js') : null
  // the frame the worker is looking at, kept so the mask can be laid on exactly that picture
  const held = canvas(out.width, out.height),
    heldCtx = held.getContext('2d')
  let waiting = false,
    masked = false,
    slow = false,
    asked = 0,
    seen = -1,
    late = 0, // clock ticks since a mask was due
    ready
  const first = new Promise((resolve, reject) => (ready = { resolve, reject }))
  async function ask() {
    if (waiting) return
    waiting = true
    seen = video.currentTime
    asked = performance.now()
    heldCtx.drawImage(video, 0, 0, held.width, held.height)
    smallCtx.drawImage(held, 0, 0, small.width, small.height)
    try {
      const frame = await createImageBitmap(small)
      worker.postMessage(frame, [frame])
    } catch {
      waiting = false // the next tick tries again
      seen = -1
    }
  }
  if (worker) worker.onmessage = ({ data }) => {
    if (data.error) return fail(data.error)
    if (data.ready) return ask()
    waiting = false
    late = 0
    maskCtx.putImageData(new ImageData(data.mask, data.width, data.height), 0, 0)
    // Quick masks are drawn on their own frame, so nothing trails behind a moving head. A slow
    // machine draws the live camera instead: a trailing edge beats a stuttering picture.
    slow = performance.now() - asked > 60
    if (!slow) compose(held)
    masked = true
    ready.resolve()
  }
  if (worker) worker.onerror = (e) => fail(e.message || 'worker')

  function background() {
    if (mode === 'blur') {
      // blurring a small copy and stretching it costs a fraction of blurring the full frame
      if ('filter' in softCtx) {
        softCtx.filter = 'blur(3px)'
        // drawn a little oversize so the blur has no see-through edge
        softCtx.drawImage(video, -4, -4, soft.width + 8, soft.height + 8)
        ctx.drawImage(soft, 0, 0, out.width, out.height)
      } else {
        softCtx.drawImage(video, 0, 0, 48, (48 * out.height) / out.width)
        ctx.drawImage(soft, 0, 0, 48, (48 * out.height) / out.width, 0, 0, out.width, out.height)
      }
    } else if ((mode === 'scenery' || mode === 'custom') && scenery.naturalWidth) {
      const s = Math.max(out.width / scenery.naturalWidth, out.height / scenery.naturalHeight)
      const w = scenery.naturalWidth * s,
        h = scenery.naturalHeight * s
      ctx.drawImage(scenery, (out.width - w) / 2, (out.height - h) / 2, w, h)
    } else {
      ctx.fillStyle = mode.startsWith('#') ? mode : '#00b140'
      ctx.fillRect(0, 0, out.width, out.height)
    }
  }

  function compose(picture) {
    ctx.globalCompositeOperation = 'copy'
    ctx.drawImage(mask, 0, 0, out.width, out.height)
    ctx.globalCompositeOperation = 'source-in'
    ctx.drawImage(picture, 0, 0, out.width, out.height)
    ctx.globalCompositeOperation = 'destination-over'
    background()
    ctx.globalCompositeOperation = 'source-over'
    finish()
  }
  // the filter goes under the add-on, which keeps its own colours
  function finish() {
    tint(filter)
    stickers.draw(ctx)
  }
  let shown = -1
  function draw() {
    // phones pause this hidden video after an interruption, which would freeze or blacken the camera
    if (video.paused) video.play().catch(() => {})
    if (video.readyState >= 2) stickers.look()
    if (!mode) {
      if (video.readyState < 2 || video.currentTime === shown) return
      shown = video.currentTime
      ctx.drawImage(video, 0, 0, out.width, out.height)
      return finish()
    }
    // nothing is sent before the first mask, so the real room never flashes up
    if (!masked || video.readyState < 2) return
    // Counted in ticks, not time, so a phone waking up is not taken for a broken worker.
    if (waiting || video.currentTime !== seen) late++
    if (late > 400) return fail('no mask')
    if (video.currentTime !== seen) ask()
    // an old mask would uncover the room as the person moves: hold the picture instead
    if (slow && late < 40 && video.currentTime !== shown) {
      shown = video.currentTime
      compose(video)
    }
  }
  const output = out.captureStream().getVideoTracks()[0]
  // a worker clock keeps the frames coming while the tab is hidden
  const clock = new Worker(base + 'tick.js')
  let started = false
  const stop = () => {
    clock.terminate()
    worker?.terminate()
    stickers.stop()
    video.srcObject = null
  }
  function fail(reason) {
    ready.reject(Error(reason))
    if (!started) return
    started = false
    stop()
    onFail()
  }
  const timeout = setTimeout(() => ready.reject(Error('model timeout')), 60000)
  try {
    if (mode) await first
  } catch (error) {
    stop()
    throw error
  } finally {
    clearTimeout(timeout)
  }
  if (mode) compose(held)
  else draw()
  stickers.set(sticker)
  clock.onmessage = draw
  started = true
  return {
    track: output,
    hidesRoom: !!mode,
    // the add-on being shown, '' when it could not be loaded
    worn: stickers.worn,
    change(background, sticker, tone) {
      mode = background
      filter = tone
      backdrop()
      stickers.set(sticker)
    },
    stop,
  }
}

// Cuts people out of single pictures, for the shared background of the photo booth.
export function createCutter() {
  const worker = new Worker(base + 'worker.js?still'),
    mender = createMender(),
    jobs = []
  let dead
  function stop(error = Error('stopped')) {
    dead = error
    worker.terminate()
    mender.stop()
    for (const job of jobs.splice(0)) job.reject(error)
  }
  worker.onerror = (e) => stop(Error(e.message || 'worker'))
  // answers come back in the order of the questions
  worker.onmessage = ({ data }) => {
    if (data.error) stop(Error(data.error))
    else if (!data.ready) jobs.shift().resolve(data)
  }
  return {
    stop,
    // The person in a canvas, with where the top and the middle of them are (0 to 1); null when
    // nobody is found. The canvas itself is left alone. `sticker` is the add-on they wear in it.
    async cut(source, sticker) {
      // larger than for the live camera: a finer mask leaves no steps along the edge
      const small = canvas(512, Math.round((512 * source.height) / source.width))
      small.getContext('2d').drawImage(source, 0, 0, small.width, small.height)
      const frame = await createImageBitmap(small)
      if (dead) throw dead
      const { mask, width, height } = await new Promise((resolve, reject) => {
        jobs.push({ resolve, reject })
        worker.postMessage(frame, [frame])
      })
      let count = 0,
        sum = 0,
        top = 0
      for (let i = 0; i < width * height; i++)
        if (mask[i * 4 + 3] > 127) {
          if (!count) top = Math.floor(i / width) / height
          count++
          sum += i % width
        }
      if (count < width * height * 0.02) {
        small.width = 0
        return null
      }
      small.getContext('2d').putImageData(new ImageData(mask, width, height), 0, 0)
      const picture = canvas(source.width, source.height),
        ctx = picture.getContext('2d')
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(small, 0, 0, picture.width, picture.height)
      ctx.globalCompositeOperation = 'source-in'
      ctx.drawImage(source, 0, 0)
      // ears and hats reach higher than the person
      if (await mender.mend(ctx, source, sticker)) {
        small.width = 64 // also empties it
        const look = small.getContext('2d')
        look.drawImage(picture, 0, 0, small.width, small.height)
        const { data } = look.getImageData(0, 0, small.width, small.height),
          first = data.findIndex((alpha, i) => i % 4 === 3 && alpha > 127)
        top = Math.min(top, Math.floor(first / 4 / small.width) / small.height)
      }
      small.width = 0 // phones are slow to give canvas memory back by themselves
      return { picture, top, middle: sum / count / width }
    },
  }
}
