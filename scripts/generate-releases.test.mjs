import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

import {
  buildReleases,
  collectReleaseItems,
  compareBaseVersionDesc,
  formatDateUtc8,
  generateReleases,
  normalizeReleaseHistory,
  parseConventionalSubject,
  parseReleaseVersion,
  releaseItemFromSubject,
} from './generate-releases.mjs'

const script = resolve(import.meta.dirname, 'generate-releases.mjs')
const SHA_A = 'a'.repeat(40)
const SHA_B = 'b'.repeat(40)

function tempDir(t, prefix = 'racepro-releases-') {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function git(cwd, ...args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`)
  return result.stdout.trim()
}

function tempRepo(t) {
  const dir = tempDir(t, 'racepro-releases-repo-')
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.name', 'Testing')
  git(dir, 'config', 'user.email', 'test@example.org')
  return dir
}

function commit(dir, message, { date = '2026-01-01T10:00:00+08:00', files = {}, remove = [] } = {}) {
  for (const [name, content] of Object.entries(files)) {
    const path = join(dir, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
  }
  for (const name of remove) rmSync(join(dir, name), { force: true })
  git(dir, 'add', '-A')
  const result = spawnSync('git', ['commit', '-q', '--allow-empty', '-m', message], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_DATE: date,
      GIT_COMMITTER_DATE: date,
    },
  })
  if (result.status !== 0) throw new Error(`git commit failed: ${result.stderr}`)
  return git(dir, 'rev-parse', 'HEAD')
}

function cloneRepo(t, source) {
  const dir = tempDir(t, 'racepro-releases-clone-')
  git(dir, 'clone', '-q', source, '.')
  git(dir, 'config', 'user.name', 'Testing')
  git(dir, 'config', 'user.email', 'test@example.org')
  return dir
}

function runCli(args, options = {}) {
  return spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', ...options })
}

function summarize(releasesDoc) {
  return releasesDoc.releases.map((release) => ({
    version: release.version,
    date: release.date,
    items: release.items,
  }))
}

function releaseRecord({ version, sha, fromSha, items = [] }) {
  const parsed = parseReleaseVersion(version)
  return {
    schemaVersion: 1,
    releases: [
      {
        version: parsed.version,
        baseVersion: parsed.baseVersion,
        date: parsed.date,
        sha,
        fromSha,
        items,
      },
    ],
  }
}

test('historical versions are bounded by VERSION commits with UTC+8 dates and empty versions kept', (t) => {
  const repo = tempRepo(t)
  // First VERSION commit (0.1.11) covers everything from the repository root.
  commit(repo, 'feat: bootstrap server', { date: '2025-12-31T15:00:00Z' })
  commit(repo, 'chore: add VERSION', {
    date: '2025-12-31T16:30:00Z', // 2026-01-01 00:30 in UTC+8
    files: { VERSION: '0.1.11\n' },
  })
  commit(repo, 'feat(frontend): add race search', { date: '2026-01-03T10:00:00+08:00' })
  commit(repo, 'docs: write notes', { date: '2026-01-03T11:00:00+08:00' })
  commit(repo, 'fix(api)!: fix crash on empty payload', { date: '2026-01-04T10:00:00+08:00' })
  commit(repo, 'chore(release): prod-20260105', {
    date: '2026-01-05T15:00:00+08:00',
    files: { VERSION: '0.1.12\n' },
  })
  commit(repo, 'feat(deploy): internal ops only', { date: '2026-01-05T16:00:00+08:00' })
  commit(repo, 'fix: real user fix', { date: '2026-01-05T17:00:00+08:00' })
  commit(repo, 'chore(release): prod-20260106', {
    date: '2026-01-06T09:00:00+08:00',
    files: { VERSION: '0.1.13\n' },
  })
  commit(repo, 'feat: unreleased later feature', { date: '2026-01-07T09:00:00+08:00' })

  const generated = generateReleases({ repoDir: repo })
  assert.equal(generated.releasesDoc.schemaVersion, 1)
  assert.deepEqual(summarize(generated.releasesDoc), [
    {
      version: '0.1.13',
      date: '2026-01-06',
      items: [{ type: 'fix', text: 'real user fix' }],
    },
    {
      version: '0.1.12',
      date: '2026-01-05',
      items: [
        { type: 'feat', text: 'add race search' },
        { type: 'fix', text: 'fix crash on empty payload' },
      ],
    },
    {
      version: '0.1.11',
      date: '2026-01-01',
      items: [{ type: 'feat', text: 'bootstrap server' }],
    },
  ])
  assert.deepEqual(Object.keys(generated.releasesDoc.releases[0]), ['version', 'date', 'items'])
  assert.deepEqual(Object.keys(generated.releasesDoc.releases[0].items[0]), ['type', 'text'])
  assert.equal(generated.historyDoc.releases.length, 0)
})

test('versions with no feat/fix commits keep their version and date with empty items', (t) => {
  const repo = tempRepo(t)
  commit(repo, 'chore: add VERSION', { date: '2026-02-01T10:00:00+08:00', files: { VERSION: '0.1.11\n' } })
  commit(repo, 'docs: only docs', { date: '2026-02-02T10:00:00+08:00' })
  commit(repo, 'chore(release): 0.1.12', { date: '2026-02-03T10:00:00+08:00', files: { VERSION: '0.1.12\n' } })
  const { releasesDoc } = generateReleases({ repoDir: repo })
  assert.deepEqual(summarize(releasesDoc), [
    { version: '0.1.12', date: '2026-02-03', items: [] },
    { version: '0.1.11', date: '2026-02-01', items: [] },
  ])
})

test('conventional subject filtering strips prefixes, keeps feat/fix and ignores other types and ops scopes', () => {
  assert.deepEqual(parseConventionalSubject('fix(api)!: change response'), {
    type: 'fix',
    scope: 'api',
    breaking: true,
    text: 'change response',
  })
  assert.equal(parseConventionalSubject('Improve readability and accessibility'), null)
  assert.equal(parseConventionalSubject('管理员账号可使用个人功能'), null)

  const items = collectReleaseItems([
    'feat: add timeline replay',
    'feat(frontend): render release timeline',
    'fix(api)!: reject empty uploads',
    'FEAT(backend): support pagination',
    'feat!: breaking new flow',
    'fix: duplicate text',
    'fix: duplicate text',
    'feat(deploy): add staging script',
    'fix(deploy)!: fix release gate',
    'feat(deploy, ci): multi scope ops',
    'feat(Deploy): mixed case scope',
    'chore(release): prod-20261230',
    'chore: sync VERSION with deployed 0.1.12',
    'docs: update versioning docs',
    'style(frontend): tweak spacing',
    'test(backend): add coverage',
    'refactor(deploy): reorganize scripts',
    'build: adjust dockerfile',
    'Improve readability and authentication accessibility',
    '管理员账号可使用个人赛事/成绩',
    'feat:   ',
  ])
  assert.deepEqual(items, [
    { type: 'feat', text: 'add timeline replay' },
    { type: 'feat', text: 'render release timeline' },
    { type: 'fix', text: 'reject empty uploads' },
    { type: 'feat', text: 'support pagination' },
    { type: 'feat', text: 'breaking new flow' },
    { type: 'fix', text: 'duplicate text' },
  ])
  assert.equal(releaseItemFromSubject('feat(deploy): hidden'), null)
  assert.deepEqual(releaseItemFromSubject('fix(docker): allowed'), { type: 'fix', text: 'allowed' })
})

test('release version parsing and numeric descending version ordering', () => {
  assert.deepEqual(parseReleaseVersion('v0.1.18-20261231-abcd'), {
    version: 'v0.1.18-20261231-abcd',
    baseVersion: '0.1.18',
    date: '2026-12-31',
    shortSha: 'abcd',
  })
  assert.throws(() => parseReleaseVersion('0.1.18'), /Invalid release version/)
  assert.throws(() => parseReleaseVersion('v0.1.18-20261340-abcd'), /Invalid release date/)
  assert.throws(() => parseReleaseVersion('v0.1.18-20261231-xyz'), /Invalid release version/)

  const versions = ['0.1.9', '0.1.11', '0.1.22', '0.2.0', '0.1.10', '0.1.100']
  assert.deepEqual(
    [...versions].sort(compareBaseVersionDesc),
    ['0.2.0', '0.1.100', '0.1.22', '0.1.11', '0.1.10', '0.1.9'],
  )
})

test('published releases use last-release..source range, skip missing versions and persist history', (t) => {
  const repo = tempRepo(t)
  const c0 = commit(repo, 'chore: add VERSION', { date: '2026-12-20T10:00:00+08:00', files: { VERSION: '0.1.17\n' } })
  const c1 = commit(repo, 'feat(frontend): add timeline page', {
    date: '2026-12-29T10:00:00+08:00',
    files: { 'frontend/src/data/releases.json': '{"schemaVersion":1,"releases":[]}\n' },
  })
  const c2 = commit(repo, 'fix(deploy): internal release plumbing', { date: '2026-12-29T11:00:00+08:00' })
  const c3 = commit(repo, 'fix(frontend): keep timeline dates sorted', { date: '2026-12-29T12:00:00+08:00' })

  // Base version deliberately jumps from 0.1.17 to 0.1.22: no empty 0.1.18-0.1.21 entries.
  const first = generateReleases({
    repoDir: repo,
    currentRelease: { version: `v0.1.22-20261231-${c3.slice(0, 4)}`, sha: c3, lastReleaseSha: c0 },
  })
  assert.deepEqual(summarize(first.releasesDoc), [
    {
      version: '0.1.22',
      date: '2026-12-31',
      items: [
        { type: 'feat', text: 'add timeline page' },
        { type: 'fix', text: 'keep timeline dates sorted' },
      ],
    },
    { version: '0.1.17', date: '2026-12-20', items: [] },
  ])
  assert.equal(first.historyDoc.releases.length, 1)
  assert.deepEqual(first.historyDoc.releases[0], {
    version: `v0.1.22-20261231-${c3.slice(0, 4)}`,
    baseVersion: '0.1.22',
    date: '2026-12-31',
    sha: c3,
    fromSha: c0,
    items: [
      { type: 'feat', text: 'add timeline page' },
      { type: 'fix', text: 'keep timeline dates sorted' },
    ],
  })
  assert.equal(first.summary.record, 'added')
  assert.equal(first.summary.base, '0.1.22')
  // The persisted history keeps metadata, while releases.json stays on the fixed schema.
  assert.deepEqual(Object.keys(first.releasesDoc.releases[0]), ['version', 'date', 'items'])
  assert.equal(first.releasesDoc.releases.some((r) => r.version === '0.1.18'), false)
  assert.equal(first.releasesDoc.releases.some((r) => r.version === '0.1.21'), false)

  // A commit after the release is not included in the already published entry.
  const c4 = commit(repo, 'feat: next unreleased thing', { date: '2026-12-30T10:00:00+08:00' })
  const again = generateReleases({
    repoDir: repo,
    history: first.historyText,
    currentRelease: { version: `v0.1.23-20270101-${c4.slice(0, 4)}`, sha: c4, lastReleaseSha: c3 },
  })
  assert.deepEqual(summarize(again.releasesDoc).map((r) => r.version), ['0.1.23', '0.1.22', '0.1.17'])
  assert.deepEqual(summarize(again.releasesDoc).find((r) => r.version === '0.1.22').items, [
    { type: 'feat', text: 'add timeline page' },
    { type: 'fix', text: 'keep timeline dates sorted' },
  ])
  assert.deepEqual(summarize(again.releasesDoc).find((r) => r.version === '0.1.23').items, [
    { type: 'feat', text: 'next unreleased thing' },
  ])
  assert.equal(again.historyDoc.releases.length, 2)
  assert.deepEqual(again.historyDoc.releases.slice(0, 1), first.historyDoc.releases)
})

test('daily releases with the same base version merge into one entry keeping the first date', (t) => {
  const repo = tempRepo(t)
  const c0 = commit(repo, 'chore: add VERSION', { date: '2026-12-20T10:00:00+08:00', files: { VERSION: '0.1.17\n' } })
  const c1 = commit(repo, 'feat(frontend): add release timeline', { date: '2026-12-29T10:00:00+08:00' })
  const day1 = generateReleases({
    repoDir: repo,
    currentRelease: { version: `v0.1.18-20261231-${c1.slice(0, 4)}`, sha: c1, lastReleaseSha: c0 },
  })

  const c2 = commit(repo, 'fix(frontend): adjust timeline spacing', { date: '2026-12-30T10:00:00+08:00' })
  const day2 = generateReleases({
    repoDir: repo,
    history: day1.historyText,
    currentRelease: { version: `v0.1.18-20270101-${c2.slice(0, 4)}`, sha: c2, lastReleaseSha: c1 },
  })
  assert.deepEqual(summarize(day2.releasesDoc), [
    {
      version: '0.1.18',
      date: '2026-12-31',
      items: [
        { type: 'feat', text: 'add release timeline' },
        { type: 'fix', text: 'adjust timeline spacing' },
      ],
    },
    { version: '0.1.17', date: '2026-12-20', items: [] },
  ])
  assert.equal(day2.historyDoc.releases.length, 2)

  // A repeated commit text on a later daily build is deduplicated inside the entry.
  const c3 = commit(repo, 'feat(frontend): add release timeline', { date: '2026-12-31T10:00:00+08:00' })
  const c4 = commit(repo, 'fix(frontend): polish timeline labels', { date: '2026-12-31T11:00:00+08:00' })
  const day3 = generateReleases({
    repoDir: repo,
    history: day2.historyText,
    currentRelease: { version: `v0.1.18-20270102-${c4.slice(0, 4)}`, sha: c4, lastReleaseSha: c2 },
  })
  const entries = summarize(day3.releasesDoc)
  assert.equal(entries.filter((entry) => entry.version === '0.1.18').length, 1)
  assert.equal(entries[0].date, '2026-12-31')
  assert.deepEqual(entries[0].items, [
    { type: 'feat', text: 'add release timeline' },
    { type: 'fix', text: 'adjust timeline spacing' },
    { type: 'fix', text: 'polish timeline labels' },
  ])
  assert.equal(day3.historyDoc.releases.length, 3)

  // Re-running the exact same release version is idempotent.
  const repeat = generateReleases({
    repoDir: repo,
    history: day3.historyText,
    currentRelease: { version: `v0.1.18-20270102-${c4.slice(0, 4)}`, sha: c4, lastReleaseSha: c4 },
  })
  assert.equal(repeat.summary.record, 'existing')
  assert.equal(repeat.historyDoc.releases.length, 3)
  assert.deepEqual(repeat.releasesDoc, day3.releasesDoc)
  assert.equal(c3.length, 40)
})

test('published releases merge into an existing historical VERSION entry without duplicating', (t) => {
  const repo = tempRepo(t)
  const c0 = commit(repo, 'chore: add VERSION', { date: '2026-12-20T10:00:00+08:00', files: { VERSION: '0.1.16\n' } })
  const c1 = commit(repo, 'fix(frontend): historical fix', { date: '2026-12-22T10:00:00+08:00' })
  const c2 = commit(repo, 'chore(release): prod-0.1.17', {
    date: '2026-12-23T10:00:00+08:00',
    files: { VERSION: '0.1.17\n' },
  })
  const c3 = commit(repo, 'feat(frontend): daily build feature', { date: '2026-12-24T10:00:00+08:00' })

  const generated = generateReleases({
    repoDir: repo,
    currentRelease: { version: `v0.1.17-20261224-${c3.slice(0, 4)}`, sha: c3, lastReleaseSha: c2 },
  })
  const entry = summarize(generated.releasesDoc).find((release) => release.version === '0.1.17')
  assert.deepEqual(entry, {
    version: '0.1.17',
    date: '2026-12-23',
    items: [
      { type: 'fix', text: 'historical fix' },
      { type: 'feat', text: 'daily build feature' },
    ],
  })
  assert.equal(summarize(generated.releasesDoc).filter((release) => release.version === '0.1.17').length, 1)
  assert.equal(c0.length, 40)
  assert.equal(c1.length, 40)
})

test('release history is retained across a fresh clone and old entries are never dropped', (t) => {
  const origin = tempRepo(t)
  const c0 = commit(origin, 'chore: add VERSION', { date: '2026-12-20T10:00:00+08:00', files: { VERSION: '0.1.17\n' } })
  const c1 = commit(origin, 'feat(api): first published feature', { date: '2026-12-21T10:00:00+08:00' })
  const c2 = commit(origin, 'feat(frontend): second published feature', { date: '2026-12-22T10:00:00+08:00' })

  const first = generateReleases({
    repoDir: origin,
    currentRelease: { version: `v0.1.18-20261222-${c1.slice(0, 4)}`, sha: c1, lastReleaseSha: c0 },
  })
  const second = generateReleases({
    repoDir: origin,
    history: first.historyText,
    currentRelease: { version: `v0.1.19-20261223-${c2.slice(0, 4)}`, sha: c2, lastReleaseSha: c1 },
  })
  assert.deepEqual(summarize(second.releasesDoc).map((r) => r.version), ['0.1.19', '0.1.18', '0.1.17'])

  // Simulate deploying from a brand-new clone that only has the remotely persisted history.
  const fresh = cloneRepo(t, origin)
  const c3 = commit(fresh, 'feat(frontend): third feature from fresh clone', {
    date: '2026-12-24T10:00:00+08:00',
  })
  const third = generateReleases({
    repoDir: fresh,
    history: second.historyText,
    currentRelease: { version: `v0.1.20-20261224-${c3.slice(0, 4)}`, sha: c3, lastReleaseSha: c2 },
  })
  assert.deepEqual(summarize(third.releasesDoc).map((r) => r.version), ['0.1.20', '0.1.19', '0.1.18', '0.1.17'])
  assert.deepEqual(summarize(third.releasesDoc).find((r) => r.version === '0.1.18').items, [
    { type: 'feat', text: 'first published feature' },
  ])
  assert.deepEqual(summarize(third.releasesDoc).find((r) => r.version === '0.1.19').items, [
    { type: 'feat', text: 'second published feature' },
  ])
  assert.deepEqual(summarize(third.releasesDoc).find((r) => r.version === '0.1.20').items, [
    { type: 'feat', text: 'third feature from fresh clone' },
  ])
  assert.equal(third.historyDoc.releases.length, 3)
  assert.deepEqual(
    third.historyDoc.releases.map((record) => record.baseVersion),
    ['0.1.18', '0.1.19', '0.1.20'],
  )
})

test('releases stay sorted numerically and deterministic across repeated runs', (t) => {
  const repo = tempRepo(t)
  commit(repo, 'chore: add VERSION', { date: '2026-01-01T10:00:00+08:00', files: { VERSION: '0.1.9\n' } })
  commit(repo, 'feat: early feature', { date: '2026-01-02T10:00:00+08:00' })
  commit(repo, 'chore: bump 0.1.11', { date: '2026-01-03T10:00:00+08:00', files: { VERSION: '0.1.11\n' } })
  commit(repo, 'chore: bump 0.1.22', { date: '2026-01-04T10:00:00+08:00', files: { VERSION: '0.1.22\n' } })
  const first = runCli(['--print', '--repo', repo])
  assert.equal(first.status, 0, first.stderr)
  const second = runCli(['--print', '--repo', repo])
  assert.equal(second.status, 0, second.stderr)
  assert.equal(first.stdout, second.stdout)
  const parsed = JSON.parse(first.stdout)
  assert.deepEqual(parsed.releases.map((release) => release.version), ['0.1.22', '0.1.11', '0.1.9'])
  // Raw bytes are stable when re-serialized from the same inputs.
  assert.equal(first.stdout, `${JSON.stringify(parsed, null, 2)}\n`)
})

test('--print, --write, --check and --history read-only validation behave as documented', (t) => {
  const repo = tempRepo(t)
  commit(repo, 'chore: add VERSION', { date: '2026-01-01T10:00:00+08:00', files: { VERSION: '0.1.11\n' } })
  const c1 = commit(repo, 'feat: documented feature', { date: '2026-01-02T10:00:00+08:00' })
  const outDir = tempDir(t, 'racepro-releases-out-')
  const outPath = join(outDir, 'releases.json')

  const printed = runCli(['--print', '--repo', repo])
  assert.equal(printed.status, 0, printed.stderr)
  assert.equal(JSON.parse(printed.stdout).releases.length, 1)

  const written = runCli(['--write', '--repo', repo, '--out', outPath])
  assert.equal(written.status, 0, written.stderr)
  assert.match(written.stdout, /wrote/)
  assert.equal(readFileSync(outPath, 'utf8'), printed.stdout)

  const checked = runCli(['--check', '--repo', repo, '--out', outPath])
  assert.equal(checked.status, 0, checked.stderr)
  assert.match(checked.stdout, /^OK:/)

  writeFileSync(outPath, `${printed.stdout}\n`)
  const stale = runCli(['--check', '--repo', repo, '--out', outPath])
  assert.notEqual(stale.status, 0)
  assert.match(stale.stderr, /out of date/)

  const missing = runCli(['--check', '--repo', repo, '--out', join(outDir, 'missing.json')])
  assert.notEqual(missing.status, 0)
  assert.match(missing.stderr, /missing/)

  const publishOut = join(outDir, 'published.json')
  const historyOut = join(outDir, 'history.json')
  const published = runCli([
    '--publish', '--repo', repo,
    '--version', `v0.1.12-20261231-${c1.slice(0, 4)}`,
    '--source-sha', c1,
    '--last-sha', c1,
    '--out', publishOut,
    '--history-out', historyOut,
  ])
  assert.equal(published.status, 0, published.stderr)
  assert.match(published.stdout, /base=0\.1\.12 date=2026-12-31/)
  assert.equal(existsSync(publishOut), true)
  assert.equal(existsSync(historyOut), true)
  // Verifying a preview against an explicit history is read-only.
  const checkedPreview = runCli([
    '--check', '--repo', repo, '--out', publishOut, '--history', historyOut,
  ])
  assert.equal(checkedPreview.status, 0, checkedPreview.stderr)
  const printedPreview = runCli(['--print', '--repo', repo, '--history', historyOut])
  assert.equal(printedPreview.status, 0, printedPreview.stderr)
  assert.deepEqual(
    JSON.parse(printedPreview.stdout).releases.map((release) => release.version),
    ['0.1.12', '0.1.11'],
  )
})

test('empty repositories, missing VERSION files and publish-without-commits do not crash', (t) => {
  const empty = tempRepo(t)
  const emptyRun = runCli(['--print', '--repo', empty])
  assert.equal(emptyRun.status, 0, emptyRun.stderr)
  assert.deepEqual(JSON.parse(emptyRun.stdout), { schemaVersion: 1, releases: [] })

  const noVersion = tempRepo(t)
  commit(noVersion, 'feat: no version file yet', { date: '2026-01-01T10:00:00+08:00' })
  const noVersionRun = generateReleases({ repoDir: noVersion })
  assert.deepEqual(noVersionRun.releasesDoc, { schemaVersion: 1, releases: [] })

  const onlyVersion = tempRepo(t)
  const c0 = commit(onlyVersion, 'chore: add VERSION', { date: '2026-01-01T10:00:00+08:00', files: { VERSION: '0.1.11\n' } })
  const published = generateReleases({
    repoDir: onlyVersion,
    currentRelease: { version: `v0.1.11-20261231-${c0.slice(0, 4)}`, sha: c0 },
  })
  assert.deepEqual(summarize(published.releasesDoc), [{ version: '0.1.11', date: '2026-01-01', items: [] }])
  assert.equal(published.historyDoc.releases.length, 1)
  assert.equal(published.historyDoc.releases[0].fromSha, c0)
  assert.deepEqual(published.historyDoc.releases[0].items, [])

  const notRepo = tempDir(t, 'racepro-releases-nogit-')
  const notRepoRun = runCli(['--print', '--repo', notRepo])
  assert.notEqual(notRepoRun.status, 0)
  assert.match(notRepoRun.stderr, /Not a git repository/)
})

test('merge commits are ignored and non-merge side branch commits are included', (t) => {
  const repo = tempRepo(t)
  const c0 = commit(repo, 'chore: add VERSION', { date: '2026-12-20T10:00:00+08:00', files: { VERSION: '0.1.11\n' } })
  git(repo, 'checkout', '-q', '-b', 'side')
  const side = commit(repo, 'fix(side): side branch fix', {
    date: '2026-12-21T10:00:00+08:00',
    files: { 'side.txt': 'side\n' },
  })
  git(repo, 'checkout', '-q', 'main')
  commit(repo, 'feat: main branch feature', {
    date: '2026-12-22T10:00:00+08:00',
    files: { 'main.txt': 'main\n' },
  })
  const merge = spawnSync('git', ['merge', '--no-ff', '-q', 'side', '-m', 'feat: merge side branch'], {
    cwd: repo,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_DATE: '2026-12-23T10:00:00+08:00',
      GIT_COMMITTER_DATE: '2026-12-23T10:00:00+08:00',
    },
  })
  assert.equal(merge.status, 0, merge.stderr)
  const merged = git(repo, 'rev-parse', 'HEAD')
  commit(repo, 'chore(release): 0.1.12', { date: '2026-12-24T10:00:00+08:00', files: { VERSION: '0.1.12\n' } })
  const { releasesDoc } = generateReleases({ repoDir: repo })
  const entry = summarize(releasesDoc).find((release) => release.version === '0.1.12')
  assert.deepEqual(entry.items, [
    { type: 'fix', text: 'side branch fix' },
    { type: 'feat', text: 'main branch feature' },
  ])
  assert.equal(entry.items.some((item) => item.text.includes('merge side branch')), false)
  assert.equal(side.length, 40)
  assert.equal(merged.length, 40)
  assert.equal(c0.length, 40)
})

test('historical VERSION boundaries stop at the first recorded release cutoff', (t) => {
  const repo = tempRepo(t)
  const c0 = commit(repo, 'chore: add VERSION', { date: '2026-12-20T10:00:00+08:00', files: { VERSION: '0.1.17\n' } })
  const c1 = commit(repo, 'feat(api): published feature', { date: '2026-12-21T10:00:00+08:00' })
  // A later manual VERSION bump must not become a historical VERSION boundary
  // once release records define newer versions.
  commit(repo, 'chore: bump VERSION to 0.2.0', { date: '2026-12-22T10:00:00+08:00', files: { VERSION: '0.2.0\n' } })
  commit(repo, 'feat(frontend): after cutoff feature', { date: '2026-12-23T10:00:00+08:00' })
  const history = releaseRecord({
    version: `v0.1.18-20261221-${c1.slice(0, 4)}`,
    sha: c1,
    fromSha: c0,
    items: [{ type: 'feat', text: 'published feature' }],
  })
  const { releasesDoc } = generateReleases({ repoDir: repo, history })
  assert.deepEqual(summarize(releasesDoc), [
    { version: '0.1.18', date: '2026-12-21', items: [{ type: 'feat', text: 'published feature' }] },
    { version: '0.1.17', date: '2026-12-20', items: [] },
  ])
})

test('releases before the latest VERSION anchor keep anchors without duplicates or loss', (t) => {
  const repo = tempRepo(t)
  const c0 = commit(repo, 'chore: add VERSION', { date: '2026-12-20T10:00:00+08:00', files: { VERSION: '0.1.16\n' } })
  const c1 = commit(repo, 'feat(frontend): older feature before anchor', { date: '2026-12-21T10:00:00+08:00' })
  const c2 = commit(repo, 'chore(release): prod-0.1.17', {
    date: '2026-12-22T10:00:00+08:00',
    files: { VERSION: '0.1.17\n' },
  })
  const c3 = commit(repo, 'feat(frontend): feature after anchor', { date: '2026-12-23T10:00:00+08:00' })
  const c4 = commit(repo, 'fix(frontend): fix after anchor', { date: '2026-12-24T10:00:00+08:00' })

  // lastReleaseSha is a strict ancestor of the latest VERSION anchor commit.
  const first = generateReleases({
    repoDir: repo,
    currentRelease: { version: `v0.1.17-20261224-${c4.slice(0, 4)}`, sha: c4, lastReleaseSha: c1 },
  })
  assert.deepEqual(summarize(first.releasesDoc), [
    {
      version: '0.1.17',
      date: '2026-12-22',
      items: [
        { type: 'feat', text: 'older feature before anchor' },
        { type: 'feat', text: 'feature after anchor' },
        { type: 'fix', text: 'fix after anchor' },
      ],
    },
    { version: '0.1.16', date: '2026-12-20', items: [] },
  ])
  assert.equal(first.historyDoc.releases.length, 1)
  assert.equal(first.historyDoc.releases[0].fromSha, c1)
  assert.deepEqual(first.historyDoc.releases[0].items, [
    { type: 'feat', text: 'feature after anchor' },
    { type: 'fix', text: 'fix after anchor' },
  ])

  const c5 = commit(repo, 'feat(frontend): next day feature', { date: '2026-12-25T10:00:00+08:00' })
  const second = generateReleases({
    repoDir: repo,
    history: first.historyText,
    currentRelease: { version: `v0.1.18-20261225-${c5.slice(0, 4)}`, sha: c5, lastReleaseSha: c4 },
  })
  assert.deepEqual(summarize(second.releasesDoc), [
    {
      version: '0.1.18',
      date: '2026-12-25',
      items: [{ type: 'feat', text: 'next day feature' }],
    },
    {
      version: '0.1.17',
      date: '2026-12-22',
      items: [
        { type: 'feat', text: 'older feature before anchor' },
        { type: 'feat', text: 'feature after anchor' },
        { type: 'fix', text: 'fix after anchor' },
      ],
    },
    { version: '0.1.16', date: '2026-12-20', items: [] },
  ])
  assert.equal(second.historyDoc.releases.length, 2)
  assert.equal(c0.length, 40)
  assert.equal(c2.length, 40)
  assert.equal(c3.length, 40)
})

test('invalid release history and invalid publish inputs fail loudly', (t) => {
  const repo = tempRepo(t)
  const c0 = commit(repo, 'chore: add VERSION', { date: '2026-01-01T10:00:00+08:00', files: { VERSION: '0.1.11\n' } })
  const c1 = commit(repo, 'feat: feature', { date: '2026-01-02T10:00:00+08:00' })

  assert.throws(() => normalizeReleaseHistory('{not json'), /Invalid release history JSON/)
  assert.throws(() => normalizeReleaseHistory({ schemaVersion: 2, releases: [] }), /Unsupported release history schemaVersion/)
  assert.throws(
    () => normalizeReleaseHistory({ schemaVersion: 1, releases: [{ version: 'v0.1.12-20261231-abcd', sha: 'not-a-sha', items: [] }] }),
    /Invalid sha/,
  )
  assert.throws(
    () => normalizeReleaseHistory({
      schemaVersion: 1,
      releases: [{
        version: 'v0.1.12-20261231-abcd', baseVersion: '0.1.12', date: '2026-12-31', sha: SHA_A, fromSha: null,
        items: [{ type: 'chore', text: 'nope' }],
      }],
    }),
    /Invalid release item type/,
  )
  assert.throws(
    () => buildReleases({
      repoDir: repo,
      currentRelease: { version: 'v0.1.12-20261231-abcd', sha: SHA_B, lastReleaseSha: c0 },
    }),
    /does not match release sha/,
  )
  assert.throws(
    () => buildReleases({
      repoDir: repo,
      currentRelease: { version: `v0.1.12-20261231-${c1.slice(0, 4)}`, sha: c1, lastReleaseSha: SHA_A },
    }),
    /Last release sha is not present/,
  )
  assert.throws(
    () => buildReleases({
      repoDir: repo,
      currentRelease: { version: `v0.1.12-20261231-${c1.slice(0, 4)}`, sha: c1, lastReleaseSha: 'not-a-sha' },
    }),
    /Invalid last release sha/,
  )

  // History records with shas from another clone are still rendered as-is.
  const history = releaseRecord({
    version: `v0.1.12-20261231-${SHA_A.slice(0, 4)}`,
    sha: SHA_A,
    fromSha: SHA_B,
    items: [{ type: 'fix', text: 'kept from history' }],
  })
  const generated = generateReleases({ repoDir: repo, history })
  assert.deepEqual(summarize(generated.releasesDoc), [
    { version: '0.1.12', date: '2026-12-31', items: [{ type: 'fix', text: 'kept from history' }] },
    { version: '0.1.11', date: '2026-01-01', items: [] },
  ])
})

test('formatDateUtc8 formats epoch seconds in UTC+8 independent of local timezone', () => {
  assert.equal(formatDateUtc8(Date.UTC(2025, 11, 31, 15, 59, 59) / 1000), '2025-12-31')
  assert.equal(formatDateUtc8(Date.UTC(2025, 11, 31, 16, 0, 0) / 1000), '2026-01-01')
})
