import test from 'node:test'
import assert from 'node:assert/strict'
import { uniformPointsFromDescription, normalizeUniformGroupSchedule, cleanGroupDescription, applyLegacyGroupMigration, cleanPoints } from './ai-import.mjs'
import { buildMigrationPlan, optionValue } from '../scripts/migrate-legacy-group-itra.mjs'

test('uniform ITRA/UTMB points backfill only unambiguous single values and recognize ITRA积分', () => {
  assert.deepEqual(uniformPointsFromDescription('ITRA积分2分'), { itraPoints: '2', utmbPoints: '' })
  assert.deepEqual(uniformPointsFromDescription('ITRA拟1分'), { itraPoints: '1', utmbPoints: '' })
  assert.deepEqual(uniformPointsFromDescription('ITRA积分1分，UTMB积分3分'), { itraPoints: '1', utmbPoints: '3' })
  assert.deepEqual(uniformPointsFromDescription('ITRA 2分，UTMB 3分'), { itraPoints: '2', utmbPoints: '3' })
  assert.deepEqual(uniformPointsFromDescription('ITRA 1-2分'), { itraPoints: '', utmbPoints: '' })
  assert.deepEqual(uniformPointsFromDescription('ITRA 1分-2分'), { itraPoints: '', utmbPoints: '' })
  assert.deepEqual(uniformPointsFromDescription('ITRA拟1分，ITRA拟2分'), { itraPoints: '', utmbPoints: '' })
  assert.deepEqual(uniformPointsFromDescription('ITRA积分待定'), { itraPoints: '', utmbPoints: '' })
})

test('mixed group descriptions and legacy itra resolve per group without cross-filling', () => {
  const form = {
    description: '2027西施壁湖越野挑战赛',
    groups: [
      { name: '42K', itraPoints: '', itra: '2', description: '42K双峰连穿组：比赛时间2027年3月21日6:30-17:30（11小时），实际距离41.7km，累计爬升2413米，ITRA积分2分' },
      { name: '35K', itraPoints: '', description: '35K近月追风组：比赛时间2027年3月21日7:30-17:00（9.5小时），实际距离33km，累计爬升1979米，ITRA积分2分' },
      { name: '20K', itraPoints: '', description: '20K梦回西施组：比赛时间2027年3月21日8:30-14:30（6小时），实际距离18.7km，累计爬升761米，ITRA积分1分' },
    ],
  }
  const normalized = normalizeUniformGroupSchedule(form)
  assert.deepEqual(normalized.groups.map(g => g.itraPoints), ['2', '2', '1'])
  assert.equal(normalized.groups[2].cutoff, undefined, 'unverified 20K cutoff must not be invented')
  assert.equal(normalized.groups[2].startTime, undefined)
})

test('uniform points backfill still applies when groups have no per-group points', () => {
  const form = {
    description: 'ITRA积分2分',
    groups: [{ name: 'A', itraPoints: '' }, { name: 'B', itraPoints: '' }],
  }
  assert.deepEqual(normalizeUniformGroupSchedule(form).groups.map(g => g.itraPoints), ['2', '2'])
  const partial = {
    description: 'ITRA积分1分',
    groups: [{ name: 'A', itraPoints: '2' }, { name: 'B', itraPoints: '' }],
  }
  assert.deepEqual(normalizeUniformGroupSchedule(partial).groups.map(g => g.itraPoints), ['2', ''])
})

test('group description cleanup removes duplicated structured details but keeps real requirements', () => {
  assert.equal(cleanGroupDescription(
    '42K双峰连穿组：比赛时间2027年3月21日6:30-17:30（11小时），实际距离41.7km，累计爬升2413米，ITRA积分2分',
  ), '')
  const mixed = cleanGroupDescription(
    '42K双峰连穿组：比赛时间2027年3月21日6:30-17:30（11小时），实际距离41.7km，累计爬升2413米，ITRA积分2分；强制携带冲锋衣、头灯与急救毯\n须有30公里以上越野完赛经历',
  )
  assert.match(mixed, /强制携带冲锋衣/)
  assert.match(mixed, /头灯与急救毯/)
  assert.match(mixed, /须有30公里以上越野完赛经历/)
  assert.ok(!/比赛时间|实际距离|累计爬升|ITRA|41\.7km|2413米/.test(mixed))
  assert.equal(cleanGroupDescription('42K双峰连穿组：比赛时间2027年3月21日6:30-17:30（11小时），实际距离41.7km，累计爬升2413米，ITRA积分2分。请于各打卡点关门时间前通过'), '请于各打卡点关门时间前通过')
  // 叙述句中的「距离 30km」不是字段摘要，不能被删除；明确的「距离：30km」摘要仍清理。
  const narrative = cleanGroupDescription('距离 30km 处设补给站，须全程结伴')
  assert.match(narrative, /距离 30km 处设补给站/)
  assert.match(narrative, /须全程结伴/)
  const distanceSummary = cleanGroupDescription('42K组：须全程结伴；距离：30km')
  assert.ok(!/距离|30km/.test(distanceSummary))
  assert.match(distanceSummary, /须全程结伴/)
})

