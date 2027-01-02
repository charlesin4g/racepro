// 个人赛事详情（/my-races/:raceId）P0-2 的纯逻辑与源码契约测试。
// node --test 不加载 JSX/DOM：只 import raceDetail.js 与 photoBatch.js，其余源文件按文本断言。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  CHECKLIST_LOAD_ERROR,
  CREATE_UNCERTAIN_MESSAGE,
  DUPLICATE_RESULT_MESSAGE,
  GEAR_CHECKLIST_PATH,
  GEAR_LIST_PATH,
  IMPORT_MANUAL_NOTICE,
  ITRA_INVALID_MESSAGE,
  MAX_PHOTOS_PER_RACE,
  MAX_TRACK_BYTES,
  PREP_DAYS,
  REMOVE_ENTRY_CONFIRM_TEXT,
  RESULT_IMPORT_PATH,
  RESULT_STATS_MIN_SAMPLE,
  RESULTS_PATH,
  RESULTS_SUMMARY_PATH,
  TRACK_FIELDS,
  TRACK_PICK_ERROR,
  buildCreatePayload,
  buildEditPayload,
  buildTrackCreatePayload,
  checklistProgress,
  emptyResultForm,
  errorMessage,
  formatFileSize,
  gearChecklistGetPath,
  gearNameForRecord,
  gearSelectOptions,
  hasFinishedResult,
  incompleteTimeMessage,
  isConflictError,
  isDuplicateCreateError,
  isUncertainCreateError,
  mergeResultConflict,
  normalizeChecklist,
  normalizePhotoList,
  pbEntries,
  percentileBasisLabel,
  photoDeletePath,
  photoFileUrl,
  photoListPath,
  photoUploadPath,
  pickTrackFileError,
  prepRangeFromRaceDate,
  prepSummaryText,
  recordIsTrail,
  resultItemPath,
  resultStatsLead,
  resultStatsPath,
  resultStatsView,
  resultsListPath,
  reviewListPath,
  reviewSavePath,
  summarizePhotoFailures,
  summarizePrepWindow,
  trackDeletePath,
  trackMapFromXml,
  trackSplitsPath,
  trackTextByteSize,
  trackUploadPath,
  trainingsRangePath,
  validateResultForm,
  validateReviewForm,
} from '../src/raceDetail.js'
import {
  MAX_PHOTO_BYTES,
  MAX_PHOTOS_PER_RACE as BATCH_MAX_PHOTOS,
  PHOTO_ACCEPT,
  preparePhoto,
  runPhotoBatch,
} from '../src/photoBatch.js'

const readSource = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

const XML = '<gpx><trk><trkseg>'
  + '<trkpt lat="31.2" lon="121.4"><ele>10</ele></trkpt>'
  + '<trkpt lat="31.3" lon="121.5"><ele>20</ele></trkpt>'
  + '</trkseg></trk></gpx>'

test('接口路径与参数编码：成绩/轨迹/照片/清单/心得/训练/分布', () => {
  assert.equal(RESULTS_PATH, 'results')
  assert.equal(RESULTS_SUMMARY_PATH, 'results/summary')
  assert.equal(RESULT_IMPORT_PATH, 'results/import-url')
  assert.equal(GEAR_LIST_PATH, 'gear')
  assert.equal(GEAR_CHECKLIST_PATH, 'gear/checklist')

  assert.equal(resultsListPath('r 1'), 'results?raceId=r+1')
  assert.equal(resultsListPath(''), 'results')
  assert.equal(resultItemPath('x/y'), 'results/x%2Fy')
  assert.equal(trackUploadPath(3), 'results/3/track')
  assert.equal(trackDeletePath(3), 'results/3/track/delete')
  assert.equal(trackSplitsPath(3), 'results/3/track/splits')

  assert.equal(photoListPath('r1'), 'race-photos?raceId=r1')
  assert.equal(photoUploadPath('r1'), 'race-photos?raceId=r1')
  assert.equal(photoDeletePath(4), 'race-photos/4')
  // 列表响应不带 fileUrl，按 id 推导文件地址
  assert.equal(photoFileUrl({ id: 9 }), '/api/v1/race-photos/9/file')
  assert.equal(photoFileUrl({ id: 9, fileUrl: '/custom' }), '/custom')

  assert.equal(gearChecklistGetPath('r1', '全马'), 'gear/checklist?raceId=r1&group=%E5%85%A8%E9%A9%AC')
  assert.equal(reviewSavePath('r1'), 'races/r1/review')
  assert.equal(reviewListPath('r1', { limit: 1 }), 'races/r1/reviews?limit=1')
  assert.equal(trainingsRangePath({ from: '2027-04-03', to: '2027-04-30' }), 'trainings?from=2027-04-03&to=2027-04-30')
  assert.equal(trainingsRangePath(null), '')
  assert.equal(resultStatsPath('r1', '全马'), 'races/r1/result-stats?group=%E5%85%A8%E9%A9%AC')
  assert.equal(resultStatsPath('r1', ''), 'races/r1/result-stats')
})

