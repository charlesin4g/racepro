import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  parseDeployArgs,
  releasePaths,
  atomicWriteJson,
  appendHistory,
  readHistory,
  detectChangedUpMigrations,
  assertMigrationConfirmation,
  buildMigrationRecords,
  resolveBackupRecord,
  operatorIdentity,
  buildReleaseRecord,
  findReleaseForImage,
  derivePreviousInfo,
  loadRollbackTarget,
  chooseRollbackTag,
  updateEnvVersion,
} from './deploy-lib.mjs'

const repo = resolve(import.meta.dirname, '..')
const deployScript = join(repo, 'scripts', 'deploy.mjs')
const deploySh = join(repo, 'scripts', 'deploy.sh')
const IMAGE_ID = 'sha256:' + 'f'.repeat(64)
const PREV_IMAGE_ID = 'sha256:' + 'a'.repeat(64)

function tempDir(t, prefix = 'racepro-deploy-test-') {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function gitFixture(t) {
  const dir = tempDir(t, 'racepro-git-')
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim()
  git('init', '-b', 'main')
  git('config', 'user.name', 'Testing')
  git('config', 'user.email', 'test@example.org')
  mkdirSync(join(dir, 'backend'))
  writeFileSync(join(dir, 'README.md'), 'base\n')
  writeFileSync(join(dir, 'backend', 'editor-up.sql'), '-- editor v1\n')
  writeFileSync(join(dir, 'backend', 'results-up.sql'), '-- results v1\n')
  git('add', '.')
  git('commit', '-m', 'base')
  const previousSha = git('rev-parse', 'HEAD')
  writeFileSync(join(dir, 'backend', 'editor-up.sql'), '-- editor v2\n')
  writeFileSync(join(dir, 'backend', 'new-up.sql'), '-- new\n')
  writeFileSync(join(dir, 'backend', 'editor-down.sql'), '-- down ignored\n')
  writeFileSync(join(dir, 'README.md'), 'changed\n')
  git('add', '.')
  git('commit', '-m', 'change')
  const targetSha = git('rev-parse', 'HEAD')
  return { dir, git, previousSha, targetSha }
}

test('parseDeployArgs supports deploy, confirm and rollback forms', () => {
  assert.deepEqual(parseDeployArgs(['--deploy']), { action: 'deploy', confirm: false })
  assert.deepEqual(parseDeployArgs(['--deploy', '--confirm']), { action: 'deploy', confirm: true })
  assert.deepEqual(parseDeployArgs(['--rollback', 'prod-1']), { action: 'rollback', id: 'prod-1', confirm: false })
  assert.deepEqual(parseDeployArgs(['--rollback=prod-2']), { action: 'rollback', id: 'prod-2', confirm: false })
  assert.deepEqual(parseDeployArgs(['--help']), { help: true })
  assert.throws(() => parseDeployArgs([]), /Pass --deploy/)
  assert.throws(() => parseDeployArgs(['--unknown']), /Unknown argument/)
  assert.throws(() => parseDeployArgs(['--rollback']), /Missing release ID/)
  assert.throws(() => parseDeployArgs(['--deploy', '--rollback', 'x']), /cannot be combined/)
  assert.throws(() => parseDeployArgs(['--rollback', 'x', '--confirm']), /cannot be combined/)
})

test('detectChangedUpMigrations lists only changed backend/*-up.sql files', (t) => {
  const { dir, previousSha, targetSha } = gitFixture(t)
  const detection = detectChangedUpMigrations({ root: dir, previousSha, targetSha })
  assert.deepEqual(detection.changed, ['backend/editor-up.sql', 'backend/new-up.sql'])
  assert.equal(detection.required, true)
  assert.equal(detection.previousSha, previousSha)
  assert.equal(detection.targetSha, targetSha)

  const none = detectChangedUpMigrations({ root: dir, previousSha: targetSha, targetSha })
  assert.deepEqual(none.changed, [])
  assert.equal(none.required, false)

  const unknown = detectChangedUpMigrations({ root: dir, previousSha: '1'.repeat(40), targetSha })
  assert.deepEqual(unknown.changed, [])
  assert.equal(unknown.previousSha, null)
  assert.match(unknown.note, /not present/)
  const missing = detectChangedUpMigrations({ root: dir, previousSha: null, targetSha })
  assert.deepEqual(missing.changed, [])
  assert.match(missing.note, /unavailable/)
})

test('migration confirmation is only required when backend/*-up.sql changed', () => {
  assert.doesNotThrow(() => assertMigrationConfirmation({ changed: [] }, false))
  assert.doesNotThrow(() => assertMigrationConfirmation({ changed: ['backend/results-up.sql'] }, true))
  assert.throws(
    () => assertMigrationConfirmation({ changed: ['backend/results-up.sql'] }, false),
    /backend\/results-up\.sql.*--confirm/s,
  )
})

test('buildMigrationRecords records hashes without executing migrations', (t) => {
  const records = buildMigrationRecords({ root: repo, files: ['backend/results-up.sql'] })
  const expected = createHash('sha256').update(readFileSync(join(repo, 'backend', 'results-up.sql'))).digest('hex')
  assert.deepEqual(records, [{
    file: 'backend/results-up.sql',
    sha256: expected,
    executed: false,
    executor: null,
    executedAt: null,
    outputSummary: 'Not executed by deploy.mjs; apply manually if needed.',
    exitCode: null,
  }])
})

test('resolveBackupRecord defaults to skipped and hashes an optional backup file', (t) => {
  const skipped = resolveBackupRecord()
  assert.equal(skipped.status, 'skipped')
  assert.match(skipped.reason, /does not modify the database/)
  const dir = tempDir(t)
  const file = join(dir, 'backup.dump')
  writeFileSync(file, 'backup-bytes')
  const recorded = resolveBackupRecord({ file })
  assert.equal(recorded.status, 'recorded')
  assert.equal(recorded.path, file)
  assert.equal(recorded.bytes, 'backup-bytes'.length)
  assert.equal(recorded.sha256, createHash('sha256').update('backup-bytes').digest('hex'))
  assert.throws(() => resolveBackupRecord({ file: join(dir, 'missing.dump') }), /Cannot read backup file/)
})

test('buildReleaseRecord captures operator, previous release, migrations, backup, schema, checks and rollback command', () => {
  const record = buildReleaseRecord({
    id: 'prod-1',
    base: 'b'.repeat(40),
    sha: 'c'.repeat(40),
    version: '0.2.0',
    imageId: PREV_IMAGE_ID,
    previous: { version: '0.1.9', sha: 'd'.repeat(40), imageId: IMAGE_ID },
    sourceDigest: 'e'.repeat(64),
    database: { host: 'db', port: '5432', name: 'race', user: 'race' },
    operator: 'ops',
    migrations: [{ file: 'backend/results-up.sql', executed: false }],
    migrationDetection: { previousSha: 'd'.repeat(40), targetSha: 'b'.repeat(40), changed: ['backend/results-up.sql'], required: true, confirmed: true },
    backup: { status: 'skipped' },
    schema: { hash: '1'.repeat(64), snapshotFile: 'schema-snapshot.json' },
    checks: { schema: [{ name: 'results', ok: true }], acceptance: null },
    status: 'preparing',
    now: '2026-01-02T03:04:05.000Z',
  })
  assert.equal(record.id, 'prod-1')
  assert.equal(record.previousVersion, '0.1.9')
  assert.equal(record.previousSha, 'd'.repeat(40))
  assert.equal(record.previousImageId, IMAGE_ID)
  assert.equal(record.operator, 'ops')
  assert.deepEqual(record.migrations, [{ file: 'backend/results-up.sql', executed: false }])
  assert.equal(record.migrationDetection.required, true)
  assert.equal(record.migrationDetection.confirmed, true)
  assert.equal(record.backup.status, 'skipped')
  assert.equal(record.schema.hash, '1'.repeat(64))
  assert.equal(record.checks.schema[0].name, 'results')
  assert.equal(record.rollback.command, 'node scripts/deploy.mjs --rollback prod-1')
  assert.equal(record.rollback.scriptCommand, 'scripts/deploy.sh rollback --release prod-1')
  assert.equal(record.status, 'preparing')
  assert.equal(record.createdAt, '2026-01-02T03:04:05.000Z')
  assert.equal(operatorIdentity({}, { username: 'fallback' }), 'fallback')
  assert.equal(operatorIdentity({ RACEPRO_OPERATOR: 'explicit', USER: 'u' }, { username: 'fallback' }), 'explicit')
})

test('atomicWriteJson and appendHistory produce private JSON records and append-only history', (t) => {
  const dir = tempDir(t)
  const releaseJson = join(dir, 'deployments', 'prod-1', 'release.json')
  atomicWriteJson(releaseJson, { id: 'prod-1', status: 'deployed' })
  assert.deepEqual(JSON.parse(readFileSync(releaseJson, 'utf8')), { id: 'prod-1', status: 'deployed' })
  assert.equal(statSync(releaseJson).mode & 0o777, 0o600)
  const historyPath = join(dir, 'deployments', 'history.jsonl')
  appendHistory(historyPath, { event: 'deploy', status: 'deployed', id: 'prod-1' })
  appendHistory(historyPath, { event: 'rollback', status: 'rolled_back', id: 'prod-1' })
  assert.equal(readFileSync(historyPath, 'utf8').trim().split('\n').length, 2)
  assert.deepEqual(readHistory(historyPath).map((entry) => entry.event), ['deploy', 'rollback'])
  assert.deepEqual(readHistory(join(dir, 'missing.jsonl')), [])
})

test('findReleaseForImage resolves history first and falls back to release.json files', (t) => {
  const deployRoot = tempDir(t)
  const paths = releasePaths(deployRoot, 'prod-new')
  atomicWriteJson(paths.releaseJson, { id: 'prod-new', version: '0.2.0', sha: 'b'.repeat(40), imageId: IMAGE_ID })
  appendHistory(paths.historyPath, { event: 'deploy', status: 'deployed', id: 'prod-old', version: '0.1.0', sha: 'a'.repeat(40), imageId: PREV_IMAGE_ID })
  assert.deepEqual(findReleaseForImage({ deployRoot, imageId: PREV_IMAGE_ID }), {
    id: 'prod-old', version: '0.1.0', sha: 'a'.repeat(40), imageId: PREV_IMAGE_ID,
  })
  assert.deepEqual(findReleaseForImage({ deployRoot, imageId: IMAGE_ID }), {
    id: 'prod-new', version: '0.2.0', sha: 'b'.repeat(40), imageId: IMAGE_ID,
  })
  assert.equal(findReleaseForImage({ deployRoot, imageId: null }), null)
})

test('derivePreviousInfo prefers recorded release data then image status then tag', () => {
  assert.deepEqual(
    derivePreviousInfo({
      releaseInfo: { version: '0.1.2', sha: 'a'.repeat(40), imageId: PREV_IMAGE_ID },
      imageStatus: { version: '9.9.9', sha: 'b'.repeat(40) },
      imageRef: 'racepro:9.9.9',
      imageId: PREV_IMAGE_ID,
    }),
    { version: '0.1.2', sha: 'a'.repeat(40), imageId: PREV_IMAGE_ID },
  )
  assert.deepEqual(
    derivePreviousInfo({ imageStatus: { version: '0.1.3', sha: 'c'.repeat(40) }, imageRef: 'racepro:dev', imageId: PREV_IMAGE_ID }),
    { version: '0.1.3', sha: 'c'.repeat(40), imageId: PREV_IMAGE_ID },
  )
  assert.deepEqual(
    derivePreviousInfo({ imageRef: 'racepro:0.1.4', imageId: PREV_IMAGE_ID }),
    { version: '0.1.4', sha: null, imageId: PREV_IMAGE_ID },
  )
})

test('loadRollbackTarget validates release records and previous image IDs', (t) => {
  const deployRoot = tempDir(t)
  const paths = releasePaths(deployRoot, 'prod-1')
  assert.throws(() => loadRollbackTarget({ deployRoot, id: 'prod-1' }), /Release record not found/)
  assert.throws(() => loadRollbackTarget({ deployRoot, id: '../escape' }), /Invalid release ID/)
  atomicWriteJson(paths.releaseJson, { id: 'prod-1', imageId: IMAGE_ID, previousImageId: null })
  assert.throws(() => loadRollbackTarget({ deployRoot, id: 'prod-1' }), /no verifiable previousImageId/)
  atomicWriteJson(paths.releaseJson, {
    id: 'prod-1', imageId: IMAGE_ID, previousImageId: PREV_IMAGE_ID,
    previousVersion: '0.1.8', previousSha: 'd'.repeat(40),
  })
  const target = loadRollbackTarget({ deployRoot, id: 'prod-1' })
  assert.equal(target.previousImageId, PREV_IMAGE_ID)
  assert.equal(target.previousVersion, '0.1.8')
  assert.equal(target.previousSha, 'd'.repeat(40))
  assert.equal(target.record.imageId, IMAGE_ID)
})

test('chooseRollbackTag preserves recorded version tags only when safe', () => {
  assert.equal(chooseRollbackTag({ id: 'prod-1', previousVersion: '0.1.8', existingTagImageId: null, previousImageId: PREV_IMAGE_ID }), 'racepro:0.1.8')
  assert.equal(chooseRollbackTag({ id: 'prod-1', previousVersion: '0.1.8', existingTagImageId: PREV_IMAGE_ID, previousImageId: PREV_IMAGE_ID }), 'racepro:0.1.8')
  assert.equal(chooseRollbackTag({ id: 'prod-1', previousVersion: '0.1.8', existingTagImageId: IMAGE_ID, previousImageId: PREV_IMAGE_ID }), 'racepro:rollback-prod-1')
  assert.equal(chooseRollbackTag({ id: 'prod-1', previousVersion: null, existingTagImageId: null, previousImageId: PREV_IMAGE_ID }), 'racepro:rollback-prod-1')
  assert.equal(chooseRollbackTag({ id: 'prod-1', previousVersion: 'bad tag', existingTagImageId: null, previousImageId: PREV_IMAGE_ID }), 'racepro:rollback-prod-1')
})

test('updateEnvVersion replaces or appends VERSION without touching other lines', () => {
  assert.equal(
    updateEnvVersion('PUBLIC_HOST=www.racepro.run\nVERSION=0.2.0\nWEB_PORT=8787\n', 'rollback-prod-1'),
    'PUBLIC_HOST=www.racepro.run\nVERSION=rollback-prod-1\nWEB_PORT=8787\n',
  )
  assert.equal(updateEnvVersion('PUBLIC_HOST=www.racepro.run', '0.1.8'), 'PUBLIC_HOST=www.racepro.run\nVERSION=0.1.8\n')
})

test('deploy CLI rejects invalid usage and failing rollback without touching repo state', (t) => {
  const noArgs = spawnSync(process.execPath, [deployScript], { cwd: repo, encoding: 'utf8' })
  assert.equal(noArgs.status, 2)
  assert.match(noArgs.stderr, /Pass --deploy/)

  const dir = tempDir(t)
  const bin = join(dir, 'bin')
  mkdirSync(bin)
  const docker = join(bin, 'docker')
  writeFileSync(docker, `#!/bin/sh
if [ "$1" = "version" ]; then echo 24.0.0; exit 0; fi
if [ "$1" = "compose" ] && [ "$2" = "version" ]; then echo v2.0.0; exit 0; fi
echo "unexpected docker call: $*" >&2
exit 1
`)
  chmodSync(docker, 0o755)
  const deployRoot = join(dir, 'deploy-root')
  const result = spawnSync(process.execPath, [deployScript, '--rollback', 'missing-release'], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, RACEPRO_DEPLOY_ROOT: deployRoot, PATH: `${bin}:${process.env.PATH}` },
  })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /Release record not found/)
  assert.equal(existsSync(join(deployRoot, '.racepro-deploy.lock')), false)
})

