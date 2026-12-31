import test from 'node:test'
import assert from 'node:assert/strict'
import { hasSourceConflict, mergeScrapedForm, observedFields, raceIdentityKey, generateGroupCode, carryGroupCodes, assignGroupCodes, planGroupCodes, isLegacyGroupCode, marathonCode, isReplaceableGroupCode, uniformFeeFromDescription, normalizeUniformGroupFees, uniformScheduleFromDescription, normalizeUniformGroupSchedule, uniformPointsFromDescription } from './ai-import.mjs'

test('race identity is stable for a race year and location but distinguishes other editions', () => {
  const first = { name: '城市越野 2027', date: '2027-03-01', location: '杭州' }
  assert.notEqual(raceIdentityKey(first), raceIdentityKey({ ...first, date: '2027-03-02' }))
  assert.notEqual(raceIdentityKey(first), raceIdentityKey({ ...first, date: '2028-03-01' }))
  assert.notEqual(raceIdentityKey(first), raceIdentityKey({ ...first, location: '宁波' }))
  assert.equal(raceIdentityKey({ name: first.name, date: first.date }), null)
})

test('nonempty scrape values replace existing values, while blank values preserve them', () => {
  const result = mergeScrapedForm({ name: '旧名称', organizer: '旧主办方', note: '人工备注', groups: [
    { name: '50K', fee: '300', qualifying: '有经验' },
  ] }, { name: '新名称', organizer: '', note: '', groups: [
    { name: '50K', fee: '350', qualifying: '' },
  ] })
  assert.equal(result.name, '新名称')
  assert.equal(result.organizer, '旧主办方')
  assert.equal(result.note, '人工备注')
  assert.deepEqual(result.groups, [{ name: '50K', fee: '350', qualifying: '有经验' }])
})

test('scraped group codes are readable, unique and preserve explicit values', () => {
  assert.equal(generateGroupCode({ name: '22公里组' }), '22K')
  assert.equal(generateGroupCode({ name: '22K组' }), '22K')
  assert.equal(generateGroupCode({ name: '10公里精英赛' }), '10K')
  assert.equal(generateGroupCode({ name: '家庭跑（约3.5公里）' }), '3.5K')
  assert.equal(generateGroupCode({ name: '半程马拉松' }), '半马')
  assert.equal(generateGroupCode({ name: '半程馬拉松' }), '半马')
  assert.equal(generateGroupCode({ name: '半马' }), '半马')
  assert.equal(generateGroupCode({ name: '半馬' }), '半马')
  assert.equal(generateGroupCode({ name: '半程马拉松（21.0975公里）' }), '半马')
  assert.equal(generateGroupCode({ name: '全程马拉松' }), '全马')
  assert.equal(generateGroupCode({ name: '全程馬拉松' }), '全马')
  assert.equal(generateGroupCode({ name: '全马' }), '全马')
  assert.equal(generateGroupCode({ name: '馬拉松' }), '全马')
  assert.equal(generateGroupCode({ name: '马拉松（42.195公里）' }), '全马')
  assert.equal(generateGroupCode({ name: '欢乐跑' }), '')
  assert.equal(generateGroupCode({ name: '欢乐跑', distance: '5' }), '5K')
  assert.equal(generateGroupCode({ name: '组别', code: 'CUSTOM-1' }, ['CUSTOM-1']), 'CUSTOM-1')
  assert.equal(generateGroupCode({ name: '22K组' }, ['22k']), '22K-2')
  assert.equal(generateGroupCode({ name: '10K', code: '' }, ['10K', '10K-2']), '10K-3')
  assert.deepEqual(assignGroupCodes([
    { name: '马拉松' }, { name: '全程马拉松' }, { name: '半程马拉松' }, { name: '半马' },
  ], [], true), ['全马', '全马-2', '半马', '半马-2'])
})

test('group code assignment avoids collisions and preserves legacy identity', () => {
  const groups = [
    { name: '22公里组' }, { name: '22K组' }, { name: '10公里精英赛' },
    { name: '家庭跑（约3.5公里）' }, { name: '半程马拉松' }, { name: '欢乐跑', code: '全马' },
    { name: '自定义' },
  ]
  assert.deepEqual(assignGroupCodes(groups, [], true),
    ['22K', '22K-2', '10K', '3.5K', '半马', '全马', 'group-7'])
  assert.deepEqual(assignGroupCodes(groups, [], false),
    ['group-1', 'group-2', 'group-3', 'group-4', 'group-5', '全马', 'group-7'])
  const existing = [
    { name: '22公里组', code: '22K' }, { name: '半程马拉松', code: '半马' },
  ]
  assert.deepEqual(assignGroupCodes([
    { name: '22公里组' }, { name: '半程马拉松' }, { name: '22K组' },
  ], existing, true), ['22K', '半马', '22K-2'])
})