test('成绩表单校验：时间不完整、来源链接、路跑/越野名次与 ITRA', () => {
  const base = emptyResultForm()
  assert.equal(validateResultForm(base, false).ok, true)

  const incomplete = validateResultForm(base, false, { gunTime: true })
  assert.equal(incomplete.ok, false)
  assert.equal(incomplete.timeErrorField, 'gunTime')
  assert.equal(incomplete.formError, '请完整填写枪声成绩的小时、分钟和秒。')
  assert.equal(incompleteTimeMessage('净成绩'), '请完整填写净成绩的小时、分钟和秒。')
  const incompleteNet = validateResultForm(base, false, { netTime: true })
  assert.equal(incompleteNet.timeErrorField, 'netTime')

  const badUrl = validateResultForm({ ...base, sourceUrl: 'ftp://x' }, false)
  assert.equal(badUrl.ok, false)
  assert.equal(badUrl.sourceUrlError, '请输入以 http:// 或 https:// 开头的有效链接。')

  const rankOver = validateResultForm({ ...base, rankOverallGun: '5', totalOverall: '3' }, false)
  assert.equal(rankOver.ok, false)
  assert.equal(rankOver.rankError.field, 'rankOverallGun')
  assert.match(rankOver.rankError.message, /不能超过对应总人数/)

  const itra = validateResultForm({ ...base, itraScore: '-1' }, true)
  assert.equal(itra.ok, false)
  assert.equal(itra.formError, ITRA_INVALID_MESSAGE)
  assert.equal(validateResultForm({ ...base, itraScore: '650' }, true).ok, true)
})

test('成绩载荷：编辑/新建/轨迹创建/冲突合并均不提交 notes 键', () => {
  const form = { ...emptyResultForm(), raceId: 'r1', raceName: 'X', gunTime: '01:00:00', gearId: '', notes: '只读备注' }

  const edit = buildEditPayload(form, new Set(['gunTime', 'gearId']), false, 'road', '2027-01-01T00:00:00Z')
  assert.deepEqual(edit, { gunTime: '01:00:00', gearId: null, expectedUpdatedAt: '2027-01-01T00:00:00Z' })
  assert.equal('notes' in edit, false)
  const dirtyNotes = buildEditPayload(form, new Set(['notes', 'netTime']), false, 'road')
  assert.equal('notes' in dirtyNotes, false)

  const create = buildCreatePayload({ ...form, sourceUrl: 'https://a.com/x' }, false, 'road')
  assert.equal(create.raceId, 'r1')
  assert.equal(create.sourceUrl, 'https://a.com/x')
  assert.equal('notes' in create, false)

  const trackCreate = buildTrackCreatePayload({ ...form, netTime: '' }, 'trail', { netTime: true })
  assert.equal(trackCreate.raceType, 'trail')
  assert.equal(trackCreate.gunTime, '01:00:00')
  assert.equal('netTime' in trackCreate, false)
  assert.equal('notes' in trackCreate, false)

  const merged = mergeResultConflict(
    { ...form, gunTime: '02:00:00', netTime: '01:59:00' },
    { id: 1, raceId: 'r1', gunTime: '01:00:00', netTime: '00:59:00', notes: 'srv', updatedAt: 't2' },
    new Set(['gunTime']),
    { raceId: 'r1' },
  )
  assert.equal(merged.gunTime, '02:00:00')
  assert.equal(merged.netTime, '00:59:00')
  assert.equal('notes' in merged, false)
  assert.deepEqual([...TRACK_FIELDS], ['netDistanceKm', 'elevationGainM', 'elevationLossM'])
})

