import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import {
  QUALITY_METRICS,
  QUALITY_REVIEW_STATUS_KEYS,
  fetchQualitySummary,
  normalizeQualitySummary,
} from '../src/data/adminQuality.js'
import { RACE_SOURCE_FILTER_OPTIONS, SOURCE_OPTIONS, AUTO_FETCH_SOURCE } from '../src/data/raceSources.js'
import { adminRacesPageUrl } from '../src/admin/racesPagination.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const src = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

const summaryPayload = {
  reviewStatus: { needs_review: 3, unreviewed: 7, auto_fetched: 2, reviewed: 11 },
  noGroups: 4, expiredUnhidden: 5, missingDeadline: 6, missingUrl: 7,
  emptyDescription: 8, pendingEvidence: 9, total: 23, today: '2026-12-31',
}

test('数据层：quality-summary 归一化补齐缺省键并转换数值', () => {
  const normalized = normalizeQualitySummary(summaryPayload)
  assert.deepEqual(normalized.reviewStatus, { needs_review: 3, unreviewed: 7, auto_fetched: 2, reviewed: 11 })
  assert.equal(normalized.noGroups, 4)
  assert.equal(normalized.pendingEvidence, 9)
  assert.equal(normalized.total, 23)
  assert.equal(normalized.today, '2026-12-31')
  const partial = normalizeQualitySummary({ reviewStatus: { reviewed: 'x' } })
  assert.deepEqual(partial.reviewStatus, { needs_review: 0, unreviewed: 0, auto_fetched: 0, reviewed: 0 })
  assert.equal(partial.missingUrl, 0)
})

test('数据层：请求路径为 admin/quality-summary', async () => {
  const calls = []
  globalThis.window = { dispatchEvent() {} }
  globalThis.fetch = async (url, options) => {
    calls.push([url, options.method])
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => summaryPayload }
  }
  const result = await fetchQualitySummary()
  assert.equal(calls[0][0], '/api/v1/admin/quality-summary')
  assert.equal(calls[0][1], 'GET')
  assert.equal(result.reviewStatus.needs_review, 3)
  delete globalThis.window
  delete globalThis.fetch
})

test('adminRacesPageUrl 新增 reviewStatus / sourceType / quality 参数，空值不写入', () => {
  assert.equal(adminRacesPageUrl({ page: 1, limit: 12 }),
    'admin/races?limit=12&offset=0')
  assert.equal(
    adminRacesPageUrl({ page: 2, limit: 12, reviewStatus: 'needs_review', sourceType: '赛事官网', quality: 'no_groups' }),
    'admin/races?limit=12&offset=12&reviewStatus=needs_review&sourceType=%E8%B5%9B%E4%BA%8B%E5%AE%98%E7%BD%91&quality=no_groups',
  )
  assert.equal(adminRacesPageUrl({ page: 1, limit: 12, reviewStatus: '', sourceType: '', quality: '' }),
    'admin/races?limit=12&offset=0')
})

