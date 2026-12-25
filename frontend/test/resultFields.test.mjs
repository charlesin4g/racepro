import test from 'node:test'
import assert from 'node:assert/strict'
import {
  emptyResultForm,
  payloadFromForm,
  resultFormFromRecord,
  trackFileUrl,
  uploadResultTrack,
  deleteResultTrack,
  createResult,
  updateResult,
  MAX_TRACK_BYTES,
} from '../src/data/results.js'

test('成绩表单默认包含枪声/净成绩，并可从历史记录兼容读取', () => {
  const empty = emptyResultForm()
  assert.equal(empty.gunTime, '')
  assert.equal(empty.netTime, '')
  assert.equal(empty.netDistanceKm, '')
  assert.equal(empty.elevationGainM, '')
  assert.equal(empty.elevationLossM, '')

  const legacy = resultFormFromRecord({ raceName: '旧赛事', finishTime: '04:30:00' })
  assert.equal(legacy.netTime, '04:30:00')
  assert.equal(legacy.gunTime, '')

  const trail = resultFormFromRecord({
    raceName: '越野赛',
    gunTime: '30:25:08',
    netTime: '30:15:08',
    netDistanceKm: '102.50',
    elevationGainM: '5200.0',
    elevationLossM: '5180.0',
    trackKey: 'tracks/a/b.gpx',
    trackName: 'a.gpx',
  })
  assert.equal(trail.gunTime, '30:25:08')
  assert.equal(trail.netTime, '30:15:08')
  assert.equal(trail.netDistanceKm, '102.50')
  assert.equal(trail.elevationGainM, '5200.0')
  assert.equal(trail.trackKey, 'tracks/a/b.gpx')
  assert.equal(trackFileUrl({ id: '7', trackKey: 'tracks/a/b.gpx' }), '/api/v1/results/7/track/file')
  assert.equal(trackFileUrl({ id: '7', trackFileUrl: '/api/v1/results/7/track/file' }), '/api/v1/results/7/track/file')
  assert.equal(trackFileUrl({ id: '7' }), '')
})

test('路跑提交枪声/净成绩，不携带越野专属字段；越野赛携带净距离/爬升/下降', () => {
  const form = {
    ...emptyResultForm(),
    raceName: '城市马拉松',
    raceType: 'marathon',
    gunTime: ' 03:35:12 ',
    netTime: ' 03:30:08 ',
    netDistanceKm: '42',
    elevationGainM: '200',
  }
  const roadPayload = payloadFromForm(form, false)
  assert.equal(roadPayload.gunTime, '03:35:12')
  assert.equal(roadPayload.netTime, '03:30:08')
  assert.equal('netDistanceKm' in roadPayload, false)
  assert.equal('elevationGainM' in roadPayload, false)
  assert.equal('trackKey' in roadPayload, false)

  const trailPayload = payloadFromForm({ ...form, raceType: 'trail', netDistanceKm: '102.50', elevationGainM: '5200', elevationLossM: '5180', trackKey: 'tracks/a/b.gpx' }, true)
  assert.equal(trailPayload.raceType, 'trail')
  assert.equal(trailPayload.netDistanceKm, 102.5)
  assert.equal(trailPayload.elevationGainM, 5200)
  assert.equal(trailPayload.elevationLossM, 5180)
  assert.equal('trackKey' in trailPayload, false)
})

test('轨迹上传走 racepro 后端代理，校验文件类型与大小', async () => {
  const originalFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init })
    return { ok: true, json: async () => ({ id: '7', trackKey: 'tracks/u/v.gpx', trackName: 'x.gpx' }) }
  }
  try {
    const good = new File(['<gpx/>'], 'race.gpx', { type: 'application/gpx+xml' })
    const uploaded = await uploadResultTrack('7', good)
    assert.equal(uploaded.trackKey, 'tracks/u/v.gpx')
    assert.equal(calls[0].url, '/api/v1/results/7/track')
    assert.equal(calls[0].init.method, 'POST')
    assert.ok(calls[0].init.body instanceof FormData)
    assert.equal(calls[0].init.body.get('track').name, 'race.gpx')

    await assert.rejects(() => uploadResultTrack('7', new File(['x'], 'note.txt', { type: 'text/plain' })), /仅支持 GPX/)
    await assert.rejects(() => uploadResultTrack('7', { name: 'big.gpx', type: '', size: MAX_TRACK_BYTES + 1 }), /8 MB/)
    assert.equal(calls.length, 1)

    await deleteResultTrack('7')
    assert.equal(calls[1].url, '/api/v1/results/7/track/delete')
    assert.equal(calls[1].init.method, 'DELETE')
    await createResult({ ...emptyResultForm(), raceName: 'x' }, true)
    assert.equal(calls[2].url, '/api/v1/results')
    assert.equal(calls[2].init.body.includes('"netDistanceKm":null'), true)
    assert.equal(calls[2].init.body.includes('"gunTime":null'), true)
    await updateResult('7', { ...emptyResultForm(), raceName: 'x' }, true)
    assert.equal(calls[3].url, '/api/v1/results/7')
    assert.equal(calls[3].init.method, 'PUT')
  } finally {
    globalThis.fetch = originalFetch
  }
})
