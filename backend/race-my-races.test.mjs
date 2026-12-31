import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { fixture } from './fixture.mjs'
import {
  MY_RACE_LIMITS,
  buildMyRaceCreate,
  buildMyRaceUpdate,
  dryRunMyRaceMigration,
  normalizeRaceId,
  normalizeSelectedGroups,
  planMyRaceMigration,
  validateMigrationItems,
} from './race-my-races.mjs'
import { assertMyRacesSchema } from './race-my-races-schema.mjs'

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/
const migrationSql = readFileSync(new URL('./race-my-races-up.sql', import.meta.url), 'utf8')

test('个人赛事字段校验、归一化与迁移判定纯函数', () => {
  // raceId：字符串，去首尾空白后 1..200 字符
  assert.equal(normalizeRaceId('  utmb-2027  '), 'utmb-2027')
  assert.throws(() => normalizeRaceId(''), /不能为空/)
  assert.throws(() => normalizeRaceId('   '), /不能为空/)
  assert.throws(() => normalizeRaceId(null), /格式错误/)
  assert.throws(() => normalizeRaceId(123), /格式错误/)
  assert.throws(() => normalizeRaceId('x'.repeat(MY_RACE_LIMITS.raceId + 1)), /不能超过/)
  assert.equal(normalizeRaceId('x'.repeat(MY_RACE_LIMITS.raceId)).length, 200)

  // selectedGroups：只接受字符串数组；trim、丢弃空串、去重保序；不静默截断
  assert.deepEqual(normalizeSelectedGroups([]), [])
  assert.deepEqual(normalizeSelectedGroups([' 50km ', '50km', '', '  ', '100km']), ['50km', '100km'])
  assert.deepEqual(normalizeSelectedGroups(['100km', '50km']), ['100km', '50km'])
  for (const bad of [undefined, null, '50km', 42, { 0: '50km' }]) {
    assert.throws(() => normalizeSelectedGroups(bad), /格式错误/)
  }
  for (const bad of [[1], [null], ['50km', undefined], [['50km']]]) {
    assert.throws(() => normalizeSelectedGroups(bad), /应为文本/)
  }
  assert.throws(() => normalizeSelectedGroups(['x'.repeat(MY_RACE_LIMITS.groupName + 1)]), /不能超过 80/)
  assert.throws(
    () => normalizeSelectedGroups(Array.from({ length: MY_RACE_LIMITS.groups + 1 }, (_, i) => `g${i}`)),
    /不能超过 40/,
  )
  assert.equal(normalizeSelectedGroups(Array.from({ length: MY_RACE_LIMITS.groups }, (_, i) => `g${i}`)).length, 40)

  // 创建：raceId 必填，selectedGroups 缺省为空数组；客户端 addedAt/userId 不进入输入
  assert.deepEqual(
    buildMyRaceCreate({ raceId: ' utmb-2027 ', selectedGroups: [' 50km '], userId: 'x', addedAt: '2000-01-01' }),
    { raceId: 'utmb-2027', selectedGroups: ['50km'] },
  )
  assert.deepEqual(buildMyRaceCreate({ raceId: 'utmb-2027' }), { raceId: 'utmb-2027', selectedGroups: [] })
  assert.throws(() => buildMyRaceCreate({}), /缺少赛事 ID/)
  assert.throws(() => buildMyRaceCreate({ raceId: 'utmb-2027', selectedGroups: null }), /格式错误/)

  // 更新：selectedGroups 必填且整体替换；body raceId 与路径不一致 → 422
  assert.deepEqual(buildMyRaceUpdate({ selectedGroups: [] }, 'utmb-2027'), { selectedGroups: [] })
  assert.deepEqual(
    buildMyRaceUpdate({ raceId: ' utmb-2027 ', selectedGroups: ['100km'] }, 'utmb-2027'),
    { selectedGroups: ['100km'] },
  )
  assert.throws(() => buildMyRaceUpdate({ raceId: 'other', selectedGroups: [] }, 'utmb-2027'), /不能修改赛事 ID/)
  assert.throws(() => buildMyRaceUpdate({ raceId: '', selectedGroups: [] }, 'utmb-2027'), /不能修改赛事 ID/)
  assert.throws(() => buildMyRaceUpdate({ raceId: 42, selectedGroups: [] }, 'utmb-2027'), /不能修改赛事 ID/)
  assert.throws(() => buildMyRaceUpdate({}, 'utmb-2027'), /缺少实际参加组别/)
  assert.throws(() => buildMyRaceUpdate({ selectedGroups: '50km' }, 'utmb-2027'), /格式错误/)

  // 迁移 items：必须为数组、有上限且不静默截断
  assert.throws(() => validateMigrationItems(undefined), /items 必须为数组/)
  assert.throws(() => validateMigrationItems({}), /items 必须为数组/)
  assert.throws(
    () => validateMigrationItems(Array.from({ length: MY_RACE_LIMITS.migrationItems + 1 }, () => ({}))),
    /最多 1000 条/,
  )
  assert.equal(validateMigrationItems([]).length, 0)

  // 迁移判定：insert/same/overwrite/invalid、重复 raceId、保序相等口径
  const existing = [
    { raceId: 'same-race', selectedGroups: ['50km', '100km'], addedAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' },
    { raceId: 'diff-race', selectedGroups: ['10km'], addedAt: '2026-01-02T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z' },
  ]
  const result = dryRunMyRaceMigration([
    { raceId: 'new-race', selectedGroups: [' 100km ', '100km'], addedAt: '2026-03-04T05:06:07Z' },
    { raceId: 'same-race', selectedGroups: [' 50km ', '100km'] },
    { raceId: 'same-race', selectedGroups: ['100km', '50km'] },
    { raceId: 'diff-race', selectedGroups: ['20km'], addedAt: '2026-02-01T00:00:00+08:00' },
    { raceId: ' ' },
    { raceId: 42 },
    { raceId: 'bad-groups', selectedGroups: '50km' },
    { raceId: 'bad-time', addedAt: 'yesterday' },
    { raceId: 'new-race', selectedGroups: ['50km'] },
    null,
  ], existing)
  assert.deepEqual(result.summary, { insert: 1, same: 1, overwrite: 1, invalid: 7 })
  const [insert, same, orderDiff, overwrite, emptyId, numericId, badGroups, badTime, duplicate, nonObject] = result.items
  assert.deepEqual(insert, {
    raceId: 'new-race', action: 'insert', authority: null,
    local: { selectedGroups: ['100km'], addedAt: '2026-03-04T05:06:07.000Z' },
    changedFields: ['selectedGroups'],
  })
  assert.equal(same.action, 'same')
  assert.deepEqual(same.authority, {
    selectedGroups: ['50km', '100km'],
    addedAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  })
  assert.deepEqual(same.local, { selectedGroups: ['50km', '100km'] })
  assert.deepEqual(same.changedFields, [])
  // 组别集合相同但顺序不同按保序口径视为不同（overwrite）；此处 same-race 第二条为重复 ID，先判重复。
  assert.equal(orderDiff.action, 'invalid')
  assert.equal(overwrite.action, 'overwrite')
  assert.deepEqual(overwrite.authority.selectedGroups, ['10km'])
  assert.deepEqual(overwrite.changedFields, ['selectedGroups'])
  assert.equal(overwrite.local.addedAt, '2026-01-31T16:00:00.000Z')
  for (const item of [emptyId, numericId, badGroups, badTime, duplicate, nonObject]) {
    assert.equal(item.action, 'invalid')
    assert.equal(item.authority, null)
    assert.equal(item.local, null)
    assert.deepEqual(item.changedFields, [])
  }
  assert.equal(numericId.raceId, 42)
  assert.equal(nonObject.raceId, null)
  // 顺序不同但集合相同 → overwrite（默认保序相等）
  const orderOnly = planMyRaceMigration([{ raceId: 'same-race', selectedGroups: ['100km', '50km'] }], existing)
  assert.equal(orderOnly[0].action, 'overwrite')
  assert.deepEqual(orderOnly[0].changedFields, ['selectedGroups'])
})

test('个人赛事接口端到端：CRUD、账号隔离、迁移 dry-run/apply 与删除不波及成绩', async (t) => {
  const database = await fixture()
  const port = Number(process.env.MY_RACES_TEST_PORT || 18803)
  let child
  t.after(async () => {
    if (child?.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
    await database.close()
  })
  child = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
    env: { ...database.env, PORT: String(port) },
    windowsHide: true,
  })
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => { throw Error('服务未启动') }),
  ])
  const origin = 'http://127.0.0.1:' + port
  const call = async (path, method = 'GET', data, cookie = '') => {
    const res = await fetch(origin + '/api/v1' + path, {
      method,
      headers: {
        origin,
        ...(cookie ? { cookie } : {}),
        ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    })
    return { status: res.status, value: await res.json() }
  }

  // 未登录：全部接口 401
  for (const [path, method, data] of [
    ['/me/races', 'GET'],
    ['/me/races', 'POST', { raceId: 'utmb-2027' }],
    ['/me/races/utmb-2027', 'PUT', { selectedGroups: [] }],
    ['/me/races/utmb-2027', 'DELETE'],
    ['/me/races/migrate/dry-run', 'POST', { items: [] }],
    ['/me/races/migrate/apply', 'POST', { items: [] }],
    ['/me/races/migration-status', 'GET'],
  ]) {
    assert.equal((await call(path, method, data)).status, 401, `${method} ${path}`)
  }

  const setup = await fetch(origin + '/api/v1/auth/setup', {
    method: 'POST',
    headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'racepro-admin-test-pw-1' }),
  })
  assert.equal(setup.status, 200, await setup.clone().text())
  const register = async (username) => {
    const res = await fetch(origin + '/api/v1/auth/register', {
      method: 'POST',
      headers: { origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username, password: 'Runner-Test-Password-2026!', confirmPassword: 'Runner-Test-Password-2026!',
        nickname: username, consent: true,
      }),
    })
    assert.equal(res.status, 201, await res.clone().text())
    const cookie = res.headers.get('set-cookie').split(';')[0]
    const { rows } = await database.query('SELECT id FROM users WHERE username=$1', [username])
    return { cookie, userId: rows[0].id, username }
  }
  const alice = await register('alice')
  const bob = await register('bob')

  // GET 空列表；query 里的 userId 被忽略
  assert.deepEqual((await call('/me/races', 'GET', undefined, alice.cookie)).value, [])
  assert.deepEqual((await call('/me/races?userId=' + bob.userId, 'GET', undefined, alice.cookie)).value, [])

  // POST 校验失败 422（中文 error）
  for (const body of [
    {},
    { raceId: '' },
    { raceId: '   ' },
    { raceId: 'x'.repeat(201) },
    { raceId: 123 },
    { raceId: 'utmb-2027', selectedGroups: '50km' },
    { raceId: 'utmb-2027', selectedGroups: null },
    { raceId: 'utmb-2027', selectedGroups: [1] },
    { raceId: 'utmb-2027', selectedGroups: ['x'.repeat(81)] },
    { raceId: 'utmb-2027', selectedGroups: Array.from({ length: 41 }, (_, i) => `g${i}`) },
  ]) {
    const bad = await call('/me/races', 'POST', body, alice.cookie)
    assert.equal(bad.status, 422, JSON.stringify(body))
    assert.equal(typeof bad.value.error, 'string')
    assert.match(bad.value.error, /赛事 ID|组别/)
  }
  assert.deepEqual((await call('/me/races', 'GET', undefined, alice.cookie)).value, [])

  // POST 新建：201、组别归一化、归属只取会话 user.id（body userId / addedAt 被忽略）
  const created = await call('/me/races', 'POST', {
    raceId: '  utmb-2027  ',
    selectedGroups: [' 50km ', '50km', '', '100km', '   '],
    userId: bob.userId,
    addedAt: '2000-01-01T00:00:00.000Z',
  }, alice.cookie)
  assert.equal(created.status, 201, JSON.stringify(created.value))
  assert.deepEqual(Object.keys(created.value).sort(), ['addedAt', 'raceId', 'selectedGroups', 'updatedAt'])
  assert.equal(created.value.raceId, 'utmb-2027')
  assert.deepEqual(created.value.selectedGroups, ['50km', '100km'])
  assert.match(created.value.addedAt, ISO)
  assert.match(created.value.updatedAt, ISO)
  assert.ok(Date.parse(created.value.addedAt) > Date.parse('2020-01-01T00:00:00.000Z'))
  assert.deepEqual((await call('/me/races', 'GET', undefined, bob.cookie)).value, [])

  // 重复 POST 幂等：200 返回已有记录，组别与 addedAt 不变
  const again = await call('/me/races', 'POST', { raceId: 'utmb-2027', selectedGroups: ['42km'] }, alice.cookie)
  assert.equal(again.status, 200, JSON.stringify(again.value))
  assert.deepEqual(again.value, created.value)
  assert.equal((await call('/me/races', 'GET', undefined, alice.cookie)).value.length, 1)

  // PUT 整体替换、空数组清空、校验与 404
  const updated = await call('/me/races/utmb-2027', 'PUT', { selectedGroups: [' 100km ', '50km', '50km'] }, alice.cookie)
  assert.equal(updated.status, 200, JSON.stringify(updated.value))
  assert.deepEqual(updated.value.selectedGroups, ['100km', '50km'])
  assert.equal(updated.value.addedAt, created.value.addedAt)
  assert.ok(Date.parse(updated.value.updatedAt) >= Date.parse(created.value.updatedAt))
  const cleared = await call('/me/races/utmb-2027', 'PUT', { raceId: ' utmb-2027 ', selectedGroups: [] }, alice.cookie)
  assert.equal(cleared.status, 200)
  assert.deepEqual(cleared.value.selectedGroups, [])
  const mismatch = await call('/me/races/utmb-2027', 'PUT', { raceId: 'other-race', selectedGroups: ['10km'] }, alice.cookie)
  assert.equal(mismatch.status, 422)
  assert.match(mismatch.value.error, /不能修改赛事 ID/)
  assert.equal((await call('/me/races/utmb-2027', 'PUT', {}, alice.cookie)).status, 422)
  assert.equal((await call('/me/races/utmb-2027', 'PUT', { selectedGroups: 'x' }, alice.cookie)).status, 422)
  assert.equal((await call('/me/races/missing-race', 'PUT', { selectedGroups: [] }, alice.cookie)).status, 404)
  // body userId 不产生越权，仍更新 alice 的记录
  const forged = await call('/me/races/utmb-2027', 'PUT', { selectedGroups: ['10km'], userId: bob.userId }, alice.cookie)
  assert.equal(forged.status, 200)
  assert.deepEqual(forged.value.selectedGroups, ['10km'])
  assert.deepEqual((await call('/me/races', 'GET', undefined, bob.cookie)).value, [])

  // raceId 含斜杠/空格/百分号：URL 编码后 PUT/DELETE
  const odd = 'race/with space & 100%'
  const oddCreated = await call('/me/races', 'POST', { raceId: odd, selectedGroups: ['全马'] }, alice.cookie)
  assert.equal(oddCreated.status, 201, JSON.stringify(oddCreated.value))
  assert.equal(oddCreated.value.raceId, odd)
  const oddEncoded = encodeURIComponent(odd)
  const oddUpdated = await call('/me/races/' + oddEncoded, 'PUT', { selectedGroups: ['半马'] }, alice.cookie)
  assert.equal(oddUpdated.status, 200)
  assert.deepEqual(oddUpdated.value.selectedGroups, ['半马'])
  assert.deepEqual((await call('/me/races/' + oddEncoded, 'DELETE', undefined, alice.cookie)).value, { deleted: true })
  assert.equal((await call('/me/races/' + oddEncoded, 'DELETE', undefined, alice.cookie)).status, 404)

  // 列表按 added_at 倒序，并列时按 id 倒序（保证稳定）
  const orderA = await call('/me/races', 'POST', { raceId: 'order-a' }, alice.cookie)
  const orderB = await call('/me/races', 'POST', { raceId: 'order-b' }, alice.cookie)
  assert.equal(orderA.status, 201)
  assert.equal(orderB.status, 201)
  await database.query(`UPDATE public.race_my_races SET added_at='2026-01-01T00:00:00Z' WHERE user_id=$1 AND race_id='order-a'`, [alice.userId])
  await database.query(`UPDATE public.race_my_races SET added_at='2026-01-02T00:00:00Z' WHERE user_id=$1 AND race_id='order-b'`, [alice.userId])
  await database.query(`UPDATE public.race_my_races SET added_at='2026-01-03T00:00:00Z' WHERE user_id=$1 AND race_id='utmb-2027'`, [alice.userId])
  let list = (await call('/me/races', 'GET', undefined, alice.cookie)).value
  assert.deepEqual(list.map((item) => item.raceId), ['utmb-2027', 'order-b', 'order-a'])
  await database.query(`UPDATE public.race_my_races SET added_at='2026-01-01T00:00:00Z' WHERE user_id=$1 AND race_id='order-b'`, [alice.userId])
  list = (await call('/me/races', 'GET', undefined, alice.cookie)).value
  assert.deepEqual(list.map((item) => item.raceId), ['utmb-2027', 'order-b', 'order-a'])

  // DELETE 不存在 404；删除本人记录 200 后列表移除
  assert.equal((await call('/me/races/nope', 'DELETE', undefined, alice.cookie)).status, 404)
  assert.deepEqual((await call('/me/races/order-a', 'DELETE', undefined, alice.cookie)).value, { deleted: true })
  assert.deepEqual((await call('/me/races/order-a', 'DELETE', undefined, alice.cookie)).status, 404)

  // 路由匹配顺序：migrate 路径不被 :raceId 捕获；方法不匹配 405
  assert.equal((await call('/me/races/migrate/dry-run', 'GET', undefined, alice.cookie)).status, 405)
  assert.equal((await call('/me/races/migrate/apply', 'GET', undefined, alice.cookie)).status, 405)
  assert.equal((await call('/me/races/migrate/dry-run', 'PUT', { selectedGroups: [] }, alice.cookie)).status, 405)
  assert.equal((await call('/me/races/migration-status', 'POST', {}, alice.cookie)).status, 405)
  assert.equal((await call('/me/races/migration-status', 'PUT', { selectedGroups: [] }, alice.cookie)).status, 405)
  assert.equal((await call('/me/races/order-b', 'POST', { raceId: 'x' }, alice.cookie)).status, 405)
  assert.equal((await call('/me/races/order-b', 'GET', undefined, alice.cookie)).status, 405)

  // 账号隔离：bob 看不到、改/删不到 alice 的记录；同 raceId 各自独立
  const shared = await call('/me/races', 'POST', { raceId: 'shared-race', selectedGroups: ['alice-g'] }, alice.cookie)
  assert.equal(shared.status, 201)
  assert.deepEqual((await call('/me/races', 'GET', undefined, bob.cookie)).value, [])
  assert.deepEqual((await call('/me/races?userId=' + alice.userId, 'GET', undefined, bob.cookie)).value, [])
  assert.equal((await call('/me/races/shared-race', 'PUT', { selectedGroups: ['bob-g'] }, bob.cookie)).status, 404)
  assert.equal((await call('/me/races/shared-race', 'DELETE', undefined, bob.cookie)).status, 404)
  const aliceShared = (await call('/me/races', 'GET', undefined, alice.cookie)).value.find((item) => item.raceId === 'shared-race')
  assert.deepEqual(aliceShared.selectedGroups, ['alice-g'])
  const bobShared = await call('/me/races', 'POST', { raceId: 'shared-race', selectedGroups: ['bob-g'] }, bob.cookie)
  assert.equal(bobShared.status, 201)
  assert.deepEqual(bobShared.value.selectedGroups, ['bob-g'])
  assert.deepEqual(
    (await call('/me/races', 'GET', undefined, alice.cookie)).value.find((item) => item.raceId === 'shared-race').selectedGroups,
    ['alice-g'],
  )
  assert.equal((await call('/me/races/shared-race', 'PUT', { selectedGroups: ['bob-g2'] }, bob.cookie)).status, 200)

  // 删除个人赛事不影响成绩/照片/训练（验收标准 4）
  const resultCreated = await call('/results', 'POST', { raceId: 'keep-race', raceName: '保留赛事' }, alice.cookie)
  assert.equal(resultCreated.status, 201, JSON.stringify(resultCreated.value))
  const trainingCreated = await call('/trainings', 'POST', {
    date: new Date().toISOString().slice(0, 10), type: 'run', distanceKm: '10.00',
  }, alice.cookie)
  assert.equal(trainingCreated.status, 201, JSON.stringify(trainingCreated.value))
  await database.query(`INSERT INTO public.race_photos(user_id, race_id, object_key, content_type, byte_size)
    VALUES ($1, 'keep-race', 'photos/00000000-0000-0000-0000-000000000000/00000000-0000-4000-8000-000000000000.png', 'image/png', 10)`,
  [alice.userId])
  assert.equal((await call('/me/races', 'POST', { raceId: 'keep-race', selectedGroups: ['50km'] }, alice.cookie)).status, 201)
  assert.deepEqual((await call('/me/races/keep-race', 'DELETE', undefined, alice.cookie)).value, { deleted: true })
  assert.equal((await call('/results?raceId=keep-race', 'GET', undefined, alice.cookie)).value.length, 1)
  assert.equal((await call('/trainings', 'GET', undefined, alice.cookie)).value.length, 1)
  assert.equal((await call('/race-photos?raceId=keep-race', 'GET', undefined, alice.cookie)).value.length, 1)
  assert.equal((await database.query('SELECT count(*)::int AS n FROM public.race_results WHERE user_id=$1', [alice.userId])).rows[0].n, 1)
  assert.equal((await database.query('SELECT count(*)::int AS n FROM public.race_trainings WHERE user_id=$1', [alice.userId])).rows[0].n, 1)
  assert.equal((await database.query('SELECT count(*)::int AS n FROM public.race_photos WHERE user_id=$1', [alice.userId])).rows[0].n, 1)

  // dry-run / apply 请求体校验
  for (const bad of [{}, { items: 'x' }, { items: null }]) {
    assert.equal((await call('/me/races/migrate/dry-run', 'POST', bad, alice.cookie)).status, 422)
    assert.equal((await call('/me/races/migrate/apply', 'POST', bad, alice.cookie)).status, 422)
  }
  assert.equal((await call('/me/races/migrate/dry-run', 'POST', { items: Array.from({ length: 1001 }, () => ({ raceId: 'x' })) }, alice.cookie)).status, 422)
  assert.equal((await call('/me/races/migrate/apply', 'POST', { items: Array.from({ length: 1001 }, () => ({ raceId: 'x' })) }, alice.cookie)).status, 422)

  // dry-run：判定与计数正确，只读不写库、不写完成标记
  const carol = await register('carol')
  assert.equal((await call('/me/races', 'POST', { raceId: 'server-same', selectedGroups: ['50km'] }, carol.cookie)).status, 201)
  assert.equal((await call('/me/races', 'POST', { raceId: 'server-diff', selectedGroups: ['10km'] }, carol.cookie)).status, 201)
  assert.deepEqual((await call('/me/races/migration-status', 'GET', undefined, carol.cookie)).value, { migrated: false, migratedAt: null })
  const beforeDryRun = (await call('/me/races', 'GET', undefined, carol.cookie)).value
  const dryItems = [
    { raceId: 'new-race', selectedGroups: [' 100km ', '100km'], addedAt: '2026-01-02T03:04:05Z' },
    { raceId: 'server-same', selectedGroups: [' 50km '] },
    { raceId: 'server-diff', selectedGroups: ['20km'] },
    { raceId: '' },
    { raceId: 42 },
    { raceId: 'bad-groups', selectedGroups: 'x' },
    { raceId: 'bad-time', addedAt: 'yesterday' },
    { raceId: 'new-race', selectedGroups: ['50km'] },
  ]
  const dry = await call('/me/races/migrate/dry-run', 'POST', { items: dryItems }, carol.cookie)
  assert.equal(dry.status, 200, JSON.stringify(dry.value))
  assert.deepEqual(dry.value.summary, { insert: 1, same: 1, overwrite: 1, invalid: 5 })
  assert.equal(dry.value.items.length, dryItems.length)
  assert.deepEqual(dry.value.items[0], {
    raceId: 'new-race', action: 'insert', authority: null,
    local: { selectedGroups: ['100km'], addedAt: '2026-01-02T03:04:05.000Z' },
    changedFields: ['selectedGroups'],
  })
  assert.equal(dry.value.items[1].action, 'same')
  assert.deepEqual(dry.value.items[1].authority.selectedGroups, ['50km'])
  assert.deepEqual(dry.value.items[1].local, { selectedGroups: ['50km'] })
  assert.deepEqual(dry.value.items[1].changedFields, [])
  assert.equal(dry.value.items[2].action, 'overwrite')
  assert.deepEqual(dry.value.items[2].authority.selectedGroups, ['10km'])
  assert.deepEqual(dry.value.items[2].local, { selectedGroups: ['20km'] })
  assert.deepEqual(dry.value.items[2].changedFields, ['selectedGroups'])
  for (const index of [3, 4, 5, 6, 7]) {
    assert.deepEqual(dry.value.items[index], {
      raceId: dryItems[index].raceId ?? null,
      action: 'invalid', authority: null, local: null, changedFields: [],
    })
  }
  assert.deepEqual((await call('/me/races', 'GET', undefined, carol.cookie)).value, beforeDryRun)
  assert.deepEqual((await call('/me/races/migration-status', 'GET', undefined, carol.cookie)).value, { migrated: false, migratedAt: null })
  assert.equal((await database.query('SELECT count(*)::int AS n FROM public.race_my_races WHERE user_id=$1', [carol.userId])).rows[0].n, 2)
  const emptyDry = await call('/me/races/migrate/dry-run', 'POST', { items: [] }, carol.cookie)
  assert.deepEqual(emptyDry.value, { items: [], summary: { insert: 0, same: 0, overwrite: 0, invalid: 0 } })

  // apply：insert 写库（用本地合法 addedAt）、same 不动、overwrite 保留服务端值、invalid/重复计入 skipped
  const applyItems = [
    { raceId: 'apply-new', selectedGroups: [' 100km '], addedAt: '2026-01-02T03:04:05.000Z' },
    { raceId: 'server-same', selectedGroups: ['50km'] },
    { raceId: 'server-diff', selectedGroups: ['20km'] },
    { raceId: '' },
    { raceId: 'apply-new', selectedGroups: ['x'] },
  ]
  const applied = await call('/me/races/migrate/apply', 'POST', { items: applyItems }, carol.cookie)
  assert.equal(applied.status, 200, JSON.stringify(applied.value))
  assert.deepEqual(applied.value, { inserted: 1, same: 1, overwritten: 1, skipped: 2, failed: [] })
  let carolList = (await call('/me/races', 'GET', undefined, carol.cookie)).value
  assert.equal(carolList.length, 3)
  const applyNew = carolList.find((item) => item.raceId === 'apply-new')
  assert.deepEqual(applyNew.selectedGroups, ['100km'])
  assert.equal(Date.parse(applyNew.addedAt), Date.parse('2026-01-02T03:04:05.000Z'))
  assert.deepEqual(carolList.find((item) => item.raceId === 'server-diff').selectedGroups, ['10km'])
  assert.deepEqual(carolList.find((item) => item.raceId === 'server-same').selectedGroups, ['50km'])
  assert.equal((await database.query('SELECT count(*)::int AS n FROM public.race_results WHERE user_id=$1', [carol.userId])).rows[0].n, 0)
  assert.equal((await database.query('SELECT count(*)::int AS n FROM public.race_trainings WHERE user_id=$1', [carol.userId])).rows[0].n, 0)
  const status = await call('/me/races/migration-status', 'GET', undefined, carol.cookie)
  assert.equal(status.status, 200)
  assert.equal(status.value.migrated, true)
  assert.match(status.value.migratedAt, ISO)
  assert.deepEqual(Object.keys(status.value).sort(), ['migrated', 'migratedAt'])
  const migratedAt = status.value.migratedAt

  // 重复 apply 幂等：行数不增、服务端组别不变、首次 migratedAt 保留、失败为空
  const reapplied = await call('/me/races/migrate/apply', 'POST', { items: applyItems }, carol.cookie)
  assert.equal(reapplied.status, 200, JSON.stringify(reapplied.value))
  assert.deepEqual(reapplied.value, { inserted: 0, same: 2, overwritten: 1, skipped: 2, failed: [] })
  carolList = (await call('/me/races', 'GET', undefined, carol.cookie)).value
  assert.equal(carolList.length, 3)
  assert.deepEqual(carolList.find((item) => item.raceId === 'server-diff').selectedGroups, ['10km'])
  assert.deepEqual(carolList.find((item) => item.raceId === 'apply-new').selectedGroups, ['100km'])
  const statusAgain = await call('/me/races/migration-status', 'GET', undefined, carol.cookie)
  assert.equal(statusAgain.value.migrated, true)
  assert.equal(statusAgain.value.migratedAt, migratedAt)
  // 同一状态连续两次 apply 计数一致
  const third = await call('/me/races/migrate/apply', 'POST', { items: applyItems }, carol.cookie)
  assert.deepEqual(third.value, reapplied.value)

  // 空 items 不写完成标记
  const dave = await register('dave')
  const emptyApply = await call('/me/races/migrate/apply', 'POST', { items: [] }, dave.cookie)
  assert.equal(emptyApply.status, 200)
  assert.deepEqual(emptyApply.value, { inserted: 0, same: 0, overwritten: 0, skipped: 0, failed: [] })
  assert.deepEqual((await call('/me/races/migration-status', 'GET', undefined, dave.cookie)).value, { migrated: false, migratedAt: null })

  // 有 failed 时不写完成标记；逐条独立，其余条目仍写入
  await database.query(`
    CREATE FUNCTION public.racepro_test_fail_my_race() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.race_id = 'boom' THEN RAISE EXCEPTION 'boom'; END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER racepro_test_fail_my_race BEFORE INSERT ON public.race_my_races
      FOR EACH ROW EXECUTE FUNCTION public.racepro_test_fail_my_race();`)
  const failedApply = await call('/me/races/migrate/apply', 'POST', {
    items: [
      { raceId: 'good-1', selectedGroups: ['A'] },
      { raceId: 'boom', selectedGroups: ['B'] },
    ],
  }, dave.cookie)
  assert.equal(failedApply.status, 200, JSON.stringify(failedApply.value))
  assert.equal(failedApply.value.inserted, 1)
  assert.equal(failedApply.value.same, 0)
  assert.equal(failedApply.value.overwritten, 0)
  assert.equal(failedApply.value.skipped, 0)
  assert.equal(failedApply.value.failed.length, 1)
  assert.equal(failedApply.value.failed[0].raceId, 'boom')
  assert.equal(typeof failedApply.value.failed[0].reason, 'string')
  assert.deepEqual((await call('/me/races', 'GET', undefined, dave.cookie)).value.map((item) => item.raceId), ['good-1'])
  assert.deepEqual((await call('/me/races/migration-status', 'GET', undefined, dave.cookie)).value, { migrated: false, migratedAt: null })
  await database.query('DROP TRIGGER racepro_test_fail_my_race ON public.race_my_races')
  await database.query('DROP FUNCTION public.racepro_test_fail_my_race()')
  const retried = await call('/me/races/migrate/apply', 'POST', {
    items: [
      { raceId: 'good-1', selectedGroups: ['A'] },
      { raceId: 'boom', selectedGroups: ['B'] },
    ],
  }, dave.cookie)
  assert.deepEqual(retried.value, { inserted: 1, same: 1, overwritten: 0, skipped: 0, failed: [] })
  assert.equal((await call('/me/races/migration-status', 'GET', undefined, dave.cookie)).value.migrated, true)
})

