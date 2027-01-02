import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import {
  DEFAULT_RANGE,
  calendarPageUrl,
  openPageUrl,
  rangeEndDate,
} from '../src/hooks/useRaceFeed.js'

const overview = readFileSync(new URL('../src/pages/RaceOverview.jsx', import.meta.url), 'utf8')
const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8')

test('默认时间范围为未来 7 天，且按含今天的 7 个自然日计算上界', () => {
  assert.equal(DEFAULT_RANGE, '7')
  assert.equal(rangeEndDate('2026-12-24', '7'), '2026-12-30')
  assert.equal(rangeEndDate('2026-12-29', '7'), '2027-01-04')
  assert.equal(rangeEndDate('2026-12-24', '30'), '2027-01-22')
  assert.equal(rangeEndDate('2026-12-24', '90'), '2027-03-23')
  assert.equal(rangeEndDate('2026-12-24', 'all'), null)
  assert.equal(rangeEndDate('2026-12-24', '0'), null)
  assert.equal(rangeEndDate('', '7'), null)
  assert.match(overview, /useState\(DEFAULT_RANGE\)/)
})

test('报名区与赛历分别走后端分页查询，不依赖首页 feed 首屏 100 条', () => {
  const open0 = new URLSearchParams(openPageUrl(0).split('?')[1])
  const open100 = new URLSearchParams(openPageUrl(100).split('?')[1])
  assert.equal(open0.get('openNow'), '1')
  assert.equal(open0.get('limit'), '100')
  assert.equal(open0.get('offset'), '0')
  assert.equal(open100.get('offset'), '100')
  assert.equal(open100.get('openNow'), '1')

  const cal = new URLSearchParams(calendarPageUrl('2026-12-24', '2026-12-30', 100).split('?')[1])
  assert.equal(cal.get('dateFrom'), '2026-12-24')
  assert.equal(cal.get('dateTo'), '2026-12-30')
  assert.equal(cal.get('sort'), 'date')
  assert.equal(cal.get('limit'), '100')
  assert.equal(cal.get('offset'), '100')

  assert.match(overview, /useOpenRaces\(\)/)
  assert.match(overview, /useCalendarRaces\(range, today, calendarEnd \|\| ''\)/)
  assert.match(overview, /openFeed\.loadMore\(\)/)
  assert.match(overview, /loadCalendarMore/)
  assert.doesNotMatch(overview, /\.filter\(\(r\) => r\.status === 'open'\)/)
  assert.doesNotMatch(overview, /is-over/)
  assert.match(overview, /aria-pressed=\{range === value\}/)
  assert.match(overview, /onClick=\{\(\) => setRange\(value\)\}/)
  assert.match(app, /if \(search\) return <Navigate to=\{\{ pathname: '\/races', search \}\} replace \/>/)
})

