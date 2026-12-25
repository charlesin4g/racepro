import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { fixture } from './fixture.mjs'
import { buildResultInput } from './results.mjs'

test('成绩字段校验：必填项、格式错误与合并更新', () => {
  const current = {
    raceId: 'race-1',
    raceName: '旧赛事',
    eventDate: '2026-01-01',
    groupName: '男子组',
    bibNo: '101',
    finishTime: '05:00:00',
    rankOverall: 10,
    rankGender: 5,
    rankGroup: 2,
    status: 'finished',
    notes: '旧备注',
  }
  assert.deepEqual(buildResultInput({ raceName: '新赛事' }, current), { ...current, raceName: '新赛事' })
  assert.throws(() => buildResultInput({ raceName: '' }, current), /赛事名称/)
  assert.throws(() => buildResultInput({ raceName: 'x', eventDate: '2026-13-01' }), /日期/)
  assert.throws(() => buildResultInput({ raceName: 'x', eventDate: '2026-02-30' }), /日期/)
  assert.throws(() => buildResultInput({ raceName: 'x', finishTime: '4:3:0' }), /完赛时间/)
  assert.throws(() => buildResultInput({ raceName: 'x', finishTime: '25:60:00' }), /完赛时间/)
  assert.throws(() => buildResultInput({ raceName: 'x', rankOverall: 0 }), /总名次/)
  assert.throws(() => buildResultInput({ raceName: 'x', rankGender: 1.5 }), /性别名次/)
  assert.throws(() => buildResultInput({ raceName: 'x', status: 'bad' }), /成绩状态/)

  const full = buildResultInput({
    raceId: ' race-2 ',
    raceName: ' 新赛事 ',
    eventDate: '2026-03-01',
    groupName: ' 女子组 ',
    bibNo: ' 202 ',
    finishTime: ' 4:30:00 ',
    rankOverall: '8',
    rankGender: '3',
    rankGroup: '1',
    status: 'dnf',
    notes: ' 备注 ',
  }, current)
  assert.deepEqual(full, {
    raceId: 'race-2',
    raceName: '新赛事',
    eventDate: '2026-03-01',
    groupName: '女子组',
    bibNo: '202',
    finishTime: '04:30:00',
    rankOverall: 8,
    rankGender: 3,
    rankGroup: 1,
    status: 'dnf',
    notes: '备注',
  })

  // 清空选填字段：提交空值后应回到未填写状态。
  const cleared = buildResultInput({ raceName: 'x', eventDate: null, finishTime: '', raceId: null }, current)
  assert.equal(cleared.eventDate, null)
  assert.equal(cleared.finishTime, null)
  assert.equal(cleared.raceId, null)
})

