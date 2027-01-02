#!/usr/bin/env node
// Shared post-deploy acceptance checks used by the unified deploy.sh flow.
// Performs read-only HTTP checks against the public host, verifies the
// unauthenticated write endpoints are rejected, and scans recent container
// logs for database/schema/startup errors.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const LOG_ERROR_PATTERNS = [
  ['db_connection_lost', /PostgreSQL connection lost/i],
  ['db_connection_or_schema_check_failed', /PostgreSQL connection or schema check failed/i],
  ['db_authentication_failed', /PostgreSQL authentication failed/i],
  ['missing_relation_or_column', /(?:relation|column) "[^"]+" does not exist/i],
  ['unhandled_process_error', /UnhandledPromiseRejection|uncaughtException|ERR_UNHANDLED_REJECTION/i],
  ['fatal_runtime_error', /\b(?:SyntaxError|ReferenceError):/],
]

export function scanLogs(text) {
  const matches = []
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line.trim()) continue
    for (const [pattern, regex] of LOG_ERROR_PATTERNS) {
      if (regex.test(line)) {
        matches.push({ pattern, line: line.trim().slice(0, 300) })
        break
      }
    }
    if (matches.length >= 20) break
  }
  return { ok: matches.length === 0, matches }
}

export function readContainerLogs(container, { tail = 500, spawnSyncImpl = spawnSync } = {}) {
  const result = spawnSyncImpl('docker', ['logs', '--tail', String(tail), container], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })
  const text = `${result.stdout || ''}${result.stderr || ''}`
  if (result.error) return { ok: false, error: result.error.message, text }
  if (result.status !== 0) {
    return { ok: false, error: (result.stderr || result.stdout || `docker logs exited ${result.status}`).trim(), text }
  }
  return { ok: true, text }
}

function defaultNow() {
  return new Date().toISOString()
}

export function normalizeAmapBuildSummary(text) {
  const line = String(text ?? '').split(/\r?\n/).map((entry) => entry.trim()).filter(Boolean).at(-1) || ''
  return line.replace(/^Frontend map build verification:\s*/, '').trim()
}

async function readBody(response) {
  try {
    return await response.text()
  } catch {
    return ''
  }
}

