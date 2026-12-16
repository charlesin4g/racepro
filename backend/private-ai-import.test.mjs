import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createPrivateAiImportServer, requireAiImportCredential } from './private-ai-import.mjs'

async function start(clients) {
  const server = createPrivateAiImportServer({ clients, handle: req => ({ remote: req.socket.remoteAddress }) })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  return { server, request: (path, method = 'POST', forwarded = '192.0.2.9') =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { host: 'public.example', 'x-forwarded-for': forwarded },
    }) }
}

test('private listener uses socket source and restricts method and path', async t => {
  const allowed = await start(['127.0.0.1'])
  t.after(() => new Promise(resolve => allowed.server.close(resolve)))

  const accepted = await allowed.request('/api/v1/admin/races/ai-import')
  assert.equal(accepted.status, 201)
  assert.equal((await accepted.json()).remote, '127.0.0.1')
  assert.equal((await allowed.request('/api/v1/races')).status, 404)
  assert.equal((await allowed.request('/api/v1/admin/races/ai-import', 'GET')).status, 405)

  const denied = await start(['192.0.2.9'])
  t.after(() => new Promise(resolve => denied.server.close(resolve)))
  assert.equal((await denied.request('/api/v1/admin/races/ai-import', 'POST', '192.0.2.9')).status, 403)
})

test('domain route requires a bearer key even when an admin session cookie is present', async () => {
  const key = 'a'.repeat(64)
  const db = { verifyAiImportKey: async candidate => candidate === key }
  const cookieOnly = { headers: { cookie: 'racepro_session=valid-admin-session' } }
  await assert.rejects(requireAiImportCredential(cookieOnly, db), error => error.status === 401)
  await assert.rejects(requireAiImportCredential({ headers: { authorization: 'Bearer invalid' } }, db),
    error => error.status === 401)
  await requireAiImportCredential({ headers: { authorization: `Bearer ${key}` } }, db)
  await requireAiImportCredential(cookieOnly, db, true)
})
