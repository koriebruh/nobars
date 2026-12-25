export const speeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]

export function directSource(value) {
  let url
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value)
  } catch {
    return
  }
  if (url.username || url.password || url.protocol !== 'https:' || url.port) return
  const host = url.hostname
  let id
  if (/(^|\.)youtube(?:-nocookie)?\.com$/.test(host))
    id =
      url.pathname === '/watch'
        ? url.searchParams.get('v')
        : url.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]+)/)?.[1]
  if (host === 'youtu.be') id = url.pathname.slice(1)
  if (id && /^[\w-]{11}$/.test(id)) return 'yt:' + id
  if (/\.(webm|mp4)$/i.test(url.pathname) && url.href.length < 2048) return url.href
}