test('错误归类：409 duplicate / conflict 与创建结果不确定', () => {
  assert.equal(isConflictError({ status: 409, code: 'conflict' }), true)
  assert.equal(isDuplicateCreateError({ status: 409, code: 'duplicate' }), true)
  assert.equal(isDuplicateCreateError({ status: 409, code: 'conflict' }), false)
  assert.equal(isUncertainCreateError({ status: 0 }), true)
  assert.equal(isUncertainCreateError({ status: 502 }), true)
  assert.equal(isUncertainCreateError({}), true)
  assert.equal(isUncertainCreateError({ status: 422 }), false)
  assert.equal(errorMessage({ message: ' 后端错误 ' }, '兜底'), '后端错误')
  assert.equal(errorMessage({ message: '  ' }, '兜底'), '兜底')
  assert.equal(errorMessage(null, '兜底'), '兜底')
  assert.ok(CREATE_UNCERTAIN_MESSAGE.includes('不确定'))
  assert.ok(DUPLICATE_RESULT_MESSAGE.includes('已有成绩记录'))
})

test('GPX 选择校验、文件大小与内联 SVG 地图模型', () => {
  assert.equal(pickTrackFileError(null), TRACK_PICK_ERROR)
  assert.equal(pickTrackFileError({ name: 'a.gpx', size: MAX_TRACK_BYTES + 1 }), TRACK_PICK_ERROR)
  assert.equal(pickTrackFileError({ name: 'a.txt', size: 10 }), TRACK_PICK_ERROR)
  assert.equal(pickTrackFileError({ name: 'a.gpx', size: 10, type: 'image/png' }), TRACK_PICK_ERROR)
  assert.equal(pickTrackFileError({ name: 'a.gpx', size: 10, type: 'application/octet-stream' }), '')
  assert.equal(pickTrackFileError({ name: 'A.GPX', size: 10 }), '')

  assert.deepEqual([formatFileSize(0), formatFileSize(1536), formatFileSize(2 * 1024 * 1024)], ['0 B', '1.5 KB', '2.0 MB'])
  assert.equal(trackTextByteSize(XML) > 100, true)
  assert.equal(trackTextByteSize(null), 0)

  const map = trackMapFromXml(XML)
  assert.equal(map.points.length, 2)
  assert.equal(map.totalPoints, 2)
  assert.ok(map.projected.path.startsWith('M'))
  const empty = trackMapFromXml('<gpx></gpx>')
  assert.equal(empty.points.length, 0)
  assert.equal(empty.projected, null)
  assert.equal(recordIsTrail({ raceType: 'trail' }, false), true)
  assert.equal(recordIsTrail({ raceType: 'road' }, true), true)
  assert.equal(recordIsTrail({ raceType: 'road' }, false), false)
})

test('个人最佳条目：净成绩优先、来源/未验证、本场 PB 与我的赛事链接', () => {
  const items = pbEntries({
    groups: [
      { group: '全马', best: { raceId: 'r1', raceName: 'A马', eventDate: '2026-10-01', netTime: '03:12:05', source: 'web_import', verified: false } },
      { group: '半马', best: { raceId: 'r2', raceName: 'B马', gunTime: '01:30:00', source: 'manual', verified: true } },
    ],
  }, { currentRaceId: 'r1', myRaceIds: ['r1'] })
  assert.equal(items.length, 2)
  assert.equal(items[0].groupLabel, '全马')
  assert.equal(items[0].timeText, '3:12:05')
  assert.equal(items[0].timeKind, '净成绩')
  assert.equal(items[0].meta, '2026-10-01 · 成绩页导入 · 未验证')
  assert.equal(items[0].isCurrentRace, true)
  assert.equal(items[0].inMyRaces, true)
  assert.equal(items[0].verified, false)
  assert.equal(items[1].timeKind, '枪声成绩')
  assert.equal(items[1].meta, '手动录入 · 已验证')
  assert.equal(items[1].isCurrentRace, false)
  assert.equal(items[1].inMyRaces, false)
  assert.deepEqual(pbEntries(null), [])
})

