#!/usr/bin/env node
import { randomBytes } from 'node:crypto'
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { spawn, spawnSync } from 'node:child_process'

import {
  USAGE,
  parseDeployArgs,
  releasePaths,
  atomicWriteJson,
  appendHistory,
  detectChangedUpMigrations,
  assertMigrationConfirmation,
  buildMigrationRecords,
  resolveBackupRecord,
  buildReleaseRecord,
  findReleaseForImage,
  derivePreviousInfo,
  loadRollbackTarget,
  chooseRollbackTag,
  updateEnvVersion,
  operatorIdentity,
} from './deploy-lib.mjs'
import { runAcceptanceChecks, readContainerLogs, formatAcceptanceLines } from './acceptance.mjs'
import {
  applyFrontendMapEnv,
  buildFrontendBuildEnv,
  formatFrontendMapEnvSummary,
  redactSecrets,
  stripFrontendMapEnv,
  verifyFrontendMapBuild,
} from './deploy-env.mjs'
import { formatSchemaChecks } from '../backend/schema-checks.mjs'

const root = resolve(import.meta.dirname, '..')
const deployRoot = process.env.RACEPRO_DEPLOY_ROOT || '/data1/docker/racepro'
const lockPath = join(deployRoot, '.racepro-deploy.lock')
const pendingPath = join(deployRoot, '.racepro-pending-release.json')

let lockHeld = false
let logPath = null
let failureContext = null
let activeSecrets = []

function nowIso() {
  return new Date().toISOString()
}

function redact(text) {
  return redactSecrets(text, activeSecrets)
}

function log(message) {
  const text = redact(String(message))
  console.log(text)
  if (logPath) {
    try { appendToLog(`[${nowIso()}] ${text}\n`) } catch {}
  }
}

function logError(message) {
  const text = redact(String(message))
  console.error(text)
  if (logPath) {
    try { appendToLog(`[${nowIso()}] ERROR ${text}\n`) } catch {}
  }
}

function appendToLog(text) {
  if (!logPath) return
  appendFileSync(logPath, redact(text), { mode: 0o600 })
}

function requireValue(value, message) {
  if (!value) throw Error(message)
  return value
}

function lastJson(output) {
  const line = output.split(/\r?\n/).reverse().find(value => value.startsWith('{') && value.endsWith('}'))
  return JSON.parse(requireValue(line, 'Expected the final command output to contain a JSON result.'))
}

function runResult(command, commandArgs, options = {}) {
  if (!options.silent) log(`$ ${[command, ...commandArgs].join(' ')}${options.cwd ? ` (cwd ${options.cwd})` : ''}`)
  const result = spawnSync(command, commandArgs, {
    cwd: options.cwd ?? root,
    env: options.env ?? stripFrontendMapEnv(process.env),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['inherit', 'pipe', 'pipe'],
  })
  const stdout = result.stdout || ''
  const stderr = result.stderr || ''
  if (options.stream) {
    if (stdout) process.stdout.write(redact(stdout))
    if (stderr) process.stderr.write(redact(stderr))
    if (logPath) {
      if (stdout) appendToLog(stdout.endsWith('\n') ? stdout : stdout + '\n')
      if (stderr) appendToLog(stderr.endsWith('\n') ? stderr : stderr + '\n')
    }
  }
  const ok = !result.error && result.status === 0
  return {
    ok,
    status: result.status,
    signal: result.signal,
    stdout,
    stderr,
    error: result.error,
  }
}

function run(command, commandArgs, options = {}) {
  const result = runResult(command, commandArgs, options)
  if (!result.ok) {
    const detailSource = redact((result.stderr || result.stdout || '').trim())
    const detail = detailSource
      ? detailSource.split(/\r?\n/).slice(-6).join('\n')
      : ''
    const reason = result.error
      ? result.error.message
      : `exit code ${result.status}${result.signal ? ` (signal ${result.signal})` : ''}`
    const message = `${command} ${commandArgs[0] ?? ''} failed (${reason})${detail ? `: ${detail}` : ''}`
    logError(message)
    throw Error(message)
  }
  return result.stdout.trim()
}

