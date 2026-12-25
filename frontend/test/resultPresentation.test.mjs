import test from 'node:test'
import assert from 'node:assert/strict'
import { formatRank, resultStatusMeta } from '../src/data/results.js'

test('result statuses map to readable labels and semantic pill tones', () => {
  assert.deepEqual(resultStatusMeta('finished'), { label: '完赛', tone: 'g' })
  assert.deepEqual(resultStatusMeta('dnf'), { label: 'DNF 未完赛', tone: 'a' })
  assert.deepEqual(resultStatusMeta('dns'), { label: 'DNS 未出发', tone: 's' })
  assert.deepEqual(resultStatusMeta('dq'), { label: 'DQ 取消资格', tone: 'r' })
  assert.deepEqual(resultStatusMeta('unknown'), { label: 'unknown', tone: 's' })
  assert.deepEqual(resultStatusMeta(''), { label: '状态未知', tone: 's' })
})

test('rank formatting keeps numeric ranks and shows a dash for missing values', () => {
  assert.equal(formatRank(1), '第 1 名')
  assert.equal(formatRank(128), '第 128 名')
  assert.equal(formatRank(null), '—')
  assert.equal(formatRank(undefined), '—')
  assert.equal(formatRank(''), '—')
})
