// 移动端 P1-2：赛事详情补齐（越野指标 / 适配度 / 跑者评分 / 成绩分布）与列表「按我的水平」的
// 纯逻辑 + 源码契约测试。node --test 不加载 JSX/DOM：import raceFitUi.js，其余按文本断言。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  EMPTY_NOTE,
  FIT_DISCLAIMER,
  FIT_EMPTY_LINKS,
  FIT_LOADING_TEXT,
  FIT_NO_TIER_TEXT,
  FIT_PROFILE_PATH,
  FIT_REFERENCE_NOTE,
  FIT_RESULTS_PATH,
  FIT_SORTED_TEXT,
  FIT_TOGGLE_LABEL,
  REVIEWS_HAS_FINISHED_HINT,
  REVIEWS_PAGE_SIZE,
  applyFitOrder,
  buildFitMap,
  errorText,
  fitAvailability,
  fitBadgeLabel,
  fitErrorNotice,
  fitListState,
  fitReasonList,
  fitResultsPath,
  fitSortKey,
  fitStatusMessage,
  fitTone,
  formatAverage,
  formatReviewDate,
  hasFinishedForRace,
  normalizeReviewList,
  raceFitFor,
  raceReviewSavePath,
  reviewDistributionRows,
  reviewFormError,
  reviewMoreOffset,
  reviewStarsText,
  reviewsPath,
  selectedOfficialGroupName,
  summarizeRaceFit,
  trailBarRows,
  trailCutoffCellText,
  trailCutoffMomentText,
  trailGainLossText,
  trailGroupRows,
  validateReviewInput,
} from '../src/raceFitUi.js'

const readSource = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

const TRAIL_RACE = {
  id: 'r-trail',
  type: 'trail',
  date: '2027-05-01',
  distance: '100',
  elevation: '+5000 / -5000',
  groups: [
    { name: '100km 组', distance: '100', elevation: '+5000 / -5000', startTime: '06:00', cutoff: '24 小时' },
    { name: '50km 组', distance: '50', elevation: '+2500 / -2500', startTime: '07:00', cutoff: '12 小时' },
  ],
}

const FINISHED_RESULTS = [
  { id: '1', raceId: 'a', raceName: 'A', raceType: 'trail', status: 'finished', netTime: '10:00:00', netDistanceKm: '100', elevationGainM: '5000' },
  { id: '2', raceId: 'b', raceName: 'B', raceType: 'trail', status: 'finished', netTime: '06:00:00', netDistanceKm: '50', elevationGainM: '2500' },
]

test('接口路径与参数：profile/results/reviews/review 保存', () => {
  assert.equal(FIT_PROFILE_PATH, 'profile')
  assert.equal(FIT_RESULTS_PATH, 'results')
  assert.equal(fitResultsPath('r 1'), 'results?raceId=r+1')
  assert.equal(fitResultsPath(''), 'results')
  assert.equal(raceReviewSavePath('r/1'), 'races/r%2F1/review')
  assert.equal(reviewsPath('r1', { limit: 10, offset: 20 }), 'races/r1/reviews?limit=10&offset=20')
})

