import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  STANDARD_GROUPS,
  emptyResultForm,
  formatSummaryTime,
  payloadFromForm,
  recommendStandardGroup,
  resultFormFromRecord,
  resultSourceLabel,
  standardGroupLabel,
  summaryHeadline,
  fetchResultsSummary,
} from '../src/data/results.js'
import { prepWindow, summarizePrepWindow, PREP_DAYS } from '../src/data/racePrep.js'

test('标准距离组别：枚举、标签、按距离推荐与表单往返', () => {
  assert.deepEqual(STANDARD_GROUPS, ['5', '10', '半马', '全马', '50', '100', '其他'])
  assert.equal(standardGroupLabel('全马'), '全马')
  assert.equal(standardGroupLabel('5'), '5 km')
  assert.equal(standardGroupLabel(''), '')

  // 按产品口径：约 5km、约 10km、20.5–22.5 半马、41.5–43.5 全马、45–55 50、90–110 100，其余其他。
  assert.equal(recommendStandardGroup('5'), '5')
  assert.equal(recommendStandardGroup('4.8'), '5')
  assert.equal(recommendStandardGroup('10 km'), '10')
  assert.equal(recommendStandardGroup('21.0975'), '半马')
  assert.equal(recommendStandardGroup('42.195'), '全马')
  assert.equal(recommendStandardGroup('42.195 / 21.0975'), '全马')
  assert.equal(recommendStandardGroup('50'), '50')
  assert.equal(recommendStandardGroup('100'), '100')
  assert.equal(recommendStandardGroup('102.5'), '100')
  assert.equal(recommendStandardGroup('120'), '其他')
  assert.equal(recommendStandardGroup('30'), '其他')
  assert.equal(recommendStandardGroup(''), '')
  assert.equal(recommendStandardGroup('待公布'), '')
  assert.equal(recommendStandardGroup(null), '')

  const empty = emptyResultForm()
  assert.equal(empty.standardGroup, '')
  const form = { ...empty, standardGroup: '全马' }
  assert.equal(payloadFromForm(form).standardGroup, '全马')
  assert.equal(payloadFromForm({ ...empty, standardGroup: '' }).standardGroup, null)
  assert.equal(resultFormFromRecord({ standardGroup: '半马' }).standardGroup, '半马')
  assert.equal(resultFormFromRecord({}).standardGroup, '')
})

test('PB 展示辅助：时间格式化、来源标签与概览卡标题', () => {
  assert.equal(formatSummaryTime('03:45:12'), '3:45:12')
  assert.equal(formatSummaryTime('30:15:08'), '30:15:08')
  assert.equal(formatSummaryTime('00:22:00'), '0:22:00')
  assert.equal(formatSummaryTime(''), '—')
  assert.equal(resultSourceLabel('manual'), '手动录入')
  assert.equal(resultSourceLabel('ai_import'), 'AI 识别')
  assert.equal(resultSourceLabel('web_import'), '成绩页导入')
  assert.equal(resultSourceLabel(''), '手动录入')
  assert.equal(resultSourceLabel('unknown'), '手动录入')

  // 没有成绩不渲染概览卡
  assert.equal(summaryHeadline(null), null)
  assert.equal(summaryHeadline({ groups: [] }), null)
  // 优先全马；无全马时取组别顺序第一个
  const both = {
    groups: [
      { group: '10', best: { netTime: '00:45:00', gunTime: null } },
      { group: '全马', best: { netTime: '03:45:12', gunTime: '03:50:00' } },
    ],
  }
  assert.deepEqual(summaryHeadline(both), { label: '最佳全马', time: '3:45:12', covered: 2 })
  const onlyHalf = { groups: [{ group: '半马', best: { netTime: null, gunTime: '01:40:00' } }] }
  assert.deepEqual(summaryHeadline(onlyHalf), { label: '最佳半马', time: '1:40:00', covered: 1 })
})

test('fetchResultsSummary 请求摘要接口并归一化字段', async () => {
  const original = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init })
    return { ok: true, json: async () => ({ totals: { results: 3, finished: 2 }, groups: [{ group: '全马', count: 1, best: { resultId: '1', raceName: 'A', netTime: '03:45:12', timeSeconds: 13512 } }] }) }
  }
  try {
    const summary = await fetchResultsSummary()
    assert.equal(calls[0].url, '/api/v1/results/summary')
    assert.equal(calls[0].init.credentials, 'same-origin')
    assert.deepEqual(summary.totals, { results: 3, finished: 2 })
    assert.equal(summary.groups.length, 1)
    assert.equal(summary.groups[0].best.timeSeconds, 13512)
  } finally { globalThis.fetch = original }

  globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({ error: '服务异常' }) })
  try {
    await assert.rejects(() => fetchResultsSummary(), /服务异常/)
  } finally { globalThis.fetch = original }
})

test('赛前 4 周窗口与摘要：开赛日前 4 周、空数据与非法日期', () => {
  assert.equal(PREP_DAYS, 28)
  assert.deepEqual(prepWindow('2026-06-01'), { from: '2026-05-04', to: '2026-05-31' })
  assert.deepEqual(prepWindow('2026-03-01'), { from: '2026-02-01', to: '2026-02-28' })
  assert.equal(prepWindow(''), null)
  assert.equal(prepWindow(null), null)
  assert.equal(prepWindow('2026-02-30'), null)
  assert.equal(prepWindow('待公布'), null)

  assert.deepEqual(summarizePrepWindow([]), { count: 0, distanceKm: 0 })
  assert.deepEqual(summarizePrepWindow([
    { date: '2026-05-10', type: 'run', distanceKm: '10.00' },
    { date: '2026-05-11', type: 'trail', distanceKm: '21.10' },
    { date: '2026-05-12', type: 'strength', distanceKm: null },
  ]), { count: 3, distanceKm: 31.1 })
})

test('训练周汇总口径说明与周柱下钻在训练统计面板与页面上已接入', () => {
  const panel = readFileSync(new URL('../src/components/TrainingStatsPanel.jsx', import.meta.url), 'utf8')
  const page = readFileSync(new URL('../src/pages/Training.jsx', import.meta.url), 'utf8')
  assert.match(panel, /不受日期范围筛选影响/)
  assert.match(panel, /训练类型筛选已生效/)
  assert.match(panel, /onClick=\{\(\) => toggleDrill\(row\.key\)\}/)
  assert.match(panel, /role="region" aria-label=\{`\$\{drillRow\.start\} ~ \$\{drillRow\.end\} 周训练记录`\}/)
  assert.match(panel, /aria-label=\{`查看 \$\{row\.start\} 至 \$\{row\.end\} 周的训练记录`\}/)
  // 周卡片列表与统计面板共用同一筛选口径（类型生效、日期范围不裁剪）
  assert.match(page, /const summaryItems = useMemo\(\s*\(\) => items\.filter\(\(item\) => type === 'all' \|\| item\.type === type\),\s*\[items, type\],\s*\)/)
  assert.match(page, /<TrainingWeeks items=\{summaryItems\} loading=\{loading\} statsItems=\{summaryItems\} \/>/)
  assert.match(page, /const filteredIdle = view !== 'summary' && !loading && filtered\.length === 0 && items\.length > 0/)
})
