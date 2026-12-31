import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { fixture } from './fixture.mjs'
import { buildResultInput } from './results.mjs'
import { IMPORT_LIMITS, IMPORT_MESSAGES } from './url-import.mjs'
import { startFakeS3 } from './s3-test-server.mjs'

const TINY_GPX = Buffer.from(
  '<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="RacePro"><trk><name>demo</name></trk></gpx>',
  'utf8',
)
const EARTH_RADIUS_M = 6371008.8
const DEGREES_PER_METER = 180 / (EARTH_RADIUS_M * Math.PI)
const TRACK_TIME_BASE = Date.UTC(2026, 2, 1, 0, 0, 0)
const trackTime = (seconds) => new Date(TRACK_TIME_BASE + seconds * 1000).toISOString()
// 沿赤道按米构造带 <time> 的 GPX 轨迹：[累计米, 海拔(null 表示缺省), 秒]。
function timedGpx(points) {
  return '<gpx><trk><trkseg>' + points.map(([meters, ele, seconds]) =>
    `<trkpt lat="0" lon="${(meters * DEGREES_PER_METER).toFixed(12)}">${ele === null ? '' : `<ele>${ele}</ele>`}<time>${trackTime(seconds)}</time></trkpt>`,
  ).join('') + '</trkseg></trk></gpx>'
}
const TIMED_GPX_A = timedGpx([[0, 100, 0], [600, 110, 180], [1200, 120, 360]])
const TIMED_GPX_B = timedGpx([[0, 50, 0], [500, 60, 100], [1500, 70, 300]])
const TIMED_NO_ELEVATION_GPX = timedGpx([[0, null, 0], [1200, null, 360]])

