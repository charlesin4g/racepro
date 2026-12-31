import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const repo = resolve(import.meta.dirname, '..')
const deploySh = join(repo, 'scripts', 'deploy.sh')
const generatorScript = join(repo, 'scripts', 'generate-releases.mjs')

function tempDir(t, prefix = 'racepro-deploy-releases-') {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function git(cwd, ...args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`)
  return result.stdout.trim()
}

function commit(cwd, message, { date = '2026-12-18T10:00:00+08:00', files = {} } = {}) {
  for (const [name, content] of Object.entries(files)) {
    const path = join(cwd, name)
    mkdirSync(resolve(path, '..'), { recursive: true })
    writeFileSync(path, content)
  }
  git(cwd, 'add', '-A')
  const result = spawnSync('git', ['commit', '-q', '--allow-empty', '-m', message], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_DATE: date,
      GIT_COMMITTER_DATE: date,
    },
  })
  if (result.status !== 0) throw new Error(`git commit failed: ${result.stderr}`)
  return git(cwd, 'rev-parse', 'HEAD')
}

function cleanEnv(extra = {}) {
  const env = { ...process.env }
  for (const key of Object.keys(env)) {
    if (/^(?:VITE_)?AMAP_/.test(key) || key === 'VITE_TRACK_MAP_PROVIDER' ||
        key === 'RACEPRO_DEPLOY_ENV_FILE' || key === 'RACEPRO_DEPLOY_ROOT' ||
        key === 'RACEPRO_LAST_RELEASE_JSON' || key === 'RACEPRO_RELEASE_HISTORY_JSON') {
      delete env[key]
    }
  }
  return { ...env, ...extra }
}

function installDeployScripts(workDir, { includeGenerator = true } = {}) {
  mkdirSync(join(workDir, 'scripts'), { recursive: true })
  copyFileSync(deploySh, join(workDir, 'scripts', 'deploy.sh'))
  chmodSync(join(workDir, 'scripts', 'deploy.sh'), 0o755)
  if (includeGenerator) {
    copyFileSync(generatorScript, join(workDir, 'scripts', 'generate-releases.mjs'))
  }
}

function writeFakeSsh(binDir) {
  const ssh = join(binDir, 'ssh')
  writeFileSync(ssh, `#!/usr/bin/env bash
set -euo pipefail
last=""
for arg in "$@"; do last="$arg"; done
if [[ "$last" == *RACEPRO_META_BEGIN* ]]; then
  if [[ "\${SSH_META_FAIL:-}" == "fail" ]]; then exit 255; fi
  if [[ "\${SSH_META_FAIL:-}" != "no-begin" ]]; then printf 'RACEPRO_META_BEGIN\\n'; fi
  if [[ -f "$SSH_REMOTE_DIR/release-history.json" ]]; then cat "$SSH_REMOTE_DIR/release-history.json"; fi
  printf '\\nRACEPRO_META_SEPARATOR\\n'
  if [[ -f "$SSH_REMOTE_DIR/last-release.json" ]]; then cat "$SSH_REMOTE_DIR/last-release.json"; fi
  if [[ "\${SSH_META_FAIL:-}" == "truncate" ]]; then exit 0; fi
  printf '\\nRACEPRO_META_END\\n'
  exit 0
fi
count_file="$SSH_CAPTURE_DIR/count"
n=1
if [[ -f "$count_file" ]]; then n=$(( $(cat "$count_file") + 1 )); fi
printf '%s' "$n" > "$count_file"
printf '%s\\n' "$@" > "$SSH_CAPTURE_DIR/args-$n.txt"
cat > "$SSH_CAPTURE_DIR/stdin-$n.bin"
exit 0
`)
  chmodSync(ssh, 0o755)
}

function resetCapture(captureDir) {
  rmSync(captureDir, { recursive: true, force: true })
  mkdirSync(captureDir, { recursive: true })
}

function runDeploy(workDir, { remoteDir, captureDir, binDir, date, extraEnv = {} }) {
  resetCapture(captureDir)
  const result = spawnSync('bash', [join(workDir, 'scripts', 'deploy.sh')], {
    cwd: workDir,
    encoding: 'utf8',
    env: cleanEnv({
      SSH_REMOTE_DIR: remoteDir,
      SSH_CAPTURE_DIR: captureDir,
      PATH: `${binDir}:${process.env.PATH}`,
      RACEPRO_RELEASE_DATE: date,
      ...extraEnv,
    }),
  })
  let remoteScript = ''
  let scriptCall = 0
  const count = existsSync(join(captureDir, 'count')) ? Number(readFileSync(join(captureDir, 'count'), 'utf8')) : 0
  for (let index = 1; index <= count; index += 1) {
    const args = readFileSync(join(captureDir, `args-${index}.txt`), 'utf8')
    if (args.split('\n').some((line) => line.trim() === 'bash -s')) {
      scriptCall = index
      remoteScript = readFileSync(join(captureDir, `stdin-${index}.bin`), 'utf8')
    }
  }
  return { result, remoteScript, scriptCall, sshCalls: count }
}

function extractHeader(script, name) {
  const match = script.match(new RegExp(`^${name}='([^']*)'$`, 'm'))
  assert.ok(match, `missing ${name} in remote script`)
  return match[1]
}

