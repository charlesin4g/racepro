import test from 'node:test'
import assert from 'node:assert/strict'
import { Agent, createServer, request as httpRequest } from 'node:http'
import { once } from 'node:events'
import { createAdminProxy } from './admin-proxy.mjs'
import { createPrivateAiImportServer } from './private-ai-import.mjs'

async function listen(server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server.address().port
}
const close = server => new Promise(resolve => server.close(resolve))

test('LAN gateway bypasses only import POST for the actual allowlisted peer', async t => {
  const privateServer = createPrivateAiImportServer({
    clients: ['127.0.0.1'],
    handle: async req => ({ imported: true, path: req.url }),
  })
  const privatePort = await listen(privateServer)
  t.after(() => close(privateServer))

  const publicServer = createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json')
    if (req.method === 'POST' && req.url === '/api/v1/admin/races/ai-import') {
      res.statusCode = 401
      return res.end(JSON.stringify({ error: 'Bearer key required' }))
    }
    res.end(JSON.stringify({ via: 'public-auth-gateway', path: req.url }))
  })
  const publicPort = await listen(publicServer)
  t.after(() => close(publicServer))

  async function gateway(clients, enabled = true) {
    const server = createAdminProxy({
      host: 'races.example.test',
      lanHost: 'server.example:8787',
      origins: new Set(['http://races.example.test', 'https://races.example.test']),
      publicPort,
      privatePort,
      lanEnabled: enabled,
      lanClients: clients,
    })
    const port = await listen(server)
    t.after(() => close(server))
    return (path, method, host, forwarded) => new Promise((resolve, reject) => {
      const req = httpRequest({ hostname: '127.0.0.1', port, path, method, headers: {
        host, origin: 'http://' + host, 'content-type': 'application/json',
        cookie: 'racepro_session=valid-admin-session', 'x-forwarded-for': forwarded,
      } }, res => {
        const chunks = []
        res.on('data', chunk => chunks.push(chunk))
        res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString() }))
      })
      req.on('error', reject)
      if (method === 'GET' || method === 'DELETE') req.end()
      else req.end('{}')
    })
  }

  const lanCall = await gateway(['127.0.0.1'])
  const imported = await lanCall('/api/v1/admin/races/ai-import', 'POST', 'server.example:8787', '203.0.113.9')
  const importedText = imported.text
  assert.equal(imported.status, 201, importedText)
  const importedBody = JSON.parse(importedText)
  assert.equal(importedBody.imported, true)
  const ordinaryApi = await lanCall('/api/v1/races', 'GET', 'server.example:8787', '203.0.113.9')
  assert.equal(JSON.parse(ordinaryApi.text).via, 'public-auth-gateway')
  for (const [path, method] of [
    ['/api/v1/admin/ai-import-keys', 'GET'],
    ['/api/v1/admin/ai-import-keys', 'POST'],
    ['/api/v1/admin/ai-import-keys/00000000-0000-0000-0000-000000000000', 'DELETE'],
  ]) {
    const result = await lanCall(path, method, 'races.example.test', '203.0.113.9')
    assert.equal(result.status, 200, path)
    assert.equal(JSON.parse(result.text).via, 'public-auth-gateway')
  }
  for (const path of [
    '/', '/status.json',
    '/m', '/m/', '/m/races/example', '/m/assets/app.js',
    '/profile', '/profile/',
    '/races', '/races?q=%E5%8E%A6%E9%97%A8', '/races?status=open',
    '/races/00000000-0000-0000-0000-000000000000',
  ]) {
    const page = await lanCall(path, 'GET', 'server.example:8787', '203.0.113.9')
    assert.equal(page.status, 200, path)
    assert.equal(JSON.parse(page.text).via, 'public-auth-gateway')
  }
  for (const path of ['/races/', '/races/unknown/extra', '/races/..%2Fadmin']) {
    const denied = await lanCall(path, 'GET', 'server.example:8787', '203.0.113.9')
    assert.equal(denied.status, 404, path)
  }
  const adminPage = await lanCall('/admin/', 'GET', 'races.example.test', '203.0.113.9')
  assert.equal(adminPage.status, 200)
  assert.equal(JSON.parse(adminPage.text).path, '/admin/')
  const plazaPost = await lanCall('/races', 'POST', 'server.example:8787', '203.0.113.9')
  assert.equal(plazaPost.status, 404, 'non-GET page requests are not allowlisted')
  const otherPost = await lanCall('/api/v1/admin/races', 'POST', 'server.example:8787', '203.0.113.9')
  assert.equal(JSON.parse(otherPost.text).via, 'public-auth-gateway')
  const domainViaLan = await lanCall('/api/v1/admin/races/ai-import', 'POST',
    'races.example.test', '203.0.113.9')
  assert.equal(domainViaLan.status, 401)

  const disabledCall = await gateway(['127.0.0.1'], false)
  const disabledImport = await disabledCall('/api/v1/admin/races/ai-import', 'POST',
    'server.example:8787', '203.0.113.9')
  assert.equal(disabledImport.status, 401)

  const caddyCall = await gateway(['192.0.2.44'])
  const publicImport = await caddyCall('/api/v1/admin/races/ai-import', 'POST',
    'races.example.test', '192.0.2.44')
  assert.equal(publicImport.status, 401)
  const spoofedHost = await caddyCall('/api/v1/admin/races/ai-import', 'POST',
    'server.example:8787', '192.0.2.44')
  assert.equal(spoofedHost.status, 401)
})

test('gateway forwards validated host and origin to the loopback backend', async t => {
  let upstreamHeaders
  const publicServer = createServer((req, res) => {
    upstreamHeaders = req.headers
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ ok: true }))
  })
  const publicPort = await listen(publicServer)
  t.after(() => close(publicServer))

  const server = createAdminProxy({
    host: 'www.racepro.run',
    lanHost: '192.168.3.42:8787',
    origins: new Set(['http://www.racepro.run', 'https://www.racepro.run']),
    publicPort,
    privatePort: publicPort,
    lanEnabled: false,
    lanClients: [],
  })
  const port = await listen(server)
  t.after(() => close(server))

  const result = await new Promise((resolve, reject) => {
    const req = httpRequest({ hostname: '127.0.0.1', port, path: '/api/v1/profile', method: 'GET', headers: {
      host: 'www.racepro.run',
      origin: 'https://www.racepro.run',
      'x-forwarded-host': 'evil.example',
      'x-forwarded-proto': 'https',
    } }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString() }))
    })
    req.on('error', reject)
    req.end()
  })
  assert.equal(result.status, 200, result.text)
  assert.equal(upstreamHeaders.host, '127.0.0.1:8080')
  assert.equal(upstreamHeaders.origin, 'https://www.racepro.run')
  assert.equal(upstreamHeaders['x-forwarded-host'], 'www.racepro.run')
  assert.equal(upstreamHeaders['x-forwarded-proto'], 'https')
  assert.equal(upstreamHeaders['x-forwarded-for'], '127.0.0.1')
})

