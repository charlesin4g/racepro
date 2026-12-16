import { createServer } from 'node:http'

const normalizeIp = value => value?.startsWith('::ffff:') ? value.slice(7) : value

export async function requireAiImportCredential(req, db, trustedPrivateImport = false) {
  if (trustedPrivateImport) return
  const key = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '')?.[1]
  if (!key || !await db.verifyAiImportKey(key))
    throw Object.assign(Error('Invalid API key'), { status: 401 })
}

export function createPrivateAiImportServer({ clients, handle }) {
  const allowedClients = new Set(clients.map(normalizeIp))
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    try {
      if (!allowedClients.has(normalizeIp(req.socket.remoteAddress)))
        throw Object.assign(Error('Untrusted client address'), { status: 403 })
      if (req.method !== 'POST') throw Object.assign(Error('POST required'), { status: 405 })
      if (req.url !== '/api/v1/admin/races/ai-import')
        throw Object.assign(Error('Endpoint not found'), { status: 404 })
      const result = await handle(req)
      res.statusCode = 201
      res.end(JSON.stringify(result))
    } catch (err) {
      res.statusCode = err.status || 500
      res.end(JSON.stringify({ error: err.status ? err.message : 'Service error' }))
    }
  })
}
