import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  DEPLOY_ENV_KEYS,
  FRONTEND_MAP_ENV_KEYS,
  applyFrontendMapEnv,
  buildFrontendBuildEnv,
  formatFrontendMapEnvSummary,
  loadFrontendMapEnv,
  parseEnvText,
  readDeployEnvFile,
  redactSecrets,
  resolveDeployEnvFile,
  resolveFrontendMapEnv,
  runCli,
  stripFrontendMapEnv,
  verifyFrontendMapBuild,
} from './deploy-env.mjs'

const repo = resolve(import.meta.dirname, '..')
const cli = join(repo, 'scripts', 'deploy-env.mjs')
const deploySh = join(repo, 'scripts', 'deploy.sh')
const stageMjs = join(repo, 'stage.mjs')
const frontendDir = join(repo, 'frontend')
const viteBin = join(frontendDir, 'node_modules', 'vite', 'bin', 'vite.js')

const FAKE_KEY = 'test-amap-key'
const FAKE_SECURITY = 'test-security-code'

function cleanEnv(extra = {}) {
  const env = { ...process.env }
  // Drop ambient AMap-related variables from the host shell so these tests are
  // environment-independent and never inherit real deployment settings.
  for (const key of Object.keys(env)) {
    if (/^(?:VITE_)?AMAP_/.test(key) || DEPLOY_ENV_KEYS.includes(key)) delete env[key]
  }
  delete env.RACEPRO_DEPLOY_ENV_FILE
  delete env.RACEPRO_DEPLOY_ROOT
  delete env.RACEPRO_LAST_RELEASE_JSON
  return { ...env, ...extra }
}

function tempDir(t, prefix = 'racepro-deploy-env-') {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function writePrivateFile(path, content) {
  writeFileSync(path, content, { mode: 0o600 })
  chmodSync(path, 0o600)
  return path
}

function runModuleCli(t, args, { env = cleanEnv() } = {}) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: repo, encoding: 'utf8', env })
  return result
}

test('resolveFrontendMapEnv maps canonical and legacy names with fixed precedence', () => {
  assert.deepEqual(resolveFrontendMapEnv({}), {})
  assert.deepEqual(resolveFrontendMapEnv({ env: { AMAP_WEB_JS_KEY: FAKE_KEY } }), {
    VITE_AMAP_JS_KEY: FAKE_KEY,
  })
  assert.deepEqual(resolveFrontendMapEnv({ env: { VITE_AMAP_JS_KEY: FAKE_KEY } }), {
    VITE_AMAP_JS_KEY: FAKE_KEY,
  })
  // Canonical AMAP_WEB_* wins over legacy VITE_* even across env/file layers.
  assert.deepEqual(resolveFrontendMapEnv({
    env: { VITE_AMAP_JS_KEY: 'legacy-key' },
    fileEnv: { AMAP_WEB_JS_KEY: 'canonical-key' },
  }), { VITE_AMAP_JS_KEY: 'canonical-key' })
  // Same-name process env overrides the restricted file.
  assert.deepEqual(resolveFrontendMapEnv({
    env: { AMAP_WEB_JS_KEY: 'env-key' },
    fileEnv: { AMAP_WEB_JS_KEY: 'file-key' },
  }), { VITE_AMAP_JS_KEY: 'env-key' })
  assert.deepEqual(resolveFrontendMapEnv({
    env: { AMAP_WEB_SECURITY_JS_CODE: FAKE_SECURITY, VITE_TRACK_MAP_PROVIDER: 'amap' },
  }), { VITE_AMAP_SECURITY_JS_CODE: FAKE_SECURITY, VITE_TRACK_MAP_PROVIDER: 'amap' })
  assert.deepEqual(resolveFrontendMapEnv({
    env: { VITE_AMAP_SECURITY_JS_CODE: 'legacy-security' },
    fileEnv: { AMAP_WEB_SECURITY_JS_CODE: 'canonical-security' },
  }), { VITE_AMAP_SECURITY_JS_CODE: 'canonical-security' })
  // Blank/whitespace-only values count as unset; no empty VITE_* keys are produced.
  assert.deepEqual(resolveFrontendMapEnv({
    env: { AMAP_WEB_JS_KEY: '  ', VITE_AMAP_JS_KEY: '', AMAP_WEB_SECURITY_JS_CODE: '\t' },
  }), {})
  assert.deepEqual(resolveFrontendMapEnv({
    env: { AMAP_WEB_JS_KEY: '  spaced-key  ' },
    fileEnv: { VITE_TRACK_MAP_PROVIDER: 'svg' },
  }), { VITE_AMAP_JS_KEY: 'spaced-key', VITE_TRACK_MAP_PROVIDER: 'svg' })
})