test('register API is reachable through the public proxy and strips caller X-Forwarded-For', async t => {
  const upstreamHeaders = {}
  const upstream = createServer((req, res) => {
    Object.assign(upstreamHeaders, req.headers)
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ registered: true, method: req.method, path: req.url }))
  })
  const publicPort = await listen(upstream)
  t.after(() => close(upstream))

  const proxy = createAdminProxy({
    host: 'www.racepro.run',
    origins: new Set(['https://www.racepro.run']),
    publicPort,
    privatePort: publicPort,
    lanEnabled: false,
    lanClients: [],
  })
  const port = await listen(proxy)
  t.after(() => close(proxy))

  const result = await new Promise((resolve, reject) => {
    const req = httpRequest({ hostname: '127.0.0.1', port, path: '/api/v1/auth/register', method: 'POST', headers: {
      host: 'www.racepro.run',
      origin: 'https://www.racepro.run',
      'content-type': 'application/json',
      'x-forwarded-for': '203.0.113.99',
    } }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString() }))
    })
    req.on('error', reject)
    req.end('{}')
  })
  assert.equal(result.status, 200, result.text)
  assert.deepEqual(JSON.parse(result.text), { registered: true, method: 'POST', path: '/api/v1/auth/register' })
  assert.equal(upstreamHeaders['x-forwarded-for'], '127.0.0.1')
})

test('photo proxy allows only the collection, file GET and photo DELETE routes', async t => {
  const upstreamCalls = []
  const upstream = createServer((req, res) => {
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => {
      upstreamCalls.push({ method: req.method, path: req.url, body: Buffer.concat(chunks).toString() })
      if (req.url.includes('raceId=error')) {
        res.statusCode = 500
        return res.end('{"error":"database unavailable"}')
      }
      if (req.url.startsWith('/api/v1/race-photos?')) return res.end('[]')
      if (req.method === 'POST') { res.statusCode = 201; return res.end('{"created":true}') }
      if (req.url.endsWith('/file')) return res.end('file')
      if (req.method === 'DELETE') return res.end('{"deleted":true}')
      res.statusCode = 500
      res.end('{"error":"backend failure"}')
    })
  })
  const publicPort = await listen(upstream)
  t.after(() => close(upstream))
  const proxy = createAdminProxy({
    host: 'photos.example.test', origins: new Set(['https://photos.example.test']),
    publicPort, privatePort: publicPort, lanEnabled: false, lanClients: [],
  })
  const port = await listen(proxy)
  t.after(() => close(proxy))
  const call = (path, method = 'GET', body = '') => new Promise((resolve, reject) => {
    const req = httpRequest({ hostname: '127.0.0.1', port, path, method, headers: {
      host: 'photos.example.test', origin: 'https://photos.example.test',
    } }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString() }))
    })
    req.on('error', reject)
    req.end(body)
  })
  const id = '00000000-0000-0000-0000-000000000000'
  assert.deepEqual(await call('/api/v1/race-photos?raceId=empty'), { status: 200, body: '[]' })
  assert.deepEqual(await call('/api/v1/race-photos?raceId=error'), {
    status: 500, body: '{"error":"database unavailable"}',
  })
  assert.deepEqual(await call('/api/v1/race-photos', 'POST', 'multipart bytes'), {
    status: 201, body: '{"created":true}',
  })
  assert.deepEqual(await call('/api/v1/race-photos/' + id + '/file'), { status: 200, body: 'file' })
  assert.deepEqual(await call('/api/v1/race-photos/' + id, 'DELETE'), {
    status: 200, body: '{"deleted":true}',
  })
  for (const [path, method] of [
    ['/api/v1/race-photos', 'PUT'],
    ['/api/v1/race-photos', 'DELETE'],
    ['/api/v1/race-photos/' + id + '/file', 'POST'],
    ['/api/v1/race-photos/' + id, 'GET'],
    ['/api/v1/race-photos/not-a-uuid/file', 'GET'],
    ['/api/v1/race-photos/' + id + '/extra', 'GET'],
    ['/api/v1/race-photos-extra', 'GET'],
  ]) {
    const result = await call(path, method)
    const recognized = path === '/api/v1/race-photos' ||
      path === '/api/v1/race-photos/' + id || path === '/api/v1/race-photos/' + id + '/file'
    assert.equal(result.status, recognized ? 405 : 404)
  }
  assert.equal(upstreamCalls.length, 5)
})

test('results API reaches the authenticated backend through the gateway for all CRUD methods', async t => {
  const upstreamHeaders = []
  const results = new Map()
  const publicServer = createServer((req, res) => {
    upstreamHeaders.push(req.headers)
    res.setHeader('Content-Type', 'application/json')
    // Same authentication rule as backend/server.mjs:auth.requireUser.
    if (req.headers.cookie !== 'racepro_session=valid-runner-session') {
      res.statusCode = 401
      return res.end(JSON.stringify({ error: '请先登录' }))
    }
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => {
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined
      const path = req.url.split('?')[0]
      if (path === '/api/v1/results' && req.method === 'GET')
        return res.end(JSON.stringify([...results.values()]))
      if (path === '/api/v1/results' && req.method === 'POST') {
        const record = { id: '1', ...body }
        results.set(record.id, record)
        res.statusCode = 201
        return res.end(JSON.stringify(record))
      }
      const match = /^\/api\/v1\/results\/(\d+)$/.exec(path)
      if (match && req.method === 'PUT') {
        const record = { ...results.get(match[1]), ...body }
        results.set(match[1], record)
        return res.end(JSON.stringify(record))
      }
      if (match && req.method === 'DELETE') {
        results.delete(match[1])
        return res.end(JSON.stringify({ deleted: true }))
      }
      res.statusCode = 404
      res.end(JSON.stringify({ error: '未找到该成绩记录' }))
    })
  })
  const publicPort = await listen(publicServer)
  t.after(() => close(publicServer))

  const proxy = createAdminProxy({
    host: 'www.racepro.run',
    origins: new Set(['http://www.racepro.run', 'https://www.racepro.run']),
    publicPort,
    privatePort: publicPort,
    lanEnabled: false,
    lanClients: [],
  })
  const port = await listen(proxy)
  t.after(() => close(proxy))

  const call = (path, method, { cookie = '', origin = 'https://www.racepro.run', host = 'www.racepro.run', forwarded } = {}) =>
    new Promise((resolve, reject) => {
      const headers = {
        host,
        ...(origin ? { origin } : {}),
        'content-type': 'application/json',
        ...(cookie ? { cookie } : {}),
        ...(forwarded ? { 'x-forwarded-for': forwarded } : {}),
      }
      const req = httpRequest({ hostname: '127.0.0.1', port, path, method, headers }, res => {
        const chunks = []
        res.on('data', chunk => chunks.push(chunk))
        res.on('end', () => resolve({
          status: res.statusCode,
          body: Buffer.concat(chunks).toString() ? JSON.parse(Buffer.concat(chunks).toString()) : undefined,
        }))
      })
      req.on('error', reject)
      if (method === 'GET' || method === 'DELETE') req.end()
      else req.end(JSON.stringify({ raceName: '戈壁超百' }))
    })

  const auth = { cookie: 'racepro_session=valid-runner-session' }
  // Unauthenticated requests must be forwarded to the backend and rejected as 401, not 404.
  for (const [path, method] of [
    ['/api/v1/results', 'GET'],
    ['/api/v1/results', 'POST'],
    ['/api/v1/results/1', 'PUT'],
    ['/api/v1/results/1', 'DELETE'],
  ]) {
    const unauth = await call(path, method)
    assert.equal(unauth.status, 401, `${method} ${path}`)
  }

  const empty = await call('/api/v1/results', 'GET', auth)
  assert.equal(empty.status, 200, JSON.stringify(empty.body))
  assert.deepEqual(empty.body, [])

  const created = await call('/api/v1/results', 'POST', auth)
  assert.equal(created.status, 201, JSON.stringify(created.body))
  assert.equal(created.body.raceName, '戈壁超百')
  assert.equal(created.body.id, '1')

  const listed = await call('/api/v1/results', 'GET', auth)
  assert.equal(listed.status, 200)
  assert.equal(listed.body.length, 1)

  const updated = await call('/api/v1/results/1', 'PUT', { ...auth, forwarded: '203.0.113.99' })
  assert.equal(updated.status, 200, JSON.stringify(updated.body))
  assert.equal(updated.body.raceName, '戈壁超百')
  assert.equal(upstreamHeaders.at(-1)['x-forwarded-for'], '127.0.0.1')

  const deleted = await call('/api/v1/results/1', 'DELETE', auth)
  assert.equal(deleted.status, 200, JSON.stringify(deleted.body))
  assert.deepEqual(deleted.body, { deleted: true })
  assert.deepEqual((await call('/api/v1/results', 'GET', auth)).body, [])

  // Host/Origin checks stay in force for results writes and reads.
  for (const options of [
    { ...auth, host: 'evil.example' },
    { ...auth, origin: null },
    { ...auth, origin: 'https://evil.example' },
  ]) {
    const denied = await call('/api/v1/results', 'POST', options)
    assert.equal(denied.status, 403, JSON.stringify(options))
  }
  assert.equal((await call('/api/v1/results/1', 'DELETE', { ...auth, origin: 'https://evil.example' })).status, 403)

  // Only the exact backend-supported result paths are allowlisted.
  for (const [path, method] of [
    ['/api/v1/results/abc', 'GET'],
    ['/api/v1/results/1/extra', 'GET'],
    ['/api/v1/results/', 'POST'],
  ]) {
    const missing = await call(path, method, auth)
    assert.equal(missing.status, 404, `${method} ${path}`)
  }
})