test('deploy.mjs --rollback switches to previousImageId, records acceptance and leaves the database untouched', async (t) => {
  const dir = tempDir(t)
  const bin = join(dir, 'bin')
  mkdirSync(bin)
  const dockerLog = join(dir, 'docker.log')
  const docker = join(bin, 'docker')
  writeFileSync(docker, `#!/bin/sh
printf '%s\\n' "$*" >> "$DOCKER_LOG"
if [ "$1" = "version" ]; then echo 24.0.0; exit 0; fi
if [ "$1" = "compose" ] && [ "$2" = "version" ]; then echo v2.0.0; exit 0; fi
if [ "$1" = "image" ] && [ "$2" = "inspect" ]; then
  case "$3" in
    "$FAKE_PREV_IMAGE") echo "$FAKE_PREV_IMAGE"; exit 0 ;;
    racepro:0.1.8) echo "$FAKE_PREV_IMAGE"; exit 0 ;;
    *) exit 1 ;;
  esac
fi
if [ "$1" = "tag" ]; then exit 0; fi
if [ "$1" = "compose" ]; then exit 0; fi
if [ "$1" = "inspect" ] && [ "$2" = "racepro-web-1" ]; then
  case "$4" in
    '{{.Image}}') echo "$FAKE_PREV_IMAGE"; exit 0 ;;
    '{{.State.Health.Status}}') echo healthy; exit 0 ;;
  esac
fi
if [ "$1" = "logs" ]; then echo 'RacePro http://127.0.0.1:8787'; exit 0; fi
exit 0
`)
  chmodSync(docker, 0o755)

  let sawWriteOrigin = null
  const server = createServer((req, res) => {
    const url = req.url.split('?')[0]
    if (url === '/api/v1/admin/races' && req.method === 'POST') sawWriteOrigin = req.headers.origin
    if (['/api/v1/results', '/api/v1/admin/ai-import-keys'].includes(url)) { res.writeHead(401).end('{}'); return }
    if (url === '/api/v1/admin/races' && req.method === 'POST') { res.writeHead(401).end('{}'); return }
    if (url === '/api/v1/races') { res.writeHead(200).end('[]'); return }
    if (url === '/status.json') {
      res.writeHead(200).end(JSON.stringify({ version: '0.1.8', sha: 'd'.repeat(40) }))
      return
    }
    res.writeHead(200).end('<html></html>')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => {
    server.closeAllConnections?.()
    server.close(resolve)
  }))

  const deployRoot = join(dir, 'deploy-root')
  const paths = releasePaths(deployRoot, 'prod-1')
  atomicWriteJson(paths.releaseJson, {
    id: 'prod-1', base: 'b'.repeat(40), sha: 'c'.repeat(40), version: '0.2.0',
    imageId: IMAGE_ID, previousImageId: PREV_IMAGE_ID,
    previousVersion: '0.1.8', previousSha: 'd'.repeat(40), status: 'deployed',
  })
  writeFileSync(paths.composeFile, readFileSync(join(repo, 'compose.yaml')))
  writeFileSync(paths.envFile, 'VERSION=0.2.0\nPUBLIC_HOST=www.racepro.run\nWEB_PORT=8787\nRACEPRO_DB_NAME=race_intel\n', { mode: 0o600 })
  const env = {
    ...process.env,
    RACEPRO_DEPLOY_ROOT: deployRoot,
    RACEPRO_ACCEPTANCE_BASE_URL: `http://127.0.0.1:${server.address().port}`,
    DOCKER_LOG: dockerLog,
    FAKE_PREV_IMAGE: PREV_IMAGE_ID,
    PATH: `${bin}:${process.env.PATH}`,
  }
  const child = spawn(process.execPath, [deployScript, '--rollback', 'prod-1'], {
    cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'],
  })
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', (chunk) => { stdout += chunk })
  child.stderr.on('data', (chunk) => { stderr += chunk })
  const [status] = await once(child, 'close')
  assert.equal(status, 0, stderr + stdout)
  assert.equal(sawWriteOrigin, `http://127.0.0.1:${server.address().port}`)
  const record = JSON.parse(readFileSync(paths.releaseJson, 'utf8'))
  assert.equal(record.status, 'rolled_back')
  assert.equal(record.rollback.restoredImageId, PREV_IMAGE_ID)
  assert.equal(record.rollback.tag, 'racepro:0.1.8')
  assert.equal(record.rollback.databaseTouched, false)
  assert.equal(record.rollback.checks.ok, true)
  const envAfter = readFileSync(paths.envFile, 'utf8')
  assert.match(envAfter, /^VERSION=0\.1\.8$/m)
  assert.match(readFileSync(paths.envFile + '.rollback-bak', 'utf8'), /^VERSION=0\.2\.0$/m)
  const history = readHistory(paths.historyPath)
  assert.equal(history.length, 1)
  assert.equal(history[0].event, 'rollback')
  assert.equal(history[0].status, 'rolled_back')
  assert.equal(history[0].imageId, PREV_IMAGE_ID)
  assert.match(readFileSync(paths.deployLog, 'utf8'), /Rollback completed/)
  const calls = readFileSync(dockerLog, 'utf8')
  assert.match(calls, /compose .* up -d --no-build --pull never --wait --wait-timeout 90 web/)
  assert.doesNotMatch(calls, /\bexec\b|psql|pg_dump/)
  assert.equal(existsSync(join(deployRoot, '.racepro-deploy.lock')), false)
})