test('re-import carries group codes by name, or by index for a renamed group only', () => {
  const current = [{ name: 'A', code: '10K' }, { name: 'B', code: '半马' }]
  assert.deepEqual(carryGroupCodes(current, [{ name: 'B' }, { name: 'A' }]), ['半马', '10K'])
  assert.deepEqual(carryGroupCodes(current, [{ name: '新名称' }, { name: 'B' }]), ['10K', '半马'])
  assert.deepEqual(carryGroupCodes(current, [{ name: '新组' }, ...current]), ['', '10K', '半马'])
  assert.deepEqual(carryGroupCodes(current, [{ name: '新组' }, { name: 'B' }]), ['10K', '半马'])
  assert.deepEqual(carryGroupCodes(current, [{ name: 'B' }, { name: '新组' }]), ['半马', ''])
  assert.deepEqual(carryGroupCodes(current, [{ name: 'A', code: 'CUSTOM' }, { name: 'B' }]), ['CUSTOM', '半马'])
})

test('legacy group-N codes are upgraded to readable codes while keeping row identity', () => {
  assert.equal(isLegacyGroupCode('group-1'), true)
  assert.equal(isLegacyGroupCode('GROUP-12'), true)
  assert.equal(isLegacyGroupCode('CUSTOM'), false)
  assert.equal(marathonCode('马拉松（42.195公里）'), '全马')
  assert.equal(marathonCode('路跑组'), '')
  assert.equal(isReplaceableGroupCode({ name: '马拉松' }, '42.195K'), true)
  assert.equal(isReplaceableGroupCode({ name: '马拉松' }, 'CUSTOM'), false)
  assert.equal(isReplaceableGroupCode({ name: '路跑组' }, '10K'), false)
  assert.deepEqual(carryGroupCodes([{ name: '10K精英赛', code: 'group-1' }], [{ name: '10K精英赛' }]), [''])
  assert.deepEqual(carryGroupCodes([
    { name: '马拉松', code: '42.195K' }, { name: '半程马拉松', code: '21.0975K' },
    { name: '路跑组', code: '10K' }, { name: '特色组', code: 'CUSTOM' },
  ], [{ name: '马拉松' }, { name: '半程马拉松' }, { name: '路跑组' }, { name: '特色组' }]),
  ['', '', '10K', 'CUSTOM'])
  assert.deepEqual(planGroupCodes([{ name: '10K精英赛' }], [{ name: '10K精英赛', code: 'group-1' }], true),
    [{ code: '10K', existingIndex: 0 }])
  assert.deepEqual(planGroupCodes([{ name: '马拉松' }], [{ name: '马拉松', code: '42.195K' }], true),
    [{ code: '全马', existingIndex: 0 }])
  assert.deepEqual(planGroupCodes([{ name: '半程马拉松（21.0975公里）' }], [
    { name: '半程马拉松（21.0975公里）', code: '21.0975K' },
  ], true), [{ code: '半马', existingIndex: 0 }])
  assert.deepEqual(planGroupCodes([{ name: '10K精英赛' }, { name: '自定义' }], [
    { name: '10K精英赛', code: 'group-1' }, { name: '自定义', code: 'CUSTOM' },
  ], true), [{ code: '10K', existingIndex: 0 }, { code: 'CUSTOM', existingIndex: 1 }])
  assert.deepEqual(planGroupCodes([{ name: '50K' }, { name: '100K' }], [
    { name: '50K', code: 'group-1' }, { name: '100K', code: 'group-2' },
  ], false), [{ code: 'group-1', existingIndex: 0 }, { code: 'group-2', existingIndex: 1 }])
})

