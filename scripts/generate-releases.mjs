#!/usr/bin/env node
// Generate frontend/src/data/releases.json (and the persistent release
// history used by scripts/deploy.sh) from git history and published release
// records. Pure Node.js, no third-party dependencies, deterministic output.
//
// Rules (see docs/versioning.md for the full contract):
// - Historical versions are bounded by the commits that changed VERSION
//   (the first VERSION commit covers the repository root up to that commit;
//   each later one covers the previous VERSION commit..its own commit).
// - Published releases are recorded with the commit range from the previous
//   release to the deployed source commit. Releases sharing a base version
//   (X.Y.Z) are merged into a single timeline entry; the entry date is the
//   first release date and skipped versions are never invented.
// - Only conventional `feat`/`fix` subjects are included; internal ops scopes
//   (deploy, release, ops, ci, infra) and non-conventional/other types are
//   ignored. Duplicate texts within one base version are dropped.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const RELEASES_SCHEMA_VERSION = 1
export const EXCLUDED_SCOPES = new Set(['deploy', 'release', 'ops', 'ci', 'infra'])

const BASE_VERSION_RE = /^\d+\.\d+\.\d+$/
const RELEASE_VERSION_RE = /^v?(\d+)\.(\d+)\.(\d+)-(\d{4})(\d{2})(\d{2})-([0-9a-f]{4,40})$/
const SHA_RE = /^[0-9a-f]{40}$/
const CONVENTIONAL_RE = /^(feat|fix)(?:\(([^()]*)\))?(!)?:[ \t]*(.*)$/i

const scriptPath = fileURLToPath(import.meta.url)
const defaultRepoDir = resolve(dirname(scriptPath), '..')