test('个人赛事迁移 SQL 幂等、沿用已有表不破坏、schema 检查与约束', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  // fixture 已连续执行两次迁移 SQL；再次执行仍幂等
  await database.query(migrationSql)
  await database.query(migrationSql)
  const summary = await assertMyRacesSchema(database)
  assert.equal(summary.table, 'public.race_my_races')
  assert.deepEqual(summary.indexes, ['race_my_races_user_race_idx', 'race_my_races_user_idx'])
  assert.equal(summary.migrationTable, 'public.race_user_migrations')

  const { rows: [user] } = await database.query(
    "INSERT INTO users(username,email,display_name,password_hash) VALUES ('mr','mr@example.test','mr','x') RETURNING id")
  await database.query(
    "INSERT INTO race_my_races(user_id,race_id,selected_groups,added_at) VALUES ($1,'race-1','[\"50km\"]'::jsonb,'2026-01-01T00:00:00Z')",
    [user.id])
  await assert.rejects(
    () => database.query(
      "INSERT INTO race_my_races(user_id,race_id,selected_groups) VALUES ($1,'race-1','[\"50km\"]'::jsonb)", [user.id]),
    /duplicate key|unique/i,
  )
  await assert.rejects(
    () => database.query("INSERT INTO race_my_races(user_id,race_id) VALUES ($1,'')", [user.id]),
    /check constraint/,
  )
  await assert.rejects(
    () => database.query("INSERT INTO race_my_races(user_id,race_id) VALUES ($1,$2)", [user.id, 'x'.repeat(201)]),
    /check constraint/,
  )
  await assert.rejects(
    () => database.query("INSERT INTO race_my_races(user_id,race_id,selected_groups) VALUES ($1,'race-2','\"x\"'::jsonb)", [user.id]),
    /check constraint/,
  )
  await database.query("INSERT INTO race_user_migrations(user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING", [user.id])
  await database.query("INSERT INTO race_user_migrations(user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING", [user.id])
  assert.equal((await database.query('SELECT count(*)::int AS n FROM race_user_migrations WHERE user_id=$1', [user.id])).rows[0].n, 1)
  // 删除用户级联清理个人赛事与迁移标记
  await database.query('DELETE FROM users WHERE id=$1', [user.id])
  assert.equal((await database.query('SELECT count(*)::int AS n FROM race_my_races')).rows[0].n, 0)
  assert.equal((await database.query('SELECT count(*)::int AS n FROM race_user_migrations')).rows[0].n, 0)

  // 模拟生产已存在的同名表（含历史列与已有数据）：迁移 SQL 只用 IF NOT EXISTS，不改动已有列与数据
  await database.query('DROP TABLE public.race_user_migrations')
  await database.query('DROP TABLE public.race_my_races')
  await database.query(`
    CREATE TABLE public.race_my_races (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      race_id text NOT NULL,
      selected_groups jsonb NOT NULL DEFAULT '[]'::jsonb,
      added_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      legacy_note text
    )`)
  const { rows: [legacyUser] } = await database.query(
    "INSERT INTO users(username,email,display_name,password_hash) VALUES ('lg','lg@example.test','lg','x') RETURNING id")
  await database.query(
    "INSERT INTO race_my_races(user_id,race_id,legacy_note) VALUES ($1,'legacy-race','keep')", [legacyUser.id])
  await database.query(migrationSql)
  await database.query(migrationSql)
  const { rows: [kept] } = await database.query("SELECT race_id, legacy_note FROM race_my_races")
  assert.deepEqual(kept, { race_id: 'legacy-race', legacy_note: 'keep' })
  const { rows: columns } = await database.query(`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema='public' AND table_name='race_my_races'`)
  assert.ok(columns.some((column) => column.column_name === 'legacy_note'))
  await assertMyRacesSchema(database)

  // 缺少唯一索引或标记表时 schema 检查失败并指向迁移 SQL
  await database.query('DROP INDEX public.race_my_races_user_race_idx')
  await assert.rejects(() => assertMyRacesSchema(database), /Missing unique public\.race_my_races_user_race_idx index.*race-my-races-up\.sql/)
  await database.query('CREATE UNIQUE INDEX race_my_races_user_race_idx ON public.race_my_races(user_id, race_id)')
  await database.query('DROP INDEX public.race_my_races_user_idx')
  await assert.rejects(() => assertMyRacesSchema(database), /Missing public\.race_my_races_user_idx index/)
  await database.query('CREATE INDEX race_my_races_user_idx ON public.race_my_races(user_id, added_at DESC)')
  await database.query('DROP TABLE public.race_user_migrations')
  await assert.rejects(() => assertMyRacesSchema(database), /Missing public\.race_user_migrations table/)
  await database.query('ALTER TABLE public.race_my_races DROP COLUMN selected_groups')
  await assert.rejects(() => assertMyRacesSchema(database), /Incompatible public\.race_my_races schema.*selected_groups/)
})
