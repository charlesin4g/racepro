import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import {
  LOAD_DISCLAIMER,
  buildWeeklySeries,
  currentWeekKey,
  formatLoad,
  formatRatio,
  loadRatioLabel,
  maxSeriesValue,
  summarizeLoad,
  weekDistanceKm,
  weekLoad,
} from '../src/data/trainingStats.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const NOW = new Date('2026-05-12T10:00:00+08:00')
const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

const item = (date, type, distanceKm, rpe, durationMin = null) => ({ date, type, distanceKm, rpe, durationMin })

test('周跑量只统计跑/越野，4 周滚动均值按 4 周分母计算', () => {
  assert.equal(weekDistanceKm([item('2026-05-11', 'run', '10.00', 7), item('2026-05-12', 'rest', '5.00', 1), item('2026-05-13', 'trail', '18.00', 8), item('2026-05-14', 'strength', '2.00', 5)]), 28)
  assert.equal(weekDistanceKm([]), 0)
  assert.equal(currentWeekKey(NOW), '2026-05-11')

  const series = buildWeeklySeries([
    item('2026-05-11', 'run', '10.00', 7),
    item('2026-05-06', 'run', '20.00', 6),
    item('2026-04-28', 'trail', '30.00', 8),
    item('2026-04-22', 'run', '40.00', 5),
    item('2026-04-15', 'run', '50.00', 5),
  ], { now: NOW, weeks: 6 })
  assert.equal(series.length, 6)
  assert.equal(series.at(-1).key, '2026-05-11')
  assert.equal(series.at(-1).distanceKm, 10)
  assert.equal(series.at(-1).rollingAvg4, 25) // (10+20+30+40)/4
  assert.equal(series.at(-2).distanceKm, 20)
  assert.equal(series.at(-2).rollingAvg4, 35) // (20+30+40+50)/4
  assert.equal(series[0].rollingAvg4, 0)
  assert.equal(series[0].hasData, false)
  assert.equal(maxSeriesValue(series), 50)
  // 缺周按 0 计，不偷换分母
  const sparse = buildWeeklySeries([item('2026-05-11', 'run', '20.00', 7)], { now: NOW, weeks: 4 })
  assert.deepEqual(sparse.map((row) => row.distanceKm), [0, 0, 0, 20])
  assert.equal(sparse.at(-1).rollingAvg4, 5)
})

test('训练负荷估算、RPE 缺失标注与急性:慢性比边界', () => {
  assert.deepEqual(weekLoad([item('2026-05-11', 'run', '10.00', 7), item('2026-05-12', 'run', '5.00', null)], 'distance'), { load: 70, missingRpe: 1 })
  assert.deepEqual(weekLoad([item('2026-05-11', 'run', '10.00', 7), item('2026-05-12', 'rest', '0', 2)], 'duration'), { load: 0, missingRpe: 0 })
  assert.deepEqual(weekLoad([item('2026-05-11', 'run', '10.00', 7, 60)], 'duration'), { load: 420, missingRpe: 0 })

  // 近 4 周：本周 100、前两周各 100、其余 0 → 平均 75，ACR = 100/75
  const items = [
    item('2026-05-11', 'run', '10.00', 10),
    item('2026-05-04', 'run', '20.00', 5),
    item('2026-04-27', 'run', '10.00', 10),
  ]
  const load = summarizeLoad(items, { now: NOW, basis: 'distance' })
  assert.equal(load.current, 100)
  assert.equal(load.average, 75)
  assert.equal(load.ratio, 1.33)
  assert.equal(load.label, '高于 4 周均值')
  assert.equal(load.hasData, true)
  assert.equal(load.missingRpe, 0)

  // 无 RPE 缺失记录、无数据时显示「数据不足」而非 Infinity
  const empty = summarizeLoad([], { now: NOW })
  assert.equal(empty.ratio, null)
  assert.equal(empty.label, '数据不足')
  assert.equal(empty.hasData, false)
  const noRpe = summarizeLoad([item('2026-05-11', 'run', '10.00', null)], { now: NOW })
  assert.equal(noRpe.current, 0)
  assert.equal(noRpe.average, 0)
  assert.equal(noRpe.ratio, null)
  assert.equal(noRpe.label, '数据不足')
  assert.equal(noRpe.missingRpe, 1)

  assert.equal(loadRatioLabel(null), '数据不足')
  assert.equal(loadRatioLabel(0.5), '低于 4 周均值')
  assert.equal(loadRatioLabel(1), '接近 4 周均值')
  assert.equal(loadRatioLabel(1.5), '高于 4 周均值')
  assert.equal(formatLoad(75), '75')
  assert.equal(formatLoad(75.5), '75.5')
  assert.equal(formatLoad(null), '—')
  assert.equal(formatRatio(null), '—')
  assert.equal(formatRatio(1.333), '1.33')
  assert.equal(LOAD_DISCLAIMER, '估算值，非医学建议')
})