// Long-running commands stream live output to the terminal and deploy.log.
function runStream(command, commandArgs, options = {}) {
  log(`$ ${[command, ...commandArgs].join(' ')}${options.cwd ? ` (cwd ${options.cwd})` : ''}`)
  return new Promise((resolve, reject) => {
    const child = spawn(command, commandArgs, {
      cwd: options.cwd ?? root,
      env: options.env ?? process.env,
      stdio: ['inherit', 'pipe', 'pipe'],
    })
    const tail = []
    const remember = (text) => {
      tail.push(text)
      while (tail.reduce((total, item) => total + item.length, 0) > 8192) tail.shift()
    }
    for (const [source, target] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
      source.setEncoding('utf8')
      source.on('data', (text) => {
        const safe = redact(text)
        target.write(safe)
        if (logPath) {
          try { appendToLog(safe.endsWith('\n') ? safe : safe + '\n') } catch {}
        }
        remember(safe)
      })
    }
    child.on('error', (error) => {
      const message = `${command} failed to start: ${error.message}`
      logError(message)
      reject(Error(message))
    })
    child.on('close', (code, signal) => {
      if (code === 0) {
        resolve()
        return
      }
      const detail = tail.join('').trim().split(/\r?\n/).slice(-6).join('\n')
      const message = `${command} ${commandArgs[0] ?? ''} failed (${signal ? `signal ${signal}` : `exit code ${code}`})${detail ? `: ${detail}` : ''}`
      logError(message)
      reject(Error(message))
    })
  })
}

function hostEnv() {
  const container = JSON.parse(run('docker', ['inspect', 'racepro-web-1'], { silent: true }))[0]
  const current = Object.fromEntries((container.Config.Env || []).map(item => {
    const at = item.indexOf('=')
    return [item.slice(0, at), item.slice(at + 1)]
  }))
  if (!process.env.PUBLIC_HOST && current.PUBLIC_HOST)
    process.env.PUBLIC_HOST = current.PUBLIC_HOST
  const pgpassMount = (container.Mounts || []).find(mount => mount.Destination === current.PGPASSFILE)
  const inferred = JSON.parse(run('docker', ['exec', 'racepro-web-1', 'node', '--input-type=module', '-e',
    "import('./backend/postgres.mjs').then(m=>console.log(JSON.stringify(typeof m.target==='function'?m.target():m.target)))"], { silent: true }))
  const values = {
    RACEPRO_DB_HOST: process.env.RACEPRO_DB_HOST || current.RACEPRO_DB_HOST || inferred.host,
    RACEPRO_DB_PORT: process.env.RACEPRO_DB_PORT || current.RACEPRO_DB_PORT || inferred.port,
    RACEPRO_DB_NAME: process.env.RACEPRO_DB_NAME || current.RACEPRO_DB_NAME || inferred.database,
    RACEPRO_DB_USER: process.env.RACEPRO_DB_USER || current.RACEPRO_DB_USER || inferred.user,
    PGPASSFILE: process.env.PGPASSFILE || (pgpassMount ? pgpassMount.Source : undefined),
  }
  for (const name of ['RACEPRO_DB_HOST', 'RACEPRO_DB_PORT', 'RACEPRO_DB_NAME', 'RACEPRO_DB_USER'])
    process.env[name] = requireValue(String(values[name] || ''), `Missing ${name}; configure the same database target used by RacePro.`)
  process.env.PGPASSFILE = requireValue(values.PGPASSFILE, 'Set PGPASSFILE to the existing database password file.')
  requireValue(statSync(process.env.PGPASSFILE).isFile(), 'PGPASSFILE does not point to a regular file.')
  return process.env
}

