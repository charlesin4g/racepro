// 阶段 04-A 收尾的界面测试：个人最佳（PB）子区、我的赛事 PB 概览卡、赛前 4 周训练摘要。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import * as results from '../src/data/results.js'
import * as presentation from '../src/data/resultPresentation.js'
import * as draft from '../src/data/resultDraft.js'
import * as prep from '../src/data/racePrep.js'
import * as trainings from '../src/data/trainings.js'
import * as gear from '../src/data/gear.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const detailSource = readFileSync(new URL('../src/pages/MyRaceDetail.jsx', import.meta.url), 'utf8')
const myRacesSource = readFileSync(new URL('../src/pages/MyRaces.jsx', import.meta.url), 'utf8')
const prepSource = readFileSync(new URL('../src/components/RacePrep.jsx', import.meta.url), 'utf8')
const statsSource = readFileSync(new URL('../src/components/TrainingStatsPanel.jsx', import.meta.url), 'utf8')

function stripImports(source) {
  return source.replace(/^import[\s\S]*?from\s+['"][^'"]+['"]\s*$/gm, '')
}

async function withDom(t, html = '<div id="root"></div>') {
  const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, { url: 'http://localhost/#my-races', pretendToBeVisual: true })
  const hadWindow = Object.hasOwn(globalThis, 'window')
  const oldWindow = globalThis.window
  const oldDocument = globalThis.document
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const React = await import('react')
  const { createRoot } = await import('react-dom/client')
  t.after(() => {
    dom.window.close()
    if (hadWindow) globalThis.window = oldWindow
    else delete globalThis.window
    globalThis.document = oldDocument
  })
  return { dom, React, act: React.act, createRoot }
}

// ---- RacePrep（独立组件，直接编译） ----
test('RacePrep：加载成功显示次数与累计距离，空态与错误重试可用', async (t) => {
  const { React, act, createRoot } = await withDom(t)
  const code = transformSync(stripImports(prepSource).replace('export default function RacePrep', 'function RacePrep'), { loader: 'jsx' }).code
  let calls = []
  let mode = 'ok'
  const make = () => new Function('React', 'useEffect', 'useMemo', 'useState', 'fetchTrainings', 'formatDistance', 'prepWindow', 'summarizePrepWindow', `${code}; return RacePrep`)(
    React, React.useEffect, React.useMemo, React.useState,
    (range) => {
      calls.push(range)
      if (mode === 'error') return Promise.reject(new Error('网络不通'))
      if (mode === 'empty') return Promise.resolve([])
      return Promise.resolve([
        { id: '1', date: '2026-05-10', type: 'run', distanceKm: '10.00' },
        { id: '2', date: '2026-05-20', type: 'trail', distanceKm: '21.10' },
      ])
    },
    (v) => `${Number(v).toFixed(2)} km`,
    prep.prepWindow, prep.summarizePrepWindow,
  )
  let RacePrep = make()
  const root = createRoot(document.getElementById('root'))
  await act(async () => { root.render(React.createElement(RacePrep, { item: { raceId: 'r1', name: '赛事', date: '2026-06-01' }, liveRace: null })) })
  await act(async () => { await Promise.resolve() })
  // 只请求开赛日前 4 周区间
  assert.deepEqual(calls[0], { from: '2026-05-04', to: '2026-05-31' })
  assert.equal(document.getElementById('prep').tagName, 'SECTION')
  const text = document.body.textContent
  assert.match(text, /赛前 4 周训练/)
  assert.match(text, /2/)
  assert.match(text, /打卡次数/)
  assert.match(text, /31\.10 km/)
  assert.match(text, /累计距离/)
  assert.match(document.querySelector('.race-prep-range').textContent, /2026-05-04 至 2026-05-31/)

  // 空态：不再展示无训练记录的说明文字，也不留下只有标题的空面板
  mode = 'empty'
  RacePrep = make()
  await act(async () => { root.render(React.createElement(RacePrep, { item: { raceId: 'r2', name: '赛事', date: '2026-06-01' }, liveRace: null })) })
  await act(async () => { await Promise.resolve() })
  assert.equal(document.getElementById('prep'), null)
  assert.equal(document.querySelector('.race-prep-empty'), null)
  assert.doesNotMatch(document.body.textContent, /没有训练记录|打卡后这里会显示打卡次数与累计距离/)

  // 错误态 + 重试
  mode = 'error'
  RacePrep = make()
  await act(async () => { root.render(React.createElement(RacePrep, { item: { raceId: 'r3', name: '赛事', date: '2026-06-01' }, liveRace: null })) })
  await act(async () => { await Promise.resolve() })
  const alert = document.querySelector('.race-prep-error')
  assert.equal(alert.getAttribute('role'), 'alert')
  assert.match(alert.textContent, /网络不通/)
  mode = 'ok'
  const retry = [...alert.querySelectorAll('button')].find((b) => b.textContent.trim() === '重试')
  await act(async () => { retry.click() })
  await act(async () => { await Promise.resolve() })
  assert.equal(document.querySelector('.race-prep-error'), null)
  assert.match(document.body.textContent, /打卡次数/)
  await act(async () => { root.unmount() })
})

