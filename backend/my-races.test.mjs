import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { fixture } from './fixture.mjs'
import { buildMyRaceInput, normalizeRaceId, normalizeSelectedGroups } from './my-races.mjs'

test('个人赛事字段校验：raceId 与 selectedGroups 规范化', () => {
  assert.equal(normalizeRaceId('  utmb-2027 '), 'utmb-2027')
  assert.throws(() => normalizeRaceId(''), /不能为空/)
  assert.throws(() => normalizeRaceId(null), /格式错误/)
  assert.throws(() => normalizeRaceId('x'.repeat(201)), /不能超过/)

  assert.deepEqual(normalizeSelectedGroups(undefined), [])
  assert.deepEqual(normalizeSelectedGroups([' 50km ', '50km', '', '100km']), ['50km', '100km'])
  assert.throws(() => normalizeSelectedGroups('50km'), /格式错误/)
  assert.throws(() => normalizeSelectedGroups([1]), /应为文本/)
  assert.throws(() => normalizeSelectedGroups(['x'.repeat(81)]), /不能超过/)
  assert.throws(() => normalizeSelectedGroups(Array.from({ length: 41 }, (_, i) => `g${i}`)), /不能超过 40/)

  const created = buildMyRaceInput({ raceId: 'utmb-2027', selectedGroups: ['50km'] })
  assert.deepEqual(created, { raceId: 'utmb-2027', selectedGroups: ['50km'] })
  // 合并更新：未提交 selectedGroups 保留当前值；空数组清空
  assert.deepEqual(buildMyRaceInput({ raceId: 'utmb-2027' }, created), created)
  assert.deepEqual(buildMyRaceInput({ selectedGroups: [] }, created), { raceId: 'utmb-2027', selectedGroups: [] })
  assert.throws(() => buildMyRaceInput({ raceId: '' }), /不能为空/)
})

test('个人赛事接口端到端：CRUD、账号隔离、并发唯一与校验错误', async (t) => {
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

  assert.equal((await call('/my-races')).status, 401)
  assert.equal((await call('/my-races', 'POST', { raceId: 'utmb-2027' })).status, 401)
  assert.equal((await call('/my-races/utmb-2027', 'PUT', { selectedGroups: [] })).status, 401)
  assert.equal((await call('/my-races/utmb-2027', 'DELETE')).status, 401)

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
    return res.headers.get('set-cookie').split(';')[0]
  }
  const alice = await register('alice')
  const bob = await register('bob')

  assert.equal((await call('/my-races', 'POST', { raceId: '' }, alice)).status, 422)
  assert.equal((await call('/my-races', 'POST', { raceId: 'utmb-2027', selectedGroups: 'x' }, alice)).status, 422)

  const created = await call('/my-races', 'POST', { raceId: 'utmb-2027', selectedGroups: ['50km', ' 50km ', '100km'] }, alice)
  assert.equal(created.status, 201, JSON.stringify(created.value))
  assert.equal(created.value.raceId, 'utmb-2027')
  assert.deepEqual(created.value.selectedGroups, ['50km', '100km'])
  assert.match(created.value.addedAt, /^\d{4}-\d{2}-\d{2}$/)

  // 重复 POST 幂等 upsert（同一用户同一赛事唯一）
  const again = await call('/my-races', 'POST', { raceId: 'utmb-2027', selectedGroups: ['50km'] }, alice)
  assert.equal(again.status, 201)
  assert.deepEqual(again.value.selectedGroups, ['50km'])
  assert.equal((await call('/my-races', 'GET', undefined, alice)).value.length, 1)

  // 账号隔离：bob 看不到、不能改/删 alice 的记录
  assert.deepEqual((await call('/my-races', 'GET', undefined, bob)).value, [])
  assert.equal((await call('/my-races/utmb-2027', 'PUT', { selectedGroups: ['10km'] }, bob)).status, 200)
  assert.deepEqual((await call('/my-races', 'GET', undefined, alice)).value[0].selectedGroups, ['50km'])
  assert.equal((await call('/my-races/utmb-2027', 'DELETE', undefined, bob)).status, 200)
  assert.equal((await call('/my-races', 'GET', undefined, alice)).value.length, 1)

  // 组别更新与清空
  const updated = await call('/my-races/utmb-2027', 'PUT', { selectedGroups: ['100km'] }, alice)
  assert.equal(updated.status, 200)
  assert.deepEqual(updated.value.selectedGroups, ['100km'])
  const cleared = await call('/my-races/utmb-2027', 'PUT', { selectedGroups: [] }, alice)
  assert.deepEqual(cleared.value.selectedGroups, [])
  assert.equal((await call('/my-races/utmb-2027', 'PUT', { raceId: 'other-race' }, alice)).status, 422)

  // raceId 含斜杠/空格需 URL 编码
  const odd = 'race/with space'
  const createdOdd = await call('/my-races', 'POST', { raceId: odd }, alice)
  assert.equal(createdOdd.status, 201)
  assert.equal(createdOdd.value.raceId, odd)
  const encoded = encodeURIComponent(odd)
  assert.equal((await call('/my-races/' + encoded, 'PUT', { selectedGroups: ['全马'] }, alice)).status, 200)
  assert.equal((await call('/my-races/' + encoded, 'DELETE', undefined, alice)).status, 200)

  // 删除不存在 404
  assert.equal((await call('/my-races/not-exist', 'DELETE', undefined, alice)).status, 404)
  // 删除本人记录
  assert.equal((await call('/my-races/utmb-2027', 'DELETE', undefined, alice)).status, 200)
  assert.deepEqual((await call('/my-races', 'GET', undefined, alice)).value, [])
})

test('个人赛事表迁移幂等与唯一约束', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  const user = (await database.query("INSERT INTO users(username,email,display_name,password_hash) VALUES ('m','m@example.test','m','x') RETURNING id")).rows[0].id
  await database.query("INSERT INTO race_my_races(user_id,race_id,selected_groups) VALUES ($1,'race-1','[\"50km\"]'::jsonb)", [user])
  await database.query("INSERT INTO race_my_races(user_id,race_id,selected_groups) VALUES ($1,'race-1','[\"50km\"]'::jsonb)", [user])
    .then(() => assert.fail('expected duplicate'), (error) => assert.match(error.message, /duplicate key|unique/i))
  await assert.rejects(
    database.query("INSERT INTO race_my_races(user_id,race_id,selected_groups) VALUES ($1,'race-2','not-json'::jsonb)", [user]),
    /invalid input syntax/,
  )
  await database.query('DELETE FROM users WHERE id=$1', [user])
  assert.equal((await database.query('SELECT count(*)::int AS n FROM race_my_races')).rows[0].n, 0)
})
