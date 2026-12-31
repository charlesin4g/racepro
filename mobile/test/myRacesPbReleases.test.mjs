// P1 我的赛事 PB 概览卡 + 倒计时 + /releases 版本说明：纯逻辑与页面源码契约测试。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  PB_EMPTY_TEXT,
  PB_ERROR_TEXT,
  RESULTS_SUMMARY_PATH,
  normalizeResultsSummary,
  pbOverviewRows,
  summaryHeadline,
} from '../src/myRacesPb.js'
import {
  RELEASE_EMPTY_TEXT,
  RELEASE_GROUP_LABELS,
  RELEASE_GROUPS,
  currentVersionFromStatus,
  groupReleaseItems,
} from '../src/releasesView.js'
import { parseBaseVersion, normalizeReleases, groupReleaseItems as sharedGroupReleaseItems } from '../../shared/releases.js'
import { countdownLabel } from '../../shared/raceTime.js'
import { STANDARD_GROUPS } from '../../shared/results.js'

const readSource = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

test('汇总归一化与概览标题：与 PC fetchResultsSummary/summaryHeadline 同口径', () => {
  const summary = normalizeResultsSummary({
    totals: { results: '5', finished: '3' },
    groups: [{ group: '全马', best: { netTime: '03:12:05' } }],
  })
  assert.deepEqual(summary.totals, { results: 5, finished: 3 })
  assert.equal(summary.groups.length, 1)
  assert.deepEqual(normalizeResultsSummary(null), {
    totals: { results: 0, finished: 0 },
    groups: [],
  })
  const headline = summaryHeadline(summary)
  assert.equal(headline.label, '最佳全马')
  assert.equal(headline.time, '3:12:05')
  assert.equal(headline.covered, 1)
  assert.equal(summaryHeadline({ groups: [] }), null)
})

test('PB 概览 7 组别行：固定 STANDARD_GROUPS 顺序、无成绩占位、来源/验证标记拆分', () => {
  assert.deepEqual(STANDARD_GROUPS, ['5', '10', '半马', '全马', '50', '100', '其他'])
  const rows = pbOverviewRows({
    groups: [
      {
        group: '全马',
        best: {
          raceId: 'r1', raceName: 'A马', eventDate: '2026-10-01',
          netTime: '03:12:05', source: 'web_import', verified: false,
        },
      },
      { group: '半马', best: { raceId: 'r2', raceName: 'B马', gunTime: '01:30:00', source: 'manual', verified: true } },
    ],
  }, { myRaceIds: ['r1'] })
  assert.equal(rows.length, 7)
  assert.deepEqual(rows.map((row) => row.group), STANDARD_GROUPS)
  const full = rows.find((row) => row.group === '全马')
  assert.equal(full.hasBest, true)
  assert.equal(full.groupLabel, '全马')
  assert.equal(full.timeText, '3:12:05')
  assert.equal(full.timeKind, '净成绩')
  assert.equal(full.sourceMeta, '2026-10-01 · 成绩页导入')
  assert.equal(full.verified, false)
  assert.equal(full.verifiedLabel, '未验证')
  assert.equal(full.inMyRaces, true)
  const half = rows.find((row) => row.group === '半马')
  assert.equal(half.timeKind, '枪声成绩')
  assert.equal(half.verifiedLabel, '已验证')
  assert.equal(half.sourceMeta, '手动录入')
  const empty = rows.find((row) => row.group === '5')
  assert.equal(empty.hasBest, false)
  assert.equal(empty.timeText, '—')
  assert.equal(empty.verifiedLabel, '')
  // 无 best / 无时间都按占位处理
  assert.equal(pbOverviewRows({ groups: [{ group: '10', best: {} }] })[1].hasBest, false)
  assert.equal(pbOverviewRows(null).every((row) => !row.hasBest), true)
})

