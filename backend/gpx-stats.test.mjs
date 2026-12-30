import test from 'node:test'
import assert from 'node:assert/strict'
import {
  GPX_FILTER,
  analyzeGpx,
  gpxSplits,
  gpxStats,
  parseGpx,
  parseGpxTime,
  roundDistanceKm,
  roundElevation,
} from './gpx-stats.mjs'

const EARTH_RADIUS_M = 6371008.8
const DEGREES_PER_METER = 180 / (EARTH_RADIUS_M * Math.PI)
const BASE_TIME = Date.UTC(2026, 2, 1, 0, 0, 0)
const isoTime = (seconds) => new Date(BASE_TIME + seconds * 1000).toISOString()
const p = (lon, ele = '<ele>0</ele>') => `<trkpt lat="0" lon="${lon}">${ele}</trkpt>`
const gpx = (...segments) => `<gpx>${segments.map(s => `<trk><trkseg>${s}</trkseg></trk>`).join('')}</gpx>`

// 赤道附近沿经度前进 meters 米的纬度/经度（与算法使用同一地球半径，便于精确构造距离）。
function pointAt(meters, { ele = null, time = null, lat = 0 } = {}) {
  const lon = (meters * DEGREES_PER_METER).toFixed(12)
  return `<trkpt lat="${lat}" lon="${lon}">${ele === null ? '' : `<ele>${ele}</ele>`}${time === null ? '' : `<time>${typeof time === 'string' ? time : isoTime(time)}</time>`}</trkpt>`
}

// 26 个字母循环的简易伪随机抖动（确定性，不依赖 Math.random）。
function pseudoNoise(index) {
  return ((index * 37) % 17 - 8) / 2
}

test('rounding boundaries and fixed filter parameters', () => {
  assert.equal(roundDistanceKm(1234.5), 1.23)
  assert.equal(roundDistanceKm(1235), 1.24)
  assert.equal(roundElevation(12.5), 13)
  // 参数固定：任何改动都需要同步更新算法注释、分段口径与测试。
  // 这些参数是在黄山样例上实测折中的启发式近似（3 点位置平滑、0.25 米去重、1 米锚点），
  // 不宣称与 Strava 官方算法完全一致。
  assert.deepEqual(GPX_FILTER, {
    positionWindow: 3,
    elevationWindow: 5,
    elevationHysteresisM: 3,
    duplicateGapM: 0.25,
    minStepM: 1,
    spikeMinLegM: 50,
    spikeDetourFactor: 3,
    spikeDetourSlackM: 50,
    spikeMaxSpeedMps: 20,
    splitIntervalM: 1000,
    splitTailEpsilonM: 0.05,
  })
  // 3 米迟滞：2 米变化不计入，达到 3 米才计入。
  const small = gpxStats(gpx(p(0, '<ele>0</ele>') + p(.001, '<ele>2</ele>')))
  assert.equal(small.elevationGainM.value, 0)
  assert.equal(small.elevationLossM.value, 0)
  const threshold = gpxStats(gpx(p(0, '<ele>0</ele>') + p(.001, '<ele>3</ele>')))
  assert.equal(threshold.elevationGainM.value, 3)
  // 5 点平滑后，2–3 米级的孤立起伏被抑制为 0。
  const smoothed = gpxStats(gpx(
    [p(0, '<ele>0</ele>'), p(.001, '<ele>2</ele>'), p(.002, '<ele>3</ele>'), p(.003, '<ele>1</ele>'), p(.004, '<ele>0</ele>')].join(''),
  ))
  assert.equal(smoothed.elevationGainM.value, 0)
  assert.equal(smoothed.elevationLossM.value, 0)
})

test('segments and tracks do not connect; single point and route ignored', () => {
  const xml = `<gpx><wpt lat="0" lon="0"/><rte><rtept lat="0" lon="1"/></rte><trk><trkseg>${p(0)}${p(.001, '<ele>4</ele>')}</trkseg><trkseg>${p(30, '<ele>100</ele>')}</trkseg></trk><trk><trkseg>${p(60, '<ele>100</ele>')}${p(60.001, '<ele>104</ele>')}</trkseg></trk></gpx>`
  const stats = gpxStats(xml)
  assert.equal(stats.netDistanceKm.value, .22)
  assert.equal(stats.elevationGainM.value, 8)
  assert.equal(gpxStats('<gpx><rte><rtept lat="0" lon="1"/></rte></gpx>').netDistanceKm.reason, 'no_track_points')
})

