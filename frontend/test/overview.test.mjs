import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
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
