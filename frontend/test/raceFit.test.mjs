// 适配度匹配（按我的水平）纯函数：三档分档边界、缺数据、样本不足、不可解析维度跳过、非 finished 过滤、空态判定。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  FIT_DISCLAIMER,
  FIT_REFERENCE_NOTE,
  FIT_TIERS,
  CUTOFF_THRESHOLDS,
  ITRA_THRESHOLDS,
  RATIO_THRESHOLDS,
  TIER_THRESHOLDS,
  buildCapability,
  evaluateRaceFit,
  fitAvailability,
  fitSortKey,
  formatSeconds,
  normalizeHistory,
  parseResultTimeSeconds,
  rankRacesByFit,
  summarizeRaceFit,
} from '../src/data/raceFit.js'

const profile = { gender: 'male', age: 35, itraIndex: 600, itraPerformanceScore: 620 }
const trailResults = [
  { id: 'r1', raceId: 'a', raceName: '50K', raceType: 'trail', eventDate: '2025-10-01', status: 'finished', netTime: '09:00:00', netDistanceKm: 50, elevationGainM: 2500 },
  { id: 'r2', raceId: 'b', raceName: '30K', raceType: 'trail', eventDate: '2026-04-01', status: 'finished', netTime: '04:10:00', netDistanceKm: 30, elevationGainM: 1200 },
  { id: 'r3', raceId: 'c', raceName: '100K DNF', raceType: 'trail', eventDate: '2026-08-01', status: 'dnf', netTime: '05:00:00', netDistanceKm: 80, elevationGainM: 4000 },
  { id: 'r4', raceId: 'd', raceName: 'DNS', raceType: 'trail', eventDate: '2026-09-01', status: 'dns', netTime: '', netDistanceKm: 100, elevationGainM: 5000 },
  { id: 'r5', raceId: 'e', raceName: 'DQ', raceType: 'trail', eventDate: '2026-09-02', status: 'dq', netTime: '08:00:00', netDistanceKm: 60, elevationGainM: 3000 },
]

function raceWith(group, extra = {}) {
  return { id: 'race', name: '测试赛事', type: 'trail', date: '2027-05-01', groups: [group], ...extra }
}

test('分档边界常量与输出三档（推荐 / 可挑战 / 进阶）', () => {
  assert.equal(TIER_THRESHOLDS.recommended, 2)
  assert.equal(TIER_THRESHOLDS.advanced, -2)
  assert.equal(RATIO_THRESHOLDS.comfortable, 0.85)
  assert.equal(RATIO_THRESHOLDS.near, 1.05)
  assert.equal(CUTOFF_THRESHOLDS.comfortable, 0.75)
  assert.equal(CUTOFF_THRESHOLDS.near, 0.95)
  assert.equal(ITRA_THRESHOLDS.high, 650)
  assert.equal(ITRA_THRESHOLDS.low, 400)
  assert.deepEqual(Object.values(FIT_TIERS).map((tier) => tier.label), ['推荐', '可挑战', '进阶', '暂无结论'])

  // 推荐：距离/爬升/关门都舒适 + 类型匹配
  const easy = evaluateRaceFit({
    race: raceWith({ name: '20K', distance: '20', elevation: '+800', cutoff: '6 小时', itraPoints: '1' }),
    profile,
    results: trailResults,
  })
  assert.equal(easy.status, 'ok')
  assert.equal(easy.tier.key, 'recommended')
  assert.equal(easy.tier.label, '推荐')
  assert.ok(easy.score >= TIER_THRESHOLDS.recommended)

  // 进阶：距离与爬升远超历史、关门不够、类型不匹配
  const hard = evaluateRaceFit({
    race: raceWith({ name: '100K', distance: '100', elevation: '+6000', cutoff: '20 小时', itraPoints: '4' }),
    profile,
    results: trailResults,
  })
  assert.equal(hard.tier.key, 'advanced')
  assert.equal(hard.tier.label, '进阶')
  assert.ok(hard.score <= TIER_THRESHOLDS.advanced)
  assert.ok(hard.reasons.some((reason) => reason.text.includes('距离 100 km，高于你已完成最长 50 km')))
  assert.ok(hard.reasons.some((reason) => reason.text.includes('爬升高于你历史最高 2500 m')))

  // 可挑战：类型匹配（+1）、距离/爬升接近（0）、关门余量接近（0）→ score 1
  const mid = evaluateRaceFit({
    race: raceWith({ name: '50K', distance: '52', elevation: '+2600', cutoff: '10 小时', itraPoints: '2' }),
    profile,
    results: trailResults,
  })
  assert.equal(mid.tier.key, 'challenge')
  assert.equal(mid.tier.label, '可挑战')
  assert.ok(mid.score > TIER_THRESHOLDS.advanced && mid.score < TIER_THRESHOLDS.recommended)
})

