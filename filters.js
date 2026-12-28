// Colour filters for the own camera. The same recipes paint the camera (effects.js) and the
// little pictures in the picker (looks.js).
//
// Built from blend modes and a stretched small copy, because ctx.filter is missing in Safari.
// Each step is [what, how, strength]; what is a colour, 'self' (the picture itself), 'soft' (a
// blurred copy) or 'edges' (darker corners).
export const filters = [
  ['', 'Asli'],
  // lighten lifts the small dark spots of skin; the contrast after it brings eyes and hair back
  ['soft', 'Halus', [['soft', 'lighten', 0.5], ['self', 'screen', 0.16], ['#ffd9d6', 'soft-light', 0.3], ['self', 'soft-light', 0.32]]],
  ['bright', 'Cerah', [['self', 'screen', 0.34], ['#fff4f2', 'soft-light', 0.2], ['self', 'soft-light', 0.22], ['#ff3000', 'saturation', 0.05]]],
  ['pink', 'Pink manis', [['soft', 'lighten', 0.3], ['#ff86b8', 'soft-light', 0.5], ['#ffc4dc', 'screen', 0.12], ['self', 'soft-light', 0.3]]],
  ['warm', 'Hangat', [['#ffa851', 'soft-light', 0.4], ['#ffe6c4', 'multiply', 0.25], ['self', 'screen', 0.24]]],
  ['cool', 'Dingin', [['#5aa9ff', 'soft-light', 0.32], ['#d6e8ff', 'multiply', 0.28], ['self', 'screen', 0.26], ['self', 'soft-light', 0.22]]],
  ['vintage', 'Vintage', [
    ['#808080', 'saturation', 0.4],
    ['#ffdfae', 'multiply', 0.6],
    ['self', 'soft-light', 0.3],
    ['#4d3040', 'lighten', 0.5],
    ['self', 'screen', 0.22],
    ['edges', 'multiply', 0.5],
  ]],
  ['mono', 'Hitam putih', [['#808080', 'saturation', 1], ['self', 'soft-light', 0.45]]],
  // no grain: at the bitrate of a call it would only turn into blocks
  ['film', 'Film', [
    ['self', 'soft-light', 0.45],
    ['#123c50', 'lighten', 0.32],
    ['#ffcf8a', 'soft-light', 0.34],
    ['self', 'screen', 0.1],
    ['#808080', 'saturation', 0.15],
    ['edges', 'multiply', 0.45],
  ]],
]

// Paints filters over the finished picture on a canvas. It only ever reads that canvas, so a room
// hidden by a background stays hidden.
export function createFilter(ctx) {
  const { width, height } = ctx.canvas,
    make = (w) => Object.assign(document.createElement('canvas'), { width: w, height: Math.round((w * height) / width) })
  let soft, tiny, edges
  // halved twice and doubled once, which leaves no squares when it is stretched over the picture
  function blurred() {
    soft ??= make(160)
    tiny ??= make(80)
    const c = soft.getContext('2d')
    c.drawImage(ctx.canvas, 0, 0, soft.width, soft.height)
    tiny.getContext('2d').drawImage(soft, 0, 0, tiny.width, tiny.height)
    c.drawImage(tiny, 0, 0, soft.width, soft.height)
    return soft
  }
  function corners() {
    if (edges) return edges
    edges = make(160)
    const c = edges.getContext('2d'),
      [x, y] = [edges.width / 2, edges.height / 2],
      fade = c.createRadialGradient(x, y, y * 0.7, x, y, Math.hypot(x, y))
    fade.addColorStop(0, '#fff')
    fade.addColorStop(1, '#4a3a44')
    c.fillStyle = fade
    c.fillRect(0, 0, edges.width, edges.height)
    return edges
  }
  return (id) => {
    const steps = filters.find(([key]) => key === id)?.[2]
    if (!steps) return
    // every blurred step of a recipe uses the same copy of the untouched picture
    const copy = steps.some(([what]) => what === 'soft') && blurred()
    ctx.save()
    for (const [what, how, strength] of steps) {
      ctx.globalCompositeOperation = how
      ctx.globalAlpha = strength
      if (what.startsWith('#')) {
        ctx.fillStyle = what
        ctx.fillRect(0, 0, width, height)
      } else
        ctx.drawImage(what === 'self' ? ctx.canvas : what === 'soft' ? copy : corners(), 0, 0, width, height)
    }
    ctx.restore()
  }
}
