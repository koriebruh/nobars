// Makes the photo strips of the home page: puts pictures under the holes of the booth frames and writes
// public/home/strip-<frame>.webp and foto-<name>.webp. Needs ImageMagick; the results are committed.
// Run again after changing a frame or a picture: node scripts/strips.mjs
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const at = (path) => new URL('../public/' + path, import.meta.url).pathname
const layout = JSON.parse(readFileSync(at('booth/layout.json')))

// name: [picture, background, crop as WxH+X+Y, mirrored]. Without a crop the whole picture is used.
const hero = 'home/hero.webp'
const shots = {
  cat: [hero, '#ffd7e6', '430x340+140+155'],
  bunny: [hero, '#cfeee2', '540x400+385+5'],
  bear: [hero, '#ffe7a8', '430x350+765+105'],
  friends: [hero, '#d9ccff', '1010x620+130+20'],
  catBunny: [hero, '#ffe7a8', '640x480+160+40'],
  bunnyBear: [hero, '#ffd7e6', '720x520+440+20'],
  glasses: [hero, '#cfeee2', '300x230+235+250'],
  peace: [hero, '#ffe7a8', '330x290+530+190', true],
  popcorn: [hero, '#d9ccff', '300x290+505+370'],
  wink: [hero, '#cfeee2', '310x250+790+230', true],
  paws: [hero, '#ffe7a8', '330x190+485+520'],
  camera: [hero, '#cfeee2', '330x330+1040+350'],
}
const strips = {
  'cinta-4': ['catBunny', 'glasses', 'popcorn', 'bunny'],
  'laut-4': ['bear', 'bunnyBear', 'wink', 'friends'],
  'singa-4': ['peace', 'cat', 'bear', 'paws'],
  'roti-3': ['popcorn', 'bunnyBear', 'bunny'],
  'taman-3': ['wink', 'friends', 'glasses'],
  'pesta-4': ['bunny', 'cat', 'catBunny', 'camera'],
}
const photos = ['friends', 'cat', 'peace', 'bear']

const WIDTH = 210
const magick = (...args) => execFileSync('magick', args)
// the picture fills the box, cut at the sides or below
function shot(name, w, h) {
  const [file, background, crop, mirrored] = shots[name]
  return [
    '(', at(file), ...(crop ? ['-crop', crop, '+repage'] : []), ...(mirrored ? ['-flop'] : []),
    '-background', background, '-flatten', '-resize', `${w}x${h}^`, '-gravity', 'north', '-extent', `${w}x${h}`, '-gravity', 'northwest', ')',
  ]
}
const save = ['-strip', '-define', 'webp:method=6', '-quality', '60']
for (const [frame, names] of Object.entries(strips)) {
  const { width, height, slots } = layout[frame]
  if (slots.length !== names.length) throw Error(frame + ' needs ' + slots.length + ' pictures')
  const under = slots.flatMap(({ x, y, w, h }, i) => [...shot(names[i], w + 16, h + 16), '-geometry', `+${x - 8}+${y - 8}`, '-composite'])
  magick('-size', `${width}x${height}`, 'xc:none', ...under, at(`booth/booth-${frame}.webp`), '-geometry', '+0+0', '-composite', '-resize', WIDTH + 'x', ...save, at(`home/strip-${frame}.webp`))
}
for (const name of photos) magick(...shot(name, 240, 240), ...save, at(`home/foto-${name}.webp`))
