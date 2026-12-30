// Pure/fs helpers behind scripts/deploy.mjs so deployment decisions and the
// release.json / history.jsonl record format can be tested without Docker or
// a database.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { userInfo } from 'node:os'

export const USAGE = `Usage:
  node scripts/deploy.mjs --deploy [--confirm]
  node scripts/deploy.mjs --rollback <release-id>

--deploy      Build and deploy main using release.mjs + stage.mjs. A read-only
              schema probe must pass automatically. --confirm is only required
              when the release changes backend/*-up.sql files (deploy.mjs never
              applies migrations itself).
--rollback    Switch the container back to the image recorded as
              previousImageId in deployments/<release-id>/release.json. The
              database, backups and migrations are left untouched.`

export function parseDeployArgs(argv) {
  let deployRequested = false
  let confirm = false
  let rollbackId = null
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '-h' || arg === '--help') return { help: true }
    if (arg === '--deploy') {
      deployRequested = true
      continue
    }
    if (arg === '--confirm') {
      confirm = true
      continue
    }
    if (arg === '--rollback' || arg.startsWith('--rollback=')) {
      let value
      if (arg === '--rollback') {
        if (i + 1 >= argv.length) throw Error('Missing release ID for --rollback.\n' + USAGE)
        i += 1
        value = argv[i]
      } else {
        value = arg.slice('--rollback='.length)
      }
      if (!value || value.startsWith('-')) throw Error('Missing release ID for --rollback.\n' + USAGE)
      if (rollbackId !== null) throw Error('Only one --rollback target is allowed.')
      rollbackId = value
      continue
    }
    throw Error(`Unknown argument: ${arg}\n${USAGE}`)
  }
  if (rollbackId !== null) {
    if (deployRequested || confirm) throw Error('--rollback cannot be combined with --deploy or --confirm.')
    return { action: 'rollback', id: rollbackId, confirm: false }
  }
  if (!deployRequested) throw Error('Pass --deploy to build and deploy, or --rollback <release-id>.\n' + USAGE)
  return { action: 'deploy', confirm }
}

export function releasePaths(deployRoot, id) {
  const deploymentsDir = join(deployRoot, 'deployments')
  const runtimeDir = join(deploymentsDir, id)
  return {
    deploymentsDir,
    runtimeDir,
    releaseJson: join(runtimeDir, 'release.json'),
    deployLog: join(runtimeDir, 'deploy.log'),
    envFile: join(runtimeDir, '.env'),
    composeFile: join(runtimeDir, 'compose.yaml'),
    schemaSnapshotFile: join(runtimeDir, 'schema-snapshot.json'),
    historyPath: join(deploymentsDir, 'history.jsonl'),
  }
}

export function atomicWriteJson(path, value, mode = 0o600) {
  mkdirSync(dirname(path), { recursive: true })
  const temp = `${path}.tmp-${process.pid}-${Date.now()}`
  writeFileSync(temp, JSON.stringify(value, null, 2) + '\n', { mode })
  renameSync(temp, path)
  return value
}

export function appendHistory(historyPath, entry) {
  mkdirSync(dirname(historyPath), { recursive: true })
  appendFileSync(historyPath, JSON.stringify(entry) + '\n', { mode: 0o600 })
  return entry
}

