import test from 'node:test'
import assert from 'node:assert/strict'
import { publicRecord, fallbackItraPoints } from './public-store.mjs'

const row = (groups) => ({
  name: '测试赛事', race_type: 'trail', status: 'open', event_date: '2028-05-01',
  organizations: {}, tags: [], groups,
  created_at: new Date('2028-01-01T00:00:00Z'), updated_at: new Date('2028-01-01T00:00:00Z'),
})

test('公共查询在保留 editor_options.itraPoints 的同时回退旧 requirements.itra', () => {
  // 公共查询选中 g.editor_options->'itraPoints' 作为 itraPoints，但不选中完整 options。
  const record = publicRecord(row([{
    code: 'A', name: '42K', actualDistance: '41.7',
    itraPoints: '2', requirements: { itra: '3', description: '强制携带头灯' },
  }, {
    code: 'B', name: '35K', itraPoints: null,
    requirements: { itra: '1', description: '' },
  }]), {})
  const [a, b] = JSON.parse(record.payload).groups
  assert.equal(a.itraPoints, '2', '新字段必须优先于旧 requirements.itra')
  assert.equal(a.actualDistance, '41.7')
  assert.equal(a.description, '强制携带头灯')
  assert.equal('teamFee' in a, false, '公共接口不应泄露完整 editor_options')
  assert.equal(b.itraPoints, '1', '新字段为空时回退旧 requirements.itra')
})

test('管理员查询优先使用 options.itraPoints 并兼容旧 itra 与公共字段', () => {
  const record = publicRecord(row([{
    code: 'A', name: '42K', options: { itraPoints: '4', teamFee: '0', utmbPoints: '3' },
    itraPoints: '2', requirements: { itra: '3' },
  }, {
    code: 'B', name: '35K', options: { teamFee: '0' }, itraPoints: null,
    requirements: { itra: '1' },
  }]), {})
  const [a, b] = JSON.parse(record.payload).groups
  assert.equal(a.itraPoints, '4')
  assert.equal(a.teamFee, '0')
  assert.equal(a.utmbPoints, '3')
  assert.equal(b.itraPoints, '1')
  assert.equal(fallbackItraPoints({ itraPoints: '5' }, { itra: '2' }, '3'), '5')
})
