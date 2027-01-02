import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
// React 依赖先于 window 加载时会走旧版 input 事件 polyfill；先建好 DOM 再加载 React。
const bootstrap = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/' })
globalThis.window = bootstrap.window
globalThis.document = bootstrap.window.document
const React = await import('react')
const { act } = React
const { createRoot } = await import('react-dom/client')

const {
  getResultStats,
  normalizeResultStats,
  percentileBasisLabel,
  resultStatsPath,
} = await import('../src/data/resultStats.js')
const reviewsModule = await import('../src/data/reviews.js')

const src = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

const sufficientPayload = {
  raceId: 'race-1', group: '50K', sampleSize: 12, minimumSampleSize: 5, sufficient: true, notice: '',
  distribution: {
    p25: '03:10:00', p50: '03:45:00', p75: '04:20:00', fastest: '03:00:00', slowest: '04:50:00',
    buckets: [
      { key: 'q1', label: '前 25%', count: 3 },
      { key: 'q2', label: '25%–50%', count: 3 },
      { key: 'q3', label: '50%–75%', count: 3 },
      { key: 'q4', label: '后 25%', count: 3 },
    ],
  },
  me: {
    netTime: '03:50:00', basis: 'official', officialPercentile: 72.5, aggregatePercentile: 63.6,
    percentile: 72.5, label: '超过 72.5% 的完赛选手',
  },
}
const insufficientPayload = {
  raceId: 'race-1', group: '', sampleSize: 3, minimumSampleSize: 5, sufficient: false,
  notice: '样本不足，暂不展示分布与百分位', distribution: null, me: null,
}

test('数据层：路径拼接（带/不带 group、URL 编码）与聚合归一化', () => {
  assert.equal(resultStatsPath('race-1'), 'races/race-1/result-stats')
  assert.equal(resultStatsPath('race-1', '  '), 'races/race-1/result-stats')
  assert.equal(resultStatsPath('race 1', '50K 组'), 'races/race%201/result-stats?group=50K+%E7%BB%84')
  const ok = normalizeResultStats(sufficientPayload)
  assert.equal(ok.sufficient, true)
  assert.equal(ok.sampleSize, 12)
  assert.equal(ok.distribution.p50, '03:45:00')
  assert.equal(ok.distribution.buckets.length, 4)
  assert.equal(ok.me.percentile, 72.5)
  assert.equal(ok.me.basis, 'official')
  assert.equal(percentileBasisLabel(ok.me), '官方名次口径')
  assert.equal(percentileBasisLabel({ basis: 'aggregate' }), '站内样本口径')
  const empty = normalizeResultStats(insufficientPayload)
  assert.equal(empty.sufficient, false)
  assert.equal(empty.distribution, null)
  assert.equal(empty.me, null)
  assert.equal(empty.notice, '样本不足，暂不展示分布与百分位')
  const aggregateOnly = normalizeResultStats({ ...sufficientPayload, me: { netTime: '03:50:00', basis: 'aggregate', percentile: 63.6, label: '超过 63.6% 的站内完赛样本' } })
  assert.equal(percentileBasisLabel(aggregateOnly.me), '站内样本口径')
  // 不含任何他人明细字段
  const serialized = JSON.stringify(normalizeResultStats({ ...sufficientPayload, userId: 'leak', username: 'leak', nickname: 'leak', results: [{ userId: 'x' }] }))
  for (const key of ['userId', 'username', 'nickname', 'results']) assert.equal(serialized.includes(key), false)
})

test('数据层：getResultStats 走 GET races/:id/result-stats 并带错误状态', async () => {
  const calls = []
  globalThis.window = bootstrap.window
  bootstrap.window.dispatchEvent = () => true
  globalThis.fetch = async (url, options) => {
    calls.push([url, options.method])
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => sufficientPayload }
  }
  const stats = await getResultStats('race-1', '50K')
  assert.deepEqual(calls[0], ['/api/v1/races/race-1/result-stats?group=50K', 'GET'])
  assert.equal(stats.sufficient, true)
  globalThis.fetch = async () => ({ ok: false, status: 401, headers: { get: () => 'application/json' }, json: async () => ({ error: '请先登录。' }) })
  await assert.rejects(() => getResultStats('race-1'), (error) => error.status === 401)
  delete globalThis.fetch
})