test('missing elevation, zero distance and independent limits', () => {
  for (const ele of ['', '<ele>oops</ele>']) {
    const stats = gpxStats(gpx(p(0) + p(.001, ele)))
    assert.equal(stats.netDistanceKm.reason, null)
    assert.equal(stats.elevationGainM.reason, 'missing_elevation')
    assert.equal(stats.elevationLossM.reason, 'missing_elevation')
  }
  for (const lon of [0, .000001]) assert.equal(gpxStats(gpx(p(0) + p(lon))).elevationGainM.reason, 'zero_distance')
  const stats = gpxStats(gpx(p(0) + p(20, '<ele>50001</ele>') + p(21, '<ele>50000</ele>')))
  assert.equal(stats.netDistanceKm.reason, 'distance_out_of_range')
  assert.equal(stats.elevationGainM.reason, 'elevation_out_of_range')
  assert.equal(stats.elevationLossM.reason, null)
})

test('namespaces, CDATA, entities, time parsing and malformed XML', () => {
  const xml = '<g:gpx xmlns:g="urn:gpx"><g:trk><g:trkseg><g:trkpt lon="0" lat="0"><g:ele><![CDATA[0]]></g:ele></g:trkpt><!-- x --><g:trkpt lon="0.01" lat="&#48;" /></g:trkseg></g:trk></g:gpx>'
  assert.equal(gpxStats(xml).elevationGainM.reason, 'missing_elevation')
  for (const bad of ['<gpx><trk></gpx>', '<notgpx/>', gpx(p(181) + p(0)), gpx('<trkpt lat="x" lon="0"/>')]) assert.throws(() => parseGpx(bad), { status: 422 })

  assert.equal(parseGpxTime('2026-03-01T00:00:00Z'), Date.UTC(2026, 2, 1))
  assert.equal(parseGpxTime('2026-03-01T08:00:00+08:00'), Date.UTC(2026, 2, 1))
  assert.equal(parseGpxTime('2026-03-01T00:00:00.500'), Date.UTC(2026, 2, 1) + 500)
  assert.equal(parseGpxTime('2026-03-01t00:00:00z'), Date.UTC(2026, 2, 1))
  for (const bad of ['', 'yesterday', '2026-02-30T00:00:00Z', '2026-13-01T00:00:00Z', '2026-03-01 00:00:00'])
    assert.equal(parseGpxTime(bad), null)
  const parsed = parseGpx('<gpx><trk><trkseg><trkpt lat="0" lon="0"><time>2026-03-01T00:00:00Z</time></trkpt><trkpt lat="0" lon="0.001"><time>not-a-time</time></trkpt></trkseg></trk></gpx>')
  assert.equal(parsed[0][0].time, Date.UTC(2026, 2, 1))
  assert.equal(parsed[0][1].time, null)
})

test('GPS jitter: distance smoothing suppresses inflation without shrinking a clean route', () => {
  const count = 101
  const points = []
  for (let i = 0; i < count; i++) {
    const meters = i * 10
    const lateral = i < 2 || i >= count - 2 ? 0 : (i % 2 === 0 ? 4 : -4)
    points.push({ lat: lateral * DEGREES_PER_METER, lon: meters * DEGREES_PER_METER })
  }
  const haversine = (a, b) => {
    const dlat = (b.lat - a.lat) * Math.PI / 180
    const dlon = (b.lon - a.lon) * Math.PI / 180
    const h = Math.sin(dlat / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dlon / 2) ** 2
    return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(Math.min(1, h)))
  }
  let rawMeters = 0
  for (let i = 1; i < points.length; i++) rawMeters += haversine(points[i - 1], points[i])
  assert.ok(rawMeters > 1200, `raw jitter distance should be inflated, got ${rawMeters}`)
  const jitterXml = gpx(points.map(({ lat, lon }) => `<trkpt lat="${lat.toFixed(12)}" lon="${lon.toFixed(12)}"></trkpt>`).join(''))
  const smoothed = gpxStats(jitterXml).netDistanceKm.value
  assert.equal(smoothed, 1, `smoothed distance should be ~1.00 km, got ${smoothed}`)

  // 无抖动直线 1000 米不被削减。
  const clean = gpx(Array.from({ length: count }, (_, i) => `<trkpt lat="0" lon="${(i * 10 * DEGREES_PER_METER).toFixed(12)}"></trkpt>`).join(''))
  assert.equal(gpxStats(clean).netDistanceKm.value, 1)
})

