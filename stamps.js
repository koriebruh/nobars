// Stickers for "Hias foto" (decorate.js). Pictures the app already has, and small drawings of our own.
//
// [id, name, source]: a file in public/, [face add-on, x, y, width, height] for the part of its
// 1000 x 1120 picture, or a drawing as SVG text. A drawing gets a white edge, like a cut-out sticker.
const HEART = 'M100 172C40 130 20 98 20 68C20 42 40 26 62 26C80 26 93 36 100 50C107 36 120 26 138 26C160 26 180 42 180 68C180 98 160 130 100 172Z',
  BUBBLE = 'M46 30H154C172 30 184 42 184 60V104C184 122 172 134 154 134H98L62 168L66 134H46C28 134 16 122 16 104V60C16 42 28 30 46 30Z',
  STAR = 'M100 20L124 72L180 79L139 118L150 174L100 146L50 174L61 118L20 79L76 72Z',
  CLOUD = 'M56 150C28 150 14 132 14 112C14 92 28 78 46 77C50 50 72 34 98 34C122 34 142 48 149 70C172 70 188 88 188 110C188 134 172 150 148 150Z',
  MOON = 'M126 22C82 26 46 60 46 104C46 148 82 180 126 178C140 177 150 173 160 166C126 160 104 134 104 100C104 68 122 42 150 32C143 25 134 22 126 22Z'

const shade = (id, from, to) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`
const svg = (body, height = 200) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="${height * 3}" viewBox="0 0 200 ${height}">${body}</svg>`
const cut = (shape, body) =>
  svg(`<g fill="#fff" stroke="#fff" stroke-width="16" stroke-linejoin="round" stroke-linecap="round">${shape}</g>${body}`)
const path = (d, look = '') => `<path d="${d}" ${look}/>`
const shine = (d) => path(d, 'fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" opacity=".75"')
const face = (x, y) =>
  `<g transform="translate(${x} ${y})"><circle cx="-17" r="5" fill="#3b2146"/><circle cx="17" r="5" fill="#3b2146"/><ellipse cx="-29" cy="11" rx="8" ry="5" fill="#ff8fb1" opacity=".8"/><ellipse cx="29" cy="11" rx="8" ry="5" fill="#ff8fb1" opacity=".8"/><path d="M-7 8Q0 17 7 8" fill="none" stroke="#3b2146" stroke-width="4" stroke-linecap="round"/></g>`
const tape = (colour, pattern) => {
  const edge = 'M6 4L194 4L188 14L194 24L188 34L194 44L188 54L6 54L12 44L6 34L12 24L6 14Z'
  return svg(`<clipPath id="c">${path(edge)}</clipPath><g clip-path="url(#c)" opacity=".88">${path('M0 0H200V60H0Z', `fill="${colour}"`)}${pattern}</g>`, 58)
}
const many = (n, make) => Array.from({ length: n }, (_, i) => make(i)).join('')
const small = (x, y, s, d, look) => `<g transform="translate(${x} ${y}) scale(${s})">${path(d, look)}</g>`