function decodeReleases(script) {
  const encoded = extractHeader(script, 'RELEASES_JSON_B64')
  assert.ok(encoded.length > 0, 'RELEASES_JSON_B64 must be embedded')
  return JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'))
}

function decodeHistory(script) {
  const encoded = extractHeader(script, 'RELEASE_HISTORY_JSON_B64')
  assert.ok(encoded.length > 0, 'RELEASE_HISTORY_JSON_B64 must be embedded')
  return {
    encoded,
    text: Buffer.from(encoded, 'base64').toString('utf8'),
    doc: JSON.parse(Buffer.from(encoded, 'base64').toString('utf8')),
  }
}

function applySimulatedRemote(remoteDir, script, { version, sha }) {
  const history = decodeHistory(script)
  writeFileSync(join(remoteDir, 'release-history.json'), history.text)
  writeFileSync(join(remoteDir, 'last-release.json'), `${JSON.stringify({
    version,
    sha,
    image: `racepro:${version}`,
    imageId: 'sha256:test',
    deployedAt: '2027-01-01T00:00:00Z',
  })}\n`)
}

function createScenario(t) {
  const dir = tempDir(t)
  const bare = join(dir, 'origin.git')
  const upstream = join(dir, 'upstream')
  const work = join(dir, 'work')
  const bin = join(dir, 'bin')
  const capture = join(dir, 'capture')
  const remote = join(dir, 'remote')
  mkdirSync(bare)
  mkdirSync(bin)
  mkdirSync(capture)
  mkdirSync(remote)
  git(bare, 'init', '--bare', '-b', 'main')
  git(dir, 'clone', '-q', bare, upstream)
  git(upstream, 'config', 'user.name', 'Testing')
  git(upstream, 'config', 'user.email', 'test@example.org')
  const statusJson = JSON.stringify({
    open: { label: '报名中' }, soon: { label: '即将开放' },
    closed: { label: '已截止' }, full: { label: '名额已满' },
  })
  commit(upstream, 'chore: initial project files', {
    date: '2026-12-16T09:00:00+08:00',
    files: { '.gitignore': '.env.local\n', 'backend/status.json': statusJson },
  })
  commit(upstream, 'feat(api): bootstrap feature', { date: '2026-12-16T10:00:00+08:00' })
  commit(upstream, 'chore: add VERSION', {
    date: '2026-12-16T11:00:00+08:00',
    files: { VERSION: '0.1.11\n' },
  })
  commit(upstream, 'feat(frontend): race search', { date: '2026-12-17T10:00:00+08:00' })
  const c5 = commit(upstream, 'chore(release): 0.1.12', {
    date: '2026-12-20T10:00:00+08:00',
    files: { VERSION: '0.1.12\n' },
  })
  git(upstream, 'push', '-q', '-u', 'origin', 'main')
  git(dir, 'clone', '-q', bare, work)
  installDeployScripts(work)
  writeFakeSsh(bin)
  writeFileSync(join(remote, 'last-release.json'), `${JSON.stringify({
    version: `v0.1.12-20261220-${c5.slice(0, 4)}`,
    sha: c5,
    image: `racepro:v0.1.12-20261220-${c5.slice(0, 4)}`,
    imageId: 'sha256:previous',
    deployedAt: '2026-12-20T02:00:00Z',
  })}\n`)
  const c4 = git(upstream, 'rev-parse', `${c5}^`)
  return { dir, bare, upstream, work, bin, capture, remote, c4, c5 }
}

