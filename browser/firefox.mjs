// The Firefox of the shared browser: Playwright's build, downloaded once, with capture.js in its start script.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isSea } from 'node:sea'
import { fileURLToPath } from 'node:url'
import browsers from '../node_modules/playwright-core/browsers.json' with { type: 'json' }

export const home = process.env.NOBAR_FIREFOX_DIR || join(homedir(), '.cache', 'nobars', 'firefox')
const { revision } = browsers.browsers.find(({ name }) => name === 'firefox')
const folder = join(home, 'firefox-' + revision, 'firefox')
const program = join(folder, process.platform === 'win32' ? 'firefox.exe' : 'firefox')
const script = join(folder, 'playwright.cfg')
const complete = join(home, 'firefox-' + revision, 'INSTALLATION_COMPLETE') // Playwright's own mark
const capture = () => readFileSync(new URL('./capture.js', import.meta.url), 'utf8')

// pages from the internet run in there: the host key and the other secrets of the server stay out
const safe = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => !/KEY|PASSWORD|SECRET|TOKEN|^TURN_/i.test(name)))
const child = (role, file, args = []) => ({
  command: process.execPath,
  args: isSea() ? args : [fileURLToPath(new URL(file, import.meta.url)), ...args],
  env: { ...safe(), PLAYWRIGHT_BROWSERS_PATH: home, ...(isSea() && { NOBAR_ROLE: role }) },
})
export const workerProcess = () => child('browser', './worker.mjs')

export function installed() {
  try {
    return existsSync(complete) && readFileSync(script, 'utf8').endsWith(capture())
  } catch {
    return false
  }
}

export async function install(say) {
  if (installed()) return
  mkdirSync(home, { recursive: true, mode: 0o700 })
  if (!existsSync(complete)) {
    say('Mengunduh Firefox untuk browser bersama (sekitar 100 MB, hanya sekali)...')
    const { command, args, env } = child('install', '../node_modules/playwright-core/cli.js', ['install', 'firefox'])
    // in a folder of our own, emptied each time: a download that was cut off stays there
    const temp = join(home, 'tmp')
    rmSync(temp, { recursive: true, force: true })
    mkdirSync(temp, { mode: 0o700 })
    const download = spawn(command, args, { env: { ...env, TMPDIR: temp, TEMP: temp, TMP: temp }, stdio: ['ignore', 'pipe', 'pipe'] })
    let told = 0
    for (const output of [download.stdout, download.stderr])
      output.on('data', (data) => {
        const percent = Number(/(\d+)% of/.exec(data)?.[1])
        if (percent >= told + 25) say(`  ${(told = percent - (percent % 25))}%`)
      })
    const code = await new Promise((resolve) => download.on('error', () => resolve(-1)).on('close', resolve))
    rmSync(temp, { recursive: true, force: true })
    if (code !== 0 || !existsSync(complete)) throw Error('Firefox gagal diunduh. Cek internet dan ruang disk, lalu jalankan lagi.')
  }
  try {
    execFileSync(program, ['--headless', '--version'], { stdio: 'ignore', timeout: 30000 })
  } catch {
    throw Error('Firefox sudah diunduh tapi tidak bisa dijalankan di komputer ini.')
  }
  // Last, because it is what installed() looks for. What an older version of the app added goes first.
  const [original] = readFileSync(script, 'utf8').split("\n// Nobar's: ")
  writeFileSync(script, original + '\n' + capture())
}

if (!isSea() && process.argv[1] === fileURLToPath(import.meta.url)) await install(console.log)