test('resolveFrontendMapEnv rejects control characters without echoing values', () => {
  assert.throws(
    () => resolveFrontendMapEnv({ env: { AMAP_WEB_JS_KEY: 'bad\nvalue-secret' } }),
    (error) => /AMAP_WEB_JS_KEY/.test(error.message) && !error.message.includes('value-secret') && !error.message.includes('bad'),
  )
})

test('parseEnvText and readDeployEnvFile parse private env files only', (t) => {
  const dir = tempDir(t)
  const file = writePrivateFile(join(dir, 'deploy.env'), [
    '# comment',
    '',
    'AMAP_WEB_JS_KEY=test-amap-key',
    'export AMAP_WEB_SECURITY_JS_CODE = "test-security-code"',
    "VITE_TRACK_MAP_PROVIDER='amap'",
    'VITE_AMAP_JS_KEY=legacy=with=equals',
  ].join('\r\n'))
  assert.deepEqual(readDeployEnvFile({ file }), {
    AMAP_WEB_JS_KEY: 'test-amap-key',
    AMAP_WEB_SECURITY_JS_CODE: 'test-security-code',
    VITE_TRACK_MAP_PROVIDER: 'amap',
    VITE_AMAP_JS_KEY: 'legacy=with=equals',
  })
  assert.deepEqual(readDeployEnvFile({ file: join(dir, 'missing.env') }), {})
  assert.throws(() => readDeployEnvFile({ file: join(dir, 'missing.env'), required: true }), /not found/)
  assert.throws(() => readDeployEnvFile({ file: dir }), /not a regular file/)

  const loose = join(dir, 'loose.env')
  writeFileSync(loose, 'AMAP_WEB_JS_KEY=test-amap-key\n')
  chmodSync(loose, 0o644)
  assert.throws(
    () => readDeployEnvFile({ file: loose }),
    (error) => /chmod 600/.test(error.message) && !error.message.includes('test-amap-key'),
  )

  const malformed = writePrivateFile(join(dir, 'malformed.env'), 'NOT A VALID LINE test-amap-key\n')
  assert.throws(
    () => readDeployEnvFile({ file: malformed }),
    (error) => /line 1 is malformed/.test(error.message) && !error.message.includes('test-amap-key'),
  )
  assert.deepEqual(parseEnvText('# empty\n'), {})
})

test('loadFrontendMapEnv uses deploy root/restricted env file defaults and respects overrides', (t) => {
  const root = tempDir(t)
  mkdirSync(join(root, 'secrets'))
  writePrivateFile(join(root, 'secrets', 'deploy.env'), 'AMAP_WEB_JS_KEY=test-amap-key\n')
  const loaded = loadFrontendMapEnv({ env: cleanEnv(), deployRoot: root })
  assert.equal(loaded.file, join(root, 'secrets', 'deploy.env'))
  assert.equal(loaded.filePresent, true)
  assert.deepEqual(loaded.values, { VITE_AMAP_JS_KEY: 'test-amap-key' })

  const custom = writePrivateFile(join(root, 'custom.env'), 'AMAP_WEB_JS_KEY=file-key\n')
  const overridden = loadFrontendMapEnv({
    env: cleanEnv({ RACEPRO_DEPLOY_ENV_FILE: custom, AMAP_WEB_JS_KEY: 'env-key' }),
    deployRoot: root,
  })
  assert.equal(overridden.file, custom)
  assert.deepEqual(overridden.values, { VITE_AMAP_JS_KEY: 'env-key' })
  assert.equal(resolveDeployEnvFile({ env: { RACEPRO_DEPLOY_ROOT: '/srv/racepro' } }), '/srv/racepro/secrets/deploy.env')
})