test('RacePrep：没有开赛日期时显示空态且不请求训练接口', async (t) => {
  const { React, act, createRoot } = await withDom(t)
  const code = transformSync(stripImports(prepSource).replace('export default function RacePrep', 'function RacePrep'), { loader: 'jsx' }).code
  let called = 0
  const RacePrep = new Function('React', 'useEffect', 'useMemo', 'useState', 'fetchTrainings', 'formatDistance', 'prepWindow', 'summarizePrepWindow', `${code}; return RacePrep`)(
    React, React.useEffect, React.useMemo, React.useState,
    () => { called += 1; return Promise.resolve([]) },
    (v) => `${Number(v).toFixed(2)} km`, prep.prepWindow, prep.summarizePrepWindow,
  )
  const root = createRoot(document.getElementById('root'))
  await act(async () => { root.render(React.createElement(RacePrep, { item: { raceId: 'r1', name: '赛事', date: '' }, liveRace: null })) })
  await act(async () => { await Promise.resolve() })
  assert.equal(called, 0)
  assert.match(document.querySelector('.race-prep-empty').textContent, /开赛日期确定后/)
  await act(async () => { root.unmount() })
})

// ---- MyRaces PB 概览卡 ----
async function mountMyRaces(t, { fetchSummary }) {
  const { React, act, createRoot, dom } = await withDom(t)
  const code = transformSync(
    stripImports(myRacesSource.replace('export default function MyRaces', 'function MyRaces')),
    { loader: 'jsx' },
  ).code
  const Icon = () => null
  const Link = ({ to, children, ...rest }) => React.createElement('a', { href: to, ...rest }, children)
  const MyRaces = new Function(
    'React', 'useEffect', 'useMemo', 'useRef', 'useState',
    'Link', 'useOutletContext', 'useApp', 'request', 'cardLocation', 'ConfirmDialog',
    'IconCalendar', 'IconCheck', 'IconMountain', 'IconPin', 'IconRunner', 'IconStar', 'IconX',
    'fetchResultsSummary', 'summaryHeadline',
    'IcsExportDialog',
    'countdownLabel',
    `${code}; return MyRaces`,
  )(
    React, React.useEffect, React.useMemo, React.useRef, React.useState,
    Link, () => ({ myRacesQuery: '', setMyRacesQuery() {} }),
    () => ({ myRaces: [], removeMyRace() {} }),
    () => new Promise(() => {}), () => '杭州', () => null,
    ...Array(7).fill(Icon),
    fetchSummary, results.summaryHeadline,
    Icon,
    () => ({ text: '距报名截止 10 天' }),
  )
  const root = createRoot(document.getElementById('root'))
  await act(async () => { root.render(React.createElement(MyRaces)) })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  return { React, act, root, dom }
}

