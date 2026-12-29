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


test('路跑名次按枪声、净计时、性别和组别顺序展示及兼容旧值', async () => {
  const { rankMetrics } = await import('../src/data/resultPresentation.js')
  assert.deepEqual(rankMetrics({ rankOverallGun: 1, rankOverallNet: 2, totalOverall: 10, rankGenderGun: 3, rankGenderNet: 4, totalGender: 20, rankGroup: 5, totalGroup: 30 }, false).map(x => x.value), ['第 1 名 / 共 10 人', '第 2 名 / 共 10 人', '第 3 名 / 共 20 人', '第 4 名 / 共 20 人', '第 5 名 / 共 30 人'])
  assert.deepEqual(rankMetrics({ totalOverall: 12, totalGender: 8, totalGroup: 4 }, false), [
    { label: '总名次', value: '共 12 人' }, { label: '性别名次', value: '共 8 人' }, { label: '组别名次', value: '共 4 人' },
  ])
  assert.deepEqual(rankMetrics({ rankOverallGun: 2, totalOverall: 12, rankGenderNet: 3, totalGender: 8 }, false), [
    { label: '总名次（枪声）', value: '第 2 名 / 共 12 人' }, { label: '性别名次（净计时）', value: '第 3 名 / 共 8 人' },
  ])
  assert.deepEqual(rankMetrics({ rankOverall: 7, totalOverall: 12, rankGenderGun: 1 }, false), [
    { label: '总名次（净计时）', value: '第 7 名 / 共 12 人' }, { label: '性别名次（枪声）', value: '第 1 名' },
  ])
  assert.deepEqual(rankMetrics({}, false), [])
  assert.deepEqual(rankMetrics({ rankOverall: 7, rankGender: 8 }, false).map(x => x.label), ['总名次（净计时）', '性别名次（净计时）'])
  assert.deepEqual(rankMetrics({ rankOverall: 7, rankGender: 8, rankGroup: 9, totalOverall: 100, rankOverallGun: 1 }, true).map(x => x.value), ['第 7 名', '第 8 名', '第 9 名'])
})

test('全部名次和人数必须为空或正整数，名次不得超过人数', async () => {
  const { validateRanks, ROAD_RANK_GROUPS, TRAIL_RANK_GROUPS } = await import('../src/data/resultPresentation.js')
  for (const [field] of ROAD_RANK_GROUPS.flatMap(group => group.fields)) {
    for (const value of ['0', '-1', '1.5', 'abc', '9007199254740992']) assert.notEqual(validateRanks({ [field]: value }, false), '', `${field}: ${value}`)
    assert.equal(validateRanks({ [field]: '1' }, false), '')
    assert.equal(validateRanks({ [field]: '2147483647' }, false), '')
    assert.match(validateRanks({ [field]: '2147483648' }, false), /不能超过 2147483647/)
  }
  for (const [field] of TRAIL_RANK_GROUPS[0].fields) {
    assert.notEqual(validateRanks({ [field]: '0' }, true), '')
    assert.equal(validateRanks({ [field]: '2147483647' }, true), '')
    assert.match(validateRanks({ [field]: '2147483648' }, true), /不能超过 2147483647/)
  }
  for (const [rank, total] of [['rankOverallGun', 'totalOverall'], ['rankOverallNet', 'totalOverall'], ['rankGenderGun', 'totalGender'], ['rankGenderNet', 'totalGender'], ['rankGroup', 'totalGroup']]) {
    assert.match(validateRanks({ [rank]: '11', [total]: '10' }, false), /不能超过/)
    assert.equal(validateRanks({ [rank]: '10', [total]: '10' }, false), '')
  }
  assert.equal(validateRanks({}, false), '')
})