test('elevation jitter: smoothing + hysteresis removes noise gain, clean climb preserved', () => {
  const count = 101
  const noisy = []
  const rawElevations = []
  for (let i = 0; i < count; i++) {
    const meters = i * 10
    const offset = i < 2 || i >= count - 2 ? 0 : (i % 2 === 0 ? 4 : -4)
    const elevation = 100 + offset
    rawElevations.push(elevation)
    noisy.push(`<trkpt lat="0" lon="${(meters * DEGREES_PER_METER).toFixed(12)}"><ele>${elevation}</ele></trkpt>`)
  }
  let naiveGain = 0
  let naiveLoss = 0
  for (let i = 1; i < rawElevations.length; i++) {
    const diff = rawElevations[i] - rawElevations[i - 1]
    if (diff > 0) naiveGain += diff
    else naiveLoss -= diff
  }
  assert.ok(naiveGain > 300 && naiveLoss > 300)
  const noisyStats = gpxStats(gpx(noisy.join('')))
  assert.equal(noisyStats.elevationGainM.value, 0)
  assert.equal(noisyStats.elevationLossM.value, 0)
  assert.ok(noisyStats.elevationGainM.value < naiveGain * 0.1)
  assert.ok(noisyStats.elevationLossM.value < naiveLoss * 0.1)

  // 平滑随机抖动（±4 米内伪随机）也显著低于直接累计正变化。
  const randomElevations = Array.from({ length: count }, (_, i) => 200 + pseudoNoise(i))
  const randomGpx = gpx(randomElevations.map((elevation, i) =>
    `<trkpt lat="0" lon="${(i * 10 * DEGREES_PER_METER).toFixed(12)}"><ele>${elevation}</ele></trkpt>`).join(''))
  let randomNaiveGain = 0
  for (let i = 1; i < randomElevations.length; i++) {
    const diff = randomElevations[i] - randomElevations[i - 1]
    if (diff > 0) randomNaiveGain += diff
  }
  const randomStats = gpxStats(randomGpx)
  assert.ok(randomNaiveGain > 50, `naive gain ${randomNaiveGain}`)
  assert.ok(randomStats.elevationGainM.value < randomNaiveGain * 0.5,
    `smoothed gain ${randomStats.elevationGainM.value} should be well below ${randomNaiveGain}`)

  // 1 米/10 米的线性爬升完整保留（5 点滤波对线性序列不改变中间值，3 米迟滞仅留末尾不足 3 米余量）。
  const climb = gpx(Array.from({ length: count }, (_, i) =>
    `<trkpt lat="0" lon="${(i * 10 * DEGREES_PER_METER).toFixed(12)}"><ele>${i}</ele></trkpt>`).join(''))
  const climbStats = gpxStats(climb)
  assert.equal(climbStats.elevationGainM.value, 99)
  assert.equal(climbStats.elevationLossM.value, 0)
  assert.equal(climbStats.netDistanceKm.value, 1)
})