test('/my-races 页面源码契约：仅登录态请求 summary 一次、PB 卡 + 重试、空态、不阻塞列表', () => {
  const page = readSource('pages/MobileMyRaces.jsx')
  assert.match(page, /import '\.\.\/mobile-myraces-pb\.css'/)
  assert.match(page, /request\(RESULTS_SUMMARY_PATH\)/)
  assert.match(page, /RESULTS_SUMMARY_PATH = 'results\/summary'|RESULTS_SUMMARY_PATH/)
  assert.match(page, /if \(session\.loading \|\| !isLoggedIn\) return undefined/)
  assert.match(page, /normalizeResultsSummary\(data\)/)
  assert.match(page, /MobileMyRacesPbCard/)
  assert.match(page, /pbRetry/)
  assert.match(page, /onRetry=\{\(\) => setPbRetry/)

  const card = readSource('components/MobileMyRacesPbCard.jsx')
  assert.match(card, /role="status"/)
  assert.match(card, /role="alert"/)
  assert.match(card, /PB_ERROR_TEXT/)
  assert.match(card, /PB_EMPTY_TEXT/)
  assert.match(card, /重试/)
  assert.match(card, /summaryHeadline/)
  assert.match(card, /aria-label=\{label\}/)
  assert.match(card, /PB_SCOPE_NOTE/)
  // 不出现禁止项
  assert.doesNotMatch(card, /开始对比|\.ics|加入日历|主题切换/)
  assert.doesNotMatch(page, /开始对比|\.ics|加入日历/)
  assert.equal(RESULTS_SUMMARY_PATH, 'results/summary')
  assert.equal(PB_ERROR_TEXT, '个人最佳加载失败。')
  assert.match(PB_EMPTY_TEXT, /还没有完赛成绩/)
})

test('MobileMyRaceCard 倒计时：有 deadline/date 才显示，aria-label 同 PC，交互未破坏', () => {
  const card = readSource('components/MobileMyRaceCard.jsx')
  assert.match(card, /import \{ countdownLabel \} from '\.\.\/\.\.\/\.\.\/shared\/raceTime\.js'/)
  assert.match(card, /\{race && \(race\.deadline \|\| race\.date\) && \(/)
  assert.match(card, /aria-label="报名截止倒计时"/)
  assert.match(card, /countdownLabel\('deadline', race\.deadline\)\.text/)
  assert.match(card, /aria-label="开赛倒计时"/)
  assert.match(card, /countdownLabel\('race', race\.date\)\.text/)
  // 不做 .ics / 加入日历
  assert.doesNotMatch(card, /\.ics|加入日历|IcsExport/)
  // 现有交互保持
  assert.match(card, /onToggleGroup/)
  assert.match(card, /onRemoveRequest/)
  assert.match(card, /onOpenDetail/)
  assert.match(card, /onRetryDetail/)

  const css = readSource('mobile-myraces-pb.css')
  assert.ok(css.includes('.mobile-myrace-countdown'))
  assert.ok(css.includes('.mobile-pb-overview'))
  assert.match(css, /min-height: 44px/)
  assert.match(css, /focus-visible/)
})

test('倒计时口径来自 shared/raceTime.js：截止/开赛/过期/未知', () => {
  const now = new Date('2027-01-01T10:00:00+08:00')
  assert.equal(countdownLabel('deadline', '2027-01-05', now).text, '距报名截止 4 天')
  assert.equal(countdownLabel('race', '2027-01-10', now).text, '距开赛 9 天')
  assert.equal(countdownLabel('race', '2026-12-31', now).text, '比赛日期已过')
  assert.equal(countdownLabel('deadline', '2027-01-01', now).text, '今天报名截止')
})

test('版本说明分组：feat/fix/other 顺序与标签、空文本丢弃，与 PC 同口径', () => {
  assert.deepEqual(RELEASE_GROUPS, ['feat', 'fix', 'other'])
  assert.deepEqual(RELEASE_GROUP_LABELS, { feat: '新功能', fix: '修复', other: '其他更新' })
  const groups = groupReleaseItems([
    { type: 'fix', text: '修一个 bug' },
    { type: 'feat', text: '新功能' },
    { type: 'chore', text: '常规' },
    { type: 'feat', text: '   ' },
    null,
  ])
  assert.deepEqual(groups.map((group) => group.type), ['feat', 'fix', 'other'])
  assert.deepEqual(groups.map((group) => group.label), ['新功能', '修复', '其他更新'])
  assert.deepEqual(groups[2].items.map((item) => item.text), ['常规'])
  assert.deepEqual(groupReleaseItems(null), [])
})

test('版本说明：复用 shared/releases 单一来源，当前版本来自 /status.json 可降级', () => {
  const page = readSource('pages/MobileReleases.jsx')
  assert.match(page, /import \{ loadReleases \} from '\.\.\/\.\.\/\.\.\/shared\/releasesData\.js'/)
  assert.match(page, /from '\.\.\/\.\.\/\.\.\/shared\/releases\.js'/)
  assert.doesNotMatch(page, /normalizeReleases/)
  assert.match(page, /fetch\('\/status\.json'/)
  assert.match(page, /\.catch\(\(\) => \{\}\)/)
  assert.match(page, /role="list" aria-label="版本时间线"/)
  assert.match(page, /RELEASE_EMPTY_TEXT/)
  assert.match(page, /当前版本/)
  assert.match(page, /aria-current=\{isCurrent \? 'true' : undefined\}/)
  assert.match(page, /useDocumentTitle\('版本说明'\)/)
  assert.match(page, /to="\/"/)
  // 不出现禁止项
  assert.doesNotMatch(page, /\/admin\/|开始对比|\.ics|加入日历|主题切换/)

  // 模块可 node import：parseBaseVersion / normalizeReleases 正常，loadReleases 无 Vite glob 时安全降级为空
  assert.equal(parseBaseVersion('v1.2.3-rc1'), '1.2.3')
  assert.equal(parseBaseVersion('bad'), null)
  const releases = normalizeReleases({
    releases: [
      { version: '0.2.0', date: '2026-12-01', items: [{ type: 'feat', text: 'a' }] },
      { version: '0.1.0', date: '2026-11-01', items: [{ type: 'fix', text: 'b' }] },
    ],
  })
  assert.deepEqual(releases.map((item) => item.version), ['0.2.0', '0.1.0'])

  assert.equal(currentVersionFromStatus({ version: '1.2.3' }), '1.2.3')
  assert.equal(currentVersionFromStatus({ version: ' v1.2.3 ' }), 'v1.2.3')
  assert.equal(currentVersionFromStatus(null), '')
  assert.equal(currentVersionFromStatus({ version: 123 }), '')
  assert.equal(RELEASE_EMPTY_TEXT, '暂无版本说明')
  assert.equal(groupReleaseItems, sharedGroupReleaseItems)

  const css = readSource('mobile-releases.css')
  assert.ok(css.includes('.mobile-release-timeline'))
  assert.match(css, /min-height: 44px/)
  assert.match(css, /focus-visible/)
})

test('App 路由与占位：/releases 使用新页面，无 MobileReleasesPlaceholder', () => {
  const app = readSource('App.jsx')
  assert.match(app, /import MobileReleases from '\.\/pages\/MobileReleases'/)
  assert.match(app, /<Route path="\/releases" element=\{<MobileReleases \/>\} \/>/)
  assert.doesNotMatch(app, /MobileReleasesPlaceholder/)
  // 装备管理由并行任务 P1-1 处理，本任务不改；仅确认装备路由仍在且不再有占位
  assert.match(app, /<Route path="\/gear" element=\{<MobileGear \/>\} \/>/)
  assert.match(app, /<Route path="\/gear\/:id" element=\{<MobileGearDetail \/>\} \/>/)
  assert.doesNotMatch(app, /MobileGearPlaceholder/)
})
