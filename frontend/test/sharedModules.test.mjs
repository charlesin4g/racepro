// 共享纯函数模块（仓库根 shared/）回归测试：
// 1) 静态约束：shared/ 内不得引用 DOM/React/fetch/apiClient/import.meta.env，且相对 import 不离开 shared/；
// 2) 单一来源：frontend/src/data 的兼容 re-export 与 shared/ 指向同一实现；
// 3) 核心口径：角色校验、训练负荷、成绩用时、成绩/装备/资料/适配度等规则。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import * as sharedRoles from '../../shared/roles.js'
import * as sharedRaceFit from '../../shared/raceFit.js'
import * as sharedResultPresentation from '../../shared/resultPresentation.js'
import * as sharedResultTime from '../../shared/resultTime.js'
import * as sharedResultSplits from '../../shared/resultSplits.js'
import * as sharedResultStats from '../../shared/resultStats.js'
import * as sharedResults from '../../shared/results.js'
import * as sharedResultDraft from '../../shared/resultDraft.js'
import * as sharedResultSource from '../../shared/resultSource.js'
import * as sharedRaceSources from '../../shared/raceSources.js'
import * as sharedRaceOfficialStats from '../../shared/raceOfficialStats.js'
import * as sharedRaceTime from '../../shared/raceTime.js'
import * as sharedRaceDetailUtils from '../../shared/raceDetailUtils.js'
import * as sharedTrailProfile from '../../shared/trailProfile.js'
import * as sharedGpx from '../../shared/gpx.js'
import * as sharedTrainings from '../../shared/trainings.js'
import * as sharedTrainingCalendar from '../../shared/trainingCalendar.js'
import * as sharedTrainingStats from '../../shared/trainingStats.js'
import * as sharedRacePrep from '../../shared/racePrep.js'
import * as sharedGear from '../../shared/gear.js'
import * as sharedProfile from '../../shared/profile.js'
import * as sharedReview from '../../shared/review.js'
import * as sharedReviews from '../../shared/reviews.js'
import * as sharedStatus from '../../shared/status.js'
import * as sharedRaceLocation from '../../shared/raceLocation.js'
import * as sharedMyRaces from '../../shared/myRaces.js'
import * as sharedReleases from '../../shared/releases.js'

const sharedDir = fileURLToPath(new URL('../../shared/', import.meta.url))

