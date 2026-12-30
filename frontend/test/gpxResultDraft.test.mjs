import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyResultForm, updateResult } from '../src/data/results.js'
import { creationPayload, dirtyPayload, mergeConflict, backfillMessage } from '../src/data/resultDraft.js'

test('automatic creation filters invalid drafts but keeps valid values', () => {
  const form = { ...emptyResultForm(), raceId: '1', raceName: '赛事', eventDate: '2026-01-01', raceType: 'trail', netDistanceKm: '0', elevationGainM: '50100', elevationLossM: '100', rankGroup: '-1', notes: '备注', gunTime: '1:20:00' }
  const payload = creationPayload(form, 'trail', {})
  assert.equal(payload.elevationLossM, 100)
  assert.equal('notes' in payload, false)
  assert.equal(payload.gunTime, '1:20:00')
  assert.equal('netDistanceKm' in payload, false)
  assert.equal('elevationGainM' in payload, false)
  assert.equal('rankGroup' in payload, false)
})

test('saving sends only dirty fields and version, never notes or track metadata', () => {
  const form = { ...emptyResultForm(), notes: '旧备注', netDistanceKm: '12', trackName: '' }
  assert.deepEqual(dirtyPayload(form, new Set(['notes']), true, 'trail', 'v1'), { expectedUpdatedAt: 'v1' })
  const payload = dirtyPayload(form, new Set(['notes', 'netDistanceKm']), true, 'trail', 'v1')
  assert.deepEqual(payload, { netDistanceKm: 12, expectedUpdatedAt: 'v1' })
  assert.equal('notes' in payload, false)
})

test('conflict keeps dirty values and adopts server track and clean values', () => {
  const draft = { ...emptyResultForm(), notes: '草稿', netDistanceKm: '10', bibNo: 'A1' }
  const merged = mergeConflict(draft, { notes: '远端', netDistanceKm: 22, bibNo: 'B2', trackKey: 'key', trackName: 'new.gpx' }, new Set(['netDistanceKm']), {})
  assert.equal(merged.netDistanceKm, '10')
  assert.equal(merged.bibNo, 'B2')
  assert.equal(merged.notes, '远端')
  assert.equal(merged.trackName, 'new.gpx')
})

test('backfill error and partial results explain preserved values while full success stays silent', () => {
  assert.equal(backfillMessage(null), '')
  assert.equal(backfillMessage(undefined), '')
  assert.equal(backfillMessage({ status: 'updated', fields: { netDistanceKm: { updated: true }, elevationGainM: { updated: true }, elevationLossM: { updated: true } }, warnings: [] }), '')
  assert.match(backfillMessage({ status: 'error', fields: {}, warnings: [] }), /轨迹已上传，但数值计算失败/)
  const message = backfillMessage({ status: 'partial', fields: { elevationGainM: { updated: false, message: '海拔不足' }, elevationLossM: { updated: false, reason: '超限' } }, warnings: [] })
  assert.match(message, /净爬升未更新：海拔不足/)
  assert.match(message, /净下降未更新：超限/)
})

test('update exposes conflict current and transmits expected version without notes', async () => {
  const original = globalThis.fetch
  globalThis.fetch = async (_url, options) => {
    assert.deepEqual(JSON.parse(options.body), { netDistanceKm: 12, expectedUpdatedAt: 'v1' })
    return { ok: false, json: async () => ({ code: 'conflict', error: '冲突', current: { id: '1', updatedAt: 'v2' } }) }
  }
  try {
    await assert.rejects(updateResult('1', {}, true, 'trail', { netDistanceKm: 12, expectedUpdatedAt: 'v1' }), (error) => error.code === 'conflict' && error.current.updatedAt === 'v2')
  } finally { globalThis.fetch = original }
})