test('同场成绩分布：样本不足隐藏，充足时输出分位/桶宽与匿名口径', () => {
  assert.equal(RESULT_STATS_MIN_SAMPLE, 5)
  const low = resultStatsView({ sampleSize: 3, sufficient: false, notice: '样本不足' })
  assert.equal(low.visible, false)
  assert.deepEqual(low.quartiles, [])
  assert.deepEqual(low.buckets, [])

  const stats = resultStatsView({
    sampleSize: 10,
    sufficient: true,
    distribution: {
      p25: '3:00:00', p50: '3:30:00', p75: '4:00:00',
      buckets: [{ key: 'a', label: '3h 内', count: 5 }, { key: 'b', label: '3-4h', count: 5 }],
    },
    me: { percentile: 70, basis: 'official', netTime: '03:10:00' },
  })
  assert.equal(stats.visible, true)
  assert.deepEqual(stats.quartiles.map((q) => q.value), ['3:00:00', '3:30:00', '4:00:00'])
  assert.equal(stats.buckets[0].width, 100)
  assert.equal(stats.buckets[0].countText, '5 人 · 50%')
  assert.equal(percentileBasisLabel(stats.me), '官方名次口径')
  assert.equal(percentileBasisLabel({ basis: 'aggregate' }), '站内样本口径')
  assert.equal(resultStatsLead(stats, '全马'), '基于 10 位站内完赛跑者的匿名聚合（组别：全马），不含个人明细。')
  assert.equal(resultStatsView({ sufficient: true, distribution: null }).visible, false)
})

test('强制装备清单：归一化保留 rawText 原文与进度计算', () => {
  const data = normalizeChecklist({
    raceId: 'r', group: '全马', rawText: ' 必须带头灯 ',
    items: [{ item: '头灯', checked: true }, { item: '', checked: false }, { item: '  ' }, { item: '水壶' }],
  })
  assert.equal(data.rawText, ' 必须带头灯 ')
  assert.deepEqual(data.items, [{ item: '头灯', checked: true }, { item: '水壶', checked: false }])
  assert.deepEqual(checklistProgress(data), { ready: 1, total: 2, percent: 50, text: '已准备 1/2' })
  assert.deepEqual(checklistProgress(normalizeChecklist({})), { ready: 0, total: 0, percent: 0, text: '已准备 0/0' })
  assert.ok(CHECKLIST_LOAD_ERROR.length > 0)
})

test('赛前 4 周训练：区间计算、无效日期返回 null、汇总次数与累计距离', () => {
  assert.equal(PREP_DAYS, 28)
  assert.deepEqual(prepRangeFromRaceDate('2027-05-01'), { from: '2027-04-03', to: '2027-04-30' })
  assert.equal(prepRangeFromRaceDate('bad'), null)
  assert.equal(prepRangeFromRaceDate('2027-02-30'), null)
  assert.equal(prepRangeFromRaceDate(''), null)
  const summary = summarizePrepWindow([{ distanceKm: 5.25 }, { distanceKm: 3.5 }, { distanceKm: 'x' }])
  assert.deepEqual(summary, { count: 3, distanceKm: 8.75 })
  assert.deepEqual(prepSummaryText(summary), { count: 3, distanceText: '8.75 km' })
  assert.deepEqual(prepSummaryText(null), { count: 0, distanceText: '—' })
})

