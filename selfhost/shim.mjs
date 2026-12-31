// Stands in for node:http and node:fs/promises inside server.mjs only (see build.mjs):
// files come from the executable, and the port is already ours before the tunnel opens.
import http from 'node:http'
import { getRawAsset } from 'node:sea'

// until server.mjs takes over: the way in is tried while it opens
export const server = http.createServer((req, res) => res.writeHead(503).end())

export function createServer(handler) {
  server.removeAllListeners('request')
  server.on('request', handler)
  server.listen = () => server // main.mjs did this
  return server
}

// Read only: writing to a raw asset crashes the process.
export async function readFile(url, encoding) {
  const data = Buffer.from(getRawAsset(url.pathname.slice(1)))
  return encoding ? data.toString(encoding) : data
}