test('results track routes allow only upload POST, file GET, splits GET and delete, with strict paths and methods', async t => {
  const upstreamCalls = []
  const upstream = createServer((req, res) => {
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString()
      const path = req.url.split('?')[0]
      upstreamCalls.push({ method: req.method, path: req.url, cookie: req.headers.cookie || '', body })
      res.setHeader('Content-Type', 'application/json')
      // Same authentication rule as backend/server.mjs:requireUser.
      if (req.headers.cookie !== 'racepro_session=valid-runner-session') {
        res.statusCode = 401
        return res.end(JSON.stringify({ error: '请先登录' }))
      }
      if (req.method === 'POST' && path === '/api/v1/results/1/track')
        return res.end(JSON.stringify({ ok: true, result: { id: '1', trackName: 'run.gpx' } }))
      if (req.method === 'GET' && path === '/api/v1/results/1/track/file')
        return res.end('gpx file')
      if (req.method === 'GET' && path === '/api/v1/results/1/track/splits')
        return res.end(JSON.stringify({ available: true, reason: null, items: [] }))
      if (req.method === 'DELETE' && path === '/api/v1/results/1/track/delete')
        return res.end(JSON.stringify({ deleted: true, result: { id: '1', trackKey: null } }))
      res.statusCode = 500
      res.end(JSON.stringify({ error: 'unexpected route' }))
    })
  })
  const publicPort = await listen(upstream)
  t.after(() => close(upstream))
  const proxy = createAdminProxy({
    host: 'www.racepro.run',
    origins: new Set(['https://www.racepro.run']),
    publicPort,
    privatePort: publicPort,
    lanEnabled: false,
    lanClients: [],
  })
  const port = await listen(proxy)
  t.after(() => close(proxy))

  const call = (path, method = 'GET', { cookie = '', origin = 'https://www.racepro.run', host = 'www.racepro.run', contentType = '', body = '' } = {}) =>
    new Promise((resolve, reject) => {
      const headers = {
        host,
        ...(origin ? { origin } : {}),
        ...(contentType ? { 'content-type': contentType } : {}),
        ...(cookie ? { cookie } : {}),
      }
      const req = httpRequest({ hostname: '127.0.0.1', port, path, method, headers }, res => {
        const chunks = []
        res.on('data', chunk => chunks.push(chunk))
        res.on('end', () => resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks).toString(),
        }))
      })
      req.on('error', reject)
      req.end(body)
    })

  const uploadHeaders = { contentType: 'multipart/form-data; boundary=x', body: '--x--\r\n' }
  // Unauthenticated track requests must reach the backend (401), not be denied as 404 by the gateway.
  for (const [path, method] of [
    ['/api/v1/results/1/track', 'POST'],
    ['/api/v1/results/1/track/file', 'GET'],
    ['/api/v1/results/1/track/splits', 'GET'],
    ['/api/v1/results/1/track/delete', 'DELETE'],
  ]) {
    const result = await call(path, method, method === 'POST' ? uploadHeaders : {})
    assert.equal(result.status, 401, `${method} ${path}: ${result.body}`)
    assert.match(result.body, /请先登录/)
  }

  const auth = { cookie: 'racepro_session=valid-runner-session' }
  const uploaded = await call('/api/v1/results/1/track', 'POST', { ...auth, ...uploadHeaders })
  assert.equal(uploaded.status, 200, uploaded.body)
  assert.deepEqual(JSON.parse(uploaded.body), { ok: true, result: { id: '1', trackName: 'run.gpx' } })
  assert.deepEqual(upstreamCalls.at(-1), {
    method: 'POST',
    path: '/api/v1/results/1/track',
    cookie: 'racepro_session=valid-runner-session',
    body: '--x--\r\n',
  })

  const file = await call('/api/v1/results/1/track/file', 'GET', auth)
  assert.equal(file.status, 200, file.body)
  assert.equal(file.body, 'gpx file')
  const download = await call('/api/v1/results/1/track/file?v=key', 'GET', auth)
  assert.equal(download.status, 200, download.body)

  const splits = await call('/api/v1/results/1/track/splits', 'GET', auth)
  assert.equal(splits.status, 200, splits.body)
  assert.deepEqual(JSON.parse(splits.body), { available: true, reason: null, items: [] })
  const splitsQuery = await call('/api/v1/results/1/track/splits?v=key', 'GET', auth)
  assert.equal(splitsQuery.status, 200, splitsQuery.body)

  const deleted = await call('/api/v1/results/1/track/delete', 'DELETE', auth)
  assert.equal(deleted.status, 200, deleted.body)
  assert.deepEqual(JSON.parse(deleted.body), { deleted: true, result: { id: '1', trackKey: null } })

  // Host/Origin checks stay in force for track writes and reads.
  for (const options of [
    { ...auth, host: 'evil.example' },
    { ...auth, origin: null },
    { ...auth, origin: 'https://evil.example' },
  ]) {
    const denied = await call('/api/v1/results/1/track', 'POST', { ...options, ...uploadHeaders })
    assert.equal(denied.status, 403, JSON.stringify(options))
  }
  assert.equal((await call('/api/v1/results/1/track/file', 'GET', { ...auth, origin: 'https://evil.example' })).status, 403)
  assert.equal((await call('/api/v1/results/1/track/splits', 'GET', { ...auth, origin: 'https://evil.example' })).status, 403)

  for (const [path, method] of [
    ['/api/v1/results/1/track', 'GET'],
    ['/api/v1/results/1/track', 'PUT'],
    ['/api/v1/results/1/track', 'DELETE'],
    ['/api/v1/results/1/track/file', 'POST'],
    ['/api/v1/results/1/track/file', 'DELETE'],
    ['/api/v1/results/1/track/splits', 'POST'],
    ['/api/v1/results/1/track/splits', 'PUT'],
    ['/api/v1/results/1/track/splits', 'DELETE'],
    ['/api/v1/results/1/track/delete', 'GET'],
    ['/api/v1/results/1/track/delete', 'POST'],
  ]) {
    const wrongMethod = await call(path, method, auth)
    assert.equal(wrongMethod.status, 405, `${method} ${path}`)
    assert.equal(wrongMethod.body, '')
  }

  for (const [path, method] of [
    ['/api/v1/results/abc/track', 'POST'],
    ['/api/v1/results/1/track/', 'POST'],
    ['/api/v1/results/1/track/extra', 'GET'],
    ['/api/v1/results/1/track/file/extra', 'GET'],
    ['/api/v1/results/1/track/splits/extra', 'GET'],
    ['/api/v1/results/abc/track/splits', 'GET'],
    ['/api/v1/results/1/track/delete/extra', 'DELETE'],
    ['/api/v1/results/1/trackfile', 'GET'],
    ['/api/v1/results//track', 'POST'],
  ]) {
    const missing = await call(path, method, auth)
    assert.equal(missing.status, 404, `${method} ${path}`)
    assert.equal(missing.body, '')
  }
  // Only the four unauthenticated probes and six authenticated calls reached the backend.
  assert.equal(upstreamCalls.length, 10)
})

