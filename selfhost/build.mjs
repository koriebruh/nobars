// Builds dist/nobars, one Linux x86_64 executable. Uses public/ as it is: run `npm run build` first.
import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'

process.chdir(new URL('..', import.meta.url).pathname)
if (process.platform !== 'linux' || process.arch !== 'x64' || !process.version.startsWith('v22.'))
  throw Error('Build this with Node 22 on Linux x86_64: its own node binary goes into the app.')
// the node of Fedora and others is a small program that needs its own libraries on every computer
if (statSync(process.execPath).size < 50e6)
  throw Error(`${process.execPath} needs libraries of this distribution, so the app would not start elsewhere. Build with the Node 22 from https://nodejs.org/dist/latest-v22.x/`)
if (!readFileSync('public/app.js', 'utf8').includes('location.host'))
  throw Error('public/app.js points at another server. Run `npm run build` without NOBAR_WS_ORIGIN.')
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const tmp = 'dist/tmp'
rmSync(tmp, { recursive: true, force: true })
mkdirSync(tmp, { recursive: true })
writeFileSync('dist/.gitignore', '*\n')

const embed = {
  name: 'embed',
  setup(b) {
    b.onResolve({ filter: /^node:(http|fs\/promises)$/ }, ({ importer }) =>
      importer === process.cwd() + '/server.mjs' ? { path: process.cwd() + '/selfhost/shim.mjs' } : undefined,
    )
    // In public mode server.mjs leaves the web files to Vercel. Here it has to send them itself.
    b.onLoad({ filter: /\/server\.mjs$/ }, ({ path }) => {
      const parts = readFileSync(path, 'utf8').split('if (publicOrigin) {\n    res.writeHead(404)')
      if (parts.length !== 2) throw Error('server.mjs changed: update the public mode 404 patch in selfhost/build.mjs')
      return { contents: parts.join('if (false) {\n    res.writeHead(404)') }
    })
  },
}
await build({
  entryPoints: ['selfhost/main.mjs'],
  outfile: tmp + '/app.mjs',
  bundle: true,
  minify: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  external: ['bufferutil', 'utf-8-validate'],
  // ws is CommonJS and needs a require
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire('/');" },
  define: { NOBAR_VERSION: JSON.stringify(version), 'import.meta.url': '"file:///"' },
  plugins: [embed],
})
// The main script of a single executable must be CommonJS; server.mjs needs top-level await.
writeFileSync(
  tmp + '/main.cjs',
  `const vm = require('node:vm')
// the loader below is still marked experimental, which means nothing to the person running this
process.removeAllListeners('warning')
process.on('warning', (w) => w.name === 'ExperimentalWarning' || console.warn(w.name + ': ' + w.message))
const code = Buffer.from(require('node:sea').getRawAsset('app.mjs')).toString('base64')
new vm.Script("import('data:text/javascript;base64," + code + "')", {
  importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
}).runInThisContext()
`,
)

const assets = { 'app.mjs': tmp + '/app.mjs', 'vercel.json': 'vercel.json' }
// What `--setup-browser` hands to docker. A single binary has no node_modules to copy from.
const { version: playwright } = JSON.parse(readFileSync('node_modules/playwright-core/package.json', 'utf8'))
let dockerfile = readFileSync('browser/Dockerfile', 'utf8')
for (const [from, to] of [
  ['COPY node_modules/playwright-core/ node_modules/playwright-core/', 'RUN npm install --no-save playwright-core@' + playwright],
  [/COPY browser\/worker\.mjs.* \.\/\n/, 'COPY worker.mjs tabs.mjs filter.mjs start.sh ./\n'],
]) {
  const patched = dockerfile.replace(from, to)
  if (patched === dockerfile) throw Error('browser/Dockerfile changed: update its patch in selfhost/build.mjs')
  dockerfile = patched
}
writeFileSync(tmp + '/Dockerfile', dockerfile)
assets['browser/Dockerfile'] = tmp + '/Dockerfile'
for (const name of ['worker.mjs', 'tabs.mjs', 'filter.mjs', 'start.sh']) assets['browser/' + name] = 'browser/' + name
for (const name of readdirSync('public', { recursive: true }))
  if (statSync('public/' + name).isFile()) assets['public/' + name] = 'public/' + name
writeFileSync(
  tmp + '/sea.json',
  JSON.stringify({ main: tmp + '/main.cjs', output: tmp + '/sea.blob', disableExperimentalSEAWarning: true, assets }),
)
const run = (command, ...args) => execFileSync(command, args, { stdio: 'inherit' })
run(process.execPath, '--experimental-sea-config', tmp + '/sea.json')
copyFileSync(process.execPath, tmp + '/nobars')
run('strip', tmp + '/nobars')
run(
  'npx',
  '--yes',
  'postject@1.0.0-alpha.6',
  tmp + '/nobars',
  'NODE_SEA_BLOB',
  tmp + '/sea.blob',
  '--sentinel-fuse',
  'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
)
chmodSync(tmp + '/nobars', 0o755)
renameSync(tmp + '/nobars', 'dist/nobars')
rmSync(tmp, { recursive: true })
// What the download page (public/server.html) hands out, without the name of whoever built it
const packed = 'nobars-linux-x64.tar.gz'
run('tar', '--owner=0', '--group=0', '--numeric-owner', '-C', 'dist', '-czf', 'dist/' + packed, 'nobars')
const sum = createHash('sha256').update(readFileSync('dist/' + packed)).digest('hex')
writeFileSync('dist/SHA256SUMS.txt', `${sum}  ${packed}\n`)
const size = (name) => `${name} ${(statSync(name).size / 1e6).toFixed(0)} MB`
console.log(`${version}: ${size('dist/nobars')}, ${size('dist/' + packed)}`)