test('适配度：空态/limited/ready 文案与 PC 一致，出错降级文案含「已按现有资料计算」', () => {
  const empty = fitAvailability({ loggedIn: true, profile: null, results: [] })
  assert.equal(empty.state, 'empty')
  assert.equal(empty.showProfileLink, true)
  assert.equal(empty.showMyRacesLink, true)
  assert.match(empty.message, /还没有可用于计算适配度的资料/)

  const limited = fitAvailability({ loggedIn: true, profile: { itraIndex: 600 }, results: [] })
  assert.equal(limited.state, 'limited')
  assert.equal(limited.showProfileLink, false)
  assert.equal(limited.showMyRacesLink, true)
  assert.match(limited.message, /仅有自填 ITRA/)

  const ready = fitAvailability({ loggedIn: true, profile: null, results: FINISHED_RESULTS })
  assert.equal(ready.state, 'ready')

  const login = fitAvailability({ loggedIn: false })
  assert.equal(login.state, 'login')
  assert.match(login.message, /登录后可查看/)

  assert.equal(FIT_EMPTY_LINKS.profile, '去个人中心填写 ITRA')
  assert.equal(FIT_EMPTY_LINKS.myRaces, '去我的赛事记录成绩')
  assert.equal(FIT_DISCLAIMER, '自填 ITRA 与历史成绩仅在浏览器计算，仅供参考，不构成报名资格判断。')
  assert.equal(FIT_REFERENCE_NOTE, '推算与建议仅供参考，以主办方最新公告为准。')
  assert.equal(FIT_LOADING_TEXT, '正在读取你的成绩并计算参考适配…')
  assert.equal(FIT_SORTED_TEXT, '已按你的水平排序：推荐 → 可挑战 → 进阶。')
  assert.match(fitErrorNotice({ resultsError: '网络错误' }), /成绩记录加载失败：网络错误 已按现有资料计算。/)
  assert.match(fitErrorNotice({ profileError: '资料错误' }), /个人资料加载失败：资料错误 已按现有资料计算。/)
  assert.match(fitErrorNotice({}), /已按现有资料计算/)
})

test('列表 fitState 状态机与状态条文案', () => {
  assert.equal(fitListState({ enabled: false }), 'off')
  assert.equal(fitListState({ enabled: true, loading: true }), 'loading')
  assert.equal(fitListState({ enabled: true, error: 'x', availability: { state: 'ready' } }), 'error')
  assert.equal(fitListState({ enabled: true, availability: { state: 'empty' } }), 'empty')
  assert.equal(fitListState({ enabled: true, availability: { state: 'limited' } }), 'limited')
  assert.equal(fitListState({ enabled: true, availability: { state: 'ready' } }), 'ready')

  assert.equal(fitStatusMessage('loading'), FIT_LOADING_TEXT)
  assert.equal(
    fitStatusMessage('ready'),
    `${FIT_SORTED_TEXT}${FIT_DISCLAIMER}${FIT_REFERENCE_NOTE}`,
  )
  assert.equal(fitStatusMessage('error', { errorNotice: '成绩记录加载失败：x 已按现有资料计算。' }), '成绩记录加载失败：x 已按现有资料计算。')
  assert.equal(fitStatusMessage('empty', { availability: { message: '空态' } }), '空态')
})

test('列表按适配度稳定排序：推荐 → 可挑战 → 进阶 → 无结论，同分保持原顺序；关闭时恢复原序', () => {
  const easy = { id: 'easy', type: 'trail', groups: [{ name: '50km', distance: '50', elevation: '+2500', cutoff: '12 小时' }] }
  const hard = { id: 'hard', type: 'trail', groups: [{ name: '100km', distance: '100', elevation: '+5000', cutoff: '24 小时' }] }
  const mid = { id: 'mid', type: 'trail', groups: [{ name: '70km', distance: '70', elevation: '+3500', cutoff: '16 小时' }] }
  const races = [hard, easy, mid]

  const fitMap = buildFitMap(races, { profile: null, results: FINISHED_RESULTS })
  const sorted = applyFitOrder(races, fitMap)
  const keys = sorted.map((race) => fitSortKey(fitMap.get(race.id)))
  for (let i = 1; i < keys.length; i += 1) assert.ok(keys[i - 1] <= keys[i], '排序键应单调不降')
  assert.equal(sorted[0].id, 'easy', '最容易的赛事排在前面')
  assert.equal(sorted.at(-1).id, 'hard', '进阶赛事排在最后')

  // 同分保持原顺序（稳定）
  const same = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  const sameMap = new Map(same.map((race) => [race.id, { status: 'no-data', tier: { key: 'none', rank: 3 }, score: 0 }]))
  assert.deepEqual(applyFitOrder(same, sameMap).map((race) => race.id), ['a', 'b', 'c'])
  // 未开启（fitByRace 为 null）时返回原数组
  assert.equal(applyFitOrder(races, null), races)
})

