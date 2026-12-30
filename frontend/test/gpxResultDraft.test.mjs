import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyResultForm, updateResult } from '../src/data/results.js'
import { creationPayload, dirtyPayload, mergeConflict, backfillMessage } from '../src/data/resultDraft.js'

test('automatic creation filters invalid drafts but keeps valid values', () => {
  const form = { ...emptyResultForm(), raceId: '1', raceName: '赛事', eventDate: '2026-01-01', raceType: 'trail', netDistanceKm: '0', elevationGainM: '50100', elevationLossM: '100', rankGroup: '-1', notes: '备注', gunTime: '1:20:00' }
  const payload = creationPayload(form, 'trail', {})
  assert.equal(payload.elevationLossM, 100)
  assert.equal(payload.notes, '备注')
  assert.equal(payload.gunTime, '1:20:00')
  assert.equal('netDistanceKm' in payload, false)
  assert.equal('elevationGainM' in payload, false)
  assert.equal('rankGroup' in payload, false)
})

test('saving sends only dirty fields and version, never track metadata', () => {
  const form = { ...emptyResultForm(), notes: '新备注', netDistanceKm: '12', trackName: '' }
  assert.deepEqual(dirtyPayload(form, new Set(['notes']), true, 'trail', 'v1'), { notes: '新备注', expectedUpdatedAt: 'v1' })
})

test('conflict keeps dirty values and adopts server track and clean values', () => {
  const draft = { ...emptyResultForm(), notes: '草稿', netDistanceKm: '10' }
  const merged = mergeConflict(draft, { notes: '远端', netDistanceKm: 22, trackKey: 'key', trackName: 'new.gpx' }, new Set(['notes']), {})
  assert.equal(merged.notes, '草稿')
  assert.equal(merged.netDistanceKm, 22)
  assert.equal(merged.trackName, 'new.gpx')
})

test('backfill error and partial results explain preserved values', () => {
  assert.match(backfillMessage({ status: 'error', fields: {}, warnings: [] }), /轨迹已上传，但数值计算失败/)
  const message = backfillMessage({ status: 'partial', fields: { elevationGainM: { updated: false, message: '海拔不足' }, elevationLossM: { updated: false, reason: '超限' } }, warnings: [] })
  assert.match(message, /净爬升未更新：海拔不足/)
  assert.match(message, /净下降未更新：超限/)
})

test('update exposes conflict current and transmits expected version', async () => {
  const original = globalThis.fetch
  globalThis.fetch = async (_url, options) => {
    assert.deepEqual(JSON.parse(options.body), { notes: '草稿', expectedUpdatedAt: 'v1' })
    return { ok: false, json: async () => ({ code: 'conflict', error: '冲突', current: { id: '1', updatedAt: 'v2' } }) }
  }
  try {
    await assert.rejects(updateResult('1', {}, true, 'trail', { notes: '草稿', expectedUpdatedAt: 'v1' }), (error) => error.code === 'conflict' && error.current.updatedAt === 'v2')
  } finally { globalThis.fetch = original }
})
