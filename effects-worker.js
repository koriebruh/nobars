// Finds the person in each frame, off the page's main thread so video, chat and the shared
// browser never wait for it. Takes a small camera frame, returns an alpha mask.
import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision'

const base = new URL('.', self.location.href).href,
  // single pictures of different people, so no mask may leak into the next
  still = self.location.search === '?still'

async function load() {
  const files = await FilesetResolver.forVisionTasks(base.slice(0, -1))
  const create = (delegate) =>
    ImageSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetPath: base + 'selfie_segmenter.tflite', delegate },
      canvas: delegate === 'GPU' ? new OffscreenCanvas(1, 1) : undefined,
      runningMode: still ? 'IMAGE' : 'VIDEO',
      outputConfidenceMasks: true,
      outputCategoryMask: false,
    })
  // a software-emulated GPU is far slower than the CPU path
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2'),
    info = gl?.getExtension('WEBGL_debug_renderer_info'),
    renderer = gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : 'software'
  if (/swiftshader|llvmpipe|software/i.test(renderer)) return create('CPU')
  return create('GPU').catch(() => create('CPU'))
}

const model = load()
model.then(
  () => postMessage({ ready: true }),
  (error) => postMessage({ error: String(error) }),
)

let stamp = 0,
  previous
onmessage = async ({ data: frame }) => {
  try {
    // frames may be waiting for a model that never comes
    segment(await model, frame)
  } catch (error) {
    postMessage({ error: String(error) })
  }
  frame.close()
}

function segment(segmenter, frame) {
  stamp = Math.max(stamp + 1, performance.now())
  const found = (result) => {
    const person = result.confidenceMasks.at(-1).getAsFloat32Array(),
      mask = new Uint8ClampedArray(person.length * 4)
    if (previous?.length !== person.length) previous = Float32Array.from(person)
    for (let i = 0; i < person.length; i++) {
      // blended with the last frame so the edge does not flicker
      previous[i] = previous[i] * 0.15 + person[i] * 0.85
      // a photo is stricter, or scraps of the room come along around the hair
      mask[i * 4 + 3] = still ? (person[i] - 0.6) * 900 : (previous[i] - 0.45) * 640
    }
    postMessage({ mask, width: frame.width, height: frame.height }, [mask.buffer])
  }
  if (still) segmenter.segment(frame, found)
  else segmenter.segmentForVideo(frame, stamp, found)
}