test('详情适配度：按已选官方组别或默认组别评估；徽标/理由/tone 与 PC 口径一致', () => {
  const selected = selectedOfficialGroupName(TRAIL_RACE, ['不在列表', '50km 组'])
  assert.equal(selected, '50km 组')
  assert.equal(selectedOfficialGroupName(TRAIL_RACE, []), '')

  const result = raceFitFor({
    race: TRAIL_RACE,
    groupName: selected,
    profile: { itraIndex: 650 },
    results: FINISHED_RESULTS,
    loggedIn: true,
  })
  assert.equal(result.status, 'ok')
  assert.equal(result.groupName, '50km 组')
  assert.ok(result.shortReasons.length > 0)
  assert.equal(fitBadgeLabel(result), `参考适配 · ${result.tier.label}`)
  assert.ok(['g', 'a', 'r'].includes(fitTone(result)))
  assert.deepEqual(fitReasonList(result), result.shortReasons)

  // 未选组别时由 shared 选择默认（距离最短）组别
  const fallback = raceFitFor({ race: TRAIL_RACE, groupName: '', profile: null, results: FINISHED_RESULTS, loggedIn: true })
  assert.equal(fallback.groupName, '50km 组')

  // 无档位时不显示徽标
  const noTier = summarizeRaceFit({ race: TRAIL_RACE, profile: null, results: [], loggedIn: true })
  assert.equal(noTier.status, 'empty')
  assert.equal(fitBadgeLabel(noTier), '')
  assert.equal(fitTone(noTier), 's')
  assert.equal(FIT_NO_TIER_TEXT, '数据不足，暂未给出参考适配')
})

test('越野组别指标：爬升/下降、爬升密度、关门时长与预计关门时刻（Asia/Shanghai）', () => {
  const rows = trailGroupRows(TRAIL_RACE)
  assert.equal(rows.length, 2)
  assert.equal(rows[0].name, '100km 组')
  assert.equal(rows[0].gainLossText, '+5000 / -5000 m')
  assert.equal(rows[0].densityText, '50 m/km')
  assert.equal(rows[0].cutoffText, '24 小时')
  // 起跑 2027-05-01 06:00（上海）+ 24h → 2027-05-02 06:00，跨日标注（次日）
  assert.equal(rows[0].cutoffMomentText, '2027-05-02 06:00（次日）')
  assert.match(rows[0].note, /Asia\/Shanghai/)
  assert.equal(rows[1].densityText, '50 m/km')

  const bars = trailBarRows(TRAIL_RACE)
  assert.equal(bars.length, 2)
  assert.equal(bars[0].densityPercent, 100)
  assert.equal(bars[1].densityPercent, 100)

  // 待公布/无法解析时不臆造
  const emptyMetrics = trailGroupRows({ type: 'trail', date: '2027-05-01', groups: [{ name: 'X 组' }] })[0].metrics
  assert.equal(trailGainLossText(emptyMetrics), '待公布')
  assert.equal(trailCutoffCellText(emptyMetrics), '待公布')
  assert.equal(trailCutoffMomentText(emptyMetrics), '关门时长待公布')
  assert.equal(trailGainLossText({ elevationGainM: 100, elevationLossM: null }), '+100 m')
  assert.equal(trailCutoffCellText({ cutoffAvailable: false, cutoffText: '6 小时' }), '6 小时（待公布）')
  assert.equal(EMPTY_NOTE, '仅提供累计爬升与关门时长，暂无赛道剖面/关门点数据')
})