export function readHistory(historyPath) {
  if (!existsSync(historyPath)) return []
  const entries = []
  for (const line of readFileSync(historyPath, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue
    try {
      entries.push(JSON.parse(line))
    } catch {
      // Append-only audit file: ignore a torn final line instead of failing.
    }
  }
  return entries
}

function defaultGit(root) {
  return (args) => execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

const SHA_RE = /^[a-f0-9]{40}$/

export function detectChangedUpMigrations({
  root,
  previousSha,
  targetSha,
  git = defaultGit(root),
}) {
  if (!SHA_RE.test(targetSha || '')) throw Error('Invalid target SHA for migration detection.')
  if (!SHA_RE.test(previousSha || '')) {
    return {
      previousSha: null,
      targetSha,
      changed: [],
      required: false,
      note: 'Previous deployed SHA unavailable; backend/*-up.sql changes were not detected.',
    }
  }
  try {
    git(['cat-file', '-e', `${previousSha}^{commit}`])
  } catch {
    return {
      previousSha: null,
      targetSha,
      changed: [],
      required: false,
      note: `Previous deployed SHA ${previousSha} is not present in this repository; backend/*-up.sql changes were not detected.`,
    }
  }
  const raw = git(['diff', '--name-only', previousSha, targetSha])
  const changed = String(raw || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((file) => /^backend\/[^/]+-up\.sql$/.test(file))
    .sort()
  return {
    previousSha,
    targetSha,
    changed,
    required: changed.length > 0,
    note: changed.length
      ? `Detected ${changed.length} changed backend/*-up.sql file(s) since ${previousSha}.`
      : 'No backend/*-up.sql changes since the previous deployed commit.',
  }
}

export function assertMigrationConfirmation(detection, confirmed) {
  if (!detection?.changed?.length || confirmed) return
  throw Error(
    `Release changes backend/*-up.sql files (${detection.changed.join(', ')}). ` +
    'deploy.mjs never applies database migrations; review them and re-run with --confirm to acknowledge. ' +
    'No --confirm is required when backend/*-up.sql is unchanged.',
  )
}

export function buildMigrationRecords({ root, files }) {
  return files.map((file) => {
    const content = readFileSync(join(root, file))
    return {
      file,
      sha256: createHash('sha256').update(content).digest('hex'),
      executed: false,
      executor: null,
      executedAt: null,
      outputSummary: 'Not executed by deploy.mjs; apply manually if needed.',
      exitCode: null,
    }
  })
}

export function resolveBackupRecord({ file, now = new Date().toISOString() } = {}) {
  if (!file) {
    return {
      status: 'skipped',
      reason: 'Routine deploy does not modify the database; no backup is required.',
      recordedAt: now,
    }
  }
  const path = resolve(file)
  let content
  try {
    content = readFileSync(path)
  } catch (error) {
    throw Error(`Cannot read backup file ${path}: ${error.message}`)
  }
  return {
    status: 'recorded',
    path,
    sha256: createHash('sha256').update(content).digest('hex'),
    bytes: content.length,
    recordedAt: now,
  }
}

export function operatorIdentity(env = process.env, user = userInfo()) {
  return env.RACEPRO_OPERATOR || env.SUDO_USER || env.USER || user.username || 'unknown'
}

export function buildReleaseRecord({
  id,
  base,
  sha,
  version,
  imageId,
  previous,
  sourceDigest,
  database,
  operator = operatorIdentity(),
  migrations = [],
  migrationDetection = {},
  backup,
  schema = null,
  checks = {},
  status = 'preparing',
  now = new Date().toISOString(),
}) {
  return {
    id,
    base,
    sha,
    version,
    imageId,
    previousVersion: previous?.version ?? null,
    previousSha: previous?.sha ?? null,
    previousImageId: previous?.imageId ?? null,
    sourceDigest,
    operator,
    database,
    migrations,
    migrationDetection: {
      previousSha: migrationDetection.previousSha ?? null,
      targetSha: migrationDetection.targetSha ?? null,
      changed: migrationDetection.changed ?? [],
      required: migrationDetection.required ?? false,
      confirmed: migrationDetection.confirmed ?? false,
      note: migrationDetection.note ?? '',
    },
    backup: backup || resolveBackupRecord(),
    schema,
    checks: {
      schema: checks.schema ?? [],
      acceptance: checks.acceptance ?? null,
    },
    rollback: {
      command: `node scripts/deploy.mjs --rollback ${id}`,
      scriptCommand: `scripts/deploy.sh rollback --release ${id}`,
      previousImageId: previous?.imageId ?? null,
      previousVersion: previous?.version ?? null,
      previousSha: previous?.sha ?? null,
    },
    status,
    createdAt: now,
  }
}

export function findReleaseForImage({ deployRoot, imageId }) {
  if (!imageId) return null
  const deploymentsDir = join(deployRoot, 'deployments')
  for (const entry of readHistory(join(deploymentsDir, 'history.jsonl')).reverse()) {
    if (entry.imageId === imageId && entry.sha && entry.version) {
      return {
        id: entry.id ?? null,
        version: entry.version,
        sha: entry.sha,
        imageId: entry.imageId,
      }
    }
  }
  if (!existsSync(deploymentsDir)) return null
  for (const name of readdirSync(deploymentsDir)) {
    const file = join(deploymentsDir, name, 'release.json')
    if (!existsSync(file)) continue
    try {
      const record = JSON.parse(readFileSync(file, 'utf8'))
      if (record.imageId === imageId && record.sha && record.version) {
        return { id: record.id, version: record.version, sha: record.sha, imageId: record.imageId }
      }
    } catch {
      // Ignore an unrelated/incomplete deployment record.
    }
  }
  return null
}

export function derivePreviousInfo({ releaseInfo, imageStatus, imageRef, imageId } = {}) {
  const tagVersion = typeof imageRef === 'string'
    ? (/^racepro:(.+)$/.exec(imageRef)?.[1] ?? null)
    : null
  const statusVersion = imageStatus && typeof imageStatus.version === 'string' ? imageStatus.version : null
  const statusSha = imageStatus && typeof imageStatus.sha === 'string' ? imageStatus.sha : null
  return {
    version: releaseInfo?.version ?? statusVersion ?? tagVersion ?? null,
    sha: releaseInfo?.sha ?? statusSha ?? null,
    imageId: imageId ?? releaseInfo?.imageId ?? null,
  }
}

export function loadRollbackTarget({ deployRoot, id }) {
  if (!id || /[/\\]/.test(id) || id === '.' || id === '..') {
    throw Error(`Invalid release ID for rollback: ${id}`)
  }
  const paths = releasePaths(deployRoot, id)
  if (!existsSync(paths.releaseJson)) {
    throw Error(`Release record not found: ${paths.releaseJson}`)
  }
  let record
  try {
    record = JSON.parse(readFileSync(paths.releaseJson, 'utf8'))
  } catch (error) {
    throw Error(`Cannot parse ${paths.releaseJson}: ${error.message}`)
  }
  if (typeof record.previousImageId !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(record.previousImageId)) {
    throw Error(`Release ${id} has no verifiable previousImageId to roll back to.`)
  }
  return {
    record,
    paths,
    previousImageId: record.previousImageId,
    previousVersion: record.previousVersion ?? null,
    previousSha: record.previousSha ?? null,
  }
}

export function chooseRollbackTag({ id, previousVersion, existingTagImageId = null, previousImageId }) {
  const validVersion = typeof previousVersion === 'string' &&
    /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(previousVersion)
  if (validVersion && (existingTagImageId == null || existingTagImageId === previousImageId)) {
    return `racepro:${previousVersion}`
  }
  if (!id || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)) {
    throw Error(`Cannot derive a rollback tag for release ID: ${id}`)
  }
  return `racepro:rollback-${id}`
}

export function updateEnvVersion(content, version) {
  const lines = String(content || '').split(/\r?\n/)
  let found = false
  const updated = lines.map((line) => {
    if (line.startsWith('VERSION=')) {
      found = true
      return `VERSION=${version}`
    }
    return line
  })
  if (!found) updated.push(`VERSION=${version}`)
  return updated.join('\n').replace(/\n*$/, '\n')
}