function inspectImageStatus(imageId) {
  const schema = runResult('docker', ['run', '--rm', '--network', 'none', '--entrypoint', 'cat',
    imageId, '/app/frontend/dist/status.json'], { silent: true })
  if (!schema.ok) return null
  try {
    return JSON.parse(schema.stdout)
  } catch {
    return null
  }
}

function envValue(content, key) {
  const line = String(content || '').split(/\r?\n/).find(item => item.startsWith(key + '='))
  return line ? line.slice(key.length + 1) : null
}

function recordFailure(error) {
  if (!failureContext || failureContext.historyRecorded) return
  try {
    if (failureContext.record && failureContext.record.status === 'preparing') {
      const failed = {
        ...failureContext.record,
        status: failureContext.status || 'failed',
        error: redact(error.message),
        failedAt: nowIso(),
      }
      atomicWriteJson(failureContext.paths.releaseJson, failed)
    }
    appendHistory(failureContext.paths.historyPath, {
      event: failureContext.action,
      status: failureContext.status || 'failed',
      id: failureContext.id,
      version: failureContext.version ?? null,
      sha: failureContext.sha ?? null,
      imageId: failureContext.imageId ?? null,
      previousImageId: failureContext.previousImageId ?? null,
      operator: operatorIdentity(),
      at: nowIso(),
      error: redact(error.message),
      releaseJson: `deployments/${failureContext.id}/release.json`,
    })
    failureContext.historyRecorded = true
  } catch {
    // Failure reporting must never mask the deployment error.
  }
}

