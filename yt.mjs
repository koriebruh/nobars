// YouTube search without an API key: read the data embedded in the results page.
export function parseResults(html) {
  const json = String(html).match(/var ytInitialData = (\{.+?\});\s*<\/script>/s)?.[1]
  if (!json) throw Error('ytInitialData tidak ditemukan')
  const items = []
  const walk = (node) => {
    if (items.length >= 20 || !node || typeof node !== 'object') return
    const v = node.videoRenderer
    if (v) {
      const title = v.title?.runs?.[0]?.text
      if (/^[\w-]{11}$/.test(v.videoId) && title)
        items.push({
          id: v.videoId,
          title,
          channel: v.ownerText?.runs?.[0]?.text || '',
          duration: v.lengthText?.simpleText || '',
        })
      return
    }
    for (const child of Object.values(node)) walk(child)
  }
  walk(JSON.parse(json))
  return items
}

export async function searchYouTube(q) {
  const res = await fetch(
    'https://www.youtube.com/results?hl=id&search_query=' + encodeURIComponent(q),
    {
      headers: {
        'Accept-Language': 'id',
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0',
        Cookie: 'SOCS=CAI', // skips the EU consent page
      },
      signal: AbortSignal.timeout(8000),
    },
  )
  if (!res.ok) throw Error('YouTube ' + res.status)
  return parseResults(await res.text())
}
