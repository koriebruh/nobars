// Builds dist/nobars and dist/nobars.exe, one executable for Linux and one for Windows, both x86_64. Uses public/ as it is: run `npm run build` first.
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
// The app for Windows is made here too: the same version of Node.js for Windows, with the same contents.
const node = `https://nodejs.org/dist/${process.version}/`
const get = async (path) => {
  const res = await fetch(node + path, { signal: AbortSignal.timeout(300000) })
  if (!res.ok) throw Error(`${node + path}: HTTP ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}
const [exe, sums] = await Promise.all([get('win-x64/node.exe'), get('SHASUMS256.txt')])
const sha256 = (data) => createHash('sha256').update(data).digest('hex')
if (!sums.toString().includes(sha256(exe) + '  win-x64/node.exe\n')) throw Error('node.exe does not match its checksum')
writeFileSync(tmp + '/nobars.exe', unsigned(exe))
for (const name of ['nobars', 'nobars.exe']) {
  run(
    'npx',
    '--yes',
    'postject@1.0.0-alpha.6',
    `${tmp}/${name}`,
    'NODE_SEA_BLOB',
    tmp + '/sea.blob',
    '--sentinel-fuse',
    'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
  )
  chmodSync(`${tmp}/${name}`, 0o755)
  renameSync(`${tmp}/${name}`, 'dist/' + name)
}
rmSync(tmp, { recursive: true })

// Takes the signature of Node.js off: with our contents in it, it would be a broken one.
// It is the last thing in the file, and entry 4 of the data directories says where.
function unsigned(file) {
  const entry = file.readUInt32LE(0x3c) + 24 + 112 + 4 * 8
  const [start, size] = [file.readUInt32LE(entry), file.readUInt32LE(entry + 4)]
  if (!size || start + size !== file.length) throw Error('node.exe is not signed the way it used to be')
  file.fill(0, entry, entry + 8)
  return file.subarray(0, start)
}
// What the download page (public/server.html) hands out, without the name of whoever built it
const packed = ['nobars-linux-x64.tar.gz', 'nobars-windows-x64.zip']
run('tar', '--owner=0', '--group=0', '--numeric-owner', '-C', 'dist', '-czf', 'dist/' + packed[0], 'nobars')
rmSync('dist/' + packed[1], { force: true })
run('zip', '-jqX', 'dist/' + packed[1], 'dist/nobars.exe')
writeFileSync('dist/SHA256SUMS.txt', packed.map((name) => `${sha256(readFileSync('dist/' + name))}  ${name}\n`).join(''))
const size = (name) => `${name} ${(statSync(name).size / 1e6).toFixed(0)} MB`
console.log(`${version}: ${['nobars', 'nobars.exe', ...packed].map((name) => size('dist/' + name)).join(', ')}`)