test('3-point position smoothing and 1 m anchor keep 1 Hz curved tracks close to true length', () => {
  // 三点非共线：中间点 (10, 20) 经 [1,2,1]/4 平滑为 (10, 10)，两段各约 14.14 米，共 28.28 米→0.03 km；
  // 若沿用旧版 5 点窗口（不足 5 点不平滑）则原始折线约 44.72 米→0.04 km。
  const bump = gpx([
    `<trkpt lat="0" lon="0"><ele>0</ele></trkpt>`,
    `<trkpt lat="${(20 * DEGREES_PER_METER).toFixed(12)}" lon="${(10 * DEGREES_PER_METER).toFixed(12)}"><ele>0</ele></trkpt>`,
    `<trkpt lat="0" lon="${(20 * DEGREES_PER_METER).toFixed(12)}"><ele>0</ele></trkpt>`,
  ].join(''))
  assert.equal(gpxStats(bump).netDistanceKm.value, 0.03)

  // 1 Hz 采样（约 1 米/点）绕 20 米半径圆环 20 圈：真实周长约 2513 米→2.51 km。
  // 旧参数（5 点平滑 + 1 米去重 + 3 米锚点）会系统性压缩到 2.49 km；新参数保留弯道里程。
  const points = []
  for (let loop = 0; loop < 20; loop++)
    for (let i = 0; i < 126; i++) {
      const angle = 2 * Math.PI * i / 126
      const x = 20 * Math.sin(angle)
      const y = 20 * Math.cos(angle)
      points.push(`<trkpt lat="${(y * DEGREES_PER_METER).toFixed(12)}" lon="${(x * DEGREES_PER_METER).toFixed(12)}"><ele>100</ele></trkpt>`)
    }
  assert.equal(gpxStats(gpx(points.join(''))).netDistanceKm.value, 2.51)
})

test('outlier spikes and stationary duplicates are rejected before statistics', () => {
  // 几何尖刺：中间点偏离直线 500 米后折返。
  const spike = `<gpx><trk><trkseg><trkpt lat="0" lon="0"><ele>0</ele></trkpt><trkpt lat="${(500 * DEGREES_PER_METER).toFixed(12)}" lon="0"><ele>0</ele></trkpt><trkpt lat="0" lon="${(20 * DEGREES_PER_METER).toFixed(12)}"><ele>0</ele></trkpt></trkseg></trk></gpx>`
  assert.equal(gpxStats(spike).netDistanceKm.value, 0.02)

  // 时间速度尖刺：1 秒内跳 30 米再折返（两侧都超过 20 m/s），前后仅相距 10 米。
  const airborne = `<gpx><trk><trkseg>${pointAt(0, { ele: 0, time: 0 })}${pointAt(0, { ele: 0, time: 1, lat: 30 * DEGREES_PER_METER })}${pointAt(10, { ele: 0, time: 2 })}</trkseg></trk></gpx>`
  assert.equal(gpxStats(airborne).netDistanceKm.value, 0.01)

  // 原地微小抖动（< 0.25 米去重 + < 1 米锚点）不产生里程。
  const stationary = gpx(Array.from({ length: 40 }, (_, i) =>
    `<trkpt lat="${((i % 3 - 1) * 0.4 * DEGREES_PER_METER).toFixed(12)}" lon="${((i % 2) * 0.4 * DEGREES_PER_METER).toFixed(12)}"><ele>0</ele></trkpt>`).join(''))
  assert.equal(gpxStats(stationary).netDistanceKm.reason, 'zero_distance')
})

test('splits: 1 km boundary interpolation, pace and cumulative gain, plus tail segment', () => {
  // 0 / 600 / 1200 米，时间 0 / 180 / 360 秒，海拔 100 / 110 / 120 米。
  const xml = gpx([
    pointAt(0, { ele: 100, time: 0 }),
    pointAt(600, { ele: 110, time: 180 }),
    pointAt(1200, { ele: 120, time: 360 }),
  ].join(''))
  const { stats, splits } = analyzeGpx(parseGpx(xml))
  assert.equal(stats.netDistanceKm.value, 1.2)
  assert.equal(stats.elevationGainM.value, 20)
  assert.deepEqual(splits, {
    available: true,
    reason: null,
    items: [
      {
        index: 1,
        isTail: false,
        distanceM: 1000,
        durationSec: 300,
        paceSecPerKm: 300,
        cumulativeElevationGainM: 17,
        elevationM: 116.7,
      },
      {
        index: 2,
        isTail: true,
        distanceM: 200,
        durationSec: 60,
        paceSecPerKm: 300,
        cumulativeElevationGainM: 20,
        elevationM: 120,
      },
    ],
    totalDistanceM: 1200,
    elapsedSec: 360,
  })
  assert.deepEqual(gpxSplits(xml), splits)
})