test('personal race routes reach the authenticated backend with strict paths and methods', async t => {
  const upstreamCalls = []
  const upstream = createServer((req, res) => {
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => {
      upstreamCalls.push({ method: req.method, path: req.url, cookie: req.headers.cookie || '' })
      res.setHeader('Content-Type', 'application/json')
      if (req.headers.cookie !== 'racepro_session=valid-runner-session') {
        res.statusCode = 401
        return res.end(JSON.stringify({ error: '请先登录' }))
      }
      res.end(JSON.stringify({ ok: true, method: req.method, path: req.url.split('?')[0] }))
    })
  })
  const publicPort = await listen(upstream)
  t.after(() => close(upstream))

  const proxy = createAdminProxy({
    host: 'www.racepro.run',
    origins: new Set(['http://www.racepro.run', 'https://www.racepro.run']),
    publicPort,
    privatePort: publicPort,
    lanEnabled: false,
    lanClients: [],
  })
  const port = await listen(proxy)
  t.after(() => close(proxy))

  const call = (path, method, { cookie = '', origin = 'https://www.racepro.run' } = {}) =>
    new Promise((resolve, reject) => {
      const headers = {
        host: 'www.racepro.run',
        ...(origin ? { origin } : {}),
        'content-type': 'application/json',
        ...(cookie ? { cookie } : {}),
      }
      const req = httpRequest({ hostname: '127.0.0.1', port, path, method, headers }, res => {
        const chunks = []
        res.on('data', chunk => chunks.push(chunk))
        res.on('end', () => resolve({
          status: res.statusCode,
          body: Buffer.concat(chunks).toString() ? JSON.parse(Buffer.concat(chunks).toString()) : undefined,
        }))
      })
      req.on('error', reject)
      if (method === 'GET' || method === 'DELETE') req.end()
      else req.end(JSON.stringify({ raceId: 'utmb-2027' }))
    })

  const auth = { cookie: 'racepro_session=valid-runner-session' }
  const allowed = [
    ['/api/v1/me/races', 'GET'],
    ['/api/v1/me/races', 'POST'],
    ['/api/v1/me/races/utmb-2027', 'PUT'],
    ['/api/v1/me/races/utmb-2027', 'DELETE'],
    ['/api/v1/me/races/race%2Fwith%20space', 'PUT'],
    ['/api/v1/me/races/migrate/dry-run', 'POST'],
    ['/api/v1/me/races/migrate/apply', 'POST'],
    ['/api/v1/me/races/migration-status', 'GET'],
  ]
  for (const [path, method] of allowed) {
    const unauth = await call(path, method)
    assert.equal(unauth.status, 401, `${method} ${path}`)
    const result = await call(path, method, auth)
    assert.equal(result.status, 200, `${method} ${path}`)
    assert.equal(result.body.ok, true)
  }
  assert.equal((await call('/api/v1/me/races', 'POST', { ...auth, origin: 'https://evil.example' })).status, 403)
  assert.equal((await call('/api/v1/me/races', 'POST', { ...auth, origin: null })).status, 403)
  for (const [path, method] of [
    ['/api/v1/me/races/', 'GET'],
    ['/api/v1/me/races/a/b/c', 'GET'],
    ['/api/v1/me/races/migrate/other', 'POST'],
    ['/api/v1/me/races/migration-status/extra', 'GET'],
  ]) {
    const missing = await call(path, method, auth)
    assert.equal(missing.status, 404, `${method} ${path}`)
  }
  assert.equal(upstreamCalls.length, allowed.length * 2)
})

