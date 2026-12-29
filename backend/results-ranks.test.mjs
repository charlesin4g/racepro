import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fixture } from './fixture.mjs'
import { buildResultInput } from './results.mjs'
import { isolatedStore } from './isolated-store.mjs'
import { assertResultsSchema } from './results-schema.mjs'

const fields = ['rankOverallGun', 'rankOverallNet', 'rankGenderGun', 'rankGenderNet', 'totalOverall', 'totalGender', 'totalGroup']
const columns = ['rank_overall_gun', 'rank_overall_net', 'rank_gender_gun', 'rank_gender_net', 'total_overall', 'total_gender', 'total_group']
const input = (data = {}, current = {}) => buildResultInput({ raceName: '赛事', ...data }, current)

test('名次输入边界、合并、冲突和越野隔离', () => {
  for (const field of fields) {
    for (const value of [0, -1, 1.5, true, {}, 'abc', '1e2', 2147483648]) {
      assert.throws(() => input({ [field]: value }), error => error.status === 422 && /名次|人数/.test(error.message))
    }
    for (const value of [null, undefined, '', '  ']) assert.equal(input({ [field]: value })[field], null)
    assert.equal(input({ [field]: '2147483647' })[field], 2147483647)
    assert.throws(() => input({ raceType: 'trail', [field]: 1 }), error => error.status === 422 && /越野/.test(error.message))
  }
  for (const [rank, total] of [['rankOverallGun', 'totalOverall'], ['rankOverallNet', 'totalOverall'], ['rankGenderGun', 'totalGender'], ['rankGenderNet', 'totalGender'], ['rankGroup', 'totalGroup']]) {
    assert.equal(input({ [rank]: 2 })[rank], 2)
    assert.equal(input({ [total]: 2 })[total], 2)
    assert.equal(input({ [rank]: 2, [total]: 2 })[rank], 2)
    assert.throws(() => input({ [rank]: 3, [total]: 2 }), error => error.status === 422 && /不能大于/.test(error.message))
    assert.throws(() => input({ [total]: 1 }, input({ [rank]: 2 })), error => error.status === 422 && /不能大于/.test(error.message))
  }
  assert.throws(() => input({ rankOverall: 3, rankOverallNet: 4 }), /不一致/)
  assert.throws(() => input({ rankGender: 3, rankGenderNet: null }), /不一致/)
  assert.equal(input({ rankOverall: 3, rankOverallNet: '3' }).rankOverallNet, 3)
  const previous = input({ rankOverall: 5, rankGender: 3 })
  const cleared = input({ rankOverallNet: null, rankGenderNet: '' }, previous)
  assert.equal(cleared.rankOverall, null)
  assert.equal(cleared.rankGender, null)
  assert.equal(input({}, cleared).rankOverallNet, null)
  assert.equal(input({ rankOverall: 8 }, previous).rankOverallNet, 8)
  const trail = input({ raceType: 'trail', rankOverall: 8, rankGender: 3, rankGroup: 1 })
  assert.equal(trail.rankOverall, 8)
  assert.equal(trail.rankOverallNet, null)
  assert.throws(() => input({ raceType: 'trail' }, previous), /越野/)
})

test('名次迁移幂等、约束及存储兼容', async () => {
  const db = await fixture()
  try {
    const user = (await db.query("INSERT INTO users(username,email,display_name,password_hash) VALUES ('rank','rank@example.test','rank','x') RETURNING id")).rows[0].id
    const migration = readFileSync(new URL('./results-up.sql', import.meta.url), 'utf8')
    await db.query("INSERT INTO race_results(user_id,race_name,race_type,rank_overall,rank_gender) VALUES ($1,'road','marathon',12,4),($1,'trail','trail',8,2),($1,'unknown',NULL,7,3)", [user])
    await db.query(migration)
    let rows = (await db.query('SELECT race_name,rank_overall_net,rank_gender_net,rank_overall_gun FROM race_results ORDER BY race_name')).rows
    assert.deepEqual(rows.map(r => [r.race_name, r.rank_overall_net, r.rank_gender_net, r.rank_overall_gun]), [['road',12,4,null], ['trail',null,null,null], ['unknown',7,3,null]])
    await db.query("UPDATE race_results SET rank_overall_net=9,rank_gender_net=2 WHERE race_name='road'")
    await db.query(migration)
    await db.query(migration)
    assert.deepEqual((await db.query("SELECT rank_overall_net,rank_gender_net FROM race_results WHERE race_name='road'")).rows[0], { rank_overall_net: 9, rank_gender_net: 2 })
    for (const column of columns) await assert.rejects(db.query(`UPDATE race_results SET ${column}=0 WHERE race_name='road'`), /check constraint/)
    const store = isolatedStore({ query: db.query }, null, false)
    let road = (await store.listResults(user)).find(r => r.raceName === 'road')
    assert.equal(road.rankOverallNet, 9)
    assert.equal((await store.findResult(user, road.id)).rankOverallNet, 9)
    road = await store.updateResult(user, road.id, input({ rankOverallNet: null, rankGenderNet: null }, road))
    const assertCleared = row => {
      assert.equal(row.rankOverall, null)
      assert.equal(row.rankOverallNet, null)
      assert.equal(row.rankGender, null)
      assert.equal(row.rankGenderNet, null)
    }
    assertCleared(road)
    assertCleared(await store.findResult(user, road.id))
    assertCleared((await store.listResults(user)).find(row => row.id === road.id))
    await db.query(migration)
    await db.query(migration)
    road = await store.findResult(user, road.id)
    assertCleared(road)
    assertCleared((await store.listResults(user)).find(row => row.id === road.id))
    road = await store.updateResult(user, road.id, input({ rankOverall: 6, totalOverall: 6 }, road))
    assert.equal(road.rankOverallNet, 6)
    const created = await store.createResult(user, input({ raceType: 'marathon', rankOverallGun: 2, rankOverallNet: 3, totalOverall: 5 }))
    assert.equal(created.rankOverall, 3)
    assert.equal(created.rankOverallGun, 2)
    assert.equal(created.totalOverall, 5)
    await db.query("UPDATE race_results SET rank_overall_net=NULL,rank_overall=11 WHERE id=$1", [created.id])
    assert.equal((await store.findResult(user, created.id)).rankOverallNet, 11)
    await assertResultsSchema({ query: db.query })
    await db.query('ALTER TABLE race_results DROP COLUMN total_group')
    await assert.rejects(assertResultsSchema({ query: db.query }), /total_group/)
  } finally {
    await db.close()
  }
})


