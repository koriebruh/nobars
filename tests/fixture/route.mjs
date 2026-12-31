import { fileURLToPath } from 'node:url'

const files = {
  '/tabs': 'tabs.html',
  '/capture': 'capture.html',
  '/still': 'still.html',
  '/late': 'late.html',
  '/evil': 'evil.html',
  '/sample.webm': 'sample.webm',
}
// More than one site, because Firefox moves a tab to another process when it goes from one site to another.
export async function fixture(page) {
  // a deliberate failure, to test that the room recovers
  page.on('console', (message) => {
    if (page.url() === 'https://nobar.test/second' && message.text() === 'TEST_WORKER_EXIT')
      process.exit(12)
  })
  await page.route(/^https:\/\/(nobar|other|frame)\.test\//, (r) => {
    const file = files[new URL(r.request().url()).pathname] || 'index.html'
    return r.fulfill({
      path: fileURLToPath(new URL(file, import.meta.url)),
      contentType: file.endsWith('.webm') ? 'video/webm' : 'text/html',
    })
  })
}
