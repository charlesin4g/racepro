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
    if (url === '/api/v1/results/import-url' && req.method === 'POST') { res.writeHead(overrides.importUrlStatus ?? 401).end('{}'); return }
    if (url === '/api/v1/trainings') { res.writeHead(overrides.trainingsStatus ?? 401).end('{}'); return }
    if (url === '/api/v1/gear') { res.writeHead(overrides.gearStatus ?? 401).end('{}'); return }
    if (url === '/api/v1/me/races') { res.writeHead(overrides.myRacesStatus ?? 401).end('{}'); return }
    if (url === '/api/v1/races/__missing__/result-stats') { res.writeHead(overrides.resultStatsStatus ?? 401).end('{}'); return }
    if (url === '/api/v1/admin/quality-summary') { res.writeHead(overrides.qualitySummaryStatus ?? 401).end('{}'); return }
    if (url === '/api/v1/races/__missing__/reviews') { res.writeHead(overrides.reviewsMissingStatus ?? 404).end('{}'); return }
    if (url === '/api/v1/results/1/track/file') { res.writeHead(overrides.trackFileStatus ?? 401).end('{}'); return }
    if (url === '/api/v1/admin/ai-import-keys') { res.writeHead(overrides.keysStatus ?? 401).end('{}'); return }
    if (url === '/api/v1/admin/races/__missing__/refresh-requests') { res.writeHead(overrides.refreshCreateStatus ?? 401).end('{}'); return }
    if (url === '/api/v1/admin/races/refresh-requests') { res.writeHead(overrides.refreshListStatus ?? 401).end('{}'); return }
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
    amapSummary: 'Frontend map build verification: OK - VITE_AMAP_JS_KEY: injected in frontend/dist/assets/index-abc.js',
    logsText: 'RacePro http://127.0.0.1:8787\n',
  })
  assert.equal(result.ok, true)
  assert.deepEqual(result.checks.map((check) => [check.name, check.ok]), [
    ['home', true],
    ['admin', true],
    ['mobile', true],
    ['races_api', true],
    ['status_json', true],
    ['amap_build', true],
    ['results_api_unauth', true],
    ['track_file_unauth', true],
    ['import_url_unauth', true],
    ['trainings_api_unauth', true],
    ['gear_api_unauth', true],
    ['my_races_api_unauth', true],
    ['result_stats_api_unauth', true],
    ['quality_summary_api_unauth', true],
    ['reviews_api_missing', true],
    ['key_api_unauth', true],
    ['refresh_create_unauth', true],
    ['refresh_list_unauth', true],
    ['write_unauth', true],
    ['logs', true],
  ])
  assert.equal(server.sawWriteOrigin, server.baseUrl)
  assert.equal(result.amap.ok, true)
  assert.match(result.amap.summary, /VITE_AMAP_JS_KEY: injected/)
  const lines = formatAcceptanceLines(result)
  assert.match(lines, /^home=200$/m)
  assert.match(lines, /^m=200$/m)
  assert.match(lines, /^api=200$/m)
  assert.match(lines, /^status=200 version=v0\.1\.17-20261229-abcd sha=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa$/m)
  assert.match(lines, /^amap=OK - VITE_AMAP_JS_KEY: injected in frontend\/dist\/assets\/index-abc\.js$/m)
  assert.match(lines, /^track_file_unauth=401$/m)
  assert.match(lines, /^import_url_unauth=401$/m)
  assert.match(lines, /^trainings_api_unauth=401$/m)
  assert.match(lines, /^gear_api_unauth=401$/m)
  assert.match(lines, /^my_races_api_unauth=401$/m)
  assert.match(lines, /^result_stats_api_unauth=401$/m)
  assert.match(lines, /^quality_summary_api_unauth=401$/m)
  assert.match(lines, /^reviews_api_missing=404$/m)
  assert.match(lines, /^refresh_create_unauth=401$/m)
  assert.match(lines, /^refresh_list_unauth=401$/m)
  assert.match(lines, /^write_unauth=401$/m)
  assert.match(lines, /^logs=ok$/m)
})

test('acceptance checks fail on version mismatch, non-401 write endpoint, track file endpoint and error logs', async (t) => {
  const server = await fixtureServer(t, { writeStatus: 200, trackFileStatus: 200 })
  const result = await runAcceptanceChecks({
    baseUrl: server.baseUrl,
    expectedVersion: 'v0.1.18-20261229-ef01',
    expectedSha: SHA,
    logsText: 'PostgreSQL connection lost\n',
  })
  assert.equal(result.ok, false)
  const failed = result.checks.filter((check) => !check.ok)
  assert.deepEqual(failed.map((check) => check.name).sort(), ['logs', 'status_json', 'track_file_unauth', 'write_unauth'])
  assert.equal(result.logs.ok, false)
  assert.equal(result.logs.matches[0].pattern, 'db_connection_lost')
  assert.match(formatAcceptanceLines(result), /status=FAIL\(version v0\.1\.17-20261229-abcd does not match expected v0\.1\.18-20261229-ef01\)/)
  assert.match(formatAcceptanceLines(result), /track_file_unauth=FAIL\(status 200\)/)
})

test('acceptance reports AMap build summary without accepting a failed or missing summary', async (t) => {
  const server = await fixtureServer(t)
  const failedSummary = await runAcceptanceChecks({
    baseUrl: server.baseUrl,
    amapSummary: 'Frontend map build verification: FAILED - VITE_AMAP_JS_KEY: missing from JavaScript assets',
    logsText: '',
  })
  assert.equal(failedSummary.ok, false)
  assert.equal(failedSummary.amap.ok, false)
  assert.match(failedSummary.amap.summary, /^FAILED - VITE_AMAP_JS_KEY: missing/)
  assert.match(formatAcceptanceLines(failedSummary), /^amap=FAIL\(FAILED - VITE_AMAP_JS_KEY: missing from JavaScript assets\)$/m)
  const missingSummary = await runAcceptanceChecks({
    baseUrl: server.baseUrl,
    amapSummary: '',
    logsText: '',
  })
  assert.equal(missingSummary.amap.ok, false)
  assert.equal(missingSummary.amap.summary, 'missing AMap build summary')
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
