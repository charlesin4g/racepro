import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fixture } from './fixture.mjs'
import { assertRaceShortIdSchema } from './schema-checks.mjs'
import {
  RACE_SHORT_ID_MAX_ATTEMPTS,
  insertRaceWithShortId,
  isRacePrimaryKeyConflict,
} from './isolated-store.mjs'
import {
  RACE_SHORT_ID_ALPHABET,
  RACE_SHORT_ID_LENGTH,
  generateRaceShortId,
  isLegacyUuidId,
} from '../shared/race-id.mjs'

const upSql = readFileSync(new URL('./race-short-ids-up.sql', import.meta.url), 'utf8')
const downSql = readFileSync(new URL('./race-short-ids-down.sql', import.meta.url), 'utf8')
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const SHORT_ID_PATTERN = new RegExp(`^[${RACE_SHORT_ID_ALPHABET}]{${RACE_SHORT_ID_LENGTH}}$`)
const FK_TABLES = [
  'race_editor',
  'race_import_identities',
  'race_import_evidence',
  'race_reviews',
  'race_groups',
]
const REFERENCE_TABLES = [
  'race_editor',
  'race_import_identities',
  'race_import_evidence',
  'race_reviews',
  'race_groups',
  'race_results',
  'race_photos',
  'race_my_races',
  'race_gear_checklist',
]

function primaryKeyConflict(extra = {}) {
  return Object.assign(Error('duplicate key value violates unique constraint "races_pkey"'), {
    code: '23505',
    constraint: 'races_pkey',
    table: 'races',
    detail: 'Key (id)=(shortid1) already exists.',
    ...extra,
  })
}

test('insertRaceWithShortId：主键冲突重新生成重试、非主键冲突不重试、耗尽后报 500', async () => {
  assert.equal(RACE_SHORT_ID_MAX_ATTEMPTS, 4)
  assert.equal(isRacePrimaryKeyConflict(primaryKeyConflict()), true)
  assert.equal(isRacePrimaryKeyConflict(primaryKeyConflict({ constraint: 'other', table: 'races' })), true)
  assert.equal(isRacePrimaryKeyConflict(Object.assign(Error('dup'), {
    code: '23505', constraint: 'race_import_identities_pkey', table: 'race_import_identities',
  })), false)
  assert.equal(isRacePrimaryKeyConflict(Object.assign(Error('check'), { code: '23514', table: 'races' })), false)
  assert.equal(isRacePrimaryKeyConflict(null), false)

  // 两次撞车主键，第三次成功：生成的 id 依次尝试，返回第三次结果。
  const generated = []
  const tried = []
  let calls = 0
  const result = await insertRaceWithShortId(async (id) => {
    tried.push(id)
    calls += 1
    if (calls <= 2) throw primaryKeyConflict()
    return { id, name: 'ok' }
  }, {
    generate: () => {
      const id = 'race000' + generated.length
      generated.push(id)
      return id
    },
  })
  assert.deepEqual(result, { id: 'race0002', name: 'ok' })
  assert.deepEqual(generated, ['race0000', 'race0001', 'race0002'])
  assert.deepEqual(tried, generated)

  // 非主键冲突（如导入身份唯一键）立即抛出，不生成新 id。
  const nonPk = Object.assign(Error('identity conflict'), {
    code: '23505', constraint: 'race_import_identities_pkey', table: 'race_import_identities',
  })
  let nonPkGenerate = 0
  await assert.rejects(
    () => insertRaceWithShortId(async () => { throw nonPk }, {
      generate: () => { nonPkGenerate += 1; return generateRaceShortId() },
    }),
    (error) => error === nonPk,
  )
  assert.equal(nonPkGenerate, 1)

  // 其它错误立即抛出。
  const other = Object.assign(Error('bad data'), { code: '23514' })
  let otherGenerate = 0
  await assert.rejects(
    () => insertRaceWithShortId(async () => { throw other }, {
      generate: () => { otherGenerate += 1; return generateRaceShortId() },
    }),
    (error) => error === other,
  )
  assert.equal(otherGenerate, 1)

  // 连续 4 次撞车：抛 500「生成赛事 ID 失败，请重试。」，不无限重试。
  let exhaustedGenerate = 0
  let exhaustedAttempts = 0
  await assert.rejects(
    () => insertRaceWithShortId(async () => {
      exhaustedAttempts += 1
      throw primaryKeyConflict()
    }, {
      generate: () => {
        exhaustedGenerate += 1
        return 'conflict' + exhaustedGenerate
      },
    }),
    (error) => error.status === 500 && error.message === '生成赛事 ID 失败，请重试。',
  )
  assert.equal(exhaustedGenerate, 4)
  assert.equal(exhaustedAttempts, 4)

  // 默认生成器返回合法 8 位短码；最多 100 次新建不重复。
  const generatedIds = new Set()
  for (let i = 0; i < 100; i += 1) {
    const created = await insertRaceWithShortId(async (id) => ({ id }))
    assert.match(created.id, SHORT_ID_PATTERN)
    assert.equal(created.id.includes('-'), false)
    assert.equal(isLegacyUuidId(created.id), false)
    generatedIds.add(created.id)
  }
  assert.equal(generatedIds.size, 100)
})