function loadResultStatsModule(fakes = {}) {
  const raw = src('src/components/RaceResultStats.jsx')
  const body = raw
    .replace(/^import[\s\S]*?from ['"][^'"]+['"]\s*$/gm, '')
    .replace(/^export function /gm, 'function ')
  const code = transformSync(body, { loader: 'jsx' }).code
  const ConfirmDialog = () => null
  const names = [
    'React', 'useEffect', 'useRef', 'useState',
    'getResultStats', 'percentileBasisLabel', 'fetchRaceReviews', 'saveMyReview', 'deleteMyReview', 'formatReviewDate', 'ConfirmDialog',
  ]
  const vals = [
    React, React.useEffect, React.useRef, React.useState,
    fakes.getResultStats || getResultStats,
    fakes.percentileBasisLabel || percentileBasisLabel,
    fakes.fetchRaceReviews || reviewsModule.fetchRaceReviews,
    fakes.saveMyReview || reviewsModule.saveMyReview,
    fakes.deleteMyReview || reviewsModule.deleteMyReview,
    fakes.formatReviewDate || reviewsModule.formatReviewDate,
    ConfirmDialog,
  ]
  return new Function(...names, `${code}; return { PersonalPercentile, RaceResultStats, RaceReviewSection, RaceReviews }`)(...vals)
}

function deferred() {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

async function mount(t, Component, props) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const root = createRoot(dom.window.document.getElementById('root'))
  await act(async () => { root.render(React.createElement(Component, props)) })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
  })
  return { dom, doc: dom.window.document }
}

test('PersonalPercentile：达标且 me 存在展示 label/口径/净成绩，并用记录组别请求', async (t) => {
  const calls = []
  const { PersonalPercentile } = loadResultStatsModule({
    getResultStats: async (raceId, group) => { calls.push([raceId, group]); return normalizeResultStats(sufficientPayload) },
  })
  const { doc } = await mount(t, PersonalPercentile, { raceId: 'race-1', group: '50K' })
  assert.deepEqual(calls, [['race-1', '50K']])
  const text = doc.body.textContent
  assert.match(text, /同场百分位/)
  assert.match(text, /超过 72\.5% 的完赛选手/)
  assert.match(text, /官方名次口径/)
  assert.match(text, /净成绩 03:50:00/)
})

test('PersonalPercentile：sufficient=false、me=null、请求失败均不显示任何内容', async (t) => {
  const insufficient = loadResultStatsModule({
    getResultStats: async () => normalizeResultStats(insufficientPayload),
  })
  const a = await mount(t, insufficient.PersonalPercentile, { raceId: 'race-1' })
  assert.equal(a.doc.body.textContent.trim(), '')
  const noMe = loadResultStatsModule({
    getResultStats: async () => normalizeResultStats({ ...sufficientPayload, me: null }),
  })
  const b = await mount(t, noMe.PersonalPercentile, { raceId: 'race-1' })
  assert.equal(b.doc.body.textContent.trim(), '')
  const failed = loadResultStatsModule({
    getResultStats: async () => { throw Error('网络错误') },
  })
  const c = await mount(t, failed.PersonalPercentile, { raceId: 'race-1' })
  assert.equal(c.doc.body.textContent.trim(), '')
  assert.equal(c.doc.querySelector('[role="alert"]'), null)
})

test('PersonalPercentile：未激活或无 raceId 时不发请求', async (t) => {
  const calls = []
  const { PersonalPercentile } = loadResultStatsModule({
    getResultStats: async () => { calls.push(1); return normalizeResultStats(sufficientPayload) },
  })
  await mount(t, PersonalPercentile, { raceId: '', group: '' })
  await mount(t, PersonalPercentile, { raceId: 'race-1', active: false })
  assert.equal(calls.length, 0)
})

test('PersonalPercentile：加载中不渲染占位，失败静默不打断成绩卡', () => {
  const source = src('src/components/RaceResultStats.jsx')
  assert.match(source, /if \(!stats\?\.sufficient \|\| !stats\.me\) return null/)
  assert.match(source, /<p className="result-percentile" role="status">/)
  assert.doesNotMatch(source, /result-percentile[\s\S]{0,200}role="alert"/)
})

