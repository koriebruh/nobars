import { chromium } from 'playwright'
import { mkdtemp, cp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { named } from './tests/named.mjs'
// Temporary copy with permission for one synthetic page in place of a manual toolbar gesture.
const dir = await mkdtemp(join(tmpdir(), 'nobar-e2e-'))
await cp('extension', dir, { recursive: true })
const manifest = JSON.parse(await readFile(dir + '/manifest.json'))
manifest.host_permissions = ['https://watch.test/*']
await writeFile(dir + '/manifest.json', JSON.stringify(manifest))
await writeFile(
  dir + '/worker.js',
  (await readFile(dir + '/worker.js', 'utf8')).replace(
    'chrome.action.onClicked.addListener(',
    '((fn)=>{globalThis.runAction=fn})(',
  ),
)
const ctx = await chromium.launchPersistentContext('', {
  headless: false,
  args: [
    '--no-sandbox',
    '--disable-extensions-except=' + dir,
    '--load-extension=' + dir,
    '--auto-select-tab-capture-source-by-title=NobarTarget',
    '--autoplay-policy=no-user-gesture-required',
  ],
})
try {
  ctx.setDefaultTimeout(9000)
  await named(ctx)
  const target = ctx.pages()[0]
  target.on('dialog', async (d) => {
    console.log(d.message())
    await d.accept()
  })
  await target.route('https://watch.test/', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: '<title>NobarTarget</title><input type="search" style="position:fixed;inset:0;width:100%;height:100%">',
    }),
  )
  await target.goto('https://watch.test/')
  const host = await ctx.newPage()
  await host.goto(process.env.BASE_URL || 'http://localhost:3000')
  if (await host.locator('#createRoom:visible').count()) await host.click('#createRoom')
  await host.waitForSelector('.connected')
  const peer = await ctx.newPage()
  await peer.goto(host.url())
  await peer.waitForSelector('.connected')
  await host.bringToFront()
  await host.click('#share')
  await host.waitForSelector('#screen:visible')
  await peer.waitForFunction(() => document.querySelector('#screen').videoWidth > 0)
  await target.bringToFront()
  const worker = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'))
  await worker.evaluate(async () =>
    globalThis.runAction((await chrome.tabs.query({ url: 'https://watch.test/*' }))[0]),
  )
  await target.getByText(/Hentikan kontrol/).waitFor()
  await host.bringToFront()
  await host.click('#access')
  await host.getByText(/Berikan kontrol/).click()
  await peer.bringToFront()
  await peer.waitForSelector('#self #access')
  await peer.click('#screen')
  await peer.keyboard.type('nobar', { delay: 60 })
  await target.waitForFunction(() => document.querySelector('input').value === 'nobar')
  await host.bringToFront()
  await host.click('#access')
  await host.getByText('Ambil kembali kontrol', { exact: true }).click()
  await peer.waitForSelector('.peer #access')
  await peer.keyboard.type('x')
  await target.waitForTimeout(150)
  if ((await target.inputValue('input')) !== 'nobar') throw Error('Revoke failed')
  console.log('Tab capture, consent, input and revoke OK')
} finally {
  await ctx.close()
  await rm(dir, { recursive: true, force: true })
}
