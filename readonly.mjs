import { createServer, get } from 'node:http'

if (process.env.RACEPRO_TEST_SCHEMA !== undefined || !process.env.PUBLIC_HOST)
  throw Error('Expected production configuration')
process.env.PORT = '8787'
await import('./backend/server.mjs')

// Leave the application's loopback and origin checks intact. Never forward
// cookies, credentials, request bodies or caller-controlled upstream headers.
// GET-only whitelist; admin GET routes are forwarded but still require an
// admin session (readonly deployments have no login POST, so they answer 401).
const routes = /^\/(?:status\.json|assets\/[\w.-]+\.(?:js|css)|races(?:\/[\w-]+)?|m(?:\/(?:assets\/[\w.-]+\.(?:js|css)|races(?:\/[\w-]+)?)?)?|api\/v1\/(?:races(?:\/[\w-]+(?:\/(?:reviews|result-stats))?)?|results(?:\/(?:summary|\d+(?:\/track\/file)?))?|trainings(?:\/\d+)?|gear(?:\/(?:\d+\/usage|checklist))?|me\/races(?:\/(?:migrate\/(?:dry-run|apply)|migration-status|[^/]+))?|admin\/(?:quality-summary|accounts|audit-log|reviews|races\/refresh-requests)|avatars\/[0-9a-f-]+\/[0-9a-f-]+\.(?:png|jpg|webp|gif)))?$/
createServer((req, res) => {
  const deny = (code) => res.writeHead(code).end()
  const host = req.headers.host
  if (![process.env.PUBLIC_HOST, '127.0.0.1:8080'].includes(host) ||
      (req.headers.origin && req.headers.origin !== 'http://' + host && req.headers.origin !== 'https://' + host))
    return deny(403)
  if (req.method !== 'GET') return deny(405)
  if (!routes.test(req.url.split('?')[0])) return deny(404)
  const externalOrigin = req.headers.origin || 'http://' + host
  const upstream = get({ hostname: '127.0.0.1', port: 8787, path: req.url, headers: {
    host: '127.0.0.1:8080',
    'x-forwarded-host': host,
    'x-forwarded-proto': externalOrigin.startsWith('https://') ? 'https' : 'http',
  } }, reply => {
    res.writeHead(reply.statusCode, reply.headers)
    reply.on('error', () => res.destroy())
    reply.pipe(res)
  })
  upstream.setTimeout(10000, () => upstream.destroy())
  upstream.on('error', () => res.headersSent ? res.destroy() : deny(502))
}).listen(8080, '0.0.0.0')
