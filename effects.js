// Camera background effects. Runs on the sender, so friends and the photo booth see the result.
// Loaded only when an effect is switched on (MediaPipe is several megabytes).
//
// Finding the person runs in a worker, and each mask is laid on the frame it was made from. A
// slow machine draws the live camera with the newest mask instead, trading a trailing outline
// for a picture that does not stutter.

const base = new URL('.', import.meta.url).href
const canvas = (width, height) => Object.assign(document.createElement('canvas'), { width, height })

export async function createEffect(track, mode) {
  const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true })
  video.srcObject = new MediaStream([track])
  await video.play()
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

  const worker = new Worker(base + 'worker.js')
  // the frame the worker is looking at, kept so the mask can be laid on exactly that picture
  const held = canvas(out.width, out.height),
    heldCtx = held.getContext('2d')
  let waiting = false,
    masked = false,
    slow = false,
    asked = 0,
    seen = -1,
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
    }
  }
  worker.onmessage = ({ data }) => {
    if (data.error) {
      waiting = false
      return ready.reject(Error(data.error))
    }
    if (data.ready) return ask()
    waiting = false
    maskCtx.putImageData(new ImageData(data.mask, data.width, data.height), 0, 0)
    // Quick masks are drawn on their own frame, so nothing trails behind a moving head. A slow
    // machine draws the live camera instead: a trailing edge beats a stuttering picture.
    slow = performance.now() - asked > 60
    if (!slow) compose(held)
    masked = true
    ready.resolve()
  }
  worker.onerror = (e) => ready.reject(Error(e.message || 'worker'))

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
  }
  let shown = -1
  function draw() {
    // phones pause this hidden video after an interruption, which would freeze or blacken the camera
    if (video.paused) video.play().catch(() => {})
    // nothing is sent before the first mask, so the real room never flashes up
    if (!masked || video.readyState < 2) return
    if (video.currentTime !== seen) ask()
    if (slow && video.currentTime !== shown) {
      shown = video.currentTime
      compose(video)
    }
  }
  const output = out.captureStream().getVideoTracks()[0]
  // a worker clock keeps the frames coming while the tab is hidden
  const clock = new Worker(base + 'tick.js')
  const stop = () => {
    clock.terminate()
    worker.terminate()
    video.srcObject = null
  }
  const timeout = setTimeout(() => ready.reject(Error('model timeout')), 60000)
  try {
    await first
  } catch (error) {
    stop()
    throw error
  } finally {
    clearTimeout(timeout)
  }
  compose(held)
  clock.onmessage = draw
  return {
    track: output,
    setMode(next) {
      mode = next
      backdrop()
    },
    stop,
  }
}
