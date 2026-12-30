import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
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

const myRaceDetail = readFileSync(new URL('../src/pages/MyRaceDetail.jsx', import.meta.url), 'utf8')
const profilePage = readFileSync(new URL('../src/pages/Profile.jsx', import.meta.url), 'utf8')

test('成绩表单默认包含枪声/净成绩，并可从历史记录兼容读取', () => {
  const empty = emptyResultForm()
  assert.equal(empty.gunTime, '')
  assert.equal(empty.netTime, '')
  assert.equal(empty.netDistanceKm, '')
  assert.equal(empty.elevationGainM, '')
  assert.equal(empty.elevationLossM, '')
  assert.equal(empty.itraScore, '')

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
    itraScore: 0,
    trackKey: 'tracks/a/b.gpx',
    trackName: 'a.gpx',
  })
  assert.equal(trail.gunTime, '30:25:08')
  assert.equal(trail.netTime, '30:15:08')
  assert.equal(trail.netDistanceKm, '102.50')
  assert.equal(trail.elevationGainM, '5200.0')
  assert.equal(trail.itraScore, 0)
  assert.equal(trail.trackKey, 'tracks/a/b.gpx')
  assert.equal(resultFormFromRecord({ itraScore: null }).itraScore, '')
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
    itraScore: '500',
  }
  const roadPayload = payloadFromForm(form, false)
  assert.equal(roadPayload.gunTime, '03:35:12')
  assert.equal(roadPayload.netTime, '03:30:08')
  assert.equal('netDistanceKm' in roadPayload, false)
  assert.equal('elevationGainM' in roadPayload, false)
  assert.equal('itraScore' in roadPayload, false)
  assert.equal('trackKey' in roadPayload, false)
  assert.equal('notes' in roadPayload, false)

  const trailPayload = payloadFromForm({ ...form, raceType: 'trail', netDistanceKm: '102.50', elevationGainM: '5200', elevationLossM: '5180', itraScore: ' 588 ', trackKey: 'tracks/a/b.gpx' }, true)
  assert.equal(trailPayload.raceType, 'trail')
  assert.equal(trailPayload.netDistanceKm, 102.5)
  assert.equal(trailPayload.elevationGainM, 5200)
  assert.equal(trailPayload.elevationLossM, 5180)
  assert.equal(trailPayload.itraScore, 588)
  assert.equal(payloadFromForm({ ...form, itraScore: '' }, true).itraScore, null)
  assert.equal(payloadFromForm({ ...form, itraScore: 0 }, true).itraScore, 0)
  assert.equal('trackKey' in trailPayload, false)
  assert.equal('notes' in trailPayload, false)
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
    assert.equal(calls[2].init.body.includes('"itraScore":null'), true)
    assert.equal(calls[2].init.body.includes('"gunTime":null'), true)
    await updateResult('7', { ...emptyResultForm(), raceName: 'x', itraScore: '588' }, true)
    assert.equal(calls[3].url, '/api/v1/results/7')
    assert.equal(calls[3].init.method, 'PUT')
    assert.equal(calls[3].init.body.includes('"itraScore":588'), true)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('空 MIME 或 application/octet-stream 的 .gpx 允许提交，其他类型或扩展名仍拒绝', async () => {
  const originalFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init })
    return { ok: true, json: async () => ({ id: '8', trackKey: 'tracks/u/w.gpx', trackName: 'a.gpx' }) }
  }
  try {
    await uploadResultTrack('8', new File(['<gpx/>'], 'octet.gpx', { type: 'application/octet-stream' }))
    await uploadResultTrack('8', new File(['<gpx/>'], 'empty.GPX', { type: '' }))
    await uploadResultTrack('8', new File(['<gpx/>'], 'upper.gpx', { type: 'Application/Octet-Stream; charset=binary' }))
    assert.equal(calls.length, 3)
    assert.equal(calls[0].url, '/api/v1/results/8/track')
    assert.equal(calls[0].init.method, 'POST')
    assert.equal(calls[0].init.body.get('track').name, 'octet.gpx')
    await assert.rejects(() => uploadResultTrack('8', new File(['x'], 'bad.txt', { type: 'application/octet-stream' })), /仅支持 GPX/)
    await assert.rejects(() => uploadResultTrack('8', new File(['x'], 'bad.gpx', { type: 'text/plain' })), /仅支持 GPX/)
    assert.equal(calls.length, 3)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('后端 GPX 422 错误文案透传给调用方，非 JSON 响应使用兜底提示', async () => {
  const originalFetch = globalThis.fetch
  try {
    globalThis.fetch = async () => ({
      ok: false,
      status: 422,
      json: async () => ({ error: '轨迹文件内容不是有效的 GPX XML。' }),
    })
    await assert.rejects(
      () => uploadResultTrack('8', new File(['<gpx/>'], 'run.gpx', { type: 'application/octet-stream' })),
      /轨迹文件内容不是有效的 GPX XML。/,
    )
    globalThis.fetch = async () => ({
      ok: false,
      status: 502,
      json: async () => { throw new SyntaxError('empty body') },
    })
    await assert.rejects(
      () => uploadResultTrack('8', new File(['<gpx/>'], 'run.gpx', { type: 'application/gpx+xml' })),
      /轨迹上传失败，请稍后重试。/,
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('ITRA 文案区分个人历史最高与单场越野成绩，越野成绩表单与卡片仅在 trail 展示', () => {
  assert.match(profilePage, /<label htmlFor="profile-itra-score">ITRA 历史最高表现分<\/label>/)
  assert.doesNotMatch(profilePage, /单场比赛的表现分请在对应的越野赛事成绩中填写/)
  assert.doesNotMatch(profilePage, /（选填）|\(选填\)/)

  const trailForm = myRaceDetail.match(/\{isTrail && \([\s\S]*?\n      \)\}/)?.[0] || ''
  assert.match(trailForm, /id="result-itra-score"/)
  assert.match(trailForm, /onFieldChange\('itraScore'/)
  assert.match(trailForm, /type="number"\s+min=\{0\}\s+step="1"/)

  const trailCard = myRaceDetail.match(/personal-result-trail-metrics[\s\S]*?\n                    \)\}/)?.[0] || ''
  assert.match(trailCard, /ITRA 表现分/)
  assert.match(trailCard, /Number\(record\.itraScore\)/)
  assert.match(myRaceDetail, /ITRA 表现分应为非负整数/)
  assert.equal((myRaceDetail.match(/ITRA 表现分/g) || []).length, 3)
})


test('路跑仅提交新名次并能清空旧净名次，越野保留旧字段', async () => {
  const { buildResultInput } = await import('../../backend/results.mjs')
  const old = { raceName: '路跑', raceType: 'marathon', rankOverall: 4, rankGender: 5 }
  const form = resultFormFromRecord(old)
  assert.equal(form.rankOverallNet, 4)
  assert.equal(form.rankGenderNet, 5)
  assert.equal(form.rankOverallGun, '')
  const fields = ['rankOverallGun', 'rankOverallNet', 'rankGenderGun', 'rankGenderNet', 'totalOverall', 'totalGender', 'totalGroup']
  fields.forEach((field, i) => { form[field] = String(i + 1) })
  const payload = payloadFromForm(form, false)
  fields.forEach((field, i) => assert.equal(payload[field], i + 1))
  assert.equal('rankOverall' in payload, false)
  assert.equal('rankGender' in payload, false)
  const clear = payloadFromForm({ ...form, rankOverallNet: '', rankGenderNet: '', rankOverallGun: '', rankGenderGun: '', totalOverall: '', totalGender: '', totalGroup: '' }, false)
  const result = buildResultInput(clear, old)
  assert.equal(result.rankOverall, null)
  assert.equal(result.rankGender, null)
  const trail = payloadFromForm({ ...form, rankOverall: '3', rankGender: '4', rankGroup: '5' }, true)
  assert.equal(trail.rankOverall, 3)
  assert.equal(trail.rankGender, 4)
  assert.equal(trail.rankGroup, 5)
  fields.forEach(field => assert.equal(field in trail, false))
})