test('MyRaces 顶部 PB 概览卡：有成绩显示最佳与覆盖组别数，无成绩不显示', async (t) => {
  const ui = await mountMyRaces(t, {
    fetchSummary: async () => ({ totals: { results: 3, finished: 2 }, groups: [
      { group: '10', count: 1, best: { netTime: '00:45:00', gunTime: null } },
      { group: '全马', count: 1, best: { netTime: '03:45:12', gunTime: '03:50:00' } },
    ] }),
  })
  const card = document.querySelector('.my-races-pb')
  assert.ok(card)
  assert.doesNotMatch(document.querySelector('.hero').textContent, /把想参加的越野与马拉松加入这里/)
  assert.match(card.textContent, /3:45:12/)
  assert.match(card.textContent, /最佳全马/)
  assert.match(card.textContent, /已覆盖 2 个组别/)
  assert.match(card.getAttribute('aria-label'), /个人最佳概览/)
  await ui.act(async () => { ui.root.unmount() })

  const empty = await mountMyRaces(t, { fetchSummary: async () => ({ totals: { results: 0, finished: 0 }, groups: [] }) })
  assert.equal(document.querySelector('.my-races-pb'), null)
  await empty.act(async () => { empty.root.unmount() })
})

test('MyRaces PB 概览卡失败时显示错误与重试，不阻塞赛事列表', async (t) => {
  let attempt = 0
  const ui = await mountMyRaces(t, {
    fetchSummary: async () => {
      attempt += 1
      if (attempt === 1) throw new Error('摘要服务异常')
      return { totals: { results: 1, finished: 1 }, groups: [{ group: '半马', count: 1, best: { netTime: '01:30:00', gunTime: null } }] }
    },
  })
  let card = document.querySelector('.my-races-pb')
  assert.equal(card.getAttribute('role'), 'alert')
  assert.match(card.textContent, /个人最佳加载失败/)
  // 赛事列表空态仍正常渲染
  assert.match(document.querySelector('.empty-list').textContent, /还没有加入任何赛事/)
  const retry = [...card.querySelectorAll('button')].find((b) => b.textContent.trim() === '重试')
  await ui.act(async () => { retry.click() })
  await ui.act(async () => { await Promise.resolve(); await Promise.resolve() })
  card = document.querySelector('.my-races-pb')
  assert.equal(card.getAttribute('role'), null)
  assert.match(card.textContent, /1:30:00/)
  await ui.act(async () => { ui.root.unmount() })
})

// ---- RaceResults 个人最佳子区（在完整 RaceResults 中渲染） ----
const RACE_RESULTS_NAMES = ['React', 'useEffect', 'useId', 'useRef', 'useState', 'Link', 'useApp', 'createResult', 'deleteResult', 'deleteResultTrack', 'emptyResultForm', 'fetchResultTrackSplits', 'fetchResults', 'resultStatusMeta', 'resultFormFromRecord', 'trackFileUrl', 'updateResult', 'uploadResultTrack', 'TRACK_ACCEPT', 'TRACK_CONTENT_TYPES', 'trackMapUrl', 'hasResultValue', 'rankMetrics', 'ROAD_RANK_GROUPS', 'TRAIL_RANK_GROUPS', 'validateRankFields', 'officialStatsForGroup', 'TRACK_FIELDS', 'backfillMessage', 'creationPayload', 'dirtyPayload', 'mergeConflict', 'Dropdown', 'ResultTimePicker', 'TrackMap', 'TrackSplits', 'ConfirmDialog', 'IconAlert', 'IconCalendar', 'IconChevronDown', 'IconChevronRight', 'IconClock', 'IconDownload', 'IconEdit', 'IconExpand', 'IconMountain', 'IconPlus', 'IconRoute', 'IconTrash', 'IconInfo', 'IconTrophy', 'fetchResultsSummary', 'formatSummaryTime', 'recommendStandardGroup', 'resultSourceLabel', 'standardGroupLabel', 'STANDARD_GROUPS', 'PersonalPercentile', 'RaceReviewSection', 'validateSourceUrl', 'resultSourceMeta', 'normalizeSourceUrl', 'listGear', 'gearItemsFrom', 'gearNameForRecord', 'gearSelectValue', 'gearSelectOptions']

