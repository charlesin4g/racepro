#!/usr/bin/env node
// Shared frontend map build-environment resolution for the unified deploy.sh
// flow and the stage.mjs build helper (through the CLI subcommands below).
//
// Secrets are only ever mapped into VITE_* values for the Vite build process.
// Nothing here prints, logs or records a secret value: summaries list variable
// names and whether configured values were found in built assets.
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const DEFAULT_DEPLOY_ROOT = '/data1/docker/racepro'
export const DEPLOY_ENV_RELATIVE_PATH = join('secrets', 'deploy.env')

// Accepted deployment-environment names. The canonical AMAP_WEB_* names win
// over the legacy VITE_* names when both are configured.
export const DEPLOY_ENV_KEYS = [
  'AMAP_WEB_JS_KEY',
  'VITE_AMAP_JS_KEY',
  'AMAP_WEB_SECURITY_JS_CODE',
  'VITE_AMAP_SECURITY_JS_CODE',
  'VITE_TRACK_MAP_PROVIDER',
]
export const FRONTEND_MAP_ENV_KEYS = [
  'VITE_AMAP_JS_KEY',
  'VITE_AMAP_SECURITY_JS_CODE',
  'VITE_TRACK_MAP_PROVIDER',
]
const JS_KEY_NAMES = ['AMAP_WEB_JS_KEY', 'VITE_AMAP_JS_KEY']
const SECURITY_CODE_NAMES = ['AMAP_WEB_SECURITY_JS_CODE', 'VITE_AMAP_SECURITY_JS_CODE']

const USAGE = `Usage:
  node scripts/deploy-env.mjs check [--file PATH]
  node scripts/deploy-env.mjs write-vite-env [--file PATH] [--override PATH] --out PATH
  node scripts/deploy-env.mjs verify-dist --dir PATH [--file PATH] [--override PATH]

Mapping (canonical name wins over legacy name; same-name process env wins over file):
  AMAP_WEB_JS_KEY -> VITE_AMAP_JS_KEY
  VITE_AMAP_JS_KEY (legacy fallback)
  AMAP_WEB_SECURITY_JS_CODE -> VITE_AMAP_SECURITY_JS_CODE
  VITE_AMAP_SECURITY_JS_CODE (legacy fallback)
  VITE_TRACK_MAP_PROVIDER -> VITE_TRACK_MAP_PROVIDER (optional passthrough)

Default restricted env file: <RACEPRO_DEPLOY_ROOT or ${DEFAULT_DEPLOY_ROOT}>/${DEPLOY_ENV_RELATIVE_PATH}
(override with RACEPRO_DEPLOY_ENV_FILE). Output never contains secret values.
`

function normalizeEnvValue(name, raw) {
  if (raw === undefined || raw === null) return undefined
  const original = String(raw)
  if (/[\r\n\0]/.test(original)) {
    throw Error(`${name} contains a line break or NUL character; refusing to use it.`)
  }
  const text = original.trim()
  return text || undefined
}

export function parseEnvText(text, { label = 'deploy env file' } = {}) {
  const values = {}
  const lines = String(text ?? '').split(/\r?\n/)
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim()
    if (!line || line.startsWith('#')) continue
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(line)
    if (!match) throw Error(`${label} line ${index + 1} is malformed.`)
    let value = match[2].trim()
    if (value.length >= 2 &&
        ((value.startsWith('"') && value.endsWith('"')) ||
         (value.startsWith("'") && value.endsWith("'")))) {
      value = value.slice(1, -1)
    }
    if (/[\0\r\n]/.test(value)) throw Error(`${label} line ${index + 1} contains unsupported control characters.`)
    values[match[1]] = value
  }
  return values
}

export function readDeployEnvFile({ file, required = false } = {}) {
  if (!file) return {}
  if (!existsSync(file)) {
    if (required) throw Error(`Deploy env file not found: ${file}`)
    return {}
  }
  let stats
  try {
    stats = statSync(file)
  } catch (error) {
    throw Error(`Cannot read deploy env file ${file}: ${error.code || error.message}`)
  }
  if (!stats.isFile()) throw Error(`Deploy env file is not a regular file: ${file}`)
  if ((stats.mode & 0o077) !== 0) {
    throw Error(`Deploy env file ${file} must be private to its owner (chmod 600).`)
  }
  return parseEnvText(readFileSync(file, 'utf8'), { label: `Deploy env file ${file}` })
}

export function resolveDeployEnvFile({ env = {}, deployRoot, file } = {}) {
  if (file) return file
  if (env?.RACEPRO_DEPLOY_ENV_FILE) return env.RACEPRO_DEPLOY_ENV_FILE
  const root = deployRoot || env?.RACEPRO_DEPLOY_ROOT || DEFAULT_DEPLOY_ROOT
  return join(root, DEPLOY_ENV_RELATIVE_PATH)
}