test('uniform fee from description or race level backfills only empty group fees', () => {
  assert.equal(uniformFeeFromDescription('先报先得、额满即止，报名费268元；名额有限'), '268')
  assert.equal(uniformFeeFromDescription('组别费用分别为198元起', 2), '')
  assert.equal(uniformFeeFromDescription('报名费100元、报名费120元', 2), '')
  assert.equal(uniformFeeFromDescription('报名费268元', 2), '')
  assert.equal(uniformFeeFromDescription('各组报名费均为100元', 2), '100')
  // 押金、摆渡车等非报名「费用」不能被当作报名费（单组场景同样要求报名/参赛语境）。
  assert.equal(uniformFeeFromDescription('芯片押金费用 100 元，完赛退还', 1), '')
  assert.equal(uniformFeeFromDescription('摆渡车费用（往返）30 元', 1), '')
  assert.equal(uniformFeeFromDescription('费用 100 元', 1), '')

  const single = { fee: '268', description: '报名费268元', groups: [{ name: '22公里组', fee: '' }] }
  assert.deepEqual(normalizeUniformGroupFees(single).groups.map(g => g.fee), ['268'])
  const two = { fee: '100', groups: [{ name: 'A', fee: '' }, { name: 'B', fee: '' }] }
  assert.deepEqual(normalizeUniformGroupFees(two).groups.map(g => g.fee), ['100', '100'])
  const partial = { groups: [{ name: 'A', fee: '100' }, { name: 'B', fee: '' }] }
  assert.deepEqual(normalizeUniformGroupFees(partial).groups.map(g => g.fee), ['100', ''])
  const partialDesc = { description: '芯片押金费用 100 元，完赛退还', groups: [{ name: '22K', fee: '' }] }
  assert.deepEqual(normalizeUniformGroupFees(partialDesc).groups.map(g => g.fee), [''])
  const mixed = { fee: '100', groups: [{ name: 'A', fee: '80' }, { name: 'B', fee: '' }] }
  assert.deepEqual(normalizeUniformGroupFees(mixed).groups.map(g => g.fee), ['80', ''])
  const conflicting = { fee: '300', description: '报名费268元', groups: [{ name: 'A', fee: '' }] }
  assert.deepEqual(normalizeUniformGroupFees(conflicting).groups.map(g => g.fee), [''])
  const descOnly = { description: '报名费268元', groups: [{ name: 'A', fee: '' }] }
  assert.deepEqual(normalizeUniformGroupFees(descOnly).groups.map(g => g.fee), ['268'])
  const explicit = { fee: '268', description: '报名费268元', groups: [{ name: 'A', fee: '300' }] }
  assert.deepEqual(normalizeUniformGroupFees(explicit).groups.map(g => g.fee), ['300'])
})

test('uniform schedule from description backfills only empty group fields', () => {
  assert.deepEqual(uniformScheduleFromDescription(
    '· 设22公里组，实际距离21.37公里，累计爬升1233米，ITRA拟1分，9:00发枪，15:00关门（6小时）。',
  ), { startTime: '09:00', cutoff: '6', elevation: '1233' })
  assert.deepEqual(uniformScheduleFromDescription('2027重庆铜梁马拉松于2月28日8:00在龙城天街南广场起跑'),
    { startTime: '08:00', cutoff: '', elevation: '' })
  assert.deepEqual(uniformScheduleFromDescription('9:00发枪，15:00关门'),
    { startTime: '09:00', cutoff: '6', elevation: '' })
  assert.deepEqual(uniformScheduleFromDescription('分波次起跑'), { startTime: '', cutoff: '', elevation: '' })
  assert.deepEqual(uniformScheduleFromDescription('1月16日 4公里健跑，1月17日 马拉松'),
    { startTime: '', cutoff: '', elevation: '' })
  assert.deepEqual(uniformScheduleFromDescription('9:00发枪，10:30发枪，15:00关门（6小时）'),
    { startTime: '', cutoff: '6', elevation: '' })
  // 括号内的任意时长与非起跑语境的时刻不提取。
  assert.deepEqual(uniformScheduleFromDescription('领物摆渡（2小时），9:00在起点集结'),
    { startTime: '', cutoff: '', elevation: '' })
  const awards = {
    description: '完赛颁奖（3小时）',
    groups: [{ name: 'A', cutoff: '' }],
  }
  assert.equal(normalizeUniformGroupSchedule(awards).groups[0].cutoff, '')

  const detailed = {
    description: '累计爬升1233米，9:00发枪，15:00关门（6小时）',
    groups: [{ name: '22公里组', startTime: '', cutoff: '', elevation: '' }],
  }
  assert.deepEqual(normalizeUniformGroupSchedule(detailed).groups[0],
    { name: '22公里组', startTime: '09:00', cutoff: '6 小时', elevation: '1233' })
  const twoGroups = {
    description: '2月28日8:00在龙城天街南广场起跑',
    groups: [{ name: 'A', startTime: '', cutoff: '', elevation: '' }, { name: 'B', startTime: '', cutoff: '', elevation: '' }],
  }
  assert.deepEqual(normalizeUniformGroupSchedule(twoGroups).groups.map(g => g.startTime), ['08:00', '08:00'])
  const filled = {
    description: '累计爬升1233米，9:00发枪，15:00关门（6小时）',
    groups: [{ name: 'A', startTime: '', cutoff: '5 小时', elevation: '800' }],
  }
  assert.deepEqual(normalizeUniformGroupSchedule(filled).groups[0],
    { name: 'A', startTime: '09:00', cutoff: '5 小时', elevation: '800' })
  const guess = {
    description: '分波次起跑',
    groups: [{ name: 'A', startTime: '', cutoff: '', elevation: '' }],
  }
  assert.deepEqual(normalizeUniformGroupSchedule(guess).groups[0],
    { name: 'A', startTime: '', cutoff: '', elevation: '' })
})