test('成绩字段校验：必填项、格式错误与合并更新', () => {
  const current = {
    raceId: 'race-1',
    raceName: '旧赛事',
    eventDate: '2026-01-01',
    groupName: '男子组',
    bibNo: '101',
    finishTime: '05:00:00',
    gunTime: null,
    netTime: '05:00:00',
    raceType: null,
    netDistanceKm: null,
    elevationGainM: null,
    elevationLossM: null,
    trackKey: null,
    trackName: '',
    itraScore: null,
    rankOverall: 10,
    rankGender: 5,
    rankGroup: 2,
    status: 'finished',
    notes: '旧备注',
  }
  assert.deepEqual(buildResultInput({ raceName: '新赛事' }, current), { ...current, raceName: '新赛事', sourceUrl: '', standardGroup: null, rankOverallGun: null, rankOverallNet: 10, rankGenderGun: null, rankGenderNet: 5, totalOverall: null, totalGender: null, totalGroup: null, gearId: null })
  assert.throws(() => buildResultInput({ raceName: '' }, current), /赛事名称/)
  assert.throws(() => buildResultInput({ raceName: 'x', eventDate: '2026-13-01' }), /日期/)
  assert.throws(() => buildResultInput({ raceName: 'x', eventDate: '2026-02-30' }), /日期/)
  assert.throws(() => buildResultInput({ raceName: 'x', gunTime: '4:3:0' }), /枪声成绩/)
  assert.throws(() => buildResultInput({ raceName: 'x', netTime: '25:60:00' }), /净成绩/)
  assert.throws(() => buildResultInput({ raceName: 'x', finishTime: '4:3:0' }), /完赛时间/)
  assert.throws(() => buildResultInput({ raceName: 'x', finishTime: '25:60:00' }), /完赛时间/)
  assert.throws(() => buildResultInput({ raceName: 'x', rankOverall: 0 }), /总名次/)
  assert.throws(() => buildResultInput({ raceName: 'x', rankGender: 1.5 }), /性别名次/)
  assert.throws(() => buildResultInput({ raceName: 'x', status: 'bad' }), /成绩状态/)
  assert.throws(() => buildResultInput({ raceName: 'x', raceType: 'bad' }), /赛事类型/)
  assert.throws(() => buildResultInput({ raceName: 'x', raceType: 'marathon', netDistanceKm: 100 }), /仅越野赛/)
  assert.throws(() => buildResultInput({ raceName: 'x', raceType: 'marathon', itraScore: 500 }), /仅越野赛.*ITRA 表现分/)
  assert.throws(() => buildResultInput({ raceName: 'x', raceType: 'marathon', itraScore: -1 }), /仅越野赛.*ITRA 表现分/)
  assert.throws(() => buildResultInput({ raceName: 'x', raceType: 'trail', netDistanceKm: -1 }), /净距离/)
  assert.throws(() => buildResultInput({ raceName: 'x', raceType: 'trail', netDistanceKm: 0 }), /净距离.*大于 0/)
  assert.throws(() => buildResultInput({ raceName: 'x', raceType: 'trail', netDistanceKm: '0.00' }), /净距离.*大于 0/)
  assert.throws(() => buildResultInput({ raceName: 'x', raceType: 'trail', netDistanceKm: 0.001 }), /净距离最多保留 2 位小数/)
  assert.throws(() => buildResultInput({ raceName: 'x', raceType: 'trail', netDistanceKm: 12.345 }), /净距离最多保留 2 位小数/)
  assert.throws(() => buildResultInput({ raceName: 'x', raceType: 'trail', netDistanceKm: '12.340' }), /净距离最多保留 2 位小数/)
  assert.throws(() => buildResultInput({ raceName: 'x', raceType: 'trail', netDistanceKm: 1000.001 }), /净距离/)
  assert.equal(buildResultInput({ raceName: 'x', raceType: 'trail', netDistanceKm: 12.34 }).netDistanceKm, '12.34')
  assert.equal(buildResultInput({ raceName: 'x', raceType: 'trail', netDistanceKm: '1000.00' }).netDistanceKm, '1000.00')
  assert.throws(() => buildResultInput({ raceName: 'x', raceType: 'trail', elevationGainM: 1.5 }), /净爬升/)
  assert.throws(() => buildResultInput({ raceName: 'x', raceType: 'trail', elevationLossM: 50001 }), /净下降/)
  assert.throws(() => buildResultInput({ raceName: 'x', raceType: 'trail', itraScore: -1 }), /ITRA 表现分/)
  assert.throws(() => buildResultInput({ raceName: 'x', raceType: 'trail', itraScore: 'abc' }), /ITRA 表现分/)
  assert.throws(() => buildResultInput({ raceName: 'x', raceType: 'trail', itraScore: 1.5 }), /ITRA 表现分/)
  assert.throws(() => buildResultInput({ raceName: 'x', raceType: 'trail', itraScore: true }), /ITRA 表现分/)
  assert.throws(() => buildResultInput({ raceName: 'x', raceType: 'trail', itraScore: 2147483648 }), /ITRA 表现分/)
  assert.equal(buildResultInput({ raceName: 'x', raceType: 'trail', itraScore: ' 620 ' }).itraScore, 620)
  assert.equal(buildResultInput({ raceName: 'x', raceType: 'marathon', itraScore: null }, { raceType: 'marathon' }).itraScore, null)
  assert.equal(buildResultInput({ raceName: 'x', raceType: 'marathon', itraScore: '' }, { raceType: 'marathon' }).itraScore, null)

  const full = buildResultInput({
    raceId: ' race-2 ',
    raceName: ' 新赛事 ',
    eventDate: '2026-03-01',
    raceType: 'trail',
    groupName: ' 女子组 ',
    bibNo: ' 202 ',
    gunTime: ' 4:35:00 ',
    netTime: ' 4:30:00 ',
    netDistanceKm: ' 101.50 ',
    elevationGainM: ' 5200 ',
    elevationLossM: ' 5180 ',
    itraScore: ' 620 ',
    trackName: ' race.gpx ',
    rankOverall: '8',
    rankGender: '3',
    rankGroup: '1',
    status: 'dnf',
    notes: ' 备注 ',
  }, current)
  assert.deepEqual(full, {
    raceId: 'race-2',
    raceName: '新赛事',
    eventDate: '2026-03-01',
    raceType: 'trail',
    groupName: '女子组',
    standardGroup: null,
    bibNo: '202',
    gunTime: '04:35:00',
    netTime: '04:30:00',
    finishTime: '04:30:00',
    netDistanceKm: '101.50',
    elevationGainM: '5200',
    elevationLossM: '5180',
    trackKey: null,
    trackName: 'race.gpx',
    itraScore: 620,
    rankOverall: 8,
    rankGender: 3,
    rankGroup: 1,
    rankOverallGun: null, rankOverallNet: null, rankGenderGun: null, rankGenderNet: null,
    totalOverall: null, totalGender: null, totalGroup: null,
    status: 'dnf',
    notes: '备注',
    sourceUrl: '',
    gearId: null,
  })

  // 兼容旧 finishTime 输入：归到净成绩并同步 finish_time。
  assert.equal(buildResultInput({ raceName: 'x', finishTime: '4:30:00' }, current).netTime, '04:30:00')
  assert.equal(buildResultInput({ raceName: 'x', finishTime: '4:30:00' }, current).finishTime, '04:30:00')

  // 清空选填字段：提交空值后应回到未填写状态。
  const cleared = buildResultInput({ raceName: 'x', eventDate: null, netTime: '', gunTime: '', raceId: null }, current)
  assert.equal(cleared.eventDate, null)
  assert.equal(cleared.netTime, null)
  assert.equal(cleared.finishTime, null)
  assert.equal(cleared.gunTime, null)
  assert.equal(cleared.raceId, null)

  // 合并更新时保留已有 itraScore，null / 空字符串清空。
  const withScore = buildResultInput({ raceName: 'x', raceType: 'trail', itraScore: 580 }, current)
  assert.equal(withScore.itraScore, 580)
  assert.equal(buildResultInput({ raceName: 'x' }, withScore).itraScore, 580)
  assert.equal(buildResultInput({ raceName: 'x', itraScore: null }, withScore).itraScore, null)
  const withZero = buildResultInput({ raceName: 'x', itraScore: 0 }, withScore)
  assert.equal(withZero.itraScore, 0)
  assert.equal(buildResultInput({ raceName: 'x', itraScore: '' }, withZero).itraScore, null)
  assert.equal(buildResultInput({ raceName: 'x', itraScore: 0 }, withZero).itraScore, 0)
})