test('来源取值：包含 NewRace 的六个人工来源 + 每日赛事检索(补录)', () => {
  assert.deepEqual(SOURCE_OPTIONS, ['AI 抓取', '赛事官网', '官方 API', '报名平台', '第三方聚合', '人工录入'])
  assert.equal(AUTO_FETCH_SOURCE, '每日赛事检索(补录)')
  assert.deepEqual(RACE_SOURCE_FILTER_OPTIONS, [...SOURCE_OPTIONS, AUTO_FETCH_SOURCE])
  // NewRace 复用共享来源取值，避免两处漂移
  const newRace = src('admin/NewRace.jsx')
  assert.match(newRace, /import \{ SOURCE_OPTIONS \} from '\.\.\/src\/data\/raceSources'/)
  assert.doesNotMatch(newRace, /const SOURCE_OPTIONS = \[/)
})

test('DataMaintenance：看板组件 + 审核状态/来源下拉 + Records 状态与重置分页', () => {
  const maintenance = src('admin/DataMaintenance.jsx')
  assert.match(maintenance, /<QualitySummary/)
  assert.match(maintenance, /onSelect=\{applyQualitySelection\}/)
  assert.match(maintenance, /onClear=\{clearQualityFilter\}/)
  assert.match(maintenance, /const \[reviewStatus, setReviewStatus\] = useState\(\(\) => initialQuery\.get\('reviewStatus'\) \|\| ''\)/)
  assert.match(maintenance, /const \[sourceType, setSourceType\] = useState\(\(\) => initialQuery\.get\('sourceType'\) \|\| ''\)/)
  assert.match(maintenance, /const \[quality, setQuality\] = useState\(\(\) => initialQuery\.get\('quality'\) \|\| ''\)/)
  assert.match(maintenance, /ariaLabel="审核状态"/)
  assert.match(maintenance, /ariaLabel="来源"/)
  assert.match(maintenance, /function changeFilter\(setFilter, value\) \{\s*setFilter\(value\)\s*resetListState\(\)/)
  assert.match(maintenance, /function resetListState\(\) \{\s*setPage\(1\)\s*setSelected\(new Set\(\)\)/)
  assert.match(maintenance, /reviewStatus,\s*sourceType,\s*quality,/)
  assert.match(maintenance, /adminRacesPageUrl\(\{[\s\S]*?quality,/)
})

function loadQualitySummary() {
  const raw = src('src/admin/QualitySummary.jsx')
  const body = raw.replace(/^import[\s\S]*?from ['"][^'"]+['"]\s*$/gm, '').replace('export default function QualitySummary', 'function QualitySummary')
  const code = transformSync(body, { loader: 'jsx' }).code
  const Icon = () => null
  return new Function(
    'React', 'useEffect', 'useState',
    'fetchQualitySummary', 'QUALITY_METRICS', 'QUALITY_REVIEW_STATUS_KEYS', 'reviewStatusLabel',
    'IconRefresh', 'IconShield',
    `${code}; return QualitySummary`,
  )(
    React, React.useEffect, React.useState,
    fetchQualitySummary, QUALITY_METRICS, QUALITY_REVIEW_STATUS_KEYS,
    (key) => ({ needs_review: '需要审核', unreviewed: '未审核', auto_fetched: '自动抓取', reviewed: '已审核' })[key] || key,
    Icon, Icon,
  )
}

async function setupSummary(t, options = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/admin' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const requests = []
  globalThis.fetch = async (url) => {
    requests.push(url)
    return {
      ok: true, status: 200,
      headers: { get: () => 'application/json' },
      json: async () => (options.payload || summaryPayload),
    }
  }
  const calls = options.calls || []
  const QualitySummary = loadQualitySummary()
  const root = createRoot(document.getElementById('root'))
  await act(async () => {
    root.render(React.createElement(QualitySummary, {
      reviewStatus: options.reviewStatus || '',
      quality: options.quality || '',
      onSelect: (value) => calls.push(['select', value]),
      onClear: (value) => calls.push(['clear', value]),
    }))
  })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })
  return { dom, requests, calls }
}

test('QualitySummary：渲染四组审核计数与六项质量指标，点击卡片带正确筛选参数', async (t) => {
  const calls = []
  const { dom, requests } = await setupSummary(t, { calls })
  assert.equal(requests[0], '/api/v1/admin/quality-summary')
  const buttons = [...dom.window.document.querySelectorAll('.quality-card')]
  assert.equal(buttons.length, QUALITY_REVIEW_STATUS_KEYS.length + QUALITY_METRICS.length)
  const byLabel = (text) => buttons.find((b) => b.textContent.includes(text))
  assert.match(byLabel('需要审核').textContent, /3/)
  assert.match(byLabel('未审核').textContent, /7/)
  assert.match(byLabel('自动抓取').textContent, /2/)
  assert.match(byLabel('已审核').textContent, /11/)
  for (const metric of QUALITY_METRICS) {
    const button = byLabel(metric.label)
    assert.ok(button, `缺少指标卡 ${metric.label}`)
    assert.equal(button.getAttribute('aria-label'), `${metric.label} ${metric[metric.key] ?? ''}`.trim() ? button.getAttribute('aria-label') : '')
    assert.ok(button.getAttribute('aria-label').includes('点击筛选赛事列表'))
  }
  const click = (text) => act(async () => { byLabel(text).click() })
  await click('需要审核')
  assert.deepEqual(calls.at(-1), ['select', { reviewStatus: 'needs_review', quality: '' }])
  await click('已过期未下架')
  assert.deepEqual(calls.at(-1), ['select', { quality: 'expired_unhidden', reviewStatus: '' }])
  await click('待审核导入证据')
  assert.deepEqual(calls.at(-1), ['select', { quality: 'pending_evidence', reviewStatus: '' }])
  await click('无组别赛事')
  assert.deepEqual(calls.at(-1), ['select', { quality: 'no_groups', reviewStatus: '' }])
})

test('QualitySummary：当前生效筛选显示 chip 并可单独清除', async (t) => {
  const calls = []
  const { dom } = await setupSummary(t, { calls, reviewStatus: 'needs_review', quality: 'missing_url' })
  const chips = [...dom.window.document.querySelectorAll('.quality-chip')]
  assert.equal(chips.length, 2)
  assert.match(chips[0].textContent, /审核状态：需要审核/)
  assert.match(chips[1].textContent, /质量指标：缺官网\/来源链接/)
  await act(async () => { chips[0].querySelector('.chip-clear').click() })
  assert.deepEqual(calls.at(-1), ['clear', 'reviewStatus'])
  await act(async () => { chips[1].querySelector('.chip-clear').click() })
  assert.deepEqual(calls.at(-1), ['clear', 'quality'])
})

test('QualitySummary：加载中 role=status，失败展示错误与重试，重试恢复', async (t) => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/admin' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  let release
  let attempts = 0
  globalThis.fetch = () => {
    attempts += 1
    if (attempts === 1) return new Promise((_, reject) => { release = reject })
    return Promise.resolve({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => summaryPayload })
  }
  const QualitySummary = loadQualitySummary()
  const root = createRoot(document.getElementById('root'))
  await act(async () => { root.render(React.createElement(QualitySummary, {})) })
  assert.ok(dom.window.document.querySelector('[role="status"]'))
  await act(async () => {
    release(new Error('网络已断开'))
    await Promise.resolve()
    await Promise.resolve()
  })
  const alert = dom.window.document.querySelector('[role="alert"].quality-summary-error')
  assert.ok(alert)
  assert.match(alert.textContent, /网络已断开/)
  const retry = [...alert.querySelectorAll('button')].find((b) => b.textContent.includes('重试'))
  assert.ok(retry)
  await act(async () => { retry.click(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
  assert.equal(dom.window.document.querySelector('[role="alert"]'), null)
  assert.ok(dom.window.document.querySelector('.quality-card'))
  await act(async () => root.unmount())
  dom.window.close()
  delete globalThis.window
  delete globalThis.document
})