test('统计面板：免责声明常驻、口径切换、图表无障碍与文字表', async () => {
  const source = read('components/TrainingStatsPanel.jsx')
  assert.match(source, /估算值，非医学建议|LOAD_DISCLAIMER/)
  assert.match(source, /按距离/)
  assert.match(source, /按时长/)
  assert.match(source, /role="img" aria-label="近 12 周周跑量柱状图与 4 周滚动均值折线"/)
  assert.match(source, /<caption className="visually-hidden">/)
  assert.match(source, /aria-pressed=\{basis === option\.value\}/)
  assert.match(source, /暂无足够数据生成周跑量趋势/)
  assert.match(source, /暂无已完成打卡，无法估算负荷/)
  assert.match(source, /缺 RPE，未计入负荷/)
  const styles = read('styles.css')
  const theme = read('theme.css')
  assert.match(styles, /\.training-load-note \{[\s\S]*?background: var\(--amber-bg\)/)
  assert.match(theme, /\[data-theme="trail"\] \.training-chart-bar \{ background: var\(--forest-2\)/)
  assert.match(theme, /\[data-theme="trail"\] \.training-load-bar \{ background: var\(--forest\)/)
  const page = read('pages/Training.jsx')
  assert.match(page, /<TrainingStatsPanel items=\{statsItems \?\? items\} \/>/)
})

test('统计面板在 jsdom 中渲染估算卡片、ACR 文案与免责声明', async () => {
  const code = transformSync(read('components/TrainingStatsPanel.jsx')
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"]\s*$/gm, '')
    .replace(/^export default /gm, 'const TrainingStatsPanel = '), { loader: 'jsx' }).code
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { pretendToBeVisual: true })
  const hadWindow = Object.hasOwn(globalThis, 'window')
  const oldWindow = globalThis.window
  const oldDocument = globalThis.document
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  try {
    const React = await import('react')
    const { createRoot } = await import('react-dom/client')
    const act = React.act
    const lib = {
      React, act,
      useMemo: React.useMemo, useState: React.useState,
      IconChart: () => null, IconTrendingUp: () => null,
      LOAD_BASES: [{ value: 'distance', label: '按距离' }, { value: 'duration', label: '按时长' }],
      LOAD_DISCLAIMER,
      buildWeeklySeries, formatLoad, formatRatio, maxSeriesValue, summarizeLoad,
      formatDistance: (v) => `${Number(v).toFixed(2)} km`,
      weekInfo: (d) => ({ key: d, start: d, end: d, week: 20, year: 2026 }),
    }
    const keys = Object.keys(lib)
    // eslint-disable-next-line no-new-func
    const Panel = new Function(...keys, `${code}; return TrainingStatsPanel`)(...keys.map((k) => lib[k]))
    const root = createRoot(document.getElementById('root'))
    const items = [
      { date: '2026-05-11', type: 'run', distanceKm: '10.00', durationMin: 60, rpe: 7 },
      { date: '2026-05-12', type: 'run', distanceKm: '5.00', durationMin: 30, rpe: null },
    ]
    await act(async () => { root.render(React.createElement(Panel, { items, now: NOW })) })
    const text = document.body.textContent
    assert.match(text, /估算值，非医学建议/)
    assert.match(text, /本周估算负荷/)
    assert.match(text, /急性:慢性比（ACR）/)
    assert.match(text, /近 4 周有 1 次打卡缺 RPE/)
    assert.match(text, /低于 4 周均值|接近 4 周均值|高于 4 周均值|数据不足/)
    const buttons = [...document.querySelectorAll('.training-load .seg button')]
    assert.deepEqual(buttons.map((b) => b.textContent), ['按距离', '按时长'])
    assert.equal(buttons[0].getAttribute('aria-pressed'), 'true')
    await act(async () => { buttons[1].dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
    assert.equal(buttons[1].getAttribute('aria-pressed'), 'true')
    await act(async () => { root.unmount() })
  } finally {
    if (hadWindow) globalThis.window = oldWindow
    else delete globalThis.window
    globalThis.document = oldDocument
    dom.window.close()
  }
})
