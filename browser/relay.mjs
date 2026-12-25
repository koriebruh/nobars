import { createServer } from 'node:http'
import { connect } from 'node:net'
import { lookup } from 'node:dns/promises'
import { chmod, mkdtemp, rm } from 'node:fs/promises'
import { networkInterfaces, tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import ipaddr from 'ipaddr.js'

export function publicAddress(address) {
  const ip = ipaddr.process(address)
  return (
    ip.kind() === 'ipv4' &&
    ip.range() === 'unicast' &&
    !Object.values(networkInterfaces())
      .flat()
      .some((n) => n.address === address)
  )
}

// The container has no network adapter. Only allow TLS tunnels to pinned public IPs.
export async function relay(deny = () => false) {
  const dir = await mkdtemp(join(tmpdir(), 'nobar-relay-'))
  const path = join(dir, 'proxy.sock')
  const sockets = new Set()
  const server = createServer((req, res) => {
    res.writeHead(403)
    res.end()
  })
  server.maxConnections = 96
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
    socket.on('error', () => socket.destroy())
    socket.setTimeout(90000, () => socket.destroy())
  })
  server.on('connect', async (req, client, head) => {
    try {
      const match = /^([a-z0-9.-]{1,253}):443$/i.exec(req.url)
      if (!match) return client.destroy()
      if (deny(match[1])) return client.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      const { address } = await lookup(match[1], { family: 4 })
      if (client.destroyed || !publicAddress(address)) return client.destroy()
      const remote = connect({ host: address, port: 443 })
      remote.on('error', () => client.destroy())
      remote.on('close', () => client.destroy())
      client.on('close', () => remote.destroy())
      remote.once('connect', () => {
        client.write('HTTP/1.1 200 Connection established\r\n\r\n')
        if (head.length) remote.write(head)
        client.pipe(remote).pipe(client)
      })
    } catch {
      client.destroy()
    }
  })
  server.listen(path)
  await once(server, 'listening')
  await chmod(path, 0o600)
  return {
    dir,
    close() {
      for (const socket of sockets) socket.destroy()
      server.close(() => rm(dir, { recursive: true, force: true }))
    },
  }
}
