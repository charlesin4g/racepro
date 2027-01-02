import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fixture } from './fixture.mjs'
import {
  assertEditorSchema,
  assertGearSchema,
  assertProfileSchema,
  assertRaceRefreshSchema,
  assertResultsSchema,
  assertRolesSchema,
  runSchemaChecks,
  captureSchemaSnapshot,
  formatSchemaChecks,
} from './schema-checks.mjs'

test('shared schema checks report results, photos, profile and roles', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  const checks = await runSchemaChecks(database)
  assert.deepEqual(checks.map((check) => check.name),
    ['results', 'photos', 'profile', 'roles', 'trainings', 'my-races', 'accounts', 'reviews', 'gear', 'short-ids', 'race-refresh'])
  assert.ok(checks.every((check) => check.ok))
  assert.equal(checks.find((check) => check.name === 'results').table, 'public.race_results')
  assert.equal(checks.find((check) => check.name === 'profile').table, 'public.racepro_profiles')
  assert.equal(checks.find((check) => check.name === 'roles').table, 'public.users')
  assert.equal(checks.find((check) => check.name === 'my-races').table, 'public.race_my_races')
  assert.equal(checks.find((check) => check.name === 'accounts').table, 'public.user_sessions')
  assert.equal(checks.find((check) => check.name === 'reviews').table, 'public.race_reviews')
  assert.equal(checks.find((check) => check.name === 'gear').table, 'public.race_gear')
  assert.equal(checks.find((check) => check.name === 'short-ids').table, 'public.race_id_redirects')
  assert.equal(checks.find((check) => check.name === 'race-refresh').table, 'public.race_refresh_requests')
  assert.match(formatSchemaChecks(checks),
    /results ok.*photos ok.*profile ok.*roles ok.*trainings ok.*my-races ok.*accounts ok.*reviews ok.*gear ok.*short-ids ok.*race-refresh ok/s)
})

test('race refresh schema check requires table, columns, status constraint and both indexes', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  await assertRaceRefreshSchema(database)

  await database.query('DROP INDEX public.race_refresh_requests_active_idx')
  await assert.rejects(
    () => assertRaceRefreshSchema(database),
    /Missing unique public\.race_refresh_requests_active_idx index.*race-refresh-up\.sql/,
  )
  await database.query('DROP TABLE public.race_refresh_requests')
  await assert.rejects(
    () => assertRaceRefreshSchema(database),
    /Missing public\.race_refresh_requests table\. Apply backend\/race-refresh-up\.sql/,
  )
  const upSql = readFileSync(new URL('./race-refresh-up.sql', import.meta.url), 'utf8')
  await database.query(upSql)
  await database.query(upSql)
  await assertRaceRefreshSchema(database)
  await database.query('ALTER TABLE public.race_refresh_requests DROP COLUMN error')
  await assert.rejects(
    () => assertRaceRefreshSchema(database),
    /Incompatible public\.race_refresh_requests schema.*error.*race-refresh-up\.sql/s,
  )
})

test('profile schema check rejects missing table/columns and wrong types', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  await database.query('ALTER TABLE public.racepro_profiles DROP COLUMN itra_id')
  await assert.rejects(() => assertProfileSchema(database), /Incompatible public\.racepro_profiles schema.*itra_id.*profile-up\.sql/s)
  await database.query('DROP TABLE public.racepro_profiles')
  await assert.rejects(() => assertProfileSchema(database), /Missing public\.racepro_profiles table\. Apply backend\/profile-up\.sql/)
})

test('roles schema check requires role columns and the case-insensitive username index', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  await assertRolesSchema(database)
  await database.query('DROP INDEX public.users_username_lower_key')
  await assert.rejects(() => assertRolesSchema(database), /Missing public\.users_username_lower_key index.*roles-up\.sql/)
  await database.query('ALTER TABLE public.users DROP COLUMN role')
  await assert.rejects(() => assertRolesSchema(database), /Incompatible public\.users schema.*role.*users/)
})

test('roles schema check accepts legacy citext username and email columns', async () => {
  const columns = [
    ['id', 'uuid', 'uuid'],
    ['username', 'USER-DEFINED', 'citext'],
    ['email', 'USER-DEFINED', 'citext'],
    ['display_name', 'text', 'text'],
    ['role', 'text', 'text'],
    ['password_hash', 'text', 'text'],
  ].map(([column_name, data_type, udt_name]) => ({ column_name, data_type, udt_name }))
  function poolFor(rows) {
    return {
      query: async (sql) => {
        if (/information_schema\.columns/.test(sql)) return { rows }
        if (/pg_indexes/.test(sql)) return { rows: [{ indexname: 'users_username_lower_key' }] }
        throw Error('Unexpected schema query: ' + sql)
      },
    }
  }
  const summary = await assertRolesSchema(poolFor(columns))
  assert.equal(summary.table, 'public.users')
  assert.deepEqual(summary.indexes, ['users_username_lower_key'])

  const unsupported = columns.map((row) => row.column_name === 'username'
    ? { ...row, data_type: 'character varying', udt_name: 'varchar' }
    : row)
  await assert.rejects(
    () => assertRolesSchema(poolFor(unsupported)),
    /Incompatible public\.users schema.*username=varchar.*users/,
  )
})

