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

// Loads a picture. Shrunk well once: the browser's quick shrinking for every frame would leave jagged edges.
async function artwork(id) {
  const picture = new Image()
  picture.src = base + 'sticker-' + id + '.webp'
  await picture.decode()
  const art = Object.assign(document.createElement('canvas'), { width: 500, height: 560 }),
    ctx = art.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(picture, 0, 0, 500, 560)
  return art
}
// A part of a picture (x, y, width, height), small enough for the face finder.
function snap(small, source, region) {
  // also empties the canvas: a face at the edge leaves a part of it unpainted
  small.height = Math.round((small.width * region[3]) / region[2])
  small.getContext('2d').drawImage(source, ...region, 0, 0, small.width, small.height)
  return createImageBitmap(small)
}
// Where the face found in that part is: x and y of head, eyes and nose, and the vector from eye to
// eye. `near` is the part to look at next: a small face is found, but not measured well.
function locate(face, region) {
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
  return {
    pose: [eyes[0] + x * aside, eyes[1] + y * aside, ...eyes, ...nose, x * size, y * size],
    near: [eyes[0] - width, eyes[1] - width, width * 2, width * 2],
  }
}
// `mend`: onto a person who wears it already, cut out of a picture. The head's part covers what is left
// of it there; the rest goes behind, or thin whiskers would be seen twice.
function wear(ctx, art, id, pose, scale, mend) {
  const [headX, headY, eyesX, eyesY, noseX, noseY, across, down] = pose,
    at = { head: [headX, headY], eyes: [eyesX, eyesY], nose: [noseX, noseY] }
  for (const [point, from, to] of bands[id] ?? hat) {
    ctx.save()
    if (mend && point !== 'head') ctx.globalCompositeOperation = 'destination-over'
    ctx.scale(scale, scale)
    // turns and sizes at once: 100 units of the drawing are the distance between the eyes
    ctx.transform(across / 100, down / 100, -down / 100, across / 100, ...at[point])
    ctx.drawImage(art, 0, from, 500, to - from, -250, from - on[point], 500, to - from)
    ctx.restore()
  }
}

export function createStickers(video, onFail) {
  const small = Object.assign(document.createElement('canvas'), { width: 192 })
  let id = '',
    art,
    worker,
    waiting,
    asked = 0,
    drawn = 0,
    missed = 0,
    region, // the part of the camera picture being looked at: x, y, width, height
    near, // the same for the next look: around the face
    target, // where the face was last found, see locate()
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
    ;({ pose: target, near } = locate(face, region))
  }

  return {
    stop,
    worn: () => id,
    set(next) {
      if (next === id) return
      const running = worker
      if (!next) return stop()
      id = next
      art = null
      artwork(next).then(
        (picture) => id === next && (art = picture),
        () => id === next && fail('picture ' + next),
      )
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
      const to = worker
      try {
        const frame = await snap(small, video, region)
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
      wear(ctx, art, id, pose, ctx.canvas.width / video.videoWidth)
    },
  }
}

// For people cut out of a picture they wear an add-on in: ears and hats are not a person, so the
// cutting takes them away. This puts them back.
export function createMender() {
  const jobs = [],
    pictures = new Map(),
    small = Object.assign(document.createElement('canvas'), { width: 192 })
  let worker,
    dead,
    stuck // no answer came in time; nobody waits again before there is one
  function stop() {
    dead = true
    worker?.terminate()
    for (const answer of jobs.splice(0)) answer(null)
  }
  function start() {
    worker = new Worker(base + 'face.js?still')
    const fail = (error) => {
      console.warn('face add-on', error)
      stop()
    }
    worker.onerror = (e) => fail(e.message || 'worker')
    // answers come back in the order of the questions
    worker.onmessage = ({ data }) => {
      if (data.error) return fail(data.error)
      stuck = false
      if (!data.ready) jobs.shift()?.(data.face)
    }
  }
  async function find(source) {
    let region = [0, 0, source.width, source.height],
      found
    // the first look is rough, so the close-up it leads to is taken twice
    for (let i = 0; i < 3; i++) {
      const frame = await snap(small, source, region)
      if (dead) return
      const face = await new Promise((answer) => {
        jobs.push(answer)
        worker.postMessage(frame, [frame])
      })
      if (!face) break
      found = locate(face, region)
      region = found.near
    }
    return found?.pose
  }
  return {
    stop,
    // True when it did; without the picture, the face or the time the person simply stays as they were cut out.
    async mend(ctx, source, id) {
      // what sits on the face is cut out along with it
      if (dead || stuck || !id || bands[id] === face || id === 'clown') return false
      if (!worker) start()
      if (!pictures.has(id)) pictures.set(id, artwork(id))
      let timer
      try {
        const [art, pose] = await Promise.race([
          Promise.all([pictures.get(id), find(source)]),
          new Promise((_, late) => {
            timer = setTimeout(() => {
              stuck = jobs.length > 0
              late(Error('timeout'))
            }, 4000)
          }),
        ])
        if (!pose) return false
        ctx.globalCompositeOperation = 'source-over'
        wear(ctx, art, id, pose, 1, true)
        return true
      } catch (error) {
        console.warn('face add-on', error)
        pictures.delete(id)
        return false
      } finally {
        clearTimeout(timer)
      }
    },
  }
}