test('uniform ITRA/UTMB points backfill only unambiguous single values', () => {
  assert.deepEqual(uniformPointsFromDescription('ITRA拟1分'), { itraPoints: '1', utmbPoints: '' })
  assert.deepEqual(uniformPointsFromDescription('ITRA 2分，UTMB 3分'), { itraPoints: '2', utmbPoints: '3' })
  assert.deepEqual(uniformPointsFromDescription('ITRA 1-2分'), { itraPoints: '', utmbPoints: '' })
  assert.deepEqual(uniformPointsFromDescription('ITRA 1分-2分'), { itraPoints: '', utmbPoints: '' })
  assert.deepEqual(uniformPointsFromDescription('ITRA拟1分，ITRA拟2分'), { itraPoints: '', utmbPoints: '' })
  assert.deepEqual(uniformPointsFromDescription('ITRA积分待定'), { itraPoints: '', utmbPoints: '' })

  const provisional = {
    description: '累计爬升1233米，ITRA拟1分，9:00发枪，15:00关门（6小时）',
    groups: [{ name: '22公里组', startTime: '', cutoff: '', elevation: '', itraPoints: '' }],
  }
  assert.deepEqual(normalizeUniformGroupSchedule(provisional).groups[0],
    { name: '22公里组', startTime: '09:00', cutoff: '6 小时', elevation: '1233', itraPoints: '1' })
  const existing = {
    description: 'ITRA拟1分',
    groups: [{ name: 'A', itraPoints: '2' }, { name: 'B', itraPoints: '' }],
  }
  assert.deepEqual(normalizeUniformGroupSchedule(existing).groups.map(g => g.itraPoints), ['2', ''])
  const filledSchedule = {
    description: 'ITRA拟1分',
    groups: [{ name: 'A', startTime: '09:00', cutoff: '6 小时', elevation: '1233', itraPoints: '' }],
  }
  assert.equal(normalizeUniformGroupSchedule(filledSchedule).groups[0].itraPoints, '1')
  const ambiguous = {
    description: 'ITRA 1-2分，UTMB拟3分',
    groups: [{ name: 'A', itraPoints: '', utmbPoints: '' }],
  }
  assert.deepEqual(normalizeUniformGroupSchedule(ambiguous).groups[0],
    { name: 'A', itraPoints: '', utmbPoints: '3' })
})

test('source conflicts compare determinable values and respect an explicit resolution', () => {
  const evidence = [
    { field_name: 'deadline', source_name: '政府官网', observed_value: '2027-01-21', accepted: true },
    { field_name: 'deadline', source_name: '最酷', observed_value: '2027-02-21', accepted: false },
    { field_name: 'organizer', source_name: '政府官网', observed_value: '', accepted: false },
  ]
  assert.equal(hasSourceConflict(evidence, 'deadline', '2027-01-21', '政府官网'), false)
  assert.equal(hasSourceConflict(evidence, 'deadline', '2027-02-21', '最酷'), true)
  assert.equal(hasSourceConflict(evidence, 'organizer', '协会', '另一来源'), false)
  assert.equal(observedFields({ name: 'race', note: '', groups: [{ name: '50K', fee: '' }] })['groups.0.fee'], '')
})