test('成绩接口端到端：增删改查、字段校验与账号隔离', async (t) => {
  const database = await fixture()
  const port = Number(process.env.RESULTS_TEST_PORT || 18798)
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
    return { status: res.status, value: await res.json(), headers: res.headers }
  }

  // 未登录：各方法均应 401。
  assert.equal((await call('/results')).status, 401)
  assert.equal((await call('/results', 'POST', { raceName: '测试赛事' })).status, 401)
  assert.equal((await call('/results/1', 'PUT', { raceName: 'x' })).status, 401)
  assert.equal((await call('/results/1', 'DELETE')).status, 401)

  const adminPassword = 'racepro-admin-test-pw-1'
  const setup = await fetch(origin + '/api/v1/auth/setup', {
    method: 'POST',
    headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: adminPassword }),
  })
  assert.equal(setup.status, 200, await setup.clone().text())
  const cookie = setup.headers.get('set-cookie').split(';')[0]

  // 必填字段缺失：raceName 为空应 422。
  const missingName = await call('/results', 'POST', { raceName: '' }, cookie)
  assert.equal(missingName.status, 422)
  assert.match(missingName.value.error || '', /赛事名称/)

  // finishTime/eventDate/rank 格式错误应 422。
  for (const [patch, message] of [
    [{ finishTime: '4:3:00' }, /完赛时间/],
    [{ finishTime: '25:60:00' }, /完赛时间/],
    [{ eventDate: '2026/03/01' }, /日期/],
    [{ eventDate: '2026-02-30' }, /日期/],
    [{ rankOverall: 0 }, /总名次/],
    [{ rankOverall: -1 }, /总名次/],
    [{ rankGender: 1.5 }, /性别名次/],
    [{ status: '未知状态' }, /成绩状态/],
  ]) {
    const rejected = await call('/results', 'POST', { raceName: '测试赛事', ...patch }, cookie)
    assert.equal(rejected.status, 422, JSON.stringify(patch))
    assert.match(rejected.value.error || '', message)
  }
  assert.deepEqual((await call('/results', 'GET', undefined, cookie)).value, [])

  // 新增一条完整成绩，确认返回字段与数据库落库一致。
  const payload = {
    raceId: 'race-abc',
    raceName: '戈壁超百',
    eventDate: '2026-03-01',
    groupName: '男子公开组',
    bibNo: '1001',
    finishTime: '30:15:08',
    rankOverall: 12,
    rankGender: 10,
    rankGroup: 3,
    status: 'finished',
    notes: '首次完赛',
  }
  const created = await call('/results', 'POST', payload, cookie)
  assert.equal(created.status, 201, JSON.stringify(created.value))
  assert.equal(created.value.raceName, '戈壁超百')
  assert.equal(created.value.eventDate, '2026-03-01')
  // 验证超过 24 小时的完赛时间不会被 to_char 截断为 06:15:08。
  assert.equal(created.value.finishTime, '30:15:08')
  assert.equal(created.value.rankOverall, 12)
  assert.equal(created.value.source, 'manual')
  assert.equal(created.value.sourceNote, '')
  assert.equal(typeof created.value.id, 'string')
  const resultId = created.value.id

  const row = (await database.query('SELECT * FROM public.race_results WHERE id=$1', [resultId])).rows[0]
  assert.equal(row.race_name, '戈壁超百')
  assert.equal(row.source, 'manual')
  assert.equal(row.source_note, '')
  const adminId = (await database.query("SELECT id FROM users WHERE username='admin'")).rows[0].id
  assert.equal(row.user_id, adminId)

  // 列表接口返回新增记录，并支持按 raceId 筛选。
  const list1 = await call('/results', 'GET', undefined, cookie)
  assert.equal(list1.status, 200)
  assert.equal(list1.value.length, 1)
  assert.equal(list1.value[0].id, resultId)
  const filtered = await call('/results?raceId=race-abc', 'GET', undefined, cookie)
  assert.equal(filtered.status, 200)
  assert.equal(filtered.value.length, 1)
  assert.equal(filtered.value[0].id, resultId)
  // 同用户另一场赛事、以及空串 raceId（视为不过滤）分别验证。
  assert.deepEqual((await call('/results?raceId=other-race', 'GET', undefined, cookie)).value, [])
  assert.equal((await call('/results?raceId=', 'GET', undefined, cookie)).value.length, 1)

  // 编辑：只传部分字段，其余字段保留原值。
  const partial = await call('/results/' + resultId, 'PUT', { notes: '已更新备注' }, cookie)
  assert.equal(partial.status, 200, JSON.stringify(partial.value))
  assert.equal(partial.value.notes, '已更新备注')
  assert.equal(partial.value.raceName, '戈壁超百')
  assert.equal(partial.value.finishTime, '30:15:08')
  assert.equal(partial.value.rankOverall, 12)
  assert.equal(partial.value.status, 'finished')

  // 编辑不存在的记录应 404。
  assert.equal((await call('/results/999999', 'PUT', { notes: 'x' }, cookie)).status, 404)

  // 第二个跑者账号：互相看不到彼此记录，编辑/删除对方记录应 404（不泄露是否存在）。
  const runnerPassword = 'racepro-runner2-test-pw-1'
  const register = await fetch(origin + '/api/v1/auth/register', {
    method: 'POST',
    headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'runner2', password: runnerPassword, nickname: '跑者二号', consent: true }),
  })
  assert.equal(register.status, 201, await register.clone().text())
  const cookie2 = register.headers.get('set-cookie').split(';')[0]

  const list2 = await call('/results', 'GET', undefined, cookie2)
  assert.equal(list2.status, 200)
  assert.deepEqual(list2.value, [])

  // 按同一 raceId 筛选也严格按账号隔离。
  assert.deepEqual((await call('/results?raceId=race-abc', 'GET', undefined, cookie2)).value, [])
  const runnerResult = await call('/results', 'POST', { raceId: 'race-abc', raceName: '另一人的戈壁超百' }, cookie2)
  assert.equal(runnerResult.status, 201, JSON.stringify(runnerResult.value))
  const runnerFiltered = await call('/results?raceId=race-abc', 'GET', undefined, cookie2)
  assert.equal(runnerFiltered.value.length, 1)
  assert.equal(runnerFiltered.value[0].id, runnerResult.value.id)
  assert.equal((await call('/results?raceId=race-abc', 'GET', undefined, cookie)).value.length, 1)
  assert.equal((await call('/results/' + runnerResult.value.id, 'DELETE', undefined, cookie2)).status, 200)

  const editOther = await call('/results/' + resultId, 'PUT', { notes: '企图篡改' }, cookie2)
  assert.equal(editOther.status, 404)

  const deleteOther = await call('/results/' + resultId, 'DELETE', undefined, cookie2)
  assert.equal(deleteOther.status, 404)

  // 删除不存在的记录同样 404。
  assert.equal((await call('/results/999999', 'DELETE', undefined, cookie)).status, 404)

  // 本人删除成功。
  const deleted = await call('/results/' + resultId, 'DELETE', undefined, cookie)
  assert.equal(deleted.status, 200, JSON.stringify(deleted.value))
  assert.equal(deleted.value.deleted, true)

  // 删除后再次 GET 列表确认已不在。
  const list3 = await call('/results', 'GET', undefined, cookie)
  assert.equal(list3.status, 200)
  assert.deepEqual(list3.value, [])
})