test('deploy.sh publishes generated release notes and persists history across releases', (t) => {
  const scenario = createScenario(t)
  const { upstream, work, bin, capture, remote } = scenario

  // Release 1: one feat since the previous release bumps 0.1.12 to 0.1.13.
  commit(upstream, 'feat(frontend): release timeline page', { date: '2026-12-29T10:00:00+08:00' })
  commit(upstream, 'fix(deploy): internal deploy tweak', { date: '2026-12-29T11:00:00+08:00' })
  const c8 = commit(upstream, 'fix(frontend): timeline date order', { date: '2026-12-30T10:00:00+08:00' })
  git(upstream, 'push', '-q', 'origin', 'main')

  const first = runDeploy(work, { remoteDir: remote, captureDir: capture, binDir: bin, date: '20261231' })
  assert.equal(first.result.status, 0, `${first.result.stderr}\n${first.result.stdout}`)
  const firstVersion = `v0.1.13-20261231-${c8.slice(0, 4)}`
  assert.equal(extractHeader(first.remoteScript, 'RELEASE_VERSION'), firstVersion)
  assert.equal(extractHeader(first.remoteScript, 'SOURCE_SHA'), c8)
  const firstReleases = decodeReleases(first.remoteScript)
  assert.deepEqual(firstReleases.releases.map((release) => release.version), ['0.1.13', '0.1.12', '0.1.11'])
  assert.deepEqual(firstReleases.releases[0], {
    version: '0.1.13',
    date: '2026-12-31',
    items: [
      { type: 'feat', text: 'release timeline page' },
      { type: 'fix', text: 'timeline date order' },
    ],
  })
  assert.deepEqual(firstReleases.releases.find((release) => release.version === '0.1.12').items, [
    { type: 'feat', text: 'race search' },
  ])
  assert.deepEqual(firstReleases.releases.find((release) => release.version === '0.1.11').items, [
    { type: 'feat', text: 'bootstrap feature' },
  ])
  assert.match(
    extractHeader(first.remoteScript, 'RELEASE_NOTES_NOTE'),
    /^base=0\.1\.13 date=2026-12-31 newItems=2 entryItems=2 releases=3 records=1 record=added$/,
  )

  const firstHistory = decodeHistory(first.remoteScript)
  assert.equal(firstHistory.doc.releases.length, 1)
  assert.equal(firstHistory.doc.releases[0].version, firstVersion)
  assert.equal(firstHistory.doc.releases[0].baseVersion, '0.1.13')
  assert.equal(firstHistory.doc.releases[0].fromSha, scenario.c5)
  assert.equal(firstHistory.doc.releases[0].sha, c8)

  // The remote build tree is still a git archive; generated data is injected
  // into SRC before staging and history is written only after acceptance.
  const injectIndex = first.remoteScript.indexOf('Release notes data injected')
  const stageIndex = first.remoteScript.indexOf('stage.mjs')
  assert.ok(injectIndex > 0 && stageIndex > injectIndex, 'releases.json must be injected before staging')
  const acceptanceIndex = first.remoteScript.indexOf('Online acceptance checks passed')
  const historyIndex = first.remoteScript.indexOf('Release history recorded')
  const lastReleaseIndex = first.remoteScript.indexOf('Release metadata recorded')
  assert.ok(acceptanceIndex < historyIndex && historyIndex < lastReleaseIndex,
    'release history must be persisted after acceptance and before last-release.json')
  assert.match(first.remoteScript, /log "Release notes: \$RELEASE_NOTES_NOTE"/)

  applySimulatedRemote(remote, first.remoteScript, { version: firstVersion, sha: c8 })

  // Release 2: a same-day daily build with no feat keeps base 0.1.13 and
  // merges into the existing entry, keeping the first release date.
  const c9 = commit(upstream, 'fix(frontend): timeline polish', { date: '2026-12-31T10:00:00+08:00' })
  git(upstream, 'push', '-q', 'origin', 'main')

  const second = runDeploy(work, { remoteDir: remote, captureDir: capture, binDir: bin, date: '20270101' })
  assert.equal(second.result.status, 0, `${second.result.stderr}\n${second.result.stdout}`)
  const secondVersion = `v0.1.13-20270101-${c9.slice(0, 4)}`
  assert.equal(extractHeader(second.remoteScript, 'RELEASE_VERSION'), secondVersion)
  const secondReleases = decodeReleases(second.remoteScript)
  assert.deepEqual(secondReleases.releases.map((release) => release.version), ['0.1.13', '0.1.12', '0.1.11'])
  assert.deepEqual(secondReleases.releases[0], {
    version: '0.1.13',
    date: '2026-12-31',
    items: [
      { type: 'feat', text: 'release timeline page' },
      { type: 'fix', text: 'timeline date order' },
      { type: 'fix', text: 'timeline polish' },
    ],
  })
  const secondHistory = decodeHistory(second.remoteScript)
  assert.equal(secondHistory.doc.releases.length, 2)
  assert.deepEqual(secondHistory.doc.releases[0], firstHistory.doc.releases[0])
  assert.equal(secondHistory.doc.releases[1].fromSha, c8)
  assert.equal(secondHistory.doc.releases[1].sha, c9)
  assert.match(
    extractHeader(second.remoteScript, 'RELEASE_NOTES_NOTE'),
    /^base=0\.1\.13 date=2026-12-31 newItems=1 entryItems=3 releases=3 records=2 record=added$/,
  )

  applySimulatedRemote(remote, second.remoteScript, { version: secondVersion, sha: c9 })

  // Release 3 from a brand-new clone: two feats bump 0.1.13 to 0.1.15
  // (skipping 0.1.14); the remotely persisted history keeps older entries.
  const freshWork = join(scenario.dir, 'work-fresh')
  git(scenario.dir, 'clone', '-q', scenario.bare, freshWork)
  installDeployScripts(freshWork)
  commit(upstream, 'feat(backend): release notes api', { date: '2027-01-01T10:00:00+08:00' })
  const c11 = commit(upstream, 'feat(frontend): timeline filters', { date: '2027-01-01T11:00:00+08:00' })
  git(upstream, 'push', '-q', 'origin', 'main')

  const third = runDeploy(freshWork, { remoteDir: remote, captureDir: capture, binDir: bin, date: '20270102' })
  assert.equal(third.result.status, 0, `${third.result.stderr}\n${third.result.stdout}`)
  const thirdVersion = `v0.1.15-20270102-${c11.slice(0, 4)}`
  assert.equal(extractHeader(third.remoteScript, 'RELEASE_VERSION'), thirdVersion)
  const thirdReleases = decodeReleases(third.remoteScript)
  assert.deepEqual(thirdReleases.releases.map((release) => release.version), ['0.1.15', '0.1.13', '0.1.12', '0.1.11'])
  assert.equal(thirdReleases.releases.some((release) => release.version === '0.1.14'), false)
  assert.deepEqual(thirdReleases.releases[0], {
    version: '0.1.15',
    date: '2027-01-02',
    items: [
      { type: 'feat', text: 'release notes api' },
      { type: 'feat', text: 'timeline filters' },
    ],
  })
  assert.deepEqual(thirdReleases.releases[1], secondReleases.releases[0])
  const thirdHistory = decodeHistory(third.remoteScript)
  assert.equal(thirdHistory.doc.releases.length, 3)
  assert.deepEqual(thirdHistory.doc.releases.slice(0, 2), secondHistory.doc.releases)
  assert.equal(thirdHistory.doc.releases[2].fromSha, c9)
  assert.equal(thirdHistory.doc.releases[2].sha, c11)
})