function runGit(repoDir, args, { allowFailure = false } = {}) {
  const result = spawnSync('git', ['-C', repoDir, ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  if (result.error) throw result.error
  if (result.status !== 0 && !allowFailure) {
    const detail = (result.stderr || result.stdout || '').trim()
    throw new Error(`git ${args.join(' ')} failed (exit ${result.status})${detail ? `: ${detail}` : ''}`)
  }
  return result
}

export function isGitRepository(repoDir) {
  return runGit(repoDir, ['rev-parse', '--git-dir'], { allowFailure: true }).status === 0
}

function hasHeadCommit(repoDir) {
  return runGit(repoDir, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], { allowFailure: true }).status === 0
}

export function commitExists(repoDir, sha) {
  if (typeof sha !== 'string' || !SHA_RE.test(sha)) return false
  return runGit(repoDir, ['cat-file', '-e', `${sha}^{commit}`], { allowFailure: true }).status === 0
}

export function isAncestor(repoDir, ancestor, descendant) {
  return runGit(repoDir, ['merge-base', '--is-ancestor', ancestor, descendant], { allowFailure: true }).status === 0
}

// Commit dates are rendered as YYYY-MM-DD in UTC+8 (Asia/Shanghai, no DST),
// independent of the machine running the generator.
export function formatDateUtc8(epochSeconds) {
  const shifted = new Date((Number(epochSeconds) + 8 * 3600) * 1000)
  return shifted.toISOString().slice(0, 10)
}

export function parseConventionalSubject(subject) {
  const match = CONVENTIONAL_RE.exec(String(subject ?? '').trim())
  if (!match) return null
  return {
    type: match[1].toLowerCase(),
    scope: (match[2] ?? '').trim().toLowerCase(),
    breaking: Boolean(match[3]),
    text: match[4].trim(),
  }
}

export function isExcludedScope(scope) {
  if (!scope) return false
  return scope
    .split(/[\s,/]+/)
    .filter(Boolean)
    .some((part) => EXCLUDED_SCOPES.has(part))
}

export function releaseItemFromSubject(subject) {
  const parsed = parseConventionalSubject(subject)
  if (!parsed || !parsed.text || isExcludedScope(parsed.scope)) return null
  return { type: parsed.type, text: parsed.text }
}

export function collectReleaseItems(subjects) {
  const seen = new Set()
  const items = []
  for (const subject of subjects) {
    const item = releaseItemFromSubject(subject)
    if (!item || seen.has(item.text)) continue
    seen.add(item.text)
    items.push(item)
  }
  return items
}

export function parseReleaseVersion(value) {
  const text = String(value ?? '').trim()
  const match = RELEASE_VERSION_RE.exec(text)
  if (!match) throw new Error(`Invalid release version: ${JSON.stringify(value)}`)
  const [, major, minor, patch, year, month, day, shortSha] = match
  const date = `${year}-${month}-${day}`
  const probe = new Date(`${date}T00:00:00Z`)
  if (Number.isNaN(probe.getTime()) || probe.toISOString().slice(0, 10) !== date) {
    throw new Error(`Invalid release date in version: ${JSON.stringify(value)}`)
  }
  return {
    version: text,
    baseVersion: `${Number(major)}.${Number(minor)}.${Number(patch)}`,
    date,
    shortSha,
  }
}

export function compareBaseVersionDesc(left, right) {
  const a = String(left).split('.').map(Number)
  const b = String(right).split('.').map(Number)
  for (let index = 0; index < 3; index += 1) {
    const av = a[index] || 0
    const bv = b[index] || 0
    if (av !== bv) return bv - av
  }
  return 0
}

// Oldest-to-newest VERSION-changing commits. Commits that rewrite VERSION
// without changing its value are ignored so each version gets one boundary.
export function listVersionAnchors(repoDir) {
  if (!isGitRepository(repoDir)) throw new Error(`Not a git repository: ${repoDir}`)
  if (!hasHeadCommit(repoDir)) return []
  const log = runGit(repoDir, ['log', '--reverse', '--format=%H%x1f%at', '--', 'VERSION'], { allowFailure: true })
  if (log.status !== 0) return []
  const anchors = []
  let lastVersion = null
  for (const line of log.stdout.split('\n')) {
    if (!line) continue
    const separator = line.indexOf('\x1f')
    if (separator < 0) continue
    const commit = line.slice(0, separator)
    const timestamp = Number(line.slice(separator + 1))
    const shown = runGit(repoDir, ['show', `${commit}:VERSION`], { allowFailure: true })
    if (shown.status !== 0) continue
    const version = shown.stdout.trim()
    if (!BASE_VERSION_RE.test(version) || version === lastVersion) continue
    lastVersion = version
    anchors.push({ version, commit, date: formatDateUtc8(timestamp) })
  }
  return anchors
}

export function collectRangeItems(repoDir, fromSha, toSha) {
  const args = ['log', '--no-merges', '--reverse', '--format=%s%x1e']
  args.push(fromSha ? `${fromSha}..${toSha}` : toSha)
  const result = runGit(repoDir, args)
  const subjects = result.stdout
    .split('\x1e')
    .map((entry) => entry.trim())
    .filter(Boolean)
  return collectReleaseItems(subjects)
}

function normalizeItem(item, context) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    throw new Error(`Invalid release item in ${context}`)
  }
  if (item.type !== 'feat' && item.type !== 'fix') {
    throw new Error(`Invalid release item type in ${context}: ${JSON.stringify(item.type)}`)
  }
  if (typeof item.text !== 'string' || !item.text.trim()) {
    throw new Error(`Invalid release item text in ${context}`)
  }
  return { type: item.type, text: item.text.trim() }
}

function normalizeHistoryRecord(record, index) {
  const context = `release history record #${index}`
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    throw new Error(`Invalid ${context}`)
  }
  const parsed = parseReleaseVersion(record.version)
  if (typeof record.sha !== 'string' || !SHA_RE.test(record.sha)) {
    throw new Error(`Invalid sha in ${context}`)
  }
  let fromSha = null
  if (record.fromSha !== null && record.fromSha !== undefined) {
    if (typeof record.fromSha !== 'string' || !SHA_RE.test(record.fromSha)) {
      throw new Error(`Invalid fromSha in ${context}`)
    }
    fromSha = record.fromSha
  }
  if (record.baseVersion !== undefined && record.baseVersion !== parsed.baseVersion) {
    throw new Error(`Mismatched baseVersion in ${context}: ${JSON.stringify(record.baseVersion)}`)
  }
  if (record.date !== undefined && record.date !== parsed.date) {
    throw new Error(`Mismatched date in ${context}: ${JSON.stringify(record.date)}`)
  }
  if (!Array.isArray(record.items)) {
    throw new Error(`Invalid items in ${context}`)
  }
  return {
    version: parsed.version,
    baseVersion: parsed.baseVersion,
    date: parsed.date,
    sha: record.sha,
    fromSha,
    items: record.items.map((item) => normalizeItem(item, context)),
  }
}

