import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { fixture } from './fixture.mjs'
import { buildTrainingInput, latestAllowedDate } from './trainings.mjs'

const NOW = new Date('2026-05-12T10:00:00.000Z')

test('训练字段校验：必填、枚举、边界与合并更新', () => {
  const input = (data = {}, current = {}) => buildTrainingInput(data, current, { now: NOW })
  assert.throws(() => input({}), /请填写训练日期/)
  assert.throws(() => input({ date: '2026-13-01', type: 'run' }), /训练日期格式/)
  assert.throws(() => input({ date: '2026-02-30', type: 'run' }), /训练日期格式/)
  assert.throws(() => input({ date: '2026-05-14', type: 'run' }), /未来日期/)
  assert.equal(input({ date: latestAllowedDate(NOW), type: 'run' }).date, latestAllowedDate(NOW))
  assert.throws(() => input({ date: '2026-05-12' }), /请选择训练类型/)
  assert.throws(() => input({ date: '2026-05-12', type: 'swim' }), /训练类型/)
  for (const type of ['run', 'trail', 'strength', 'rest']) {
    assert.equal(input({ date: '2026-05-12', type }).type, type)
  }

  // 距离最���两位小数、非负、上限 1000；空值清空
  assert.equal(input({ date: '2026-05-12', type: 'run', distanceKm: '10.20' }).distanceKm, '10.20')
  assert.equal(input({ date: '2026-05-12', type: 'run', distanceKm: 10.2 }).distanceKm, '10.2')
  for (const bad of [-1, '10.256', 'abc', 1001, true]) {
    assert.throws(() => input({ date: '2026-05-12', type: 'run', distanceKm: bad }), /距离/)
  }
  assert.equal(input({ date: '2026-05-12', type: 'run', distanceKm: '' }).distanceKm, null)

  // 时长/爬升：非负整数；RPE 1–10 整数
  for (const bad of [1.5, -1, 'abc', true]) {
    assert.throws(() => input({ date: '2026-05-12', type: 'run', durationMin: bad }), /时长/)
  }
  assert.equal(input({ date: '2026-05-12', type: 'run', durationMin: '52' }).durationMin, 52)
  assert.throws(() => input({ date: '2026-05-12', type: 'run', durationMin: 10001 }), /时长/)
  assert.throws(() => input({ date: '2026-05-12', type: 'run', elevationGainM: 1.5 }), /爬升/)
  assert.throws(() => input({ date: '2026-05-12', type: 'run', elevationGainM: 50001 }), /爬升/)
  for (const bad of [0, 11, 1.5, 'abc']) {
    assert.throws(() => input({ date: '2026-05-12', type: 'run', rpe: bad }), /RPE/)
  }
  assert.equal(input({ date: '2026-05-12', type: 'run', rpe: '10' }).rpe, 10)
  assert.equal(input({ date: '2026-05-12', type: 'run', rpe: '' }).rpe, null)

  // 备注上限 1000
  assert.equal(input({ date: '2026-05-12', type: 'run', notes: ' 晨跑 ' }).notes, '晨跑')
  assert.throws(() => input({ date: '2026-05-12', type: 'run', notes: 'x'.repeat(1001) }), /备注/)

  // 合并更新：未提交字段沿用当前值，提交空值清空；不能把日期改成未来日期
  const current = { date: '2026-05-11', type: 'run', distanceKm: '8.00', durationMin: 40, elevationGainM: 50, rpe: 6, notes: '旧备注' }
  assert.deepEqual(input({ distanceKm: '10.00' }, current), { ...current, distanceKm: '10.00', gearId: null })
  assert.equal(input({ distanceKm: '', rpe: null, notes: '' }, current).distanceKm, null)
  assert.equal(input({ distanceKm: '', rpe: null, notes: '' }, current).rpe, null)
  assert.equal(input({ distanceKm: '', rpe: null, notes: '' }, current).notes, '')
  assert.throws(() => input({ date: '2026-06-01' }, current), /未来日期/)
  assert.equal(input({ date: '2026-05-11' }, current).date, '2026-05-11')
  assert.throws(() => input({ type: 'swim' }, current), /训练类型/)
})