test('results import-url route is allowlisted through the gateway for POST only, keeping Host/Origin checks', async t => {
  const upstreamCalls = []
  const upstream = createServer((req, res) => {
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString()
      upstreamCalls.push({ method: req.method, path: req.url, cookie: req.headers.cookie || '', origin: req.headers.origin || '' })
      res.setHeader('Content-Type', 'application/json')
      if (req.headers.cookie !== 'racepro_session=valid-runner-session') {
        res.statusCode = 401
        return res.end(JSON.stringify({ error: '请先登录' }))
      }
      if (req.method !== 'POST') {
        res.statusCode = 405
        return res.end(JSON.stringify({ error: 'Method not allowed' }))
      }
      res.end(JSON.stringify({ ok: true, parsed: true, sourceUrl: 'https://example.com/r', host: 'example.com', candidates: [], echo: JSON.parse(body) }))
    })
  })
  const publicPort = await listen(upstream)
  t.after(() => close(upstream))
  const proxy = createAdminProxy({
    host: 'www.racepro.run',
    origins: new Set(['https://www.racepro.run']),
    publicPort,
    privatePort: publicPort,
    lanEnabled: false,
    lanClients: [],
  })
  const port = await listen(proxy)
  t.after(() => close(proxy))

  const call = (path, method, { cookie = '', origin = 'https://www.racepro.run', body = JSON.stringify({ url: 'https://example.com/r', raceId: 'r1' }) } = {}) =>
    new Promise((resolve, reject) => {
      const req = httpRequest({
        hostname: '127.0.0.1', port, path, method,
        headers: {
          host: 'www.racepro.run',
          ...(origin ? { origin } : {}),
          'content-type': 'application/json',
          ...(cookie ? { cookie } : {}),
        },
      }, res => {
        const chunks = []
        res.on('data', chunk => chunks.push(chunk))
        res.on('end', () => resolve({
          status: res.statusCode,
          body: Buffer.concat(chunks).toString() ? JSON.parse(Buffer.concat(chunks).toString()) : undefined,
        }))
      })
      req.on('error', reject)
      req.end(method === 'GET' ? undefined : body)
    })

  const auth = { cookie: 'racepro_session=valid-runner-session' }
  const unauth = await call('/api/v1/results/import-url', 'POST')
  assert.equal(unauth.status, 401)
  assert.deepEqual(unauth.body, { error: '请先登录' })
  const ok = await call('/api/v1/results/import-url', 'POST', auth)
  assert.equal(ok.status, 200)
  assert.equal(ok.body.ok, true)
  assert.equal(ok.body.parsed, true)
  assert.deepEqual(ok.body.echo, { url: 'https://example.com/r', raceId: 'r1' })
  const getMethod = await call('/api/v1/results/import-url', 'GET', auth)
  assert.equal(getMethod.status, 405)
  assert.equal(upstreamCalls.at(-1).method, 'GET')
  assert.equal(upstreamCalls.at(-1).path, '/api/v1/results/import-url')
  assert.equal(upstreamCalls.at(-1).origin, 'https://www.racepro.run')
  for (const options of [
    { ...auth, origin: null },
    { ...auth, origin: 'https://evil.example' },
  ]) {
    const denied = await call('/api/v1/results/import-url', 'POST', options)
    assert.equal(denied.status, 403, JSON.stringify(options))
  }
  for (const [path, method] of [
    ['/api/v1/results/import-url/extra', 'POST'],
    ['/api/v1/results/import-urlx', 'POST'],
    ['/api/v1/results/import-ur', 'POST'],
  ]) {
    const missing = await call(path, method, auth)
    assert.equal(missing.status, 404, `${method} ${path}`)
  }
  assert.equal(upstreamCalls.length, 3)
})

test('community ops routes allow only documented paths and methods and admin pages', async t => {
  const upstreamCalls = []
  const upstream = createServer((req, res) => {
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => {
      upstreamCalls.push({
        method: req.method,
        path: req.url,
        cookie: req.headers.cookie || '',
        origin: req.headers.origin || '',
        body: Buffer.concat(chunks).toString(),
      })
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ ok: true, method: req.method, path: req.url }))
    })
  })
  const publicPort = await listen(upstream)
  t.after(() => close(upstream))
  const proxy = createAdminProxy({
    host: 'www.racepro.run',
    origins: new Set(['http://www.racepro.run', 'https://www.racepro.run']),
    publicPort,
    privatePort: publicPort,
    lanEnabled: false,
    lanClients: [],
  })
  const port = await listen(proxy)
  t.after(() => close(proxy))

  const call = (path, method = 'GET', { cookie = 'racepro_session=valid-admin-session', origin = 'https://www.racepro.run' } = {}) =>
    new Promise((resolve, reject) => {
      const headers = {
        host: 'www.racepro.run',
        ...(origin !== null ? { origin } : {}),
        'content-type': 'application/json',
        ...(cookie ? { cookie } : {}),
      }
      const req = httpRequest({ hostname: '127.0.0.1', port, path, method, headers }, res => {
        const chunks = []
        res.on('data', chunk => chunks.push(chunk))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString()
          resolve({ status: res.statusCode, text, body: text ? JSON.parse(text) : undefined })
        })
      })
      req.on('error', reject)
      if (method === 'GET' || method === 'DELETE') req.end()
      else req.end(JSON.stringify({}))
    })

  const uuid = '00000000-0000-4000-8000-000000000000'
  const allowed = [
    ['/api/v1/races/utmb-2027/result-stats', 'GET'],
    ['/api/v1/races/utmb-2027/result-stats?group=A', 'GET'],
    ['/api/v1/races/utmb-2027/reviews', 'GET'],
    ['/api/v1/races/utmb-2027/reviews?limit=10&offset=0', 'GET'],
    ['/api/v1/races/utmb-2027/review', 'PUT'],
    ['/api/v1/races/utmb-2027/review', 'DELETE'],
    ['/api/v1/admin/quality-summary', 'GET'],
    ['/api/v1/admin/accounts', 'GET'],
    [`/api/v1/admin/accounts/${uuid}/reset-password`, 'POST'],
    ['/api/v1/admin/audit-log', 'GET'],
    ['/api/v1/admin/audit-log?limit=20&offset=0', 'GET'],
    ['/api/v1/admin/reviews', 'GET'],
    ['/api/v1/admin/reviews?status=hidden&limit=20&raceId=utmb-2027', 'GET'],
    ['/api/v1/admin/reviews/12/hide', 'POST'],
  ]
  for (const [path, method] of allowed) {
    const result = await call(path, method)
    assert.equal(result.status, 200, `${method} ${path}: ${result.text}`)
    assert.equal(result.body.ok, true)
    assert.equal(result.body.method, method)
    assert.equal(result.body.path, path)
    const forwarded = upstreamCalls.at(-1)
    assert.equal(forwarded.cookie, 'racepro_session=valid-admin-session')
    assert.equal(forwarded.origin, 'https://www.racepro.run')
    if (method !== 'GET' && method !== 'DELETE') assert.equal(forwarded.body, '{}')
  }
  assert.equal(upstreamCalls.length, allowed.length)

  // Unauthenticated requests still reach the backend (backend decides 401/403, not gateway 404).
  await call('/api/v1/admin/accounts', 'GET', { cookie: '' })
  assert.equal(upstreamCalls.length, allowed.length + 1)
  await call('/api/v1/admin/accounts', 'GET', { cookie: 'racepro_session=valid-admin-session' })
  assert.equal(upstreamCalls.length, allowed.length + 2)

  for (const [path, method] of [
    ['/api/v1/races/utmb-2027/result-stats', 'POST'],
    ['/api/v1/races/utmb-2027/result-stats', 'PUT'],
    ['/api/v1/races/utmb-2027/reviews', 'POST'],
    ['/api/v1/races/utmb-2027/reviews', 'DELETE'],
    ['/api/v1/races/utmb-2027/review', 'GET'],
    ['/api/v1/races/utmb-2027/review', 'POST'],
    ['/api/v1/admin/quality-summary', 'POST'],
    ['/api/v1/admin/accounts', 'POST'],
    [`/api/v1/admin/accounts/${uuid}/reset-password`, 'GET'],
    [`/api/v1/admin/accounts/${uuid}/reset-password`, 'PUT'],
    ['/api/v1/admin/audit-log', 'POST'],
    ['/api/v1/admin/reviews', 'POST'],
    ['/api/v1/admin/reviews/12/hide', 'GET'],
    ['/api/v1/admin/reviews/12/hide', 'PUT'],
  ]) {
    const denied = await call(path, method)
    assert.equal(denied.status, 405, `${method} ${path}`)
    assert.equal(denied.text, '')
  }
  for (const [path, method] of [
    ['/api/v1/races/utmb-2027/result-stats/extra', 'GET'],
    ['/api/v1/races/utmb-2027/result-stats/', 'GET'],
    ['/api/v1/races/utmb-2027/reviews/extra', 'GET'],
    ['/api/v1/races/utmb-2027/review/extra', 'PUT'],
    ['/api/v1/races//result-stats', 'GET'],
    ['/api/v1/admin/quality-summary/', 'GET'],
    ['/api/v1/admin/accounts/extra', 'GET'],
    ['/api/v1/admin/accounts/not-a-uuid/reset-password', 'POST'],
    [`/api/v1/admin/accounts/${uuid}/reset-password/extra`, 'POST'],
    ['/api/v1/admin/audit-log/extra', 'GET'],
    ['/api/v1/admin/reviews/abc/hide', 'POST'],
    ['/api/v1/admin/reviews/12/hide/extra', 'POST'],
    ['/api/v1/admin/reviews-extra', 'GET'],
  ]) {
    const missing = await call(path, method)
    assert.equal(missing.status, 404, `${method} ${path}`)
    assert.equal(missing.text, '')
  }
  for (const [path, method, options] of [
    ['/api/v1/admin/quality-summary', 'GET', { origin: 'https://evil.example' }],
    ['/api/v1/admin/reviews/12/hide', 'POST', { origin: null }],
    ['/api/v1/races/utmb-2027/review', 'PUT', { origin: 'https://evil.example' }],
    ['/api/v1/admin/accounts', 'GET', { cookie: '', origin: 'https://evil.example' }],
  ]) {
    const forbidden = await call(path, method, options)
    assert.equal(forbidden.status, 403, `${method} ${path}`)
  }
  assert.equal(upstreamCalls.length, allowed.length + 2)

  // Admin pages (with/without trailing slash) are allowed for GET only.
  for (const path of ['/admin/accounts', '/admin/accounts/', '/admin/reviews', '/admin/reviews/']) {
    const page = await call(path, 'GET')
    assert.equal(page.status, 200, path)
    assert.equal(page.body.ok, true)
  }
  assert.equal(upstreamCalls.length, allowed.length + 6)
  for (const path of ['/admin/accounts/extra', '/admin/reviews/extra', '/admin/reviews/12']) {
    const missing = await call(path, 'GET')
    assert.equal(missing.status, 404, path)
  }
  assert.equal((await call('/admin/reviews', 'POST')).status, 404)
  assert.equal(upstreamCalls.length, allowed.length + 6)
})