test('RaceResultStats：未登录不请求也不渲染分布卡', async (t) => {
  const calls = []
  const { RaceResultStats } = loadResultStatsModule({
    getResultStats: async () => { calls.push(1); return normalizeResultStats(sufficientPayload) },
  })
  const { doc } = await mount(t, RaceResultStats, { raceId: 'race-1', group: '', loggedIn: false })
  assert.equal(calls.length, 0)
  assert.equal(doc.querySelector('.race-stats-panel'), null)
})

test('RaceResultStats：登录且达标显示 sampleSize、p25/p50/p75 与四桶计数', async (t) => {
  const { RaceResultStats } = loadResultStatsModule({
    getResultStats: async () => normalizeResultStats(sufficientPayload),
  })
  const { doc } = await mount(t, RaceResultStats, { raceId: 'race-1', group: '50K', loggedIn: true })
  const panel = doc.querySelector('.race-stats-panel[aria-label="同场成绩分布"]')
  assert.ok(panel)
  const text = panel.textContent
  assert.match(text, /基于 12 位站内完赛跑者/)
  assert.match(text, /匿名聚合/)
  assert.match(text, /不含个人明细/)
  assert.match(text, /03:10:00/)
  assert.match(text, /03:45:00/)
  assert.match(text, /04:20:00/)
  const buckets = [...panel.querySelectorAll('.race-stats-bucket')]
  assert.equal(buckets.length, 4)
  assert.match(buckets[0].textContent, /前 25%/)
  assert.match(buckets[0].textContent, /3 人 · 25%/)
  assert.match(panel.textContent, /组别：50K/)
  // 不渲染任何人物字段或逐条成绩
  assert.doesNotMatch(text, /userId|username|nickname/)
})

test('RaceResultStats：样本不足、请求失败都不显示分布与百分位', async (t) => {
  const insufficient = loadResultStatsModule({
    getResultStats: async () => normalizeResultStats(insufficientPayload),
  })
  const a = await mount(t, insufficient.RaceResultStats, { raceId: 'race-1', loggedIn: true })
  assert.equal(a.doc.querySelector('.race-stats-panel'), null)
  assert.doesNotMatch(a.doc.body.textContent, /样本不足/)
  const failed = loadResultStatsModule({ getResultStats: async () => { throw Error('boom') } })
  const b = await mount(t, failed.RaceResultStats, { raceId: 'race-1', loggedIn: true })
  assert.equal(b.doc.querySelector('.race-stats-panel'), null)
  assert.doesNotMatch(b.doc.body.textContent, /boom/)
})

