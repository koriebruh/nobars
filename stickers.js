// Face add-ons ("Hiasan"): draws one picture on the face, following its place, size and tilt.
//
// Every public/vision/sticker-<id>.webp is 1000 x 1120, twice the size used here, and drawn for the
// same face: in a picture of 500 x 560 the eyes are at (200, 360)
// and (300, 360), nose tip at (250, 415), top of the head near y = 180.
const EYES = [250, 360],
  NOSE = [250, 415],
  EVERY = 120, // ms between two looks at the face
  LOST = 5 // looks without a face before the add-on goes away

const base = new URL('.', import.meta.url).href

export function createStickers(video, onFail) {
  const small = Object.assign(document.createElement('canvas'), { width: 192 }),
    smallCtx = small.getContext('2d')
  let id = '',
    art,
    worker,
    waiting,
    asked = 0,
    drawn = 0,
    missed = 0,
    target, // where the face was last found: anchor x, y and the vector from eye to eye
    pose // what is drawn, gliding towards the target

  function stop() {
    worker?.terminate()
    worker = art = target = pose = null
    id = ''
  }
  function fail(error) {
    console.warn('face add-on', error)
    stop()
    onFail()
  }
  function found(face) {
    if (!face) {
      if (++missed >= LOST) target = pose = null
      return
    }
    missed = 0
    const [right, left, nose] = face.points.map(([x, y]) => [x * video.videoWidth, y * video.videoHeight])
    const x = left[0] - right[0],
      y = left[1] - right[1],
      eyes = Math.hypot(x, y) || 1
    // the eyes close up on a turned head, the box around the face does not
    const size = Math.max(eyes, face.width * video.videoWidth * 0.38) / eyes
    const at = id === 'clown' ? nose : [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2]
    target = [...at, x * size, y * size]
  }

  return {
    stop,
    set(next) {
      if (next === id) return
      const running = worker
      pose = null // another add-on may hang on another point
      target = null
      if (!next) return stop()
      id = next
      art = null
      const picture = new Image()
      picture.onload = () => {
        if (id !== next) return
        // shrunk well once: the browser's quick shrinking for every frame would leave jagged edges
        art = Object.assign(document.createElement('canvas'), { width: 500, height: 560 })
        const ctx = art.getContext('2d')
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(picture, 0, 0, 500, 560)
      }
      picture.onerror = () => id === next && fail('picture ' + next)
      picture.src = base + 'sticker-' + next + '.webp'
      if (running) return
      waiting = true // until the model is there
      worker = new Worker(base + 'face.js')
      worker.onerror = (e) => fail(e.message || 'worker')
      worker.onmessage = ({ data }) => {
        if (data.error) return fail(data.error)
        waiting = false
        if (!data.ready) found(data.face)
      }
    },
    // called for every camera frame
    async look() {
      if (!worker || waiting || performance.now() - asked < EVERY) return
      waiting = true
      asked = performance.now()
      small.height = Math.round((small.width * video.videoHeight) / video.videoWidth)
      smallCtx.drawImage(video, 0, 0, small.width, small.height)
      const to = worker
      try {
        const frame = await createImageBitmap(small)
        to.postMessage(frame, [frame])
      } catch {
        if (to === worker) waiting = false
      }
    },
    draw(ctx) {
      const now = performance.now(),
        passed = now - drawn
      drawn = now
      if (!art || !target) return
      pose ??= [...target]
      // a small wobble is mostly noise and is smoothed away, a real movement is followed quickly
      const moved = Math.hypot(...target.map((v, i) => v - pose[i])) / Math.hypot(target[2], target[3])
      const step = 1 - Math.exp(-passed / (moved > 0.15 ? 50 : 160))
      pose = pose.map((v, i) => v + (target[i] - v) * step)
      const [x, y, ex, ey] = pose,
        scale = ctx.canvas.width / video.videoWidth,
        anchor = id === 'clown' ? NOSE : EYES
      ctx.save()
      ctx.scale(scale, scale)
      // turns and sizes at once: 100 units of the drawing are the distance between the eyes
      ctx.transform(ex / 100, ey / 100, -ey / 100, ex / 100, x, y)
      ctx.drawImage(art, -anchor[0], -anchor[1])
      ctx.restore()
    },
  }
}