test('gear routes allow only documented paths and methods', async t => {
  const upstreamCalls = []
  const upstream = createServer((req, res) => {
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => {
      upstreamCalls.push({
        method: req.method,
        path: req.url,
        cookie: req.headers.cookie || '',
        origin: req.headers.origin || '',
        body: Buffer.concat(chunks).toString(),
      })
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ ok: true, method: req.method, path: req.url }))
    })
  })
  const publicPort = await listen(upstream)
  t.after(() => close(upstream))
  const proxy = createAdminProxy({
    host: 'www.racepro.run',
    origins: new Set(['http://www.racepro.run', 'https://www.racepro.run']),
    publicPort,
    privatePort: publicPort,
    lanEnabled: false,
    lanClients: [],
  })
  const port = await listen(proxy)
  t.after(() => close(proxy))

  const call = (path, method = 'GET', { cookie = 'racepro_session=valid-admin-session', origin = 'https://www.racepro.run' } = {}) =>
    new Promise((resolve, reject) => {
      const headers = {
        host: 'www.racepro.run',
        ...(origin !== null ? { origin } : {}),
        'content-type': 'application/json',
        ...(cookie ? { cookie } : {}),
      }
      const req = httpRequest({ hostname: '127.0.0.1', port, path, method, headers }, res => {
        const chunks = []
        res.on('data', chunk => chunks.push(chunk))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString()
          resolve({ status: res.statusCode, text, body: text ? JSON.parse(text) : undefined })
        })
      })
      req.on('error', reject)
      if (method === 'GET' || method === 'DELETE') req.end()
      else req.end(JSON.stringify({}))
    })

  const allowed = [
    ['/api/v1/gear', 'GET'],
    ['/api/v1/gear?status=active&category=running_shoe', 'GET'],
    ['/api/v1/gear', 'POST'],
    ['/api/v1/gear/12', 'PUT'],
    ['/api/v1/gear/12', 'PATCH'],
    ['/api/v1/gear/12', 'DELETE'],
    ['/api/v1/gear/12/usage', 'GET'],
    ['/api/v1/gear/checklist?raceId=r1&group=50K', 'GET'],
    ['/api/v1/gear/checklist', 'PUT'],
    ['/api/v1/gear-photos', 'POST'],
    ['/api/v1/gear-photos/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.png', 'GET'],
  ]
  for (const [path, method] of allowed) {
    const result = await call(path, method)
    assert.equal(result.status, 200, `${method} ${path}: ${result.text}`)
    assert.equal(result.body.ok, true)
    assert.equal(result.body.method, method)
    assert.equal(result.body.path, path)
    const forwarded = upstreamCalls.at(-1)
    assert.equal(forwarded.cookie, 'racepro_session=valid-admin-session')
    assert.equal(forwarded.origin, 'https://www.racepro.run')
    if (method !== 'GET' && method !== 'DELETE') assert.equal(forwarded.body, '{}')
  }
  assert.equal(upstreamCalls.length, allowed.length)

  for (const [path, method] of [
    ['/api/v1/gear', 'DELETE'],
    ['/api/v1/gear', 'PUT'],
    ['/api/v1/gear', 'PATCH'],
    ['/api/v1/gear/12', 'GET'],
    ['/api/v1/gear/12', 'POST'],
    ['/api/v1/gear/12/usage', 'POST'],
    ['/api/v1/gear/12/usage', 'DELETE'],
    ['/api/v1/gear/checklist', 'POST'],
    ['/api/v1/gear/checklist', 'PATCH'],
    ['/api/v1/gear/checklist', 'DELETE'],
    ['/api/v1/gear-photos', 'GET'],
    ['/api/v1/gear-photos', 'PUT'],
    ['/api/v1/gear-photos', 'DELETE'],
    ['/api/v1/gear-photos/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.png', 'POST'],
    ['/api/v1/gear-photos/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.png', 'DELETE'],
  ]) {
    const denied = await call(path, method)
    assert.equal(denied.status, 405, `${method} ${path}`)
    assert.equal(denied.text, '')
  }
  for (const [path, method] of [
    ['/api/v1/gear/abc', 'GET'],
    ['/api/v1/gear/12/extra', 'GET'],
    ['/api/v1/gear/12/usage/extra', 'GET'],
    ['/api/v1/gear/checklist/extra', 'GET'],
    ['/api/v1/gear/', 'GET'],
    ['/api/v1/gear-extra', 'GET'],
    ['/api/v1/gear-photos/extra', 'GET'],
    ['/api/v1/gear-photos/zzz/22222222-2222-4222-8222-222222222222.png', 'GET'],
    ['/api/v1/gear-photos/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.txt', 'GET'],
  ]) {
    const missing = await call(path, method)
    assert.equal(missing.status, 404, `${method} ${path}`)
    assert.equal(missing.text, '')
  }
  for (const [path, method, options] of [
    ['/api/v1/gear', 'GET', { origin: 'https://evil.example' }],
    ['/api/v1/gear/checklist', 'PUT', { origin: null }],
  ]) {
    const forbidden = await call(path, method, options)
    assert.equal(forbidden.status, 403, `${method} ${path}`)
  }
  assert.equal(upstreamCalls.length, allowed.length)
})