test('buildFrontendBuildEnv injects only mapped VITE_* and never leaves raw names behind', (t) => {
  const dir = tempDir(t)
  const missing = join(dir, 'missing.env')
  const configured = buildFrontendBuildEnv({
    env: cleanEnv({
      PATH: '/usr/bin',
      AMAP_WEB_JS_KEY: FAKE_KEY,
      AMAP_WEB_SECURITY_JS_CODE: FAKE_SECURITY,
      VITE_TRACK_MAP_PROVIDER: 'amap',
    }),
    file: missing,
  })
  assert.deepEqual(configured.values, {
    VITE_AMAP_JS_KEY: FAKE_KEY,
    VITE_AMAP_SECURITY_JS_CODE: FAKE_SECURITY,
    VITE_TRACK_MAP_PROVIDER: 'amap',
  })
  assert.equal(configured.env.VITE_AMAP_JS_KEY, FAKE_KEY)
  assert.equal(configured.env.VITE_AMAP_SECURITY_JS_CODE, FAKE_SECURITY)
  assert.equal(configured.env.VITE_TRACK_MAP_PROVIDER, 'amap')
  assert.equal(configured.env.PATH, '/usr/bin')
  for (const key of ['AMAP_WEB_JS_KEY', 'AMAP_WEB_SECURITY_JS_CODE']) {
    assert.equal(key in configured.env, false)
  }

  const unconfiguredBase = cleanEnv({ PATH: '/usr/bin' })
  const unconfigured = buildFrontendBuildEnv({ env: unconfiguredBase, file: missing })
  assert.deepEqual(unconfigured.values, {})
  assert.deepEqual(
    Object.keys(unconfigured.env).filter(key => DEPLOY_ENV_KEYS.includes(key) || FRONTEND_MAP_ENV_KEYS.includes(key)),
    [],
  )
  assert.equal('VITE_AMAP_JS_KEY' in unconfigured.env, false)
  assert.equal('VITE_AMAP_SECURITY_JS_CODE' in unconfigured.env, false)
  assert.equal('VITE_TRACK_MAP_PROVIDER' in unconfigured.env, false)
  // The caller's env object is not mutated.
  assert.equal('AMAP_WEB_JS_KEY' in unconfiguredBase, false)

  const ambient = buildFrontendBuildEnv({
    env: { ...unconfiguredBase, AMAP_SERVER_KEY: 'test-unrelated-ambient' },
    file: missing,
  })
  assert.deepEqual(ambient.values, {})
  assert.equal(ambient.env.AMAP_SERVER_KEY, 'test-unrelated-ambient')
  assert.equal(FRONTEND_MAP_ENV_KEYS.some(key => key in ambient.env), false)

  const stripped = stripFrontendMapEnv({
    PATH: '/usr/bin',
    AMAP_WEB_JS_KEY: 'raw',
    VITE_AMAP_JS_KEY: 'stale',
    VITE_TRACK_MAP_PROVIDER: 'svg',
  })
  assert.deepEqual(stripped, { PATH: '/usr/bin' })
  const applied = applyFrontendMapEnv({ PATH: '/usr/bin', VITE_AMAP_JS_KEY: 'stale', AMAP_WEB_JS_KEY: 'raw' }, {})
  assert.deepEqual(applied, { PATH: '/usr/bin' })
})

test('summaries list names only and redactSecrets masks configured values', () => {
  const values = { VITE_AMAP_JS_KEY: FAKE_KEY, VITE_AMAP_SECURITY_JS_CODE: FAKE_SECURITY }
  const summary = formatFrontendMapEnvSummary(values)
  assert.match(summary, /VITE_AMAP_JS_KEY/)
  assert.match(summary, /VITE_AMAP_SECURITY_JS_CODE/)
  assert.doesNotMatch(summary, new RegExp(FAKE_KEY))
  assert.doesNotMatch(summary, new RegExp(FAKE_SECURITY))
  assert.match(formatFrontendMapEnvSummary({}), /SVG track preview fallback/)
  assert.match(formatFrontendMapEnvSummary({ VITE_TRACK_MAP_PROVIDER: 'svg' }), /still falls back to SVG/)
  assert.equal(
    redactSecrets(`failed with ${FAKE_KEY} and ${FAKE_SECURITY}`, [FAKE_KEY, FAKE_SECURITY]),
    'failed with *** and ***',
  )
  assert.equal(redactSecrets('short abc stays', ['ab']), 'short abc stays')
})