test('deploy.sh aborts before touching the remote host when release note generation fails', (t) => {
  const scenario = createScenario(t)
  const { upstream, work, bin, capture, remote } = scenario
  commit(upstream, 'feat(frontend): release timeline page', { date: '2026-12-29T10:00:00+08:00' })
  git(upstream, 'push', '-q', 'origin', 'main')
  writeFileSync(join(remote, 'release-history.json'), '{broken json\n')

  const failed = runDeploy(work, { remoteDir: remote, captureDir: capture, binDir: bin, date: '20261231' })
  assert.notEqual(failed.result.status, 0)
  assert.match(failed.result.stderr, /Release notes generation failed/)
  assert.equal(failed.sshCalls, 0, 'no archive upload or remote script may run after generation fails')
  assert.equal(existsSync(join(capture, 'count')), false)
  assert.equal(readFileSync(join(remote, 'release-history.json'), 'utf8'), '{broken json\n')
  assert.match(readFileSync(join(remote, 'last-release.json'), 'utf8'), /v0\.1\.12-20261220-/)
})

test('deploy.sh dry-run previews release note generation without ssh or embedded data', (t) => {
  const scenario = createScenario(t)
  const { upstream, work, bin, capture, remote } = scenario
  const c6 = commit(upstream, 'feat(frontend): release timeline page', { date: '2026-12-29T10:00:00+08:00' })
  git(upstream, 'push', '-q', 'origin', 'main')
  git(work, 'fetch', '-q', 'origin', 'main')
  const lastRelease = JSON.stringify({
    version: `v0.1.12-20261220-${scenario.c5.slice(0, 4)}`,
    sha: scenario.c5,
  })

  resetCapture(capture)
  const result = spawnSync('bash', [join(work, 'scripts', 'deploy.sh'), '--dry-run'], {
    cwd: work,
    encoding: 'utf8',
    env: cleanEnv({
      SSH_REMOTE_DIR: remote,
      SSH_CAPTURE_DIR: capture,
      PATH: `${bin}:${process.env.PATH}`,
      RACEPRO_RELEASE_DATE: '20261231',
      RACEPRO_LAST_RELEASE_JSON: lastRelease,
    }),
  })
  assert.equal(result.status, 0, result.stderr)
  const expectedVersion = `v0.1.13-20261231-${c6.slice(0, 4)}`
  assert.equal(extractHeader(result.stdout, 'RELEASE_VERSION'), expectedVersion)
  assert.match(extractHeader(result.stdout, 'RELEASE_NOTES_NOTE'), /^dry-run preview: base=0\.1\.13 date=2026-12-31 /)
  assert.equal(extractHeader(result.stdout, 'RELEASES_JSON_B64'), '')
  assert.equal(extractHeader(result.stdout, 'RELEASE_HISTORY_JSON_B64'), '')
  assert.equal(existsSync(join(capture, 'count')), false, 'dry-run must not call ssh')
})

