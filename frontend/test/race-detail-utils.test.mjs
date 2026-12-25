import test from 'node:test'
import assert from 'node:assert/strict'
import { groupDistance, badgeItraPoints, requirementText } from '../src/pages/race-detail-utils.mjs'

const raceGroups = [
  {
    name: '42K双峰连穿组', distance: '41.7', elevation: '+2413', cutoff: '11 小时',
    startTime: '2027-03-21T06:30', itraPoints: '', itra: '2',
    description: '42K双峰连穿组：比赛时间2027年3月21日6:30-17:30（11小时），实际距离41.7km，累计爬升2413米，ITRA积分2分',
    qualifying: '', experience: '', other: '',
  },
  {
    name: '35K近月追风组', distance: '33', elevation: '+1979', cutoff: '9.5 小时',
    startTime: '2027-03-21T07:30', itraPoints: '', itra: '2',
    description: '35K近月追风组：比赛时间2027年3月21日7:30-17:00（9.5小时），实际距离33km，累计爬升1979米，ITRA积分2分',
    qualifying: '', experience: '', other: '',
  },
  {
    name: '20K梦回西施组', distance: '18.7', elevation: '+761', cutoff: '',
    startTime: '2027-03-21T08:30', itraPoints: '', itra: '1',
    description: '20K梦回西施组：比赛时间2027年3月21日8:30-14:30（6小时），实际距离18.7km，累计爬升761米，ITRA积分1分',
    qualifying: '', experience: '', other: '',
  },
]

test('ITRA badge prefers itraPoints, falls back to legacy requirements.itra and unique description text', () => {
  assert.deepEqual(raceGroups.map(badgeItraPoints), ['2', '2', '1'])
  assert.equal(badgeItraPoints({ itraPoints: '3', itra: '1' }), '3')
  assert.equal(badgeItraPoints({ itraPoints: '', itra: '' }), '')
  assert.equal(badgeItraPoints({ itraPoints: '', itra: '', description: 'ITRA积分2分' }), '2')
  assert.equal(badgeItraPoints({ itraPoints: '', itra: '', description: 'ITRA积分2分，ITRA积分3分' }), '')
  assert.equal(badgeItraPoints({ itraPoints: '0', itra: '2' }), '0')
})

test('distance prefers actualDistance and falls back to group or race distance', () => {
  assert.equal(groupDistance({ actualDistance: '41.7', distance: '42' }, '42 / 33'), '41.7')
  assert.equal(groupDistance({ distance: '33' }, '42 / 33'), '33')
  assert.equal(groupDistance({}, '42 / 33'), '42 / 33')
})

test('duplicate schedule, distance, elevation and points text is stripped from requirements', () => {
  for (const group of raceGroups) {
    const text = requirementText(group)
    assert.equal(text, '详见主办方公告', `${group.name}: ${text}`)
    for (const token of ['比赛时间', '实际距离', '累计爬升', 'ITRA', 'km', '小时']) {
      assert.ok(!text.includes(token), `${group.name} should not include ${token}: ${text}`)
    }
  }
})

test('real qualification requirements survive alongside duplicate detail cleanup', () => {
  const group = {
    ...raceGroups[0],
    qualifying: '年龄18周岁以上，提交近一年体检报告',
    experience: '须有30公里以上越野完赛经历',
    description: '42K双峰连穿组：比赛时间2027年3月21日6:30-17:30（11小时），实际距离41.7km，累计爬升2413米，ITRA积分2分；强制携带冲锋衣/头灯与急救毯',
    other: '赛道部分路段夜间封闭，须服从关门指引',
  }
  const text = requirementText(group)
  assert.match(text, /年龄18周岁以上/)
  assert.match(text, /提交近一年体检报告/)
  assert.match(text, /须有30公里以上越野完赛经历/)
  assert.match(text, /强制携带冲锋衣/)
  assert.match(text, /头灯与急救毯/)
  assert.match(text, /赛道部分路段夜间封闭/)
  assert.match(text, /须服从关门指引/)
  assert.ok(!/比赛时间|实际距离|累计爬升|ITRA|41\.7km|2413米/.test(text))
})

test('narrative requirement mentioning a non-duplicate cutoff is preserved', () => {
  const group = {
    ...raceGroups[2],
    cutoff: '6 小时',
    description: '20K梦回西施组：比赛时间2027年3月21日8:30-14:30（6小时），实际距离18.7km，累计爬升761米，ITRA积分1分。请于各打卡点关门时间前通过，超时须退赛',
  }
  const text = requirementText(group)
  assert.match(text, /请于各打卡点关门时间前通过/)
  assert.match(text, /超时须退赛/)
  assert.ok(!/比赛时间|实际距离|累计爬升|ITRA/.test(text))
})