export async function runAcceptanceChecks({
  baseUrl,
  expectedVersion,
  expectedSha,
  amapSummary,
  logsText = '',
  logsError = null,
  fetchImpl = globalThis.fetch,
  timeoutMs = 15000,
  now = defaultNow,
} = {}) {
  if (!baseUrl) throw Error('baseUrl is required for acceptance checks')
  if (typeof fetchImpl !== 'function') throw Error('fetch is unavailable for acceptance checks')
  const base = String(baseUrl).replace(/\/+$/, '')
  const origin = new URL(base).origin
  const checks = []

  async function request(name, path, {
    method = 'GET',
    expectedStatus = 200,
    headers = {},
    body,
    validate,
  } = {}) {
    const url = base + path
    try {
      const response = await fetchImpl(url, {
        method,
        headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
        body,
        redirect: 'manual',
        signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined,
      })
      const text = await readBody(response)
      let ok = response.status === expectedStatus
      let detail = ''
      let extra = {}
      if (ok && validate) {
        try {
          const outcome = validate({ status: response.status, text, headers: response.headers })
          if (outcome === true) {
            extra = {}
          } else if (outcome && typeof outcome === 'object' && outcome.ok === true) {
            const { ok: _ok, ...rest } = outcome
            extra = rest
          } else {
            ok = false
            detail = outcome && typeof outcome === 'object' ? (outcome.error || 'validation failed') : String(outcome || 'validation failed')
          }
        } catch (error) {
          ok = false
          detail = error.message
        }
      }
      const check = { name, path, method, ok, status: response.status, expectedStatus, ...extra }
      if (detail) check.detail = detail
      checks.push(check)
    } catch (error) {
      checks.push({
        name, path, method, ok: false, status: null, expectedStatus,
        detail: error.name === 'TimeoutError' ? `timeout after ${timeoutMs}ms` : error.message,
      })
    }
  }

  await request('home', '/')
  await request('admin', '/admin/')
  await request('mobile', '/m/')
  await request('races_api', '/api/v1/races', {
    validate: ({ text }) => {
      const value = JSON.parse(text)
      if (!Array.isArray(value)) return 'expected a JSON array'
      return { ok: true }
    },
  })
  await request('status_json', '/status.json', {
    validate: ({ text }) => {
      const value = JSON.parse(text)
      if (!value || typeof value !== 'object') return 'expected a JSON object'
      // New releases are vX.Y.Z-YYYYMMDD-<4-char-sha>; legacy X.Y.Z remains readable.
      const validVersion = /^(?:v\d+\.\d+\.\d+-\d{8}-[a-f0-9]{4}|\d+\.\d+\.\d+)$/.test(value.version)
      if (typeof value.version !== 'string' || !validVersion)
        return 'invalid version: ' + JSON.stringify(value.version)
      if (typeof value.sha !== 'string' || !/^[a-f0-9]{40}$/.test(value.sha))
        return 'invalid sha: ' + JSON.stringify(value.sha)
      if (expectedVersion && value.version !== expectedVersion)
        return `version ${value.version} does not match expected ${expectedVersion}`
      if (expectedSha && value.sha !== expectedSha)
        return `sha ${value.sha} does not match expected ${expectedSha}`
      return { ok: true, version: value.version, sha: value.sha }
    },
  })
  let amap = null
  if (amapSummary !== undefined && amapSummary !== null) {
    const summary = normalizeAmapBuildSummary(amapSummary)
    const ok = /^OK(?:\s|-|$)/.test(summary)
    amap = { ok, summary: summary || 'missing AMap build summary' }
    checks.push({
      name: 'amap_build',
      ok,
      summary: amap.summary,
      ...(ok ? {} : { detail: amap.summary }),
    })
  }
  await request('results_api_unauth', '/api/v1/results', { expectedStatus: 401 })
  await request('track_file_unauth', '/api/v1/results/1/track/file', { expectedStatus: 401 })
  await request('import_url_unauth', '/api/v1/results/import-url', {
    method: 'POST',
    expectedStatus: 401,
    headers: { Origin: origin },
    body: JSON.stringify({ url: 'https://example.com/result' }),
  })
  await request('trainings_api_unauth', '/api/v1/trainings', { expectedStatus: 401 })
  await request('gear_api_unauth', '/api/v1/gear', { expectedStatus: 401 })
  await request('my_races_api_unauth', '/api/v1/me/races', { expectedStatus: 401 })
  await request('result_stats_api_unauth', '/api/v1/races/__missing__/result-stats', { expectedStatus: 401 })
  await request('quality_summary_api_unauth', '/api/v1/admin/quality-summary', { expectedStatus: 401 })
  await request('reviews_api_missing', '/api/v1/races/__missing__/reviews', { expectedStatus: 404 })
  await request('key_api_unauth', '/api/v1/admin/ai-import-keys', { expectedStatus: 401 })
  await request('refresh_create_unauth', '/api/v1/admin/races/__missing__/refresh-requests', {
    method: 'POST',
    expectedStatus: 401,
    headers: { Origin: origin },
    body: '{}',
  })
  await request('refresh_list_unauth', '/api/v1/admin/races/refresh-requests', { expectedStatus: 401 })
  await request('write_unauth', '/api/v1/admin/races', {
    method: 'POST',
    expectedStatus: 401,
    headers: { Origin: origin },
    body: '{}',
  })

  let logResult
  if (logsError) {
    logResult = { name: 'logs', ok: false, detail: logsError }
  } else {
    const scanned = scanLogs(logsText)
    logResult = {
      name: 'logs',
      ok: scanned.ok,
      matches: scanned.matches,
      ...(scanned.ok ? {} : { detail: `found ${scanned.matches.length} error log line(s)` }),
    }
  }
  checks.push(logResult)

  return {
    ok: checks.every((check) => check.ok),
    baseUrl: base,
    expectedVersion: expectedVersion || null,
    expectedSha: expectedSha || null,
    amap,
    checks,
    logs: {
      ok: logResult.ok,
      matches: logResult.matches || [],
      scannedChars: String(logsText || '').length,
    },
    checkedAt: now(),
  }
}

