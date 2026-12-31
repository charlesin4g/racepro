// 时区与赛事时间解析：startTime 多种写法、cutoff 多种写法、上海时区起停/关门推算与倒计时文案。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  addDaysToDate,
  countdownLabel,
  daysBetweenDates,
  formatShanghaiDateTime,
  parseCutoffHours,
  parseDateOnly,
  parseDateTime,
  parseStartTime,
  shanghaiToday,
  shanghaiToEpoch,
} from '../src/data/raceTime.js'
import { estimateCutoffTime } from '../src/data/trailProfile.js'

test('parseStartTime 支持 HH:MM、YYYY-MM-DDTHH:MM、空格分隔、带秒与时区', () => {
  assert.equal(parseStartTime('06:30', '2027-03-21').date, '2027-03-21')
  assert.equal(parseStartTime('06:30', '2027-03-21').time, '06:30')
  assert.equal(parseStartTime('06:30', '2027-03-21').ms, Date.UTC(2027, 2, 21, 6, 30) - 8 * 3600 * 1000)
  assert.equal(parseStartTime('2027-03-21T06:30').time, '06:30')
  assert.equal(parseStartTime('2027-03-21 06:30').date, '2027-03-21')
  assert.equal(parseStartTime('2027-03-21T06:30:15').time, '06:30')
  // 带 +08:00 / Z 时区：统一换算为上海墙上时间
  assert.equal(parseStartTime('2027-03-21T06:30:00+08:00').time, '06:30')
  assert.equal(parseStartTime('2027-03-20T22:30:00Z').date, '2027-03-21')
  assert.equal(parseStartTime('2027-03-20T22:30:00Z').time, '06:30')
  // HH:MM 缺赛事日期 / 非法时间 / 缺失 → null
  assert.equal(parseStartTime('06:30', ''), null)
  assert.equal(parseStartTime('25:30', '2027-03-21'), null)
  assert.equal(parseStartTime('', '2027-03-21'), null)
  assert.equal(parseStartTime('待定', '2027-03-21'), null)
  assert.equal(parseStartTime('2027-02-30T06:30'), null)
})

test('parseCutoffHours 支持纯数字、小时单位、小数与 时:分，非数字返回 null', () => {
  assert.equal(parseCutoffHours('6'), 6)
  assert.equal(parseCutoffHours('6 小时'), 6)
  assert.equal(parseCutoffHours('9.5 小时'), 9.5)
  assert.equal(parseCutoffHours('6h'), 6)
  assert.equal(parseCutoffHours('6:30'), 6.5)
  assert.equal(parseCutoffHours('候选制'), null)
  assert.equal(parseCutoffHours('待公布'), null)
  assert.equal(parseCutoffHours(''), null)
  assert.equal(parseCutoffHours('0'), null)
  assert.equal(parseCutoffHours('-3'), null)
})

test('上海时区起跑 + 关门：同日、跨日、小数小时、缺失输入', () => {
  const start = parseStartTime('06:30', '2027-03-21').ms
  const same = estimateCutoffTime(start, 11, 'hours')
  assert.equal(same.text, '2027-03-21 17:30')
  assert.equal(same.crossDay, false)
  assert.equal(same.daysLater, 0)

  const half = estimateCutoffTime(start, 9.5, 'hours')
  assert.equal(half.text, '2027-03-21 16:00')

  // 20:00 起跑 + 9.5 小时 → 次日 05:30
  const late = parseStartTime('2027-03-21T20:00').ms
  const cross = estimateCutoffTime(late, 9.5, 'hours')
  assert.equal(cross.text, '2027-03-22 05:30')
  assert.equal(cross.crossDay, true)
  assert.equal(cross.daysLater, 1)

  // 30 小时跨两天
  const long = estimateCutoffTime(start, 30, 'hours')
  assert.equal(long.text, '2027-03-22 12:30')
  assert.equal(long.daysLater, 1)

  assert.equal(estimateCutoffTime(NaN, 9.5, 'hours'), null)
  assert.equal(estimateCutoffTime(start, NaN, 'hours'), null)
  assert.equal(estimateCutoffTime(start, 0, 'hours'), null)
  assert.equal(estimateCutoffTime(start, -1, 'hours'), null)
  // 分钟单位
  assert.equal(estimateCutoffTime(start, 570, 'minutes').text, '2027-03-21 16:00')
})

test('日期工具与上海“今天”', () => {
  assert.equal(parseDateOnly('2027-03-21T06:30'), '2027-03-21')
  assert.equal(parseDateOnly('2027-02-30'), '')
  assert.equal(addDaysToDate('2027-03-21', 1), '2027-03-22')
  assert.equal(addDaysToDate('2026-12-31', 1), '2027-01-01')
  assert.equal(addDaysToDate('2027-03-31', 1), '2027-04-01')
  assert.equal(daysBetweenDates('2026-12-31', '2027-01-07'), 7)
  assert.equal(daysBetweenDates('2027-01-07', '2026-12-31'), -7)
  assert.equal(daysBetweenDates('', '2027-01-07'), null)
  // 上海 2026-12-31 00:30 = UTC 2026-12-30 16:30；上海已是 12-31
  assert.equal(shanghaiToday(new Date('2026-12-30T16:30:00Z')), '2026-12-31')
  assert.equal(formatShanghaiDateTime(shanghaiToEpoch(2027, 3, 21, 6, 30)), '2027-03-21 06:30')
})

test('倒计时文案：未来、当天、已过、未知，不出现负数', () => {
  const now = new Date('2026-12-31T02:00:00Z') // 上海 2026-12-31 10:00
  assert.equal(countdownLabel('deadline', '2027-01-07T18:00', now).text, '距报名截止 7 天')
  assert.equal(countdownLabel('race', '2027-01-07', now).text, '距开赛 7 天')
  assert.equal(countdownLabel('deadline', '2026-12-31T23:59', now).text, '今天报名截止')
  assert.equal(countdownLabel('race', '2026-12-31', now).text, '今天开赛')
  assert.equal(countdownLabel('deadline', '2026-12-30T23:59', now).text, '报名已截止')
  assert.equal(countdownLabel('race', '2026-12-30', now).text, '比赛日期已过')
  // 截止时刻已过（当天）也显示已截止，不写今天截止
  assert.equal(countdownLabel('deadline', '2026-12-31T09:00', now).text, '报名已截止')
  assert.equal(countdownLabel('deadline', '', now).text, '报名截止时间待公布')
  assert.equal(countdownLabel('race', '', now).text, '开赛日期待公布')
  assert.ok(!countdownLabel('deadline', '2020-01-01', now).text.includes('-'))
  // 非法日期不猜测
  assert.equal(countdownLabel('race', '待定', now).state, 'unknown')
})

test('parseDateTime 处理无时间日期与仅时间', () => {
  const dateOnly = parseDateTime('2027-05-16')
  assert.equal(dateOnly.hasTime, false)
  assert.equal(dateOnly.ms, null)
  const withTime = parseDateTime('2027-05-16 08:00')
  assert.equal(withTime.hasTime, true)
  assert.equal(withTime.time, '08:00')
  assert.equal(parseDateTime('08:00'), null)
})
