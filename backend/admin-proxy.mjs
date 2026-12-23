import { createServer, request } from 'node:http'

const importPath = '/api/v1/admin/races/ai-import'
const normalizeIp = value => value?.startsWith('::ffff:') ? value.slice(7) : value

export function createAdminProxy({ host, lanHost, origins, publicPort, privatePort, lanEnabled, lanClients }) {
  const allowedHosts = new Set([host, lanHost].filter(Boolean))
  const allowedOrigins = new Set(origins)
  if (lanHost) allowedOrigins.add('http://' + lanHost)
  const trustedClients = new Set(lanClients.map(normalizeIp))
  const pages = /^\/(?:status\.json|assets\/[\w.-]+\.(?:js|css)|races\/[\w-]+|m(?:\/(?:assets\/[\w.-]+\.(?:js|css)|races\/[\w-]+)?)?|admin(?:\/(?:password|races\/new|assets\/[\w.-]+\.(?:js|css))?)?)?$/
  const api = /^\/api\/v1\/(?:(?:admin\/)?races(?:\/[\w-]+)?(?:\/import-evidence)?|admin\/races\/ai-import|admin\/ai-import-keys?(?:\/[\w-]+)?|auth\/(?:session|login|logout|password)|profile(?:\/avatar)?|avatars\/[0-9a-f-]+\/[0-9a-f-]+\.(?:png|jpg|webp|gif))$/

  return createServer((req, res) => {
    const deny = code => res.writeHead(code).end()
    const path = req.url.split('?')[0]
    const read = req.method === 'GET'
    const health = req.headers.host === '127.0.0.1:8080' && read && path === '/api/v1/races'
    if (!health && !allowedHosts.has(req.headers.host)) return deny(403)
    if ((!read || req.headers.origin !== undefined) && !allowedOrigins.has(req.headers.origin))
      return deny(403)
    if (!api.test(path) && !(read && pages.test(path))) return deny(404)
    if (!['GET','POST','PUT','PATCH','DELETE'].includes(req.method)) return deny(405)

    const privateImport = lanEnabled && req.headers.host === lanHost &&
      req.method === 'POST' && req.url === importPath &&
      trustedClients.has(normalizeIp(req.socket.remoteAddress))
    const upstream = request({
      hostname: '127.0.0.1',
      port: privateImport ? privatePort : publicPort,
      path: req.url,
      method: req.method,
      headers: {
        origin: 'http://127.0.0.1:8787',
        ...(req.headers.cookie ? { cookie: req.headers.cookie } : {}),
        ...(req.headers['content-type'] ? { 'content-type': req.headers['content-type'] } : {}),
        ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}),
        ...(req.headers.cookie ? { 'x-forwarded-host': req.headers.host } : {}),
      },
    }, reply => {
      res.writeHead(reply.statusCode, reply.headers)
      reply.on('error', () => res.destroy())
      reply.pipe(res)
    })
    upstream.on('error', () => res.headersSent ? res.destroy() : deny(502))
    upstream.setTimeout(15000, () => upstream.destroy())
    req.on('aborted', () => upstream.destroy())
    if (read) upstream.end()
    else req.pipe(upstream)
  })
}