test('splits: fractional boundary rounding and exact integer kilometers have no tail', () => {
  // 三点非等距轨迹的中间点会被 3 点位置平滑 [1,2,1]/4 从 600 米拉到 625 米，
  // 因此 1 公里处的时间/海拔内插按 625→1300 米区间计算（分段与插值规则本身不变）。
  const fractional = gpx([
    pointAt(0, { ele: 100, time: 0 }),
    pointAt(600, { ele: 110, time: 180 }),
    pointAt(1300, { ele: 120, time: 400 }),
  ].join(''))
  const fractionalSplits = gpxSplits(fractional)
  assert.equal(fractionalSplits.available, true)
  assert.equal(fractionalSplits.items.length, 2)
  assert.equal(fractionalSplits.items[0].durationSec, 302.2)
  assert.equal(fractionalSplits.items[0].paceSecPerKm, 302.2)
  assert.equal(fractionalSplits.items[0].elevationM, 115.6)
  assert.equal(fractionalSplits.items[0].cumulativeElevationGainM, 16)
  assert.equal(fractionalSplits.items[1].isTail, true)
  assert.equal(fractionalSplits.items[1].distanceM, 300)
  assert.equal(fractionalSplits.items[1].durationSec, 97.8)
  assert.equal(fractionalSplits.items[1].paceSecPerKm, 325.9)
  assert.equal(fractionalSplits.items[1].elevationM, 120)
  assert.equal(fractionalSplits.items[1].cumulativeElevationGainM, 20)

  const integerKm = gpx([
    pointAt(0, { ele: 100, time: 0 }),
    pointAt(1000, { ele: 110, time: 300 }),
    pointAt(2000, { ele: 120, time: 600 }),
  ].join(''))
  const exact = gpxSplits(integerKm)
  assert.equal(exact.available, true)
  assert.equal(exact.items.length, 2)
  assert.equal(exact.items.every(item => item.isTail === false && item.distanceM === 1000), true)
  assert.deepEqual(exact.items.map(item => item.index), [1, 2])
  assert.deepEqual(exact.items.map(item => item.durationSec), [300, 300])
  assert.deepEqual(exact.items.map(item => item.paceSecPerKm), [300, 300])
  assert.deepEqual(exact.items.map(item => item.cumulativeElevationGainM), [10, 20])
  assert.deepEqual(exact.items.map(item => item.elevationM), [110, 120])
})

test('splits: track shorter than 1 km yields only the tail segment', () => {
  const xml = gpx([
    pointAt(0, { ele: 10, time: 0 }),
    pointAt(300, { ele: 16, time: 90 }),
  ].join(''))
  assert.deepEqual(gpxSplits(xml), {
    available: true,
    reason: null,
    items: [{
      index: 1,
      isTail: true,
      distanceM: 300,
      durationSec: 90,
      paceSecPerKm: 300,
      cumulativeElevationGainM: 6,
      elevationM: 16,
    }],
    totalDistanceM: 300,
    elapsedSec: 90,
  })
})

test('splits: trkseg gaps use actual timestamps and do not connect distance', () => {
  const xml = gpx(
    [pointAt(0, { ele: 100, time: 0 }), pointAt(600, { ele: 110, time: 180 })].join(''),
    // 第二段从累计 600 米处继续，但时间戳在 120 秒停顿后从 300 秒开始。
    [pointAt(600, { ele: 110, time: 300 }), pointAt(1200, { ele: 120, time: 420 })].join(''),
  )
  const splits = gpxSplits(xml)
  assert.equal(splits.available, true)
  assert.equal(splits.totalDistanceM, 1200)
  assert.equal(splits.elapsedSec, 420)
  const [full, tail] = splits.items
  assert.equal(full.durationSec, 380)
  assert.equal(tail.durationSec, 40)
  assert.equal(tail.distanceM, 200)
  // 空间上分离的 trkseg 不会产生跨段连接距离（沿用既有分段规则）。
  const disjoint = gpx(
    [pointAt(0, { ele: 100, time: 0 }), pointAt(100, { ele: 110, time: 60 })].join(''),
    [pointAt(50000, { ele: 110, time: 3600 }), pointAt(50100, { ele: 120, time: 3660 })].join(''),
  )
  assert.equal(gpxStats(disjoint).netDistanceKm.value, 0.2)
})

