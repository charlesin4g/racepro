import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  BASE_BACKEND_FILES,
  ADMIN_BACKEND_FILES,
  BASE_CONFIG_FILES,
  ADMIN_CONFIG_FILES,
  BASE_SHARED_FILES,
  stagedSharedFiles,
  allBackendFiles,
  stagedFiles,
  transformStagedBackendFile,
  extractLocalImports,
  buildStagedPayload,
  validateDockerignore,
} from './stage-manifest.mjs'

const repo = resolve(import.meta.dirname, '..')

function copySource(t) {
  const dir = mkdtempSync(join(tmpdir(), 'racepro-stage-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const file of allBackendFiles()) {
    cpSync(join(repo, 'backend', file), join(dir, 'backend', file))
  }
  for (const file of [...BASE_CONFIG_FILES, ...ADMIN_CONFIG_FILES]) {
    cpSync(join(repo, file), join(dir, file))
  }
  mkdirSync(join(dir, 'shared'), { recursive: true })
  for (const file of stagedSharedFiles()) {
    cpSync(join(repo, 'shared', file), join(dir, 'shared', file))
  }
  return dir
}

test('repo staging manifest validates both modes and matches .dockerignore', () => {
  for (const mode of ['admin', 'readonly']) {
    const payload = buildStagedPayload({ sourceDir: repo, mode })
    assert.deepEqual(payload.files, stagedFiles(mode))
    assert.equal(payload.files.length, new Set(payload.files).size)
    assert.ok(payload.files.includes('schema-checks.mjs'))
    assert.deepEqual(payload.sharedFiles, stagedSharedFiles())
    assert.deepEqual([...payload.sharedContents.keys()], BASE_SHARED_FILES)
  }
  const ignoreLines = new Set(readFileSync(join(repo, '.dockerignore'), 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.startsWith('!backend/'))
    .map((line) => line.slice('!backend/'.length)))
  assert.deepEqual([...ignoreLines].sort(), [...allBackendFiles()].sort())
  assert.ok(readFileSync(join(repo, '.dockerignore'), 'utf8').includes('!admin.mjs'))
  assert.ok(readFileSync(join(repo, '.dockerignore'), 'utf8').includes('!readonly.mjs'))
  assert.ok(readFileSync(join(repo, '.dockerignore'), 'utf8').includes('!shared/race-id.mjs'))
  assert.deepEqual(BASE_SHARED_FILES, ['race-id.mjs'])
  assert.ok(BASE_BACKEND_FILES.includes('ai-import.mjs'))
  assert.ok(BASE_BACKEND_FILES.includes('private-ai-import.mjs'))
  assert.deepEqual(ADMIN_BACKEND_FILES, ['isolated-store.mjs', 'admin-proxy.mjs'])
})

test('readonly transform strips the admin-only dynamic import before closure checks', () => {
  const raw = readFileSync(join(repo, 'backend', 'store.mjs'))
  const admin = transformStagedBackendFile('store.mjs', raw, { admin: true }).toString('utf8')
  const readonly = transformStagedBackendFile('store.mjs', raw, { admin: false }).toString('utf8')
  assert.match(admin, /import\('\.\/isolated-store\.mjs'\)/)
  assert.doesNotMatch(readonly, /isolated-store\.mjs/)
  assert.match(readonly, /default_transaction_read_only=on/)
  assert.match(readonly, /return publicStore\(pool, statusMap\)/)
})

test('import extraction sees static, re-export and dynamic imports', () => {
  const code = `
    import { a } from './a.mjs'
    import './b.mjs'
    export { c } from './c.mjs'
    const d = await import('./d.mjs')
    const e = await import("./nested/e.mjs")
    import x from 'node:fs'
  `
  assert.deepEqual(extractLocalImports(code).sort(), ['./a.mjs', './b.mjs', './c.mjs', './d.mjs', './nested/e.mjs'])
})

test('closure validation catches missing dynamic imports in backend files', (t) => {
  const dir = copySource(t)
  const server = join(dir, 'backend', 'server.mjs')
  writeFileSync(server, readFileSync(server, 'utf8') + "\nconst hidden = await import('./not-staged.mjs')\n")
  assert.throws(
    () => buildStagedPayload({ sourceDir: dir, mode: 'admin' }),
    /server\.mjs imports unstaged runtime module \.\/not-staged\.mjs/,
  )
})

test('closure validation catches missing imports from root entry scripts', (t) => {
  const dir = copySource(t)
  const admin = join(dir, 'admin.mjs')
  writeFileSync(admin, readFileSync(admin, 'utf8') + "\nimport './backend/not-staged-admin.mjs'\n")
  assert.throws(
    () => buildStagedPayload({ sourceDir: dir, mode: 'admin' }),
    /admin\.mjs imports unstaged runtime module \.\/backend\/not-staged-admin\.mjs/,
  )
})

test('stage build fails when .dockerignore does not allow a staged file', (t) => {
  const dir = copySource(t)
  const ignore = readFileSync(join(dir, '.dockerignore'), 'utf8')
    .split(/\r?\n/)
    .filter((line) => line !== '!backend/gpx-stats.mjs')
    .join('\n')
  writeFileSync(join(dir, '.dockerignore'), ignore)
  assert.throws(
    () => buildStagedPayload({ sourceDir: dir, mode: 'admin' }),
    /\.dockerignore does not allow staged files: !backend\/gpx-stats\.mjs/,
  )
  assert.throws(
    () => validateDockerignore({
      sourceDir: dir,
      files: ['gpx-stats.mjs'],
      config: ADMIN_CONFIG_FILES,
    }),
    /!backend\/gpx-stats\.mjs/,
  )
})

test('closure validation allows staged shared imports and rejects unstaged shared modules', (t) => {
  const dir = copySource(t)
  const server = join(dir, 'backend', 'server.mjs')
  const original = readFileSync(server, 'utf8')
  assert.doesNotThrow(() => buildStagedPayload({ sourceDir: dir, mode: 'readonly' }))
  writeFileSync(server, original + "\nimport '../shared/not-staged.mjs'\n")
  assert.throws(
    () => buildStagedPayload({ sourceDir: dir, mode: 'admin' }),
    /server\.mjs imports unstaged runtime module \.\.\/shared\/not-staged\.mjs/,
  )
})