test('shared 静态约束：纯 ESM，无 DOM/React/fetch/apiClient/import.meta.env，且 import 不离开 shared/', () => {
  const files = readdirSync(sharedDir).filter((name) => name.endsWith('.js'))
  assert.ok(files.length >= 25, `shared 文件数量异常：${files.length}`)
  const forbidden = [
    [/\bwindow\b/, 'window'],
    [/\bdocument\b/, 'document'],
    [/\blocalStorage\b/, 'localStorage'],
    [/\bfetch\s*\(/, 'fetch'],
    [/import\.meta\.env/, 'import.meta.env'],
    [/\bapiClient\b/, 'apiClient'],
    [/from\s+['"]react['"]/, 'react'],
    [/\bFileReader\b/, 'FileReader'],
    [/\bXMLHttpRequest\b/, 'XMLHttpRequest'],
    [/\bcreateElement\s*\(/, 'document.createElement'],
  ]
  for (const name of files) {
    const source = readFileSync(new URL(name, new URL('../../shared/', import.meta.url)), 'utf8')
    for (const [pattern, label] of forbidden) {
      assert.doesNotMatch(source, pattern, `shared/${name} 不应包含 ${label}`)
    }
    for (const match of source.matchAll(/from\s+['"](\.[^'"]+)['"]/g)) {
      assert.ok(match[1].startsWith('./'), `shared/${name} 只能引用同目录模块：${match[1]}`)
      assert.ok(files.includes(match[1].slice(2)), `shared/${name} 引用了不存在的模块：${match[1]}`)
    }
  }
})

test('frontend/src/data 的薄 re-export 与 shared 指向同一实现（单一来源）', async () => {
  const frontend = {
    roles: await import('../src/data/roles.js'),
    account: await import('../src/data/account.js'),
    raceFit: await import('../src/data/raceFit.js'),
    resultPresentation: await import('../src/data/resultPresentation.js'),
    resultTime: await import('../src/data/resultTime.js'),
    resultSplits: await import('../src/data/resultSplits.js'),
    resultStats: await import('../src/data/resultStats.js'),
    results: await import('../src/data/results.js'),
    resultDraft: await import('../src/data/resultDraft.js'),
    resultSource: await import('../src/data/resultSource.js'),
    raceSources: await import('../src/data/raceSources.js'),
    raceOfficialStats: await import('../src/data/raceOfficialStats.js'),
    raceTime: await import('../src/data/raceTime.js'),
    raceDetailUtils: await import('../src/pages/race-detail-utils.mjs'),
    trailProfile: await import('../src/data/trailProfile.js'),
    gpx: await import('../src/data/gpx.js'),
    trainings: await import('../src/data/trainings.js'),
    trainingCalendar: await import('../src/data/trainingCalendar.js'),
    trainingStats: await import('../src/data/trainingStats.js'),
    racePrep: await import('../src/data/racePrep.js'),
    gear: await import('../src/data/gear.js'),
    profile: await import('../src/data/profile.js'),
    review: await import('../src/data/review.js'),
    reviews: await import('../src/data/reviews.js'),
    status: await import('../src/data/status.js'),
    raceLocation: await import('../src/data/raceLocation.js'),
    releases: await import('../src/data/releases.js'),
  }
  assert.equal(frontend.roles.validateRegistration, sharedRoles.validateRegistration)
  assert.equal(frontend.roles.PASSWORD_MIN, sharedRoles.PASSWORD_MIN)
  assert.equal(frontend.account.validatePasswordChange, sharedRoles.validatePasswordChange)
  assert.equal(frontend.raceFit.evaluateRaceFit, sharedRaceFit.evaluateRaceFit)
  assert.equal(frontend.resultPresentation.resultStatusMeta, sharedResultPresentation.resultStatusMeta)
  assert.equal(frontend.resultTime.parseResultTime, sharedResultTime.parseResultTime)
  assert.equal(frontend.resultSplits.formatSplitDuration, sharedResultSplits.formatSplitDuration)
  assert.equal(frontend.resultStats.normalizeResultStats, sharedResultStats.normalizeResultStats)
  assert.equal(frontend.results.recommendStandardGroup, sharedResults.recommendStandardGroup)
  assert.equal(frontend.resultDraft.dirtyPayload, sharedResultDraft.dirtyPayload)
  assert.equal(frontend.resultSource.sourceLabel, sharedResultSource.sourceLabel)
  assert.equal(frontend.raceSources.auditActionLabel, sharedRaceSources.auditActionLabel)
  assert.equal(frontend.raceOfficialStats.officialStatsForGroup, sharedRaceOfficialStats.officialStatsForGroup)
  assert.equal(frontend.raceTime.parseStartTime, sharedRaceTime.parseStartTime)
  assert.equal(frontend.raceDetailUtils.groupDistance, sharedRaceDetailUtils.groupDistance)
  assert.equal(frontend.trailProfile.buildGroupTrailMetrics, sharedTrailProfile.buildGroupTrailMetrics)
  assert.equal(frontend.gpx.parseGpxPoints, sharedGpx.parseGpxPoints)
  assert.equal(frontend.trainings.validateTrainingForm, sharedTrainings.validateTrainingForm)
  assert.equal(frontend.trainingCalendar.monthGrid, sharedTrainingCalendar.monthGrid)
  assert.equal(frontend.trainingStats.summarizeLoad, sharedTrainingStats.summarizeLoad)
  assert.equal(frontend.racePrep.prepWindow, sharedRacePrep.prepWindow)
  assert.equal(frontend.gear.validateGearForm, sharedGear.validateGearForm)
  assert.equal(frontend.profile.validatePersonalInfo, sharedProfile.validatePersonalInfo)
  assert.equal(frontend.review.reviewStatusLabels, sharedReview.reviewStatusLabels)
  assert.equal(frontend.reviews.normalizeReviewList, sharedReviews.normalizeReviewList)
  assert.equal(frontend.status.statusMap, sharedStatus.statusMap)
  assert.equal(frontend.raceLocation.cardLocation, sharedRaceLocation.cardLocation)
  assert.equal(frontend.releases.normalizeReleases, sharedReleases.normalizeReleases)
  assert.equal(frontend.releases.groupReleaseItems, sharedReleases.groupReleaseItems)
  assert.equal(frontend.releases.parseBaseVersion, sharedReleases.parseBaseVersion)
  // PC 专用的 hash 路由表与权限矩阵不得进入 shared。
  assert.equal('ROUTES' in sharedRoles, false)
  assert.equal('canAccess' in sharedRoles, false)
})

test('shared/roles：注册与改密校验口径', () => {
  const valid = {
    username: 'TrailRunner',
    password: 'LongEnoughPassword-2026!',
    confirmPassword: 'LongEnoughPassword-2026!',
    nickname: '山野跑者',
    consent: true,
  }
  assert.deepEqual(sharedRoles.validateRegistration(valid), {})
  assert.match(sharedRoles.validateRegistration({ ...valid, username: 'ab' }).username, /3 至 64/)
  assert.match(sharedRoles.validateRegistration({ ...valid, password: 'short' }).password, /12 至 256/)
  assert.match(sharedRoles.validateRegistration({ ...valid, confirmPassword: 'other' }).confirmPassword, /不一致/)
  assert.deepEqual(sharedRoles.validatePasswordChange({
    currentPassword: 'old-password',
    newPassword: 'LongEnough-2026',
    confirmPassword: 'LongEnough-2026',
  }), {})
  assert.match(sharedRoles.validatePasswordChange({
    currentPassword: '',
    newPassword: 'LongEnough-2026',
    confirmPassword: 'LongEnough-2026',
  }).currentPassword, /请输入当前密码/)
  assert.match(sharedRoles.validatePasswordChange({
    currentPassword: 'SamePassword-2026',
    newPassword: 'SamePassword-2026',
    confirmPassword: 'SamePassword-2026',
  }).newPassword, /不能与当前密码相同/)
})

test('shared/trainingStats：周跑量、负荷与 ACR 口径', () => {
  const NOW = new Date('2026-05-12T10:00:00+08:00')
  const item = (date, type, distanceKm, rpe, durationMin = null) => ({ date, type, distanceKm, rpe, durationMin })
  const items = [
    item('2026-05-11', 'run', '10.00', 10),
    item('2026-05-06', 'trail', '20.00', 5),
    item('2026-04-28', 'rest', '5.00', 1),
  ]
  assert.equal(sharedTrainingStats.weekDistanceKm(items), 30)
  const series = sharedTrainingStats.buildWeeklySeries(items, { now: NOW, weeks: 4 })
  assert.deepEqual(series.map((row) => row.distanceKm), [0, 0, 20, 10])
  assert.equal(series.at(-1).key, '2026-05-11')
  assert.equal(series.at(-1).rollingAvg4, 7.5)
  assert.deepEqual(sharedTrainingStats.weekLoad([item('2026-05-11', 'run', '10.00', 7), item('2026-05-12', 'run', '5.00', null)]), { load: 70, missingRpe: 1 })
  const load = sharedTrainingStats.summarizeLoad([item('2026-05-11', 'run', '10.00', 10)], { now: NOW })
  assert.equal(load.current, 100)
  assert.equal(load.average, 25)
  assert.equal(load.ratio, 4)
  assert.equal(load.label, '高于 4 周均值')
})

test('shared/resultTime：用时解析/拆分与空值口径', () => {
  assert.equal(sharedResultTime.isResultTime('30:25:08'), true)
  assert.equal(sharedResultTime.isResultTime('30:60:08'), false)
  assert.deepEqual(sharedResultTime.parseResultTime('30:25:08'), { hours: 30, minutes: 25, seconds: 8 })
  assert.deepEqual(sharedResultTime.splitResultTime('4:30:00'), { hours: '04', minutes: '30', seconds: '00' })
  assert.deepEqual(sharedResultTime.splitResultTime(''), { hours: '', minutes: '', seconds: '' })
  assert.equal(sharedResultTime.padResultTimePart('4', 99), '04')
  assert.equal(sharedResultTime.padResultTimePart('', 59), '')
})

test('shared/results 与 resultSource：标准组别、表单载荷与来源映射', () => {
  assert.equal(sharedResults.recommendStandardGroup('42.195'), '全马')
  assert.equal(sharedResults.recommendStandardGroup('21.0975 / 10'), '半马')
  assert.equal(sharedResults.recommendStandardGroup(''), '')
  assert.equal(sharedResults.standardGroupLabel('100'), '100 km')
  const form = sharedResults.resultFormFromRecord({ raceId: 'r1', raceType: 'trail', status: 'finished', netTime: '8:00:00' })
  const payload = sharedResults.payloadFromForm(form, true, 'trail')
  assert.equal(payload.raceType, 'trail')
  assert.equal(payload.netTime, '8:00:00')
  assert.equal(sharedResults.trackFileUrl({ id: 'r 1', trackKey: 'k' }), '/api/v1/results/r%201/track/file')
  assert.equal(sharedResultSource.sourceLabel('web_import'), '成绩页导入')
  assert.equal(sharedResultSource.validateSourceUrl('ftp://x'), sharedResultSource.SOURCE_URL_INVALID_MESSAGE)
  assert.equal(sharedResultSource.mapCandidatesToForm([{ field: 'rankOverall', value: '5' }], { isTrail: false }).fields.rankOverallNet, '5')
})

test('shared/gear 与 profile：表单校验与详情归一', () => {
  assert.match(sharedGear.validateGearForm(sharedGear.emptyGearForm()).name, /请填写装备名称/)
  assert.deepEqual(sharedGear.validateGearForm({
    ...sharedGear.emptyGearForm(),
    name: 'Vaporfly 3',
    brand: 'Nike',
    category: 'running_shoe',
    status: 'active',
  }), {})
  assert.equal(sharedGear.gearDisplayName({ name: 'Vaporfly 3', brand: 'Nike', model: 'Vaporfly 3' }), 'Nike Vaporfly 3')
  assert.equal(sharedGear.formatUsageKm(123.456), '123.46 km')
  const details = sharedProfile.normalizeProfileDetails({ nickname: ' 小李 ', gender: 'male', age: 35, itraPerformanceScore: '620.456' }, 'fallback')
  assert.equal(details.nickname, '小李')
  assert.equal(details.gender, 'male')
  assert.equal(details.age, 35)
  assert.equal(details.itraPerformanceScore, 620.46)
  assert.match(sharedProfile.validatePhone('12345'), /11 位/)
  assert.equal(sharedProfile.validateIdCard(''), '请填写身份证号。')
})

test('shared/raceFit 与 raceDetailUtils/trailProfile：适配度核心口径', () => {
  assert.equal(sharedRaceDetailUtils.groupItraPoints({ itraPoints: '2' }), '2')
  assert.equal(sharedRaceDetailUtils.groupDistance({ actualDistance: '41.7', distance: '42' }, '42'), '41.7')
  const race = {
    id: 'race', name: '测试赛事', type: 'trail', date: '2027-05-01',
    groups: [{ name: '20K', distance: '20', elevation: '+800', startTime: '06:00', cutoff: '6 小时', itraPoints: '1' }],
  }
  const results = [
    { id: 'r1', raceId: 'a', raceType: 'trail', status: 'finished', netTime: '09:00:00', netDistanceKm: 50, elevationGainM: 2500 },
    { id: 'r2', raceId: 'b', raceType: 'trail', status: 'finished', netTime: '04:10:00', netDistanceKm: 30, elevationGainM: 1200 },
  ]
  const fit = sharedRaceFit.summarizeRaceFit({ race, profile: { itraIndex: 600, itraPerformanceScore: 620 }, results })
  assert.equal(fit.status, 'ok')
  assert.equal(fit.tier.key, 'recommended')
  const metric = sharedTrailProfile.buildGroupTrailMetrics(race, race.groups[0])
  assert.equal(metric.distanceKm, 20)
  assert.equal(metric.elevationGainM, 800)
  assert.equal(metric.cutoffEstimate.text, '2027-05-01 12:00')
})

test('shared/gpx 与 myRaces：解析与组别归一化', () => {
  const xml = '<gpx><trk><trkseg><trkpt lat="30.1" lon="120.1"><ele>12</ele></trkpt><trkpt lat="30.2" lon="120.2"><ele>30</ele></trkpt></trkseg></trk></gpx>'
  const parsed = sharedGpx.parseGpxPoints(xml)
  assert.equal(parsed.totalPoints, 2)
  assert.equal(parsed.points[1].ele, 30)
  assert.deepEqual(sharedMyRaces.normalizeGroups([' 50km ', '50km', '', 3]), ['50km'])
  assert.equal(sharedMyRaces.sameGroups(['a', 'b'], ['b', 'a']), true)
  assert.equal(sharedMyRaces.sameGroups(['a'], ['a', 'b']), false)
  assert.equal(sharedTrainings.REST_TYPE, 'rest')
  assert.equal(sharedTrainingCalendar.restAwareDistance({ type: 'rest', distanceKm: 10 }), 0)
})