test('依据文案具体可解释，不含百分比或「一定适合」', () => {
  const result = evaluateRaceFit({
    race: raceWith({ name: '42K', distance: '41.7', elevation: '+2413', cutoff: '11 小时', itraPoints: '2' }),
    profile,
    results: trailResults,
  })
  assert.ok(result.reasons.length >= 2)
  for (const reason of result.reasons) {
    assert.equal(typeof reason.text, 'string')
    assert.doesNotMatch(reason.text, /%|％|完全适合|一定适合|必然完赛/)
  }
  assert.equal(result.disclaimer, FIT_DISCLAIMER)
  assert.equal(result.referenceNote, FIT_REFERENCE_NOTE)
  assert.match(FIT_DISCLAIMER, /浏览器计算/)
  assert.match(FIT_DISCLAIMER, /不构成报名资格判断/)
  assert.match(FIT_REFERENCE_NOTE, /以主办方最新公告为准/)
})

test('非 finished 不计入：dnf/dns/dq 被过滤并记录数量', () => {
  const normalized = normalizeHistory(trailResults)
  assert.equal(normalized.finished.length, 2)
  assert.equal(normalized.ignored, 3)
  assert.deepEqual(normalized.finished.map((record) => record.id), ['r1', 'r2'])
  const capability = buildCapability(profile, trailResults)
  assert.equal(capability.maxDistanceKm, 50)
  assert.equal(capability.maxGainM, 2500)
  assert.equal(capability.ignoredNonFinished, 3)
  // 只有非 finished 时等同无成绩
  const onlyDnf = evaluateRaceFit({
    race: raceWith({ name: '50K', distance: '50', elevation: '+2000', cutoff: '10 小时' }),
    profile: {},
    results: [trailResults[2], trailResults[3], trailResults[4]],
  })
  assert.equal(onlyDnf.status, 'empty')
  assert.equal(onlyDnf.tier.key, 'none')
})

test('空态判定：未登录 / 无 ITRA 且无成绩 / 仅 ITRA / 仅成绩', () => {
  const loggedOut = fitAvailability({ loggedIn: false, profile, results: trailResults })
  assert.equal(loggedOut.state, 'login')
  assert.match(loggedOut.message, /登录后/)
  const nothing = fitAvailability({ loggedIn: true, profile: { itraIndex: null, itraPerformanceScore: null }, results: [] })
  assert.equal(nothing.state, 'empty')
  assert.equal(nothing.showProfileLink, true)
  assert.equal(nothing.showMyRacesLink, true)
  const onlyItra = fitAvailability({ loggedIn: true, profile: { itraIndex: 500 }, results: [] })
  assert.equal(onlyItra.state, 'limited')
  assert.match(onlyItra.message, /缺少完赛成绩/)
  assert.equal(onlyItra.showMyRacesLink, true)
  assert.equal(onlyItra.showProfileLink, false)
  // 仅 ITRA 时评估不发档位，状态与可用性一致，不宣称已排序
  const onlyItraFit = evaluateRaceFit({ race: raceWith({ name: '50K', distance: '50' }), profile: { itraIndex: 500 }, results: [], loggedIn: true })
  assert.equal(onlyItraFit.status, 'limited')
  assert.equal(onlyItraFit.tier.key, 'none')
  const onlyResults = fitAvailability({ loggedIn: true, profile: {}, results: trailResults })
  assert.equal(onlyResults.state, 'ready')
  // 「按我的水平」状态条：limited 走提示分支（不显示已排序文案），且仅 ready 才排序
  const listSource = readFileSync(new URL('../src/pages/RaceList.jsx', import.meta.url), 'utf8')
  assert.match(listSource, /fitState === 'empty' \|\| fitState === 'limited'/)
  assert.match(listSource, /fitState !== 'ready'/)
  assert.match(listSource, /fitEnabled && fitState === 'ready' && fitByRace/)

  // 空态赛事结果：不发结论
  const empty = evaluateRaceFit({ race: raceWith({ name: '50K', distance: '50' }), profile: {}, results: [], loggedIn: true })
  assert.equal(empty.status, 'empty')
  assert.equal(empty.tier.key, 'none')
  assert.equal(empty.reasons.length, 0)
  const login = evaluateRaceFit({ race: raceWith({ name: '50K', distance: '50' }), loggedIn: false })
  assert.equal(login.status, 'login')
  assert.equal(login.tier.key, 'none')
})

