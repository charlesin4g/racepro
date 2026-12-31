// 多赛事对比纯函数：解析、去重、上限、空值、组别回退与参赛要求原文。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  COMPARE_GROUP_ROWS,
  COMPARE_ROWS,
  MAX_COMPARE_RACES,
  MIN_COMPARE_RACES,
  PENDING_TEXT,
  RACE_LEVEL_GROUP,
  buildCompareColumns,
  buildCompareTable,
  canAddToCompare,
  compareCell,
  compareLimitMessage,
  defaultGroupSelection,
  groupNamesForRace,
  normalizeCompareSelection,
  resolveSelectedGroup,
} from '../src/data/raceCompare.js'
import {
  addCompareRace,
  clearCompare,
  getCompareEntries,
  isInCompare,
  refreshCompareRace,
  removeCompareRace,
  toggleCompareRace,
  __resetCompareForTests,
} from '../src/data/compareStore.js'

const fullRace = {
  id: 'race-a',
  name: '黄山国际登山挑战赛',
  date: '2027-03-21',
  dateEnd: '2027-03-22',
  deadline: '2027-03-01T18:00',
  region: '安徽 · 黄山',
  type: 'trail',
  recommendationStars: 4,
  status: 'open',
  groups: [
    { name: '42K组', actualDistance: '41.7', distance: '42', elevation: '+2413 / -2100', cutoff: '11 小时', startTime: '2027-03-21T06:30', fee: '499', earlyBirdFee: '399', earlyBirdUntil: '2026-12-31', itraPoints: '2', capacity: '500', qualifying: '年龄18周岁以上', description: '须提交体检报告', other: '强制装备：头灯', experience: '' },
    { name: '20K组', distance: '20', elevation: '+800', cutoff: '6 小时', startTime: '08:30', fee: '299', itraPoints: '1', capacity: '300', qualifying: '', description: '', other: '', experience: '' },
  ],
}

test('去重与上限：重复 raceId 只保留一次，最多 4 场并报告溢出', () => {
  assert.equal(MAX_COMPARE_RACES, 4)
  assert.equal(MIN_COMPARE_RACES, 2)
  assert.deepEqual(normalizeCompareSelection(['a', 'a', ' b ', '', null, 'c', 'd', 'e']), {
    ids: ['a', 'b', 'c', 'd'],
    overflow: 1,
    truncated: true,
  })
  assert.deepEqual(normalizeCompareSelection([]), { ids: [], overflow: 0, truncated: false })
  assert.deepEqual(normalizeCompareSelection(null), { ids: [], overflow: 0, truncated: false })
  assert.deepEqual(canAddToCompare(['a', 'b'], 'c'), { allowed: true, reason: 'add' })
  assert.deepEqual(canAddToCompare(['a', 'b'], 'a'), { allowed: true, reason: 'exists' })
  assert.deepEqual(canAddToCompare(['a', 'b', 'c', 'd'], 'e'), { allowed: false, reason: 'limit' })
  assert.deepEqual(canAddToCompare(['a'], ''), { allowed: false, reason: 'missing' })
  assert.match(compareLimitMessage(), /最多同时对比 4 场/)
})

test('组别选择：按名称/代号匹配，未指定取第一组，无组别返回 null', () => {
  assert.deepEqual(groupNamesForRace(fullRace), ['42K组', '20K组'])
  assert.equal(resolveSelectedGroup(fullRace, '20K组').name, '20K组')
  assert.equal(resolveSelectedGroup(fullRace, '不存在').name, '42K组')
  assert.equal(resolveSelectedGroup(fullRace, '').name, '42K组')
  assert.equal(resolveSelectedGroup({ id: 'x', groups: [] }, '42K组'), null)
  assert.equal(resolveSelectedGroup({ id: 'x', groups: [{ code: 'FM', name: '全程马拉松' }] }, 'fm').name, '全程马拉松')
  assert.equal(defaultGroupSelection(fullRace), '42K组')
  assert.equal(defaultGroupSelection(fullRace, ['20K组']), '20K组')
  assert.equal(defaultGroupSelection(fullRace, ['其他']), '42K组')
  assert.equal(defaultGroupSelection({ id: 'x', groups: [] }, ['x']), RACE_LEVEL_GROUP)
})