test('splits: unavailable without valid monotonic timestamps or usable distance', () => {
  // 缺失时间
  assert.deepEqual(gpxSplits(gpx([pointAt(0, { ele: 0 }), pointAt(1200, { ele: 10 })].join(''))).reason, 'no_time')
  // 无法解析的时间
  const garbage = gpx([
    pointAt(0, { ele: 0, time: 'not-a-time' }),
    pointAt(1200, { ele: 10, time: 100 }),
  ].join(''))
  assert.equal(gpxSplits(garbage).available, false)
  assert.equal(gpxSplits(garbage).reason, 'no_time')
  assert.deepEqual(gpxSplits(garbage).items, [])
  // 任一点缺时间
  const partial = gpx([
    pointAt(0, { ele: 0, time: 0 }),
    pointAt(600, { ele: 5 }),
    pointAt(1200, { ele: 10, time: 200 }),
  ].join(''))
  assert.equal(gpxSplits(partial).reason, 'no_time')
  // 时间倒退（非单调不减）
  const backwards = gpx([
    pointAt(0, { ele: 0, time: 0 }),
    pointAt(600, { ele: 5, time: 100 }),
    pointAt(1200, { ele: 10, time: 50 }),
  ].join(''))
  assert.equal(gpxSplits(backwards).reason, 'no_time')
  // 所有时间相同 → 经过时间为 0，无法计算配速
  const frozen = gpx([
    pointAt(0, { ele: 0, time: 0 }),
    pointAt(1200, { ele: 10, time: 0 }),
  ].join(''))
  assert.equal(gpxSplits(frozen).reason, 'no_time')
  // 上传/统计本身不受无效时间影响
  assert.equal(gpxStats(backwards).netDistanceKm.value, 1.2)
  // 零距离
  const zero = gpx([pointAt(0, { ele: 0, time: 0 }), pointAt(0, { ele: 0, time: 10 })].join(''))
  assert.equal(gpxSplits(zero).reason, 'no_distance')
  // 距离超限（复用既有 1000 公里超限口径）
  const huge = gpx([pointAt(0, { ele: 0, time: 0 }), pointAt(1100000, { ele: 0, time: 6000 })].join(''))
  assert.equal(gpxSplits(huge).reason, 'distance_out_of_range')
})

test('splits: missing elevation yields null elevationM', () => {
  const allMissing = gpx([
    pointAt(0, { time: 0 }),
    pointAt(600, { time: 180 }),
    pointAt(1200, { time: 360 }),
  ].join(''))
  const splits = gpxSplits(allMissing)
  assert.equal(splits.available, true)
  assert.deepEqual(splits.items.map(item => item.elevationM), [null, null])
  assert.deepEqual(splits.items.map(item => item.cumulativeElevationGainM), [0, 0])

  // 边界两侧任一点缺海拔时该分段点海拔为 null；其余分段点仍提供有效海拔与累计爬升。
  const partial = gpx([
    pointAt(0, { ele: 100, time: 0 }),
    pointAt(600, { time: 180 }),
    pointAt(1200, { ele: 120, time: 360 }),
  ].join(''))
  const partialSplits = gpxSplits(partial)
  assert.equal(partialSplits.available, true)
  assert.equal(partialSplits.items[0].elevationM, null)
  assert.equal(partialSplits.items[0].cumulativeElevationGainM, 13)
  assert.equal(partialSplits.items[1].elevationM, 120)
  assert.equal(partialSplits.items[1].cumulativeElevationGainM, 20)
})