test('缺数据不伪造结论：无距离/爬升/关门且无积分时 status=no-data', () => {
  const result = evaluateRaceFit({
    race: { id: 'x', name: '空壳赛事', type: 'trail', groups: [{ name: '未知组' }] },
    profile,
    results: trailResults,
  })
  // 类型匹配是唯一可用维度（< 2 个可评估维度）→ 不给档，只给依据与跳过说明
  assert.equal(result.status, 'no-data')
  assert.equal(result.tier.key, 'none')
  assert.equal(result.groupKm, null)
  assert.equal(result.groupGainM, null)
  assert.equal(result.cutoffHours, null)
  assert.deepEqual(result.skipped.map((item) => item.dimension).sort(), ['cutoff', 'distance', 'elevation'])
  for (const skipped of result.skipped) assert.ok(skipped.reason)
  assert.ok(result.insufficient, '可用维度不足 2 个时标记样本不足')

  // 连类型都没有、也没有任何组别数据 → 没有可用依据，不给档
  const nothing = evaluateRaceFit({
    race: { id: 'y', name: '全空', groups: [] },
    profile: {},
    results: [],
    loggedIn: true,
  })
  assert.equal(nothing.status, 'empty')
  assert.equal(nothing.tier.key, 'none')
})

test('文本不可解析的维度跳过并标注：距离/爬升/关门非数字', () => {
  const result = evaluateRaceFit({
    race: raceWith({ name: '怪数据', distance: '待定', elevation: '未公布', cutoff: '候选制', itraPoints: '待定' }),
    profile,
    results: trailResults,
  })
  const dimensions = result.skipped.map((item) => item.dimension)
  assert.ok(dimensions.includes('distance'))
  assert.ok(dimensions.includes('elevation'))
  assert.ok(dimensions.includes('cutoff'))
  assert.equal(result.groupKm, null)
  assert.equal(result.cutoffHours, null)
  const factorText = result.factors.filter((factor) => factor.state === 'skipped').map((factor) => factor.text).join(' ')
  assert.match(factorText, /无法解析，已跳过/)
  // 有类型的成绩仍然参与：类型匹配依据仍展示，但可用维度不足不给档
  assert.equal(result.reasons[0].dimension, 'type')
  assert.equal(result.status, 'no-data')
  assert.equal(result.tier.key, 'none')
})

test('样本不足：仅 1 条完赛记录时标记 insufficient 并给出提示', () => {
  const one = [trailResults[0]]
  const result = summarizeRaceFit({
    race: raceWith({ name: '50K', distance: '50', elevation: '+2000', cutoff: '10 小时' }),
    profile,
    results: one,
  })
  assert.equal(result.finishedCount, 1)
  assert.equal(result.insufficient, true)
  assert.match(result.note, /样本不足/)
  const two = summarizeRaceFit({
    race: raceWith({ name: '50K', distance: '50', elevation: '+2000', cutoff: '10 小时' }),
    profile,
    results: trailResults,
  })
  assert.equal(two.finishedCount, 2)
  assert.notEqual(two.insufficient, true)
})

test('关门比较仅用同类且距离接近的净成绩', () => {
  // 只有 marathon 成绩时，trail 赛事的关门维度被跳过
  const roadOnly = evaluateRaceFit({
    race: raceWith({ name: '50K', distance: '50', elevation: '+2000', cutoff: '10 小时' }),
    profile,
    results: [{ status: 'finished', raceType: 'marathon', netTime: '03:30:00', netDistanceKm: 42, elevationGainM: 100 }],
  })
  assert.ok(roadOnly.skipped.some((item) => item.dimension === 'cutoff'))
  // 同类但距离差距过大（30K 成绩对比 100K 组别）不比较关门
  const far = evaluateRaceFit({
    race: raceWith({ name: '100K', distance: '100', elevation: '+5000', cutoff: '20 小时' }),
    profile,
    results: trailResults,
  })
  assert.ok(far.skipped.some((item) => item.dimension === 'cutoff' && /距离与组别差距较大/.test(item.reason)))
  // 净成绩晚于关门 → 负向依据
  const slow = evaluateRaceFit({
    race: raceWith({ name: '50K', distance: '50', elevation: '+2500', cutoff: '8 小时' }),
    profile,
    results: trailResults,
  })
  assert.ok(slow.reasons.some((reason) => reason.dimension === 'cutoff' && /晚于关门时长/.test(reason.text)))
  assert.ok(slow.score < 0)
})