test('applyLegacyGroupMigration is idempotent and does not overwrite itraPoints', () => {
  const form = {
    name: '赛事',
    groups: [
      {
        name: '42K', distance: '41.7', itra: '2', itraPoints: '',
        requirements: { itra: '2', description: '42K双峰连穿组：比赛时间2027年3月21日6:30-17:30（11小时），实际距离41.7km，累计爬升2413米，ITRA积分2分' },
      },
      {
        name: '35K', distance: '33', itra: '2', itraPoints: '3',
        requirements: { itra: '2', description: '强制携带冲锋衣和头灯' },
      },
    ],
  }
  const first = applyLegacyGroupMigration(form)
  assert.equal(first.groups[0].itraPoints, '2')
  assert.equal(first.groups[0].itra, undefined)
  assert.equal(first.groups[0].description, undefined)
  assert.equal(first.groups[1].itraPoints, '3')
  assert.equal(first.groups[1].description, '强制携带冲锋衣和头灯')
  assert.equal(first.groups[0].requirements, undefined)
  assert.deepEqual(first.groups[1].requirements, { description: '强制携带冲锋衣和头灯' })
  assert.deepEqual(applyLegacyGroupMigration(first), first, 'second pass must be a no-op')
  assert.equal(cleanPoints('2'), '2')
  assert.equal(cleanPoints('ITRA 2分'), '')
})

test('dry-run migration plan reports three groups of the target race without writing', () => {
  const race = {
    form: { groups: [
      { name: '42K双峰连穿组', code: '42K', itraPoints: '', requirements: { itra: '2', description: '42K双峰连穿组：比赛时间2027年3月21日6:30-17:30（11小时），实际距离41.7km，累计爬升2413米，ITRA积分2分' } },
      { name: '35K近月追风组', code: '35K', itraPoints: '', requirements: { itra: '2', description: '35K近月追风组：比赛时间2027年3月21日7:30-17:00（9.5小时），实际距离33km，累计爬升1979米，ITRA积分2分' } },
      { name: '20K梦回西施组', code: '20K', itraPoints: '', requirements: { itra: '1', description: '20K梦回西施组：比赛时间2027年3月21日8:30-14:30（6小时），实际距离18.7km，累计爬升761米，ITRA积分1分' } },
    ] },
  }
  const plan = buildMigrationPlan(race.form?.groups || race.groups)
  assert.deepEqual(plan.map(g => g.itraPoints), ['2', '2', '1'])
  assert.deepEqual(plan.map(g => g.description), ['', '', ''])
  const applied = applyLegacyGroupMigration({ groups: plan.map(g => ({
    name: g.name, code: g.code, itraPoints: g.itraPoints,
    requirements: { description: g.description },
  })) })
  assert.deepEqual(buildMigrationPlan(applied).every(g => g.changes.length === 0), true)
})

test('migrate-legacy-group-itra CLI 参数解析不会把其余参数误当 env 文件路径', () => {
  assert.equal(optionValue(['--race-id', 'abc'], '--race-id'), 'abc')
  assert.equal(optionValue(['--race-id', '--env-file', '/tmp/.env'], '--race-id'), undefined)
  assert.equal(optionValue(['--env-file', '/tmp/.env'], '--env-file'), '/tmp/.env')
  assert.equal(optionValue(['--race-id'], '--race-id'), undefined)
  assert.equal(optionValue([], '--env-file'), undefined)
})