export function normalizeReleaseHistory(raw) {
  if (raw === null || raw === undefined || raw === '') {
    return { schemaVersion: RELEASES_SCHEMA_VERSION, releases: [] }
  }
  let parsed = raw
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw)
    } catch (error) {
      throw new Error(`Invalid release history JSON: ${error.message}`)
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid release history: expected an object')
  }
  if (parsed.schemaVersion !== RELEASES_SCHEMA_VERSION) {
    throw new Error(`Unsupported release history schemaVersion: ${JSON.stringify(parsed.schemaVersion)}`)
  }
  if (!Array.isArray(parsed.releases)) {
    throw new Error('Invalid release history: releases must be an array')
  }
  return {
    schemaVersion: RELEASES_SCHEMA_VERSION,
    releases: parsed.releases.map((record, index) => normalizeHistoryRecord(record, index)),
  }
}

function findHistoryCutoff(repoDir, history) {
  if (!history.releases.length) return null
  const first = history.releases[0]
  // Historical VERSION boundaries are everything known at the first recorded
  // release source commit. Anchors introduced after that point (manual VERSION
  // bumps) are defined by release records instead. Using the release `sha`
  // rather than `fromSha` keeps anchors from fromSha onward intact even when
  // the previous release commit predates the latest VERSION anchor.
  if (first.sha && commitExists(repoDir, first.sha)) return first.sha
  return null
}

export function serializeJson(value) {
  return `${JSON.stringify(value, null, 2)}\n`
}

export function buildReleases({ repoDir, history: rawHistory = null, currentRelease = null } = {}) {
  const history = normalizeReleaseHistory(rawHistory)
  const anchors = listVersionAnchors(repoDir)
  const cutoff = findHistoryCutoff(repoDir, history)
  const entries = new Map()

  const mergeEntry = (version, date, items) => {
    let entry = entries.get(version)
    if (!entry) {
      entry = { version, date: date || '', items: [], seen: new Set() }
      entries.set(version, entry)
    }
    if (date && (!entry.date || date < entry.date)) entry.date = date
    for (const item of items) {
      if (!item || !item.text || entry.seen.has(item.text)) continue
      entry.seen.add(item.text)
      entry.items.push({ type: item.type, text: item.text })
    }
  }

  const historicalAnchors = []
  for (let index = 0; index < anchors.length; index += 1) {
    const anchor = anchors[index]
    // Historical VERSION boundaries apply only up to the first recorded
    // release; newer base versions are defined by release records.
    if (cutoff && !isAncestor(repoDir, anchor.commit, cutoff)) continue
    const previousCommit = index === 0 ? null : anchors[index - 1].commit
    historicalAnchors.push(anchor)
    mergeEntry(anchor.version, anchor.date, collectRangeItems(repoDir, previousCommit, anchor.commit))
  }
  const latestHistoricalBoundary = (sha) => {
    for (let index = historicalAnchors.length - 1; index >= 0; index -= 1) {
      const anchor = historicalAnchors[index]
      if (isAncestor(repoDir, anchor.commit, sha)) return anchor.commit
    }
    return null
  }

  for (const record of history.releases) {
    mergeEntry(record.baseVersion, record.date, record.items)
  }

  const updatedRecords = history.releases.map((record) => ({
    ...record,
    items: record.items.map((item) => ({ ...item })),
  }))
  let currentStatus = 'none'
  let currentRecord = null
  let currentComputedItems = []

  if (currentRelease) {
    const parsed = parseReleaseVersion(currentRelease.version)
    const sha = String(currentRelease.sha ?? '')
    if (!SHA_RE.test(sha)) throw new Error(`Invalid release sha: ${JSON.stringify(currentRelease.sha)}`)
    if (!sha.startsWith(parsed.shortSha)) {
      throw new Error(`Release version ${parsed.version} does not match release sha ${sha}`)
    }
    if (!commitExists(repoDir, sha)) throw new Error(`Release sha is not present in ${repoDir}: ${sha}`)

    let fromSha = null
    if (currentRelease.lastReleaseSha) {
      const lastSha = String(currentRelease.lastReleaseSha)
      if (!SHA_RE.test(lastSha)) throw new Error(`Invalid last release sha: ${JSON.stringify(currentRelease.lastReleaseSha)}`)
      if (!commitExists(repoDir, lastSha)) throw new Error(`Last release sha is not present in ${repoDir}: ${lastSha}`)
      if (!isAncestor(repoDir, lastSha, sha)) {
        throw new Error(`Last release sha ${lastSha} is not an ancestor of ${sha}`)
      }
      fromSha = lastSha
    } else {
      const latestRecord = updatedRecords[updatedRecords.length - 1]
      if (latestRecord && commitExists(repoDir, latestRecord.sha) && isAncestor(repoDir, latestRecord.sha, sha)) {
        fromSha = latestRecord.sha
      } else {
        const anchor = anchors.find((candidate) => candidate.version === parsed.baseVersion)
        if (anchor && isAncestor(repoDir, anchor.commit, sha)) fromSha = anchor.commit
      }
    }
    // When the previous release commit predates the latest historical VERSION
    // anchor, start the new range after that anchor so commits already covered
    // by historical entries are not duplicated in the new version.
    const boundary = latestHistoricalBoundary(sha)
    let rangeStartSha = fromSha
    if (boundary && (!rangeStartSha || (rangeStartSha !== boundary && isAncestor(repoDir, rangeStartSha, boundary)))) {
      rangeStartSha = boundary
    }
    currentComputedItems = rangeStartSha ? collectRangeItems(repoDir, rangeStartSha, sha) : []

    const existing = updatedRecords.find((record) => record.version === parsed.version)
    if (existing) {
      currentStatus = 'existing'
      currentRecord = existing
    } else {
      currentStatus = 'added'
      currentRecord = {
        version: parsed.version,
        baseVersion: parsed.baseVersion,
        date: parsed.date,
        sha,
        fromSha,
        items: currentComputedItems,
      }
      updatedRecords.push(currentRecord)
      mergeEntry(parsed.baseVersion, parsed.date, currentComputedItems)
    }
  }

  const releases = [...entries.values()]
    .map((entry) => ({
      version: entry.version,
      date: entry.date,
      items: entry.items.map((item) => ({ type: item.type, text: item.text })),
    }))
    .sort((left, right) => {
      const byVersion = compareBaseVersionDesc(left.version, right.version)
      if (byVersion !== 0) return byVersion
      if (left.date !== right.date) return left.date < right.date ? 1 : -1
      return left.version.localeCompare(right.version)
    })

  const releasesDoc = { schemaVersion: RELEASES_SCHEMA_VERSION, releases }
  const historyDoc = {
    schemaVersion: RELEASES_SCHEMA_VERSION,
    releases: updatedRecords.map((record) => ({
      version: record.version,
      baseVersion: record.baseVersion,
      date: record.date,
      sha: record.sha,
      fromSha: record.fromSha,
      items: record.items.map((item) => ({ type: item.type, text: item.text })),
    })),
  }

  let summary
  if (currentRecord) {
    const entry = releases.find((release) => release.version === currentRecord.baseVersion)
    summary = {
      base: currentRecord.baseVersion,
      date: entry ? entry.date : currentRecord.date,
      newItems: currentComputedItems.length,
      entryItems: entry ? entry.items.length : 0,
      releases: releases.length,
      records: historyDoc.releases.length,
      record: currentStatus,
    }
  } else {
    summary = { releases: releases.length, records: historyDoc.releases.length, record: 'none' }
  }
  return { releasesDoc, historyDoc, summary }
}