test('对比表：每场可选不同组别，数值与详情字段一致；空值显示「待公布」而非 0', () => {
  const sparse = { id: 'race-b', name: '数据缺失赛事', date: '', deadline: '', region: '', type: 'marathon', status: 'closed', groups: [] }
  const table = buildCompareTable([{ race: fullRace }, { race: sparse }], { 'race-a': '20K组' })
  assert.equal(table.columns.length, 2)
  assert.equal(table.columns[0].selectedGroupName, '20K组')
  assert.equal(table.columns[1].selectedGroupName, '')
  const rows = Object.fromEntries([...table.raceRows, ...table.groupRows, table.requirementRow].map((row) => [row.key, row.cells.map((cell) => cell.text)]))
  // 赛事信息
  assert.equal(rows.date[0], '2027-03-21 至 2027-03-22')
  assert.equal(rows.date[1], PENDING_TEXT)
  assert.equal(rows.deadline[0], '2027-03-01 18:00')
  assert.equal(rows.deadline[1], PENDING_TEXT)
  assert.equal(rows.region[0], '安徽 · 黄山')
  assert.equal(rows.type[0], '越野')
  assert.equal(rows.type[1], '马拉松')
  assert.equal(rows.recommendation[0], '★★★★')
  assert.equal(rows.recommendation[1], PENDING_TEXT)
  assert.equal(rows.status[0], '报名中')
  assert.equal(rows.status[1], '已截止')
  // 组别维度（race-a 选 20K组）
  assert.equal(rows.distance[0], '20 km')
  assert.equal(rows.elevation[0], '+800 m')
  assert.equal(rows.cutoff[0], '6 小时')
  assert.equal(rows.startTime[0], '08:30')
  assert.equal(rows.fee[0], '299 元')
  assert.equal(rows.itraPoints[0], '1 分')
  assert.equal(rows.capacity[0], '300 人')
  for (const key of ['distance', 'elevation', 'cutoff', 'startTime', 'fee', 'itraPoints', 'capacity']) {
    assert.equal(rows[key][1], PENDING_TEXT, `${key} 空值应显示待公布`)
  }
  // 缺组别回退赛事级
  assert.equal(rows.distance[1], PENDING_TEXT)
  // 参赛要求原文（20K组无原文）
  assert.equal(rows.requirements[0], PENDING_TEXT)
  assert.equal(table.requirementRow.cells[0].pending, true)
  // 表格行标签顺序
  assert.deepEqual(COMPARE_ROWS.map((row) => row.label), ['赛事日期', '报名截止', '地区', '类型', '推荐星级', '状态'])
  assert.deepEqual(COMPARE_GROUP_ROWS.map((row) => row.label), ['距离 / 实际距离', '累计爬升', '关门时长', '起跑时间', '报名费 / 早鸟价', 'ITRA 积分', '名额'])
})

test('参赛要求原样展示 qualifying/description/experience/other，不做资格判断', () => {
  const table = buildCompareTable([{ race: fullRace }], { 'race-a': '42K组' })
  const req = table.requirementRow.cells[0]
  assert.deepEqual(req.list, ['年龄18周岁以上', '须提交体检报告', '强制装备：头灯'])
  assert.equal(req.text, '年龄18周岁以上\n须提交体检报告\n强制装备：头灯')
  assert.equal(req.pending, false)
})

test('距离/爬升/费用文本：单位不同原样或保守解析，空值不显示 0', () => {
  const messy = {
    id: 'm',
    name: 'M',
    groups: [{ name: 'A', distance: '42.195公里', elevation: '爬升 1500 米 / 下降 1400 米', fee: '待定', itraPoints: '候选制', capacity: '少量' }],
  }
  const rows = Object.fromEntries(buildCompareTable([{ race: messy }], {}).groupRows.map((row) => [row.key, row.cells[0].text]))
  assert.equal(rows.distance, '42.195公里')
  assert.equal(rows.elevation, '+1500 / -1400 m')
  assert.match(rows.fee, /待定/)
  assert.equal(rows.itraPoints, '候选制')
  assert.equal(rows.capacity, '少量')
  // 组别没有任何数值时回退赛事级
  const raceLevel = { id: 'r', name: 'R', distance: '42 / 21', elevation: '+500', groups: [] }
  const fallback = Object.fromEntries(buildCompareTable([{ race: raceLevel }], {}).groupRows.map((row) => [row.key, row.cells[0].text]))
  assert.equal(fallback.distance, '42 / 21 km')
  assert.equal(fallback.elevation, '+500 m')
  assert.equal(compareCell(0), '0', '数值 0 不当作空值')
  assert.equal(compareCell(''), PENDING_TEXT)
  assert.equal(compareCell(null), PENDING_TEXT)
  assert.equal(compareCell(undefined), PENDING_TEXT)
  assert.equal(compareCell(['a', 'b']), 'a\nb')
  assert.equal(compareCell([]), PENDING_TEXT)
  // 未公开字段（utmbPoints 等）不进入对比行
  const extra = { id: 'u', name: 'U', groups: [{ name: 'A', utmbPoints: '4', distance: '50' }] }
  const serialized = JSON.stringify(buildCompareTable([{ race: extra }], {}).groupRows)
  assert.doesNotMatch(serialized, /utmbPoints|UTMB/)
})

