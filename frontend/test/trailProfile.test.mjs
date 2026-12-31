// 越野赛道海拔剖面与关门点纯函数：爬升/下降解析、爬升密度、上海时区关门、组别横比与剖面数据构造。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  EMPTY_NOTE,
  MIN_ELEVATION_POINTS,
  buildElevationProfile,
  buildGroupTrailMetrics,
  buildTrailGroupBars,
  climbDensity,
  elevationGainLoss,
  estimateCutoffTime,
  groupDistanceKm,
  resolveCutoff,
  resolveStart,
} from '../src/data/trailProfile.js'
import { parseGpxPoints } from '../src/data/gpx.js'

const race = {
  id: 'huangshan',
  type: 'trail',
  date: '2027-03-21',
  distance: '42 / 33 / 20',
  elevation: '+2413 / -2100',
  groups: [
    { name: '42K双峰连穿组', distance: '42', actualDistance: '41.7', elevation: '+2413 / -2100', startTime: '2027-03-21T06:30', cutoff: '11 小时' },
    { name: '35K近月追风组', distance: '33', elevation: '+1979 / -1500', startTime: '07:30', cutoff: '9.5 小时' },
    { name: '20K梦回西施组', distance: '18.7', elevation: '+761', startTime: '08:30', cutoff: '候选制' },
    { name: '无数据组' },
  ],
}

test('爬升/下降解析：`+1457 / -198`、`+1233`、缺失与非法文本', () => {
  assert.deepEqual(elevationGainLoss('+1457 / -198'), { gain: 1457, loss: 198 })
  assert.deepEqual(elevationGainLoss('+1233'), { gain: 1233, loss: null })
  assert.deepEqual(elevationGainLoss('爬升 1500 米 / 下降 1200 米'), { gain: 1500, loss: 1200 })
  assert.deepEqual(elevationGainLoss(''), { gain: null, loss: null })
  assert.deepEqual(elevationGainLoss('待公布'), { gain: null, loss: null })
  // 千分位逗号（真实赛事数据如 `+9,900 m`）不能被解析成 9。
  assert.deepEqual(elevationGainLoss('+9,900 m'), { gain: 9900, loss: null })
  assert.deepEqual(elevationGainLoss('+9,900 / -8,800'), { gain: 9900, loss: 8800 })
  assert.deepEqual(elevationGainLoss('累计爬升 12,345 米，累计下降 11,000 米'), { gain: 12345, loss: 11000 })
})

test('爬升密度（m/km）：仅当爬升与距离均为正数时可算，否则 null', () => {
  assert.equal(climbDensity(2413, 41.7), 57.9)
  assert.equal(climbDensity(1233, 20), 61.7)
  assert.equal(climbDensity(0, 20), 0)
  assert.equal(climbDensity(null, 20), null)
  assert.equal(climbDensity(1000, null), null)
  assert.equal(climbDensity(1000, 0), null)
  assert.equal(climbDensity(1000, -1), null)
  assert.equal(climbDensity('abc', 20), null)
})

test('距离优先实际距离，回退标称距离与赛事级；多值文本取第一个', () => {
  assert.equal(groupDistanceKm(race, race.groups[0]), 41.7)
  assert.equal(groupDistanceKm(race, race.groups[1]), 33)
  assert.equal(groupDistanceKm({ distance: '50 / 25' }, { name: '组' }), 50)
  assert.equal(groupDistanceKm({}, {}), null)
  assert.equal(groupDistanceKm({ distance: '待定' }, {}), null)
  assert.equal(groupDistanceKm(race, { name: '组', distance: '199.5公里' }), 199.5)
})