test('deploy.sh aborts without touching remote history when SSH metadata read fails', (t) => {
  const scenario = createScenario(t)
  const { upstream, work, bin, capture, remote, c5 } = scenario
  commit(upstream, 'feat(frontend): release timeline page', { date: '2026-12-29T10:00:00+08:00' })
  git(upstream, 'push', '-q', 'origin', 'main')

  const remoteHistory = `${JSON.stringify({
    schemaVersion: 1,
    releases: [
      {
        version: 'v0.1.20-20261230-bbbb',
        baseVersion: '0.1.20',
        date: '2026-12-30',
        sha: 'b'.repeat(40),
        fromSha: 'a'.repeat(40),
        items: [{ type: 'feat', text: 'second persisted feature' }],
      },
      {
        version: `v0.1.19-20261229-${c5.slice(0, 4)}`,
        baseVersion: '0.1.19',
        date: '2026-12-29',
        sha: 'a'.repeat(40),
        fromSha: c5,
        items: [{ type: 'feat', text: 'first persisted feature' }],
      },
    ],
  }, null, 2)}\n`
  writeFileSync(join(remote, 'release-history.json'), remoteHistory)
  const lastReleaseBefore = readFileSync(join(remote, 'last-release.json'))

  const failed = runDeploy(work, {
    remoteDir: remote,
    captureDir: capture,
    binDir: bin,
    date: '20261231',
    extraEnv: { SSH_META_FAIL: 'fail' },
  })
  assert.notEqual(failed.result.status, 0)
  assert.match(failed.result.stderr, /Failed to read remote release metadata/)
  assert.match(failed.result.stderr, /aborting deploy before any remote changes/)
  assert.equal(failed.sshCalls, 0, 'no archive upload or remote script may run when metadata read fails')
  assert.equal(existsSync(join(capture, 'count')), false)
  assert.equal(readFileSync(join(remote, 'release-history.json'), 'utf8'), remoteHistory)
  assert.deepEqual(readFileSync(join(remote, 'last-release.json')), lastReleaseBefore)

  const truncated = runDeploy(work, {
    remoteDir: remote,
    captureDir: capture,
    binDir: bin,
    date: '20261231',
    extraEnv: { SSH_META_FAIL: 'truncate' },
  })
  assert.notEqual(truncated.result.status, 0)
  assert.match(truncated.result.stderr, /Truncated remote release metadata response/)
  assert.equal(truncated.sshCalls, 0, 'a truncated metadata read must abort before any remote writes')
  assert.equal(existsSync(join(capture, 'count')), false)
  assert.equal(readFileSync(join(remote, 'release-history.json'), 'utf8'), remoteHistory)
  assert.deepEqual(readFileSync(join(remote, 'last-release.json')), lastReleaseBefore)

  const missingBegin = runDeploy(work, {
    remoteDir: remote,
    captureDir: capture,
    binDir: bin,
    date: '20261231',
    extraEnv: { SSH_META_FAIL: 'no-begin' },
  })
  assert.notEqual(missingBegin.result.status, 0)
  assert.match(missingBegin.result.stderr, /Malformed remote release metadata response \(missing begin marker\)/)
  assert.equal(missingBegin.sshCalls, 0, 'a response without begin marker must abort before any remote writes')
  assert.equal(existsSync(join(capture, 'count')), false)
  assert.equal(readFileSync(join(remote, 'release-history.json'), 'utf8'), remoteHistory)
  assert.deepEqual(readFileSync(join(remote, 'last-release.json')), lastReleaseBefore)
})

