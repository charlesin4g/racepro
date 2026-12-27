import test from 'node:test'
import assert from 'node:assert/strict'
import { formatResultTime, isResultTime, padResultTimePart, sanitizeResultTimePart, splitResultTime } from '../src/data/resultTime.js'

test('时间输入保留空值，过滤非数字并限制各单位范围', () => {
  assert.equal(sanitizeResultTimePart('', 59), '')
  assert.equal(sanitizeResultTimePart('a1b2c3', 99), '12')
  assert.equal(sanitizeResultTimePart('99', 59), '59')
  assert.equal(sanitizeResultTimePart('99', 99), '99')
  assert.equal(padResultTimePart('4', 99), '04')
  assert.equal(padResultTimePart('', 59), '')
})

test('历史成绩可拆分并支持超 24 小时，格式与服务端一致', () => {
  assert.deepEqual(splitResultTime('4:30:00'), { hours: '04', minutes: '30', seconds: '00' })
  assert.deepEqual(splitResultTime('30:25:08'), { hours: '30', minutes: '25', seconds: '08' })
  assert.deepEqual(splitResultTime(''), { hours: '', minutes: '', seconds: '' })
  assert.equal(formatResultTime('30', '25', '8'), '30:25:08')
  assert.equal(isResultTime('30:25:08'), true)
  assert.equal(isResultTime('30:60:08'), false)
  assert.equal(isResultTime('30::08'), false)
})