test('deploy-env CLI write-vite-env writes private mapped env and never prints values', (t) => {
  const dir = tempDir(t)
  const deployFile = writePrivateFile(join(dir, 'deploy.env'), [
    `AMAP_WEB_JS_KEY=${FAKE_KEY}`,
    `AMAP_WEB_SECURITY_JS_CODE=${FAKE_SECURITY}`,
    'VITE_TRACK_MAP_PROVIDER=amap',
  ].join('\n') + '\n')
  const overrideFile = writePrivateFile(join(dir, 'override.env'), `AMAP_WEB_JS_KEY=override-key\n`)
  const out = join(dir, 'private', 'frontend-build.env')
  const result = runModuleCli(t, ['write-vite-env', '--file', deployFile, '--override', overrideFile, '--out', out])
  assert.equal(result.status, 0, result.stderr)
  assert.doesNotMatch(result.stdout + result.stderr, new RegExp(`${FAKE_KEY}|${FAKE_SECURITY}|override-key`))
  assert.match(result.stdout, /configured \[VITE_AMAP_JS_KEY, VITE_AMAP_SECURITY_JS_CODE, VITE_TRACK_MAP_PROVIDER\]/)
  assert.equal(readFileSync(out, 'utf8'), [
    'VITE_AMAP_JS_KEY=override-key',
    `VITE_AMAP_SECURITY_JS_CODE=${FAKE_SECURITY}`,
    'VITE_TRACK_MAP_PROVIDER=amap',
  ].join('\n') + '\n')
  assert.equal(statSync(out).mode & 0o777, 0o600)

  // Canonical name wins over a legacy override, even across files.
  const canonicalFile = writePrivateFile(join(dir, 'canonical.env'), `AMAP_WEB_JS_KEY=canonical-key\n`)
  const legacyOverride = writePrivateFile(join(dir, 'legacy.env'), 'VITE_AMAP_JS_KEY=legacy-key\n')
  const out2 = join(dir, 'out2.env')
  const second = runModuleCli(t, ['write-vite-env', '--file', canonicalFile, '--override', legacyOverride, '--out', out2])
  assert.equal(second.status, 0, second.stderr)
  assert.equal(readFileSync(out2, 'utf8'), 'VITE_AMAP_JS_KEY=canonical-key\n')

  // No configured values -> empty private file, no VITE_AMAP_* lines.
  const out3 = join(dir, 'out3.env')
  const empty = runModuleCli(t, [
    'write-vite-env',
    '--file', join(dir, 'missing.env'),
    '--override', writePrivateFile(join(dir, 'empty.env'), '# empty\n'),
    '--out', out3,
  ])
  assert.equal(empty.status, 0, empty.stderr)
  assert.equal(readFileSync(out3, 'utf8'), '')
  assert.equal(statSync(out3).mode & 0o777, 0o600)
  assert.match(empty.stdout, /not configured/)
})

test('deploy-env CLI check and verify-dist fail closed without leaking values', (t) => {
  const dir = tempDir(t)
  const deployFile = writePrivateFile(join(dir, 'deploy.env'), `AMAP_WEB_JS_KEY=${FAKE_KEY}\nAMAP_WEB_SECURITY_JS_CODE=${FAKE_SECURITY}\n`)
  const looseFile = join(dir, 'loose.env')
  writeFileSync(looseFile, `AMAP_WEB_JS_KEY=${FAKE_KEY}\n`)
  chmodSync(looseFile, 0o640)

  const check = runModuleCli(t, ['check', '--file', deployFile])
  assert.equal(check.status, 0, check.stderr)
  assert.match(check.stdout, /Deploy env file: .* \(present\)/)
  assert.match(check.stdout, /VITE_AMAP_JS_KEY, VITE_AMAP_SECURITY_JS_CODE/)
  assert.doesNotMatch(check.stdout + check.stderr, new RegExp(`${FAKE_KEY}|${FAKE_SECURITY}`))

  const insecure = runModuleCli(t, ['check', '--file', looseFile])
  assert.equal(insecure.status, 1)
  assert.match(insecure.stderr, /chmod 600/)
  assert.doesNotMatch(insecure.stdout + insecure.stderr, new RegExp(FAKE_KEY))

  const buildDir = join(dir, 'build')
  mkdirSync(join(buildDir, 'frontend', 'dist', 'assets'), { recursive: true })
  writeFileSync(join(buildDir, 'frontend', 'dist', 'assets', 'index-abc.js'),
    `const key="${FAKE_KEY}";const code="${FAKE_SECURITY}";`)
  const ok = runModuleCli(t, ['verify-dist', '--dir', buildDir, '--file', deployFile])
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(ok.stdout, /verification: OK/)
  assert.match(ok.stdout, /VITE_AMAP_JS_KEY: injected in frontend\/dist\/assets\/index-abc\.js/)
  assert.doesNotMatch(ok.stdout + ok.stderr, new RegExp(`${FAKE_KEY}|${FAKE_SECURITY}`))

  writeFileSync(join(buildDir, 'frontend', 'dist', 'leak.json'), `{"key":"${FAKE_KEY}"}`)
  const leaked = runModuleCli(t, ['verify-dist', '--dir', buildDir, '--file', deployFile])
  assert.equal(leaked.status, 1)
  assert.match(leaked.stdout, /FAILED/)
  assert.match(leaked.stdout, /unexpected build file\(s\): frontend\/dist\/leak\.json/)
  assert.doesNotMatch(leaked.stdout + leaked.stderr, new RegExp(`${FAKE_KEY}|${FAKE_SECURITY}`))
})