test('短码迁移 SQL：存量 UUID 赛事迁移至 8 位短码、9 处引用一致、外键不变、幂等且可回滚', async (t) => {
  const database = await fixture()
  t.after(() => database.close())

  const oldA = '11111111-1111-4111-8111-111111111111'
  const oldB = '22222222-2222-4222-8222-222222222222'
  const keep = 'keep1234'
  const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  await database.query(
    `INSERT INTO users(id,username,email,display_name,role,password_hash)
     VALUES($1,'short-id-tester','short-id-tester@example.invalid','短码测试','runner','x')`,
    [userId],
  )
  for (const [id, name] of [[oldA, '旧 UUID 赛事 A'], [oldB, '旧 UUID 赛事 B'], [keep, '既有短码赛事']]) {
    await database.query(
      `INSERT INTO races(id,name,name_norm,race_type,status,event_date,location,region)
       VALUES($1,$2,lower($2),'trail','open','2028-05-01','杭州','浙江')`,
      [id, name],
    )
  }
  // 9 张引用表：oldA 各 1 行（覆盖全部引用列），oldB 额外在 race_editor / race_groups / race_results 留行；
  // keep 短码赛事留一行确认不被迁移。
  for (const raceId of [oldA, oldB]) {
    await database.query('INSERT INTO race_editor(race_id,version,hidden) VALUES($1,1,false)', [raceId])
    await database.query(
      `INSERT INTO race_groups(race_id,code,name,distance) VALUES($1,$2,$3,'50km')`,
      [raceId, '50K-' + raceId.slice(0, 1), '50K组-' + raceId.slice(0, 1)],
    )
    await database.query(
      `INSERT INTO race_import_identities(identity_key,race_id) VALUES($1,$2)`,
      ['identity-' + raceId.slice(0, 1), raceId],
    )
    await database.query(
      `INSERT INTO race_import_evidence(race_id,field_name,source_name,observed_value)
       VALUES($1,'name','测试来源','{}'::jsonb)`,
      [raceId],
    )
    await database.query(
      `INSERT INTO race_reviews(user_id,race_id,rating,content) VALUES($1,$2,5,'不错')`,
      [userId, raceId],
    )
    await database.query(
      `INSERT INTO race_results(user_id,race_id,race_name,status) VALUES($1,$2,'成绩-' || $3,'finished')`,
      [userId, raceId, raceId.slice(0, 1)],
    )
    await database.query(
      `INSERT INTO race_photos(user_id,race_id,object_key,content_type,byte_size)
       VALUES($1,$2,'photos/00000000-0000-4000-8000-000000000000/00000000-0000-4000-8000-000000000001.png','image/png',10)`,
      [userId, raceId],
    )
    await database.query(
      `INSERT INTO race_my_races(user_id,race_id,selected_groups) VALUES($1,$2,'["50K"]'::jsonb)`,
      [userId, raceId],
    )
    await database.query(
      `INSERT INTO race_gear_checklist(user_id,race_id,group_name,item) VALUES($1,$2,'50K','头灯')`,
      [userId, raceId],
    )
  }
  await database.query(`INSERT INTO race_editor(race_id,version,hidden) VALUES($1,1,false)`, [keep])

  const foreignKeys = async () => (await database.query(
    `SELECT cl.relname AS table_name, c.conname, pg_get_constraintdef(c.oid) AS definition
     FROM pg_constraint c JOIN pg_class cl ON cl.oid = c.conrelid
     WHERE c.contype = 'f' AND c.confrelid = 'public.races'::regclass
       AND cl.relname = ANY($1::text[])
     ORDER BY c.conname`,
    [FK_TABLES],
  )).rows
  const referenceCounts = async () => {
    const counts = {}
    for (const table of REFERENCE_TABLES) {
      const { rows } = await database.query(
        `SELECT race_id, count(*)::int AS count FROM public.${table}
         GROUP BY race_id ORDER BY race_id`,
      )
      counts[table] = Object.fromEntries(rows.map((row) => [row.race_id, row.count]))
    }
    return counts
  }
  const raceIds = async () => (await database.query('SELECT id FROM public.races ORDER BY id')).rows.map((row) => row.id)
  const redirects = async () => (await database.query(
    'SELECT old_id, new_id FROM public.race_id_redirects ORDER BY old_id',
  )).rows
  const uuidResidue = async () => (await database.query(
    `SELECT count(*)::int AS count FROM public.races WHERE id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'`,
  )).rows[0].count

  const fksBefore = await foreignKeys()
  assert.deepEqual(fksBefore.map((fk) => fk.conname), [
    'race_editor_race_id_fkey',
    'race_groups_race_id_fkey',
    'race_import_evidence_race_id_fkey',
    'race_import_identities_race_id_fkey',
    'race_reviews_race_id_fkey',
  ])
  assert.ok(fksBefore.every((fk) => /FOREIGN KEY \(race_id\) REFERENCES races\(id\)/.test(fk.definition)))
  const countsBefore = await referenceCounts()
  for (const table of REFERENCE_TABLES) assert.equal(countsBefore[table][oldA], 1, table)

  // 第一次 up：迁移所有 UUID，映射完整且短码合法、互不冲突，非 UUID 赛事不变。
  await database.query(upSql)
  const first = await redirects()
  assert.equal(first.length, 2)
  const mapping = Object.fromEntries(first.map((row) => [row.old_id, row.new_id]))
  assert.deepEqual(Object.keys(mapping), [oldA, oldB])
  const newA = mapping[oldA]
  const newB = mapping[oldB]
  for (const [oldId, newId] of Object.entries(mapping)) {
    assert.match(newId, SHORT_ID_PATTERN)
    assert.equal(newId.length, 8)
    assert.equal(newId.includes('-'), false)
    assert.notEqual(newId, oldId)
    assert.equal(isLegacyUuidId(newId), false)
  }
  assert.notEqual(newA, newB)
  assert.notEqual(newA, keep)
  assert.notEqual(newB, keep)
  assert.equal(await uuidResidue(), 0)
  assert.deepEqual(await raceIds(), [newA, newB, keep].sort())

  const countsAfterUp = await referenceCounts()
  for (const table of REFERENCE_TABLES) {
    assert.equal(countsAfterUp[table][oldA] ?? 0, 0, `${table} 不应残留旧 UUID A`)
    assert.equal(countsAfterUp[table][oldB] ?? 0, 0, `${table} 不应残留旧 UUID B`)
    assert.equal(countsAfterUp[table][newA], 1, `${table} 引用 A 计数`)
    assert.equal(countsAfterUp[table][newB], 1, `${table} 引用 B 计数`)
  }
  assert.equal(countsAfterUp.race_editor[keep], 1)
  assert.deepEqual(await foreignKeys(), fksBefore)

  // 第二次 up：幂等，不重新生成映射、不改变引用。
  await database.query(upSql)
  assert.deepEqual(await redirects(), first)
  assert.deepEqual(await raceIds(), [newA, newB, keep].sort())
  assert.deepEqual(await referenceCounts(), countsAfterUp)
  assert.deepEqual(await foreignKeys(), fksBefore)
  assert.equal(await uuidResidue(), 0)

  // down：恢复旧 UUID 与引用、还原外键、删除映射表；重复执行幂等。
  await database.query(downSql)
  assert.equal((await database.query(`SELECT to_regclass('public.race_id_redirects') AS name`)).rows[0].name, null)
  assert.deepEqual(await raceIds(), [oldA, oldB, keep].sort())
  assert.deepEqual(await referenceCounts(), countsBefore)
  assert.deepEqual(await foreignKeys(), fksBefore)
  await database.query(downSql)
  assert.equal((await database.query(`SELECT to_regclass('public.race_id_redirects') AS name`)).rows[0].name, null)
  assert.deepEqual(await raceIds(), [oldA, oldB, keep].sort())
  assert.deepEqual(await foreignKeys(), fksBefore)

  // 回滚后再次 up：仍可重复迁移，新的映射同样完整一致。
  await database.query(upSql)
  const second = await redirects()
  assert.equal(second.length, 2)
  const secondMapping = Object.fromEntries(second.map((row) => [row.old_id, row.new_id]))
  assert.deepEqual(Object.keys(secondMapping), [oldA, oldB])
  for (const newId of Object.values(secondMapping)) {
    assert.match(newId, SHORT_ID_PATTERN)
    assert.notEqual(newId, newA)
    assert.notEqual(newId, newB)
  }
  assert.equal(await uuidResidue(), 0)
  assert.deepEqual(await raceIds(), [secondMapping[oldA], secondMapping[oldB], keep].sort())
  const countsAfterSecondUp = await referenceCounts()
  for (const [oldId, newId] of Object.entries(secondMapping)) {
    for (const table of REFERENCE_TABLES) {
      assert.equal(countsAfterSecondUp[table][oldId] ?? 0, 0, table)
      assert.equal(countsAfterSecondUp[table][newId], 1, table)
    }
  }
  assert.deepEqual(await foreignKeys(), fksBefore)
})

