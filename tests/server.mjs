// /server, the page that explains how to run Nobar's yourself. Server on port 3000 (BASE_URL).
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const base = process.env.BASE_URL || 'http://localhost:3000'
const shots = process.env.SHOTS
const step = (text) => console.log('ok', text)
const linux = 'https://github.com/koriebruh/nobars/releases/latest/download/nobars-linux-x64.tar.gz'
const windows = 'https://github.com/koriebruh/nobars/releases/latest/download/nobars-windows-x64.zip'

{
  const old = await fetch(base + '/server.html', { redirect: 'manual' })
  assert.deepEqual([old.status, old.headers.get('location')], [307, '/server'])
  const html = await (await fetch(base + '/server')).text()
  assert.doesNotMatch(html, /[a-f0-9]{64}/, 'no real key in the examples')
  // the address of the download: the button and the command, always the same
  // straight to the file, never to the repository or a release page; README.md hands out the same
  assert.deepEqual(html.match(/https:\/\/github\.com\/[^"<;\s]+/g), [windows, linux, linux, windows])
  assert.ok(readFileSync('README.md', 'utf8').includes(`curl -fL ${linux} | tar xz\n`))
  assert.ok(readFileSync('README.md', 'utf8').includes(`curl.exe -fLO ${windows}; tar -xf nobars-windows-x64.zip\n`))
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
  assert.deepEqual([...html.matchAll(/Versi ([\d.]+), unduhan \d+ MB/g)].map((m) => m[1]), [version, version])
  step('the address, the version and the examples')
}

const browser = await chromium.launch()
try {
  const errors = []
  const open = async (options) => {
    const context = await browser.newContext(options)
    const page = await context.newPage()
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('response', (r) => r.status() >= 400 && errors.push(r.status() + ' ' + r.url()))
    await page.goto(base + '/server')
    return page
  }

  // the way here is next to the button that makes a room, seen without scrolling
  for (const [width, height] of [[360, 740], [390, 844], [768, 1024], [1366, 768], [1920, 1080]])
    for (const colorScheme of ['light', 'dark']) {
      const page = await open({ viewport: { width, height }, colorScheme, reducedMotion: 'reduce' })
      await page.goto(base)
      const link = page.getByRole('link', { name: 'Jalankan server sendiri' })
      const box = await link.boundingBox()
      assert.ok(box.y > 0 && box.y + box.height <= height, `${width}x${height}: the link to /server needs scrolling`)
      if (shots) await page.screenshot({ path: `${shots}/atas-${width}-${colorScheme}.png` })
      if (width === 360) {
        await link.click()
        await page.waitForURL('**/server')
      }
      await page.context().close()
    }
  step('the home page leads here from its first screen')

  // contrast of the text against the nearest background colour, by the formula of WCAG
  const faint = () => {
    const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    const rgb = (color) => {
      canvas.clearRect(0, 0, 1, 1)
      canvas.fillStyle = color
      canvas.fillRect(0, 0, 1, 1)
      return [...canvas.getImageData(0, 0, 1, 1).data]
    }
    const light = (c) => {
      const [r, g, b] = c.slice(0, 3).map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const poor = []
    for (const el of document.querySelectorAll('main :is(h1, h2, h3, p, li, strong, code, kbd, pre, figcaption, summary, button, a)')) {
      if (!el.checkVisibility()) continue
      let on = el
      while (rgb(getComputedStyle(on).backgroundColor)[3] < 255 && on.parentElement) on = on.parentElement
      const [a, b] = [rgb(getComputedStyle(el).color), rgb(getComputedStyle(on).backgroundColor)].map(light)
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
      if (ratio < 4.5) poor.push(`${ratio.toFixed(1)} ${el.tagName} ${el.textContent.slice(0, 40)}`)
    }
    return poor
  }

  for (const [width, height] of [[1440, 900], [1366, 768], [390, 844], [360, 640]])
    for (const [colorScheme, os] of [['light', 'Windows'], ['dark', 'Linux'], ['light', 'Linux'], ['dark', 'Windows']]) {
      const page = await open({ viewport: { width, height }, colorScheme, hasTouch: width < 500 })
      const at = `${width} ${colorScheme} ${os}`
      await page.locator('.osPick').getByText(os).click()
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), colorScheme)
      await page.evaluate(() => {
        for (const d of document.querySelectorAll('details')) d.open = true
        for (const i of document.images) i.loading = 'eager'
        return Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())])
      })
      const wide = await page.evaluate(() =>
        [...document.querySelectorAll('main :is(h1, h2, h3, p, li, pre, button, a, div, details)')]
          .filter((el) => !el.closest('.art') && (el.getBoundingClientRect().right > innerWidth + 1 || el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline'))
          .map((el) => el.outerHTML.slice(0, 80)),
      )
      assert.deepEqual(wide, [], at + ': something sticks out')
      await page.evaluate(() => scrollTo(500, 0))
      assert.equal(await page.evaluate(() => scrollX), 0, at + ': scrolls sideways')
      assert.deepEqual(await page.evaluate(faint), [], at + ': hard to read')
      const small = await page.evaluate(() =>
        [...document.querySelectorAll('button, summary, a.primary, header a')]
          .filter((el) => el.checkVisibility())
          .map((el) => [el.textContent.slice(0, 20), el.getBoundingClientRect()])
          .filter(([, r]) => r.height < 38 || r.width < 38)
          .map(([text, r]) => `${text} ${r.width}x${r.height}`),
      )
      assert.deepEqual(small, [], at + ': too small to touch')
      if (shots) await page.screenshot({ path: `${shots}/server-${os}-${width}-${colorScheme}.png`, fullPage: true })
      await page.context().close()
    }
  step('1440, 1366, 390 and 360 px, light and dark')

  {
    const page = await open({ permissions: ['clipboard-read', 'clipboard-write'], colorScheme: 'light' })
    // four steps, with the commands for a terminal only where Linux needs them, and the rest closed
    assert.deepEqual(await page.locator('.steps h2').allTextContents(), ['Unduh', 'Jalankan', 'Ajak teman', 'Matikan'])
    assert.deepEqual(await page.locator('.steps li').evaluateAll((all) => all.map((li) => [...li.querySelectorAll('pre')].filter((p) => p.checkVisibility()).map((p) => p.textContent))), [
      [`curl -fL ${linux} | tar xz`],
      ['./nobars'],
      [],
      [],
    ])
    assert.equal(await page.locator('details[open]').count(), 0)
    assert.equal(await page.locator('main .cmd:visible, main .term:visible').count(), 2)
    // the keyboard changes it, and nothing of the other system stays in sight
    await page.locator('#osLinux').press('ArrowLeft')
    assert.equal(await page.locator('main pre:visible').count(), 0)
    await page.getByText('Lewat PowerShell').click()
    assert.deepEqual(await page.locator('main pre:visible').allTextContents(), [
      `curl.exe -fLO ${windows}; tar -xf nobars-windows-x64.zip`,
      '.\\nobars',
      '.\\nobars --status',
      '.\\nobars --stop',
    ])
    await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)))
    assert.doesNotMatch(await page.locator('main').innerText(), /\.\/nobars|systemd|chmod/)
    await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = false)))
    // a visitor with Windows gets that at once
    const other = await open({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/150.0.0.0 Safari/537.36' })
    assert.ok(await other.locator('#downloadWindows').isVisible())
    assert.equal(await other.locator('#downloadLinux').isVisible(), false)
    await other.context().close()
    await page.locator('.osPick').getByText('Linux').click()
    const buttons = await page.locator('.copy').count()
    assert.ok(buttons >= 8)
    for (const d of await page.locator('details').all()) await d.evaluate((el) => (el.open = true))
    for (let i = 0; i < buttons; i++) {
      const button = page.locator('.copy').nth(i)
      if (!(await button.isVisible())) await page.locator('.osPick').getByText((await button.evaluate((el) => !!el.closest('.onWindows'))) ? 'Windows' : 'Linux').click()
      const text = await button.evaluate((el) => el.parentElement.querySelector('code').textContent)
      await button.click()
      await page.waitForFunction((el) => el.textContent === 'Tersalin', await button.elementHandle())
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), text)
    }
    await page.waitForFunction(() => document.querySelector('.copy').textContent === 'Salin')
    // refused: the text is selected instead
    await page.evaluate(() => (navigator.clipboard.writeText = () => Promise.reject(Error('no'))))
    await page.locator('.osPick').getByText('Linux').click()
    await page.locator('.steps .onLinux .copy').nth(1).click()
    await page.waitForFunction(() => String(getSelection()) === './nobars')
    step('four steps, the rest closed, copy buttons')

    await page.locator('.themeToggle').click()
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark')
    assert.equal(await page.locator('#downloadLinux').getAttribute('href'), linux)
    assert.equal(await page.locator('#downloadWindows').getAttribute('href'), windows)
    await page.locator('header .brandMark').click()
    await page.waitForURL(base + '/')
    step('theme and links')
    await page.context().close()
  }
  {
    const page = await open({ javaScriptEnabled: false, colorScheme: 'light' })
    assert.equal(await page.locator('.copy:visible').count(), 0, 'no dead buttons')
    assert.equal(await page.locator('.themeToggle').isVisible(), false)
    await page.locator('.osPick').getByText('Linux').click()
    await page.getByText('Cek dan matikan lewat terminal').click()
    assert.ok(await page.getByText('./nobars --status', { exact: true }).first().isVisible())
    await page.locator('.osPick').getByText('Windows').click()
    await page.getByText('Lewat PowerShell').click()
    assert.ok(await page.getByText('.\\nobars --status', { exact: true }).first().isVisible())
    if (shots) await page.screenshot({ path: shots + '/server-no-js.png' })
    step('without JavaScript')
    await page.context().close()
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