async function mountRaceResults(t, {
  summaryImpl,
  myRaces = [],
  liveRace = null,
  groups = [],
  item = { raceId: 'race-a', name: '当前赛事', date: '2026-01-01', type: 'marathon' },
  createImpl = async () => ({}),
}) {
  const { React, act, createRoot, dom } = await withDom(t)
  const slice = detailSource.slice(detailSource.indexOf('function OfficialHint'), detailSource.indexOf('function RacePhotos'))
  const code = transformSync(slice, { loader: 'jsx' }).code
  const Icon = () => null
  const noop = () => null
  const LinkStub = ({ to, children, ...rest }) => React.createElement('a', { href: to, ...rest }, children)
  const vals = [
    React, React.useEffect, React.useId, React.useRef, React.useState, LinkStub,
    () => ({ openLogin() {}, isLoggedIn: true, session: { loading: false }, myRaces }),
    createImpl, async () => ({}), async () => ({}),
    results.emptyResultForm, async () => null, async () => [],
    results.resultStatusMeta, results.resultFormFromRecord, results.trackFileUrl,
    async () => ({}), async () => ({}),
    results.TRACK_ACCEPT, results.TRACK_CONTENT_TYPES, () => '',
    presentation.hasResultValue, presentation.rankMetrics, presentation.ROAD_RANK_GROUPS, presentation.TRAIL_RANK_GROUPS, presentation.validateRankFields,
    () => ({}), draft.TRACK_FIELDS, draft.backfillMessage, draft.creationPayload, draft.dirtyPayload, draft.mergeConflict,
    noop, noop, noop, noop, noop, ...Array(13).fill(Icon),
    Icon, summaryImpl, results.formatSummaryTime, results.recommendStandardGroup, results.resultSourceLabel, results.standardGroupLabel, results.STANDARD_GROUPS,
    noop, noop, () => '', () => ({ visible: false }), () => '',
    async () => ({ items: [] }), gear.gearItemsFrom, gear.gearNameForRecord, gear.gearSelectValue, gear.gearSelectOptions,
  ]
  const RaceResults = new Function(...RACE_RESULTS_NAMES, `${code}; return RaceResults`)(...vals)
  const root = createRoot(document.getElementById('root'))
  await act(async () => {
    root.render(React.createElement(RaceResults, { item, liveRace, groups }))
  })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  return { React, act, root, dom }
}

test('RaceResults 个人最佳子区：显示最佳、未验证标记、本场 PB 标记与安全跳转', async (t) => {
  const ui = await mountRaceResults(t, {
    summaryImpl: async () => ({
      totals: { results: 2, finished: 2 },
      groups: [
        { group: '全马', count: 1, best: { resultId: '11', raceId: 'race-a', raceName: '当前赛事', eventDate: '2026-01-01', raceType: 'marathon', netTime: '03:45:12', gunTime: '03:50:01', timeSeconds: 13512, groupName: '男子全马', source: 'manual', verified: false } },
        { group: '半马', count: 1, best: { resultId: '12', raceId: 'race-other', raceName: '别的赛事', eventDate: '2026-03-01', raceType: 'marathon', netTime: '01:30:00', gunTime: null, timeSeconds: 5400, groupName: '', source: 'ai_import', verified: false } },
      ],
    }),
    myRaces: [{ raceId: 'race-a', name: '当前赛事' }],
  })
  const pb = document.querySelector('.personal-pb')
  assert.ok(pb)
  assert.match(pb.textContent, /个人最佳/)
  assert.match(pb.textContent, /3:45:12/)
  assert.match(pb.textContent, /净成绩/)
  assert.match(pb.textContent, /手动录入/)
  assert.match(pb.textContent, /未验证/)
  assert.match(pb.textContent, /当前成绩均为你录入或导入，未经主办方核验；每条的来源与验证状态见下方标签。/)
  const items = [...pb.querySelectorAll('.personal-pb-item')]
  assert.equal(items.length, 2)
  // 当前赛事命中最佳：标 PB 且跳个人赛事详情（加入了我的赛事）
  assert.match(items[0].textContent, /PB/)
  const link0 = items[0].querySelector('a.personal-pb-card')
  assert.equal(link0.getAttribute('href'), '/#my-race/race-a')
  // 不在我的赛事：不跳个人赛事详情（避免空态页），给公共赛事链接
  assert.doesNotMatch(items[1].textContent, /PB/)
  assert.equal(items[1].querySelector('a.personal-pb-card'), null)
  const publicLink = items[1].querySelector('.personal-pb-public-link')
  assert.equal(publicLink.getAttribute('href'), '/races/race-other')
  assert.match(items[1].textContent, /AI 识别/)
  // 半马枪声回退：显示枪声成绩
  assert.match(items[1].textContent, /1:30:00/)
  await ui.act(async () => { ui.root.unmount() })
})