test('照片列表归一、失败摘要与批量上传上限/部分失败', async () => {
  assert.equal(MAX_PHOTOS_PER_RACE, 20)
  assert.equal(BATCH_MAX_PHOTOS, 20)
  assert.equal(PHOTO_ACCEPT, 'image/png,image/jpeg,image/webp,image/gif')
  const list = normalizePhotoList([{ id: 5, raceId: 'r', contentType: 'image/png', byteSize: 100, createdAt: 'x' }, { nope: 1 }])
  assert.equal(list.length, 1)
  assert.equal(list[0].fileUrl, '/api/v1/race-photos/5/file')
  assert.equal(list[0].contentType, 'image/png')
  assert.equal(summarizePhotoFailures([{ name: 'a.png', reason: '太大' }, { name: 'b.png', reason: '失败' }]), '2 项失败：a.png：太大；b.png：失败')
  assert.equal(summarizePhotoFailures([]), '')

  // preparePhoto：类型、8 MB 上限、GIF 不压缩
  const png = { name: 'a.png', type: 'image/png', size: 10 }
  assert.equal(await preparePhoto(png), png)
  await assert.rejects(() => preparePhoto({ type: 'text/plain', size: 10 }), /仅支持 PNG、JPG、WebP 或 GIF 照片/)
  await assert.rejects(() => preparePhoto({ type: 'image/gif', size: MAX_PHOTO_BYTES + 1 }), /超过 8 MB 的 GIF 无法保留动画/)
  await assert.rejects(
    () => preparePhoto({ type: 'image/png', size: MAX_PHOTO_BYTES + 1 }, async () => ({ type: 'image/png', size: MAX_PHOTO_BYTES + 1 })),
    /压缩后仍超过 8 MB/,
  )

  // 额度校验：剩余 1 张时多选、已达 20 张上限
  await assert.rejects(
    () => runPhotoBatch([png, png], 19, { prepare: async (f) => f, upload: async () => {} }),
    /最多还可上传 1 张照片（每人每场最多 20 张）/,
  )
  await assert.rejects(
    () => runPhotoBatch([png], 20, { prepare: async (f) => f, upload: async () => {} }),
    /你已为该赛事上传 20 张照片，请先删除部分照片再上传。/,
  )

  // 逐张串行：一张失败不影响其余，进度按 处理→上传 回报
  const events = []
  const upload = []
  const batch = await runPhotoBatch(
    [{ name: 'a.png', type: 'image/png', size: 10 }, { name: 'b.png', type: 'image/png', size: 10 }, { name: 'c.png', type: 'image/png', size: 10 }],
    17,
    {
      prepare: async (file) => file,
      upload: async (file) => { upload.push(file.name); if (file.name === 'b.png') throw new Error('上传失败') },
      onProgress: (p) => events.push(`${p.phase}:${p.current}/${p.total}`),
    },
  )
  assert.deepEqual(batch, { succeeded: 2, failures: [{ name: 'b.png', reason: '上传失败' }] })
  assert.deepEqual(upload, ['a.png', 'b.png', 'c.png'])
  assert.equal(events[0], '处理:1/3')
  assert.equal(events[1], '上传:1/3')
  assert.equal(events.length, 6)
})

test('完赛心得校验与完赛成绩判定', () => {
  assert.equal(validateReviewForm({ rating: 0, content: 'ok' }).message, '请选择 1 至 5 星评分。')
  assert.match(validateReviewForm({ rating: 5, content: 'x'.repeat(1001) }).message, /心得内容不能超过 1000 个字符/)
  assert.equal(validateReviewForm({ rating: 3, content: ' 好 ' }).message, '')
  assert.equal(validateReviewForm({ rating: '4', content: '' }).message, '')

  assert.equal(hasFinishedResult([{ status: 'finished' }]), true)
  assert.equal(hasFinishedResult([{ status: 'dnf' }]), false)
  assert.equal(hasFinishedResult(null), false)
})

test('装备下拉：只列在用装备，编辑回填已退役时生成禁用兜底项', () => {
  const items = [{ id: 1, name: '鞋A', status: 'active' }, { id: 2, name: '鞋B', status: 'retired' }]
  assert.deepEqual(gearSelectOptions(items, { currentGearId: '2', currentGearName: '鞋B' }), [
    { value: '', label: '不关联装备' },
    { value: '1', label: '鞋A' },
    { value: '2', label: '鞋B（已退役）', disabled: true },
  ])
  assert.deepEqual(gearSelectOptions([], { currentGearId: '9', currentGearName: '旧鞋', loading: true }), [
    { value: '9', label: '旧鞋', disabled: true },
  ])
  assert.equal(gearNameForRecord({ gearName: '记录内名称' }, []), '记录内名称')
})

test('页面源码契约：未登录守卫、Hero 操作、6 个面板与确认文案', () => {
  const page = readSource('pages/MobileMyRaceDetail.jsx')
  assert.match(page, /aria-label="个人赛事详情"/)
  assert.match(page, /if \(session\.loading\)/)
  assert.match(page, /if \(!isLoggedIn\) return <Navigate to="\/login" replace \/>/)
  assert.match(page, /if \(session\.loading \|\| !isLoggedIn\) return/)
  assert.match(page, /ensureRaceDetail\(raceId\)/)
  assert.match(page, /removeMyRace\(raceId\)/)
  assert.match(page, /retryRaceDetail\(raceId\)/)
  assert.match(page, /toggleMyRaceGroup\(raceId, name, checked\)/)
  assert.match(page, /addMyRace\(race \|\| raceId\)/)
  assert.ok(page.includes(REMOVE_ENTRY_CONFIRM_TEXT))
  assert.match(page, /<MobileConfirmDialog/)
  for (const panel of ['MobileRaceHero', 'MobileRaceResultsPanel', 'MobileRaceStatsPanel', 'MobileRaceGearChecklist', 'MobileRacePrepPanel', 'MobileRacePhotosPanel']) {
    assert.match(page, new RegExp(`import ${panel} from '\\.\\./components/${panel}'`))
    assert.match(page, new RegExp(`<${panel}[\\s/>]`))
  }
  assert.match(page, /import '\.\.\/mobile-race-detail\.css'/)
  assert.match(page, /<MobileRaceResultsPanel[\s\S]*?key=\{raceId\}/)
})

