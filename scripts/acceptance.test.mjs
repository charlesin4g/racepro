import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import {
  scanLogs,
  readContainerLogs,
  runAcceptanceChecks,
  formatAcceptanceLines,
} from './acceptance.mjs'

const SHA = 'a'.repeat(40)

async function fixtureServer(t, overrides = {}) {
  let sawWriteOrigin = null
  const server = createServer((req, res) => {
    const url = req.url.split('?')[0]
    if (url === '/api/v1/admin/races' && req.method === 'POST') {
      sawWriteOrigin = req.headers.origin
      res.writeHead(overrides.writeStatus ?? 401).end('{}')
      return
    }
    if (url === '/api/v1/results') { res.writeHead(overrides.resultsStatus ?? 401).end('{}'); return }
    if (url === '/api/v1/admin/ai-import-keys') { res.writeHead(overrides.keysStatus ?? 401).end('{}'); return }
    if (url === '/api/v1/races') { res.writeHead(overrides.racesStatus ?? 200, { 'Content-Type': 'application/json' }).end(JSON.stringify([])); return }
    if (url === '/status.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify(overrides.statusBody ?? { version: 'v0.1.17-20261229-abcd', sha: SHA }))
      return
    }
    if (url === '/' || url === '/admin/' || url === '/m/') {
      res.writeHead(overrides[url] ?? 200).end('<html></html>')
      return
    }
    res.writeHead(404).end('missing')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  return {
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    get sawWriteOrigin() { return sawWriteOrigin },
  }
}

test('acceptance checks pass on a healthy host and send Origin on unauth write probe', async (t) => {
  const server = await fixtureServer(t)
  const result = await runAcceptanceChecks({
    baseUrl: server.baseUrl,
    expectedVersion: 'v0.1.17-20261229-abcd',
    expectedSha: SHA,
    logsText: 'RacePro http://127.0.0.1:8787\n',
  })
  assert.equal(result.ok, true)
  assert.deepEqual(result.checks.map((check) => [check.name, check.ok]), [
    ['home', true],
    ['admin', true],
    ['mobile', true],
    ['races_api', true],
    ['status_json', true],
    ['results_api_unauth', true],
    ['key_api_unauth', true],
    ['write_unauth', true],
    ['logs', true],
  ])
  assert.equal(server.sawWriteOrigin, server.baseUrl)
  const lines = formatAcceptanceLines(result)
  assert.match(lines, /^home=200$/m)
  assert.match(lines, /^m=200$/m)
  assert.match(lines, /^api=200$/m)
  assert.match(lines, /^status=200 version=v0\.1\.17-20261229-abcd sha=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa$/m)
  assert.match(lines, /^write_unauth=401$/m)
  assert.match(lines, /^logs=ok$/m)
})

test('acceptance checks fail on version mismatch, non-401 write endpoint and error logs', async (t) => {
  const server = await fixtureServer(t, { writeStatus: 200 })
  const result = await runAcceptanceChecks({
    baseUrl: server.baseUrl,
    expectedVersion: 'v0.1.18-20261229-ef01',
    expectedSha: SHA,
    logsText: 'PostgreSQL connection lost\n',
  })
  assert.equal(result.ok, false)
  const failed = result.checks.filter((check) => !check.ok)
  assert.deepEqual(failed.map((check) => check.name).sort(), ['logs', 'status_json', 'write_unauth'])
  assert.equal(result.logs.ok, false)
  assert.equal(result.logs.matches[0].pattern, 'db_connection_lost')
  assert.match(formatAcceptanceLines(result), /status=FAIL\(version v0\.1\.17-20261229-abcd does not match expected v0\.1\.18-20261229-ef01\)/)
})

test('status.json validation rejects malformed release metadata and HTTP errors fail', async (t) => {
  const badStatus = await fixtureServer(t, { statusBody: { version: 'dev', sha: 'nope' } })
  const result = await runAcceptanceChecks({ baseUrl: badStatus.baseUrl, logsText: '' })
  assert.equal(result.checks.find((check) => check.name === 'status_json').ok, false)
  assert.match(result.checks.find((check) => check.name === 'status_json').detail, /invalid version/)
  const brokenHome = await fixtureServer(t, { '/': 503 })
  const failedHome = await runAcceptanceChecks({ baseUrl: brokenHome.baseUrl, logsText: '' })
  assert.equal(failedHome.checks.find((check) => check.name === 'home').ok, false)
  assert.equal(failedHome.checks.find((check) => check.name === 'home').status, 503)
})

test('log scanning flags database/schema errors and container log read failures', () => {
  assert.equal(scanLogs('RacePro http://127.0.0.1:8787\n').ok, true)
  const schema = scanLogs('error: relation "race_results" does not exist\n')
  assert.equal(schema.ok, false)
  assert.equal(schema.matches[0].pattern, 'missing_relation_or_column')
  const fakeOk = readContainerLogs('racepro-web-1', {
    spawnSyncImpl: () => ({ status: 0, stdout: 'started\n', stderr: 'noticed\n' }),
  })
  assert.deepEqual(fakeOk, { ok: true, text: 'started\nnoticed\n' })
  const fakeFail = readContainerLogs('racepro-web-1', {
    spawnSyncImpl: () => ({ status: 1, stdout: '', stderr: 'No such container' }),
  })
  assert.equal(fakeFail.ok, false)
  assert.match(fakeFail.error, /No such container/)
  const logsError = runAcceptanceChecks({
    baseUrl: 'http://127.0.0.1:1',
    logsError: 'No such container',
    fetchImpl: async () => new Response('{}', { status: 500 }),
  })
  return logsError.then((result) => {
    const logs = result.checks.find((check) => check.name === 'logs')
    assert.equal(logs.ok, false)
    assert.match(logs.detail, /No such container/)
  })
})
