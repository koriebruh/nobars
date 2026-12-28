// Finds the user's face for the face add-ons. Loaded only while an add-on is on.
// Takes a small camera frame, returns the face as fractions of the frame, or null.
import { FaceDetector, FilesetResolver } from '@mediapipe/tasks-vision'

const base = new URL('.', self.location.href).href,
  still = self.location.search === '?still' // single pictures, for the photo booth

async function load() {
  const files = await FilesetResolver.forVisionTasks(base.slice(0, -1))
  return FaceDetector.createFromOptions(files, {
    // the model is so small that the CPU answers in a few milliseconds
    baseOptions: { modelAssetPath: base + 'blaze_face_short_range.tflite', delegate: 'CPU' },
    canvas: new OffscreenCanvas(1, 1),
    runningMode: still ? 'IMAGE' : 'VIDEO',
  })
}

const detector = load()
detector.then(
  () => postMessage({ ready: true }),
  (error) => postMessage({ error: String(error) }),
)

onmessage = async ({ data: frame }) => {
  try {
    const finder = await detector,
      { detections } = still ? finder.detect(frame) : finder.detectForVideo(frame, performance.now())
    // ponytail: only the nearest face is dressed up, two people on one camera share one add-on
    const [face] = detections.sort((a, b) => b.boundingBox.width - a.boundingBox.width)
    postMessage({
      face: face && {
        width: face.boundingBox.width / frame.width,
        // the person's right eye (left in the picture), left eye, nose tip, mouth, right ear, left ear
        points: face.keypoints.map(({ x, y }) => [x, y]),
      },
    })
  } catch (error) {
    postMessage({ error: String(error) })
  }
  frame.close()
}
