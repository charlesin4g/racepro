import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { fixture } from './fixture.mjs'
import { buildResultInput, summarizeResults, STANDARD_GROUPS } from './results.mjs'

test('标准距离组别校验与 PB 汇总整理纯函数', () => {
  assert.deepEqual(STANDARD_GROUPS, ['5', '10', '半马', '全马', '50', '100', '其他'])
  // 合法值规范化去空格；空值视为未分组；非法值 422。
  assert.equal(buildResultInput({ raceName: 'x', standardGroup: ' 全马 ' }).standardGroup, '全马')
  assert.equal(buildResultInput({ raceName: 'x', standardGroup: '' }).standardGroup, null)
  assert.equal(buildResultInput({ raceName: 'x', standardGroup: null }).standardGroup, null)
  assert.throws(() => buildResultInput({ raceName: 'x', standardGroup: '马拉松' }), /标准距离组别/)
  assert.throws(() => buildResultInput({ raceName: 'x', standardGroup: 42 }), /标准距离组别/)
  // 合并更新：未提交时沿用当前值，提交 null 清空。
  assert.equal(buildResultInput({ raceName: 'x' }, { raceName: '旧', standardGroup: '10' }).standardGroup, '10')
  assert.equal(buildResultInput({ raceName: 'x', standardGroup: null }, { raceName: '旧', standardGroup: '10' }).standardGroup, null)

  // summarizeResults：固定组别顺序、只保留有 best 的组别、时间转数字、verified 布尔。
  const rows = [
    { kind: 'best', id: '2', raceId: 'r2', raceName: '半马赛', eventDate: '2026-04-01', raceType: 'marathon', netTime: '01:30:00', gunTime: '01:32:00', timeSeconds: '5400', standardGroup: '半马', groupName: '男子半马', source: 'manual', verified: false, groupCount: '2' },
    { kind: 'best', id: '1', raceId: 'r1', raceName: '全马赛', eventDate: '2026-11-01', raceType: 'marathon', netTime: '03:45:12', gunTime: '03:50:01', timeSeconds: '13512', standardGroup: '全马', groupName: '男子全马', source: 'manual', verified: true, groupCount: '1' },
    { kind: 'totals', totalsTotal: '9', totalsFinished: '7' },
  ]
  assert.deepEqual(summarizeResults(rows), {
    totals: { results: 9, finished: 7 },
    groups: [
      { group: '半马', count: 2, best: { resultId: '2', raceId: 'r2', raceName: '半马赛', eventDate: '2026-04-01', raceType: 'marathon', netTime: '01:30:00', gunTime: '01:32:00', timeSeconds: 5400, groupName: '男子半马', source: 'manual', verified: false } },
      { group: '全马', count: 1, best: { resultId: '1', raceId: 'r1', raceName: '全马赛', eventDate: '2026-11-01', raceType: 'marathon', netTime: '03:45:12', gunTime: '03:50:01', timeSeconds: 13512, groupName: '男子全马', source: 'manual', verified: true } },
    ],
  })
  assert.deepEqual(summarizeResults([]), { totals: { results: 0, finished: 0 }, groups: [] })
  assert.deepEqual(summarizeResults(undefined), { totals: { results: 0, finished: 0 }, groups: [] })
})