test('deploy.sh keeps remote release history when RACEPRO_LAST_RELEASE_JSON overrides last-release.json', (t) => {
  const scenario = createScenario(t)
  const { upstream, work, bin, capture, remote, c5 } = scenario
  const c6 = commit(upstream, 'feat(frontend): release after override', { date: '2026-12-29T10:00:00+08:00' })
  git(upstream, 'push', '-q', 'origin', 'main')
  const remoteHistory = `${JSON.stringify({
    schemaVersion: 1,
    releases: [
      {
        version: 'v0.1.13-20261230-aaaa',
        baseVersion: '0.1.13',
        date: '2026-12-30',
        sha: 'a'.repeat(40),
        fromSha: c5,
        items: [{ type: 'fix', text: 'remote history fix' }],
      },
    ],
  }, null, 2)}\n`
  writeFileSync(join(remote, 'release-history.json'), remoteHistory)
  const override = JSON.stringify({
    version: `v0.1.12-20261220-${c5.slice(0, 4)}`,
    sha: c5,
  })

  // Real deploys must still read the remote history even when last-release is
  // overridden locally; a failed read aborts instead of overwriting history.
  const failed = runDeploy(work, {
    remoteDir: remote,
    captureDir: capture,
    binDir: bin,
    date: '20261231',
    extraEnv: { RACEPRO_LAST_RELEASE_JSON: override, SSH_META_FAIL: 'fail' },
  })
  assert.notEqual(failed.result.status, 0)
  assert.match(failed.result.stderr, /Failed to read remote release metadata/)
  assert.match(failed.result.stderr, /aborting deploy before any remote changes/)
  assert.equal(failed.sshCalls, 0, 'no archive upload or remote script may run when metadata read fails')
  assert.equal(existsSync(join(capture, 'count')), false)
  assert.equal(readFileSync(join(remote, 'release-history.json'), 'utf8'), remoteHistory)

  const deployed = runDeploy(work, {
    remoteDir: remote,
    captureDir: capture,
    binDir: bin,
    date: '20261231',
    extraEnv: { RACEPRO_LAST_RELEASE_JSON: override },
  })
  assert.equal(deployed.result.status, 0, `${deployed.result.stderr}\n${deployed.result.stdout}`)
  const expectedVersion = `v0.1.13-20261231-${c6.slice(0, 4)}`
  assert.equal(extractHeader(deployed.remoteScript, 'RELEASE_VERSION'), expectedVersion)
  assert.match(
    extractHeader(deployed.remoteScript, 'VERSION_NOTE'),
    /bump: 1 feat commit\(s\) since [0-9a-f]{7}/,
  )
  const history = decodeHistory(deployed.remoteScript)
  assert.equal(history.doc.releases.length, 2)
  assert.equal(history.doc.releases[0].version, 'v0.1.13-20261230-aaaa')
  assert.equal(history.doc.releases[1].version, expectedVersion)
  const releases = decodeReleases(deployed.remoteScript)
  const entry = releases.releases.find((release) => release.version === '0.1.13')
  assert.equal(entry.date, '2026-12-30')
  assert.deepEqual(entry.items, [
    { type: 'fix', text: 'remote history fix' },
    { type: 'feat', text: 'release after override' },
  ])
})

