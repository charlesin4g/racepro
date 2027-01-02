import { createServer, request } from 'node:http'

const importPath = '/api/v1/admin/races/ai-import'
const normalizeIp = value => value?.startsWith('::ffff:') ? value.slice(7) : value
import { isNativeClientRequest, NATIVE_ORIGINS, NATIVE_CLIENT_HEADER, NATIVE_CLIENT_VALUE } from './native-client.mjs'

export function createAdminProxy({ host, lanHost, origins, publicPort, privatePort, lanEnabled, lanClients }) {
  const allowedHosts = new Set([host, lanHost].filter(Boolean))
  const allowedOrigins = new Set(origins)
  if (lanHost) allowedOrigins.add('http://' + lanHost)
  const trustedClients = new Set(lanClients.map(normalizeIp))
  const pages = /^\/(?:status\.json|assets\/[\w.-]+\.(?:js|css)|races(?:\/[\w-]+)?|profile\/?|settings\/?|change-password\/?|my-races\/?|m(?:\/(?:assets\/[\w.-]+\.(?:js|css)|races(?:\/[\w-]+)?)?)?|admin(?:\/?|\/(?:password|races\/new|accounts\/?|reviews\/?|ai-import-key\/?|assets\/[\w.-]+\.(?:js|css))))?$/
  const api = /^\/api\/v1\/(?:(?:admin\/)?races(?:\/[\w-]+)?(?:\/import-evidence)?|admin\/races\/ai-import|admin\/ai-import-keys?(?:\/[\w-]+)?|auth\/(?:session|login|logout|password|register)|profile(?:\/avatar)?|results(?:\/(?:summary|\d+|import-url))?|trainings(?:\/\d+)?|me\/races(?:\/(?:migrate\/(?:dry-run|apply)|migration-status|[^/]+))?|avatars\/[0-9a-f-]+\/[0-9a-f-]+\.(?:png|jpg|webp|gif))$/
  const photosCollection = /^\/api\/v1\/race-photos$/
  const photoFile = /^\/api\/v1\/race-photos\/[0-9a-f-]{36}\/file$/
  const photoDelete = /^\/api\/v1\/race-photos\/[0-9a-f-]{36}$/
  const trackUpload = /^\/api\/v1\/results\/\d+\/track$/
  const trackFile = /^\/api\/v1\/results\/\d+\/track\/file$/
  const trackDelete = /^\/api\/v1\/results\/\d+\/track\/delete$/
  const trackSplits = /^\/api\/v1\/results\/\d+\/track\/splits$/
  // 运营/账号/成绩分布/口碑路由：每条路径绑定允许的方法，未授权方法 405、路径 404。
  const communityRoutes = [
    { pattern: /^\/api\/v1\/races\/[\w-]+\/result-stats$/, methods: ['GET'] },
    { pattern: /^\/api\/v1\/races\/[\w-]+\/reviews$/, methods: ['GET'] },
    { pattern: /^\/api\/v1\/races\/[\w-]+\/review$/, methods: ['PUT', 'DELETE'] },
    { pattern: /^\/api\/v1\/admin\/quality-summary$/, methods: ['GET'] },
    { pattern: /^\/api\/v1\/admin\/accounts$/, methods: ['GET'] },
    { pattern: /^\/api\/v1\/admin\/accounts\/[0-9a-fA-F-]{36}\/reset-password$/, methods: ['POST'] },
    { pattern: /^\/api\/v1\/admin\/audit-log$/, methods: ['GET'] },
    { pattern: /^\/api\/v1\/admin\/reviews$/, methods: ['GET'] },
    { pattern: /^\/api\/v1\/admin\/reviews\/\d+\/hide$/, methods: ['POST'] },
    { pattern: /^\/api\/v1\/gear$/, methods: ['GET', 'POST'] },
    { pattern: /^\/api\/v1\/gear\/\d+$/, methods: ['PUT', 'PATCH', 'DELETE'] },
    { pattern: /^\/api\/v1\/gear\/\d+\/usage$/, methods: ['GET'] },
    { pattern: /^\/api\/v1\/gear\/checklist$/, methods: ['GET', 'PUT'] },
    { pattern: /^\/api\/v1\/gear-photos$/, methods: ['POST'] },
    { pattern: /^\/api\/v1\/gear-photos\/[0-9a-f-]+\/[0-9a-f-]+\.(?:png|jpg|webp|gif)$/i, methods: ['GET'] },
    { pattern: /^\/api\/v1\/results\/summary$/, methods: ['GET'] },
    // 赛事刷新：管理端 4 个接口 + 执行器 2 个接口（执行器走 Bearer AI 导入 key，Authorization 原样转发）。
    { pattern: /^\/api\/v1\/admin\/races\/refresh-requests$/, methods: ['GET'] },
    { pattern: /^\/api\/v1\/admin\/races\/[\w-]+\/refresh-requests$/, methods: ['POST'] },
    { pattern: /^\/api\/v1\/admin\/races\/[\w-]+\/refresh-requests\/[0-9a-fA-F-]{36}$/, methods: ['GET'] },
    { pattern: /^\/api\/v1\/admin\/races\/[\w-]+\/refresh-requests\/[0-9a-fA-F-]{36}\/(?:apply|dismiss|result)$/, methods: ['POST'] },
  ]

  return createServer((req, res) => {
    // Drain any unread request body before finishing a denial response so the
    // keep-alive connection stays reusable: leaving body bytes unread can make
    // the parser treat them as the next request (or reset the socket).
    const deny = code => {
      if (res.headersSent || res.writableEnded) return
      let timedOut = false
      const respond = () => {
        if (res.writableEnded || res.destroyed) return
        if (timedOut) res.setHeader('connection', 'close')
        res.writeHead(code).end()
      }
      if (req.readableEnded) return respond()
      let settled = false
      let timer = null
      const finish = () => {
        if (settled) return
        settled = true
        if (timer) clearTimeout(timer)
        req.off('end', finish)
        req.off('close', finish)
        req.off('error', finish)
        respond()
      }
      req.once('end', finish)
      req.once('close', finish)
      req.once('error', finish)
      // Bound how long a stalled request body can hold the denial response; if
      // it never completes, respond anyway and let the connection close.
      timer = setTimeout(() => {
        timedOut = true
        finish()
      }, 5000)
      timer.unref?.()
      req.resume()
      if (req.readableEnded) finish()
    }
    const path = req.url.split('?')[0]
    const read = req.method === 'GET'
    const photoRoute = photosCollection.test(path) || photoFile.test(path) || photoDelete.test(path)
    const photoMethodAllowed = photosCollection.test(path)
      ? req.method === 'GET' || req.method === 'POST'
      : photoFile.test(path) ? req.method === 'GET' : photoDelete.test(path) && req.method === 'DELETE'
    const trackRoute = trackUpload.test(path) || trackFile.test(path) || trackDelete.test(path) || trackSplits.test(path)
    const trackMethodAllowed = trackUpload.test(path)
      ? req.method === 'POST'
      : trackFile.test(path) || trackSplits.test(path)
        ? req.method === 'GET'
        : trackDelete.test(path) && req.method === 'DELETE'
    const health = req.headers.host === '127.0.0.1:8080' && read && path === '/api/v1/races'
    const communityMatches = communityRoutes.filter(route => route.pattern.test(path))
    const communityRoute = communityMatches.length > 0
    const communityMethodAllowed = communityMatches.some(route => route.methods.includes(req.method))
    if (!health && !allowedHosts.has(req.headers.host)) return deny(403)
    const native = isNativeClientRequest(req.headers)
    const originAllowed = allowedOrigins.has(req.headers.origin) ||
      (native && (req.headers.origin === undefined || NATIVE_ORIGINS.has(req.headers.origin)))
    if ((!read || req.headers.origin !== undefined) && !originAllowed)
      return deny(403)
    if ((photoRoute && !photoMethodAllowed) || (trackRoute && !trackMethodAllowed) ||
      (communityRoute && !communityMethodAllowed)) return deny(405)
    if (!photoRoute && !trackRoute && !communityRoute && !api.test(path) && !(read && pages.test(path))) return deny(404)
    if (!['GET','POST','PUT','PATCH','DELETE'].includes(req.method)) return deny(405)

    const privateImport = lanEnabled && req.headers.host === lanHost &&
      req.method === 'POST' && req.url === importPath &&
      trustedClients.has(normalizeIp(req.socket.remoteAddress))
    // The backend only trusts forwarded headers coming from this loopback
    // gateway, which validates the browser Host/Origin above. Construct the
    // upstream Host/Origin/forwarded headers from that validated request; never
    // relay caller-supplied X-Forwarded-* values.
    const externalOrigin = req.headers.origin || 'http://' + req.headers.host
    const upstream = request({
      hostname: '127.0.0.1',
      port: privateImport ? privatePort : publicPort,
      path: req.url,
      method: req.method,
      headers: {
        host: '127.0.0.1:8080',
        origin: externalOrigin,
        ...(req.headers.cookie ? { cookie: req.headers.cookie } : {}),
        ...(req.headers['content-type'] ? { 'content-type': req.headers['content-type'] } : {}),
        ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}),
        ...(native ? { [NATIVE_CLIENT_HEADER]: NATIVE_CLIENT_VALUE } : {}),
        'x-forwarded-host': req.headers.host,
        'x-forwarded-proto': externalOrigin.startsWith('https://') ? 'https' : 'http',
        // Reconstructed from the validated TCP peer, never relayed from the caller.
        'x-forwarded-for': normalizeIp(req.socket.remoteAddress) || '',
      },
    }, reply => {
      res.writeHead(reply.statusCode, reply.headers)
      reply.on('error', () => res.destroy())
      reply.pipe(res)
    })
    upstream.on('error', () => res.headersSent ? res.destroy() : deny(502))
    upstream.setTimeout((photoRoute || trackRoute) && req.method === 'POST' ? 60000 : 15000, () => upstream.destroy())
    req.on('aborted', () => upstream.destroy())
    if (read) upstream.end()
    else req.pipe(upstream)
  })
}