test('ITRA 自报修正与组别积分难度信号', () => {
  const base = { race: raceWith({ name: '50K', distance: '50', elevation: '+2500', cutoff: '12 小时', itraPoints: '2' }), results: trailResults }
  const high = evaluateRaceFit({ ...base, profile: { itraIndex: 750, itraPerformanceScore: 800 } })
  const mid = evaluateRaceFit({ ...base, profile })
  const low = evaluateRaceFit({ ...base, profile: { itraIndex: 350, itraPerformanceScore: 380 } })
  assert.equal(high.score, mid.score + 1)
  assert.equal(low.score, mid.score - 1)
  assert.match(high.reasons.find((reason) => reason.dimension === 'itra').text, /ITRA 指数 750/)
  // 组别积分：无距离/爬升数据时才影响分档；有数据时只作为难度参考并展示
  const pointsOnly = evaluateRaceFit({
    race: raceWith({ name: '积分组', distance: '', elevation: '', cutoff: '', itraPoints: '4' }),
    profile,
    results: trailResults,
  })
  assert.ok(pointsOnly.reasons.some((reason) => reason.dimension === 'itraPoints' && /4 分/.test(reason.text)))
  const withDemand = evaluateRaceFit({ ...base, profile })
  assert.ok(withDemand.factors.some((factor) => factor.dimension === 'itraPoints' && factor.band === 'mid'))
  // 组别积分缺失 → 跳过并标注
  const noPoints = evaluateRaceFit({ race: raceWith({ name: '无积分', distance: '50', elevation: '+2500', cutoff: '12 小时' }), profile, results: trailResults })
  assert.ok(noPoints.factors.some((factor) => factor.dimension === 'itraPoints' && factor.state === 'skipped'))
})

test('参赛要求：只展示原文，不自动判断资格', () => {
  const result = evaluateRaceFit({
    race: raceWith({ name: '42K', distance: '42', elevation: '+2400', cutoff: '11 小时', qualifying: '年龄18周岁以上，须有30公里越野完赛经历', description: 'ITRA 积分 2 分' }),
    profile,
    results: trailResults,
  })
  assert.equal(result.requirement.qualifying, '年龄18周岁以上，须有30公里越野完赛经历')
  assert.equal(result.requirement.description, 'ITRA 积分 2 分')
  // 不影响分数/分档：去掉要求后结果一致
  const withoutReq = evaluateRaceFit({
    race: raceWith({ name: '42K', distance: '42', elevation: '+2400', cutoff: '11 小时' }),
    profile,
    results: trailResults,
  })
  assert.equal(result.score, withoutReq.score)
  assert.equal(result.tier.key, withoutReq.tier.key)
})

test('固定输入输出稳定；排序：推荐 → 可挑战 → 进阶，无结论排最后', () => {
  const b = { ...raceWith({ name: '困难', distance: '100', elevation: '+6000', cutoff: '20 小时', itraPoints: '4' }), id: 'hard', name: '困难' }
  const c = { ...raceWith({ name: '中等', distance: '50', elevation: '+2500', cutoff: '10 小时', itraPoints: '2' }), id: 'mid', name: '中等' }
  const first = evaluateRaceFit({ race: c, profile, results: trailResults })
  const second = evaluateRaceFit({ race: c, profile, results: trailResults })
  assert.deepEqual(first, second, '相同输入结果稳定')
  const ranked = rankRacesByFit([b, c], { profile, results: trailResults })
  assert.deepEqual(ranked.map((item) => item.race.name), ['中等', '困难'])
  assert.ok(fitSortKey(ranked[0].fit) < fitSortKey(ranked[1].fit))
  const noData = rankRacesByFit([b, { id: 'z', name: '无数据', groups: [] }], { profile, results: [] })
  assert.equal(noData[0].fit.status, 'limited')
  assert.equal(noData[0].fit.tier.key, 'none')
  // 有完赛成绩但缺少任何可解析维度时仍为 no-data，无结论排最后
  const sparse = evaluateRaceFit({
    race: { id: 'z', name: '无数据', groups: [] },
    profile,
    results: trailResults.slice(0, 1).map((record) => ({ ...record, netDistanceKm: null, elevationGainM: null })),
  })
  assert.equal(sparse.status, 'no-data')
  assert.equal(sparse.tier.key, 'none')
})

test('成绩时间解析与格式化', () => {
  assert.equal(parseResultTimeSeconds('05:30:00'), 19800)
  assert.equal(parseResultTimeSeconds('30:15:59'), 30 * 3600 + 15 * 60 + 59)
  assert.equal(parseResultTimeSeconds('5:30'), null)
  assert.equal(parseResultTimeSeconds(''), null)
  assert.equal(formatSeconds(19800), '05:30:00')
  assert.equal(formatSeconds(0), '00:00:00')
  assert.equal(formatSeconds(NaN), '')
})

test('组别累计爬升使用千分位格式时按完整数值评估（`+9,900 m` 不是 9）', () => {
  const result = evaluateRaceFit({
    race: raceWith({ name: '100K', distance: '100', elevation: '+9,900 m', cutoff: '30 小时', startTime: '06:00' }),
    profile,
    results: trailResults,
  })
  assert.equal(result.status, 'ok')
  const elevation = result.factors.find((factor) => factor.dimension === 'elevation')
  assert.match(elevation.text, /组别 9900 m \/ 历史最高 2500 m/)
  assert.equal(result.factors.some((factor) => /组别 9 m/.test(factor.text)), false)
})