test('RaceResults 个人最佳子区：空态、错误态与重试、骨架加载', async (t) => {
  const ui = await mountRaceResults(t, {
    summaryImpl: async () => ({ totals: { results: 0, finished: 0 }, groups: [] }),
  })
  assert.match(document.querySelector('.personal-pb-empty').textContent, /暂无完赛成绩，记录一场成绩后这里会显示你的个人最佳。/)
  await ui.act(async () => { ui.root.unmount() })

  let attempt = 0
  const errorUi = await mountRaceResults(t, {
    summaryImpl: async () => {
      attempt += 1
      if (attempt === 1) throw new Error('汇总失败')
      return { totals: { results: 1, finished: 1 }, groups: [{ group: '10', count: 1, best: { resultId: '2', raceId: 'race-a', raceName: '当前赛事', eventDate: '2026-01-01', netTime: '00:40:00', gunTime: null, timeSeconds: 2400, source: 'manual', verified: false } }] }
    },
  })
  const errorBlock = document.querySelector('.personal-pb-error')
  assert.equal(errorBlock.getAttribute('role'), 'alert')
  assert.match(errorBlock.textContent, /汇总失败/)
  const retry = [...errorBlock.querySelectorAll('button')].find((b) => b.textContent.trim() === '重试')
  await errorUi.act(async () => { retry.click() })
  await errorUi.act(async () => { await Promise.resolve(); await Promise.resolve() })
  assert.equal(document.querySelector('.personal-pb-error'), null)
  assert.equal(document.querySelectorAll('.personal-pb-item').length, 1)
  await errorUi.act(async () => { errorUi.root.unmount() })
})