function loadRaceDetail({ getResultStats, fetchRaceReviews, session }) {
  const raw = src('src/pages/RaceDetail.jsx')
  const body = raw
    .replace(/^import[\s\S]*?from ['"][^'"]+['"]\s*$/gm, '')
    .replace('export default function RaceDetail', 'function RaceDetail')
  const code = transformSync(body, { loader: 'jsx' }).code
  const resultStats = loadResultStatsModule({ getResultStats, fetchRaceReviews, saveMyReview: async () => ({}), deleteMyReview: async () => true })
  const Link = ({ to, children, ...rest }) => React.createElement('a', { href: to, ...rest }, children)
  const Icon = () => null
  const RecommendationRating = ({ value = 0, stamp }) => value
    ? React.createElement('div', { className: 'recommendation-rating', 'aria-label': `推荐星级 ${value} 星${stamp && value === 5 ? '，推荐' : ''}` }, '★'.repeat(value))
    : null
  const useApp = () => ({
    myRaces: [], isMyRace: () => false, toggleMyRace: async () => ({ ok: true }), setMyRaceGroups: async () => ({ ok: true }),
    isLoggedIn: Boolean(session?.username), openLogin: () => {}, session,
  })
  const Resource = ({ children }) => children(raceFixture)
  const names = [
    'React', 'useEffect', 'useRef', 'useState', 'Link', 'useParams',
    'IconCalendar', 'IconCheck', 'IconClock', 'IconMountain', 'IconPin', 'IconUsers', 'IconShare', 'IconRuler',
    'IconTrendingUp', 'IconWallet', 'IconPlayCircle', 'IconHourglass', 'IconClipboardList', 'IconPlus', 'IconRefresh',
    'Resource', 'Official', 'groupDistance', 'badgeItraPoints', 'requirementText', 'RecommendationRating',
    'ConfirmDialog', 'useApp', 'RaceResultStats', 'RaceReviews',
    'IcsExportDialog', 'RaceCompareBar', 'RaceCompareDialog', 'RaceRefreshDialog', 'TrailRaceMetrics', 'TrailGroupBars', 'CapabilityFitPanel',
    'useRaceRefresh', 'toggleCompareRace', 'removeCompareRace', 'clearCompare', 'refreshCompareRace', 'useCompareEntries', 'useFitResults', 'compareLimitMessage',
  ]
  const IconStub = () => null
  const vals = [
    React, React.useEffect, React.useRef, React.useState, Link, () => ({ id: raceFixture.id }),
    Icon, Icon, Icon, Icon, Icon, Icon, Icon, Icon, Icon, Icon, Icon, Icon, Icon, Icon, Icon,
    Resource, () => null, (group, fallback) => group.distance || fallback || '42', (g) => g.itraPoints || 0,
    (g) => g.requirement || '年龄限制 18+', RecommendationRating, ConfirmDialogStub, useApp,
    resultStats.RaceResultStats, resultStats.RaceReviews,
    IconStub, IconStub, IconStub, IconStub, IconStub, IconStub, IconStub,
    () => ({ ok: false, phase: 'idle', busy: false, statusText: '', notice: null, dialogOpen: false, requestInfo: null, applyBusy: false, dismissBusy: false, reloadBusy: false, dialogError: '', conflict: false, startRefresh: () => {}, retryRefresh: () => {}, applyDialog: () => {}, dismissDialog: () => {}, reloadRace: () => {}, clearNotice: () => {} }),
    () => ({ ok: true }), () => {}, () => {}, () => {}, () => [], () => ({ loading: false, results: [], error: '', retry: () => {} }), () => '最多同时对比 4 场赛事，请先取消一场再添加。',
  ]
  const RaceDetail = new Function(...names, `${code}; return RaceDetail`)(...vals)
  return RaceDetail
}

const ConfirmDialogStub = () => null

const raceFixture = {
  id: 'race-1', name: '测试越野赛', subtitle: '', type: 'trail', date: '2026-05-01', deadline: '2026-04-01T18:00',
  location: '杭州', scale: '1000', description: '简介。', source: '人工录入', sourceTime: '2026-01-01', recommendationStars: 5,
  form: { organizer: '组委会', sourceUrl: 'https://example.com', officialUrl: '' },
  groups: [{ name: '50K', distance: '50', elevation: '+2000', fee: '499', requirement: '18+' }],
}

async function renderRaceDetail(t, session) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/races/race-1' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  dom.window.navigator.clipboard = { writeText: async () => {} }
  const calls = { stats: [], reviews: [] }
  const RaceDetail = loadRaceDetail({
    getResultStats: async (raceId, group) => { calls.stats.push([raceId, group]); return normalizeResultStats(sufficientPayload) },
    fetchRaceReviews: async (raceId) => {
      calls.reviews.push(raceId)
      return reviewsModule.normalizeReviewList({
        raceId, summary: { average: 4.3, count: 2, distribution: { '1': 0, '2': 0, '3': 0, '4': 1, '5': 1 } },
        reviews: [
          { id: 1, rating: 5, content: '赛道很棒', author: '山野跑者', createdAt: '2026-05-02T00:00:00.000Z', updatedAt: '2026-05-02T00:00:00.000Z', mine: false },
        ],
        myReview: null, total: 2, limit: 10, offset: 0, hasMore: true,
      })
    },
    session,
  })
  const root = createRoot(dom.window.document.getElementById('root'))
  await act(async () => { root.render(React.createElement(RaceDetail)) })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
  })
  return { doc: dom.window.document, calls }
}