// Merge the two sources per variable name (process env wins for the same
// name), then map to the VITE_* variables Vite exposes to the frontend.
export function resolveFrontendMapEnv({ env = {}, fileEnv = {} } = {}) {
  const merged = {}
  for (const name of DEPLOY_ENV_KEYS) {
    const fromEnv = normalizeEnvValue(name, env?.[name])
    const value = fromEnv !== undefined ? fromEnv : normalizeEnvValue(name, fileEnv?.[name])
    if (value !== undefined) merged[name] = value
  }
  const values = {}
  const jsKey = merged[JS_KEY_NAMES[0]] ?? merged[JS_KEY_NAMES[1]]
  if (jsKey !== undefined) values.VITE_AMAP_JS_KEY = jsKey
  const securityCode = merged[SECURITY_CODE_NAMES[0]] ?? merged[SECURITY_CODE_NAMES[1]]
  if (securityCode !== undefined) values.VITE_AMAP_SECURITY_JS_CODE = securityCode
  if (merged.VITE_TRACK_MAP_PROVIDER !== undefined) values.VITE_TRACK_MAP_PROVIDER = merged.VITE_TRACK_MAP_PROVIDER
  return values
}

export function loadFrontendMapEnv({ env = process.env, deployRoot, file } = {}) {
  const path = resolveDeployEnvFile({ env, deployRoot, file })
  const fileEnv = readDeployEnvFile({ file: path })
  return {
    file: path,
    filePresent: existsSync(path),
    values: resolveFrontendMapEnv({ env, fileEnv }),
  }
}

export function stripFrontendMapEnv(env = {}) {
  const result = { ...env }
  for (const name of DEPLOY_ENV_KEYS) delete result[name]
  return result
}

export function applyFrontendMapEnv(env = {}, values = {}) {
  const result = stripFrontendMapEnv(env)
  for (const name of FRONTEND_MAP_ENV_KEYS) {
    const value = normalizeEnvValue(name, values?.[name])
    if (value !== undefined) result[name] = value
  }
  return result
}

export function buildFrontendBuildEnv({ env = process.env, deployRoot, file } = {}) {
  const loaded = loadFrontendMapEnv({ env, deployRoot, file })
  return {
    ...loaded,
    env: applyFrontendMapEnv(env, loaded.values),
  }
}

export function formatFrontendMapEnvSummary(input = {}) {
  const values = input?.values ?? input ?? {}
  const names = FRONTEND_MAP_ENV_KEYS.filter(name => typeof values[name] === 'string' && values[name])
  if (!names.length) return 'not configured (no VITE_AMAP_* injected; SVG track preview fallback)'
  const missingKey = values.VITE_AMAP_JS_KEY ? '' : '; no VITE_AMAP_JS_KEY so the frontend still falls back to SVG'
  return `configured [${names.join(', ')}]${missingKey} (values hidden)`
}

export function redactSecrets(text, secrets = []) {
  let output = String(text ?? '')
  for (const secret of secrets) {
    const value = typeof secret === 'string' ? secret.trim() : ''
    if (value.length < 4) continue
    output = output.split(value).join('***')
  }
  return output
}

function isJavaScriptAsset(relativePath) {
  const normalized = relativePath.split(sep).join('/')
  return /(^|\/)assets\/[^/]+\.js$/.test(normalized)
}

function listFiles(dir, base = dir, result = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) listFiles(full, base, result)
    else if (entry.isFile()) result.push(relative(base, full))
  }
  return result
}