async function deploy(confirm) {
  requireValue(run('git', ['symbolic-ref', '--short', 'HEAD'], { silent: true }) === 'main', 'Run this from a clean, full main checkout.')
  requireValue(run('git', ['rev-parse', '--is-shallow-repository'], { silent: true }) === 'false', 'A full Git history is required.')
  requireValue(run('git', ['status', '--porcelain', '--untracked-files=all'], { silent: true }) === '', 'Commit or remove all working tree changes first.')

  mkdirSync(deployRoot, { recursive: true })
  mkdirSync(lockPath)
  lockHeld = true
  const pending = existsSync(pendingPath) ? JSON.parse(readFileSync(pendingPath, 'utf8')) : null
  await runStream('git', ['fetch', 'origin', 'main'])
  if (!pending) requireValue(run('git', ['rev-parse', 'refs/remotes/origin/main'], { silent: true }) === run('git', ['rev-parse', 'refs/heads/main'], { silent: true }),
    'Local main is not current with origin/main; update and review it before release.')

  const now = new Date()
  const stamp = now.toISOString().replace(/[-:T]/g, '').slice(0, 14)
  const id = pending?.id || `prod-${stamp}-${randomBytes(3).toString('hex')}`
  const base = pending?.base || run('git', ['rev-parse', 'refs/heads/main'], { silent: true })
  if (!pending) writeFileSync(pendingPath, JSON.stringify({ id, base }, null, 2) + '\n', { mode: 0o600 })

  const paths = releasePaths(deployRoot, id)
  mkdirSync(paths.runtimeDir, { recursive: true })
  logPath = paths.deployLog
  failureContext = { action: 'deploy', id, paths, version: null, sha: null, imageId: null, previousImageId: null }
  const identity = operatorIdentity()
  log(`Release ID: ${id}`)
  log(`Baseline SHA: ${base}`)
  log(`Operator: ${identity}`)

  const frontendMapEnv = buildFrontendBuildEnv({ env: process.env, deployRoot })
  activeSecrets = [frontendMapEnv.values.VITE_AMAP_JS_KEY, frontendMapEnv.values.VITE_AMAP_SECURITY_JS_CODE].filter(Boolean)
  log(`Frontend map build env: ${formatFrontendMapEnvSummary(frontendMapEnv)}`)

  const confirmedHostEnv = hostEnv()
  const previousImageId = run('docker', ['inspect', 'racepro-web-1', '--format', '{{.Image}}'], { silent: true })
  const previousImageRef = run('docker', ['inspect', 'racepro-web-1', '--format', '{{.Config.Image}}'], { silent: true })
  requireValue(run('docker', ['inspect', 'racepro-web-1', '--format', '{{.State.Health.Status}}'], { silent: true }) === 'healthy',
    'Current RacePro container is not healthy; stop and investigate before rollout.')
  requireValue(run('docker', ['image', 'inspect', previousImageId, '--format', '{{.Id}}'], { silent: true }) === previousImageId,
    'Current RacePro image is unavailable locally; no verified rollback image is present.')
  failureContext.previousImageId = previousImageId

  const releaseInfo = findReleaseForImage({ deployRoot, imageId: previousImageId })
  const imageStatus = releaseInfo?.sha ? null : inspectImageStatus(previousImageId)
  const previous = derivePreviousInfo({
    releaseInfo,
    imageStatus,
    imageRef: previousImageRef,
    imageId: previousImageId,
  })
  log(`Previous image: ${previous.imageId} (version ${previous.version ?? 'unknown'}, sha ${previous.sha ?? 'unknown'})`)

  const detection = detectChangedUpMigrations({ root, previousSha: previous.sha, targetSha: base })
  const migrations = buildMigrationRecords({ root, files: detection.changed })
  assertMigrationConfirmation(detection, confirm)
  if (detection.changed.length) {
    log(`Migration files changed since previous deploy (acknowledged with --confirm, not executed): ${detection.changed.join(', ')}`)
  } else {
    log(`Migration check: ${detection.note}`)
  }
  const migrationDetection = { ...detection, confirmed: Boolean(confirm) }
  const backup = resolveBackupRecord({ file: process.env.RACEPRO_BACKUP_FILE || null })
  log(backup.status === 'recorded'
    ? `Backup recorded: ${backup.path} (sha256 ${backup.sha256})`
    : 'Backup: skipped (routine deploy does not modify the database).')

  log('Installing the locked PostgreSQL client dependency...')
  await runStream('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], { cwd: join(root, 'backend') })

  log('Running read-only database schema probe...')
  const probe = lastJson(run(process.execPath, ['scripts/schema-probe.mjs'], { env: stripFrontendMapEnv(confirmedHostEnv) }))
  requireValue(probe.readOnly === true && probe.ok === true, 'Database schema probe did not complete read-only.')
  requireValue(probe.schema?.hash, 'Database schema probe did not return a schema snapshot hash.')
  writeFileSync(paths.schemaSnapshotFile, JSON.stringify(probe.schema.snapshot, null, 2) + '\n', { mode: 0o600 })
  const schemaRecord = {
    hash: probe.schema.hash,
    snapshotFile: 'schema-snapshot.json',
    tableCount: probe.schema.tableCount,
    columnCount: probe.schema.columnCount,
    indexCount: probe.schema.indexCount,
    capturedAt: nowIso(),
  }
  const schemaChecks = probe.checks.filter(check => check.name !== 'public_admin_reads')
  const readCheck = probe.checks.find(check => check.name === 'public_admin_reads')
  log(`Schema probe passed: ${formatSchemaChecks(schemaChecks)}${readCheck ? `; ${readCheck.name} ok` : ''}; schema sha256 ${schemaRecord.hash}`)
  log(`Schema snapshot saved to ${paths.schemaSnapshotFile}`)

  const releaseArgs = ['scripts/release.mjs', 'prepare', id, base]
  if (process.env.RACEPRO_PUBLISHED_VERSION) releaseArgs.push(process.env.RACEPRO_PUBLISHED_VERSION)
  const release = JSON.parse(run(process.execPath, releaseArgs))
  failureContext.version = release.version
  failureContext.sha = release.sha
  await runStream('git', ['push', 'origin', 'main'])
  requireValue(run('git', ['rev-parse', 'refs/remotes/origin/main'], { silent: true }) === release.sha,
    'The release commit was not confirmed on origin/main.')

  const staged = lastJson(run(process.execPath, ['stage.mjs', id, base, 'admin'], {
    env: applyFrontendMapEnv(process.env, frontendMapEnv.values),
  }))
  requireValue(staged.version === release.version && staged.sha === release.sha, 'Staged release metadata does not match the release commit.')
  const mapVerification = verifyFrontendMapBuild({ dir: staged.out, values: frontendMapEnv.values })
  log(`Frontend map build verification: ${mapVerification.ok ? 'OK' : 'FAILED'} - ${mapVerification.summary}`)
  requireValue(mapVerification.ok, `Frontend map build verification failed: ${mapVerification.summary}`)
  await runStream('docker', ['build', '--pull=false', '-t', `racepro:${release.version}`, staged.out])
  rmSync(resolve(staged.out, '..'), { recursive: true, force: true })
  const imageId = run('docker', ['image', 'inspect', `racepro:${release.version}`, '--format', '{{.Id}}'])
  failureContext.imageId = imageId

  const pgpassPath = requireValue(process.env.PGPASSFILE, 'PGPASSFILE must point to the mounted database password file.')
  const webPort = process.env.WEB_PORT || '8787'
  const bindIp = requireValue(process.env.SERVER_BIND_IP, 'Set SERVER_BIND_IP to the server bind IP.')
  const publicHost = process.env.PUBLIC_HOST || 'www.racepro.run'
  writeFileSync(paths.composeFile, readFileSync(join(root, 'compose.yaml')))
  const envFile = paths.envFile
  writeFileSync(envFile, `VERSION=${release.version}\nENTRYPOINT_FILE=admin.mjs\nSERVER_BIND_IP=${bindIp}\nWEB_PORT=${webPort}\nPGPASS_PATH=${pgpassPath}\nPUBLIC_HOST=${publicHost}\nRUSTFS_API_URL=${process.env.RUSTFS_API_URL || ''}\nRUSTFS_ACCESS_KEY=${process.env.RUSTFS_ACCESS_KEY || ''}\nRUSTFS_SECRET_KEY=${process.env.RUSTFS_SECRET_KEY || ''}\nRUSTFS_BUCKET=${process.env.RUSTFS_BUCKET || 'racepro'}\nRUSTFS_REGION=${process.env.RUSTFS_REGION || 'us-east-1'}\nRACEPRO_DB_HOST=${confirmedHostEnv.RACEPRO_DB_HOST}\nRACEPRO_DB_PORT=${confirmedHostEnv.RACEPRO_DB_PORT}\nRACEPRO_DB_NAME=${confirmedHostEnv.RACEPRO_DB_NAME}\nRACEPRO_DB_USER=${confirmedHostEnv.RACEPRO_DB_USER}\n`)
  chmodSync(envFile, 0o600)

  const record = buildReleaseRecord({
    id,
    base,
    sha: release.sha,
    version: release.version,
    imageId,
    previous,
    sourceDigest: staged.sourceDigest,
    database: {
      host: confirmedHostEnv.RACEPRO_DB_HOST,
      port: confirmedHostEnv.RACEPRO_DB_PORT,
      name: confirmedHostEnv.RACEPRO_DB_NAME,
      user: confirmedHostEnv.RACEPRO_DB_USER,
    },
    operator: identity,
    migrations,
    migrationDetection,
    backup,
    schema: schemaRecord,
    checks: { schema: probe.checks, acceptance: null },
    status: 'preparing',
  })
  failureContext.record = record
  atomicWriteJson(paths.releaseJson, record)
  log(`Pre-deploy record written to ${paths.releaseJson}`)

  const compose = ['compose', '-f', paths.composeFile, '--project-directory', paths.runtimeDir, '--env-file', envFile]
  await runStream('docker', [...compose, 'up', '-d', '--no-build', '--pull', 'never', '--wait', '--wait-timeout', '90', 'web'])
  const runningId = run('docker', ['inspect', 'racepro-web-1', '--format', '{{.Image}}'])
  requireValue(runningId === imageId, 'Running container image ID does not match the built image.')
  requireValue(run('docker', ['inspect', 'racepro-web-1', '--format', '{{.State.Health.Status}}']) === 'healthy',
    'Running container is not healthy after compose up.')

  log('Running post-deploy acceptance checks...')
  const logs = readContainerLogs('racepro-web-1', { tail: 500 })
  const acceptance = await runAcceptanceChecks({
    baseUrl: process.env.RACEPRO_ACCEPTANCE_BASE_URL || `https://${publicHost}`,
    expectedVersion: release.version,
    expectedSha: release.sha,
    logsText: logs.ok ? logs.text : '',
    logsError: logs.ok ? null : logs.error,
  })
  const at = nowIso()
  log('Acceptance results:\n' + formatAcceptanceLines(acceptance))
  const checks = { schema: probe.checks, acceptance }
  if (!acceptance.ok) {
    const failed = { ...record, checks, status: 'acceptance_failed', failedAt: at }
    atomicWriteJson(paths.releaseJson, failed)
    failureContext.record = failed
    failureContext.status = 'acceptance_failed'
    throw Error('Post-deploy acceptance checks failed: ' + acceptance.checks.filter(check => !check.ok).map(check => check.name).join(', '))
  }

  const deployed = { ...record, checks, status: 'deployed', deployedAt: at }
  atomicWriteJson(paths.releaseJson, deployed)
  appendHistory(paths.historyPath, {
    event: 'deploy',
    status: 'deployed',
    id,
    version: release.version,
    sha: release.sha,
    imageId,
    previousImageId: previous.imageId,
    previousVersion: previous.version,
    previousSha: previous.sha,
    operator: identity,
    at,
    releaseJson: `deployments/${id}/release.json`,
    deployLog: `deployments/${id}/deploy.log`,
    checksOk: true,
  })
  failureContext.historyRecorded = true
  rmSync(pendingPath, { force: true })
  log(`Deployment ${id} completed: version ${release.version}, image ${imageId}`)
  console.log(redact(JSON.stringify(deployed, null, 2)))
}

async function rollback(id) {
  const target = loadRollbackTarget({ deployRoot, id })
  const { record, paths, previousImageId, previousVersion, previousSha } = target
  mkdirSync(deployRoot, { recursive: true })
  mkdirSync(lockPath)
  lockHeld = true
  logPath = paths.deployLog
  failureContext = {
    action: 'rollback',
    id,
    paths,
    previousImageId,
    previousVersion,
    previousSha,
    record,
  }
  const identity = operatorIdentity()
  log(`Rollback target: release ${id}`)
  log(`Recorded previous image: ${previousImageId} (version ${previousVersion ?? 'unknown'}, sha ${previousSha ?? 'unknown'})`)
  log(`Operator: ${identity}`)

  const existingImage = runResult('docker', ['image', 'inspect', previousImageId, '--format', '{{.Id}}'], { silent: true })
  requireValue(existingImage.ok && existingImage.stdout.trim() === previousImageId,
    `Previous image ${previousImageId} is not available locally; refusing to rebuild or pull.`)
  requireValue(existsSync(paths.composeFile), `Missing compose file: ${paths.composeFile}`)
  requireValue(existsSync(paths.envFile), `Missing environment file: ${paths.envFile}`)

  let existingTagImageId = null
  if (typeof previousVersion === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(previousVersion)) {
    const existingTag = runResult('docker', ['image', 'inspect', `racepro:${previousVersion}`, '--format', '{{.Id}}'], { silent: true })
    if (existingTag.ok) existingTagImageId = existingTag.stdout.trim()
  }
  const tag = chooseRollbackTag({ id, previousVersion, existingTagImageId, previousImageId })
  if (existingTagImageId !== previousImageId) run('docker', ['tag', previousImageId, tag])
  const tagVersion = tag.slice('racepro:'.length)
  const envContent = readFileSync(paths.envFile, 'utf8')
  writeFileSync(paths.envFile + '.rollback-bak', envContent, { mode: 0o600 })
  writeFileSync(paths.envFile, updateEnvVersion(envContent, tagVersion), { mode: 0o600 })
  log(`Switching container to ${tag} (${previousImageId}); database, backups and migrations are untouched.`)

  const compose = ['compose', '-f', paths.composeFile, '--project-directory', paths.runtimeDir, '--env-file', paths.envFile]
  await runStream('docker', [...compose, 'up', '-d', '--no-build', '--pull', 'never', '--wait', '--wait-timeout', '90', 'web'])
  const runningId = run('docker', ['inspect', 'racepro-web-1', '--format', '{{.Image}}'])
  requireValue(runningId === previousImageId, 'Running container image ID does not match the rollback image.')
  requireValue(run('docker', ['inspect', 'racepro-web-1', '--format', '{{.State.Health.Status}}']) === 'healthy',
    'Rolled-back container is not healthy.')

  log('Running post-rollback acceptance checks...')
  const logs = readContainerLogs('racepro-web-1', { tail: 500 })
  const publicHost = process.env.PUBLIC_HOST || envValue(envContent, 'PUBLIC_HOST') || 'www.racepro.run'
  const acceptance = await runAcceptanceChecks({
    baseUrl: process.env.RACEPRO_ACCEPTANCE_BASE_URL || `https://${publicHost}`,
    expectedVersion: previousSha && previousVersion ? previousVersion : undefined,
    expectedSha: previousSha || undefined,
    logsText: logs.ok ? logs.text : '',
    logsError: logs.ok ? null : logs.error,
  })
  const at = nowIso()
  log('Acceptance results:\n' + formatAcceptanceLines(acceptance))
  const updated = {
    ...record,
    status: acceptance.ok ? 'rolled_back' : 'rolled_back_unverified',
    updatedAt: at,
    rollback: {
      at,
      operator: identity,
      restoredImageId: previousImageId,
      previousVersion: previousVersion ?? null,
      previousSha: previousSha ?? null,
      tag,
      databaseTouched: false,
      checks: acceptance,
    },
  }
  atomicWriteJson(paths.releaseJson, updated)
  appendHistory(paths.historyPath, {
    event: 'rollback',
    status: updated.status,
    id,
    version: previousVersion ?? null,
    sha: previousSha ?? null,
    imageId: previousImageId,
    fromImageId: record.imageId ?? null,
    operator: identity,
    at,
    releaseJson: `deployments/${id}/release.json`,
    checksOk: acceptance.ok,
  })
  failureContext.historyRecorded = true
  if (!acceptance.ok) {
    failureContext.status = 'rolled_back_unverified'
    throw Error('Post-rollback acceptance checks failed: ' + acceptance.checks.filter(check => !check.ok).map(check => check.name).join(', '))
  }
  log(`Rollback completed: container now runs ${previousImageId} (version ${previousVersion ?? 'unknown'}); database untouched.`)
  console.log(redact(JSON.stringify(updated, null, 2)))
}

async function main() {
  let options
  try {
    options = parseDeployArgs(process.argv.slice(2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
    return
  }
  if (options.help) {
    console.log(USAGE)
    return
  }
  try {
    const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number)
    requireValue(nodeMajor > 22 || (nodeMajor === 22 && nodeMinor >= 16), 'Node.js 22.16 or newer is required.')
    requireValue(run('docker', ['version', '--format', '{{.Server.Version}}'], { silent: true }), 'Docker daemon is unavailable.')
    requireValue(run('docker', ['compose', 'version'], { silent: true }), 'Docker Compose is unavailable.')
    if (options.action === 'deploy') await deploy(options.confirm)
    else await rollback(options.id)
  } catch (error) {
    logError(error.message)
    recordFailure(error)
    process.exitCode = 1
  } finally {
    if (lockHeld) rmSync(lockPath, { recursive: true, force: true })
  }
}

main()