test('RaceDetail：未登录不发分布请求、不显示分布卡，但可浏览公开跑者评分', async (t) => {
  const { doc, calls } = await renderRaceDetail(t, { username: null, loading: false })
  assert.equal(calls.stats.length, 0)
  assert.equal(doc.querySelector('.race-stats-panel'), null)
  assert.equal(calls.reviews.length, 1)
  const reviewsPanel = doc.querySelector('.race-reviews-panel[aria-label="跑者评分"]')
  assert.ok(reviewsPanel)
  assert.match(reviewsPanel.textContent, /4\.3/)
  assert.match(reviewsPanel.textContent, /山野跑者/)
  // 未登录不显示写评价表单（写入口只在 MyRaceDetail）
  assert.equal(reviewsPanel.querySelector('form'), null)
})

test('RaceDetail：登录且样本达标显示匿名分布概览，并与编辑推荐分栏区分', async (t) => {
  const { doc, calls } = await renderRaceDetail(t, { username: 'runner1', role: 'runner', loading: false })
  assert.deepEqual(calls.stats, [['race-1', '']])
  const statsPanel = doc.querySelector('.race-stats-panel')
  assert.ok(statsPanel)
  assert.match(statsPanel.textContent, /基于 12 位站内完赛跑者/)
  assert.match(statsPanel.textContent, /03:45:00/)
  const heading = statsPanel.querySelector('h2')
  assert.equal(heading.textContent, '同场成绩分布')
  // 分布卡位于「赛事概况」区块下方（同一主栏内、在参赛组别之前）
  const sections = [...doc.querySelectorAll('h2')].map((h) => h.textContent)
  assert.ok(sections.indexOf('赛事概况') < sections.indexOf('同场成绩分布'))
  assert.ok(sections.indexOf('同场成绩分布') < sections.indexOf('跑者评分'))
  assert.ok(sections.indexOf('跑者评分') < sections.indexOf('参赛组别'))
  // 编辑推荐星级独立显示，不被跑者评分覆盖
  const recommendation = doc.querySelector('.hero-top .recommendation-rating')
  assert.ok(recommendation)
  assert.equal(recommendation.getAttribute('aria-label'), '推荐星级 5 星，推荐')
  assert.equal(recommendation.textContent, '★★★★★')
  // 跑者评分标题与文案明确区分「推荐星级」
  const reviewsPanel = doc.querySelector('.race-reviews-panel[aria-label="跑者评分"]')
  assert.match(reviewsPanel.querySelector('h2').textContent, /跑者评分/)
  assert.match(reviewsPanel.textContent, /与「推荐星级」（编辑推荐）无关/)
  assert.equal(reviewsPanel.querySelector('.recommendation-rating'), null)
})

test('RaceDetail：样本不足时不显示分布概览（连区块都不渲染）', async (t) => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/races/race-1' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const RaceDetail = loadRaceDetail({
    getResultStats: async () => normalizeResultStats(insufficientPayload),
    fetchRaceReviews: async () => reviewsModule.normalizeReviewList({ raceId: 'race-1', summary: { average: null, count: 0, distribution: {} }, reviews: [], myReview: null, total: 0, limit: 10, offset: 0, hasMore: false }),
    session: { username: 'runner1', loading: false },
  })
  const root = createRoot(dom.window.document.getElementById('root'))
  await act(async () => { root.render(React.createElement(RaceDetail)) })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  assert.equal(dom.window.document.querySelector('.race-stats-panel'), null)
  assert.doesNotMatch(dom.window.document.body.textContent, /同场成绩分布|样本不足/)
  // 无评价时跑者评分只显示一处空态
  const emptyText = dom.window.document.body.textContent
  assert.match(emptyText, /暂无跑者评分/)
  assert.equal((emptyText.match(/暂无跑者评分/g) || []).length, 1)
  assert.equal(dom.window.document.querySelectorAll('.race-reviews-panel').length, 1)
  await act(async () => root.unmount())
  dom.window.close()
})

test('RaceDetail 源码：只消费聚合响应，不含他人明细字段名', () => {
  const source = src('src/pages/RaceDetail.jsx')
  assert.match(source, /<RaceResultStats raceId=\{race\.id\} group=\{selectedGroups\[0\] \|\| ''\} loggedIn=\{Boolean\(session\?\.username\)\} \/>/)
  assert.match(source, /<RaceReviews raceId=\{race\.id\} \/>/)
  const statsSource = src('src/components/RaceResultStats.jsx')
  for (const key of ['userId', 'username', 'nickname']) {
    assert.equal(statsSource.includes(`.${key}`), false, `不应消费 ${key}`)
  }
})