test('组别越野指标：累计爬升密度、关门时长与预计关门时刻（上海时区）', () => {
  const a = buildGroupTrailMetrics(race, race.groups[0])
  assert.equal(a.groupName, '42K双峰连穿组')
  assert.equal(a.distanceKm, 41.7)
  assert.equal(a.elevationGainM, 2413)
  assert.equal(a.elevationLossM, 2100)
  assert.equal(a.climbDensity, 57.9)
  assert.equal(a.cutoffText, '11 小时')
  assert.equal(a.cutoffHours, 11)
  assert.equal(a.cutoffEstimateText, '2027-03-21 17:30')
  assert.equal(a.cutoffCrossDay, false)
  assert.equal(a.startText, '2027-03-21 06:30')
  assert.equal(a.hasOfficialProfile, false)
  assert.equal(a.profileNote, EMPTY_NOTE)
  assert.match(EMPTY_NOTE, /仅提供累计爬升与关门时长，暂无赛道剖面\/关门点数据/)

  // 35K：HH:MM 起跑用赛事日期补齐，9.5 小时 → 17:00
  const b = buildGroupTrailMetrics(race, race.groups[1])
  assert.equal(b.startText, '2027-03-21 07:30')
  assert.equal(b.cutoffEstimateText, '2027-03-21 17:00')
  assert.equal(b.climbDensity, 60)

  // 20K：cutoff 非数字 → 不估算，原样显示文本
  const c = buildGroupTrailMetrics(race, race.groups[2])
  assert.equal(c.cutoffText, '候选制')
  assert.equal(c.cutoffHours, null)
  assert.equal(c.cutoffEstimate, null)
  assert.equal(c.cutoffEstimateText, '')
  // 起跑缺失 + 合法关门 → 有截止时长但不估算时刻
  const missingStart = buildGroupTrailMetrics({ ...race, date: '' }, { name: 'X', distance: '10', cutoff: '3 小时' })
  assert.equal(missingStart.startParsed, false)
  assert.equal(missingStart.cutoffEstimate, null)
  assert.equal(missingStart.cutoffAvailable, true)
  // 组别缺数据：回退赛事级距离/爬升（42 km、+2413 m → 57.5 m/km）；起跑与关门仍为待公布
  const none = buildGroupTrailMetrics(race, race.groups[3])
  assert.equal(none.startText, '待公布')
  assert.equal(none.cutoffText, '待公布')
  assert.equal(none.distanceKm, 42)
  assert.equal(none.elevationGainM, 2413)
  assert.equal(none.climbDensity, 57.5)
  assert.equal(none.cutoffEstimate, null)
})

test('跨日/次日关门：起跑 20:00 + 9.5 小时 / 30 小时', () => {
  const late = buildGroupTrailMetrics({ date: '2027-03-21' }, { name: '夜跑', distance: '50', elevation: '+1000', startTime: '2027-03-21 20:00', cutoff: '9.5 小时' })
  assert.equal(late.cutoffEstimateText, '2027-03-22 05:30')
  assert.equal(late.cutoffCrossDay, true)
  assert.equal(late.cutoffEstimate.daysLater, 1)
  const long = buildGroupTrailMetrics({ date: '2027-03-21' }, { name: '百公里', distance: '100', elevation: '+3000', startTime: '06:00', cutoff: '30 小时' })
  assert.equal(long.cutoffEstimateText, '2027-03-22 12:00')
  assert.equal(long.cutoffCrossDay, true)
})

test('startTime 三种写法与缺失：HH:MM / YYYY-MM-DDTHH:MM / YYYY-MM-DD HH:MM', () => {
  const hm = resolveStart('06:30', '2027-03-21')
  assert.equal(hm.text, '2027-03-21 06:30')
  const iso = resolveStart('2027-03-21T06:30', '')
  assert.equal(iso.text, '2027-03-21 06:30')
  const space = resolveStart('2027-03-21 06:30', '')
  assert.equal(space.text, '2027-03-21 06:30')
  const missing = resolveStart('', '2027-03-21')
  assert.equal(missing.parsed, false)
  assert.equal(missing.text, '待公布')
  assert.equal(missing.ms, null)
  const invalid = resolveStart('06:30', '')
  assert.equal(invalid.parsed, false)
  assert.equal(invalid.text, '06:30', '保持原文展示，不猜测日期')
})

test('resolveCutoff：数字/小时/小数/时:分可解析，非数字与缺失原样展示', () => {
  assert.equal(resolveCutoff('11 小时').hours, 11)
  assert.equal(resolveCutoff('9.5').hours, 9.5)
  assert.equal(resolveCutoff('候选制').available, false)
  assert.equal(resolveCutoff('候选制').text, '候选制')
  assert.equal(resolveCutoff('').text, '待公布')
  assert.equal(resolveCutoff('').available, false)
})

test('多组别横向对比条：百分比按最大可解析值归一，无法解析的组别为 null', () => {
  const bars = buildTrailGroupBars(race)
  assert.equal(bars.length, 4)
  const byName = Object.fromEntries(bars.map((row) => [row.groupName, row]))
  assert.equal(byName['35K近月追风组'].densityPercent, 100, '60 m/km 为最大密度')
  assert.equal(byName['42K双峰连穿组'].densityPercent, Math.round((57.9 / 60) * 100))
  assert.equal(byName['42K双峰连穿组'].cutoffPercent, 100, '11 小时为最长关门')
  assert.equal(byName['35K近月追风组'].cutoffPercent, Math.round((9.5 / 11) * 100))
  assert.equal(byName['20K梦回西施组'].cutoffPercent, null)
  assert.equal(byName['20K梦回西施组'].densityPercent, Math.round((40.7 / 60) * 100))
  // 无数据组回退赛事级爬升/距离（57.5 m/km），关门缺失为 null
  assert.equal(byName['无数据组'].climbDensity, 57.5)
  assert.equal(byName['无数据组'].densityPercent, Math.round((57.5 / 60) * 100))
  assert.equal(byName['无数据组'].cutoffPercent, null)
  assert.deepEqual(buildTrailGroupBars({ groups: [] }), [])
  assert.deepEqual(buildTrailGroupBars(null), [])
})

