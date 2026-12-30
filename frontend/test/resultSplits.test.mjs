// 每公里分段：格式化为纯函数，边界/异常值保护与读取接口行为回归测试。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SPLITS_EMPTY_TEXT,
  SPLITS_UNAVAILABLE_TEXT,
  formatSplitDuration,
  formatSplitElevation,
  formatSplitLabel,
  formatSplitMeters,
  formatSplitPace,
  normalizeSplits,
  splitsUnavailableMessage,
} from '../src/data/resultSplits.js'
import { fetchResultTrackSplits } from '../src/data/results.js'

test('分段用时格式化：0、298 秒、3600 秒及异常值', () => {
  assert.equal(formatSplitDuration(0), '00:00')
  assert.equal(formatSplitDuration(298), '04:58')
  assert.equal(formatSplitDuration(59), '00:59')
  assert.equal(formatSplitDuration(3599), '59:59')
  assert.equal(formatSplitDuration(3600), '1:00:00')
  assert.equal(formatSplitDuration(3661), '1:01:01')
  assert.equal(formatSplitDuration(36000), '10:00:00')
  assert.equal(formatSplitDuration(298.4), '04:58')
  assert.equal(formatSplitDuration(298.6), '04:59')
  for (const invalid of [-1, -0.5, null, undefined, '', NaN, Infinity, -Infinity, 'abc']) {
    assert.equal(formatSplitDuration(invalid), '—')
  }
})

test('分段配速格式化：m\'ss"/km 与异常值', () => {
  assert.equal(formatSplitPace(0), "0'00\"/km")
  assert.equal(formatSplitPace(300), "5'00\"/km")
  assert.equal(formatSplitPace(298), "4'58\"/km")
  assert.equal(formatSplitPace(3599), "59'59\"/km")
  assert.equal(formatSplitPace(3600), "60'00\"/km")
  assert.equal(formatSplitPace(359.6), "6'00\"/km")
  for (const invalid of [-1, null, undefined, '', NaN, Infinity, 'abc']) {
    assert.equal(formatSplitPace(invalid), '—')
  }
})

test('分段标签：完整公里、近似 1000m、尾段小数距离与异常值', () => {
  assert.equal(formatSplitLabel({ index: 1, isTail: false, distanceM: 1000 }), '第 1 公里')
  assert.equal(formatSplitLabel({ index: 3, isTail: false, distanceM: 999.6 }), '第 3 公里')
  assert.equal(formatSplitLabel({ index: 4, isTail: true, distanceM: 650 }), '尾段 0.65 公里')
  assert.equal(formatSplitLabel({ index: 4, isTail: true, distanceM: 150 }), '尾段 0.15 公里')
  assert.equal(formatSplitLabel({ index: 2, isTail: true, distanceM: 1000 }), '尾段 1.00 公里')
  assert.equal(formatSplitLabel({ index: 5, isTail: true, distanceM: 12345 }), '尾段 12.35 公里')
  assert.equal(formatSplitLabel({ isTail: false, distanceM: 1000 }, 7), '第 7 公里')
  assert.equal(formatSplitLabel({ isTail: true, distanceM: -10 }), '尾段 —')
  assert.equal(formatSplitLabel({ isTail: true, distanceM: null }), '尾段 —')
  assert.equal(formatSplitLabel(null, 2), '第 2 公里')
})

test('累计爬升与海拔格式化：0、小数、负数与 null', () => {
  assert.equal(formatSplitMeters(0), '0 m')
  assert.equal(formatSplitMeters(12), '12 m')
  assert.equal(formatSplitMeters(105.4), '105 m')
  assert.equal(formatSplitElevation(105.4), '105 m')
  assert.equal(formatSplitElevation(null), '—')
  assert.equal(formatSplitElevation(undefined), '—')
  assert.equal(formatSplitMeters(null), '—')
  assert.equal(formatSplitMeters(-3), '—')
  assert.equal(formatSplitMeters(NaN), '—')
  assert.equal(formatSplitMeters(Infinity), '—')
  assert.equal(formatSplitMeters(''), '—')
})

test('分段载荷归一化与不可用原因文案', () => {
  assert.equal(normalizeSplits(null), null)
  assert.equal(normalizeSplits(undefined), null)
  assert.equal(normalizeSplits([]), null)
  assert.equal(normalizeSplits('text'), null)

  const unavailable = normalizeSplits({ available: false, reason: 'no_time', items: [{ index: 1 }] })
  assert.deepEqual(unavailable, { available: false, reason: 'no_time', items: [] })
  assert.equal(splitsUnavailableMessage(unavailable.reason), SPLITS_UNAVAILABLE_TEXT)

  const one = { index: 1, isTail: false, distanceM: 1000, durationSec: 300, paceSecPerKm: 300, cumulativeElevationGainM: 12, elevationM: 105.4 }
  const ready = normalizeSplits({ available: true, reason: null, items: [one, null, 'bad', []] })
  assert.deepEqual(ready, { available: true, reason: null, items: [one] })
  assert.equal(splitsUnavailableMessage(ready.reason), SPLITS_EMPTY_TEXT)
  assert.equal(splitsUnavailableMessage('other'), SPLITS_EMPTY_TEXT)
  assert.deepEqual(normalizeSplits({ available: true, items: 'bad' }), { available: true, reason: null, items: [] })
  assert.deepEqual(normalizeSplits({ available: true, reason: 42, items: [] }), { available: true, reason: null, items: [] })
})

test('读取已保存轨迹分段接口：同源 GET 与 404/错误处理', async () => {
  const original = globalThis.fetch
  const calls = []
  try {
    globalThis.fetch = async (url, init) => {
      calls.push({ url, init })
      return { status: 200, ok: true, json: async () => ({ available: true, reason: null, items: [] }) }
    }
    const payload = await fetchResultTrackSplits('7')
    assert.deepEqual(payload, { available: true, reason: null, items: [] })
    assert.equal(calls[0].url, '/api/v1/results/7/track/splits')
    assert.equal(calls[0].init.credentials, 'same-origin')
    assert.equal(calls[0].init.method, undefined)
    await fetchResultTrackSplits('a/b')
    assert.equal(calls[1].url, '/api/v1/results/a%2Fb/track/splits')

    globalThis.fetch = async () => ({ status: 404, ok: false, json: async () => ({ error: '未找到' }) })
    assert.equal(await fetchResultTrackSplits('7'), null)

    globalThis.fetch = async () => ({ status: 503, ok: false, json: async () => ({ error: '分段服务暂不可用' }) })
    await assert.rejects(() => fetchResultTrackSplits('7'), (error) => error.message === '分段服务暂不可用' && error.status === 503)

    globalThis.fetch = async () => ({ status: 500, ok: false, json: async () => { throw new SyntaxError('bad json') } })
    await assert.rejects(() => fetchResultTrackSplits('7'), (error) => error.message === '加载每公里分段失败。' && error.status === 500)
  } finally {
    globalThis.fetch = original
  }
})