test('跑者评分：校验/分页 offset/分布/均分与日期格式化复用 shared/reviews.js', () => {
  assert.equal(REVIEWS_PAGE_SIZE, 10)
  assert.equal(REVIEWS_HAS_FINISHED_HINT, '在该赛事有完赛成绩后可评价。')
  assert.deepEqual(reviewFormError({ rating: 5, content: '好' }), { errors: {}, message: '' })
  assert.match(reviewFormError({ rating: 0, content: '' }).message, /1 至 5 星/)
  assert.match(reviewFormError({ rating: 5, content: 'a'.repeat(1001) }).message, /1000/)
  assert.deepEqual(validateReviewInput({ rating: 4, content: '' }), {})

  const data = normalizeReviewList({
    raceId: 'r1',
    summary: { average: 4.5, count: 2, distribution: { 5: 1, 4: 1 } },
    reviews: [{ id: 1, rating: 5, content: '不错', author: '跑者', updatedAt: '2027-04-02T10:00:00Z' }],
    myReview: { id: 2, rating: 4, content: '我的', status: 'hidden' },
    total: 12,
    limit: 10,
    offset: 0,
    hasMore: true,
  })
  assert.equal(reviewMoreOffset(data), 1)
  assert.equal(formatAverage(data.summary.average), '4.5')
  assert.equal(formatAverage(null), '—')
  assert.equal(formatReviewDate('2027-04-02T10:00:00Z'), '2027-04-02')
  assert.equal(data.myReview.status, 'hidden')
  assert.equal(data.hasMore, true)

  const dist = reviewDistributionRows({ 5: 2, 4: 1, 3: 0, 2: 0, 1: 0 })
  assert.deepEqual(dist.map((row) => row.key), ['5', '4', '3', '2', '1'])
  assert.equal(dist[0].width, 100)
  assert.equal(dist[1].width, 50)
  assert.equal(reviewStarsText(4), '★★★★☆')
  assert.equal(reviewStarsText(9), '★★★★★')
})

test('完赛成绩判断与错误文案：仅 finished 计入；优先后端 error.message', () => {
  assert.equal(hasFinishedForRace(FINISHED_RESULTS), true)
  assert.equal(hasFinishedForRace([{ status: 'dnf' }, { status: 'ongoing' }]), false)
  assert.equal(hasFinishedForRace(null), false)
  assert.equal(errorText(Error('只有在该赛事有完赛成绩后才能评价。'), '兜底'), '只有在该赛事有完赛成绩后才能评价。')
  assert.equal(errorText(null, '兜底'), '兜底')
  assert.equal(errorText(Error('  '), '兜底'), '兜底')
})

