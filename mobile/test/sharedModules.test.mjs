// 移动端可直接解析仓库根 shared/ 模块的回归测试：角色校验、训练负荷与成绩用时口径与 PC 端一致。
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  PASSWORD_MIN,
  ROLES,
  USERNAME_PATTERN,
  validatePasswordChange,
  validateRegistration,
} from '../src/roles.js'
import { normalizeGroups, sameGroups } from '../src/myRaces.js'
import {
  LOAD_DISCLAIMER,
  buildWeeklySeries,
  summarizeLoad,
  weekLoad,
} from '../../shared/trainingStats.js'
import {
  formatResultTime,
  isResultTime,
  parseResultTime,
  splitResultTime,
} from '../../shared/resultTime.js'
import { recommendStandardGroup, resultSourceLabel } from '../../shared/results.js'
import { normalizeReviewList, validateReviewInput } from '../../shared/reviews.js'

test('mobile/src/roles.js 直接复用 shared/roles.js（与 PC 端同一份校验）', () => {
  assert.equal(PASSWORD_MIN, 12)
  assert.equal(USERNAME_PATTERN.test('TrailRunner'), true)
  assert.deepEqual(validateRegistration({
    username: 'TrailRunner',
    password: 'LongEnoughPassword-2026!',
    confirmPassword: 'LongEnoughPassword-2026!',
    nickname: '山野跑者',
    consent: true,
  }), {})
  assert.match(validateRegistration({ username: 'ab' }).username, /3 至 64/)
  assert.match(validatePasswordChange({ currentPassword: '', newPassword: 'LongEnough-2026', confirmPassword: 'LongEnough-2026' }).currentPassword, /请输入当前密码/)
  assert.equal(ROLES.RUNNER, 'runner')
})

test('移动端导入 shared/trainingStats 与 shared/resultTime：口径与 PC 端一致', () => {
  const now = new Date('2026-05-12T10:00:00+08:00')
  const items = [
    { date: '2026-05-11', type: 'run', distanceKm: '10.00', rpe: 7 },
    { date: '2026-05-06', type: 'trail', distanceKm: '20.00', rpe: 6 },
  ]
  assert.equal(LOAD_DISCLAIMER, '估算值，非医学建议')
  const series = buildWeeklySeries(items, { now, weeks: 4 })
  assert.deepEqual(series.map((row) => row.distanceKm), [0, 0, 20, 10])
  assert.equal(series.at(-1).rollingAvg4, 7.5)
  assert.deepEqual(weekLoad([items[0]], 'duration'), { load: 0, missingRpe: 0 })
  const load = summarizeLoad([items[0]], { now })
  assert.equal(load.current, 70)
  assert.equal(load.ratio, 4)
  assert.equal(load.label, '高于 4 周均值')
  const emptyLoad = summarizeLoad([], { now })
  assert.equal(emptyLoad.ratio, null)
  assert.equal(emptyLoad.label, '数据不足')

  assert.equal(isResultTime('30:25:08'), true)
  assert.deepEqual(parseResultTime('30:25:08'), { hours: 30, minutes: 25, seconds: 8 })
  assert.deepEqual(splitResultTime('4:30:00'), { hours: '04', minutes: '30', seconds: '00' })
  assert.equal(formatResultTime('4', '5', '6'), '04:05:06')
})

test('移动端复用 shared/results 与 shared/reviews 纯规则', () => {
  assert.equal(recommendStandardGroup('42.195'), '全马')
  assert.equal(resultSourceLabel('manual'), '手动录入')
  const list = normalizeReviewList({ raceId: 'r', summary: { average: 4.5, count: 1 }, reviews: [{ id: 1, rating: 5, content: '好', author: '跑者' }] })
  assert.equal(list.summary.average, 4.5)
  assert.equal(list.reviews[0].mine, false)
  assert.deepEqual(validateReviewInput({ rating: 5, content: '好' }), {})
  assert.match(validateReviewInput({ rating: 0, content: '' }).rating, /1 至 5/)
})

test('移动端 myRaces 组别归一化/比较复用 shared/myRaces.js', () => {
  assert.deepEqual(normalizeGroups([' 50km ', '50km', '', null, '100km']), ['50km', '100km'])
  assert.deepEqual(normalizeGroups('nope'), [])
  assert.equal(sameGroups(['a', 'b'], ['b', 'a']), true)
  assert.equal(sameGroups(['a'], ['a', 'b']), false)
})
