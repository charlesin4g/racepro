import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const repo = resolve(import.meta.dirname, '..')
const deploySh = join(repo, 'scripts', 'deploy.sh')
const stageScript = join(repo, 'stage.mjs')
const SHA = 'a'.repeat(40)

function tempDir(t, prefix = 'racepro-unified-deploy-') {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function cleanEnv(extra = {}) {
  const env = { ...process.env }
  for (const key of Object.keys(env)) {
    if (/^(?:VITE_)?AMAP_/.test(key) || key === 'VITE_TRACK_MAP_PROVIDER' ||
        key === 'RACEPRO_DEPLOY_ENV_FILE' || key === 'RACEPRO_DEPLOY_ROOT') {
      delete env[key]
    }
  }
  return { ...env, ...extra }
}

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
}

const EXPECTED_MIGRATIONS = [
  'backend/editor-up.sql',
  'backend/editor-details.sql',
  'backend/editor-review-recommendation.sql',
  'backend/editor-review-auto-import.sql',
  'backend/editor-ai-import.sql',
  'backend/profile-up.sql',
  'backend/roles-up.sql',
  'backend/results-up.sql',
  'backend/photos-up.sql',
]

test('unified deploy.sh dry-run documents version, origin/main source, build and DB sync without old gates', () => {
  const result = spawnSync('bash', [deploySh, '--dry-run'], {
    cwd: repo,
    encoding: 'utf8',
    env: cleanEnv({ RACEPRO_RELEASE_DATE: '20261229' }),
  })
  assert.equal(result.status, 0, result.stderr)
  const originSha = execFileSync('git', ['-C', repo, 'rev-parse', 'origin/main'], { encoding: 'utf8' }).trim()
  const baseVersion = execFileSync('git', ['-C', repo, 'show', 'origin/main:VERSION'], { encoding: 'utf8' }).trim()
  const expectedVersion = `v${baseVersion}-20261229-${originSha.slice(0, 4)}`
  assert.match(result.stdout, new RegExp(`SOURCE_SHA='${originSha}'`))
  assert.match(result.stdout, new RegExp(`RELEASE_VERSION='${expectedVersion}'`))
  assert.match(result.stdout, /scripts\/deploy-env\.mjs" write-vite-env/)
  assert.match(result.stdout, /scripts\/deploy-env\.mjs" verify-dist/)
  assert.match(result.stdout, /verify-dist --dir "\$BUILD" --file "\$DEPLOY_ENV_FILE" --override "\$OVERRIDE_ENV_FILE" \| tee "\$DIR\/amap-build-summary\.txt"/)
  assert.match(result.stdout, /node "\$SRC\/stage\.mjs" --source "\$SRC" --out "\$BUILD" --version "\$RELEASE_VERSION" --sha "\$SOURCE_SHA"/)
  assert.match(result.stdout, /docker build --pull=false -t "racepro:\$RELEASE_VERSION" "\$BUILD"/)
  assert.match(result.stdout, /docker compose .* up -d --no-build --pull never --wait --wait-timeout 90 web/)
  assert.match(result.stdout, /--expected-version "\$RELEASE_VERSION" --expected-sha "\$SOURCE_SHA".*--amap-summary-file "\$DIR\/amap-build-summary\.txt"/)
  for (const migration of EXPECTED_MIGRATIONS) {
    assert.ok(result.stdout.includes(migration), `missing migration ${migration}`)
  }
  assert.doesNotMatch(result.stdout, /editor-review-auto-import-backfill\.sql/)
  assert.match(result.stdout, /schema-probe\.mjs/)
  assert.match(result.stdout, /to_regclass\('public\.race_editor'\)/)
  assert.match(result.stdout, /to_regclass\('public\.ai_import_keys'\)/)
  assert.match(result.stdout, /legacy table public\.ai_import_keys is missing/)
  assert.match(result.stdout, /to_regclass\('public\.race_photos'\)|backend\/photos-up\.sql/)
  assert.match(result.stdout, /PGOPTIONS='-c client_min_messages=warning'/)
  assert.match(result.stdout, /psql .* -o \/dev\/null .*ON_ERROR_STOP=1/)
  assert.match(result.stdout, /tools\/node24\/bin\/node/)
  assert.match(result.stdout, /Build requires Node\.js >=24/)
  assert.match(result.stdout, /LOG_FILE="\$DIR\/deploy-\$\{RELEASE_VERSION\}\.log"/)
  assert.match(result.stdout, /log "Deploy start version=\$RELEASE_VERSION/)
  assert.match(result.stdout, /log "Deploy completed version=\$RELEASE_VERSION/)
  assert.match(result.stdout, /cleanup_old_deploy_artifacts/)
  assert.match(result.stdout, /build-dev-\*/)
  assert.match(result.stdout, /source-before-\*/)
  assert.match(result.stdout, /deploy-\*\.sh/)
  assert.match(result.stdout, /last-release\.json/)
  assert.doesNotMatch(result.stdout, /rm [^\n]*last-release\.json/)

  // Extract and execute the release summary printf to assert every field.
  const summaryLine = result.stdout.split('\n').find((line) => line.trimStart().startsWith("printf 'version=%s"))
  assert.ok(summaryLine, 'missing release summary printf')
  const summary = spawnSync('bash', ['-c', summaryLine.trim()], {
    cwd: repo,
    encoding: 'utf8',
    env: {
      ...process.env,
      RELEASE_VERSION: 'v0.1.17-20261229-abcd',
      RUNNING: 'racepro:v0.1.17-20261229-abcd',
      HEALTH: 'healthy',
      PUBLIC_HOST: 'www.racepro.run',
    },
  })
  assert.equal(summary.status, 0, summary.stderr)
  assert.equal(summary.stdout, [
    'version=v0.1.17-20261229-abcd',
    'image=racepro:v0.1.17-20261229-abcd',
    'health=healthy',
    'public_host=www.racepro.run',
    'url=https://www.racepro.run/',
    'admin=https://www.racepro.run/admin/',
    'mobile=https://www.racepro.run/m/',
    '',
  ].join('\n'))

  const script = readFileSync(deploySh, 'utf8')
  assert.match(script, /git -C "\$REPO_ROOT" fetch origin main/)
  assert.match(script, /git -C "\$REPO_ROOT" archive --format=tar\.gz --output="\$source_archive" "\$source_sha"/)
  assert.doesNotMatch(script, /status --porcelain|rev-parse HEAD|dev-\$STAMP|ROLLBACK_TAG|--rollback|--confirm|--release|--db|baseline|netcatty-plan/i)
  assert.doesNotMatch(result.stdout, /Release ID|Baseline SHA|--confirm|pg_dump|backup|DBA|netcatty-plan/i)
  assert.doesNotMatch(script, /pg_dump|pg_dumpall|backup/i)
  assert.equal(spawnSync('bash', ['-n', deploySh], { encoding: 'utf8' }).status, 0)

  const help = spawnSync('bash', [deploySh, '--help'], { cwd: repo, encoding: 'utf8', env: cleanEnv() })
  assert.equal(help.status, 0)
  assert.match(help.stdout, /scripts\/deploy\.sh/)
  assert.doesNotMatch(help.stdout, /netcatty-plan/i)
  for (const arg of ['rollback', '--rollback', '--confirm', '--release', '--db', 'netcatty-plan']) {
    const rejected = spawnSync('bash', [deploySh, arg], { cwd: repo, encoding: 'utf8', env: cleanEnv() })
    assert.equal(rejected.status, 2, arg)
  }
})

test('deploy.sh fetches origin/main and archives that tree, not the local worktree or release commit', (t) => {
  const dir = tempDir(t)
  const bare = join(dir, 'origin.git')
  const upstream = join(dir, 'upstream')
  const work = join(dir, 'work')
  const bin = join(dir, 'bin')
  const capture = join(dir, 'capture')
  mkdirSync(bare)
  mkdirSync(bin)
  mkdirSync(capture)
  git(bare, 'init', '--bare', '-b', 'main')
  git(dir, 'clone', bare, upstream)
  git(upstream, 'config', 'user.name', 'Testing')
  git(upstream, 'config', 'user.email', 'test@example.org')
  writeFileSync(join(upstream, 'VERSION'), '0.1.17\n')
  mkdirSync(join(upstream, 'backend'), { recursive: true })
  writeFileSync(join(upstream, 'backend', 'status.json'), JSON.stringify({
    open: { label: '报名中' }, soon: { label: '即将开放' },
    closed: { label: '已截止' }, full: { label: '名额已满' },
  }))
  writeFileSync(join(upstream, '.gitignore'), '.env.local\n')
  writeFileSync(join(upstream, 'origin-marker.txt'), 'origin-v1\n')
  git(upstream, 'add', '.')
  git(upstream, 'commit', '-m', 'initial')
  git(upstream, 'push', '-u', 'origin', 'main')

  git(dir, 'clone', bare, work)
  git(work, 'config', 'user.name', 'Testing')
  git(work, 'config', 'user.email', 'test@example.org')
  mkdirSync(join(work, 'scripts'), { recursive: true })
  copyFileSync(deploySh, join(work, 'scripts', 'deploy.sh'))
  chmodSync(join(work, 'scripts', 'deploy.sh'), 0o755)
  writeFileSync(join(work, 'local-marker.txt'), 'local-only\n')
  git(work, 'add', '.')
  git(work, 'commit', '-m', 'local unreleased change')
  writeFileSync(join(work, 'dirty.txt'), 'uncommitted\n')

  // Advance origin/main after work branched, then push it from upstream clone.
  writeFileSync(join(upstream, 'origin-marker.txt'), 'origin-v2\n')
  git(upstream, 'add', 'origin-marker.txt')
  git(upstream, 'commit', '-m', 'origin update')
  git(upstream, 'push', 'origin', 'main')
  const originSha = git(upstream, 'rev-parse', 'HEAD')

  const ssh = join(bin, 'ssh')
  writeFileSync(ssh, `#!/usr/bin/env bash
set -euo pipefail
count_file="$SSH_CAPTURE_DIR/count"
n=1
if [[ -f "$count_file" ]]; then n=$(( $(cat "$count_file") + 1 )); fi
printf '%s' "$n" > "$count_file"
printf '%s\\n' "$@" > "$SSH_CAPTURE_DIR/args-$n.txt"
cat > "$SSH_CAPTURE_DIR/stdin-$n.bin"
exit 0
`)
  chmodSync(ssh, 0o755)
  const key = ['runtime-only', String(process.pid), String(Date.now()), 'key'].join('-')
  const security = ['runtime-only', String(process.pid), String(Date.now()), 'security'].join('-')
  const result = spawnSync('bash', [join(work, 'scripts', 'deploy.sh')], {
    cwd: work,
    encoding: 'utf8',
    env: cleanEnv({
      SSH_CAPTURE_DIR: capture,
      PATH: `${bin}:${process.env.PATH}`,
      RACEPRO_RELEASE_DATE: '20261229',
      AMAP_WEB_JS_KEY: key,
      AMAP_WEB_SECURITY_JS_CODE: security,
      VITE_TRACK_MAP_PROVIDER: 'amap',
    }),
  })
  assert.equal(result.status, 0, result.stderr)
  assert.ok(!result.stdout.includes(key) && !result.stderr.includes(key))
  assert.ok(!result.stdout.includes(security) && !result.stderr.includes(security))
  const remoteScript = readFileSync(join(capture, 'stdin-3.bin'), 'utf8')
  assert.match(remoteScript, new RegExp(`SOURCE_SHA='${originSha}'`))
  assert.match(remoteScript, new RegExp(`RELEASE_VERSION='v0\\.1\\.17-20261229-${originSha.slice(0, 4)}'`))
  assert.ok(!remoteScript.includes(key) && !remoteScript.includes(security))

  const archive = join(dir, 'source.tar.gz')
  writeFileSync(archive, readFileSync(join(capture, 'stdin-1.bin')))
  const extract = join(dir, 'extract')
  mkdirSync(extract)
  const untar = spawnSync('tar', ['-xzf', archive, '-C', extract], { encoding: 'utf8' })
  assert.equal(untar.status, 0, untar.stderr)
  assert.equal(readFileSync(join(extract, 'origin-marker.txt'), 'utf8'), 'origin-v2\n')
  assert.equal(readFileSync(join(extract, 'VERSION'), 'utf8').trim(), '0.1.17')
  assert.equal(existsSync(join(extract, 'local-marker.txt')), false)
  assert.equal(existsSync(join(extract, 'dirty.txt')), false)
  assert.equal(existsSync(join(extract, '.env.local')), false)

  const override = readFileSync(join(capture, 'stdin-2.bin'), 'utf8')
  assert.match(override, new RegExp(`^AMAP_WEB_JS_KEY=${key}$`, 'm'))
  assert.match(override, new RegExp(`^AMAP_WEB_SECURITY_JS_CODE=${security}$`, 'm'))
  assert.match(readFileSync(join(capture, 'args-1.txt'), 'utf8'), /source\.new/)
  for (const file of [1, 2, 3]) {
    const args = readFileSync(join(capture, `args-${file}.txt`), 'utf8')
    assert.ok(!args.includes(key) && !args.includes(security), 'secret must not enter ssh argv')
  }
})

test('stage.mjs rejects invalid release metadata and is the single deployment build helper', () => {
  const stageSource = readFileSync(stageScript, 'utf8')
  assert.match(stageSource, /'--emptyOutDir'/)
  assert.match(stageSource, /verifyFrontendMapBuild/)
  assert.doesNotMatch(stageSource, /console\.error\(`Frontend map build verification:/)
  const result = spawnSync(process.execPath, [
    stageScript, '--source', repo, '--out', join(tmpdir(), `racepro-stage-${process.pid}`),
    '--version', '0.1.17', '--sha', SHA,
  ], { cwd: repo, encoding: 'utf8' })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /Invalid release version/)
  const badSha = spawnSync(process.execPath, [
    stageScript, '--source', repo, '--out', join(tmpdir(), `racepro-stage-${process.pid}`),
    '--version', 'v0.1.17-20261229-abcd', '--sha', 'not-a-sha',
  ], { cwd: repo, encoding: 'utf8' })
  assert.notEqual(badSha.status, 0)
  assert.match(badSha.stderr, /Invalid source SHA/)
})

test('review-auto-import deploy SQL only manages the trigger; data backfill is a separate one-time task', () => {
  const schemaSql = readFileSync(join(repo, 'backend', 'editor-review-auto-import.sql'), 'utf8')
  assert.doesNotMatch(schemaSql, /UPDATE\s+public\.race_editor/i)
  assert.match(schemaSql, /CREATE OR REPLACE FUNCTION public\.racepro_mark_daily_search_auto_fetched/)
  assert.match(schemaSql, /CREATE TRIGGER racepro_daily_search_auto_fetched/)
  const backfillPath = join(repo, 'backend', 'editor-review-auto-import-backfill.sql')
  assert.equal(existsSync(backfillPath), true)
  const backfillSql = readFileSync(backfillPath, 'utf8')
  assert.match(backfillSql, /UPDATE public\.race_editor/i)
  const deploySource = readFileSync(deploySh, 'utf8')
  assert.match(deploySource, /backend\/editor-review-auto-import\.sql/)
  assert.doesNotMatch(deploySource, /editor-review-auto-import-backfill\.sql/)
})

test('remote cleanup prunes legacy artifacts while preserving current release data and retention limits', (t) => {
  const dir = tempDir(t)
  const remote = join(dir, 'staging-dev')
  mkdirSync(remote)
  const currentBuild = 'build-v0.1.17-20261230-new1'
  const previousBuild = 'build-v0.1.17-20261229-prev'
  const olderBuild = 'build-v0.1.17-20261228-old1'
  for (const name of [
    currentBuild, previousBuild, olderBuild,
    'build-dev-20261222-210232', 'incoming-old', 'source-before-old', 'source-prev-old',
  ]) mkdirSync(join(remote, name))
  for (const name of [
    'incoming-old.tar.gz', 'source-old.tar.gz', 'source.tar.gz', 'racepro-deploy-old.tar.gz',
    'racepro-source-old.tar.gz', 'racepro-deploy-old.sh', 'racepro-rollback-old.sh',
    'rollback-0.1.17.sh', 'deploy-old.sh', 'last-dev-image.txt',
  ]) writeFileSync(join(remote, name), 'old')
  mkdirSync(join(remote, 'source'))
  writeFileSync(join(remote, 'source', 'marker'), 'current')
  mkdirSync(join(remote, 'secrets'))
  writeFileSync(join(remote, 'secrets', 'marker'), 'secret-placeholder')
  for (const name of ['.env', 'compose.yaml', 'last-release.json', 'schema-probe.json', 'amap-build-summary.txt']) {
    writeFileSync(join(remote, name), 'keep')
  }
  const setTime = (name, timestamp) => {
    const date = new Date(timestamp)
    utimesSync(join(remote, name), date, date)
  }
  setTime(currentBuild, '2026-12-30T03:00:00Z')
  setTime(previousBuild, '2026-12-29T03:00:00Z')
  setTime(olderBuild, '2026-12-28T03:00:00Z')
  const currentLog = 'deploy-new1.log'
  writeFileSync(join(remote, currentLog), 'current log')
  setTime(currentLog, '2026-12-30T04:00:00Z')
  for (let index = 1; index <= 6; index += 1) {
    const name = `deploy-old${index}.log`
    writeFileSync(join(remote, name), `old ${index}`)
    setTime(name, `2026-12-2${index}T03:00:00Z`)
  }

  const deploySource = readFileSync(deploySh, 'utf8')
  const start = deploySource.indexOf('cleanup_old_deploy_artifacts() {')
  const end = deploySource.indexOf('\ncleanup_old_deploy_artifacts\nlog "Deploy completed', start)
  assert.ok(start >= 0 && end > start, 'cleanup function must be extractable')
  const cleanupFunction = deploySource.slice(start, end)
  const result = spawnSync('bash', ['-c', `set -euo pipefail\n${cleanupFunction}\nlog() { :; }\ncleanup_old_deploy_artifacts`], {
    cwd: repo,
    encoding: 'utf8',
    env: {
      ...process.env,
      DIR: remote,
      BUILD: join(remote, currentBuild),
      LOG_FILE: join(remote, currentLog),
    },
  })
  assert.equal(result.status, 0, result.stderr)

  for (const name of [
    currentBuild, previousBuild, 'source', join('source', 'marker'), 'secrets',
    join('secrets', 'marker'), '.env', 'compose.yaml', 'last-release.json',
    'schema-probe.json', 'amap-build-summary.txt', currentLog,
  ]) {
    assert.equal(existsSync(join(remote, name)), true, `${name} must be preserved`)
  }
  for (const name of [
    olderBuild, 'build-dev-20261222-210232', 'incoming-old', 'source-before-old',
    'source-prev-old', 'incoming-old.tar.gz', 'source-old.tar.gz', 'source.tar.gz',
    'racepro-deploy-old.tar.gz', 'racepro-source-old.tar.gz', 'racepro-deploy-old.sh',
    'racepro-rollback-old.sh', 'rollback-0.1.17.sh', 'deploy-old.sh', 'last-dev-image.txt',
    'deploy-old1.log', 'deploy-old2.log',
  ]) {
    assert.equal(existsSync(join(remote, name)), false, `${name} must be removed`)
  }
  for (let index = 3; index <= 6; index += 1) {
    assert.equal(existsSync(join(remote, `deploy-old${index}.log`)), true, `recent log ${index} must be kept`)
  }
})