test('成绩面板源码契约：导入入口、PB/PB标记、编辑提交与 GPX multipart', () => {
  const panel = readSource('components/MobileRaceResultsPanel.jsx')
  assert.match(panel, /resultsListPath\(raceId\)/)
  assert.match(panel, /RESULTS_SUMMARY_PATH/)
  assert.match(panel, /GEAR_LIST_PATH/)
  assert.match(panel, /buildEditPayload\([\s\S]*?baseline\.current\?\.updatedAt\)/)
  assert.match(panel, /buildCreatePayload\(/)
  assert.match(panel, /mergeResultConflict\(/)
  assert.match(panel, /requestMultipart\(trackUploadPath\(id\), \{ method: 'POST', file, field: 'track' \}\)/)
  assert.match(panel, /request\(trackDeletePath\(record\.id\), \{ method: 'DELETE' \}\)/)
  assert.match(panel, /request\(trackSplitsPath\(record\.id\)\)/)
  assert.match(panel, /backfillMessage\(data\.backfill\)/)
  assert.ok(panel.includes('从成绩页导入'))
  assert.match(panel, /<MobileRaceImportPanel/)
  assert.ok(panel.includes('个人最佳'))
  assert.ok(panel.includes('>PB<'))
  assert.ok(panel.includes('待验证'))
  assert.match(panel, /resultSourceMeta\(record\)/)
  assert.match(panel, /gearNameForRecord\(record, gearItems\)/)
  assert.match(panel, /record\.notes/)
  assert.match(panel, /<MobileRaceReviewPanel raceId=\{raceId\} hasFinished=\{hasFinishedResult\(results\)\} \/>/)
  assert.match(panel, /<MobileRaceGpxCard/)
  assert.match(panel, /trackMapUrl\(record\)/)
  assert.match(panel, /deleteConfirm\?\.kind === 'track'|pending\.kind === 'track'/)
  assert.match(panel, /<MobileConfirmDialog/)
})

test('成绩表单与时间选择器源码契约：shared 校验、装备下拉、无 notes 输入', () => {
  const form = readSource('components/MobileResultForm.jsx')
  assert.match(form, /validateSourceUrl\(form\.sourceUrl\)/)
  assert.match(form, /gearSelectOptions\(gearItems, \{/)
  assert.ok(form.includes('未选择（不参与 PB）'))
  assert.ok(form.includes('标准距离组别'))
  assert.ok(form.includes('枪声成绩'))
  assert.ok(form.includes('净成绩'))
  assert.ok(form.includes('保存成绩'))
  assert.ok(form.includes('删除成绩'))
  assert.match(form, /aria-invalid=/)
  assert.match(form, /role="alert"/)
  assert.match(form, /<MobileResultTimePicker/)
  assert.match(form, /<MobileRaceGpxCard/)
  assert.doesNotMatch(form, /onFieldChange\('notes'/) // 不再编辑 notes
  const picker = readSource('components/MobileResultTimePicker.jsx')
  assert.match(picker, /aria-invalid=/)
  assert.match(picker, /role="alert"/)
  assert.match(picker, /onIncompleteChange\(/)
})

test('导入面板源码契约：复用 shared/resultSource，失败/解析失败可降级手动', () => {
  const src = readSource('components/MobileRaceImportPanel.jsx')
  assert.match(src, /request\(RESULT_IMPORT_PATH, \{[\s\S]*?method: 'POST'[\s\S]*?data: \{ url: trimmed, raceId \}/)
  assert.match(src, /describeImportResult\(value, \{ fallbackSourceUrl: trimmed, isTrail \}\)/)
  assert.match(src, /describeImportError\(error\)/)
  assert.match(src, /fieldsFromCandidateItems\(items, selected\)/)
  assert.ok(src.includes('改为手动填写'))
  assert.ok(src.includes('填入表单'))
  assert.ok(src.includes('重新登录'))
  assert.ok(src.includes('以下候选不会写入表单：'))
  assert.ok(IMPORT_MANUAL_NOTICE.includes('已保留来源链接'))
})

test('GPX 卡片与受保护资源：Web 同源 fetch，原生 CapacitorHttp 分支', () => {
  const card = readSource('components/MobileRaceGpxCard.jsx')
  assert.match(card, /fetchProtectedText\(trackUrl, \{ signal: controller\.signal \}\)/)
  assert.match(card, /trackMapFromXml\(xml\)/)
  assert.match(card, /normalizeSplits\(state\.data\)/)
  assert.ok(card.includes('下载轨迹'))
  assert.ok(card.includes('展开'))
  assert.ok(card.includes('收起'))
  assert.ok(card.includes('role="img"'))
  assert.ok(card.includes('个轨迹点'))
  assert.ok(card.includes('文件大小'))

  const assets = readSource('protectedAssets.js')
  assert.match(assets, /fetch\(url, \{ credentials: 'same-origin', signal \}\)/)
  assert.match(assets, /CapacitorHttp\.request\(/)
  assert.match(assets, /responseType: 'blob'/)
  assert.match(assets, /NATIVE_CLIENT_HEADER\]: NATIVE_CLIENT_VALUE/)
  const img = readSource('components/ProtectedImage.jsx')
  assert.match(img, /Capacitor\.isNativePlatform\(\)/)
  assert.match(img, /<img src=\{src\} alt=\{alt\} className=\{className\} \{\.\.\.rest\} \/>/)
  assert.match(img, /fetchProtectedImage\(src\)/)
})

test('照片面板源码契约：上传/删除字段、批量与灯箱键盘操作', () => {
  const src = readSource('components/MobileRacePhotosPanel.jsx')
  assert.match(src, /request\(photoListPath\(raceId\)\)/)
  assert.match(src, /requestMultipart\(photoUploadPath\(raceId\), \{ file, field: 'photo' \}\)/)
  assert.match(src, /request\(photoDeletePath\(photo\.id\), \{ method: 'DELETE' \}\)/)
  assert.match(src, /runPhotoBatch\(files, state\.photos\.length, \{/)
  assert.match(src, /MAX_PHOTOS_PER_RACE/)
  assert.match(src, /summarizePhotoFailures\(failures\)/)
  assert.match(src, /<ProtectedImage/)
  assert.match(src, /role="dialog"/)
  assert.match(src, /aria-modal="true"/)
  assert.ok(src.includes("event.key === 'Escape'"))
  assert.ok(src.includes("event.key === 'ArrowLeft'"))
  assert.ok(src.includes('上一张'))
  assert.ok(src.includes('下一张'))
  assert.ok(src.includes('删除这张照片'))
  assert.ok(src.includes('已达 20 张上限'))
  assert.match(src, /<MobileConfirmDialog/)
})

test('强制装备清单源码契约：按组别请求、无组别不发请求、PUT 勾选与 rawText 降级', () => {
  const src = readSource('components/MobileRaceGearChecklist.jsx')
  assert.match(src, /request\(gearChecklistGetPath\(raceId, group\)\)/)
  assert.match(src, /request\(GEAR_CHECKLIST_PATH, \{[\s\S]*?method: 'PUT'[\s\S]*?data: \{ raceId, group, item: itemText, checked: nextChecked \}/)
  assert.match(src, /role="progressbar"/)
  assert.ok(src.includes('请先在「我的赛事」中选择参赛组别后查看强制装备清单。'))
  assert.ok(src.includes('rawText'))
  assert.match(src, /normalizeChecklist\(data\)/)
  assert.match(src, /const groupList = normalizeGroups\(groups\)/)
  assert.match(src, /if \(!groupList\.length\)/)
})

test('赛前训练/心得/分布面板源码契约：区间、校验、样本不足不渲染', () => {
  const prep = readSource('components/MobileRacePrepPanel.jsx')
  assert.match(prep, /prepRangeFromRaceDate\(raceDate\)/)
  assert.match(prep, /if \(!range\) \{/)
  assert.match(prep, /request\(trainingsRangePath\(range\)\)/)
  assert.match(prep, /summarizePrepWindow\(state\.items\)/)
  assert.ok(prep.includes('开赛日期确定后会显示赛前 4 周的训练摘要。'))

  const review = readSource('components/MobileRaceReviewPanel.jsx')
  assert.match(review, /request\(reviewListPath\(raceId, \{ limit: 1 \}\)\)/)
  assert.match(review, /validateReviewForm\(\{ rating, content \}\)/)
  assert.match(review, /request\(reviewSavePath\(raceId\), \{[\s\S]*?method: 'PUT'[\s\S]*?data: \{ rating: Number\(rating\), content: String\(content \?\? ''\) \}/)
  assert.match(review, /request\(reviewSavePath\(raceId\), \{ method: 'DELETE' \}\)/)
  assert.ok(review.includes('在该赛事有完赛成绩后可评价。'))
  assert.match(review, /<MobileConfirmDialog/)

  const stats = readSource('components/MobileRaceStatsPanel.jsx')
  assert.match(stats, /request\(resultStatsPath\(raceId, group\), \{ signal: controller\.signal \}\)/)
  assert.match(stats, /setStats\(resultStatsView\(data\)\)/)
  assert.match(stats, /if \(!stats\?\.visible\) return null/)
  assert.match(stats, /percentileBasisLabel\(me\)/)
  assert.ok(stats.includes('同场百分位'))
})

test('入口统一：卡片标题与「查看详情」都跳 /my-races/:raceId，App 路由替换占位', () => {
  const app = readSource('App.jsx')
  assert.match(app, /import MobileMyRaceDetail from '\.\/pages\/MobileMyRaceDetail'/)
  assert.match(app, /<Route path="\/my-races\/:raceId" element=\{<MobileMyRaceDetail \/>\} \/>/)
  assert.doesNotMatch(app, /MobileMyRaceDetailPlaceholder/)

  const mine = readSource('pages/MobileMyRaces.jsx')
  assert.match(mine, /navigate\(`\/my-races\/\$\{encodeURIComponent\(id\)\}`\)/)

  const card = readSource('components/MobileMyRaceCard.jsx')
  assert.match(card, /className="mobile-card-title-btn"/)
  assert.match(card, /onClick=\{\(\) => onOpenDetail\(record\.raceId\)\}/)
  assert.ok(card.includes('查看详情'))
  assert.match(card, /from '\.\.\/\.\.\/\.\.\/shared\/raceLocation\.js'/) // 共享纯模块单一来源

  const css = readSource('mobile.css')
  assert.match(css, /\.mobile-card-title-btn \{/)
  const detailCss = readSource('mobile-race-detail.css')
  assert.match(detailCss, /\.mobile-race-detail-page \.mobile-btn[\s\S]*?min-height: 44px/)
  assert.match(detailCss, /\.mobile-race-detail-page[\s\S]*?:focus-visible[\s\S]*?outline: 2px solid var\(--focus-color\)/)
  assert.match(detailCss, /\.mobile-race-detail-page \.mobile-field[\s\S]*?aria-invalid="true"/)
})

test('api.jsx 错误透传：冲突 current 与限流 retryAfterSeconds、error.message 优先', () => {
  const source = readSource('api.jsx')
  assert.match(source, /if \(body && typeof body === 'object'\)/)
  assert.match(source, /error\.current = body\.current/)
  assert.match(source, /error\.retryAfterSeconds = body\.retryAfterSeconds/)
  assert.match(source, /function bodyErrorMessage\(value, fallback\)/)
  assert.match(source, /typeof raw\?\.message === 'string'/)
})

test('禁止项：新页面与组件不包含后台入口、赛事对比、日历导出、主题切换、独立成绩页', () => {
  const files = [
    'pages/MobileMyRaceDetail.jsx',
    'components/MobileRaceHero.jsx',
    'components/MobileRaceResultsPanel.jsx',
    'components/MobileResultForm.jsx',
    'components/MobileResultTimePicker.jsx',
    'components/MobileRaceImportPanel.jsx',
    'components/MobileRaceGpxCard.jsx',
    'components/MobileRacePhotosPanel.jsx',
    'components/MobileRaceGearChecklist.jsx',
    'components/MobileRacePrepPanel.jsx',
    'components/MobileRaceReviewPanel.jsx',
    'components/MobileRaceStatsPanel.jsx',
    'components/ProtectedImage.jsx',
    'components/MobileMyRaceCard.jsx',
    'pages/MobileMyRaces.jsx',
  ]
  for (const file of files) {
    const src = readSource(file)
    for (const pattern of [/加入日历/, /IcsExport/, /\.ics\b/, /开始对比/, /CompareMode/, /setTheme/, /主题切换/, /#results/, /href="\/admin/]) {
      assert.doesNotMatch(src, pattern, `${file} 不应匹配 ${pattern}`)
    }
  }
})