test('详情页源码契约：四个新分区、登录门控、不请求个人接口于未登录、无禁用入口', () => {
  const page = readSource('pages/MobileRaceDetail.jsx')
  assert.match(page, /import '\.\.\/mobile-race-fit\.css'/)
  assert.match(page, /useFitInputs\(isLoggedIn\)/)
  assert.match(page, /selectedOfficialGroupName\(race, selectedGroups\)/)
  assert.match(page, /raceFitFor\(\{/)
  assert.match(page, /<MobileRaceFitPanel[\s\S]*?loggedIn=\{isLoggedIn\}[\s\S]*?errorNotice=\{fitErrorText\}/)
  assert.match(page, /<MobileRaceTrailMetrics race=\{race\} \/>/)
  assert.match(page, /<MobileRaceReviewsSection key=\{`reviews-\$\{race\.id\}`\} raceId=\{race\.id\} loggedIn=\{isLoggedIn\} \/>/)
  // 成绩分布仅登录时渲染（未登录不挂载、不请求）
  assert.match(page, /isLoggedIn && \(\s*<MobileRaceStatsPanel key=\{`stats-\$\{race\.id\}`\} raceId=\{race\.id\} group=\{statsGroup\} \/>\s*\)/)
  // 头部适配度徽标
  assert.match(page, /fitBadge && \([\s\S]*?mobile-fit-badge tone-\$\{fitTone\(fitResult\)\}[\s\S]*?\{fitBadge\}/)
  // 既有交互与文案保持
  for (const text of ['加入「我的赛事」后可勾选实际参加的组别', '当前浏览不会记录参加组别', 'rememberRaceDetail', 'toggleMyRaceGroup', 'toggleSavedRace', '成绩记录、赛事照片与训练记录都会保留']) {
    assert.ok(page.includes(text), `详情页应保留「${text}」`)
  }

  const trail = readSource('components/MobileRaceTrailMetrics.jsx')
  assert.match(trail, /if \(race\?\.type !== 'trail'\) return null/)
  assert.match(trail, /trailGroupRows\(race\)/)
  assert.match(trail, /trailBarRows\(race\)/)
  assert.match(trail, /Asia\/Shanghai/)
  assert.match(trail, /TRAIL_FOOTNOTE/)
  assert.match(trail, /TRAIL_NO_PROFILE_NOTE/)
  assert.match(trail, /mobile-trail-card/)
  const fitUi = readSource('raceFitUi.js')
  assert.match(fitUi, /Asia\/Shanghai/)
  assert.match(fitUi, /以主办方最新公告为准/)

  const fit = readSource('components/MobileRaceFitPanel.jsx')
  assert.match(fit, /if \(!loggedIn\)/)
  assert.match(fit, /role="status"/)
  assert.match(fit, /role="alert"/)
  assert.match(fit, /FIT_DISCLAIMER\} \{FIT_REFERENCE_NOTE\}/)
  assert.match(fit, /availability\.showProfileLink[\s\S]*?to="\/profile"/)
  assert.match(fit, /availability\.showMyRacesLink[\s\S]*?to="\/my-races"/)
  assert.match(fit, /FIT_INSUFFICIENT_NOTE/)
  assert.match(fit, /result\.insufficient/)

  const reviews = readSource('components/MobileRaceReviewsSection.jsx')
  assert.match(reviews, /request\(reviewsPath\(targetRaceId, \{ limit: REVIEWS_PAGE_SIZE, offset: 0 \}\)\)/)
  assert.match(reviews, /normalizeReviewList\(data\)/)
  assert.match(reviews, /formatAverage\(average\)/)
  assert.match(reviews, /formatReviewDate\(review\.updatedAt \|\| review\.createdAt\)/)
  assert.match(reviews, /reviewMoreOffset\(list\.data\)/)
  assert.match(reviews, /controller\.signal\.aborted \|\| requestRaceId !== raceIdRef\.current/)
  assert.match(reviews, /if \(!loggedIn\) \{[\s\S]*?value: null/)
  assert.match(reviews, /request\(fitResultsPath\(raceId\)\)/)
  assert.match(reviews, /hasFinishedForRace\(results\)/)
  assert.match(reviews, /reviewFormError\(\{ rating, content \}\)/)
  assert.match(reviews, /request\(raceReviewSavePath\(raceId\), \{[\s\S]*?method: 'PUT'[\s\S]*?data: \{ rating: Number\(rating\), content: String\(content \?\? ''\) \}/)
  assert.match(reviews, /request\(raceReviewSavePath\(raceId\), \{ method: 'DELETE' \}\)/)
  assert.match(reviews, /REVIEWS_HAS_FINISHED_HINT/)
  assert.match(reviews, /REVIEW_HIDDEN_LABEL/)
  assert.match(reviews, /aria-invalid=\{formError \? 'true' : undefined\}/)
  assert.match(reviews, /role="alert"/)
  assert.match(reviews, /<MobileConfirmDialog/)
  assert.match(reviews, /errorText\(error, REVIEW_SAVE_ERROR\)/)
})

test('列表源码契约：仅 runner 显示「按我的水平」，启用才请求、已加载集合内排序、卡片 fit 与状态条', () => {
  const list = readSource('pages/MobileRaceList.jsx')
  assert.match(list, /import '\.\.\/mobile-race-fit\.css'/)
  assert.match(list, /const \{ isLoggedIn, role \} = useMobileAuth\(\)/)
  assert.match(list, /const canUseFit = isLoggedIn && role === 'runner'/)
  assert.match(list, /const fitEnabled = fitMode && canUseFit/)
  assert.match(list, /useFitInputs\(fitEnabled\)/)
  assert.match(list, /fitAvailability\(\{ loggedIn: canUseFit, profile: fitInputs\.profile, results: fitInputs\.results \}\)/)
  assert.match(list, /\{canUseFit && \([\s\S]*?mobile-fit-toggle[\s\S]*?aria-pressed=\{fitMode\}[\s\S]*?\{FIT_TOGGLE_LABEL\}/)
  assert.match(list, /fitState === 'empty' \|\| fitState === 'limited'/)
  assert.match(list, /to="\/profile">\{FIT_EMPTY_LINKS\.profile\}/)
  assert.match(list, /to="\/my-races">\{FIT_EMPTY_LINKS\.myRaces\}/)
  assert.match(list, /FIT_DISCLAIMER\}\$\{FIT_REFERENCE_NOTE\}/)
  assert.match(list, /fitEnabled=\{fitEnabled\}[\s\S]*?fitState=\{fitState\}[\s\S]*?fitProfile=\{fitInputs\.profile\}[\s\S]*?fitResults=\{fitInputs\.results\}/)
  assert.match(list, /if \(!fitEnabled \|\| fitState !== 'ready'\) return null/)
  assert.match(list, /buildFitMap\(races, \{ profile: fitProfile, results: fitResults \}\)/)
  assert.match(list, /applyFitOrder\(races, fitByRace\)/)
  assert.match(list, /visibleRaces\.map\(\(race\) =>/)
  assert.match(list, /fit=\{fitByRace \? fitByRace\.get\(race\.id\) : null\}/)

  const card = readSource('components/MobileRaceCard.jsx')
  assert.match(card, /fit = null,/)
  assert.match(card, /const fitBadge = fit \? fitBadgeLabel\(fit\) : ''/)
  assert.match(card, /const fitReasons = fit \? fitReasonList\(fit\) : \[\]/)
  assert.match(card, /\{fit && \(/)
  assert.match(card, /mobile-fit-badge tone-\$\{fitTone\(fit\)\}/)
  assert.match(card, /FIT_REFERENCE_NOTE/)
  assert.match(card, /fit\.insufficient && <p className="mobile-card-fit-note">\{FIT_INSUFFICIENT_NOTE\}<\/p>/)

  const hook = readSource('useFitInputs.js')
  assert.match(hook, /if \(!enabled\) \{[\s\S]*?status: 'idle'/)
  assert.match(hook, /Promise\.allSettled\(\[request\(FIT_PROFILE_PATH\), request\(FIT_RESULTS_PATH\)\]\)/)
  assert.match(hook, /const loading = Boolean\(enabled\) && state\.status !== 'done'/)
  assert.match(hook, /resultsError[\s\S]*?profileError/)
})

test('样式契约：触控 ≥44px、focus-visible、新文件无禁用入口，且不改既有面板请求形状', () => {
  const css = readSource('mobile-race-fit.css')
  assert.ok(css.includes('min-height: 44px'))
  assert.ok(css.includes('min-width: 44px'))
  assert.ok(css.includes(':focus-visible'))
  assert.ok(css.includes('outline: 2px solid var(--focus-color)'))

  const files = [
    'pages/MobileRaceDetail.jsx',
    'pages/MobileRaceList.jsx',
    'components/MobileRaceCard.jsx',
    'components/MobileRaceFitPanel.jsx',
    'components/MobileRaceTrailMetrics.jsx',
    'components/MobileRaceReviewsSection.jsx',
    'raceFitUi.js',
    'useFitInputs.js',
    'mobile-race-fit.css',
  ]
  for (const file of files) {
    const src = readSource(file)
    for (const pattern of [/开始对比/, /加入对比/, /IcsExport/, /\.ics\b/, /加入日历/, /CompareMode/, /setTheme/, /主题切换/, /#results/, /href="\/admin/]) {
      assert.doesNotMatch(src, pattern, `${file} 不应匹配 ${pattern}`)
    }
  }

  // 既有面板保持原请求形状（公开详情复用同一组件）
  const stats = readSource('components/MobileRaceStatsPanel.jsx')
  assert.match(stats, /request\(resultStatsPath\(raceId, group\), \{ signal: controller\.signal \}\)/)
  const reviewPanel = readSource('components/MobileRaceReviewPanel.jsx')
  assert.match(reviewPanel, /request\(reviewListPath\(raceId, \{ limit: 1 \}\)\)/)
})
