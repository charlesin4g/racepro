// Run: node --experimental-vm-modules --test scripts/admin-gateway.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { EventEmitter } from 'node:events'
import { createContext, SourceTextModule, SyntheticModule } from 'node:vm'

async function gateway(host = 'www.racepro.run') {
  let handler
  const forwarded = []
  const context = createContext({ process: { env: { PUBLIC_HOST: host } } })
  const http = new SyntheticModule(['createServer', 'request'], function () {
    this.setExport('createServer', callback => {
      handler = callback
      return { listen() {} }
    })
    this.setExport('request', options => {
      forwarded.push(options)
      return Object.assign(new EventEmitter(), { setTimeout() {}, end() {} })
    })
  }, { context })
  const backend = new SyntheticModule([], function () {}, { context })
  const module = new SourceTextModule(readFileSync(new URL('../admin.mjs', import.meta.url), 'utf8'), {
    context,
    // Stub the database-backed service; exercise the real gateway handler.
    importModuleDynamically: async () => {
      await backend.link(() => {})
      await backend.evaluate()
      return backend
    },
  })
  await module.link(specifier => {
    assert.equal(specifier, 'node:http')
    return http
  })
  await module.evaluate()
  return (method, url, origin, requestHost = host, extraHeaders = {}) => {
    const before = forwarded.length
    const req = Object.assign(new EventEmitter(), {
      method, url,
      headers: { host: requestHost, ...extraHeaders, ...(origin === undefined ? {} : { origin }) },
      pipe(target) { target.end() },
    })
    const res = { writeHead(code) { this.status = code; return this }, end() {} }
    handler(req, res)
    return { status: res.status, upstream: forwarded.length > before ? forwarded.at(-1) : undefined }
  }
}

test('HTTP and HTTPS login and admin writes pass the public origin gate', async () => {
  const send = await gateway()
  for (const scheme of ['http', 'https']) {
    for (const [method, path] of [
      ['POST', '/api/v1/auth/login'],
      ['POST', '/api/v1/admin/races'],
      ['PUT', '/api/v1/admin/races/example'],
      ['PATCH', '/api/v1/admin/races/example'],
      ['GET', '/api/v1/auth/session'],
    ]) {
      const result = send(method, path, `${scheme}://www.racepro.run`, undefined,
        { cookie: 'racepro_session=test', 'content-type': 'application/json' })
      assert.ok(result.upstream, `${scheme} ${method} ${path}`)
      assert.equal(result.upstream.headers.origin, 'http://127.0.0.1:8787')
      assert.equal(result.upstream.headers.cookie, 'racepro_session=test')
      assert.equal(result.upstream.headers['content-type'], 'application/json')
    }
  }
})

test('missing, foreign and spoofed origins or hosts cannot forward writes', async () => {
  const send = await gateway()
  for (const origin of [undefined, 'null', 'https://evil.example',
    'https://www.racepro.run.evil.example', 'https://www.racepro.run:444',
    'https://www.racepro.run/', 'https://www.racepro.run@evil.example']) {
    const result = send('POST', '/api/v1/auth/login', origin, undefined,
      { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'www.racepro.run' })
    assert.equal(result.status, 403)
    assert.equal(result.upstream, undefined)
  }
  assert.equal(send('POST', '/api/v1/auth/login', 'https://www.racepro.run', 'evil.example').status, 403)
  assert.equal(send('GET', '/api/v1/auth/session', 'https://evil.example').status, 403)
})

test('page navigation, container health check and explicit public ports still work', async () => {
  const send = await gateway()
  assert.ok(send('GET', '/admin/').upstream)
  assert.ok(send('GET', '/api/v1/races', undefined, '127.0.0.1:8080').upstream)
  assert.equal(send('POST', '/api/v1/auth/login', 'https://www.racepro.run', '127.0.0.1:8080').status, 403)
  const sendWithPort = await gateway('server.example:8787')
  assert.ok(sendWithPort('POST', '/api/v1/auth/login', 'http://server.example:8787').upstream)
  assert.equal(sendWithPort('POST', '/api/v1/auth/login', 'http://server.example').status, 403)
})