export const stamps = [
  ['heart', 'Hati', 'home/deco-heart.webp'],
  [
    'hearts',
    'Dua hati',
    cut(
      small(4, 34, 0.72, HEART) + small(84, 4, 0.56, HEART),
      `<defs>${shade('a', '#ff8fc0', '#f0357f')}${shade('b', '#c6a6ff', '#7f55f0')}</defs>${small(84, 4, 0.56, HEART, 'fill="url(#b)"')}${small(4, 34, 0.72, HEART, 'fill="url(#a)"')}${shine('M34 80Q34 66 47 64')}${shine('M110 38Q110 29 119 28')}`,
    ),
  ],
  ['star', 'Bintang', 'home/deco-star.webp'],
  [
    'comet',
    'Bintang jatuh',
    cut(
      small(74, 0, 0.62, STAR) + path('M18 176L92 98M52 186L108 122M14 132L76 82'),
      `<defs>${shade('a', '#ffe98a', '#ffb629')}</defs><g fill="none" stroke-width="13" stroke-linecap="round">${path('M18 176L92 98', 'stroke="#ff8fc0"')}${path('M52 186L108 122', 'stroke="#8fd8ff"')}${path('M14 132L76 82', 'stroke="#c6a6ff"')}</g>${small(74, 0, 0.62, STAR, 'fill="url(#a)" stroke="#ffb629" stroke-width="8" stroke-linejoin="round"')}${face(136, 58)}`,
    ),
  ],
  ['sparkles', 'Kilau', 'home/deco-sparkles.webp'],
  ['bow', 'Pita pink', ['bow', 262, 176, 475, 307]],
  [
    'ribbon',
    'Pita ungu',
    cut(
      path('M100 82C70 40 30 34 20 48C12 62 14 116 24 126C40 136 76 118 100 96C124 118 160 136 176 126C186 116 188 62 180 48C170 34 130 40 100 82ZM88 100L56 178L80 166L98 180L102 104ZM112 100L144 178L120 166L102 180L98 104Z'),
      `<defs>${shade('a', '#d3bbff', '#8a5df2')}</defs>${path('M88 100L56 178L80 166L98 180L102 104ZM112 100L144 178L120 166L102 180L98 104Z', 'fill="#7a4fe0"')}${path('M100 82C70 40 30 34 20 48C12 62 14 116 24 126C40 136 76 118 100 96C124 118 160 136 176 126C186 116 188 62 180 48C170 34 130 40 100 82Z', 'fill="url(#a)"')}<rect x="82" y="68" width="36" height="44" rx="14" fill="#a880ff"/>${shine('M36 60Q58 56 74 74')}${shine('M164 60Q142 56 126 74')}`,
    ),
  ],
  [
    'bubble',
    'Balon kosong',
    cut(path(BUBBLE), path(BUBBLE, 'fill="#fff" stroke="#ff6fa8" stroke-width="7" stroke-linejoin="round"')),
  ],
  [
    'bubblelove',
    'Balon love',
    cut(path(BUBBLE), `<defs>${shade('a', '#ff9cc6', '#f2468b')}</defs>${path(BUBBLE, 'fill="url(#a)"')}${small(58, 40, 0.42, HEART, 'fill="#fff"')}${shine('M30 70Q30 46 52 44')}`),
  ],
  [
    'typing',
    'Lagi ngetik',
    cut(path(BUBBLE), `<defs>${shade('a', '#c6a6ff', '#7f55f0')}</defs>${path(BUBBLE, 'fill="url(#a)"')}<g fill="#fff"><circle cx="64" cy="82" r="11"/><circle cx="100" cy="82" r="11"/><circle cx="136" cy="82" r="11"/></g>`),
  ],
  [
    'letter',
    'Surat cinta',
    cut(
      '<rect x="18" y="46" width="164" height="112" rx="14"/>',
      `<defs>${shade('a', '#ffd3e4', '#ff9cc2')}</defs><rect x="18" y="46" width="164" height="112" rx="14" fill="url(#a)"/>${path('M24 152L78 100M176 152L122 100', 'stroke="#f27bab" stroke-width="6" stroke-linecap="round"')}${path('M20 56Q24 46 34 46H166Q176 46 180 56L112 112Q100 121 88 112Z', 'fill="#ffb6d2" stroke="#f27bab" stroke-width="6" stroke-linejoin="round"')}${small(68, 74, 0.32, HEART, 'fill="#ef2f6b"')}`,
    ),
  ],
  [
    'plane',
    'Pesawat kertas',
    cut(
      path('M60 92L184 24L142 150L108 118L92 144L88 106Z') + path('M20 176Q50 176 52 156Q52 142 40 144Q28 150 44 162Q62 168 78 146'),
      `${path('M20 176Q50 176 52 156Q52 142 40 144Q28 150 44 162Q62 168 78 146', 'fill="none" stroke="#ff6fa8" stroke-width="6" stroke-linecap="round" stroke-dasharray="2 12"')}${path('M60 92L184 24L88 106Z', 'fill="#d9ecff"')}${path('M88 106L184 24L92 144Z', 'fill="#7fb8f2"')}${path('M108 118L184 24L142 150Z', 'fill="#b5dcff"')}${path('M108 118L92 144L88 106L184 24Z', 'fill="#8fc6fa"')}`,
    ),
  ],
  [
    'phone',
    'Video call',
    cut(
      '<rect x="52" y="14" width="96" height="172" rx="20"/>',
      `<defs>${shade('a', '#ffe0ee', '#d8c8ff')}</defs><rect x="52" y="14" width="96" height="172" rx="20" fill="#6a45d8"/><rect x="61" y="32" width="78" height="130" rx="8" fill="url(#a)"/><rect x="86" y="20" width="28" height="6" rx="3" fill="#a78bf0"/><circle cx="100" cy="174" r="6" fill="#a78bf0"/>${small(66, 58, 0.34, HEART, 'fill="#f0357f"')}${small(92, 92, 0.22, HEART, 'fill="#8a5df2"')}`,
    ),
  ],
  [
    'cloud',
    'Awan',
    cut(path(CLOUD), `<defs>${shade('a', '#ffffff', '#bfe0ff')}</defs>${path(CLOUD, 'fill="url(#a)" stroke="#9cc9f5" stroke-width="4"')}${face(100, 104)}`),
  ],
  [
    'moon',
    'Bulan',
    cut(path(MOON) + small(124, 66, 0.3, STAR), `<defs>${shade('a', '#fff0a8', '#ffc53d')}</defs>${path(MOON, 'fill="url(#a)"')}${small(124, 66, 0.3, STAR, 'fill="#ffd95c"')}${shine('M66 78Q74 56 94 44')}`),
  ],
  [
    'rainbow',
    'Pelangi',
    cut(
      path('M22 146A78 78 0 0 1 178 146L128 146A28 28 0 0 0 72 146Z') + '<ellipse cx="46" cy="150" rx="34" ry="20"/><ellipse cx="154" cy="150" rx="34" ry="20"/>',
      `<g fill="none" stroke-width="14">${['#ff7a9c', '#ffc24d', '#7fdc9a', '#7cc4ff', '#b08cff'].map((c, i) => path(`M${27 + i * 11} 150A${73 - i * 11} ${73 - i * 11} 0 0 1 ${173 - i * 11} 150`, `stroke="${c}"`)).join('')}</g><g fill="#fff" stroke="#d5e8fa" stroke-width="4"><ellipse cx="46" cy="152" rx="32" ry="17"/><ellipse cx="154" cy="152" rx="32" ry="17"/></g>`,
    ),
  ],
  [
    'cherry',
    'Ceri',
    cut(
      '<circle cx="62" cy="138" r="34"/><circle cx="136" cy="146" r="34"/>' + path('M62 110Q74 56 122 26Q134 70 136 118M122 28Q158 14 178 42Q148 58 122 28'),
      `<defs>${shade('a', '#ff7f9f', '#e01e4f')}</defs>${path('M62 110Q74 56 122 26Q134 70 136 118', 'fill="none" stroke="#4e9b52" stroke-width="7" stroke-linecap="round"')}${path('M122 28Q158 6 180 42Q148 62 122 28Z', 'fill="#74c56e"')}<circle cx="62" cy="138" r="34" fill="url(#a)"/><circle cx="136" cy="146" r="34" fill="url(#a)"/>${shine('M44 132Q46 120 57 117')}${shine('M118 140Q120 128 131 125')}`,
    ),
  ],
  [
    'daisy',
    'Bunga',
    cut(
      `<g transform="translate(100 100)">${many(8, (i) => `<ellipse cy="-52" rx="22" ry="34" transform="rotate(${i * 45})"/>`)}</g>`,
      `<g transform="translate(100 100)" fill="#ffc2dc" stroke="#ff9cc4" stroke-width="4">${many(8, (i) => `<ellipse cy="-52" rx="22" ry="34" transform="rotate(${i * 45})"/>`)}</g><circle cx="100" cy="100" r="32" fill="#ffd34d"/>${face(100, 97)}`,
    ),
  ],
  ['tapepink', 'Selotip pink', tape('#ff9cc4', many(12, (i) => path(`M${i * 22 - 30} 60L${i * 22} 0H${i * 22 + 10}L${i * 22 - 20} 60Z`, 'fill="#fff" opacity=".6"')))],
  ['tapemint', 'Selotip mint', tape('#8fe0c4', many(24, (i) => `<circle cx="${10 + (i % 12) * 17 + (i > 11 ? 8 : 0)}" cy="${i > 11 ? 41 : 17}" r="5" fill="#fff" opacity=".8"/>`))],
  ['tapegrid', 'Selotip kotak', tape('#ffe08a', many(12, (i) => path(`M${i * 18} 0V60`, 'stroke="#ff9f5a" stroke-width="3" opacity=".6"')) + many(3, (i) => path(`M0 ${12 + i * 17}H200`, 'stroke="#ff9f5a" stroke-width="3" opacity=".6"')))],
  ['camera', 'Kamera', 'home/deco-camera.webp'],
  ['popcorn', 'Popcorn', 'home/deco-popcorn.webp'],
  ['ticket', 'Tiket', 'home/deco-ticket.webp'],
  ['clapper', 'Film', 'home/deco-clapperboard.webp'],
  ['reel', 'Rol film', 'home/deco-film.webp'],
  ['tiara', 'Tiara', ['tiara', 273, 271, 454, 228]],
  ['flowers', 'Mahkota bunga', ['flowers', 198, 348, 603, 213]],
  ['heartglasses', 'Kacamata love', ['heartglasses', 284, 620, 431, 191]],
  ['cat', 'Telinga kucing', ['cat', 186, 242, 629, 280]],
  ['bunny', 'Telinga kelinci', ['bunny', 248, 48, 503, 395]],
  ['strawberry', 'Topi stroberi', ['strawberry', 205, 73, 590, 508]],
  ['frog', 'Topi kodok', ['frog', 200, 148, 600, 446]],
  ['party', 'Topi pesta', ['party', 330, 38, 340, 449]],
  ['santa', 'Topi Santa', ['santa', 191, 100, 743, 487]],
]