test('roles schema check accepts legacy citext username/email in PGlite and rejects citext on other columns', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  // PGlite 不带 citext 扩展，用同名自定义类型模拟生产历史列：
  // information_schema 会报告 data_type=USER-DEFINED、udt_name=citext。
  await database.query("CREATE TYPE citext AS ENUM ('placeholder')")
  await database.query('DROP INDEX public.users_username_lower_key')
  await database.query(`ALTER TABLE public.users
    ALTER COLUMN username TYPE citext USING NULL::citext,
    ALTER COLUMN email TYPE citext USING NULL::citext`)
  await database.query('CREATE INDEX users_username_lower_key ON public.users (username)')
  const checks = await runSchemaChecks(database)
  assert.ok(checks.every((check) => check.ok))
  await database.query('ALTER TABLE public.users ALTER COLUMN display_name TYPE citext USING NULL::citext')
  await assert.rejects(
    () => assertRolesSchema(database),
    /Incompatible public\.users schema.*display_name=citext.*users/s,
  )
})

test('roles schema check still rejects non-text types for legacy text columns', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  await database.query('DROP INDEX public.users_username_lower_key')
  await database.query('ALTER TABLE public.users ALTER COLUMN username TYPE varchar(64) USING username::varchar(64)')
  await database.query('CREATE INDEX users_username_lower_key ON public.users (username)')
  await assert.rejects(
    () => assertRolesSchema(database),
    /Incompatible public\.users schema.*username=varchar.*users/s,
  )
})

test('runSchemaChecks stops at the first failure and attaches completed checks', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  await database.query('DROP TABLE public.race_photos')
  const seen = []
  await assert.rejects(
    () => runSchemaChecks(database, { onResult: (result) => seen.push(result) }),
    (error) => {
      assert.match(error.message, /Missing public\.race_photos table/)
      assert.deepEqual(error.checks.map((check) => [check.name, check.ok]), [['results', true], ['photos', false]])
      return true
    },
  )
  assert.deepEqual(seen.map((check) => [check.name, check.ok]), [['results', true], ['photos', false]])
})

test('results schema requires race_id and results-up.sql adds it to legacy tables', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  await database.query('ALTER TABLE public.race_results DROP COLUMN race_id')
  await assert.rejects(
    () => assertResultsSchema(database),
    /Incompatible public\.race_results schema.*race_id.*results-up\.sql/s,
  )
  const migration = readFileSync(new URL('./results-up.sql', import.meta.url), 'utf8')
  await database.query(migration)
  await database.query(migration)
  await assertResultsSchema(database)
  assert.equal((await database.query(
    `SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='race_results' AND column_name='race_id'`)).rows.length, 1)
})

test('schema checks cover editor details, recommendation and AI import evidence tables', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  const migration = name => readFileSync(new URL('./' + name, import.meta.url), 'utf8')
  await assertEditorSchema(database)

  await database.query('ALTER TABLE public.race_editor DROP COLUMN organizations')
  await assert.rejects(
    () => assertGearSchema(database),
    /Incompatible public\.race_editor schema.*organizations.*backend\/editor-details\.sql/s,
  )
  await database.query(migration('editor-details.sql'))
  await assertGearSchema(database)

  await database.query('ALTER TABLE public.race_editor DROP COLUMN recommendation_stars')
  await assert.rejects(
    () => assertGearSchema(database),
    /Incompatible public\.race_editor schema.*recommendation_stars.*backend\/editor-review-recommendation\.sql/s,
  )
  await database.query(migration('editor-review-recommendation.sql'))
  await assertGearSchema(database)

  await database.query('ALTER TABLE public.race_groups DROP COLUMN editor_options')
  await assert.rejects(
    () => assertEditorSchema(database),
    /Incompatible public\.race_groups schema.*editor_options.*backend\/editor-details\.sql/s,
  )
  await database.query(migration('editor-details.sql'))
  await assertEditorSchema(database)

  await database.query('DROP TABLE public.race_import_evidence')
  await assert.rejects(
    () => assertGearSchema(database),
    /Missing public\.race_import_evidence table.*backend\/editor-ai-import\.sql/,
  )
  await database.query(migration('editor-ai-import.sql'))
  await assertGearSchema(database)

  await database.query('DROP TABLE public.race_import_identities')
  await assert.rejects(
    () => assertGearSchema(database),
    /Missing public\.race_import_identities table.*backend\/editor-ai-import\.sql/,
  )
  await database.query(migration('editor-ai-import.sql'))
  await assertGearSchema(database)

  await database.query('DROP TABLE public.ai_import_keys_v2')
  await assert.rejects(
    () => assertGearSchema(database),
    /Missing public\.ai_import_keys_v2 table.*backend\/editor-details\.sql/,
  )
})

test('schema snapshot is metadata-only and deterministic for an unchanged schema', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  const first = await captureSchemaSnapshot(database)
  const second = await captureSchemaSnapshot(database)
  assert.equal(first.hash, second.hash)
  assert.match(first.hash, /^[a-f0-9]{64}$/)
  assert.ok(first.tableCount > 0 && first.columnCount > 0)
  assert.ok(first.snapshot.tables.race_results.some((column) => column.name === 'rank_overall_net'))
  assert.ok(first.snapshot.indexes.some((index) => index.name === 'users_username_lower_key'))
  assert.equal(JSON.stringify(first.snapshot).includes('rows'), false)
  await database.query('ALTER TABLE public.race_results ADD COLUMN snapshot_marker text')
  const changed = await captureSchemaSnapshot(database)
  assert.notEqual(changed.hash, first.hash)
})
