import test from 'node:test'
import assert from 'node:assert/strict'
import { hasSourceConflict, mergeScrapedForm, observedFields, raceIdentityKey } from './ai-import.mjs'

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
