// A drawn face that takes a few known poses, as an MJPEG file for Chromium's fake camera.
// Each pose has its own wall colour, so a test can tell from the picture which one it sees.
import { writeFile } from 'node:fs/promises'

export const SIZE = [640, 360]
// x, y: between the eyes; eyes: distance between them; tilt in degrees; turn: 1 looks to the
// side, which moves the eyes by 30 and the nose by 48 hundredths of `eyes` while the head stays
export const poses = [
  { wall: [200, 200, 120], x: 320, y: 175, eyes: 50, tilt: 0 },
  { wall: [120, 200, 200], x: 200, y: 190, eyes: 40, tilt: 0 },
  { wall: [120, 200, 120], x: 440, y: 190, eyes: 40, tilt: 18 },
  { wall: [200, 200, 200], x: 330, y: 200, eyes: 60, tilt: -18 },
  { wall: [240, 200, 160], x: 320, y: 190, eyes: 50, tilt: 0, turn: 1 },
]
// the same face as the sticker drawings: eyes at (200, 360) and (300, 360)
const face = (turn) => `<defs>
  <radialGradient id="s" cx=".45" cy=".4" r=".7"><stop offset="0" stop-color="#e8b48f"/><stop offset=".6" stop-color="#cf9370"/><stop offset="1" stop-color="#8a553b"/></radialGradient>
  <linearGradient id="n"><stop offset="0" stop-color="#b87e5e"/><stop offset=".5" stop-color="#ecbd9b"/><stop offset="1" stop-color="#a86f51"/></linearGradient>
  <filter id="b"><feGaussianBlur stdDeviation="5"/></filter></defs>
  <path d="M-10 800C0 640 130 620 200 600H300C370 620 500 640 510 800Z" fill="#35506e"/>
  <path d="M195 500H305V620C280 650 220 650 195 620Z" fill="#a86f51"/>
  <path d="M122 370C100 150 400 150 378 370L366 420H134Z" fill="#2a1c17"/>
  <ellipse cx="134" cy="385" rx="14" ry="32" fill="#b87e5e"/><ellipse cx="366" cy="385" rx="14" ry="32" fill="#b87e5e"/>
  <path d="M138 350C136 220 364 220 362 350C366 470 320 552 250 552C180 552 134 470 138 350Z" fill="url(#s)"/>
  <path d="M136 340C140 250 200 232 262 236C320 236 356 262 364 340C340 290 320 270 270 270C210 268 160 280 136 340Z" fill="#2a1c17"/>
<g transform="translate(${turn * 30} 0) translate(250 0) scale(${1 - Math.abs(turn) * 0.22} 1) translate(-250 0)">  <g filter="url(#b)"><ellipse cx="200" cy="352" rx="36" ry="20" fill="#8a553b" opacity=".6"/><ellipse cx="300" cy="352" rx="36" ry="20" fill="#8a553b" opacity=".6"/><ellipse cx="250" cy="520" rx="40" ry="10" fill="#8a553b" opacity=".5"/></g>
  <path d="M166 326C180 312 208 312 228 322M272 322C292 312 320 312 334 326" stroke="#2a1c17" stroke-width="9" fill="none" stroke-linecap="round"/>
  <g><path d="M174 361C186 344 214 344 226 361C214 372 186 372 174 361Z" fill="#fff"/><path d="M274 361C286 344 314 344 326 361C314 372 286 372 274 361Z" fill="#fff"/>
  <circle cx="200" cy="359" r="11" fill="#33211a"/><circle cx="300" cy="359" r="11" fill="#33211a"/><circle cx="204" cy="355" r="3" fill="#fff"/><circle cx="304" cy="355" r="3" fill="#fff"/>
  <path d="M172 360C186 342 214 342 228 360M272 360C286 342 314 342 328 360" stroke="#2a1c17" stroke-width="5" fill="none"/></g>
</g><g transform="translate(${turn * 48} 0) translate(250 0) scale(${1 - Math.abs(turn) * 0.15} 1) translate(-250 0)"><g filter="url(#b)"><path d="M234 350L226 420H274L266 350Z" fill="url(#n)"/></g>  <path d="M222 420C230 436 240 430 250 434C260 430 270 436 278 420" stroke="#7c4631" stroke-width="6" fill="none" stroke-linecap="round"/>
  <path d="M206 470C226 458 240 462 250 466C260 462 274 458 294 470C274 496 226 496 206 470Z" fill="#a9504e"/><path d="M206 470C230 474 270 474 294 470" stroke="#6e2c2e" stroke-width="4" fill="none"/></g>`

// holds every pose for `hold` frames (the fake camera plays them in a loop)
export async function faceVideo(browser, file, hold = 90, list = poses) {
  const page = await browser.newPage({ viewport: { width: SIZE[0], height: SIZE[1] } })
  const frames = []
  for (const { wall, x, y, eyes, tilt, turn = 0 } of list) {
    await page.setContent(
      `<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="${SIZE[0]}" height="${SIZE[1]}" style="display:block;background:rgb(${wall})">
      <g transform="translate(${x} ${y}) rotate(${tilt}) scale(${eyes / 100}) translate(-250 -360)">${face(turn)}</g></svg>`,
    )
    frames.push(...Array(hold).fill(await page.screenshot({ type: 'jpeg', quality: 90 })))
  }
  await page.close()
  await writeFile(file, Buffer.concat(frames))
}