test('成绩表单移除「标准距离组别」字段，新建时仍按赛事距离自动推导 PB 组别，且不新增独立成绩入口', async (t) => {
  assert.doesNotMatch(detailSource, /<label htmlFor="result-standard-group">标准距离组别<\/label>/)
  assert.doesNotMatch(detailSource, /id="result-standard-group"/)
  assert.doesNotMatch(detailSource, /ariaLabel="标准距离组别"/)
  assert.doesNotMatch(detailSource, /personal-result-standard-group-field/)
  assert.doesNotMatch(detailSource, /未选择（不参与 PB）/)
  assert.doesNotMatch(detailSource, /onFieldChange\('standardGroup'/)
  assert.match(detailSource, /recommendStandardGroup\(initialDistance\)/)
  assert.match(detailSource, /<RacePrep item=\{item\} liveRace=\{liveRace\} \/>/)
  const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8')
  const roles = readFileSync(new URL('../src/data/roles.js', import.meta.url), 'utf8')
  // 禁止恢复独立成绩入口 / 成绩中心
  assert.doesNotMatch(app, /#results|ResultsPage|results-center/)
  assert.doesNotMatch(roles, /'results'|"results"/)

  const created = []
  const ui = await mountRaceResults(t, {
    summaryImpl: async () => ({ totals: { results: 0, finished: 0 }, groups: [] }),
    liveRace: { raceId: 'race-a', name: '当前赛事', date: '2026-01-01', type: 'marathon', distance: '42.195' },
    createImpl: async (form) => { created.push(form); return { id: '9' } },
  })
  const createTrigger = document.querySelector('[data-result-create-trigger]')
  assert.ok(createTrigger)
  await ui.act(async () => { createTrigger.click() })
  const form = document.querySelector('form.personal-result-form')
  assert.ok(form)
  assert.equal(document.getElementById('result-standard-group'), null)
  assert.equal(document.querySelector('.personal-result-standard-group-field'), null)
  assert.doesNotMatch(form.textContent, /标准距离组别/)
  await ui.act(async () => {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
  })
  await ui.act(async () => { await Promise.resolve(); await Promise.resolve() })
  assert.equal(created.length, 1)
  assert.equal(created[0].standardGroup, '全马')
  await ui.act(async () => { ui.root.unmount() })
})

test('训练统计面板：点击周柱可下钻该周训练，口径说明常驻，且仍保留无障碍文字表', async (t) => {
  const { React, act, createRoot } = await withDom(t)
  const code = transformSync(stripImports(statsSource).replace('export default function TrainingStatsPanel', 'function TrainingStatsPanel'), { loader: 'jsx' }).code
  const Icon = () => null
  const lib = {
    React, act,
    useMemo: React.useMemo, useState: React.useState,
    IconChart: Icon, IconTrendingUp: Icon,
    LOAD_BASES: [{ value: 'distance', label: '按距离' }, { value: 'duration', label: '按时长' }],
    LOAD_DISCLAIMER: '估算值，非医学建议',
    buildWeeklySeries: (await import('../src/data/trainingStats.js')).buildWeeklySeries,
    formatLoad: (await import('../src/data/trainingStats.js')).formatLoad,
    formatRatio: (await import('../src/data/trainingStats.js')).formatRatio,
    maxSeriesValue: (await import('../src/data/trainingStats.js')).maxSeriesValue,
    summarizeLoad: (await import('../src/data/trainingStats.js')).summarizeLoad,
    formatDistance: trainings.formatDistance,
    formatDuration: trainings.formatDuration,
    trainingTypeMeta: trainings.trainingTypeMeta,
    weekInfo: (await import('../src/data/trainingCalendar.js')).weekInfo,
  }
  const keys = Object.keys(lib)
  const Panel = new Function(...keys, `${code}; return TrainingStatsPanel`)(...keys.map((k) => lib[k]))
  const items = [
    { id: '1', date: '2026-05-11', type: 'run', distanceKm: '10.00', durationMin: 60, rpe: 7 },
    { id: '2', date: '2026-05-13', type: 'trail', distanceKm: '21.10', durationMin: 150, rpe: 8 },
    { id: '3', date: '2026-05-06', type: 'run', distanceKm: '5.00', durationMin: 30, rpe: 6 },
  ]
  const root = createRoot(document.getElementById('root'))
  await act(async () => { root.render(React.createElement(Panel, { items, now: new Date('2026-05-12T10:00:00+08:00') })) })
  assert.match(document.body.textContent, /统计全部日期的打卡，不受日期范围筛选影响/)
  const cols = [...document.querySelectorAll('button.training-chart-col')]
  assert.equal(cols.length, 12)
  // 找含两个打卡的本周柱（05-11 周）
  const target = cols.find((c) => c.getAttribute('aria-label').includes('2026-05-11'))
  assert.ok(target)
  assert.match(target.getAttribute('aria-label'), /查看 2026-05-11 ~ 2026-05-17 周训练/)
  assert.equal(target.getAttribute('aria-pressed'), 'false')
  await act(async () => { target.click() })
  const region = document.querySelector('.training-week-drill')
  assert.ok(region)
  assert.equal(region.getAttribute('role'), 'region')
  assert.match(region.textContent, /2026-05-11 ~ 2026-05-17 周训练（2 次）/)
  assert.equal(region.querySelectorAll('.training-week-drill-item').length, 2)
  assert.match(region.textContent, /21\.10 km/)
  assert.match(region.textContent, /RPE 8/)
  // 再点收起
  await act(async () => { target.click() })
  assert.equal(document.querySelector('.training-week-drill'), null)
  // 数据表也有等价入口
  const tableButtons = [...document.querySelectorAll('.training-week-drill-btn')]
  assert.equal(tableButtons.length, 12)
  assert.match(tableButtons[11].getAttribute('aria-label'), /周的训练记录/)
  await act(async () => { root.unmount() })
})