export function generateReleases(options) {
  const { releasesDoc, historyDoc, summary } = buildReleases(options)
  return {
    releasesDoc,
    historyDoc,
    summary,
    releasesText: serializeJson(releasesDoc),
    historyText: serializeJson(historyDoc),
  }
}

export function formatSummary(summary) {
  if (summary.base) {
    return [
      `base=${summary.base}`,
      `date=${summary.date}`,
      `newItems=${summary.newItems}`,
      `entryItems=${summary.entryItems}`,
      `releases=${summary.releases}`,
      `records=${summary.records}`,
      `record=${summary.record}`,
    ].join(' ')
  }
  return `releases=${summary.releases} records=${summary.records}`
}

function usage() {
  return [
    'Usage: node scripts/generate-releases.mjs [command] [options]',
    '',
    'Commands:',
    '  --print           Print generated releases.json to stdout (default, read-only)',
    '  --check           Verify the releases file matches the generated output',
    '  --write           Write generated releases.json to --out',
    '  --publish         Generate releases.json and updated release history for a deployment',
    '',
    'Options:',
    '  --repo DIR          Git repository root (default: repository containing this script)',
    '  --out PATH          releases.json path (default: <repo>/frontend/src/data/releases.json)',
    '  --history PATH      Existing release-history.json to merge (optional input)',
    '  --history-out PATH  Output path for updated release history (with --publish)',
    '  --version VERSION   Release version vX.Y.Z-YYYYMMDD-sha (with --publish)',
    '  --source-sha SHA    Full 40-character source commit SHA (with --publish)',
    '  --last-sha SHA      Previous release commit SHA (with --publish; optional fallback)',
    '  -h, --help          Show this help',
  ].join('\n')
}