test('verifyFrontendMapBuild handles missing injection and unconfigured builds', (t) => {
  const dir = tempDir(t)
  const dist = join(dir, 'dist')
  mkdirSync(join(dist, 'assets'), { recursive: true })
  writeFileSync(join(dist, 'assets', 'index.js'), 'console.log("static")')
  const missing = verifyFrontendMapBuild({ dir: dist, values: { VITE_AMAP_JS_KEY: FAKE_KEY } })
  assert.equal(missing.ok, false)
  assert.match(missing.summary, /missing from JavaScript assets/)
  assert.doesNotMatch(missing.summary, new RegExp(FAKE_KEY))

  const unconfigured = verifyFrontendMapBuild({ dir: dist, values: {} })
  assert.equal(unconfigured.ok, true)
  assert.equal(unconfigured.configured, false)
  assert.match(unconfigured.summary, /SVG track preview fallback/)
  assert.equal(verifyFrontendMapBuild({ dir: join(dir, 'absent'), values: { VITE_AMAP_JS_KEY: FAKE_KEY } }).ok, false)
})

test('stage.mjs and deploy.sh wire shared map env mapping, verification and redaction', () => {
  const stage = readFileSync(stageMjs, 'utf8')
  assert.match(stage, /loadFrontendMapEnv/)
  assert.match(stage, /applyFrontendMapEnv\(process\.env, mapEnv\.values\)/)
  assert.match(stage, /env:\s*viteEnv/)
  assert.match(stage, /verifyFrontendMapBuild/)
  const deploy = readFileSync(deploySh, 'utf8')
  assert.match(deploy, /scripts\/deploy-env\.mjs" write-vite-env/)
  assert.match(deploy, /scripts\/deploy-env\.mjs" verify-dist/)
  assert.match(deploy, /secrets\/deploy\.env/)
  assert.match(deploy, /deploy-override\.env/)
})

test('deploy.sh dry-run never prints configured map values and uses shared env helper', () => {
  const result = spawnSync('bash', [deploySh, '--dry-run'], {
    cwd: repo,
    encoding: 'utf8',
    env: cleanEnv({
      AMAP_WEB_JS_KEY: FAKE_KEY,
      AMAP_WEB_SECURITY_JS_CODE: FAKE_SECURITY,
      VITE_TRACK_MAP_PROVIDER: 'amap',
    }),
  })
  assert.equal(result.status, 0, result.stderr)
  const output = result.stdout + result.stderr
  assert.doesNotMatch(output, new RegExp(`${FAKE_KEY}|${FAKE_SECURITY}`))
  assert.match(result.stdout, /scripts\/deploy-env\.mjs" write-vite-env/)
  assert.match(result.stdout, /scripts\/deploy-env\.mjs" verify-dist/)
  assert.match(result.stdout, /secrets\/deploy\.env/)
  assert.match(result.stdout, /deploy-override\.env/)
  assert.match(result.stdout, /rm -f "\$SRC\/frontend\/\.env\.local"/)
  assert.match(result.stdout, /unset VITE_AMAP_JS_KEY VITE_AMAP_SECURITY_JS_CODE VITE_TRACK_MAP_PROVIDER/)
  const script = readFileSync(deploySh, 'utf8')
  assert.doesNotMatch(script, /set -x/)
  assert.equal(spawnSync('bash', ['-n', deploySh], { encoding: 'utf8' }).status, 0)
})

test('deploy.sh forwards local map env over SSH stdin without tar, argv, script or stdout leaks', (t) => {
  const dir = tempDir(t, 'racepro-deploy-sh-')
  const bin = join(dir, 'bin')
  const capture = join(dir, 'capture')
  mkdirSync(bin)
  mkdirSync(capture)
  const ssh = join(bin, 'ssh')
  writeFileSync(ssh, `#!/usr/bin/env bash
set -euo pipefail
count_file="$SSH_CAPTURE_DIR/count"
n=1
if [[ -f "$count_file" ]]; then n=$(( $(cat "$count_file") + 1 )); fi
printf '%s' "$n" > "$count_file"
printf '%s\n' "$@" > "$SSH_CAPTURE_DIR/args-$n.txt"
cat > "$SSH_CAPTURE_DIR/stdin-$n.bin"
if [[ "$*" == *RACEPRO_META_BEGIN* ]]; then
  printf 'RACEPRO_META_BEGIN\n\nRACEPRO_META_SEPARATOR\n\nRACEPRO_META_END\n'
fi
exit 0
`)
  chmodSync(ssh, 0o755)
  // Build unique values at runtime so the repository/test source itself never contains them.
  const forwardedKey = ['env-only', String(process.pid), String(Date.now()), 'key'].join('-')
  const forwardedSecurity = ['env-only', String(process.pid), String(Date.now()), 'security'].join('-')
  const result = spawnSync('bash', [deploySh], {
    cwd: repo,
    encoding: 'utf8',
    env: cleanEnv({
      SSH_CAPTURE_DIR: capture,
      PATH: `${bin}:${process.env.PATH}`,
      AMAP_WEB_JS_KEY: forwardedKey,
      AMAP_WEB_SECURITY_JS_CODE: forwardedSecurity,
      VITE_TRACK_MAP_PROVIDER: 'amap',
    }),
  })
  assert.equal(result.status, 0, result.stderr)
  assert.ok(!result.stdout.includes(forwardedKey) && !result.stderr.includes(forwardedKey))
  assert.ok(!result.stdout.includes(forwardedSecurity) && !result.stderr.includes(forwardedSecurity))

  // 1) remote release metadata read (empty history/last-release), 2) source tar upload, 3) restricted override upload, 4) remote script on stdin.
  const uploadArchive = readFileSync(join(capture, 'stdin-2.bin'))
  const archivePath = join(dir, 'uploaded.tar.gz')
  writeFileSync(archivePath, uploadArchive)
  const listing = spawnSync('tar', ['-tzf', archivePath], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  assert.equal(listing.status, 0, listing.stderr)
  const members = listing.stdout.split(/\r?\n/).filter(Boolean)
  assert.equal(members.some(member => /(^|\/)\.env\.local$/.test(member)), false)
  const archiveText = spawnSync('tar', ['-xOzf', archivePath], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  assert.equal(archiveText.status, 0, archiveText.stderr)
  assert.equal(archiveText.stdout.includes(forwardedKey), false, 'source tar must not contain forwarded key')
  assert.equal(archiveText.stdout.includes(forwardedSecurity), false, 'source tar must not contain forwarded security code')

  const override = readFileSync(join(capture, 'stdin-3.bin'), 'utf8')
  assert.match(override, new RegExp(`^AMAP_WEB_JS_KEY=${forwardedKey}$`, 'm'))
  assert.match(override, new RegExp(`^AMAP_WEB_SECURITY_JS_CODE=${forwardedSecurity}$`, 'm'))
  assert.match(override, /^VITE_TRACK_MAP_PROVIDER=amap$/m)

  const remoteScript = readFileSync(join(capture, 'stdin-4.bin'), 'utf8')
  assert.match(remoteScript, /write-vite-env/)
  assert.equal(remoteScript.includes(forwardedKey), false, 'remote script must not contain forwarded key')
  assert.equal(remoteScript.includes(forwardedSecurity), false, 'remote script must not contain forwarded security code')

  for (const file of readdirSync(capture).filter(name => name.startsWith('args-'))) {
    const args = readFileSync(join(capture, file), 'utf8')
    assert.equal(args.includes(forwardedKey), false, 'ssh argv must not contain key')
    assert.equal(args.includes(forwardedSecurity), false, 'ssh argv must not contain security code')
  }
})

test('stage-style Vite build injects mapped map env only when configured', {
  skip: existsSync(viteBin) ? false : 'frontend dependencies are not installed',
}, (t) => {
  const dir = tempDir(t, 'racepro-map-vite-')
  const ui = join(dir, 'frontend')
  mkdirSync(ui)
  for (const entry of ['index.html', 'package.json', 'vite.config.js', 'src', 'admin']) {
    cpSync(join(frontendDir, entry), join(ui, entry), { recursive: true })
  }
  // 仓库根 shared/ 是 frontend 源码的共享依赖（构建期由 Vite 解析）。
  cpSync(join(repo, 'shared'), join(dir, 'shared'), { recursive: true })
  try {
    symlinkSync(join(frontendDir, 'node_modules'), join(ui, 'node_modules'), 'dir')
  } catch (error) {
    t.skip(`cannot link frontend node_modules: ${error.message}`)
    return
  }
  const missingFile = join(dir, 'missing.env')
  const configured = buildFrontendBuildEnv({
    env: cleanEnv({
      AMAP_WEB_JS_KEY: FAKE_KEY,
      AMAP_WEB_SECURITY_JS_CODE: FAKE_SECURITY,
    }),
    file: missingFile,
  })
  assert.equal(configured.env.AMAP_WEB_JS_KEY, undefined)
  assert.equal(configured.env.VITE_AMAP_JS_KEY, FAKE_KEY)

  const build = (outDir, env) => {
    const result = spawnSync(process.execPath, [
      viteBin, 'build', '--mode', 'production', '--configLoader', 'runner',
      '--outDir', outDir, '--emptyOutDir',
    ], { cwd: ui, env, encoding: 'utf8' })
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
  }
  const readAssets = (outDir) => readdirSync(join(outDir, 'assets'))
    .filter(name => name.endsWith('.js'))
    .map(name => readFileSync(join(outDir, 'assets', name), 'utf8'))
    .join('\n')

  const configuredOut = join(dir, 'dist-configured')
  build(configuredOut, configured.env)
  assert.ok(readAssets(configuredOut).includes(FAKE_KEY), 'configured key should be inlined in built assets')
  assert.ok(readAssets(configuredOut).includes(FAKE_SECURITY), 'configured security code should be inlined in built assets')
  const verification = verifyFrontendMapBuild({ dir: configuredOut, values: configured.values })
  assert.equal(verification.ok, true, verification.summary)
  assert.doesNotMatch(verification.summary + JSON.stringify(verification.findings), new RegExp(`${FAKE_KEY}|${FAKE_SECURITY}`))

  const unconfigured = buildFrontendBuildEnv({ env: cleanEnv(), file: missingFile })
  assert.equal('VITE_AMAP_JS_KEY' in unconfigured.env, false)
  assert.equal('VITE_AMAP_SECURITY_JS_CODE' in unconfigured.env, false)
  const defaultOut = join(dir, 'dist-default')
  build(defaultOut, unconfigured.env)
  const defaultAssets = readAssets(defaultOut)
  assert.equal(defaultAssets.includes(FAKE_KEY), false, 'unconfigured build must not inline a map key')
  assert.equal(defaultAssets.includes(FAKE_SECURITY), false, 'unconfigured build must not inline a security code')
  assert.equal(verifyFrontendMapBuild({ dir: defaultOut, values: unconfigured.values }).ok, true)
})

test('runCli reports usage errors without values', () => {
  const io = { output: '', error: '', stdout: { write: (text) => { io.output += text } }, stderr: { write: (text) => { io.error += text } } }
  assert.equal(runCli(['--help'], io), 0)
  assert.match(io.output, /write-vite-env/)
  assert.equal(runCli(['unknown'], io), 1)
  assert.match(io.error, /Unknown command/)
})