test('缺失字段回退赛事级：起跑时间、报名费与名额（form.fee / form.capacity）', () => {
  const noGroups = {
    id: 'r1', name: 'R1', date: '2027-06-01', startTime: '07:00',
    form: { fee: '380 元', capacity: '1200' }, groups: [],
  }
  const rows = Object.fromEntries(buildCompareTable([{ race: noGroups }], {}).groupRows.map((row) => [row.key, row.cells[0].text]))
  assert.equal(rows.startTime, '07:00')
  assert.equal(rows.fee, '380 元')
  assert.equal(rows.capacity, '1200 人')
  // 有组别但组别缺字段时同样回退赛事级
  const withGroup = { ...noGroups, groups: [{ name: 'A组', distance: '42', startTime: '08:00' }] }
  const groupRows = Object.fromEntries(buildCompareTable([{ race: withGroup }], {}).groupRows.map((row) => [row.key, row.cells[0].text]))
  assert.equal(groupRows.startTime, '08:00')
  assert.equal(groupRows.fee, '380 元')
  assert.equal(groupRows.capacity, '1200 人')
})

test('显式选择赛事级：不选组别时不显示组别维度，回退赛事级数据', () => {
  const table = buildCompareTable([{ race: fullRace }], { 'race-a': RACE_LEVEL_GROUP })
  assert.equal(table.columns[0].selectedGroupName, '')
  const rows = Object.fromEntries(table.groupRows.map((row) => [row.key, row.cells[0].text]))
  assert.equal(rows.distance, PENDING_TEXT)
  assert.equal(rows.itraPoints, PENDING_TEXT)
  const explicit = buildCompareColumns([{ race: fullRace }], { 'race-a': RACE_LEVEL_GROUP })
  assert.equal(explicit[0].explicitGroup, true)
})

test('对比选择 store：加入/移除/清空、上限 4、重复加入不重复计数、刷新赛事数据', () => {
  __resetCompareForTests()
  const race = (id, name) => ({ id, name, date: '2027-05-01', groups: [] })
  assert.deepEqual(addCompareRace(race('a', 'A')), { ok: true, reason: 'add' })
  assert.deepEqual(addCompareRace(race('a', 'A')), { ok: true, reason: 'exists' })
  assert.equal(getCompareEntries().length, 1)
  assert.equal(addCompareRace(race('b', 'B')).ok, true)
  assert.equal(addCompareRace(race('c', 'C')).ok, true)
  assert.equal(addCompareRace(race('d', 'D')).ok, true)
  const limit = addCompareRace(race('e', 'E'))
  assert.equal(limit.ok, false)
  assert.equal(limit.reason, 'limit')
  assert.equal(getCompareEntries().length, 4)
  assert.equal(isInCompare('a'), true)
  assert.equal(removeCompareRace('b'), true)
  assert.equal(removeCompareRace('b'), false)
  assert.equal(addCompareRace(race('e', 'E')).ok, true)
  // toggle：已选 → 移除；未选 → 加入
  assert.deepEqual(toggleCompareRace(race('a', 'A')), { ok: true, reason: 'removed' })
  assert.deepEqual(toggleCompareRace(race('a', 'A')), { ok: true, reason: 'add' })
  assert.equal(addCompareRace('').ok, false)
  // 再次加入携带更新后的赛事数据
  const updated = { id: 'a', name: 'A 最新', date: '2027-05-02', groups: [] }
  refreshCompareRace(updated)
  assert.equal(getCompareEntries().find((entry) => entry.raceId === 'a').race.name, 'A 最新')
  clearCompare()
  assert.equal(getCompareEntries().length, 0)
})
