export async function fixture(page) {
  // Only the private test image includes this deliberate failure trigger.
  page.on('console', (message) => {
    if (page.url() === 'https://nobar.test/second' && message.text() === 'TEST_WORKER_EXIT')
      process.exit(12)
  })
  await page.route('https://nobar.test/**', (r) => {
    const video = r.request().url().endsWith('sample.webm')
    return r.fulfill({
      path: r.request().url().endsWith('/tabs')
        ? '/fixture/tabs.html'
        : video
          ? '/fixture/sample.webm'
          : '/fixture/index.html',
      contentType: video ? 'video/webm' : 'text/html',
    })
  })
}
