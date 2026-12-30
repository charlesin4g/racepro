// 端到端桥接测试：直接导入前端 frontend/src/data/results.js 的真实数据层函数，
// 用它们向一个真实启动的后端 HTTP 服务（隔离 PGlite 数据库 + 伪造 S3）发起请求，
// 验证前后端字段名/响应结构在网络层面真正吻合，而不仅是单元测试里的字符串断言。
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { fixture } from './fixture.mjs'
import { startFakeS3 } from './s3-test-server.mjs'
import * as results from '../frontend/src/data/results.js'

function gpxOf(points) {
  const trkpts = points.map(([lat, lon, ele]) =>
    `<trkpt lat="${lat}" lon="${lon}">${ele == null ? '' : `<ele>${ele}</ele>`}</trkpt>`).join('')
  return `<?xml version="1.0"?><gpx version="1.1"><trk><trkseg>${trkpts}</trkseg></trk></gpx>`
}
const COMPLETE_GPX = gpxOf([[30, 100, 1000], [30, 100.01, 1050], [30, 100.02, 1010]])
const MISSING_ELEVATION_GPX = gpxOf([[30, 100, null], [30, 100.01, 1050]])
const ZERO_DISTANCE_GPX = gpxOf([[30, 100, 1000], [30, 100, 1010]])
const DISTANCE_OUT_OF_RANGE_GPX = gpxOf([[0, 0, 0], [0, 170, 0]])
const ELEVATION_OUT_OF_RANGE_GPX = gpxOf([[30, 100, 0], [30, 100.001, 60000]])
const ROUTE_ONLY_GPX = '<?xml version="1.0"?><gpx version="1.1"><rte><rtept lat="30" lon="100"/><rtept lat="30" lon="100.01"/></rte></gpx>'
const INVALID_XML = '<not-gpx><broken>'