test('越野新增及编辑禁止七项专属字段，原三项名次仍可持久化', async () => {
  const db = await fixture()
  try {
    const user = (await db.query("INSERT INTO users(username,email,display_name,password_hash) VALUES ('trail-rank','trail-rank@example.test','trail','x') RETURNING id")).rows[0].id
    const store = isolatedStore({ query: db.query }, null, false)
    for (const field of fields) {
      assert.throws(() => input({ raceType: 'trail', [field]: 1 }), error => error.status === 422 && /越野/.test(error.message))
    }
    let trail = await store.createResult(user, input({ raceType: 'trail', rankOverall: 7, rankGender: 4, rankGroup: 2 }))
    assert.deepEqual([trail.rankOverall, trail.rankGender, trail.rankGroup], [7, 4, 2])
    for (const field of fields) {
      assert.throws(() => input({ [field]: 1 }, trail), error => error.status === 422 && /越野/.test(error.message))
    }
    trail = await store.updateResult(user, trail.id, input({ rankOverall: 6, rankGender: 3, rankGroup: 1 }, trail))
    const reread = await store.findResult(user, trail.id)
    assert.deepEqual([reread.rankOverall, reread.rankGender, reread.rankGroup], [6, 3, 1])
    for (const field of fields) assert.equal(reread[field], null)
    let road = await store.createResult(user, input({ raceType: 'marathon', rankOverallGun: 2, rankOverallNet: 3, totalGroup: 4 }))
    assert.throws(() => input({ raceType: 'trail' }, road), error => error.status === 422 && /越野/.test(error.message))
    const emptyRanks = Object.fromEntries(fields.map(field => [field, null]))
    road = await store.updateResult(user, road.id, input({ raceType: 'trail', ...emptyRanks }, road))
    const changed = await store.findResult(user, road.id)
    assert.equal(changed.raceType, 'trail')
    assert.equal(changed.rankOverall, 3)
    for (const field of fields) assert.equal(changed[field], null)
  } finally {
    await db.close()
  }
})

test('组别名次和人数新增及部分编辑合并已有值', async () => {
  assert.equal(input({ rankGroup: 2 }).rankGroup, 2)
  assert.equal(input({ totalGroup: 2 }).totalGroup, 2)
  assert.equal(input({ rankGroup: 2, totalGroup: 2 }).rankGroup, 2)
  assert.throws(() => input({ rankGroup: 3, totalGroup: 2 }), error => error.status === 422 && /组别名次.*人数/.test(error.message))
  const db = await fixture()
  try {
    const user = (await db.query("INSERT INTO users(username,email,display_name,password_hash) VALUES ('group-rank','group-rank@example.test','group','x') RETURNING id")).rows[0].id
    const store = isolatedStore({ query: db.query }, null, false)
    let row = await store.createResult(user, input({ raceType: 'marathon', rankGroup: 2, totalGroup: 3 }))
    assert.throws(() => input({ totalGroup: 1 }, row), error => error.status === 422 && /组别名次.*人数/.test(error.message))
    assert.throws(() => input({ rankGroup: 4 }, row), error => error.status === 422 && /组别名次.*人数/.test(error.message))
    row = await store.updateResult(user, row.id, input({ rankGroup: 3 }, row))
    assert.deepEqual([row.rankGroup, row.totalGroup], [3, 3])
    row = await store.updateResult(user, row.id, input({ totalGroup: 4 }, row))
    assert.deepEqual([row.rankGroup, row.totalGroup], [3, 4])
    row = await store.updateResult(user, row.id, input({ rankGroup: null }, row))
    assert.deepEqual([row.rankGroup, row.totalGroup], [null, 4])
    row = await store.updateResult(user, row.id, input({ rankGroup: 4, totalGroup: null }, row))
    const reread = await store.findResult(user, row.id)
    assert.deepEqual([reread.rankGroup, reread.totalGroup], [4, null])
  } finally {
    await db.close()
  }
})
