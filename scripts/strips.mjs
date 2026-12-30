// Makes the photo strips of the home page: puts pictures under the holes of the booth frames and writes
// public/home/strip-<frame>.webp and foto-<name>.webp. Needs ImageMagick; the results are committed.
// Run again after changing a frame or a picture: node scripts/strips.mjs
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const at = (path) => new URL('../public/' + path, import.meta.url).pathname
const layout = JSON.parse(readFileSync(at('booth/layout.json')))

// name: [background, picture, crop as WxH+X+Y]. A pose is cut straight at the bottom (09 at the left as
// well), so it stands on the edge of the hole; a crop fills the hole.
const pose = (n) => `home/pose-${n}.webp`
const pink = '#ffc9dc',
  mint = '#bdeedd',
  yellow = '#ffe293',
  violet = '#d3c5ff',
  sky = '#bfe3ff'
const shots = {
  look: [yellow, pose('01')],
  wave: [mint, pose('02')],
  laugh: [sky, pose('03')],
  popcorn: [mint, pose('04')],
  oops: [yellow, pose('05')],
  squeeze: [sky, pose('06')],
  heart: [pink, pose('07')],
  cat: [pink, pose('08')],
  shock: [pink, pose('09')],
  friends: [yellow, pose('10')],
  bucket: [violet, 'home/hero.webp', '300x290+505+370'],
  glasses: [mint, 'home/hero.webp', '300x230+235+250'],
  paws: [yellow, 'home/hero.webp', '330x190+485+520'],
}
const strips = {
  'cinta-4': ['look', 'wave', 'laugh', 'heart'],
  'laut-4': ['popcorn', 'squeeze', 'oops', 'cat'],
  'singa-4': ['cat', 'glasses', 'heart', 'paws'],
  'roti-3': ['bucket', 'popcorn', 'oops'],
  'taman-3': ['friends', 'shock', 'squeeze'],
  'pesta-4': ['laugh', 'cat', 'friends', 'wave'],
}
const photos = ['cat', 'heart', 'friends']

const WIDTH = 210
const magick = (...args) => execFileSync('magick', args)
function shot(name, w, h) {
  const [background, file, crop] = shots[name]
  const fit = crop
    ? ['-crop', crop, '+repage', '-resize', `${w}x${h}^`, '-gravity', 'north']
    : ['-trim', '+repage', '-resize', `${w}x${Math.round(h * 0.93)}`, '-gravity', name === 'shock' ? 'southwest' : 'south']
  return ['(', at(file), ...fit, '-background', background, '-extent', `${w}x${h}`, '-flatten', '-gravity', 'northwest', ')']
}
const save = ['-strip', '-define', 'webp:method=6', '-quality', '60']
for (const [frame, names] of Object.entries(strips)) {
  const { width, height, slots } = layout[frame]
  if (slots.length !== names.length) throw Error(frame + ' needs ' + slots.length + ' pictures')
  const under = slots.flatMap(({ x, y, w, h }, i) => [...shot(names[i], w + 16, h + 16), '-geometry', `+${x - 8}+${y - 8}`, '-composite'])
  magick('-size', `${width}x${height}`, 'xc:none', ...under, at(`booth/booth-${frame}.webp`), '-geometry', '+0+0', '-composite', '-resize', WIDTH + 'x', ...save, at(`home/strip-${frame}.webp`))
}
for (const name of photos) magick(...shot(name, 240, 240), ...save, at(`home/foto-${name}.webp`))