test('results summary API and new page routes are allowlisted with strict methods and paths', async t => {
  const upstreamCalls = []
  const upstream = createServer((req, res) => {
    req.resume()
    req.on('end', () => {
      upstreamCalls.push({ method: req.method, path: req.url })
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ ok: true, method: req.method, path: req.url }))
    })
  })
  const publicPort = await listen(upstream)
  t.after(() => close(upstream))
  const proxy = createAdminProxy({
    host: 'www.racepro.run',
    origins: new Set(['http://www.racepro.run', 'https://www.racepro.run']),
    publicPort,
    privatePort: publicPort,
    lanEnabled: false,
    lanClients: [],
  })
  const port = await listen(proxy)
  t.after(() => close(proxy))
  const call = (path, method = 'GET', origin = 'https://www.racepro.run') =>
    new Promise((resolve, reject) => {
      const req = httpRequest({ hostname: '127.0.0.1', port, path, method, headers: {
        host: 'www.racepro.run',
        ...(origin === null ? {} : { origin }),
        'content-type': 'application/json',
      } }, res => {
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString()
          resolve({ status: res.statusCode, text, body: text ? JSON.parse(text) : undefined })
        })
      })
      req.on('error', reject)
      if (method === 'GET' || method === 'DELETE') req.end()
      else req.end('{}')
    })

  for (const path of ['/api/v1/results/summary', '/api/v1/results/summary?range=all']) {
    const result = await call(path)
    assert.equal(result.status, 200, path)
    assert.equal(result.body.path, path)
  }
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const denied = await call('/api/v1/results/summary', method)
    assert.equal(denied.status, 405, method)
    assert.equal(denied.text, '')
  }
  for (const path of ['/api/v1/results/summary/extra', '/api/v1/results/summary/']) {
    assert.equal((await call(path)).status, 404, path)
  }

  const beforePages = upstreamCalls.length
  for (const path of [
    '/settings', '/settings/',
    '/change-password', '/change-password/',
    '/my-races', '/my-races/',
    '/admin/ai-import-key', '/admin/ai-import-key/',
  ]) {
    const page = await call(path)
    assert.equal(page.status, 200, path)
    assert.equal(page.body.path, path)
  }
  assert.equal(upstreamCalls.length, beforePages + 8)
  for (const [path, method] of [
    ['/admin/reviews/12', 'GET'],
    ['/admin/ai-import-key/extra', 'GET'],
    ['/admin/ai-import-key-extra', 'GET'],
    ['/admin/ai-import-key', 'POST'],
    ['/settings', 'POST'],
    ['/my-races', 'DELETE'],
  ]) {
    const missing = await call(path, method)
    assert.equal(missing.status, 404, `${method} ${path}`)
    assert.equal(missing.text, '')
  }
  assert.equal(upstreamCalls.length, beforePages + 8)
})

test('native Capacitor client header allows writes with absent or shell origin only', async t => {
  const upstreamCalls = []
  const upstream = createServer((req, res) => {
    req.resume()
    req.on('end', () => {
      upstreamCalls.push({ method: req.method, path: req.url, headers: req.headers })
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({
        ok: true,
        method: req.method,
        path: req.url,
        origin: req.headers.origin || '',
        native: req.headers['x-racepro-client'] || '',
      }))
    })
  })
  const publicPort = await listen(upstream)
  t.after(() => close(upstream))
  const proxy = createAdminProxy({
    host: 'www.racepro.run',
    origins: new Set(['http://www.racepro.run', 'https://www.racepro.run']),
    publicPort,
    privatePort: publicPort,
    lanEnabled: false,
    lanClients: [],
  })
  const port = await listen(proxy)
  t.after(() => close(proxy))
  const call = (path, method = 'GET', { origin = 'https://www.racepro.run', headers = {} } = {}) =>
    new Promise((resolve, reject) => {
      const req = httpRequest({ hostname: '127.0.0.1', port, path, method, headers: {
        host: 'www.racepro.run',
        ...(origin === null ? {} : { origin }),
        'content-type': 'application/json',
        ...headers,
      } }, res => {
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString()
          resolve({ status: res.statusCode, text, body: text ? JSON.parse(text) : undefined })
        })
      })
      req.on('error', reject)
      if (method === 'GET' || method === 'DELETE') req.end()
      else req.end('{}')
    })

  const noOrigin = await call('/api/v1/results', 'POST', {
    origin: null, headers: { 'x-racepro-client': 'native' },
  })
  assert.equal(noOrigin.status, 200, noOrigin.text)
  assert.equal(noOrigin.body.native, 'native')
  assert.equal(upstreamCalls.at(-1).headers['x-racepro-client'], 'native')
  assert.equal(upstreamCalls.at(-1).headers.origin, 'http://www.racepro.run')

  for (const origin of ['capacitor://localhost', 'https://localhost', 'http://localhost']) {
    const result = await call('/api/v1/results', 'POST', {
      origin, headers: { 'x-racepro-client': 'native' },
    })
    assert.equal(result.status, 200, origin)
    assert.equal(result.body.origin, origin)
    assert.equal(result.body.native, 'native')
  }
  const sameOriginNative = await call('/api/v1/auth/login', 'POST', {
    headers: { 'x-racepro-client': 'native' },
  })
  assert.equal(sameOriginNative.status, 200)
  assert.equal(upstreamCalls.at(-1).headers['x-racepro-client'], 'native')

  const beforeDenied = upstreamCalls.length
  for (const options of [
    { origin: null },
    { origin: null, headers: { 'x-racepro-client': 'web' } },
    { origin: 'capacitor://localhost' },
    { origin: 'https://evil.example', headers: { 'x-racepro-client': 'native' } },
    { origin: 'https://www.racepro.run.evil.example', headers: { 'x-racepro-client': 'native' } },
  ]) {
    const denied = await call('/api/v1/auth/login', 'POST', options)
    assert.equal(denied.status, 403, JSON.stringify(options))
  }
  const evilGet = await call('/api/v1/auth/session', 'GET', {
    origin: 'https://evil.example', headers: { 'x-racepro-client': 'native' },
  })
  assert.equal(evilGet.status, 403)
  assert.equal(upstreamCalls.length, beforeDenied)
})