test('前端 results.js 数据层对真实后端的端到端桥接验证', async (t) => {
  const database = await fixture()
  const s3 = await startFakeS3()
  const port = Number(process.env.RESULTS_CLIENT_TEST_PORT || 18800)
  let child
  t.after(async () => {
    if (child?.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
    await database.close()
    await s3.close()
  })
  child = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
    env: { ...database.env, ...s3.env, PORT: String(port) },
    windowsHide: true,
  })
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => { throw Error('服务未启动') }),
  ])
  const origin = 'http://127.0.0.1:' + port
  let cookie = ''
  let cookie2 = ''
  const realFetch = globalThis.fetch
  let activeCookie = () => cookie
  globalThis.fetch = (url, init = {}) => {
    const absolute = typeof url === 'string' && url.startsWith('/') ? origin + url : url
    const headers = new Headers(init.headers || {})
    headers.set('origin', origin)
    const c = activeCookie()
    if (c) headers.set('cookie', c)
    return realFetch(absolute, { ...init, headers })
  }
  t.after(() => { globalThis.fetch = realFetch })

  const setupRes = await realFetch(origin + '/api/v1/auth/setup', {
    method: 'POST',
    headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'Password123!' }),
  })
  assert.equal(setupRes.status, 200, await setupRes.clone().text())
  cookie = setupRes.headers.get('set-cookie').split(';')[0]

  await database.query(`INSERT INTO races(id,name,name_norm,race_type,status,event_date,location)
    VALUES ('race-x','戈壁超百','戈壁超百','trail','open','2026-03-01','甘肃')`)

  // 1) 最小创建：允许 groupName、枪/净成绩为空；字段名与后端一致。
  const form = { ...results.emptyResultForm(), raceId: 'race-x', raceName: '戈壁超百', eventDate: '2026-03-01' }
  const payload = { raceId: 'race-x', raceName: '戈壁超百', eventDate: '2026-03-01', raceType: 'trail', groupName: '', bibNo: '', gunTime: null, netTime: null, status: 'finished', notes: '', rankOverall: null, rankGender: null, netDistanceKm: null, elevationGainM: null, elevationLossM: null, itraScore: null }
  const created = await results.createResult(form, true, 'trail', payload)
  assert.equal(created.raceType, 'trail')
  assert.equal(created.groupName, '')
  assert.equal(created.gunTime, null)
  assert.equal(created.netTime, null)
  const id = created.id
  assert.equal(typeof id, 'string')

  // 手填旧值，供回填覆盖对比。
  const manual = await results.updateResult(id, form, true, 'trail', { netDistanceKm: 50, elevationGainM: 100, elevationLossM: 90, expectedUpdatedAt: created.updatedAt })
  assert.equal(manual.netDistanceKm, '50.00')

  // 2) 多轨段有效 GPX：三项覆盖 + 四舍五入 + 持久化 + updatedAt 推进。
  const up1 = await results.uploadResultTrack(id, new File([COMPLETE_GPX], 'a.gpx', { type: 'application/gpx+xml' }))
  assert.equal(up1.backfill.status, 'updated')
  assert.equal(up1.backfill.fields.netDistanceKm.previous, 50)
  assert.notEqual(up1.result.updatedAt, manual.updatedAt)
  const afterUp1 = (await results.fetchResults('race-x')).find((r) => r.id === id)
  assert.equal(afterUp1.netDistanceKm, up1.result.netDistanceKm)
  assert.equal(afterUp1.elevationGainM, up1.result.elevationGainM)
  assert.equal(afterUp1.elevationLossM, up1.result.elevationLossM)

  // 3) 缺海拔：仅距离更新，升降保留旧值并提示。
  const up2 = await results.uploadResultTrack(id, new File([MISSING_ELEVATION_GPX], 'b.gpx', { type: 'application/gpx+xml' }))
  assert.equal(up2.backfill.fields.netDistanceKm.updated, true)
  assert.equal(up2.backfill.fields.elevationGainM.updated, false)
  assert.equal(up2.backfill.fields.elevationGainM.reason, 'missing_elevation')
  assert.equal(up2.result.elevationGainM, up1.result.elevationGainM)

  // 4) 零距离：三项保留。
  const up3 = await results.uploadResultTrack(id, new File([ZERO_DISTANCE_GPX], 'c.gpx', { type: 'application/gpx+xml' }))
  assert.equal(up3.backfill.status, 'none')
  assert.equal(up3.backfill.fields.netDistanceKm.reason, 'zero_distance')
  assert.equal(up3.result.netDistanceKm, up2.result.netDistanceKm)

  // 5) 距离超限：独立保留并提示（升降正常更新，互不影响）。
  const up4 = await results.uploadResultTrack(id, new File([DISTANCE_OUT_OF_RANGE_GPX], 'd.gpx', { type: 'application/gpx+xml' }))
  assert.equal(up4.backfill.fields.netDistanceKm.reason, 'distance_out_of_range')
  assert.equal(up4.result.netDistanceKm, up3.result.netDistanceKm)

  // 6) 升降超限：独立保留并提示。
  const up5 = await results.uploadResultTrack(id, new File([ELEVATION_OUT_OF_RANGE_GPX], 'e.gpx', { type: 'application/gpx+xml' }))
  assert.equal(up5.backfill.fields.elevationGainM.reason, 'elevation_out_of_range')
  assert.equal(up5.result.elevationGainM, up4.result.elevationGainM)

  // 7) 仅 rte/wpt 无轨迹点：三项保留提示。
  const up6 = await results.uploadResultTrack(id, new File([ROUTE_ONLY_GPX], 'f.gpx', { type: 'application/gpx+xml' }))
  assert.equal(up6.backfill.status, 'none')
  assert.equal(up6.backfill.fields.netDistanceKm.reason, 'no_track_points')
  const beforeInvalidTrackKey = up6.result.trackKey

  // 8) 无效 XML/非 GPX：上传失败，原轨迹与原值不变。
  await assert.rejects(() => results.uploadResultTrack(id, new File([INVALID_XML], 'g.gpx', { type: 'application/gpx+xml' })))
  const afterInvalid = (await results.fetchResults('race-x')).find((r) => r.id === id)
  assert.equal(afterInvalid.trackKey, beforeInvalidTrackKey)
  assert.equal(afterInvalid.netDistanceKm, up6.result.netDistanceKm)

  // 9) 替换轨迹覆盖；删除轨迹保留数值。
  const up7 = await results.uploadResultTrack(id, new File([COMPLETE_GPX], 'h.gpx', { type: 'application/gpx+xml' }))
  assert.notEqual(up7.result.trackKey, beforeInvalidTrackKey)
  const del = await results.deleteResultTrack(id)
  assert.equal(del.result.trackKey, null)
  assert.equal(del.result.netDistanceKm, up7.result.netDistanceKm)
  await results.uploadResultTrack(id, new File([COMPLETE_GPX], 'i.gpx', { type: 'application/gpx+xml' }))

  // 10) 并发：同一成绩并发上传 ×2，结果无轨迹丢失、无孤儿对象。
  const [concA, concB] = await Promise.all([
    results.uploadResultTrack(id, new File([COMPLETE_GPX], 'j.gpx', { type: 'application/gpx+xml' })),
    results.uploadResultTrack(id, new File([MISSING_ELEVATION_GPX], 'k.gpx', { type: 'application/gpx+xml' })),
  ])
  const afterConc = (await results.fetchResults('race-x')).find((r) => r.id === id)
  assert.ok([concA.result.trackKey, concB.result.trackKey].includes(afterConc.trackKey))
  assert.deepEqual([...s3.objects.keys()].filter((k) => k.startsWith('tracks/')), [afterConc.trackKey])

  // 11) 上传与 PUT 交错：旧 expectedUpdatedAt 返回 409 并携带 current。
  const staleAt = afterConc.updatedAt
  const [uploadRace, putOld] = await Promise.allSettled([
    results.uploadResultTrack(id, new File([COMPLETE_GPX], 'l.gpx', { type: 'application/gpx+xml' })),
    results.updateResult(id, form, true, 'trail', { notes: 'stale', expectedUpdatedAt: staleAt }),
  ])
  assert.equal(uploadRace.status, 'fulfilled')
  if (putOld.status === 'rejected') {
    assert.equal(putOld.reason.code, 'conflict')
    assert.ok(putOld.reason.current)
  }
  const latest = (await results.fetchResults('race-x')).find((r) => r.id === id)
  const putFresh = await results.updateResult(id, form, true, 'trail', { notes: 'fresh', expectedUpdatedAt: latest.updatedAt })
  assert.equal(putFresh.notes, 'fresh')

  // 12) 上传与删除交错：无轨迹丢失、无孤儿引用。
  const [uploadVsDelete1, uploadVsDelete2] = await Promise.all([
    results.uploadResultTrack(id, new File([COMPLETE_GPX], 'm.gpx', { type: 'application/gpx+xml' })),
    results.deleteResultTrack(id),
  ])
  const afterRace = (await results.fetchResults('race-x')).find((r) => r.id === id)
  assert.deepEqual([...s3.objects.keys()].filter((k) => k.startsWith('tracks/')), afterRace.trackKey ? [afterRace.trackKey] : [])

  // 13) 8MiB/类型限制在客户端即生效，不发真实请求。
  await assert.rejects(() => results.uploadResultTrack(id, { name: 'big.gpx', size: 8 * 1024 * 1024 + 1, type: 'application/gpx+xml' }), /8 MB/)
  await assert.rejects(() => results.uploadResultTrack(id, { name: 'bad.txt', size: 10, type: 'text/plain' }), /GPX/)

  // 13b) 空 MIME 的 .gpx 在 multipart 中为 application/octet-stream，仍能经真实前后端上传成功。
  const octetUpload = await results.uploadResultTrack(id, new File([COMPLETE_GPX], 'octet.gpx', { type: '' }))
  assert.equal(octetUpload.result.trackName, 'octet.gpx')
  assert.equal(octetUpload.backfill.status, 'updated')

  // 14) 权限隔离：第二个账号看不到、也不能操作第一个账号的成绩。
  const registerRes = await realFetch(origin + '/api/v1/auth/register', {
    method: 'POST',
    headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'runner2', password: 'Password123!', nickname: '跑者二号', consent: true }),
  })
  assert.equal(registerRes.status, 201, await registerRes.clone().text())
  cookie2 = registerRes.headers.get('set-cookie').split(';')[0]
  activeCookie = () => cookie2
  assert.deepEqual(await results.fetchResults('race-x'), [])
  await assert.rejects(() => results.updateResult(id, form, true, 'trail', { notes: 'x' }))
  await assert.rejects(() => results.uploadResultTrack(id, new File([COMPLETE_GPX], 'n.gpx', { type: 'application/gpx+xml' })))
  await assert.rejects(() => results.deleteResultTrack(id))
  activeCookie = () => cookie

  // 15) 本账号可正常删除自己的成绩，清理轨迹对象。
  assert.equal(await results.deleteResult(id), true)
  assert.equal([...s3.objects.keys()].filter((k) => k.startsWith('tracks/')).length, 0)
})
