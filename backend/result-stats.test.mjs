import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { fixture } from './fixture.mjs'
import {
  MIN_SAMPLE_SIZE,
  INSUFFICIENT_NOTICE,
  formatDuration,
  percentileNearestRank,
  buildDistribution,
  officialPercentile,
  aggregatePercentile,
  buildResultStats,
} from './result-stats.mjs'

const PORT = Number(process.env.RESULT_STATS_TEST_PORT || 18813)

async function boot(database, port = PORT) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
    env: { ...database.env, PORT: port },
    windowsHide: true,
  })
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => { throw Error('服务未启动') }),
  ])
  return child
}

async function stop(child) {
  if (child?.exitCode === null && child?.signalCode === null) {
    const done = once(child, 'exit')
    child.kill()
    await done
  }
}

function client(port = PORT) {
  const state = { cookie: '' }
  return {
    state,
    async call(path, method = 'GET', body, code = 200) {
      const res = await fetch('http://127.0.0.1:' + port + '/api/v1' + path, {
        method,
        headers: {
          origin: 'http://127.0.0.1:' + port,
          cookie: state.cookie,
          'Content-Type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      if (res.headers.has('set-cookie'))
        state.cookie = res.headers.get('set-cookie').split(';')[0]
      const value = await res.json()
      assert.equal(res.status, code, JSON.stringify(value))
      return value
    },
  }
}

test('成绩分布与百分位纯函数：分位、四桶、官方优先顺序与站内聚合', () => {
  assert.equal(MIN_SAMPLE_SIZE, 5)
  assert.equal(INSUFFICIENT_NOTICE, '样本不足，暂不展示分布与百分位')
  // 时长格式化：至少两位小时，四舍五入秒
  assert.equal(formatDuration(0), '00:00:00')
  assert.equal(formatDuration(3661), '01:01:01')
  assert.equal(formatDuration(360000), '100:00:00')
  assert.equal(formatDuration(59.6), '00:01:00')

  // 最近秩法
  const sample = [100, 200, 300, 400, 500]
  assert.equal(percentileNearestRank(sample, 25), 200)
  assert.equal(percentileNearestRank(sample, 50), 300)
  assert.equal(percentileNearestRank(sample, 75), 400)
  assert.equal(percentileNearestRank(sample, 0), 100)
  assert.equal(percentileNearestRank(sample, 100), 500)
  assert.equal(percentileNearestRank([], 50), null)

  // 四桶：t <= p25 / p25 < t <= p50 / p50 < t <= p75 / t > p75，四桶之和 = n
  const dist = buildDistribution([300, 100, 500, 200, 400])
  assert.deepEqual(dist, {
    p25: '00:03:20',
    p50: '00:05:00',
    p75: '00:06:40',
    fastest: '00:01:40',
    slowest: '00:08:20',
    buckets: [
      { key: 'q1', label: '前 25%', count: 2 },
      { key: 'q2', label: '25%–50%', count: 1 },
      { key: 'q3', label: '50%–75%', count: 1 },
      { key: 'q4', label: '后 25%', count: 1 },
    ],
  })
  for (const times of [[1, 2, 3, 4, 5, 6, 7], [60, 120, 120, 180, 240], [10, 20, 30, 40, 50, 60, 70, 80]]) {
    const d = buildDistribution(times)
    assert.equal(d.buckets.reduce((sum, b) => sum + b.count, 0), times.length)
  }
  assert.equal(buildDistribution([]), null)

  // 官方名次百分位：按选择顺序取第一个有效对；组别名次优先（传 group）
  const rec = {
    rankOverall: 2, totalOverall: 4,
    rankGender: 1, totalGender: 10,
    rankGroup: 1, totalGroup: 2,
  }
  assert.equal(officialPercentile(rec, false), 50) // (4-2)/4 = 50%
  assert.equal(officialPercentile(rec, true), 50) // (2-1)/2 = 50%
  // 优先顺序：overall → gender → group
  assert.equal(officialPercentile({ ...rec, rankOverall: 5 }, false), 90) // overall 无效 → gender (10-1)/10
  assert.equal(officialPercentile({ ...rec, rankOverall: 5, rankGender: null }, false), 50) // → group
  assert.equal(officialPercentile({ ...rec, rankOverall: null, rankGender: null, rankGroup: null }, false), null)
  // 非法对：total < 2、rank > total、非整数
  assert.equal(officialPercentile({ rankOverall: 1, totalOverall: 1 }, false), null)
  assert.equal(officialPercentile({ rankOverall: 3, totalOverall: 2 }, false), null)
  assert.equal(officialPercentile({ rankOverall: 1.5, totalOverall: 4 }, false), null)
  // rank = total → 0.0；四舍五入一位小数
  assert.equal(officialPercentile({ rankOverall: 4, totalOverall: 4 }, false), 0)
  assert.equal(officialPercentile({ rankOverall: 2, totalOverall: 3 }, false), 33.3)
  assert.equal(officialPercentile(null, false), null)
  // 传入 group 时只接受组别/总体对（不回落性别）
  assert.equal(officialPercentile({ rankOverall: 1, totalOverall: 2, rankGender: 1, totalGender: 10, rankGroup: null, totalGroup: null }, true), 50)

  // 站内聚合百分位：严格慢于本人条数 / (n - 1)
  const times = [100, 200, 300, 400, 500]
  assert.equal(aggregatePercentile(300, times), 50)
  assert.equal(aggregatePercentile(100, times), 100)
  assert.equal(aggregatePercentile(500, times), 0)
  assert.equal(aggregatePercentile(250, times), 75)
  assert.equal(aggregatePercentile(100, [100, 100, 200, 300, 400]), 75) // 并列不计
  assert.equal(aggregatePercentile(300, [300]), null)
  assert.equal(aggregatePercentile(NaN, times), null)

  // buildResultStats：样本不足时 distribution/me 均为 null；达标时官方优先、回退聚合
  const insufficient = buildResultStats({
    raceId: 'r', group: '', sampleSeconds: [1, 2, 3, 4],
    meRecord: { netSeconds: 2, rankOverall: 1, totalOverall: 4 },
  })
  assert.deepEqual(insufficient, {
    raceId: 'r',
    group: '',
    sampleSize: 4,
    minimumSampleSize: 5,
    sufficient: false,
    notice: INSUFFICIENT_NOTICE,
    distribution: null,
    me: null,
  })
  const official = buildResultStats({
    raceId: 'r', group: '', sampleSeconds: times,
    meRecord: { netSeconds: 300, rankOverall: 2, totalOverall: 4 },
  })
  assert.equal(official.sufficient, true)
  assert.equal(official.me.basis, 'official')
  assert.equal(official.me.officialPercentile, 50)
  assert.equal(official.me.aggregatePercentile, 50)
  assert.equal(official.me.percentile, 50)
  assert.equal(official.me.netTime, '00:05:00')
  assert.equal(official.me.label, '超过 50% 的完赛选手')
  const aggregate = buildResultStats({
    raceId: 'r', group: '', sampleSeconds: times,
    meRecord: { netSeconds: 300, rankOverall: null },
  })
  assert.equal(aggregate.me.basis, 'aggregate')
  assert.equal(aggregate.me.officialPercentile, null)
  assert.equal(aggregate.me.aggregatePercentile, 50)
  assert.equal(aggregate.me.percentile, 50)
  assert.equal(aggregate.me.label, '超过 50% 的站内完赛样本')
  const noMe = buildResultStats({ raceId: 'r', group: '', sampleSeconds: times, meRecord: null })
  assert.equal(noMe.sufficient, true)
  assert.equal(noMe.me, null)
})

test('同场成绩分布 API：登录只读、样本过滤、组别、官方/聚合百分位与隐私', async (t) => {
  const database = await fixture()
  const child = await boot(database)
  t.after(async () => {
    await stop(child)
    await database.close()
  })
  const guest = client()
  const me = client()

  const password = 'RunnerPassword-2026!'
  await me.call('/auth/register', 'POST', {
    username: 'statsrunner', password, confirmPassword: password,
    nickname: '统计跑者', consent: true,
  }, 201)
  const meId = (await database.query("SELECT id FROM users WHERE username='statsrunner'")).rows[0].id

  for (const raceId of ['stats-a', 'stats-b', 'stats-c', 'stats-small', 'stats-empty']) {
    await database.query(`INSERT INTO races(id,name,name_norm,race_type,status,event_date,location,description,deadline,source_name)
      VALUES($1,$2,lower($2),'trail','open','2099-01-01','杭州','描述','2098-12-01T00:00+08:00','人工录入')`,
    [raceId, '赛事 ' + raceId])
  }
  let sampleIndex = 0
  async function addResult(raceId, userId, seconds, opts = {}) {
    await database.query(`INSERT INTO race_results(user_id,race_id,race_name,group_name,net_time,status,
        rank_overall,total_overall,rank_gender,total_gender,rank_group,total_group)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [
      userId, raceId, '赛事 ' + raceId, opts.group || '',
      seconds === null ? null : `${seconds} seconds`,
      opts.status || 'finished',
      opts.rankOverall ?? null, opts.totalOverall ?? null,
      opts.rankGender ?? null, opts.totalGender ?? null,
      opts.rankGroup ?? null, opts.totalGroup ?? null,
    ])
  }
  async function addSampleUser() {
    const name = 'statsample' + (sampleIndex++)
    const id = (await database.query(
      "INSERT INTO users(username,email,display_name,password_hash) VALUES ($1,$2,$3,'x') RETURNING id",
      [name, name + '@example.test', name])).rows[0].id
    await database.query('INSERT INTO racepro_profiles(user_id,nickname) VALUES($1,$2)', [id, '昵称' + name])
    return id
  }
  const other = async () => addSampleUser()

  // stats-a：6 条完赛（含 me，1 条 B 组），另有 dnf 与无净成绩完赛各 1 条不应计入
  await addResult('stats-a', meId, 4000, {
    group: 'A', rankOverall: 3, totalOverall: 6, rankGender: 2, totalGender: 4,
    rankGroup: 3, totalGroup: 5,
  })
  await addResult('stats-a', await other(), 3600, { group: 'A' })
  await addResult('stats-a', await other(), 3800, { group: 'A' })
  await addResult('stats-a', await other(), 4200, { group: 'A' })
  await addResult('stats-a', await other(), 4400, { group: 'A' })
  await addResult('stats-a', await other(), 4600, { group: 'B' })
  await addResult('stats-a', await other(), 1000, { group: 'A', status: 'dnf' })
  await addResult('stats-a', await other(), null, { group: 'A', status: 'finished' })
  await addResult('stats-a', await other(), 500, { group: 'A', status: 'dns' })

  // stats-b：官方名次无效（total < 2 或 rank > total）→ 聚合兜底
  await addResult('stats-b', meId, 4000, {
    rankOverall: 2, totalOverall: 1, rankGroup: 3, totalGroup: 2,
  })
  await addResult('stats-b', await other(), 3500)
  await addResult('stats-b', await other(), 3900)
  await addResult('stats-b', await other(), 4100)
  await addResult('stats-b', await other(), 4300)

  // stats-c：overall 无效 → 回落 gender；group 优先组别名次
  await addResult('stats-c', meId, 3600, {
    group: 'G1', rankOverall: 7, totalOverall: 6, rankGender: 1, totalGender: 2,
    rankGroup: 1, totalGroup: 4,
  })
  for (const [idx, group] of ['G1', 'G1', 'G1', 'G2'].entries())
    await addResult('stats-c', await other(), 3600 + (idx + 1) * 100, { group })

  // stats-small：4 条完赛 + 1 条 dnf → 样本不足，me 为 null
  await addResult('stats-small', meId, 4000, { rankOverall: 1, totalOverall: 4 })
  for (const seconds of [3800, 4200, 4600]) await addResult('stats-small', await other(), seconds)
  await addResult('stats-small', await other(), 100, { status: 'dnf' })

  // 鉴权与方法
  await guest.call('/races/stats-a/result-stats', 'GET', undefined, 401)
  await me.call('/races/stats-a/result-stats', 'POST', {}, 405)
  assert.equal((await guest.call('/races/__missing__/result-stats', 'GET', undefined, 401)).error.includes('登录'), true)
  const missing = await me.call('/races/__missing__/result-stats', 'GET', undefined, 404)
  assert.equal(missing.error, '赛事不存在')

  // 未传 group：总体样本 6；官方名次优先，aggregate 为参考
  const overall = await me.call('/races/stats-a/result-stats')
  assert.deepEqual(Object.keys(overall).sort(),
    ['distribution', 'group', 'me', 'minimumSampleSize', 'raceId', 'sampleSize', 'sufficient'])
  assert.equal(overall.raceId, 'stats-a')
  assert.equal(overall.group, '')
  assert.equal(overall.sampleSize, 6)
  assert.equal(overall.minimumSampleSize, 5)
  assert.equal(overall.sufficient, true)
  assert.deepEqual(overall.distribution, {
    p25: '01:03:20',
    p50: '01:06:40',
    p75: '01:13:20',
    fastest: '01:00:00',
    slowest: '01:16:40',
    buckets: [
      { key: 'q1', label: '前 25%', count: 2 },
      { key: 'q2', label: '25%–50%', count: 1 },
      { key: 'q3', label: '50%–75%', count: 2 },
      { key: 'q4', label: '后 25%', count: 1 },
    ],
  })
  assert.deepEqual(overall.me, {
    netTime: '01:06:40',
    basis: 'official',
    officialPercentile: 50,
    aggregatePercentile: 60,
    percentile: 50,
    label: '超过 50% 的完赛选手',
  })

  // 传 group=A：仅 A 组 5 条样本；组别名次优先
  const grouped = await me.call('/races/stats-a/result-stats?group=A')
  assert.equal(grouped.group, 'A')
  assert.equal(grouped.sampleSize, 5)
  assert.deepEqual(grouped.distribution, {
    p25: '01:03:20',
    p50: '01:06:40',
    p75: '01:10:00',
    fastest: '01:00:00',
    slowest: '01:13:20',
    buckets: [
      { key: 'q1', label: '前 25%', count: 2 },
      { key: 'q2', label: '25%–50%', count: 1 },
      { key: 'q3', label: '50%–75%', count: 1 },
      { key: 'q4', label: '后 25%', count: 1 },
    ],
  })
  assert.deepEqual(grouped.me, {
    netTime: '01:06:40',
    basis: 'official',
    officialPercentile: 40,
    aggregatePercentile: 50,
    percentile: 40,
    label: '超过 40% 的完赛选手',
  })
  // 不存在的组别：样本 0，样本不足，me 不参与该组
  const noGroup = await me.call('/races/stats-a/result-stats?group=Z')
  assert.equal(noGroup.sampleSize, 0)
  assert.equal(noGroup.sufficient, false)
  assert.equal(noGroup.distribution, null)
  assert.equal(noGroup.me, null)

  // stats-b：无有效官方名次 → 聚合百分位
  const fallback = await me.call('/races/stats-b/result-stats')
  assert.equal(fallback.sampleSize, 5)
  assert.equal(fallback.me.basis, 'aggregate')
  assert.equal(fallback.me.officialPercentile, null)
  assert.equal(fallback.me.aggregatePercentile, 50)
  assert.equal(fallback.me.percentile, 50)
  assert.equal(fallback.me.label, '超过 50% 的站内完赛样本')

  // stats-c：总体取 gender（overall 无效）；传 group=G1 取组别（组别样本 4 → 不足）
  const genderFallback = await me.call('/races/stats-c/result-stats')
  assert.equal(genderFallback.sampleSize, 5)
  assert.equal(genderFallback.me.basis, 'official')
  assert.equal(genderFallback.me.officialPercentile, 50)
  assert.equal(genderFallback.me.percentile, 50)
  const g1 = await me.call('/races/stats-c/result-stats?group=G1')
  assert.equal(g1.sampleSize, 4)
  assert.equal(g1.sufficient, false)
  assert.equal(g1.me, null)
  // stats-c 的 5 条总样本中，group=G1 有 4 条 + G2 1 条 → 传 group=G2 也需 4 条样本不足

  // stats-small：4 条完赛（dnf 不计）→ 样本不足，distribution/me 均为 null
  const small = await me.call('/races/stats-small/result-stats')
  assert.deepEqual(small, {
    raceId: 'stats-small',
    group: '',
    sampleSize: 4,
    minimumSampleSize: 5,
    sufficient: false,
    notice: '样本不足，暂不展示分布与百分位',
    distribution: null,
    me: null,
  })
  const empty = await me.call('/races/stats-empty/result-stats')
  assert.equal(empty.sampleSize, 0)
  assert.equal(empty.sufficient, false)
  assert.equal(empty.notice, '样本不足，暂不展示分布与百分位')
  assert.equal(empty.distribution, null)
  assert.equal(empty.me, null)

  // 未登录用户即使达标也只能 401；不泄露任何他人明细 / 用户名 / userId
  const raw = JSON.stringify(overall) + JSON.stringify(grouped)
  assert.equal(raw.includes('statsrunner'), false)
  assert.equal(raw.includes(meId), false)
  assert.equal(raw.includes('statsample'), false)
  assert.equal(raw.includes('昵称'), false)
  assert.equal(/userId|userId|username|author|nickname/i.test(raw), false)
  assert.deepEqual(Object.keys(overall.me).sort(),
    ['aggregatePercentile', 'basis', 'label', 'netTime', 'officialPercentile', 'percentile'])
})
