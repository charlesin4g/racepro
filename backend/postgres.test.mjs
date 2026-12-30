import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { target } from './postgres.mjs'

const DB_ENV_KEYS = [
  'RACEPRO_DB_HOST',
  'RACEPRO_DB_PORT',
  'RACEPRO_DB_NAME',
  'RACEPRO_DB_USER',
  'RACEPRO_DB_PASSWORD',
  'PGPASSFILE',
  'PGPASSWORD',
]

function withDatabaseEnv(t, values) {
  const saved = new Map(DB_ENV_KEYS.map((key) => [key, process.env[key]]))
  for (const key of DB_ENV_KEYS) delete process.env[key]
  Object.assign(process.env, values)
  t.after(() => {
    for (const key of DB_ENV_KEYS) {
      if (saved.get(key) === undefined) delete process.env[key]
      else process.env[key] = saved.get(key)
    }
  })
}

test('target resolves PGPASSFILE through an async password function for pg', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'racepro-pgpass-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'pgpass')
  writeFileSync(file, 'db.example:5433:racedb:raceuser:pgpass-secret\n', { mode: 0o600 })
  chmodSync(file, 0o600)
  withDatabaseEnv(t, {
    RACEPRO_DB_HOST: 'db.example',
    RACEPRO_DB_PORT: '5433',
    RACEPRO_DB_NAME: 'racedb',
    RACEPRO_DB_USER: 'raceuser',
    PGPASSFILE: file,
  })
  const config = target()
  assert.equal(typeof config.password, 'function')
  assert.equal(await config.password(), 'pgpass-secret')
  assert.equal(JSON.stringify(config).includes('pgpass-secret'), false)

  process.env.PGPASSFILE = join(dir, 'missing-pgpass')
  assert.equal(await config.password(), undefined)
})

test('target still prefers an explicit RACEPRO_DB_PASSWORD without pgpass lookup', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'racepro-pgpass-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  withDatabaseEnv(t, {
    RACEPRO_DB_HOST: 'db.example',
    RACEPRO_DB_PORT: '5433',
    RACEPRO_DB_NAME: 'racedb',
    RACEPRO_DB_USER: 'raceuser',
    RACEPRO_DB_PASSWORD: 'explicit-secret',
    PGPASSFILE: join(dir, 'pgpass'),
  })
  const config = target()
  assert.equal(config.password, 'explicit-secret')
})