test('成绩接口端到端：枪声/净成绩、越野字段、轨迹上传与账号隔离', async (t) => {
  const database = await fixture()
  const s3 = await startFakeS3()
  const port = Number(process.env.RESULTS_TEST_PORT || 18798)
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
  const call = async (path, method = 'GET', data, cookie = '') => {
    const res = await fetch(origin + '/api/v1' + path, {
      method,
      headers: {
        origin,
        ...(cookie ? { cookie } : {}),
        ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    })
    return { status: res.status, value: await res.json(), headers: res.headers }
  }
  const upload = async (path, cookie, content = TINY_GPX, type = 'application/gpx+xml', name = 'my-race.gpx') => {
    const form = new FormData()
    form.append('track', new Blob([content], { type }), name)
    const res = await fetch(origin + '/api/v1/' + path, {
      method: 'POST',
      headers: { origin, cookie },
      body: form,
    })
    return { status: res.status, value: await res.json() }
  }

  // 未登录：各方法均应 401。
  assert.equal((await call('/results')).status, 401)
  assert.equal((await call('/results', 'POST', { raceName: '测试赛事' })).status, 401)
  assert.equal((await call('/results/1', 'PUT', { raceName: 'x' })).status, 401)
  assert.equal((await call('/results/1', 'DELETE')).status, 401)
  assert.equal((await call('/results/1/track/file')).status, 401)
  assert.equal((await call('/results/1/track/splits')).status, 401)

  const adminPassword = 'racepro-admin-test-pw-1'
  const setup = await fetch(origin + '/api/v1/auth/setup', {
    method: 'POST',
    headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: adminPassword }),
  })
  assert.equal(setup.status, 200, await setup.clone().text())
  const cookie = setup.headers.get('set-cookie').split(';')[0]

  // 必填字段缺失：raceName 为空应 422。
  const missingName = await call('/results', 'POST', { raceName: '' }, cookie)
  assert.equal(missingName.status, 422)
  assert.match(missingName.value.error || '', /赛事名称/)

  // 来源导入参数 raceId 超长复用共享常量与提示文案，且在 fetch 前直接 422。
  const longImportRace = await call('/results/import-url', 'POST', {
    raceId: 'r'.repeat(IMPORT_LIMITS.raceIdMaxLength + 1),
    url: 'https://example.com/race-result',
  }, cookie)
  assert.equal(longImportRace.status, 422)
  assert.equal(longImportRace.value.error, IMPORT_MESSAGES.invalid_request)

  // 枪声/净成绩、日期、名次、越野字段格式错误应 422；路跑不接受越野专属字段。
  for (const [patch, message] of [
    [{ gunTime: '4:3:00' }, /枪声成绩/],
    [{ netTime: '25:60:00' }, /净成绩/],
    [{ finishTime: '4:3:00' }, /完赛时间/],
    [{ finishTime: '25:60:00' }, /完赛时间/],
    [{ eventDate: '2026/03/01' }, /日期/],
    [{ eventDate: '2026-02-30' }, /日期/],
    [{ rankOverall: 0 }, /总名次/],
    [{ rankOverall: -1 }, /总名次/],
    [{ rankGender: 1.5 }, /性别名次/],
    [{ status: '未知状态' }, /成绩状态/],
    [{ raceType: 'trail', netDistanceKm: -1 }, /净距离/],
    [{ raceType: 'trail', netDistanceKm: 0 }, /净距离/],
    [{ raceType: 'trail', netDistanceKm: 0.001 }, /净距离最多保留 2 位小数/],
    [{ raceType: 'trail', netDistanceKm: 12.345 }, /净距离最多保留 2 位小数/],
    [{ raceType: 'trail', elevationGainM: 1.5 }, /净爬升/],
    [{ raceType: 'trail', elevationLossM: 50001 }, /净下降/],
    [{ raceType: 'trail', itraScore: -1 }, /ITRA 表现分/],
    [{ raceType: 'trail', itraScore: 'abc' }, /ITRA 表现分/],
    [{ raceType: 'trail', itraScore: 1.5 }, /ITRA 表现分/],
    [{ raceType: 'marathon', netDistanceKm: 42 }, /仅越野赛/],
    [{ raceType: 'marathon', itraScore: 600 }, /仅越野赛/],
  ]) {
    const rejected = await call('/results', 'POST', { raceName: '测试赛事', ...patch }, cookie)
    assert.equal(rejected.status, 422, JSON.stringify(patch))
    assert.match(rejected.value.error || '', message)
  }
  assert.deepEqual((await call('/results', 'GET', undefined, cookie)).value, [])

  // 路跑/马拉松赛事：仅枪声/净成绩，不维护越野字段；按 raceId 自动推断赛事类型。
  await database.query(`
    INSERT INTO races(id,name,name_norm,race_type,status,event_date,location)
      VALUES ('race-marathon','城市马拉松','城市马拉松','marathon','open','2026-03-01','北京')`)
  const marathon = await call('/results', 'POST', {
    raceId: 'race-marathon',
    raceName: '城市马拉松',
    eventDate: '2026-03-01',
    groupName: '男子全马',
    bibNo: '1001',
    gunTime: '03:35:12',
    netTime: '03:30:08',
    rankOverall: 12,
    notes: '马拉松成绩',
  }, cookie)
  assert.equal(marathon.status, 201, JSON.stringify(marathon.value))
  assert.equal(marathon.value.raceType, 'marathon')
  assert.equal(marathon.value.gunTime, '03:35:12')
  assert.equal(marathon.value.netTime, '03:30:08')
  assert.equal(marathon.value.finishTime, '03:30:08')
  assert.equal(marathon.value.netDistanceKm, null)
  assert.equal(marathon.value.itraScore, null)
  assert.equal(marathon.value.trackFileUrl, '')
  assert.equal(marathon.value.rankOverallNet, 12)
  const ranks = await call('/results/' + marathon.value.id, 'PATCH', { rankOverallGun: 11, totalOverall: 12 }, cookie)
  assert.equal(ranks.status, 200)
  assert.equal(ranks.value.rankOverallGun, 11)
  assert.equal(ranks.value.totalOverall, 12)
  const tooSmall = await call('/results/' + marathon.value.id, 'PATCH', { totalOverall: 10 }, cookie)
  assert.equal(tooSmall.status, 422)
  assert.match(tooSmall.value.error, /不能大于/)
  const conflicting = await call('/results/' + marathon.value.id, 'PATCH', { rankOverall: 1, rankOverallNet: 2 }, cookie)
  assert.equal(conflicting.status, 422)
  const clearRank = await call('/results/' + marathon.value.id, 'PATCH', { rankOverallNet: null }, cookie)
  assert.equal(clearRank.status, 200)
  assert.equal(clearRank.value.rankOverall, null)
  assert.equal((await call('/results', 'GET', undefined, cookie)).value[0].rankOverallNet, null)
  assert.equal((await upload(`results/${marathon.value.id}/track`, cookie)).status, 422)
  const marathonItra = await call('/results/' + marathon.value.id, 'PATCH', { itraScore: 500 }, cookie)
  assert.equal(marathonItra.status, 422)
  assert.match(marathonItra.value.error || '', /仅越野赛/)

  // 越野赛：按 races.race_type 推断为 trail，或显式传入 raceType='trail'。
  const payload = {
    raceId: 'race-abc',
    raceType: 'trail',
    raceName: '戈壁超百',
    eventDate: '2026-03-01',
    groupName: '男子公开组',
    bibNo: '1001',
    gunTime: '30:25:08',
    netTime: '30:15:08',
    netDistanceKm: '102.50',
    elevationGainM: '5200',
    elevationLossM: '5180',
    itraScore: 615,
    rankOverall: 12,
    rankGender: 10,
    rankGroup: 3,
    status: 'finished',
    notes: '首次完赛',
  }
  const created = await call('/results', 'POST', payload, cookie)
  assert.equal(created.status, 201, JSON.stringify(created.value))
  assert.equal(created.value.raceName, '戈壁超百')
  assert.equal(created.value.raceType, 'trail')
  assert.equal(created.value.eventDate, '2026-03-01')
  // 验证超过 24 小时的枪声/净成绩不会被 to_char 截断为 06:15:08。
  assert.equal(created.value.gunTime, '30:25:08')
  assert.equal(created.value.netTime, '30:15:08')
  assert.equal(created.value.finishTime, '30:15:08')
  assert.equal(created.value.netDistanceKm, '102.50')
  assert.equal(created.value.elevationGainM, '5200.0')
  assert.equal(created.value.elevationLossM, '5180.0')
  assert.equal(created.value.itraScore, 615)
  assert.equal(created.value.rankOverall, 12)
  assert.equal(created.value.source, 'manual')
  assert.equal(created.value.sourceNote, '')
  assert.equal(typeof created.value.id, 'string')
  const resultId = created.value.id

  const row = (await database.query('SELECT * FROM public.race_results WHERE id=$1', [resultId])).rows[0]
  assert.equal(row.race_name, '戈壁超百')
  assert.equal(row.gun_time.hours, 30)
  assert.equal(row.gun_time.minutes, 25)
  assert.equal(row.gun_time.seconds, 8)
  assert.equal(row.net_time.hours, 30)
  assert.equal(row.net_time.minutes, 15)
  assert.equal(row.net_time.seconds, 8)
  assert.equal(row.finish_time.hours, 30)
  assert.equal(row.finish_time.minutes, 15)
  assert.equal(row.finish_time.seconds, 8)
  assert.equal(row.net_distance_km, '102.50')
  assert.equal(row.elevation_gain_m, '5200.0')
  assert.equal(row.elevation_loss_m, '5180.0')
  assert.equal(row.itra_score, 615)
  assert.equal(row.source, 'manual')
  assert.equal(row.source_note, '')
  const adminId = (await database.query("SELECT id FROM users WHERE username='admin'")).rows[0].id
  assert.equal(row.user_id, adminId)

  // 列表接口返回新增记录，并支持按 raceId 筛选。
  const list1 = await call('/results', 'GET', undefined, cookie)
  assert.equal(list1.status, 200)
  assert.equal(list1.value.length, 2)
  assert.equal(list1.value[0].gunTime, '30:25:08')
  assert.equal(list1.value[0].netTime, '30:15:08')
  assert.equal(list1.value[0].itraScore, 615)
  const filtered = await call('/results?raceId=race-abc', 'GET', undefined, cookie)
  assert.equal(filtered.status, 200)
  assert.equal(filtered.value.length, 1)
  assert.equal(filtered.value[0].id, resultId)
  assert.equal(filtered.value[0].itraScore, 615)
  assert.deepEqual((await call('/results?raceId=other-race', 'GET', undefined, cookie)).value, [])
  assert.equal((await call('/results?raceId=', 'GET', undefined, cookie)).value.length, 2)

  // 编辑：只传部分字段，其余字段保留原值；不提交越野字段也不会清空。
  // 备注保留：未提交 notes 键时（前端移除备注输入后不再提交）不得清空历史备注。
  const preservedNotes = await call('/results/' + resultId, 'PATCH', { bibNo: '1002' }, cookie)
  assert.equal(preservedNotes.status, 200, JSON.stringify(preservedNotes.value))
  assert.equal(preservedNotes.value.bibNo, '1002')
  assert.equal(preservedNotes.value.notes, '首次完赛')
  const preservedPut = await call('/results/' + resultId, 'PUT', { raceName: '戈壁超百' }, cookie)
  assert.equal(preservedPut.status, 200, JSON.stringify(preservedPut.value))
  assert.equal(preservedPut.value.notes, '首次完赛')
  assert.equal((await database.query('SELECT notes FROM public.race_results WHERE id=$1', [resultId])).rows[0].notes, '首次完赛')
  const listedWithNotes = (await call('/results', 'GET', undefined, cookie)).value.find(r => r.id === resultId)
  assert.equal(listedWithNotes.notes, '首次完赛')

  const partial = await call('/results/' + resultId, 'PUT', { notes: '已更新备注' }, cookie)
  assert.equal(partial.status, 200, JSON.stringify(partial.value))
  assert.equal(partial.value.notes, '已更新备注')
  assert.equal(partial.value.raceName, '戈壁超百')
  assert.equal(partial.value.gunTime, '30:25:08')
  assert.equal(partial.value.netTime, '30:15:08')
  assert.equal(partial.value.netDistanceKm, '102.50')
  assert.equal(partial.value.itraScore, 615)
  assert.equal(partial.value.rankOverall, 12)
  assert.equal(partial.value.status, 'finished')
  // 显式提交 notes 仍按旧客户端语义更新（空值清空）。
  const clearedNotes = await call('/results/' + resultId, 'PATCH', { notes: null }, cookie)
  assert.equal(clearedNotes.status, 200)
  assert.equal(clearedNotes.value.notes, '')
  const restoredNotes = await call('/results/' + resultId, 'PATCH', { notes: '已更新备注' }, cookie)
  assert.equal(restoredNotes.status, 200)
  assert.equal(restoredNotes.value.notes, '已更新备注')
  assert.equal((await call('/results', 'GET', undefined, cookie)).value.find(r => r.id === resultId).notes, '已更新备注')

  // 单场 ITRA 表现分可独立更新，并支持 PATCH 设为 null 清空。
  const updatedScore = await call('/results/' + resultId, 'PUT', { itraScore: ' 730 ' }, cookie)
  assert.equal(updatedScore.status, 200, JSON.stringify(updatedScore.value))
  assert.equal(updatedScore.value.itraScore, 730)
  assert.equal((await database.query('SELECT itra_score FROM public.race_results WHERE id=$1', [resultId])).rows[0].itra_score, 730)
  const clearedScore = await call('/results/' + resultId, 'PATCH', { itraScore: null }, cookie)
  assert.equal(clearedScore.status, 200, JSON.stringify(clearedScore.value))
  assert.equal(clearedScore.value.itraScore, null)
  assert.equal((await database.query('SELECT itra_score FROM public.race_results WHERE id=$1', [resultId])).rows[0].itra_score, null)
  const restoredScore = await call('/results/' + resultId, 'PATCH', { itraScore: 615 }, cookie)
  assert.equal(restoredScore.status, 200)
  assert.equal(restoredScore.value.itraScore, 615)

  // GPX 轨迹上传、代理读取与删除；越野字段与轨迹仅越野赛可维护。
  assert.equal((await upload(`results/${marathon.value.id}/track`, cookie)).status, 422)
  const badType = await upload(`results/${resultId}/track`, cookie, Buffer.from('not gpx'), 'application/gpx+xml')
  assert.equal(badType.status, 422)
  assert.match(badType.value.error || '', /GPX/)
  const uploaded = await upload(`results/${resultId}/track`, cookie)
  assert.equal(uploaded.status, 200, JSON.stringify(uploaded.value))
  assert.match(uploaded.value.result.trackKey, /^tracks\/[0-9a-f-]+\/[0-9a-f-]+\.gpx$/)
  assert.equal(uploaded.value.result.trackName, 'my-race.gpx')
  assert.equal(uploaded.value.result.itraScore, 615)
  assert.equal(uploaded.value.result.trackFileUrl, `/api/v1/results/${resultId}/track/file`)
  // 上传响应新增顶层 splits；无轨迹点且无时间时不可用，不影响原有响应字段。
  assert.equal(uploaded.value.ok, true)
  assert.equal(uploaded.value.track.name, 'my-race.gpx')
  assert.equal(uploaded.value.splits.available, false)
  assert.equal(uploaded.value.splits.reason, 'no_distance')
  assert.deepEqual(uploaded.value.splits.items, [])
  const emptySplits = await call(`/results/${resultId}/track/splits`, 'GET', undefined, cookie)
  assert.equal(emptySplits.status, 200)
  assert.deepEqual(emptySplits.value, uploaded.value.splits)
  assert.equal([...s3.objects.keys()].filter((key) => key.startsWith('tracks/')).length, 1)
  const fileRes = await fetch(origin + uploaded.value.result.trackFileUrl, { headers: { origin, cookie } })
  assert.equal(fileRes.status, 200)
  assert.match(fileRes.headers.get('content-type') || '', /application\/gpx\+xml/)
  assert.match(fileRes.headers.get('content-disposition') || '', /my-race\.gpx/)
  assert.equal(await fileRes.text(), TINY_GPX.toString('utf8'))

  // 再次上传应替换旧轨迹并清理旧 S3 对象。
  const replaced = await upload(`results/${resultId}/track`, cookie)
  assert.equal(replaced.status, 200)
  assert.notEqual(replaced.value.result.trackKey, uploaded.value.result.trackKey)
  assert.equal([...s3.objects.keys()].filter((key) => key.startsWith('tracks/')).length, 1)
  assert.equal((await call(`/results/${resultId}/track/delete`, 'DELETE', undefined, cookie)).status, 200)
  assert.equal((await call(`/results/${resultId}/track/delete`, 'DELETE', undefined, cookie)).value.trackKey, null)
  assert.equal((await call(`/results/${resultId}/track/delete`, 'DELETE', undefined, cookie)).value.itraScore, 615)
  assert.equal([...s3.objects.keys()].filter((key) => key.startsWith('tracks/')).length, 0)
  assert.equal((await fetch(origin + uploaded.value.result.trackFileUrl, { headers: { origin, cookie } })).status, 422)
  await upload(`results/${resultId}/track`, cookie)

  // 统计回填覆盖手填值，缺海拔仅更新距离；无效文件不得替换现有轨迹。
  const completeGpx = '<gpx><trk><trkseg><trkpt lat="0" lon="0"><ele>10</ele></trkpt><trkpt lat="0" lon="0.01"><ele>22</ele></trkpt></trkseg></trk></gpx>'
  const first = await upload(`results/${resultId}/track`, cookie, completeGpx)
  assert.equal(first.value.backfill.status, 'updated')
  assert.equal(first.value.backfill.fields.netDistanceKm.previous, 102.5)
  assert.equal(first.value.result.netDistanceKm, '1.11')
  assert.equal(first.value.result.elevationGainM, '12.0')
  assert.equal(first.value.splits.available, false)
  assert.equal(first.value.splits.reason, 'no_time')
  assert.deepEqual(first.value.splits.items, [])
  assert.equal((await call(`/results/${resultId}/track/splits`, 'GET', undefined, cookie)).value.reason, 'no_time')
  assert.equal((await upload(`results/${resultId}/track`, cookie, completeGpx, 'text/plain')).status, 422)
  assert.equal((await upload(`results/${resultId}/track`, cookie, Buffer.alloc(8 * 1024 * 1024 + 1, 32))).status, 413)
  const stale = first.value.result.updatedAt
  const partialGpx = '<gpx><trk><trkseg><trkpt lat="0" lon="0"/><trkpt lat="0" lon="0.02"/></trkseg></trk></gpx>'
  const second = await upload(`results/${resultId}/track`, cookie, partialGpx)
  assert.equal(second.value.backfill.status, 'partial')
  assert.equal(second.value.backfill.fields.elevationGainM.reason, 'missing_elevation')
  assert.equal(second.value.result.elevationGainM, '12.0')
  assert.equal(second.value.result.netDistanceKm, '2.22')
  const invalid = await upload(`results/${resultId}/track`, cookie, '<gpx><trk>')
  assert.equal(invalid.status, 422)
  const saved = (await call('/results', 'GET', undefined, cookie)).value.find(r => r.id === resultId)
  assert.equal(saved.trackKey, second.value.result.trackKey)
  assert.equal(saved.netDistanceKm, '2.22')
  const conflict = await call('/results/' + resultId, 'PATCH', { notes: 'stale', expectedUpdatedAt: stale }, cookie)
  assert.equal(conflict.status, 409)
  assert.equal(conflict.value.code, 'conflict')
  assert.equal(conflict.value.current.trackKey, saved.trackKey)
  const fresh = await call('/results/' + resultId, 'PATCH', { notes: 'fresh', expectedUpdatedAt: saved.updatedAt }, cookie)
  assert.equal(fresh.status, 200)
  assert.notEqual(fresh.value.updatedAt, saved.updatedAt)
  const [concurrentUpload, concurrentEdit] = await Promise.all([
    upload(`results/${resultId}/track`, cookie, completeGpx),
    call('/results/' + resultId, 'PATCH', { notes: 'concurrent' }, cookie),
  ])
  assert.equal(concurrentUpload.status, 200)
  assert.equal(concurrentEdit.status, 200)
  const afterConcurrent = (await call('/results', 'GET', undefined, cookie)).value.find(r => r.id === resultId)
  assert.equal(afterConcurrent.trackKey, concurrentUpload.value.result.trackKey)
  assert.equal(afterConcurrent.notes, 'concurrent')
  assert.equal(afterConcurrent.netDistanceKm, '1.11')
  const deletedTrack = await call(`/results/${resultId}/track/delete`, 'DELETE', undefined, cookie)
  assert.equal(deletedTrack.value.result.netDistanceKm, '1.11')
  assert.equal(deletedTrack.value.result.elevationGainM, '12.0')

  // 数据库拒绝回填时文件仍保存，并单独返回 error。
  await database.query(`CREATE FUNCTION reject_gpx_stats() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.net_distance_km IS DISTINCT FROM OLD.net_distance_km THEN RAISE EXCEPTION 'injected backfill error'; END IF; RETURN NEW; END $$`)
  await database.query(`CREATE TRIGGER reject_gpx_stats BEFORE UPDATE ON race_results FOR EACH ROW EXECUTE FUNCTION reject_gpx_stats()`)
  const failedBackfill = await upload(`results/${resultId}/track`, cookie, partialGpx)
  assert.equal(failedBackfill.status, 200)
  assert.equal(failedBackfill.value.backfill.status, 'error')
  assert.equal(failedBackfill.value.result.netDistanceKm, '1.11')
  assert.ok(s3.objects.has(failedBackfill.value.result.trackKey))
  await database.query('DROP TRIGGER reject_gpx_stats ON race_results')
  await database.query('DROP FUNCTION reject_gpx_stats()')

  const [uploadA, uploadB] = await Promise.all([
    upload(`results/${resultId}/track`, cookie, completeGpx),
    upload(`results/${resultId}/track`, cookie, partialGpx),
  ])
  assert.equal(uploadA.status, 200)
  assert.equal(uploadB.status, 200)
  let concurrentResult = (await call('/results', 'GET', undefined, cookie)).value.find(r => r.id === resultId)
  assert.ok([uploadA.value.result.trackKey, uploadB.value.result.trackKey].includes(concurrentResult.trackKey))
  assert.deepEqual([...s3.objects.keys()].filter(key => key.startsWith('tracks/')), [concurrentResult.trackKey])
  const [uploadC, deleteConcurrent] = await Promise.all([
    upload(`results/${resultId}/track`, cookie, completeGpx),
    call(`/results/${resultId}/track/delete`, 'DELETE', undefined, cookie),
  ])
  assert.equal(uploadC.status, 200)
  assert.equal(deleteConcurrent.status, 200)
  concurrentResult = (await call('/results', 'GET', undefined, cookie)).value.find(r => r.id === resultId)
  assert.deepEqual([...s3.objects.keys()].filter(key => key.startsWith('tracks/')), concurrentResult.trackKey ? [concurrentResult.trackKey] : [])
  await upload(`results/${resultId}/track`, cookie)

  // 浏览器对 .gpx 空 MIME 会以 application/octet-stream 上传：按 .gpx 扩展名与 GPX 内容放行。
  const octetGpx = await upload(`results/${resultId}/track`, cookie, completeGpx, 'application/octet-stream')
  assert.equal(octetGpx.status, 200, JSON.stringify(octetGpx.value))
  assert.equal(octetGpx.value.backfill.status, 'updated')
  const emptyMimeGpx = await upload(`results/${resultId}/track`, cookie, completeGpx, '')
  assert.equal(emptyMimeGpx.status, 200, JSON.stringify(emptyMimeGpx.value))
  assert.match(emptyMimeGpx.value.result.trackKey, /^tracks\/[0-9a-f-]+\/[0-9a-f-]+\.gpx$/)
  const genericWrongExtension = await upload(`results/${resultId}/track`, cookie, completeGpx, 'application/octet-stream', 'track.xml')
  assert.equal(genericWrongExtension.status, 422)
  assert.match(genericWrongExtension.value.error || '', /仅支持 GPX/)
  const nonGpxOctet = await upload(`results/${resultId}/track`, cookie, Buffer.from('not gpx'), 'application/octet-stream')
  assert.equal(nonGpxOctet.status, 422)
  assert.match(nonGpxOctet.value.error || '', /GPX/)

  // 分段：上传/替换响应带 splits；读取接口按需从已保存 GPX 计算，替换后更新，删除后 404。
  const timedA = await upload(`results/${resultId}/track`, cookie, TIMED_GPX_A)
  assert.equal(timedA.status, 200, JSON.stringify(timedA.value))
  assert.equal(timedA.value.backfill.status, 'updated')
  assert.equal(timedA.value.result.netDistanceKm, '1.20')
  assert.deepEqual(timedA.value.splits, {
    available: true,
    reason: null,
    items: [
      { index: 1, isTail: false, distanceM: 1000, durationSec: 300, paceSecPerKm: 300, cumulativeElevationGainM: 17, elevationM: 116.7 },
      { index: 2, isTail: true, distanceM: 200, durationSec: 60, paceSecPerKm: 300, cumulativeElevationGainM: 20, elevationM: 120 },
    ],
    totalDistanceM: 1200,
    elapsedSec: 360,
  })
  const splitsA = await call(`/results/${resultId}/track/splits`, 'GET', undefined, cookie)
  assert.equal(splitsA.status, 200)
  assert.deepEqual(splitsA.value, timedA.value.splits)

  const timedB = await upload(`results/${resultId}/track`, cookie, TIMED_GPX_B)
  assert.equal(timedB.status, 200, JSON.stringify(timedB.value))
  assert.notEqual(timedB.value.result.trackKey, timedA.value.result.trackKey)
  assert.equal(timedB.value.splits.available, true)
  // TIMED_GPX_B 三点非等距，中间点 500 米经 3 点位置平滑 [1,2,1]/4 移到 625 米，
  // 1 公里分段点落在 625→1500 区间内（分段、配速与累计爬升口径不变）。
  assert.deepEqual(timedB.value.splits.items.map(item => item.distanceM), [1000, 500])
  assert.deepEqual(timedB.value.splits.items.map(item => item.durationSec), [185.7, 114.3])
  assert.deepEqual(timedB.value.splits.items.map(item => item.paceSecPerKm), [185.7, 228.6])
  assert.deepEqual(timedB.value.splits.items.map(item => item.isTail), [false, true])
  assert.deepEqual(timedB.value.splits.items.map(item => item.elevationM), [64.3, 70])
  assert.deepEqual(timedB.value.splits.items.map(item => item.cumulativeElevationGainM), [14, 20])
  const splitsB = await call(`/results/${resultId}/track/splits`, 'GET', undefined, cookie)
  assert.equal(splitsB.status, 200)
  assert.deepEqual(splitsB.value, timedB.value.splits)
  assert.notDeepEqual(splitsB.value, splitsA.value)

  const timedNoElevation = await upload(`results/${resultId}/track`, cookie, TIMED_NO_ELEVATION_GPX)
  assert.equal(timedNoElevation.status, 200, JSON.stringify(timedNoElevation.value))
  assert.equal(timedNoElevation.value.backfill.fields.elevationGainM.reason, 'missing_elevation')
  assert.equal(timedNoElevation.value.splits.available, true)
  assert.deepEqual(timedNoElevation.value.splits.items.map(item => item.elevationM), [null, null])
  assert.deepEqual(timedNoElevation.value.splits.items.map(item => item.cumulativeElevationGainM), [0, 0])

  assert.equal((await call(`/results/${resultId}/track/delete`, 'DELETE', undefined, cookie)).status, 200)
  assert.equal((await call(`/results/${resultId}/track/splits`, 'GET', undefined, cookie)).status, 404)
  await upload(`results/${resultId}/track`, cookie, TIMED_GPX_A)

  // 编辑不存在的记录应 404。
  assert.equal((await call('/results/999999', 'PUT', { notes: 'x' }, cookie)).status, 404)

  // 第二个跑者账号：互相看不到彼此记录，编辑/删除/轨迹读取与上传对方记录应 404。
  const runnerPassword = 'racepro-runner2-test-pw-1'
  const register = await fetch(origin + '/api/v1/auth/register', {
    method: 'POST',
    headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'runner2', password: runnerPassword, nickname: '跑者二号', consent: true }),
  })
  assert.equal(register.status, 201, await register.clone().text())
  const cookie2 = register.headers.get('set-cookie').split(';')[0]

  const list2 = await call('/results', 'GET', undefined, cookie2)
  assert.equal(list2.status, 200)
  assert.deepEqual(list2.value, [])

  assert.deepEqual((await call('/results?raceId=race-abc', 'GET', undefined, cookie2)).value, [])
  const runnerResult = await call('/results', 'POST', { raceId: 'race-abc', raceType: 'trail', raceName: '另一人的戈壁超百' }, cookie2)
  assert.equal(runnerResult.status, 201, JSON.stringify(runnerResult.value))
  const runnerFiltered = await call('/results?raceId=race-abc', 'GET', undefined, cookie2)
  assert.equal(runnerFiltered.value.length, 1)
  assert.equal(runnerFiltered.value[0].id, runnerResult.value.id)
  assert.equal((await call('/results/' + runnerResult.value.id, 'DELETE', undefined, cookie2)).status, 200)
  assert.equal((await fetch(origin + `/api/v1/results/${resultId}/track/file`, { headers: { origin, cookie: cookie2 } })).status, 404)
  assert.equal((await fetch(origin + `/api/v1/results/${resultId}/track/splits`, { headers: { origin, cookie: cookie2 } })).status, 404)
  assert.equal((await upload(`results/${resultId}/track`, cookie2)).status, 404)
  assert.equal((await call(`/results/${resultId}/track/delete`, 'DELETE', undefined, cookie2)).status, 404)

  const editOther = await call('/results/' + resultId, 'PUT', { notes: '企图篡改' }, cookie2)
  assert.equal(editOther.status, 404)

  const deleteOther = await call('/results/' + resultId, 'DELETE', undefined, cookie2)
  assert.equal(deleteOther.status, 404)

  // 删除不存在的记录同样 404。
  assert.equal((await call('/results/999999', 'DELETE', undefined, cookie)).status, 404)

  // 本人删除成功并清理 S3 轨迹对象。
  const deleted = await call('/results/' + resultId, 'DELETE', undefined, cookie)
  assert.equal(deleted.status, 200, JSON.stringify(deleted.value))
  assert.equal(deleted.value.deleted, true)
  assert.equal([...s3.objects.keys()].filter((key) => key.startsWith('tracks/')).length, 0)

  const list3 = await call('/results', 'GET', undefined, cookie)
  assert.equal(list3.status, 200)
  assert.equal(list3.value.length, 1)
  assert.equal(list3.value[0].id, marathon.value.id)

  // 两位小数净距离正常保存，与 race_results.net_distance_km numeric(8,2) 一致。
  const preciseDistance = await call('/results', 'POST', {
    raceName: '小数距离赛事', raceType: 'trail', netDistanceKm: 12.34,
  }, cookie)
  assert.equal(preciseDistance.status, 201, JSON.stringify(preciseDistance.value))
  assert.equal(preciseDistance.value.netDistanceKm, '12.34')
  assert.equal((await database.query(
    'SELECT net_distance_km::text AS value FROM public.race_results WHERE id=$1', [preciseDistance.value.id],
  )).rows[0].value, '12.34')
})

