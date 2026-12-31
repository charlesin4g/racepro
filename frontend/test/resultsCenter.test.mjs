import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { filterResultRecords, parseResultsQuery } from '../src/data/resultList.js'
import { resolveHashRoute } from '../src/data/roles.js'

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

test('成绩中心筛选：年份、状态、类型', () => {
  const records = [
    { id: '1', eventDate: '2026-05-16', status: 'finished', raceType: 'trail' },
    { id: '2', eventDate: '2025-11-02', status: 'dnf', raceType: 'marathon' },
    { id: '3', eventDate: '2026-01-10', status: 'finished', raceType: 'marathon' },
  ]
  assert.equal(filterResultRecords(records).length, 3)
  assert.deepEqual(filterResultRecords(records, { year: '2026' }).map((r) => r.id), ['1', '3'])
  assert.deepEqual(filterResultRecords(records, { status: 'finished' }).map((r) => r.id), ['1', '3'])
  assert.deepEqual(filterResultRecords(records, { type: 'marathon' }).map((r) => r.id), ['2', '3'])
  assert.deepEqual(filterResultRecords(records, { year: '2026', status: 'finished', type: 'trail' }).map((r) => r.id), ['1'])
  assert.deepEqual(parseResultsQuery('#results?year=2026&status=dnf&type=trail'), { year: '2026', status: 'dnf', type: 'trail' })
  assert.deepEqual(parseResultsQuery('#results?year=bad&status=bad&type=bad'), { year: 'all', status: 'all', type: 'all' })
  assert.deepEqual(parseResultsQuery('#results'), { year: 'all', status: 'all', type: 'all' })
})

test('成绩中心页面与入口：筛选、空/错/加载态、路由与导航', () => {
  const page = read('pages/Results.jsx')
  const app = read('App.jsx')
  const layout = read('components/Layout.jsx')
  const account = read('components/AccountMenu.jsx')
  const styles = read('styles.css')
  const theme = read('theme.css')
  assert.match(page, /正在加载成绩…/)
  assert.match(page, /role="alert"/)
  assert.match(page, /重新加载/)
  assert.match(page, /还没有成绩记录/)
  assert.match(page, /没有符合筛选条件的成绩/)
  assert.match(page, /清除筛选/)
  assert.match(page, /待填写成绩的赛事/)
  assert.match(page, /aria-label="我的成绩列表"/)
  assert.match(page, /parseResultsQuery\(location\.hash\)/)
  assert.match(page, /fetchResults\(\)/)
  assert.match(app, /case 'results':\n\s+return <RequireRole role=\{\[ROLES\.RUNNER, ROLES\.ADMIN\]\}><Results \/><\/RequireRole>/)
  assert.match(layout, /to="\/#results"/)
  assert.match(layout, /case 'results': return '我的成绩 · 赛事助手'/)
  assert.match(account, /label: '我的成绩'/)
  assert.equal(resolveHashRoute('#results').name, 'results')
  assert.equal(resolveHashRoute('#results?year=2026').name, 'results')
  assert.match(styles, /\.results-toolbar \{/)
  assert.match(styles, /\.result-metrics \{/)
  assert.match(theme, /\[data-theme="trail"\] \.result-metrics span \{ background: var\(--paper\)/)
})
