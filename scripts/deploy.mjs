#!/usr/bin/env node
import { randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'

const root = resolve(import.meta.dirname, '..')
const deployRoot = process.env.RACEPRO_DEPLOY_ROOT || '/data1/docker/racepro'
const lockPath = join(deployRoot, '.racepro-deploy.lock')
const pendingPath = join(deployRoot, '.racepro-pending-release.json')
const args = process.argv.slice(2)
const deploy = args.includes('--deploy')
if (args.some(arg => arg !== '--deploy')) {
  console.error('Usage: node scripts/deploy.mjs [--deploy]')
  process.exit(2)
}

function run(command, commandArgs, options = {}) {
  const output = execFileSync(command, commandArgs, { cwd: root, encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'], ...options })
  return typeof output === 'string' ? output.trim() : ''
}
function requireValue(value, message) {
  if (!value) throw Error(message)
  return value
}
function lastJson(output) {
  const line = output.split(/\r?\n/).reverse().find(value => value.startsWith('{') && value.endsWith('}'))
  return JSON.parse(requireValue(line, 'Expected the final command output to contain a JSON result.'))
}
async function ask(question) {
  return (await terminal.question(question)).trim()
}
function hostEnv() {
  const container = JSON.parse(run('docker', ['inspect', 'racepro-web-1']))[0]
  const current = Object.fromEntries((container.Config.Env || []).map(item => {
    const at = item.indexOf('=')
    return [item.slice(0, at), item.slice(at + 1)]
  }))
  if (!process.env.PUBLIC_HOST && current.PUBLIC_HOST)
    process.env.PUBLIC_HOST = current.PUBLIC_HOST
  const pgpassMount = (container.Mounts || []).find(mount => mount.Destination === current.PGPASSFILE)
  const inferred = JSON.parse(run('docker', ['exec', 'racepro-web-1', 'node', '--input-type=module', '-e',
    "import('./backend/postgres.mjs').then(m=>console.log(JSON.stringify(typeof m.target==='function'?m.target():m.target)))"]))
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

let lockHeld = false
const terminal = createInterface({ input: stdin, output: stdout })
try {
  const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number)
  requireValue(nodeMajor > 22 || (nodeMajor === 22 && nodeMinor >= 16), 'Node.js 22.16 or newer is required.')
  requireValue(run('git', ['symbolic-ref', '--short', 'HEAD']) === 'main', 'Run this from a clean, full main checkout.')
  requireValue(run('git', ['rev-parse', '--is-shallow-repository']) === 'false', 'A full Git history is required.')
  requireValue(run('git', ['status', '--porcelain', '--untracked-files=all']) === '', 'Commit or remove all working tree changes first.')
  requireValue(run('docker', ['version', '--format', '{{.Server.Version}}']), 'Docker daemon is unavailable.')
  requireValue(run('docker', ['compose', 'version']), 'Docker Compose is unavailable.')

  requireValue(deploy, 'Pass --deploy to build and deploy. The script will prompt for database-owner and rollout confirmation.')
  mkdirSync(deployRoot, { recursive: true })
  mkdirSync(lockPath)
  lockHeld = true
  const pending = existsSync(pendingPath) ? JSON.parse(readFileSync(pendingPath, 'utf8')) : null
  run('git', ['fetch', 'origin', 'main'], { stdio: 'inherit' })
  if (!pending) requireValue(run('git', ['rev-parse', 'refs/remotes/origin/main']) === run('git', ['rev-parse', 'refs/heads/main']),
    'Local main is not current with origin/main; update and review it before release.')
  const now = new Date()
  const stamp = now.toISOString().replace(/[-:T]/g, '').slice(0, 14)
  const id = pending?.id || `prod-${stamp}-${randomBytes(3).toString('hex')}`
  const base = pending?.base || run('git', ['rev-parse', 'refs/heads/main'])
  if (!pending) writeFileSync(pendingPath, JSON.stringify({ id, base }, null, 2) + '\n', { mode: 0o600 })
  console.log(`Release ID: ${id}\nBaseline SHA: ${base}`)
  const confirmedHostEnv = hostEnv()
  const previous = run('docker', ['inspect', 'racepro-web-1', '--format', '{{.Image}}'])
  requireValue(run('docker', ['inspect', 'racepro-web-1', '--format', '{{.State.Health.Status}}']) === 'healthy', 'Current RacePro container is not healthy; stop and investigate before rollout.')
  requireValue(run('docker', ['image', 'inspect', previous, '--format', '{{.Id}}']) === previous,
    'Current RacePro image is unavailable locally; no verified rollback image is present.')
  console.log('Installing the locked PostgreSQL client dependency...')
  run('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], { cwd: join(root, 'backend'), stdio: 'inherit' })
  console.log('Checking database compatibility with read-only public and admin queries...')
  run(process.execPath, ['--input-type=module', '-e', `
      import { createRequire } from 'node:module';
      import { resolve } from 'node:path';
      import { target } from './backend/postgres.mjs';
      import { publicStore } from './backend/public-store.mjs';
      import { readFileSync } from 'node:fs';
      const require = createRequire(resolve('./backend/package.json'));
      const { Pool } = require('pg');
      const pool = new Pool({ ...target(), options: '-c default_transaction_read_only=on -c statement_timeout=10000' });
      try {
        const store = await publicStore(pool, JSON.parse(readFileSync('./backend/status.json','utf8')));
        await store.list(false);
        await store.list(true);
        console.log('Database schema supports current public and admin read queries.');
      } finally { await pool.end(); }
    `], { env: confirmedHostEnv, stdio: 'inherit' })

  const dbOwner = await ask(`Database owner: confirm this database is compatible with this release [type ${id}]: `)
  requireValue(dbOwner === id, 'Database compatibility was not confirmed; deployment stopped.')

  console.log('Applying the idempotent race photos schema migration...')
  run('psql', ['-v', 'ON_ERROR_STOP=1', '-f', join(root, 'backend/photos-up.sql')], {
    env: confirmedHostEnv,
    stdio: 'inherit',
  })

  const releaseArgs = ['scripts/release.mjs', 'prepare', id, base]
  if (process.env.RACEPRO_PUBLISHED_VERSION) releaseArgs.push(process.env.RACEPRO_PUBLISHED_VERSION)
  const release = JSON.parse(run(process.execPath, releaseArgs))
  run('git', ['push', 'origin', 'main'], { stdio: 'inherit' })
  requireValue(run('git', ['rev-parse', 'refs/remotes/origin/main']) === release.sha,
    'The release commit was not confirmed on origin/main.')

  const staged = lastJson(run(process.execPath, ['stage.mjs', id, base, 'admin']))
  requireValue(staged.version === release.version && staged.sha === release.sha, 'Staged release metadata does not match the release commit.')
  run('docker', ['build', '--pull=false', '-t', `racepro:${release.version}`, staged.out], { stdio: 'inherit' })
  rmSync(resolve(staged.out, '..'), { recursive: true, force: true })
  const imageId = run('docker', ['image', 'inspect', `racepro:${release.version}`, '--format', '{{.Id}}'])

  const pgpassPath = requireValue(process.env.PGPASSFILE, 'PGPASSFILE must point to the mounted database password file.')
  const webPort = process.env.WEB_PORT || '8787'
  const bindIp = requireValue(process.env.SERVER_BIND_IP, 'Set SERVER_BIND_IP to the server bind IP.')
  const publicHost = process.env.PUBLIC_HOST || 'www.racepro.run'
  const runtimeDir = join(deployRoot, 'deployments', id)
  mkdirSync(runtimeDir, { recursive: true })
  writeFileSync(join(runtimeDir, 'compose.yaml'), readFileSync(join(root, 'compose.yaml')))
  const envFile = join(runtimeDir, '.env')
  writeFileSync(envFile, `VERSION=${release.version}\nENTRYPOINT_FILE=admin.mjs\nSERVER_BIND_IP=${bindIp}\nWEB_PORT=${webPort}\nPGPASS_PATH=${pgpassPath}\nPUBLIC_HOST=${publicHost}\nRUSTFS_API_URL=${process.env.RUSTFS_API_URL || ''}\nRUSTFS_ACCESS_KEY=${process.env.RUSTFS_ACCESS_KEY || ''}\nRUSTFS_SECRET_KEY=${process.env.RUSTFS_SECRET_KEY || ''}\nRUSTFS_BUCKET=${process.env.RUSTFS_BUCKET || 'racepro'}\nRUSTFS_REGION=${process.env.RUSTFS_REGION || 'us-east-1'}\nRACEPRO_DB_HOST=${confirmedHostEnv.RACEPRO_DB_HOST}\nRACEPRO_DB_PORT=${confirmedHostEnv.RACEPRO_DB_PORT}\nRACEPRO_DB_NAME=${confirmedHostEnv.RACEPRO_DB_NAME}\nRACEPRO_DB_USER=${confirmedHostEnv.RACEPRO_DB_USER}\n`)
  chmodSync(envFile, 0o600)

  const record = { id, base, sha: release.sha, version: release.version, imageId, previousImageId: previous, sourceDigest: staged.sourceDigest, database: { host: confirmedHostEnv.RACEPRO_DB_HOST, port: confirmedHostEnv.RACEPRO_DB_PORT, name: confirmedHostEnv.RACEPRO_DB_NAME, user: confirmedHostEnv.RACEPRO_DB_USER }, createdAt: new Date().toISOString() }
  writeFileSync(join(runtimeDir, 'release.json'), JSON.stringify(record, null, 2) + '\n', { mode: 0o600 })
  const compose = ['compose', '-f', join(runtimeDir, 'compose.yaml'), '--project-directory', runtimeDir, '--env-file', envFile]
  run('docker', [...compose, 'up', '-d', '--no-build', '--pull', 'never', '--wait', '--wait-timeout', '90', 'web'], { stdio: 'inherit' })
  const runningId = run('docker', ['inspect', 'racepro-web-1', '--format', '{{.Image}}'])
  requireValue(runningId === imageId, 'Running container image ID does not match the built image.')
  const deployed = { ...record, status: 'deployed', deployedAt: new Date().toISOString() }
  writeFileSync(join(runtimeDir, 'release.json'), JSON.stringify(deployed, null, 2) + '\n')
  rmSync(pendingPath, { force: true })
  console.log(JSON.stringify(deployed, null, 2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  terminal.close()
  if (lockHeld) rmSync(lockPath, { recursive: true, force: true })
}