test('assertRaceShortIdSchema：缺表、缺约束、races 残留 UUID 时拒绝', async (t) => {
  const database = await fixture()
  t.after(() => database.close())

  await assertRaceShortIdSchema(database)

  const oldId = '33333333-3333-4333-8333-333333333333'
  await database.query(
    `INSERT INTO races(id,name,name_norm,race_type,status,event_date) VALUES($1,'残留','残留','trail','open','2028-05-01')`,
    [oldId],
  )
  await assert.rejects(() => assertRaceShortIdSchema(database), /still contains 1 legacy UUID race id\(s\)/)
  await database.query('DELETE FROM public.races WHERE id=$1', [oldId])
  await assertRaceShortIdSchema(database)

  await database.query('ALTER TABLE public.race_id_redirects DROP CONSTRAINT race_id_redirects_new_id_key')
  await assert.rejects(
    () => assertRaceShortIdSchema(database),
    /constraints must keep PRIMARY KEY \(old_id\) and UNIQUE \(new_id\)/,
  )

  await database.query('DROP TABLE public.race_id_redirects')
  await assert.rejects(
    () => assertRaceShortIdSchema(database),
    /Missing public\.race_id_redirects table\. Apply backend\/race-short-ids-up\.sql/,
  )
})

test('迁移 SQL 文件包含事务超时与安全设置', () => {
  for (const sql of [upSql, downSql]) {
    assert.match(sql, /BEGIN;/)
    assert.match(sql, /COMMIT;/)
    assert.match(sql, /SET LOCAL lock_timeout = '2s'/)
    assert.match(sql, /SET LOCAL statement_timeout = '300s'/)
  }
  assert.ok(UUID_PATTERN.test('11111111-1111-4111-8111-111111111111'))
  assert.equal(isLegacyUuidId('11111111-1111-4111-8111-111111111111'), true)
})