test('GET /api/v1/results/summary：登录、账号隔离、完赛过滤、净成绩优先与 >24h 排序', async (t) => {
  const database = await fixture()
  const port = Number(process.env.RESULTS_SUMMARY_TEST_PORT || 18804)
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
    return { status: res.status, value: await res.json().catch(() => null) }
  }
  const register = async (username) => {
    const res = await fetch(origin + '/api/v1/auth/register', {
      method: 'POST',
      headers: { origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password: 'RunnerPass-2026!', confirmPassword: 'RunnerPass-2026!', nickname: username, consent: true }),
    })
    assert.equal(res.status, 201, await res.clone().text())
    return res.headers.get('set-cookie').split(';')[0]
  }

  // 未登录 401。
  assert.equal((await call('/results/summary')).status, 401)

  const alice = await register('runneralice')
  const bob = await register('runnerbob')

  // 空数据：groups 为空，totals 全 0。
  assert.deepEqual((await call('/results/summary', 'GET', undefined, alice)).value, { totals: { results: 0, finished: 0 }, groups: [] })

  // 无数据时 standard_group 为空的成绩不参与 PB，但仍计入 totals。
  const ungrouped = await call('/results', 'POST', { raceName: '未分组赛', eventDate: '2026-05-01', netTime: '02:00:00' }, alice)
  assert.equal(ungrouped.status, 201, JSON.stringify(ungrouped.value))
  assert.equal(ungrouped.value.standardGroup, null)
  assert.equal(ungrouped.value.verified, false)

  // 全马：最快的一条净成绩生效；DNF 即使时间更短也排除；净成绩缺失时回退枪声成绩。
  const races = [
    { raceId: 'm-slow', raceName: '慢全马', eventDate: '2026-01-01', standardGroup: '全马', groupName: '男子全马', gunTime: '04:10:00', netTime: '04:05:00', status: 'finished' },
    { raceId: 'm-fast', raceName: '快全马', eventDate: '2026-11-01', standardGroup: '全马', groupName: '男子全马', gunTime: '03:50:01', netTime: '03:45:12', status: 'finished' },
    { raceId: 'm-dnf', raceName: '退赛全马', eventDate: '2026-06-01', standardGroup: '全马', gunTime: '01:00:00', netTime: '00:59:00', status: 'dnf' },
    { raceId: 'm-gun', raceName: '无净成绩全马', eventDate: '2026-03-01', standardGroup: '全马', gunTime: '03:40:00', status: 'finished' },
    { raceId: 'm-dq', raceName: 'DQ 全马', eventDate: '2026-04-01', standardGroup: '全马', gunTime: '02:00:00', status: 'dq' },
    { raceId: 'm-dns', raceName: 'DNS 全马', eventDate: '2026-04-02', standardGroup: '全马', gunTime: '02:00:00', status: 'dns' },
    { raceId: 'm-notime', raceName: '无时间完赛', eventDate: '2026-04-03', standardGroup: '全马', status: 'finished' },
    // 超过 24 小时：100 组按秒比较，30:15:08 比 25:00:00 更慢。
    { raceId: 't-100-short', raceName: '百公里快', eventDate: '2026-07-01', standardGroup: '100', gunTime: '25:30:00', netTime: '25:00:00', status: 'finished' },
    { raceId: 't-100-long', raceName: '百公里慢', eventDate: '2026-08-01', standardGroup: '100', gunTime: '30:25:08', netTime: '30:15:08', status: 'finished' },
    // 5 / 10 / 半马 / 50 / 其他 各一条，验证固定组别顺序。
    { raceId: 'g-5', raceName: '五公里', eventDate: '2026-02-01', standardGroup: '5', netTime: '00:22:00', status: 'finished' },
    { raceId: 'g-10', raceName: '十公里', eventDate: '2026-02-02', standardGroup: '10', netTime: '00:45:00', status: 'finished' },
    { raceId: 'g-half', raceName: '半马赛', eventDate: '2026-02-03', standardGroup: '半马', netTime: '01:35:00', status: 'finished' },
    { raceId: 'g-50', raceName: '五十公里', eventDate: '2026-02-04', standardGroup: '50', netTime: '05:30:00', status: 'finished' },
    { raceId: 'g-other', raceName: '其他距离', eventDate: '2026-02-05', standardGroup: '其他', netTime: '03:00:00', status: 'finished' },
  ]
  for (const race of races) {
    const created = await call('/results', 'POST', race, alice)
    assert.equal(created.status, 201, JSON.stringify(created.value))
  }
  // 非法组别 422；客户端不能自设 verified。
  const badGroup = await call('/results', 'POST', { raceName: '非法', standardGroup: '马拉松' }, alice)
  assert.equal(badGroup.status, 422)
  assert.match(badGroup.value.error, /标准距离组别/)
  const forged = await call('/results', 'POST', { raceName: '伪造验证', netTime: '00:20:00', verified: true }, alice)
  assert.equal(forged.status, 201, JSON.stringify(forged.value))
  assert.equal(forged.value.verified, false)

  // 另一个用户的数据不得混入。
  const bobResult = await call('/results', 'POST', { raceName: 'Bob 全马', standardGroup: '全马', netTime: '02:50:00' }, bob)
  assert.equal(bobResult.status, 201, JSON.stringify(bobResult.value))

  const summary = await call('/results/summary', 'GET', undefined, alice)
  assert.equal(summary.status, 200, JSON.stringify(summary.value))
  // 总数 = 14 条分组成绩 + 1 条未分组 + 1 条伪造验证；完赛 = 14 条中排除 dnf/dq/dns 后 11 条 + 2 条 = 13。
  assert.deepEqual(summary.value.totals, { results: races.length + 2, finished: 13 })
  assert.deepEqual(summary.value.groups.map((g) => g.group), ['5', '10', '半马', '全马', '50', '100', '其他'])
  const byGroup = Object.fromEntries(summary.value.groups.map((g) => [g.group, g]))
  // 全马：净成绩优先 → 快全马 03:45:12（比枪声 03:40:00 的 m-gun 更慢，但 m-gun 只有枪声 3:40）
  // 正确口径为每条成绩取 COALESCE(net, gun)：m-fast=13512s，m-gun=13200s，所以最佳是 m-gun 03:40:00。
  assert.equal(byGroup['全马'].best.raceName, '无净成绩全马')
  assert.equal(byGroup['全马'].best.netTime, null)
  assert.equal(byGroup['全马'].best.gunTime, '03:40:00')
  assert.equal(byGroup['全马'].best.timeSeconds, 13200)
  assert.equal(byGroup['全马'].best.groupName, '')
  assert.equal(byGroup['全马'].best.verified, false)
  assert.equal(byGroup['全马'].best.source, 'manual')
  // 全马参与 PB 的仅 finished 且有用时：m-slow, m-fast, m-gun 共 3 条（dnf/dns/dq/无用时排除）。
  assert.equal(byGroup['全马'].count, 3)
  // 100：超过 24 小时按秒比较，25:00:00 胜出。
  assert.equal(byGroup['100'].best.raceName, '百公里快')
  assert.equal(byGroup['100'].best.netTime, '25:00:00')
  assert.equal(byGroup['100'].best.timeSeconds, 25 * 3600)
  // 其他组别。
  assert.equal(byGroup['5'].best.raceName, '五公里')
  assert.equal(byGroup['10'].best.netTime, '00:45:00')
  assert.equal(byGroup['半马'].best.netTime, '01:35:00')
  assert.equal(byGroup['50'].best.netTime, '05:30:00')
  assert.equal(byGroup['其他'].best.raceName, '其他距离')
  // Bob 的摘要只有他自己的全马 02:50:00。
  const bobSummary = await call('/results/summary', 'GET', undefined, bob)
  assert.equal(bobSummary.status, 200)
  assert.deepEqual(bobSummary.value.totals, { results: 1, finished: 1 })
  assert.equal(bobSummary.value.groups.length, 1)
  assert.equal(bobSummary.value.groups[0].best.raceName, 'Bob 全马')
  assert.equal(bobSummary.value.groups[0].best.timeSeconds, 10200)

  // 修改成绩后摘要即时反映：把 m-gun 的净成绩改成 03:30:00，仍为全马最佳且净成绩非空。
  const gunId = summary.value.groups.find((g) => g.group === '全马').best.resultId
  const patched = await call('/results/' + gunId, 'PATCH', { netTime: '03:30:00', raceName: '无净成绩全马' }, alice)
  assert.equal(patched.status, 200, JSON.stringify(patched.value))
  const afterPatch = await call('/results/summary', 'GET', undefined, alice)
  const full = afterPatch.value.groups.find((g) => g.group === '全马')
  assert.equal(full.best.netTime, '03:30:00')
  assert.equal(full.best.timeSeconds, 12600)

  // 删除成绩后摘要即时减少。
  const deleted = await call('/results/' + gunId, 'DELETE', undefined, alice)
  assert.equal(deleted.status, 200)
  const afterDelete = await call('/results/summary', 'GET', undefined, alice)
  const fullAfter = afterDelete.value.groups.find((g) => g.group === '全马')
  assert.equal(fullAfter.count, 2)
  assert.equal(fullAfter.best.raceName, '快全马')
  assert.equal(fullAfter.best.timeSeconds, 13512)
})