function parseArgs(argv) {
  const options = {
    mode: null,
    repo: null,
    out: null,
    history: null,
    historyOut: null,
    version: null,
    sourceSha: null,
    lastSha: null,
    help: false,
  }
  const setMode = (mode) => {
    if (options.mode && options.mode !== mode) throw new Error(`Conflicting commands: --${options.mode} and --${mode}`)
    options.mode = mode
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    const takeValue = () => {
      const value = argv[index + 1]
      if (!value || value.startsWith('--')) throw new Error(`Missing value for ${arg}`)
      index += 1
      return value
    }
    switch (arg) {
      case '--print': setMode('print'); break
      case '--check': setMode('check'); break
      case '--write': setMode('write'); break
      case '--publish': setMode('publish'); break
      case '--repo': options.repo = takeValue(); break
      case '--out': options.out = takeValue(); break
      case '--history': options.history = takeValue(); break
      case '--history-out': options.historyOut = takeValue(); break
      case '--version': options.version = takeValue(); break
      case '--source-sha': options.sourceSha = takeValue(); break
      case '--last-sha': options.lastSha = takeValue(); break
      case '-h':
      case '--help': options.help = true; break
      default: throw new Error(`Unknown argument: ${arg}`)
    }
  }
  if (!options.mode) options.mode = 'print'
  return options
}

function readHistoryInput(path) {
  if (!path) return null
  const resolved = resolve(path)
  if (!existsSync(resolved)) throw new Error(`Release history file not found: ${resolved}`)
  const text = readFileSync(resolved, 'utf8')
  return text.trim() ? text : null
}

function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    process.stdout.write(`${usage()}\n`)
    return
  }
  const repoDir = resolve(options.repo || defaultRepoDir)
  const defaultOut = resolve(repoDir, 'frontend', 'src', 'data', 'releases.json')
  const historyRaw = readHistoryInput(options.history)

  if (options.mode === 'publish') {
    if (!options.version) throw new Error('--publish requires --version')
    if (!options.sourceSha) throw new Error('--publish requires --source-sha')
    if (!options.out) throw new Error('--publish requires --out')
    const generated = generateReleases({
      repoDir,
      history: historyRaw,
      currentRelease: {
        version: options.version,
        sha: options.sourceSha,
        lastReleaseSha: options.lastSha || null,
      },
    })
    const outPath = resolve(options.out)
    mkdirSync(dirname(outPath), { recursive: true })
    writeFileSync(outPath, generated.releasesText)
    if (options.historyOut) {
      const historyOutPath = resolve(options.historyOut)
      mkdirSync(dirname(historyOutPath), { recursive: true })
      writeFileSync(historyOutPath, generated.historyText)
    }
    process.stdout.write(`${formatSummary(generated.summary)}\n`)
    return
  }

  const generated = generateReleases({ repoDir, history: historyRaw })
  if (options.mode === 'print') {
    process.stdout.write(generated.releasesText)
    return
  }
  const outPath = resolve(options.out || defaultOut)
  if (options.mode === 'write') {
    mkdirSync(dirname(outPath), { recursive: true })
    writeFileSync(outPath, generated.releasesText)
    process.stdout.write(`wrote ${outPath} (${generated.releasesDoc.releases.length} releases)\n`)
    return
  }
  if (options.mode === 'check') {
    if (!existsSync(outPath)) {
      process.stderr.write(`generate-releases: missing ${outPath}\n`)
      process.exitCode = 1
      return
    }
    const current = readFileSync(outPath, 'utf8')
    if (current === generated.releasesText) {
      process.stdout.write(`OK: ${outPath} matches generated release notes (${generated.releasesDoc.releases.length} releases)\n`)
      return
    }
    process.stderr.write(`generate-releases: ${outPath} is out of date; run: node scripts/generate-releases.mjs --write\n`)
    process.exitCode = 1
  }
}

function isMainModule() {
  if (!process.argv[1]) return false
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(scriptPath)
  } catch {
    return resolve(process.argv[1]) === resolve(scriptPath)
  }
}

if (isMainModule()) {
  try {
    main()
  } catch (error) {
    process.stderr.write(`generate-releases: ${error.message}\n`)
    process.exit(1)
  }
}