// Verify that configured map values were inlined into built JavaScript assets
// and did not leak into any other build-context file. Never returns values.
export function verifyFrontendMapBuild({ dir, values = {} } = {}) {
  const jsKey = normalizeEnvValue('VITE_AMAP_JS_KEY', values?.VITE_AMAP_JS_KEY)
  const securityCode = normalizeEnvValue('VITE_AMAP_SECURITY_JS_CODE', values?.VITE_AMAP_SECURITY_JS_CODE)
  const targets = []
  if (jsKey !== undefined) targets.push(['VITE_AMAP_JS_KEY', jsKey])
  if (jsKey !== undefined && securityCode !== undefined) targets.push(['VITE_AMAP_SECURITY_JS_CODE', securityCode])
  if (!targets.length) {
    return {
      ok: true,
      configured: false,
      findings: [],
      summary: 'not configured (no VITE_AMAP_JS_KEY; SVG track preview fallback)',
    }
  }
  if (!dir || !existsSync(dir) || !statSync(dir).isDirectory()) {
    return { ok: false, configured: true, findings: [], summary: `build directory not found: ${dir}` }
  }
  const findings = targets.map(([name]) => ({ name, assetMatches: [], otherMatches: [] }))
  const files = listFiles(resolve(dir))
  for (const file of files) {
    let content
    try {
      content = readFileSync(resolve(dir, file), 'utf8')
    } catch {
      continue
    }
    const normalized = file.split(sep).join('/')
    const asset = isJavaScriptAsset(normalized)
    for (let index = 0; index < targets.length; index += 1) {
      const [, value] = targets[index]
      if (!content.includes(value)) continue
      ;(asset ? findings[index].assetMatches : findings[index].otherMatches).push(normalized)
    }
  }
  const ok = findings.every(finding => finding.assetMatches.length > 0 && finding.otherMatches.length === 0)
  const parts = findings.map((finding) => {
    const messages = []
    if (finding.assetMatches.length) messages.push(`injected in ${finding.assetMatches.join(', ')}`)
    else messages.push('missing from JavaScript assets')
    if (finding.otherMatches.length) messages.push(`found in unexpected build file(s): ${finding.otherMatches.join(', ')}`)
    return `${finding.name}: ${messages.join('; ')}`
  })
  return { ok, configured: true, findings, summary: parts.join(' | ') }
}

function parseFlags(args) {
  const flags = {}
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (!arg.startsWith('--')) throw Error(`Unexpected argument: ${arg}\n${USAGE}`)
    const equal = arg.indexOf('=')
    const name = equal === -1 ? arg.slice(2) : arg.slice(2, equal)
    if (!['file', 'override', 'out', 'dir'].includes(name)) throw Error(`Unknown option: --${name}\n${USAGE}`)
    let value
    if (equal !== -1) value = arg.slice(equal + 1)
    else {
      if (index + 1 >= args.length) throw Error(`Missing value for --${name}\n${USAGE}`)
      index += 1
      value = args[index]
    }
    if (!value) throw Error(`Empty value for --${name}\n${USAGE}`)
    flags[name] = value
  }
  return flags
}

function resolveCliValues({ file, override } = {}) {
  if (file || override) {
    const fileEnv = readDeployEnvFile({ file })
    const overrideEnv = readDeployEnvFile({ file: override })
    return resolveFrontendMapEnv({ env: overrideEnv, fileEnv })
  }
  return loadFrontendMapEnv({ env: process.env }).values
}

export function runCli(argv = process.argv.slice(2), io = { stdout: process.stdout, stderr: process.stderr }) {
  try {
    if (!argv.length || argv[0] === '-h' || argv[0] === '--help') {
      io.stdout.write(USAGE)
      return 0
    }
    const [command, ...rest] = argv
    if (command === 'check') {
      const flags = parseFlags(rest)
      const file = resolveDeployEnvFile({ env: process.env, file: flags.file })
      const fileEnv = readDeployEnvFile({ file })
      const values = resolveFrontendMapEnv({ env: process.env, fileEnv })
      io.stdout.write(`Deploy env file: ${file} (${existsSync(file) ? 'present' : 'not present'})\n`)
      io.stdout.write(`Frontend map build env: ${formatFrontendMapEnvSummary(values)}\n`)
      return 0
    }
    if (command === 'write-vite-env') {
      const flags = parseFlags(rest)
      if (!flags.out) throw Error(`write-vite-env requires --out\n${USAGE}`)
      const values = resolveCliValues(flags)
      const content = FRONTEND_MAP_ENV_KEYS
        .filter(name => values[name] !== undefined)
        .map(name => `${name}=${values[name]}\n`)
        .join('')
      mkdirSync(dirname(flags.out), { recursive: true, mode: 0o700 })
      rmSync(flags.out, { force: true })
      writeFileSync(flags.out, content, { mode: 0o600, flag: 'wx' })
      chmodSync(flags.out, 0o600)
      io.stdout.write(`Frontend map build env: ${formatFrontendMapEnvSummary(values)}\n`)
      return 0
    }
    if (command === 'verify-dist') {
      const flags = parseFlags(rest)
      if (!flags.dir) throw Error(`verify-dist requires --dir\n${USAGE}`)
      const values = resolveCliValues(flags)
      const result = verifyFrontendMapBuild({ dir: flags.dir, values })
      io.stdout.write(`Frontend map build verification: ${result.ok ? 'OK' : 'FAILED'} - ${result.summary}\n`)
      return result.ok ? 0 : 1
    }
    throw Error(`Unknown command: ${command}\n${USAGE}`)
  } catch (error) {
    io.stderr.write(`deploy-env: ${error.message}\n`)
    return 1
  }
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) process.exitCode = runCli()
