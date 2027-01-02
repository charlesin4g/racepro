// Single source of truth for what the runtime image contains. stage.mjs uses
// these lists to copy files and validate that .dockerignore allows every
// staged file, including runtime imports (static and dynamic).
import { readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

export const BASE_BACKEND_FILES = [
  'server.mjs',
  'store.mjs',
  'public-store.mjs',
  'postgres.mjs',
  'auth.mjs',
  'ai-import-keys.mjs',
  's3.mjs',
  'results.mjs',
  'results-schema.mjs',
  'url-import.mjs',
  'trainings.mjs',
  'trainings-schema.mjs',
  'accounts.mjs',
  'reviews.mjs',
  'gear.mjs',
  'result-stats.mjs',
  'race-my-races.mjs',
  'race-my-races-schema.mjs',
  'photos-schema.mjs',
  'schema-checks.mjs',
  'profile.mjs',
  'gpx-stats.mjs',
  'ai-import.mjs',
  'native-client.mjs',
  'private-ai-import.mjs',
  'package.json',
  'package-lock.json',
  'status.json',
]

export const ADMIN_BACKEND_FILES = [
  'isolated-store.mjs',
  'admin-proxy.mjs',
]

// 仓库根 shared/ 的纯 ESM 运行时模块：后端直接 import（如 ../shared/race-id.mjs），
// 构建阶段放到镜像 /app/shared/，与 backend/ 同级。
export const BASE_SHARED_FILES = ['race-id.mjs']

export const BASE_CONFIG_FILES = ['Dockerfile', 'compose.yaml', '.dockerignore', 'readonly.mjs']
export const ADMIN_CONFIG_FILES = ['admin.mjs']

export function stagedFiles(mode) {
  if (mode !== 'admin' && mode !== 'readonly') throw Error(`Unknown stage mode: ${mode}`)
  return mode === 'admin' ? [...BASE_BACKEND_FILES, ...ADMIN_BACKEND_FILES] : [...BASE_BACKEND_FILES]
}

export function stagedConfig(mode) {
  if (mode !== 'admin' && mode !== 'readonly') throw Error(`Unknown stage mode: ${mode}`)
  return mode === 'admin' ? [...BASE_CONFIG_FILES, ...ADMIN_CONFIG_FILES] : [...BASE_CONFIG_FILES]
}

export function stagedSharedFiles() {
  return [...BASE_SHARED_FILES]
}

export function allBackendFiles() {
  return [...BASE_BACKEND_FILES, ...ADMIN_BACKEND_FILES]
}

// Read-only deployments strip the admin store wiring just before building.
export function transformStagedBackendFile(file, data, { admin }) {
  if (!admin && file === 'store.mjs') {
    // The production gateway needs only the public reader, never the editor.
    const code = data.toString('utf8')
    const options = '-c timezone=UTC -c search_path=public'
    const reader = 'const reads = await publicStore(pool, statusMap)'
    if (!code.includes(options) || !code.includes(reader))
      throw Error('Review read-only store adapter for this source')
    return Buffer.from(code.slice(0, code.indexOf(reader))
      .replace(options, options + ' -c default_transaction_read_only=on')
      + 'return publicStore(pool, statusMap)\n}\n')
  }
  return Buffer.isBuffer(data) ? data : Buffer.from(data)
}

export function extractLocalImports(code) {
  const text = String(code)
  const specs = new Set()
  const patterns = [
    /(?:^|[^\w$])import\s+(?:[^'"]*?\s+from\s+)?['"](\.\.?\/[^'"]+)['"]/g,
    /(?:^|[^\w$])export\s+[^'"]*?\s+from\s+['"](\.\.?\/[^'"]+)['"]/g,
    /(?:^|[^\w$])import\s*\(\s*['"](\.\.?\/[^'"]+)['"]\s*\)/g,
  ]
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) specs.add(match[1])
  }
  return [...specs]
}

export function dockerignoreRequiredEntries(files, config, sharedFiles = []) {
  const required = files.map((file) => `!backend/${file}`)
  for (const file of sharedFiles) required.push(`!shared/${file}`)
  for (const file of config) {
    if (file === 'readonly.mjs' || file === 'admin.mjs') required.push(`!${file}`)
  }
  return required
}

export function validateDockerignore({ sourceDir, files, config, sharedFiles = [] }) {
  const lines = new Set(readFileSync(join(sourceDir, '.dockerignore'), 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean))
  const missing = dockerignoreRequiredEntries(files, config, sharedFiles).filter((entry) => !lines.has(entry))
  if (missing.length) {
    throw Error(`.dockerignore does not allow staged files: ${missing.join(', ')}`)
  }
}

export function buildStagedPayload({ sourceDir, mode }) {
  const admin = mode === 'admin'
  const files = stagedFiles(mode)
  const config = stagedConfig(mode)
  const sharedFiles = stagedSharedFiles()
  const stagedSet = new Set(files)
  const stagedSharedSet = new Set(sharedFiles)
  const backendContents = new Map()
  for (const file of files) {
    const raw = readFileSync(join(sourceDir, 'backend', file))
    backendContents.set(file, transformStagedBackendFile(file, raw, { admin }))
  }
  const sharedContents = new Map()
  for (const file of sharedFiles) {
    const raw = readFileSync(join(sourceDir, 'shared', file))
    sharedContents.set(file, Buffer.isBuffer(raw) ? raw : Buffer.from(raw))
  }
  function assertStagedImport(owner, baseDir, spec) {
    const resolved = resolve(baseDir, spec)
    const rel = relative(sourceDir, resolved).split(sep).join('/')
    if (rel.startsWith('shared/')) {
      if (!stagedSharedSet.has(rel.slice('shared/'.length)))
        throw Error(`${owner} imports unstaged runtime module ${spec}`)
      return
    }
    if (rel.startsWith('backend/')) {
      if (!stagedSet.has(rel.slice('backend/'.length)))
        throw Error(`${owner} imports unstaged runtime module ${spec}`)
      return
    }
    throw Error(`${owner} imports unstaged runtime module ${spec}`)
  }
  for (const file of files) {
    for (const spec of extractLocalImports(backendContents.get(file).toString('utf8'))) {
      if (!/\.mjs$/.test(spec)) continue
      assertStagedImport(file, join(sourceDir, 'backend'), spec)
    }
  }
  for (const file of sharedFiles) {
    for (const spec of extractLocalImports(sharedContents.get(file).toString('utf8'))) {
      if (!/\.mjs$/.test(spec)) continue
      assertStagedImport(`shared/${file}`, join(sourceDir, 'shared'), spec)
    }
  }
  for (const configFile of config) {
    const code = readFileSync(join(sourceDir, configFile), 'utf8')
    for (const spec of extractLocalImports(code)) {
      if (!spec.startsWith('./backend/') || !/\.mjs$/.test(spec)) continue
      const rel = spec.slice('./backend/'.length)
      if (!stagedSet.has(rel)) {
        throw Error(`${configFile} imports unstaged runtime module ${spec}`)
      }
    }
  }
  validateDockerignore({ sourceDir, files, config, sharedFiles })
  return { files, config, sharedFiles, backendContents, sharedContents }
}
