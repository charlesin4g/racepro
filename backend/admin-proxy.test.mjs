import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer, request as httpRequest } from 'node:http'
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
