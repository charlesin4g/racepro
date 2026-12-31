import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { fixture } from './fixture.mjs'

const PORT = Number(process.env.QUALITY_SUMMARY_TEST_PORT || 18812)

async function boot(database, port = PORT) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
    env: { ...database.env, PORT: port },
    windowsHide: true,
  })
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => { throw Error('服务未启动') }),
  ])
  return child
}

async function stop(child) {
  if (child?.exitCode === null && child?.signalCode === null) {
    const done = once(child, 'exit')
    child.kill()
    await done
  }
}

function client(port = PORT) {
  const state = { cookie: '' }
  return {
    state,
    async call(path, method = 'GET', body, code = 200) {
      const res = await fetch('http://127.0.0.1:' + port + '/api/v1' + path, {
        method,
        headers: {
          origin: 'http://127.0.0.1:' + port,
          cookie: state.cookie,
          'Content-Type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      if (res.headers.has('set-cookie'))
        state.cookie = res.headers.get('set-cookie').split(';')[0]
      const value = await res.json()
      assert.equal(res.status, code, JSON.stringify(value))
      return value
    },
  }
}

async function seed(database) {
  const races = [
    // r1: 无组别、已过期未下架、缺 deadline、缺两个 url、description 为 null、有未采纳证据
    { id: 'r1', status: 'needs_review', hidden: false, eventDate: '2020-01-01',
      deadline: null, description: null, officialUrl: null, sourceUrl: null,
      groups: [], evidence: [false] },
    // r2: review_status 为 unreviewed；有组别、未来、有 deadline、有 official_url、有描述；仅有已采纳证据
    { id: 'r2', status: 'unreviewed', hidden: false, eventDate: '2099-01-01',
      deadline: '2098-12-01T00:00+08:00', description: '描述二', officialUrl: 'https://example.org/r2',
      sourceUrl: '', groups: ['G1'], evidence: [true] },
    // r3: auto_fetched；已过期但已 hidden；有组别；有 source_url；有未采纳证据
    { id: 'r3', status: 'auto_fetched', hidden: true, eventDate: '2020-02-02',
      deadline: '2019-12-01T00:00+08:00', description: '描述三', officialUrl: '',
      sourceUrl: 'https://example.org/src3', groups: ['G1'], evidence: [false, true] },
    // r4: reviewed；无组别；缺 deadline；两个 url 都空白；description 全空白；只有已采纳证据
    { id: 'r4', status: 'reviewed', hidden: false, eventDate: '2099-02-02',
      deadline: null, description: '   ', officialUrl: '   ', sourceUrl: '',
      groups: [], evidence: [true] },
    // r5: needs_review；hidden=true 不算过期；其余齐全
    { id: 'r5', status: 'needs_review', hidden: true, eventDate: '2099-03-03',
      deadline: '2098-11-01T00:00+08:00', description: '描述五', officialUrl: 'https://example.org/r5',
      sourceUrl: '', groups: ['G1'], evidence: [] },
    // r6: 无 race_editor 行（LEFT JOIN NULL → unreviewed；hidden 视为未隐藏）；缺 deadline、缺 url
    { id: 'r6', status: null, hidden: null, editor: false, eventDate: '2099-04-04',
      deadline: null, description: '描述六', officialUrl: null, sourceUrl: null,
      groups: ['G1'], evidence: [] },
    // r7: reviewed；已过期未下架；有组别、有 url、有描述；有未采纳证据
    { id: 'r7', status: 'reviewed', hidden: false, eventDate: '2020-05-05',
      deadline: '2019-12-01T00:00+08:00', description: '描述七', officialUrl: 'https://example.org/r7',
      sourceUrl: '', groups: ['G1'], evidence: [false] },
  ]
  for (const r of races) {
    await database.query(`INSERT INTO races(id,name,name_norm,race_type,status,event_date,location,
        description,deadline,source_name)
      VALUES($1,$2,lower($2),'trail','open',$3,'杭州',$4,$5,'人工录入')`,
    [r.id, '赛事 ' + r.id, r.eventDate, r.description, r.deadline])
    if (r.editor !== false) {
      await database.query(`INSERT INTO race_editor(race_id,hidden,review_status,official_url,source_url)
        VALUES($1,$2,$3,$4,$5)`,
      [r.id, r.hidden, r.status, r.officialUrl, r.sourceUrl])
    }
    for (const group of r.groups) {
      await database.query('INSERT INTO race_groups(race_id,code,name) VALUES($1,$2,$2)',
        [r.id, group])
    }
    for (const [index, accepted] of r.evidence.entries()) {
      await database.query(`INSERT INTO race_import_evidence(race_id,field_name,source_name,observed_value,accepted)
        VALUES($1,$2,'来源','"值"'::jsonb,$3)`, [r.id, 'field_' + index, accepted])
    }
  }
  return races
}

test('运营看板质量汇总：鉴权、各计数口径与列表 quality 筛选 total 一致', async (t) => {
  const database = await fixture()
  const child = await boot(database)
  t.after(async () => {
    await stop(child)
    await database.close()
  })
  const guest = client()
  const admin = client()
  const runner = client()

  await guest.call('/admin/quality-summary', 'GET', undefined, 401)
  const password = 'AdminPassphrase-2026!'
  await admin.call('/auth/setup', 'POST', { username: 'qualityadmin', password })
  await runner.call('/auth/register', 'POST', {
    username: 'qualityrunner', password: 'RunnerPassword-2026!',
    confirmPassword: 'RunnerPassword-2026!', nickname: '跑者', consent: true,
  }, 201)
  await runner.call('/admin/quality-summary', 'GET', undefined, 403)
  // 非 GET 管理员请求 → 405
  await admin.call('/admin/quality-summary', 'POST', {}, 405)

  // 空库基线：4 个 reviewStatus 键齐全，计数为 0
  const empty = await admin.call('/admin/quality-summary')
  assert.deepEqual(empty, {
    reviewStatus: { needs_review: 0, unreviewed: 0, auto_fetched: 0, reviewed: 0 },
    noGroups: 0,
    expiredUnhidden: 0,
    missingDeadline: 0,
    missingUrl: 0,
    emptyDescription: 0,
    pendingEvidence: 0,
    total: 0,
    today: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date()),
  })

  await seed(database)
  const summary = await admin.call('/admin/quality-summary')
  const expected = {
    reviewStatus: { needs_review: 2, unreviewed: 2, auto_fetched: 1, reviewed: 2 },
    noGroups: 2,
    expiredUnhidden: 2,
    missingDeadline: 3,
    missingUrl: 3,
    emptyDescription: 2,
    pendingEvidence: 3,
    total: 7,
    today: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date()),
  }
  assert.deepEqual(summary, expected)
  assert.deepEqual(Object.keys(summary.reviewStatus).sort(),
    ['auto_fetched', 'needs_review', 'reviewed', 'unreviewed'])

  // 每个看板指标与 admin/races?quality= 的列表 total/ids 一致（同一 SQL 条件）
  const expectedIds = {
    no_groups: ['r1', 'r4'],
    expired_unhidden: ['r1', 'r7'],
    missing_deadline: ['r1', 'r4', 'r6'],
    missing_url: ['r1', 'r4', 'r6'],
    empty_description: ['r1', 'r4'],
    pending_evidence: ['r1', 'r3', 'r7'],
  }
  for (const [quality, ids] of Object.entries(expectedIds)) {
    const page = await admin.call(`/admin/races?quality=${quality}&limit=100`)
    assert.equal(page.total, ids.length, quality)
    assert.deepEqual(page.races.map(r => r.id).sort(), ids, quality)
    // publishedCount/hiddenCount 仍是全局统计，不受 quality 筛选影响
    assert.equal(page.publishedCount, 5, quality)
    assert.equal(page.hiddenCount, 2, quality)
  }
  assert.equal(summary.noGroups, (await admin.call('/admin/races?quality=no_groups')).total)
  assert.equal(summary.expiredUnhidden, (await admin.call('/admin/races?quality=expired_unhidden')).total)
  assert.equal(summary.missingDeadline, (await admin.call('/admin/races?quality=missing_deadline')).total)
  assert.equal(summary.missingUrl, (await admin.call('/admin/races?quality=missing_url')).total)
  assert.equal(summary.emptyDescription, (await admin.call('/admin/races?quality=empty_description')).total)
  assert.equal(summary.pendingEvidence, (await admin.call('/admin/races?quality=pending_evidence')).total)

  // reviewStatus 分组计数与列表 reviewStatus 筛选口径一致
  for (const status of ['needs_review', 'unreviewed', 'auto_fetched', 'reviewed']) {
    const page = await admin.call(`/admin/races?limit=100&reviewStatus=${status}`)
    assert.equal(page.total, summary.reviewStatus[status], status)
  }

  // 空 quality 不加过滤；非法枚举 422 固定文案
  const unfiltered = await admin.call('/admin/races?limit=100&quality=')
  assert.equal(unfiltered.total, 7)
  assert.equal(unfiltered.races.length, 7)
  const invalid = await admin.call('/admin/races?quality=bogus&limit=10', 'GET', undefined, 422)
  assert.equal(invalid.error, '筛选条件无效')

  // quality 与现有筛选、分页组合：分页 total 与 limit/offset 正确
  const combined = await admin.call('/admin/races?limit=1&offset=1&quality=missing_deadline&type=trail')
  assert.equal(combined.total, 3)
  assert.equal(combined.races.length, 1)
  assert.equal(combined.hasMore, true)
  assert.ok(['r1', 'r4', 'r6'].includes(combined.races[0].id))

  // 列表筛选结果与看板实时联动：隐藏 r1 后 expiredUnhidden 减少
  const row = await admin.call('/admin/races/r1')
  await admin.call('/admin/races/r1', 'PATCH', { hidden: true, version: row.version })
  assert.equal((await admin.call('/admin/quality-summary')).expiredUnhidden, 1)
  assert.equal((await admin.call('/admin/races?quality=expired_unhidden')).total, 1)
})