test('历史成绩迁移：旧表 finish_time 回填 net_time 且不编造枪声成绩', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  // 模拟升级前的表结构：仅有 finish_time，写入一条历史成绩后重复执行迁移。
  await database.query('DROP TABLE public.race_results')
  await database.query(`
    CREATE TABLE public.race_results (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      race_id text,
      race_name text NOT NULL CHECK (char_length(race_name) <= 100),
      event_date date,
      group_name text NOT NULL DEFAULT '' CHECK (char_length(group_name) <= 50),
      bib_no text NOT NULL DEFAULT '' CHECK (char_length(bib_no) <= 20),
      finish_time interval,
      rank_overall integer CHECK (rank_overall IS NULL OR rank_overall > 0),
      rank_gender integer CHECK (rank_gender IS NULL OR rank_gender > 0),
      rank_group integer CHECK (rank_group IS NULL OR rank_group > 0),
      status text NOT NULL DEFAULT 'finished' CHECK (status IN ('finished','dnf','dns','dq')),
      notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000),
      source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','ai_import')),
      source_note text NOT NULL DEFAULT '' CHECK (char_length(source_note) <= 200),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )`)
  const { rows: [user] } = await database.query(`
    INSERT INTO users(username,display_name,email,role,password_hash)
      VALUES ('legacy','Legacy','legacy@example.invalid','runner','legacy')
      RETURNING id`)
  await database.query(
    `INSERT INTO public.race_results(user_id,race_name,finish_time) VALUES($1,'历史赛事','4:22:10')`,
    [user.id],
  )
  const migration = (await import('node:fs')).readFileSync(new URL('./results-up.sql', import.meta.url), 'utf8')
  await database.query(migration)
  await database.query(migration)
  const { rows: [row] } = await database.query(
    `SELECT to_char(finish_time,'HH24:MI:SS') AS "finishTime",
      to_char(gun_time,'HH24:MI:SS') AS "gunTime",
      to_char(net_time,'HH24:MI:SS') AS "netTime",
      itra_score AS "itraScore",
      standard_group AS "standardGroup",verified FROM public.race_results`,
  )
  assert.equal(row.finishTime, '04:22:10')
  assert.equal(row.netTime, '04:22:10')
  assert.equal(row.gunTime, null)
  assert.equal(row.itraScore, null)
  // 阶段 04-A 新增列：历史成绩回填后标准距离组别为空、verified 默认 false，旧数据不报错。
  assert.equal(row.standardGroup, null)
  assert.equal(row.verified, false)
  const { assertResultsSchema } = await import('./results-schema.mjs')
  await assertResultsSchema(database)
  await assert.rejects(
    () => database.query(`UPDATE public.race_results SET itra_score=-1`),
    /race_results_itra_score_check/,
  )
  await assert.rejects(
    () => database.query(`UPDATE public.race_results SET standard_group='马拉松'`),
    /race_results_standard_group_check/,
  )

  // 模拟已包含 3807385 越野字段的旧表升级到 itra_score：重复执行迁移后约束生效。
  await database.query('DROP TABLE public.race_results')
  await database.query(`
    CREATE TABLE public.race_results (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      race_id text,
      race_name text NOT NULL,
      event_date date,
      group_name text NOT NULL DEFAULT '',
      bib_no text NOT NULL DEFAULT '',
      finish_time interval,
      gun_time interval,
      net_time interval,
      race_type text CHECK (race_type IS NULL OR race_type IN ('trail','marathon')),
      net_distance_km numeric(8,2),
      elevation_gain_m numeric(8,1),
      elevation_loss_m numeric(8,1),
      track_key text,
      track_name text NOT NULL DEFAULT '',
      rank_overall integer,
      rank_gender integer,
      rank_group integer,
      status text NOT NULL DEFAULT 'finished',
      notes text NOT NULL DEFAULT '',
      source text NOT NULL DEFAULT 'manual',
      source_note text NOT NULL DEFAULT '',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )`)
  await database.query(migration)
  await database.query(migration)
  await assertResultsSchema(database)
  const { rows: [upgraded] } = await database.query(
    `INSERT INTO public.race_results(user_id,race_name,race_type,itra_score)
      VALUES($1,'越野升级','trail',645) RETURNING itra_score`, [user.id])
  assert.equal(upgraded.itra_score, 645)
  await assert.rejects(
    () => database.query(`INSERT INTO public.race_results(user_id,race_name,race_type,itra_score)
      VALUES($1,'非法分数','trail',-1)`, [user.id]),
    /race_results_itra_score_check/,
  )
})
