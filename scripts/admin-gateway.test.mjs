// Run: node --test scripts/admin-gateway.test.mjs
// 直接启动真实的管理网关（createAdminProxy）与桩上游，验证 admin.mjs 使用的代理层行为。
// 不再通过 node:vm 打桩 node:http，避免模块链接遗漏依赖而在 Node 22/26 上失败。
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer, request as httpRequest } from 'node:http'
import { once } from 'node:events'
import { createAdminProxy } from '../backend/admin-proxy.mjs'

async function listen(server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server.address().port
}
const close = server => new Promise(resolve => server.close(resolve))

async function gateway(host = 'www.racepro.run') {
  const forwarded = []
  const upstream = createServer((req, res) => {
    req.resume()
    req.on('end', () => {
      forwarded.push({ method: req.method, path: req.url, headers: req.headers })
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ ok: true }))
    })
  })
  const publicPort = await listen(upstream)
  const origins = new Set([`http://${host}`, `https://${host}`])
  const proxy = createAdminProxy({
    host,
    origins,
    publicPort,
    privatePort: publicPort,
    lanEnabled: false,
    lanClients: [],
  })
  const port = await listen(proxy)
  return {
    send(method, url, origin, requestHost = host, extraHeaders = {}) {
      return new Promise((resolve, reject) => {
        const before = forwarded.length
        const headers = {
          host: requestHost,
          ...extraHeaders,
          ...(origin === undefined ? {} : { origin }),
        }
        const req = httpRequest({ hostname: '127.0.0.1', port, path: url, method, headers }, res => {
          res.resume()
          res.on('end', () => resolve({
            status: res.statusCode,
            upstream: forwarded.length > before ? forwarded.at(-1) : undefined,
          }))
        })
        req.on('error', reject)
        if (method === 'GET' || method === 'DELETE') req.end()
        else req.end('{}')
      })
    },
    async close() {
      await close(proxy)
      await close(upstream)
    },
  }
}

test('HTTP and HTTPS login and admin writes pass the public origin gate', async (t) => {
  const gw = await gateway()
  t.after(() => gw.close())
  for (const scheme of ['http', 'https']) {
    for (const [method, path] of [
      ['POST', '/api/v1/auth/login'],
      ['POST', '/api/v1/admin/races'],
      ['PUT', '/api/v1/admin/races/example'],
      ['PATCH', '/api/v1/admin/races/example'],
      ['GET', '/api/v1/auth/session'],
    ]) {
      const result = await gw.send(method, path, `${scheme}://www.racepro.run`, undefined,
        { cookie: 'racepro_session=test', 'content-type': 'application/json' })
      assert.ok(result.upstream, `${scheme} ${method} ${path}`)
      assert.equal(result.upstream.headers.origin, `${scheme}://www.racepro.run`)
      assert.equal(result.upstream.headers.cookie, 'racepro_session=test')
      assert.equal(result.upstream.headers['content-type'], 'application/json')
    }
  }
})

test('missing, foreign and spoofed origins or hosts cannot forward writes', async (t) => {
  const gw = await gateway()
  t.after(() => gw.close())
  for (const origin of [undefined, 'null', 'https://evil.example',
    'https://www.racepro.run.evil.example', 'https://www.racepro.run:444',
    'https://www.racepro.run/', 'https://www.racepro.run@evil.example']) {
    const result = await gw.send('POST', '/api/v1/auth/login', origin, undefined,
      { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'www.racepro.run' })
    assert.equal(result.status, 403)
    assert.equal(result.upstream, undefined)
  }
  assert.equal((await gw.send('POST', '/api/v1/auth/login', 'https://www.racepro.run', 'evil.example')).status, 403)
  assert.equal((await gw.send('GET', '/api/v1/auth/session', 'https://evil.example')).status, 403)
})

test('page navigation, container health check and explicit public ports still work', async (t) => {
  const gw = await gateway()
  t.after(() => gw.close())
  assert.ok((await gw.send('GET', '/admin/')).upstream)
  assert.ok((await gw.send('GET', '/api/v1/races', undefined, '127.0.0.1:8080')).upstream)
  assert.equal((await gw.send('POST', '/api/v1/auth/login', 'https://www.racepro.run', '127.0.0.1:8080')).status, 403)
  const withPort = await gateway('server.example:8787')
  t.after(() => withPort.close())
  assert.ok((await withPort.send('POST', '/api/v1/auth/login', 'http://server.example:8787')).upstream)
  assert.equal((await withPort.send('POST', '/api/v1/auth/login', 'http://server.example')).status, 403)
})