test('个人轨迹剖面：有 ele 时构造采样曲线与等价表格行', () => {
  const points = [
    { lat: 30.0, lon: 120.0, ele: 100 },
    { lat: 30.01, lon: 120.01, ele: 180 },
    { lat: 30.02, lon: 120.02, ele: 150 },
    { lat: 30.03, lon: 120.03, ele: 220 },
    { lat: 30.04, lon: 120.04, ele: 200 },
  ]
  const profile = buildElevationProfile(points, { tableRows: 3 })
  assert.equal(profile.available, true)
  assert.equal(profile.reason, '')
  assert.equal(profile.totalPoints, 5)
  assert.equal(profile.elevationPoints, 5)
  assert.ok(profile.totalKm > 0)
  assert.equal(profile.samples[0].km, 0)
  assert.equal(profile.samples[0].ele, 100)
  assert.equal(profile.samples.at(-1).ele, 200)
  assert.equal(profile.minEle, 100)
  assert.equal(profile.maxEle, 220)
  assert.equal(profile.gainM, 80 + 70, '180-100=80，150→220=70')
  assert.equal(profile.lossM, 30 + 20, '180→150=30，220→200=20')
  assert.equal(profile.rows.length, 3)
  assert.equal(profile.rows[0].ele, 100)
  assert.equal(profile.rows.at(-1).ele, 200)
  for (const row of profile.rows) {
    assert.match(row.label, /^\d+\.\d km$/)
    assert.match(row.elevationLabel, /^\d+ m$/)
  }
})

test('个人轨迹剖面：无 ele、有效点不足、无轨迹点都返回空剖面与原因', () => {
  const noEle = buildElevationProfile([{ lat: 30, lon: 120 }, { lat: 30.01, lon: 120.01 }])
  assert.equal(noEle.available, false)
  assert.equal(noEle.reason, 'no_elevation')
  assert.deepEqual(noEle.samples, [])
  assert.deepEqual(noEle.rows, [])
  assert.equal(noEle.gainM, null)

  const oneEle = buildElevationProfile([{ lat: 30, lon: 120, ele: 100 }, { lat: 30.01, lon: 120.01 }])
  assert.equal(oneEle.available, false)
  assert.equal(oneEle.reason, 'no_elevation')

  const empty = buildElevationProfile([])
  assert.equal(empty.available, false)
  assert.equal(empty.reason, 'no_points')
  const nullProfile = buildElevationProfile(null)
  assert.equal(nullProfile.available, false)

  // 所有点同一位置 → 距离为 0，不画假曲线
  const sameSpot = buildElevationProfile([{ lat: 30, lon: 120, ele: 100 }, { lat: 30, lon: 120, ele: 120 }])
  assert.equal(sameSpot.available, false)
  assert.equal(sameSpot.reason, 'no_distance')

  // 有效海拔点阈值
  assert.equal(MIN_ELEVATION_POINTS, 2)
})

test('GPX 解析结果直接接入剖面：无 <ele> 的 GPX 返回空，带 ele 的返回可用剖面', () => {
  const withEle = '<gpx><trk><trkseg><trkpt lat="30.0" lon="120.0"><ele>100</ele></trkpt><trkpt lat="30.01" lon="120.01"><ele>150</ele></trkpt></trkseg></trk></gpx>'
  const withoutEle = '<gpx><trk><trkseg><trkpt lat="30.0" lon="120.0" /><trkpt lat="30.01" lon="120.01" /></trkseg></trk></gpx>'
  const parsedWith = parseGpxPoints(withEle)
  const parsedWithout = parseGpxPoints(withoutEle)
  assert.equal(parsedWithout.points.every((point) => point.ele === undefined), true)
  assert.equal(buildElevationProfile(parsedWith.points).available, true)
  assert.equal(buildElevationProfile(parsedWith.points).gainM, 50)
  assert.equal(buildElevationProfile(parsedWithout.points).available, false)
  assert.equal(buildElevationProfile(parsedWithout.points).reason, 'no_elevation')
})

test('estimateCutoffTime 输入校验：缺失/非法返回 null', () => {
  assert.equal(estimateCutoffTime(null, 10, 'hours'), null)
  assert.equal(estimateCutoffTime(undefined, 10, 'hours'), null)
  assert.equal(estimateCutoffTime(0, 10, 'hours'), null)
  assert.equal(estimateCutoffTime(Date.UTC(2027, 2, 21, 22, 30), 11, 'hours').text, '2027-03-22 17:30')
})