test('训练接口端到端：CRUD、账号隔离、校验错误与管理员/跑者权限', async (t) => {
  const database = await fixture()
  const port = Number(process.env.TRAININGS_TEST_PORT || 18799)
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

  // 未登录：各方法 401
  assert.equal((await call('/trainings')).status, 401)
  assert.equal((await call('/trainings', 'POST', { date: '2026-05-12', type: 'run' })).status, 401)
  assert.equal((await call('/trainings/1', 'PUT', { date: '2026-05-12', type: 'run' })).status, 401)
  assert.equal((await call('/trainings/1', 'DELETE')).status, 401)

  const adminPassword = 'racepro-admin-test-pw-1'
  const setup = await fetch(origin + '/api/v1/auth/setup', {
    method: 'POST',
    headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: adminPassword }),
  })
  assert.equal(setup.status, 200, await setup.clone().text())
  const adminCookie = setup.headers.get('set-cookie').split(';')[0]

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
    const session = await call('/auth/session', 'GET', undefined, cookie)
    return { cookie, userId: session.value.id, username }
  }
  const alice = await register('alice')
  const bob = await register('bob')

  // 字段错误 422
  assert.equal((await call('/trainings', 'POST', { date: '2026-05-12', type: 'swim' }, alice.cookie)).status, 422)
  assert.equal((await call('/trainings', 'POST', { date: '2099-01-01', type: 'run' }, alice.cookie)).status, 422)
  assert.equal((await call('/trainings', 'POST', { date: '2026-05-12', type: 'run', rpe: 11 }, alice.cookie)).status, 422)
  assert.equal((await call('/trainings', 'POST', { date: '2026-05-12', type: 'run', durationMin: 1.5 }, alice.cookie)).status, 422)

  // 创建：201 返回记录，按会话用户归属；忽略客户端传入的 userId
  const created = await call('/trainings', 'POST', {
    date: '2026-05-12', type: 'run', distanceKm: '10.20', durationMin: 52,
    elevationGainM: 120, rpe: 7, notes: '操场节奏跑', userId: bob.userId,
  }, alice.cookie)
  assert.equal(created.status, 201, JSON.stringify(created.value))
  const id = created.value.id
  assert.equal(created.value.date, '2026-05-12')
  assert.equal(created.value.type, 'run')
  assert.equal(created.value.distanceKm, '10.20')
  assert.equal(created.value.durationMin, 52)
  assert.equal(created.value.elevationGainM, 120)
  assert.equal(created.value.rpe, 7)
  assert.equal(created.value.notes, '操场节奏跑')

  // 列表：只返回本人记录；日期范围过滤与非法范围 422
  assert.deepEqual((await call('/trainings', 'GET', undefined, alice.cookie)).value.map((item) => item.id), [id])
  assert.deepEqual((await call('/trainings', 'GET', undefined, bob.cookie)).value, [])
  assert.deepEqual((await call('/trainings?from=2026-05-13&to=2026-05-31', 'GET', undefined, alice.cookie)).value, [])
  assert.equal((await call('/trainings?from=2026-05-01&to=2026-05-31', 'GET', undefined, alice.cookie)).value.length, 1)
  assert.equal((await call('/trainings?from=2026-05-31&to=2026-05-01', 'GET', undefined, alice.cookie)).status, 422)
  assert.equal((await call('/trainings?from=2026/05/01', 'GET', undefined, alice.cookie)).status, 422)

  // 账号隔离：bob 不能读/改/删 alice 的记录（404），改完也不泄漏
  assert.equal((await call('/trainings/' + id, 'PUT', { distanceKm: '12.00' }, bob.cookie)).status, 404)
  assert.equal((await call('/trainings/' + id, 'DELETE', undefined, bob.cookie)).status, 404)
  assert.equal((await call('/trainings/999999', 'PUT', { distanceKm: '12.00' }, alice.cookie)).status, 404)

  // 合并更新：只提交字段就只改字段，未提交字段保留；空值清空
  const updated = await call('/trainings/' + id, 'PUT', { rpe: 8 }, alice.cookie)
  assert.equal(updated.status, 200)
  assert.equal(updated.value.rpe, 8)
  assert.equal(updated.value.distanceKm, '10.20')
  assert.equal(updated.value.notes, '操场节奏跑')
  const cleared = await call('/trainings/' + id, 'PUT', { distanceKm: '', notes: '' }, alice.cookie)
  assert.equal(cleared.value.distanceKm, null)
  assert.equal(cleared.value.notes, '')
  assert.equal(cleared.value.rpe, 8)

  // 删除：本人可删，删除后列表为空
  assert.equal((await call('/trainings/' + id, 'DELETE', undefined, alice.cookie)).status, 200)
  assert.deepEqual((await call('/trainings', 'GET', undefined, alice.cookie)).value, [])

  // 管理员账号也可用（与成绩同口径：登录用户均可维护自己的训练记录）
  const adminCreated = await call('/trainings', 'POST', { date: '2026-05-12', type: 'rest' }, adminCookie)
  assert.equal(adminCreated.status, 201)
  assert.equal(adminCreated.value.type, 'rest')
  assert.equal((await call('/trainings', 'GET', undefined, adminCookie)).value.length, 1)
})

test('训练表迁移幂等且约束拒绝越界数据', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  const user = (await database.query("INSERT INTO users(username,email,display_name,password_hash) VALUES ('t','t@example.test','t','x') RETURNING id")).rows[0].id
  const insert = (sql) => database.query(sql, [user])
  await insert("INSERT INTO race_trainings(user_id,training_date,training_type,distance_km) VALUES ($1,'2026-05-12','run',10.25)")
  await insert("INSERT INTO race_trainings(user_id,training_date,training_type) VALUES ($1,'2026-05-12','rest')")
  for (const [sql, pattern] of [
    ["INSERT INTO race_trainings(user_id,training_date,training_type) VALUES ($1,'2026-05-12','swim')", /check constraint/],
    ["INSERT INTO race_trainings(user_id,training_date,training_type,distance_km) VALUES ($1,'2026-05-12','run',-1)", /check constraint/],
    ["INSERT INTO race_trainings(user_id,training_date,training_type,rpe) VALUES ($1,'2026-05-12','run',11)", /check constraint/],
    ["INSERT INTO race_trainings(user_id,training_date,training_type,rpe) VALUES ($1,'2026-05-12','run',0)", /check constraint/],
    ["INSERT INTO race_trainings(user_id,training_date,training_type,notes) VALUES ($1,'2026-05-12','run',repeat('x',1001))", /check constraint/],
  ]) {
    await assert.rejects(database.query(sql, [user]), pattern)
  }
  const { rows } = await database.query('SELECT training_type,to_char(training_date,\'YYYY-MM-DD\') AS date FROM race_trainings ORDER BY id')
  assert.deepEqual(rows, [{ training_type: 'run', date: '2026-05-12' }, { training_type: 'rest', date: '2026-05-12' }])
  // 删除用户级联删除训练
  await database.query('DELETE FROM users WHERE id=$1', [user])
  assert.equal((await database.query('SELECT count(*)::int AS n FROM race_trainings')).rows[0].n, 0)
})
