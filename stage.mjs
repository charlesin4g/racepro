import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'

import { buildStagedPayload } from './scripts/stage-manifest.mjs'
import {
  FRONTEND_MAP_ENV_KEYS,
  applyFrontendMapEnv,
  loadFrontendMapEnv,
  stripFrontendMapEnv,
  verifyFrontendMapBuild,
} from './scripts/deploy-env.mjs'

const RELEASE_VERSION_RE = /^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)-\d{8}-[a-f0-9]{4}$/
const SHA_RE = /^[a-f0-9]{40}$/

function usage() {
  throw Error('Usage: node stage.mjs --source DIR --out DIR --version vX.Y.Z-YYYYMMDD-xxxx --sha <40-char-sha>')
}

function parseArgs(argv) {
  const options = {}
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (!['--source', '--out', '--version', '--sha'].includes(arg)) usage()
    const value = argv[index + 1]
    if (!value || value.startsWith('--')) usage()
    options[arg.slice(2)] = value
    index += 1
  }
  if (!options.source || !options.out || !options.version || !options.sha) usage()
  return options
}

const options = parseArgs(process.argv.slice(2))
const source = resolve(options.source)
const out = resolve(options.out)
const { version } = options
const { sha } = options
if (!RELEASE_VERSION_RE.test(version)) throw Error(`Invalid release version: ${version}`)
if (!SHA_RE.test(sha)) throw Error(`Invalid source SHA: ${sha}`)
if (!existsSync(join(source, 'backend')) || !existsSync(join(source, 'frontend')) || !existsSync(join(source, 'mobile'))) {
  throw Error(`Source directory is incomplete: ${source}`)
}
const sourceVersion = readFileSync(join(source, 'VERSION'), 'utf8').trim()
if (sourceVersion !== version) throw Error(`Source VERSION ${JSON.stringify(sourceVersion)} does not match release version ${version}`)
if (existsSync(out) && readdirSync(out).length) throw Error(`Build output directory must be empty: ${out}`)

// Only the Vite frontend builds receive the mapped VITE_AMAP_* values (Vite
// inlines them into browser assets by design); npm/mobile commands run without
// them. The deployment shell has already resolved restricted files into the
// process environment and marks that state with RACEPRO_STAGE_MAP_ENV_PRELOADED.
const mapEnv = process.env.RACEPRO_STAGE_MAP_ENV_PRELOADED === '1'
  ? {
      values: Object.fromEntries(FRONTEND_MAP_ENV_KEYS
        .filter((name) => typeof process.env[name] === 'string' && process.env[name].trim())
        .map((name) => [name, process.env[name].trim()])),
    }
  : loadFrontendMapEnv({ env: process.env })
const viteEnv = applyFrontendMapEnv(process.env, mapEnv.values)
const baseEnv = stripFrontendMapEnv(process.env)

// Validate runtime imports and .dockerignore consistency and prepare the exact
// backend file contents for the admin release image.
const { files, config, sharedFiles, backendContents, sharedContents } = buildStagedPayload({ sourceDir: source, mode: 'admin' })
const ui = join(source, 'frontend')
const mobile = join(source, 'mobile')
const viteBin = join(ui, 'node_modules', 'vite', 'bin', 'vite.js')
const mobileViteBin = join(mobile, 'node_modules', 'vite', 'bin', 'vite.js')
if (!existsSync(viteBin) || !existsSync(mobileViteBin)) {
  throw Error('Frontend and mobile dependencies must be installed before staging the build')
}

mkdirSync(out, { recursive: true })
mkdirSync(join(out, 'backend'), { recursive: true })
for (const file of config) {
  writeFileSync(join(out, file), readFileSync(join(source, file)))
}
for (const file of files) {
  writeFileSync(join(out, 'backend', file), backendContents.get(file))
}
if (sharedFiles.length) mkdirSync(join(out, 'shared'), { recursive: true })
for (const file of sharedFiles) {
  writeFileSync(join(out, 'shared', file), sharedContents.get(file))
}

for (const mode of ['production', 'admin']) {
  execFileSync(process.execPath, [
    viteBin,
    'build',
    '--mode',
    mode,
    '--configLoader',
    'runner',
    '--outDir',
    join(out, 'frontend', 'dist', mode === 'admin' ? 'admin' : ''),
    '--emptyOutDir',
  ], { cwd: ui, stdio: 'inherit', env: viteEnv })
}
execFileSync(process.execPath, [
  mobileViteBin,
  'build',
  '--mode',
  'web',
  '--configLoader',
  'runner',
  '--outDir',
  join(out, 'frontend', 'dist', 'm'),
  '--emptyOutDir',
], { cwd: mobile, stdio: 'inherit', env: baseEnv })

const mapVerification = verifyFrontendMapBuild({ dir: out, values: mapEnv.values })
if (!mapVerification.ok) throw Error(`Frontend map build verification failed: ${mapVerification.summary}`)

const statusFile = join(out, 'frontend', 'dist', 'status.json')
if (!existsSync(join(out, 'frontend', 'dist', 'index.html')) ||
    !existsSync(join(out, 'frontend', 'dist', 'admin', 'index.html')) ||
    !existsSync(join(out, 'frontend', 'dist', 'm', 'index.html'))) {
  throw Error('Frontend build output is incomplete')
}
writeFileSync(statusFile, `${JSON.stringify({ version, sha })}\n`)
console.log(JSON.stringify({ version, sha, out }))