const CLI_LABELS = {
  home: 'home',
  admin: 'admin',
  mobile: 'm',
  races_api: 'api',
  status_json: 'status',
  amap_build: 'amap',
  results_api_unauth: 'results_api_unauth',
  track_file_unauth: 'track_file_unauth',
  import_url_unauth: 'import_url_unauth',
  trainings_api_unauth: 'trainings_api_unauth',
  gear_api_unauth: 'gear_api_unauth',
  my_races_api_unauth: 'my_races_api_unauth',
  result_stats_api_unauth: 'result_stats_api_unauth',
  quality_summary_api_unauth: 'quality_summary_api_unauth',
  reviews_api_missing: 'reviews_api_missing',
  key_api_unauth: 'key_api_unauth',
  refresh_create_unauth: 'refresh_create_unauth',
  refresh_list_unauth: 'refresh_list_unauth',
  write_unauth: 'write_unauth',
  logs: 'logs',
}

export function formatAcceptanceLines(result) {
  return result.checks.map((check) => {
    const label = CLI_LABELS[check.name] || check.name
    if (check.name === 'amap_build') {
      if (!check.ok) return `${label}=FAIL(${check.detail || check.summary || 'failed'})`
      return `${label}=${check.summary}`
    }
    if (!check.ok) return `${label}=FAIL(${check.detail || (check.status !== null ? `status ${check.status}` : 'failed')})`
    if (check.name === 'status_json') return `status=${check.status} version=${check.version} sha=${check.sha}`
    if (check.name === 'logs') return 'logs=ok'
    return `${label}=${check.status}`
  }).join('\n')
}

function parseCliArgs(argv) {
  const options = { tail: 500, json: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    const next = () => {
      if (i + 1 >= argv.length) throw Error(`Missing value for ${arg}`)
      i += 1
      return argv[i]
    }
    switch (arg) {
      case '--base-url': options.baseUrl = next(); break
      case '--public-host': options.baseUrl = 'https://' + next(); break
      case '--expected-version': options.expectedVersion = next(); break
      case '--expected-sha': options.expectedSha = next(); break
      case '--amap-summary': options.amapSummary = next(); break
      case '--amap-summary-file': options.amapSummaryFile = next(); break
      case '--container': options.container = next(); break
      case '--logs-file': options.logsFile = next(); break
      case '--tail': options.tail = Number(next()); break
      case '--timeout-ms': options.timeoutMs = Number(next()); break
      case '--json': options.json = true; break
      case '-h':
      case '--help':
        options.help = true; break
      default:
        throw Error(`Unknown argument: ${arg}`)
    }
  }
  return options
}

async function main() {
  let options
  try {
    options = parseCliArgs(process.argv.slice(2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
    return
  }
  if (options.help || !options.baseUrl) {
    console.log('Usage: node scripts/acceptance.mjs --base-url URL | --public-host HOST [--expected-version VERSION] [--expected-sha SHA] [--amap-summary TEXT | --amap-summary-file PATH] [--container NAME | --logs-file PATH] [--json]')
    if (!options.help) process.exitCode = 2
    return
  }
  let amapSummary
  if (options.amapSummaryFile) {
    try {
      amapSummary = readFileSync(options.amapSummaryFile, 'utf8')
    } catch (error) {
      amapSummary = `FAILED - cannot read AMap build summary: ${error.message}`
    }
  } else if (options.amapSummary !== undefined) {
    amapSummary = options.amapSummary
  }
  let logsText = ''
  let logsError = null
  if (options.logsFile) {
    try {
      logsText = readFileSync(options.logsFile, 'utf8')
    } catch (error) {
      logsError = error.message
    }
  } else if (options.container) {
    const logs = readContainerLogs(options.container, { tail: options.tail })
    if (logs.ok) logsText = logs.text
    else logsError = logs.error
  } else {
    logsError = 'Provide --container NAME or --logs-file PATH so container logs are scanned.'
  }
  const result = await runAcceptanceChecks({
    baseUrl: options.baseUrl,
    expectedVersion: options.expectedVersion,
    expectedSha: options.expectedSha,
    amapSummary,
    logsText,
    logsError,
    timeoutMs: options.timeoutMs || 15000,
  })
  if (options.json) console.log(JSON.stringify(result, null, 2))
  else console.log(formatAcceptanceLines(result))
  if (!result.ok) process.exitCode = 1
}

const invokedDirectly = process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
if (invokedDirectly) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