test('deploy.sh keeps historical VERSION anchors when the previous release precedes them', (t) => {
  const scenario = createScenario(t)
  const { upstream, work, bin, capture, remote, c4, c5 } = scenario
  // The previous release record points before the latest VERSION anchor (0.1.12).
  writeFileSync(join(remote, 'last-release.json'), `${JSON.stringify({
    version: `v0.1.12-20261220-${c4.slice(0, 4)}`,
    sha: c4,
    image: `racepro:v0.1.12-20261220-${c4.slice(0, 4)}`,
    imageId: 'sha256:previous',
    deployedAt: '2026-12-20T02:00:00Z',
  })}\n`)

  const c6 = commit(upstream, 'feat(frontend): deploy first feature', { date: '2026-12-29T10:00:00+08:00' })
  git(upstream, 'push', '-q', 'origin', 'main')

  const first = runDeploy(work, { remoteDir: remote, captureDir: capture, binDir: bin, date: '20261231' })
  assert.equal(first.result.status, 0, `${first.result.stderr}\n${first.result.stdout}`)
  const firstVersion = `v0.1.13-20261231-${c6.slice(0, 4)}`
  assert.equal(extractHeader(first.remoteScript, 'RELEASE_VERSION'), firstVersion)
  const firstReleases = decodeReleases(first.remoteScript)
  assert.deepEqual(firstReleases.releases.map((release) => release.version), ['0.1.13', '0.1.12', '0.1.11'])
  assert.deepEqual(firstReleases.releases.find((release) => release.version === '0.1.13'), {
    version: '0.1.13',
    date: '2026-12-31',
    items: [{ type: 'feat', text: 'deploy first feature' }],
  })
  assert.deepEqual(firstReleases.releases.find((release) => release.version === '0.1.12').items, [
    { type: 'feat', text: 'race search' },
  ])
  const firstHistory = decodeHistory(first.remoteScript)
  assert.equal(firstHistory.doc.releases.length, 1)
  assert.equal(firstHistory.doc.releases[0].fromSha, c4)
  assert.equal(firstHistory.doc.releases[0].sha, c6)
  applySimulatedRemote(remote, first.remoteScript, { version: firstVersion, sha: c6 })

  const c7 = commit(upstream, 'feat(backend): deploy second feature', { date: '2026-12-30T10:00:00+08:00' })
  git(upstream, 'push', '-q', 'origin', 'main')

  const second = runDeploy(work, { remoteDir: remote, captureDir: capture, binDir: bin, date: '20270101' })
  assert.equal(second.result.status, 0, `${second.result.stderr}\n${second.result.stdout}`)
  const secondVersion = `v0.1.14-20270101-${c7.slice(0, 4)}`
  assert.equal(extractHeader(second.remoteScript, 'RELEASE_VERSION'), secondVersion)
  const secondReleases = decodeReleases(second.remoteScript)
  assert.deepEqual(secondReleases.releases.map((release) => release.version), ['0.1.14', '0.1.13', '0.1.12', '0.1.11'])
  assert.deepEqual(secondReleases.releases.find((release) => release.version === '0.1.12'), {
    version: '0.1.12',
    date: '2026-12-20',
    items: [{ type: 'feat', text: 'race search' }],
  })
  assert.deepEqual(secondReleases.releases.find((release) => release.version === '0.1.13').items, [
    { type: 'feat', text: 'deploy first feature' },
  ])
  assert.deepEqual(secondReleases.releases.find((release) => release.version === '0.1.14').items, [
    { type: 'feat', text: 'deploy second feature' },
  ])
  assert.equal(secondReleases.releases.filter((release) => release.version === '0.1.12').length, 1)
  assert.equal(secondReleases.releases.flatMap((release) => release.items).filter((item) => item.text === 'race search').length, 1)
  const secondHistory = decodeHistory(second.remoteScript)
  assert.equal(secondHistory.doc.releases.length, 2)
  assert.equal(secondHistory.doc.releases[1].fromSha, c6)
  assert.equal(c5.length, 40)
})

