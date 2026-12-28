// Face add-ons ("Hiasan"): draws one picture on the face, following its place, size and tilt.
//
// Every public/vision/sticker-<id>.webp is 1000 x 1120, twice the size used here, and drawn for the
// same face: in a picture of 500 x 560 the eyes are at (200, 360) and (300, 360), the nose tip is at
// (250, 415) and the top of the head near y = 180.
//
// On a turned head the nose moves further than the eyes, and the hair hardly moves. So a picture is
// drawn in bands, each hanging on its own point: [point, from y, to y].
// The height of each point in the picture; what is worn on the head sits 15 lower, down into the hair.
const on = { head: 345, eyes: 360, nose: 415 },
  face = [['eyes', 0, 560]],
  hat = [['head', 0, 560]],
  animal = [['head', 0, 390], ['nose', 390, 560]],
  bands = {
    cat: animal,
    bear: animal,
    puppy: animal,
    clown: [['nose', 0, 560]],
    butterfly: [['head', 0, 320], ['eyes', 320, 560]],
    blush: face,
    freckles: face,
    sparkle: face,
    glasses: face,
    heartglasses: face,
  }, // everything else is worn on the head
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
    region, // the part of the camera picture being looked at: x, y, width, height
    near, // the same for the next look: around the face, as a small face is found but not measured well
    target, // where the face was last found: x and y of head, eyes and nose, and the vector from eye to eye
    pose // what is drawn, gliding towards the target

  function stop() {
    worker?.terminate()
    worker = art = target = pose = near = null
    id = ''
  }
  function fail(error) {
    console.warn('face add-on', error)
    stop()
    onFail()
  }
  function found(face) {
    if (!face) {
      near = null
      if (++missed >= LOST) target = pose = null
      return
    }
    missed = 0
    const [right, left, nose, , rightEar, leftEar] = face.points.map(([x, y]) => [
        region[0] + x * region[2],
        region[1] + y * region[3],
      ]),
      width = face.width * region[2],
      middle = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      eyes = middle(left, right),
      ears = middle(leftEar, rightEar),
      x = left[0] - right[0],
      y = left[1] - right[1],
      apart = Math.hypot(x, y) || 1,
      // the eyes close up on a turned head, the box around the face does not
      size = Math.max(apart, width * 0.41) / apart,
      // the middle of the head: level with the eyes, between the ears
      aside = ((ears[0] - eyes[0]) * x + (ears[1] - eyes[1]) * y) / apart ** 2
    target = [eyes[0] + x * aside, eyes[1] + y * aside, ...eyes, ...nose, x * size, y * size]
    near = [eyes[0] - width, eyes[1] - width, width * 2, width * 2]
  }

  return {
    stop,
    set(next) {
      if (next === id) return
      const running = worker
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
      region = near ?? [0, 0, video.videoWidth, video.videoHeight]
      // also empties the canvas: a face at the edge leaves a part of it unpainted
      small.height = Math.round((small.width * region[3]) / region[2])
      smallCtx.drawImage(video, ...region, 0, 0, small.width, small.height)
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
      const [ex, ey] = target.slice(6)
      const moved = Math.max(...target.map((v, i) => Math.abs(v - pose[i]))) / Math.hypot(ex, ey)
      const step = 1 - Math.exp(-passed / (moved > 0.15 ? 50 : 160))
      pose = pose.map((v, i) => v + (target[i] - v) * step)
      const [headX, headY, eyesX, eyesY, noseX, noseY, across, down] = pose,
        at = { head: [headX, headY], eyes: [eyesX, eyesY], nose: [noseX, noseY] },
        scale = ctx.canvas.width / video.videoWidth
      for (const [point, from, to] of bands[id] ?? hat) {
        ctx.save()
        ctx.scale(scale, scale)
        // turns and sizes at once: 100 units of the drawing are the distance between the eyes
        ctx.transform(across / 100, down / 100, -down / 100, across / 100, ...at[point])
        ctx.drawImage(art, 0, from, 500, to - from, -250, from - on[point], 500, to - from)
        ctx.restore()
      }
    },
  }
}