test('deploy.sh dry-run uses shared acceptance and release.json-aware rollback', () => {
  const deployDry = spawnSync('bash', [deploySh, '--dry-run'], { cwd: repo, encoding: 'utf8' })
  assert.equal(deployDry.status, 0, deployDry.stderr)
  assert.match(deployDry.stdout, /scripts\/acceptance\.mjs/)
  assert.match(deployDry.stdout, /--expected-sha "\$SOURCE_SHA"/)
  assert.match(deployDry.stdout, /expected-version/)
  assert.match(deployDry.stdout, /previousImageId/)
  assert.match(deployDry.stdout, /ROLLBACK_TAG="rollback-/)
  assert.doesNotMatch(deployDry.stdout, /curl -sS -o \/dev\/null -w '%\{http_code\}'/)

  const rollbackDry = spawnSync('bash', [deploySh, 'rollback', '--release', 'prod-1', '--dry-run'], { cwd: repo, encoding: 'utf8' })
  assert.equal(rollbackDry.status, 0, rollbackDry.stderr)
  assert.match(rollbackDry.stdout, /RELEASE_ID='prod-1'/)
  assert.match(rollbackDry.stdout, /deployments\/\$RELEASE_ID\/release\.json/)
  assert.match(rollbackDry.stdout, /test "\$RUNNING_ID" = "\$PREV_IMAGE_ID"/)

  const invalid = spawnSync('bash', [deploySh, 'deploy', '--release', 'prod-1', '--dry-run'], { cwd: repo, encoding: 'utf8' })
  assert.equal(invalid.status, 2)
  assert.match(invalid.stderr, /--release is only valid with rollback/)

  const syntax = spawnSync('bash', ['-n', deploySh], { cwd: repo, encoding: 'utf8' })
  assert.equal(syntax.status, 0, syntax.stderr)
})