test('race refresh routes allow only documented paths and methods and forward Authorization', async t => {
  const upstreamCalls = []
  const upstream = createServer((req, res) => {
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => {
      upstreamCalls.push({
        method: req.method,
        path: req.url,
        authorization: req.headers.authorization || '',
        cookie: req.headers.cookie || '',
        body: Buffer.concat(chunks).toString(),
      })
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ ok: true, method: req.method, path: req.url }))
    })
  })
  const publicPort = await listen(upstream)
  t.after(() => close(upstream))
  const proxy = createAdminProxy({
    host: 'www.racepro.run',
    origins: new Set(['http://www.racepro.run', 'https://www.racepro.run']),
    publicPort,
    privatePort: publicPort,
    lanEnabled: false,
    lanClients: [],
  })
  const port = await listen(proxy)
  t.after(() => close(proxy))
  let connections = 0
  proxy.on('connection', () => { connections += 1 })
  const agent = new Agent({ keepAlive: true, maxSockets: 1 })
  t.after(() => agent.destroy())

  const call = (path, method = 'GET', { cookie = '', origin = 'https://www.racepro.run', authorization = '', body = '' } = {}) =>
    new Promise((resolve, reject) => {
      const payload = method === 'GET' ? '' : (body || '{}')
      const headers = {
        host: 'www.racepro.run',
        ...(origin !== null ? { origin } : {}),
        'content-type': 'application/json',
        ...(payload ? { 'content-length': String(Buffer.byteLength(payload)) } : {}),
        ...(cookie ? { cookie } : {}),
        ...(authorization ? { authorization } : {}),
      }
      const req = httpRequest({ hostname: '127.0.0.1', port, path, method, headers, agent }, res => {
        const chunks = []
        res.on('data', chunk => chunks.push(chunk))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString()
          resolve({ status: res.statusCode, text, body: text ? JSON.parse(text) : undefined })
        })
      })
      req.on('error', reject)
      if (payload) req.end(payload)
      else req.end()
    })

  const id = '00000000-0000-4000-8000-000000000000'
  const bearer = 'Bearer ' + 'a'.repeat(64)
  const allowed = [
    ['/api/v1/admin/races/refresh-requests', 'GET'],
    ['/api/v1/admin/races/refresh-requests?status=pending', 'GET'],
    ['/api/v1/admin/races/utmb-2027/refresh-requests', 'POST'],
    [`/api/v1/admin/races/utmb-2027/refresh-requests/${id}`, 'GET'],
    [`/api/v1/admin/races/utmb-2027/refresh-requests/${id}/apply`, 'POST'],
    [`/api/v1/admin/races/utmb-2027/refresh-requests/${id}/dismiss`, 'POST'],
    [`/api/v1/admin/races/utmb-2027/refresh-requests/${id}/result`, 'POST'],
  ]
  for (const [path, method] of allowed) {
    const result = await call(path, method, {
      authorization: bearer,
      cookie: 'racepro_session=valid-admin-session',
    })
    assert.equal(result.status, 200, `${method} ${path}: ${result.text}`)
    assert.equal(result.body.ok, true)
    assert.equal(result.body.method, method)
    assert.equal(result.body.path, path)
    const forwarded = upstreamCalls.at(-1)
    assert.equal(forwarded.authorization, bearer)
    assert.equal(forwarded.cookie, 'racepro_session=valid-admin-session')
  }
  assert.equal(upstreamCalls.length, allowed.length)

  // Unauthenticated executor request is forwarded to the backend (401 there), not gateway 404.
  const unauthExecutor = await call('/api/v1/admin/races/refresh-requests', 'GET', { cookie: '' })
  assert.equal(unauthExecutor.status, 200)
  assert.equal(upstreamCalls.at(-1).authorization, '')
  assert.equal(upstreamCalls.length, allowed.length + 1)

  for (const [path, method] of [
    ['/api/v1/admin/races/refresh-requests', 'POST'],
    ['/api/v1/admin/races/refresh-requests', 'PUT'],
    ['/api/v1/admin/races/refresh-requests', 'DELETE'],
    ['/api/v1/admin/races/utmb-2027/refresh-requests', 'GET'],
    [`/api/v1/admin/races/utmb-2027/refresh-requests/${id}`, 'POST'],
    [`/api/v1/admin/races/utmb-2027/refresh-requests/${id}`, 'DELETE'],
    [`/api/v1/admin/races/utmb-2027/refresh-requests/${id}/apply`, 'GET'],
    [`/api/v1/admin/races/utmb-2027/refresh-requests/${id}/dismiss`, 'GET'],
    [`/api/v1/admin/races/utmb-2027/refresh-requests/${id}/result`, 'GET'],
  ]) {
    const denied = await call(path, method, { authorization: bearer })
    assert.equal(denied.status, 405, `${method} ${path}`)
    assert.equal(denied.text, '')
  }
  for (const [path, method] of [
    ['/api/v1/admin/races/refresh-requests/', 'GET'],
    ['/api/v1/admin/races/refresh-requests/extra', 'GET'],
    ['/api/v1/admin/races/utmb-2027/refresh-requests/not-a-uuid', 'GET'],
    [`/api/v1/admin/races/utmb-2027/refresh-requests/${id}/apply/extra`, 'POST'],
    [`/api/v1/admin/races/utmb-2027/refresh-requests/${id}/other`, 'POST'],
    ['/api/v1/admin/races/utmb-2027/refresh-requestsx', 'POST'],
  ]) {
    const missing = await call(path, method, { authorization: bearer })
    assert.equal(missing.status, 404, `${method} ${path}`)
    assert.equal(missing.text, '')
  }
  for (const [path, method, options] of [
    ['/api/v1/admin/races/refresh-requests', 'GET', { origin: 'https://evil.example' }],
    [`/api/v1/admin/races/utmb-2027/refresh-requests/${id}/apply`, 'POST', { origin: null }],
    [`/api/v1/admin/races/utmb-2027/refresh-requests/${id}/result`, 'POST', { origin: 'https://evil.example' }],
  ]) {
    const forbidden = await call(path, method, { authorization: bearer, ...options })
    assert.equal(forbidden.status, 403, `${method} ${path}`)
  }
  assert.equal(upstreamCalls.length, allowed.length + 1)

  // 请求体晚于请求头到达时，405 也需排空后再响应，连接才能继续复用。
  const slowDenied = await new Promise((resolve, reject) => {
    const payload = '{}'
    const req = httpRequest({
      hostname: '127.0.0.1',
      port,
      path: '/api/v1/admin/races/refresh-requests',
      method: 'POST',
      agent,
      headers: {
        host: 'www.racepro.run',
        origin: 'https://www.racepro.run',
        'content-type': 'application/json',
        'content-length': String(Buffer.byteLength(payload)),
        authorization: bearer,
      },
    }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString() }))
    })
    req.on('error', reject)
    req.flushHeaders()
    req.write(payload.slice(0, 1))
    setTimeout(() => req.end(payload.slice(1)), 20)
  })
  assert.equal(slowDenied.status, 405)
  assert.equal(slowDenied.text, '')
  const afterSlowDeny = await call('/api/v1/admin/races/refresh-requests', 'GET', { authorization: bearer })
  assert.equal(afterSlowDeny.status, 200)
  assert.equal(afterSlowDeny.body.ok, true)
  assert.equal(upstreamCalls.length, allowed.length + 2)
  // 405/404/403 denials must drain request bodies without breaking keep-alive reuse.
  assert.equal(connections, 1)
})