test('首页总览：按比赛月份柱状图只渲染最近 6 个月（以数据最新月份为基准）', async (t) => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/' })
  const hadWindow = Object.hasOwn(globalThis, 'window')
  const oldWindow = globalThis.window
  const oldDocument = globalThis.document
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  t.after(() => {
    dom.window.close()
    if (hadWindow) globalThis.window = oldWindow
    else delete globalThis.window
    globalThis.document = oldDocument
  })
  const React = await import('react')
  const { createRoot } = await import('react-dom/client')
  const source = readFileSync(new URL('../src/pages/RaceOverview.jsx', import.meta.url), 'utf8')
  const code = transformSync(
    source
      .replace(/import\s+[\s\S]*?\sfrom\s+['"][^'"]+['"]\s*;?/g, '')
      .replace('export default function RaceOverview', 'function RaceOverview'),
    { loader: 'jsx' },
  ).code
  const Icon = () => null
  const Link = ({ to, children, ...rest }) => React.createElement('a', { href: to, ...rest }, children)
  const summary = {
    total: 78,
    open: 2,
    today: 1,
    months: [
      ['2025-11', 1], ['2025-12', 2], ['2026-01', 3], ['2026-02', 4], ['2026-03', 5],
      ['2026-04', 6], ['2026-05', 7], ['2026-06', 8], ['2026-07', 9], ['2026-08', 10],
      ['2026-10', 12],
    ],
    regions: [['浙江', 5]],
    dates: [],
    focusRaces: [],
    upcoming: [],
  }
  function useRaceFeed(setSummary) {
    React.useEffect(() => { setSummary(summary) }, [setSummary])
    return { races: [], loading: false, error: null, hasMore: false, loadMore() {}, retry() {} }
  }
  const emptyFeed = { races: [], loading: false, error: null, hasMore: false, total: 0, loadMore() {}, retry() {} }
  const calendarFeed = { ...emptyFeed, hasMore: true }
  const RaceOverview = new Function(
    'React', 'useMemo', 'useState', 'Link', 'cardLocation', 'IconArrowRight', 'IconCalendar', 'IconMountain',
    'DEFAULT_RANGE', 'rangeEndDate', 'todayString', 'useCalendarRaces', 'useOpenRaces', 'useRaceFeed',
    `${code}; return RaceOverview`,
  )(
    React, React.useMemo, React.useState, Link, () => '浙江', Icon, Icon, Icon,
    DEFAULT_RANGE, rangeEndDate, () => '2026-07-01', () => calendarFeed, () => emptyFeed, useRaceFeed,
  )
  const root = createRoot(document.getElementById('root'))
  await React.act(async () => { root.render(React.createElement(RaceOverview)) })
  await React.act(async () => { await Promise.resolve() })

  const bars = [...document.querySelectorAll('.ov-month-bars .ov-m')]
  const labels = [...document.querySelectorAll('.ov-month-labels span')].map((node) => node.textContent)
  assert.equal(bars.length, 6)
  assert.deepEqual(labels, ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'])
  assert.deepEqual(bars.map((node) => node.querySelector('.ov-m-val').textContent), ['7', '8', '9', '10', '0', '12'])
  assert.equal(document.querySelector('.ov-month-chart').getAttribute('aria-label'), '月份分布，显示最近 6 个月')
  assert.match(document.querySelector('.ov-note').textContent, /显示最近 6 个月/)
  assert.doesNotMatch(document.querySelector('.ov-note').textContent, /1200|横向滚动/)

  // 被移除的说明文案不再渲染；赛历加载更多按钮保留
  assert.equal(document.querySelector('#ov-focus .ov-sec-head p'), null)
  assert.equal(document.querySelector('#ov-open .ov-sec-head p'), null)
  assert.equal(document.querySelector('#ov-calendar .ov-sec-head p'), null)
  assert.equal(document.querySelector('.ov-hint span'), null)
  assert.equal(document.querySelector('.ov-hint button').textContent, '加载下一页')
  for (const removed of [
    '按全部收录赛事的比赛日期排序，点击进入详情',
    '默认展示 6 场，按报名截止时间排序，请以主办方公告为准',
    '仅显示已加载赛事；前往赛事广场使用完整筛选、搜索与排序',
    '展示当前筛选的前',
    '更多赛事与筛选请使用赛事广场。',
  ]) {
    assert.ok(!document.body.textContent.includes(removed), `removed copy still rendered: ${removed}`)
  }
  await React.act(async () => { root.unmount() })
})

test('首页总览源码不再包含被移除的区块说明文案', () => {
  for (const removed of [
    '按全部收录赛事的比赛日期排序，点击进入详情',
    '默认展示 6 场，按报名截止时间排序，请以主办方公告为准',
    '仅显示已加载赛事；前往赛事广场使用完整筛选、搜索与排序',
    '展示当前筛选的前',
    '更多赛事与筛选请使用赛事广场。',
    '可横向滚动查看全部月份',
  ]) {
    assert.ok(!overview.includes(removed), `removed copy still present: ${removed}`)
  }
  assert.doesNotMatch(overview, /IconCalendar/)
})
