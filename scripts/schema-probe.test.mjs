import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fixture } from '../backend/fixture.mjs'
import { probeDatabase } from './schema-probe.mjs'

const statusMap = JSON.parse(readFileSync(new URL('../backend/status.json', import.meta.url), 'utf8'))
const probeScript = resolve(import.meta.dirname, 'schema-probe.mjs')

function runProbe(database) {
  return new Promise((resolvePromise) => {
    const child = spawn(process.execPath, [probeScript], {
      env: {
        ...process.env,
        RACEPRO_DB_HOST: '127.0.0.1',
        RACEPRO_DB_PORT: String(database.env.RACEPRO_TEST_PORT),
        RACEPRO_DB_NAME: 'racepro_test',
        RACEPRO_DB_USER: 'race_test',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => { stdout += chunk })
    child.stderr.on('data', (chunk) => { stderr += chunk })
    child.on('close', (code) => resolvePromise({ code, stdout, stderr }))
  })
}

test('schema-probe CLI emits the JSON probe result on stdout', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  const result = await runProbe(database)
  assert.equal(result.code, 0, result.stderr)
  const parsed = JSON.parse(result.stdout.trim().split('\n').at(-1))
  assert.equal(parsed.ok, true)
  assert.equal(parsed.readOnly, true)
  assert.match(parsed.schema.hash, /^[a-f0-9]{64}$/)
  assert.equal(parsed.checks.length, 12)
  assert.doesNotMatch(result.stderr, /PostgreSQL source/)
  assert.doesNotMatch(result.stderr, /127\.0\.0\.1|racepro_test/)
})

test('schema-probe CLI fails closed with a non-zero exit when schema checks fail', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  await database.query('DROP TABLE public.race_photos')
  const result = await runProbe(database)
  assert.equal(result.code, 1)
  assert.match(result.stderr, /Missing public\.race_photos table/)
  assert.equal(result.stdout.trim(), '')
})

test('probeDatabase runs shared schema checks and read queries inside a read-only transaction', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  await database.query('BEGIN TRANSACTION READ ONLY')
  try {
    const result = await probeDatabase(database, { statusMap })
    assert.equal(result.ok, true)
    assert.equal(result.readOnly, true)
    assert.deepEqual(result.checks.map((check) => [check.name, check.ok]), [
      ['results', true],
      ['photos', true],
      ['profile', true],
      ['roles', true],
      ['trainings', true],
      ['my-races', true],
      ['accounts', true],
      ['reviews', true],
      ['gear', true],
      ['short-ids', true],
      ['race-refresh', true],
      ['public_admin_reads', true],
    ])
    assert.match(result.schema.hash, /^[a-f0-9]{64}$/)
    assert.equal(result.schema.snapshot.schema, 'public')
    assert.match(result.summary, /results ok.*public\/admin reads ok/s)
  } finally {
    await database.query('ROLLBACK')
  }
})

test('probeDatabase refuses to continue outside a read-only transaction', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  await assert.rejects(
    () => probeDatabase(database, { statusMap }),
    /read-only transaction/,
  )
})

test('probeDatabase fails closed when a required schema check fails', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  await database.query('DROP TABLE public.race_photos')
  await database.query('BEGIN TRANSACTION READ ONLY')
  try {
    await assert.rejects(
      () => probeDatabase(database, { statusMap }),
      (error) => {
        assert.match(error.message, /Missing public\.race_photos table/)
        assert.deepEqual(error.checks.map((check) => [check.name, check.ok]), [['results', true], ['photos', false]])
        return true
      },
    )
  } finally {
    await database.query('ROLLBACK')
  }
})
