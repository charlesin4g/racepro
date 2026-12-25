import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  DEFAULT_STATUSES,
  resolveStatuses,
  statusSearchParam,
  useOpenNowFeed,
} from '../src/data/raceStatusFilter.js'
import { openPageUrl, summaryPageUrl } from '../src/hooks/useRaceFeed.js'

const listSource = readFileSync(new URL('../src/pages/RaceList.jsx', import.meta.url), 'utf8')
const feedSource = readFileSync(new URL('../src/hooks/useRaceFeed.js', import.meta.url), 'utf8')

const params = (search = '') => new URLSearchParams(search)

test('赛事状态默认勾选「报名中」，首屏走后端 openNow=1 与勾选保持一致', () => {
  assert.deepEqual(DEFAULT_STATUSES, ['open'])
  assert.deepEqual(resolveStatuses(params()), ['open'])
  assert.deepEqual(resolveStatuses(params('q=厦门')), ['open'])
  assert.deepEqual(resolveStatuses(params('status=open')), ['open'])
  assert.equal(useOpenNowFeed(resolveStatuses(params())), true)

  const firstPage = new URLSearchParams(openPageUrl(0).split('?')[1])
  assert.equal(firstPage.get('openNow'), '1')
  assert.equal(firstPage.get('limit'), '100')
  assert.equal(firstPage.get('offset'), '0')
  assert.equal(firstPage.has('summary'), false)

  // 统计卡片与截止提醒仍从全局 summary 获取，与 openNow 列表解耦。
  const summary = new URLSearchParams(summaryPageUrl('2026-12-25').split('?')[1])
  assert.equal(summary.get('summary'), '1')
  assert.equal(summary.get('today'), '2026-12-25')
  assert.equal(summary.has('openNow'), false)

  assert.match(listSource, /const statuses = useMemo\(\(\) => resolveStatuses\(searchParams\), \[searchParams\]\)/)
  assert.match(listSource, /const feed = useRaceFeed\(undefined, \{ openNow \}\)/)
  assert.match(listSource, /const \{ summary \} = useRaceSummary\(\)/)
  assert.match(feedSource, /\?\s*\{ openNow: '1' \}/)
  assert.match(feedSource, /\$\{openNow \? 'openNow' : 'all'\}:\$\{today\}:\$\{offset\}/)
})

test('状态筛选同步到 URL，切 Tab/返回与重置后勾选和请求模式一致', () => {
  assert.equal(statusSearchParam(['open']), null)
  assert.equal(statusSearchParam([]), 'all')
  assert.equal(statusSearchParam(['soon', 'closed']), 'soon,closed')
  assert.equal(statusSearchParam(['open', 'soon', 'today', 'closed']), 'all')

  assert.deepEqual(resolveStatuses(params('status=all')), [])
  assert.deepEqual(resolveStatuses(params('status=soon,closed')), ['soon', 'closed'])
  assert.deepEqual(
    resolveStatuses(params('status=open,soon,today,closed')),
    ['open', 'soon', 'today', 'closed'],
  )
  assert.equal(useOpenNowFeed(['open', 'soon']), false)
  assert.equal(useOpenNowFeed([]), false)

  assert.match(listSource, /function commitStatuses\(nextStatuses\)/)
  assert.match(listSource, /commitStatuses\(DEFAULT_STATUSES\)/)
  assert.match(listSource, /commitStatuses\(\[\]\)/)
  assert.match(feedSource, /setFeed\(\{ races: \[\], offset: 0, hasMore: true, summary: null \}\)/)
  assert.match(feedSource, /\[pendingOffset, today, openNow, retryToken\]/)
})
