import { build } from 'esbuild'
const backend = process.env.NOBAR_WS_ORIGIN || ''
if (backend && (!backend.startsWith('wss://') || new URL(backend).origin !== backend))
  throw Error('NOBAR_WS_ORIGIN harus berupa origin wss:// tanpa path.')
if (process.env.VERCEL && !backend)
  throw Error('Atur NOBAR_WS_ORIGIN ke backend Nobar privat sebelum build.')
import { copyFileSync } from 'node:fs'
for (const file of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm'])
  copyFileSync('node_modules/@mediapipe/tasks-vision/wasm/' + file, 'public/vision/' + file)
await build({ entryPoints: ['effects-worker.js'], outfile: 'public/vision/worker.js', bundle: true, format: 'iife', minify: true })
await build({ entryPoints: ['face-worker.js'], outfile: 'public/vision/face.js', bundle: true, format: 'iife', minify: true })
await build({ entryPoints: ['effects.js'], outfile: 'public/vision/effects.js', bundle: true, format: 'esm', minify: true })
await build({ entryPoints: ['decorate.js'], outfile: 'public/booth/decorate.js', bundle: true, format: 'esm', minify: true })
await build({
  entryPoints: ['app.js'],
  outfile: 'public/app.js',
  bundle: true,
  format: 'esm',
  minify: true,
  define: {
    NOBAR_BACKEND: JSON.stringify(backend),
    NOBAR_CLOUD: JSON.stringify(Boolean(backend)),
    // the default backend lets anyone create a room (the Cloudflare one)
    NOBAR_OPEN: JSON.stringify(process.env.NOBAR_OPEN === '1'),
  },
})