test('deploy.sh dry-run previews release notes with only RACEPRO_RELEASE_HISTORY_JSON', (t) => {
  const scenario = createScenario(t)
  const { upstream, work, bin, capture, remote, c4, c5 } = scenario
  commit(upstream, 'feat(frontend): preview feature', { date: '2026-12-29T10:00:00+08:00' })
  git(upstream, 'push', '-q', 'origin', 'main')
  git(work, 'fetch', '-q', 'origin', 'main')
  const history = JSON.stringify({
    schemaVersion: 1,
    releases: [{
      version: `v0.1.13-20261220-${c5.slice(0, 4)}`,
      baseVersion: '0.1.13',
      date: '2026-12-20',
      sha: c5,
      fromSha: c4,
      items: [{ type: 'fix', text: 'previous persisted fix' }],
    }],
  })

  resetCapture(capture)
  const result = spawnSync('bash', [join(work, 'scripts', 'deploy.sh'), '--dry-run'], {
    cwd: work,
    encoding: 'utf8',
    env: cleanEnv({
      SSH_REMOTE_DIR: remote,
      SSH_CAPTURE_DIR: capture,
      PATH: `${bin}:${process.env.PATH}`,
      RACEPRO_RELEASE_DATE: '20261231',
      RACEPRO_RELEASE_HISTORY_JSON: history,
    }),
  })
  assert.equal(result.status, 0, result.stderr)
  assert.match(extractHeader(result.stdout, 'RELEASE_VERSION'), /^v0\.1\.12-20261231-/)
  assert.equal(
    extractHeader(result.stdout, 'RELEASE_NOTES_NOTE'),
    'dry-run preview: base=0.1.12 date=2026-12-20 newItems=1 entryItems=2 releases=3 records=2 record=added',
  )
  assert.equal(extractHeader(result.stdout, 'RELEASES_JSON_B64'), '')
  assert.equal(extractHeader(result.stdout, 'RELEASE_HISTORY_JSON_B64'), '')
  assert.equal(existsSync(join(capture, 'count')), false, 'dry-run must not call ssh')
})

test('deploy.sh keeps bundled releases.json when the generator script is absent', (t) => {
  const scenario = createScenario(t)
  const { upstream, dir, bare, bin, capture, remote } = scenario
  const target = join(dir, 'work-no-generator')
  git(dir, 'clone', '-q', bare, target)
  installDeployScripts(target, { includeGenerator: false })
  commit(upstream, 'feat(frontend): release timeline page', { date: '2026-12-29T10:00:00+08:00' })
  git(upstream, 'push', '-q', 'origin', 'main')

  const run = runDeploy(target, { remoteDir: remote, captureDir: capture, binDir: bin, date: '20261231' })
  assert.equal(run.result.status, 0, `${run.result.stderr}\n${run.result.stdout}`)
  assert.match(extractHeader(run.remoteScript, 'RELEASE_NOTES_NOTE'), /^skipped: scripts\/generate-releases\.mjs not found/)
  assert.equal(extractHeader(run.remoteScript, 'RELEASES_JSON_B64'), '')
  assert.equal(extractHeader(run.remoteScript, 'RELEASE_HISTORY_JSON_B64'), '')
})
