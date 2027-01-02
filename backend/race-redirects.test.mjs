import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fixture } from './fixture.mjs'
import { RACE_SHORT_ID_ALPHABET, RACE_SHORT_ID_LENGTH } from '../shared/race-id.mjs'

const SHORT_ID_PATTERN = new RegExp(`^[${RACE_SHORT_ID_ALPHABET}]{${RACE_SHORT_ID_LENGTH}}$`)
const upSql = readFileSync(new URL('./race-short-ids-up.sql', import.meta.url), 'utf8')

async function bootServer(database, port, distRoot) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
    env: { ...database.env, PORT: String(port), RACEPRO_DIST_ROOT: distRoot },
    windowsHide: true,
  })
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => { throw Error('服务未启动') }),
  ])
  return child
}

async function stopServer(child) {
  if (child?.exitCode === null && child?.signalCode === null) {
    const done = once(child, 'exit')
    child.kill()
    await done
  }
}

function makeDist() {
  const root = mkdtempSync(join(tmpdir(), 'racepro-short-id-dist-'))
  mkdirSync(join(root, 'm'), { recursive: true })
  writeFileSync(join(root, 'index.html'), '<!doctype html><title>pc</title>')
  writeFileSync(join(root, 'm', 'index.html'), '<!doctype html><title>mobile</title>')
  return root
}

function makeClient(base) {
  const state = { cookie: '' }
  async function raw(path, {
    method = 'GET',
    body,
    cookie = state.cookie,
    headers = {},
    redirect = 'manual',
  } = {}) {
    const res = await fetch(base + path, {
      method,
      redirect,
      headers: {
        origin: base,
        ...(cookie ? { cookie } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const setCookie = res.headers.get('set-cookie')
    if (setCookie) state.cookie = setCookie.split(';')[0]
    return res
  }
  return {
    state,
    raw,
    api(path, options) { return raw('/api/v1' + path, options) },
  }
}

async function expectJson(res, expectedStatus) {
  const text = await res.text()
  assert.equal(res.status, expectedStatus, text)
  return text ? JSON.parse(text) : null
}

test('旧 UUID 赛事 id：页面与读接口 301 保留 query、写接口按映射解析', async (t) => {
  const database = await fixture()
  const oldA = '11111111-1111-4111-8111-111111111111'
  const oldB = '22222222-2222-4222-8222-222222222222'
  const unmapped = '99999999-9999-4999-8999-999999999999'
  for (const [id, name] of [[oldA, '旧 UUID 赛事 A'], [oldB, '旧 UUID 赛事 B']]) {
    await database.query(
      `INSERT INTO races(id,name,name_norm,race_type,status,event_date,location,region)
       VALUES($1,$2,lower($2),'trail','open','2028-05-01','杭州','浙江')`,
      [id, name],
    )
    await database.query('INSERT INTO race_editor(race_id,version,hidden) VALUES($1,1,false)', [id])
    await database.query(
      `INSERT INTO race_groups(race_id,code,name,distance) VALUES($1,'50K','50K组','50km')`,
      [id],
    )
  }
  await database.query(upSql)
  const redirectRows = (await database.query(
    'SELECT old_id,new_id FROM public.race_id_redirects ORDER BY old_id',
  )).rows
  const mapping = Object.fromEntries(redirectRows.map((row) => [row.old_id, row.new_id]))
  const newA = mapping[oldA]
  const newB = mapping[oldB]
  assert.match(newA, SHORT_ID_PATTERN)
  assert.match(newB, SHORT_ID_PATTERN)
  assert.notEqual(newA, newB)
  // 迁移后再插入一个既有短码赛事，用于确认非映射 id 不产生 301。
  await database.query(
    `INSERT INTO races(id,name,name_norm,race_type,status,event_date,location,region)
     VALUES('shortrace','既有短码赛事','既有短码赛事','trail','open','2028-05-01','杭州','浙江')`,
  )
  await database.query(`INSERT INTO race_editor(race_id,version,hidden) VALUES('shortrace',1,false)`)

  const port = Number(process.env.RACE_REDIRECT_TEST_PORT || 18841)
  const base = 'http://127.0.0.1:' + port
  const distRoot = makeDist()
  const child = await bootServer(database, port, distRoot)
  t.after(async () => {
    await stopServer(child)
    await database.close()
    rmSync(distRoot, { recursive: true, force: true })
  })

  const guest = makeClient(base)
  const admin = makeClient(base)
  const runner = makeClient(base)
  await expectJson(await admin.api('/auth/setup', {
    method: 'POST', body: { username: 'admin', password: 'AdminPassphrase-2026!' },
  }), 200)
  await expectJson(await runner.api('/auth/register', {
    method: 'POST',
    body: {
      username: 'shortrunner', password: 'RunnerPassword-2026!',
      confirmPassword: 'RunnerPassword-2026!', nickname: '短码跑者', consent: true,
    },
  }), 201)
  const runnerId = (await database.query("SELECT id FROM public.users WHERE username='shortrunner'")).rows[0].id

  // ---- 页面静态入口：/races/<old> 与 /m/races/<old> 301 保留原始 query ----
  for (const [path, location] of [
    [`/races/${oldA}?tab=reviews&q=%E4%B8%AD`, `/races/${newA}?tab=reviews&q=%E4%B8%AD`],
    [`/races/${oldB}`, `/races/${newB}`],
    [`/m/races/${oldA}?from=share`, `/m/races/${newA}?from=share`],
    [`/m/races/${oldB}`, `/m/races/${newB}`],
  ]) {
    const res = await fetch(base + path, { redirect: 'manual' })
    assert.equal(res.status, 301, path)
    assert.equal(res.headers.get('location'), location, path)
  }
  {
    const res = await fetch(base + '/races/' + newA, { redirect: 'manual' })
    assert.equal(res.status, 200)
    assert.match(await res.text(), /<title>pc<\/title>/)
  }
  {
    const res = await fetch(base + '/m/races/' + newA + '?tab=1', { redirect: 'manual' })
    assert.equal(res.status, 200)
    assert.match(await res.text(), /<title>mobile<\/title>/)
  }
  for (const path of ['/races/' + unmapped, '/races/shortrace', '/m/races/' + unmapped, '/m/races/shortrace']) {
    const res = await fetch(base + path, { redirect: 'manual' })
    assert.equal(res.status, 200, path)
    assert.equal(res.headers.get('location'), null, path)
  }
  {
    const res = await fetch(base + '/races/' + oldA, { method: 'POST', redirect: 'manual' })
    assert.equal(res.status, 405)
  }

  // ---- 公共 API 读接口：GET 301 保留 query，跟随得到新短码数据 ----
  {
    const res = await guest.api(`/races/${oldA}?q=%E4%B8%AD&x=1`)
    assert.equal(res.status, 301)
    assert.equal(res.headers.get('location'), `/api/v1/races/${newA}?q=%E4%B8%AD&x=1`)
    const followed = await fetch(base + res.headers.get('location'))
    assert.equal(followed.status, 200)
    assert.equal((await followed.json()).id, newA)
  }
  {
    const followed = await fetch(base + '/api/v1/races/' + oldA, { redirect: 'follow' })
    assert.equal(followed.status, 200)
    const record = await followed.json()
    assert.equal(record.id, newA)
    assert.equal(record.name, '旧 UUID 赛事 A')
  }
  await expectJson(await guest.api('/races/' + newA), 200)
  await expectJson(await guest.api('/races/' + unmapped), 404)

  // ---- 管理员相关读接口：未登录/非管理员不 301，管理员 301 保留 query ----
  {
    const res = await guest.api('/admin/races/' + oldA)
    assert.equal(res.status, 401)
    assert.equal(res.headers.get('location'), null)
  }
  {
    const res = await runner.api('/admin/races/' + oldA)
    assert.equal(res.status, 403)
    assert.equal(res.headers.get('location'), null)
  }
  {
    const res = await admin.api('/admin/races/' + oldA + '?x=1')
    assert.equal(res.status, 301)
    assert.equal(res.headers.get('location'), `/api/v1/admin/races/${newA}?x=1`)
    const followed = await admin.api(res.headers.get('location').replace('/api/v1', ''), { redirect: 'follow' })
    const record = await expectJson(followed, 200)
    assert.equal(record.id, newA)
  }
  {
    const res = await admin.api('/admin/races/' + oldA + '/import-evidence')
    assert.equal(res.status, 301)
    assert.equal(res.headers.get('location'), `/api/v1/admin/races/${newA}/import-evidence`)
    const followed = await fetch(base + res.headers.get('location'), { headers: { cookie: admin.state.cookie } })
    assert.equal(followed.status, 200)
    assert.deepEqual(await followed.json(), [])
  }

  // ---- 写接口：PATCH 管理端旧 id 路径不 301，按映射改到新 id ----
  const patched = await expectJson(await admin.api('/admin/races/' + oldA, {
    method: 'PATCH', body: { version: 1, hidden: true },
  }), 200)
  assert.equal(patched.id, newA)
  assert.equal(patched.hidden, true)
  const restored = await expectJson(await admin.api('/admin/races/' + oldA, {
    method: 'PATCH', body: { version: patched.version, hidden: false },
  }), 200)
  assert.equal(restored.id, newA)
  assert.equal(restored.hidden, false)

  // ---- 写接口：POST /api/v1/results body raceId 旧 UUID 解析为新短码 ----
  const result = await expectJson(await runner.api('/results', {
    method: 'POST',
    body: { raceId: oldA, raceName: '旧赛事成绩', status: 'finished' },
  }), 201)
  assert.equal(result.raceId, newA)
  const results = await expectJson(await runner.api('/results?raceId=' + oldA), 200)
  assert.equal(results.length, 1)
  assert.equal(results[0].raceId, newA)
  assert.equal(results[0].id, result.id)

  // ---- 写接口：评审 PUT /races/<old>/review 不 301，按映射落到新 id ----
  const review = await expectJson(await runner.api(`/races/${oldA}/review`, {
    method: 'PUT', body: { rating: 5, content: '赛道很棒' },
  }), 200)
  assert.equal(review.created, true)
  assert.equal(review.review.raceId, newA)
  {
    const res = await guest.api(`/races/${oldA}/reviews?limit=5&offset=0`)
    assert.equal(res.status, 301)
    assert.equal(res.headers.get('location'), `/api/v1/races/${newA}/reviews?limit=5&offset=0`)
    const page = await expectJson(await fetch(base + res.headers.get('location')), 200)
    assert.equal(page.raceId, newA)
    assert.equal(page.total, 1)
    assert.equal(page.reviews.length, 1)
    assert.equal(page.reviews[0].content, '赛道很棒')
  }
  {
    const res = await runner.api(`/races/${oldA}/result-stats?group=50K`)
    assert.equal(res.status, 301)
    assert.equal(res.headers.get('location'), `/api/v1/races/${newA}/result-stats?group=50K`)
    await expectJson(await runner.api(res.headers.get('location').replace('/api/v1', '')), 200)
  }
  // 管理端评价列表 query raceId 旧 UUID 解析（不 301）
  {
    const page = await expectJson(await admin.api('/admin/reviews?raceId=' + oldA), 200)
    assert.equal(page.total, 1)
    assert.equal(page.reviews[0].raceId, newA)
  }

  // ---- 写接口：个人赛事 POST/PUT/DELETE 与迁移 items 的旧 UUID 解析 ----
  {
    const created = await expectJson(await runner.api('/me/races', {
      method: 'POST', body: { raceId: oldA, selectedGroups: ['50K'] },
    }), 201)
    assert.equal(created.raceId, newA)
    const updated = await expectJson(await runner.api('/me/races/' + oldA, {
      method: 'PUT', body: { raceId: oldA, selectedGroups: [' 50K ', '100K', '100K'] },
    }), 200)
    assert.equal(updated.raceId, newA)
    assert.deepEqual(updated.selectedGroups, ['50K', '100K'])
    const list = await expectJson(await runner.api('/me/races'), 200)
    assert.equal(list.length, 1)
    assert.equal(list[0].raceId, newA)
    assert.equal((await runner.api('/me/races/' + oldA)).status, 405)
    const dry = await expectJson(await runner.api('/me/races/migrate/dry-run', {
      method: 'POST',
      body: {
        items: [
          { raceId: oldA, selectedGroups: ['50K', '100K'] },
          { raceId: 'shortrace', selectedGroups: ['10K'] },
        ],
      },
    }), 200)
    assert.deepEqual(dry.summary, { insert: 1, same: 1, overwrite: 0, invalid: 0 })
    assert.equal(dry.items[0].raceId, newA)
    assert.equal(dry.items[0].action, 'same')
    assert.equal(dry.items[1].raceId, 'shortrace')
    const applied = await expectJson(await runner.api('/me/races/migrate/apply', {
      method: 'POST', body: { items: [{ raceId: oldB, selectedGroups: ['30K'] }] },
    }), 200)
    assert.equal(applied.inserted, 1)
    const afterApply = await expectJson(await runner.api('/me/races'), 200)
    assert.ok(afterApply.some((item) => item.raceId === newB && item.selectedGroups[0] === '30K'))
    const deleted = await expectJson(await runner.api('/me/races/' + oldA, { method: 'DELETE' }), 200)
    assert.deepEqual(deleted, { deleted: true })
    const afterDelete = await expectJson(await runner.api('/me/races'), 200)
    assert.equal(afterDelete.some((item) => item.raceId === newA), false)
  }

  // ---- 写接口：装备清单 PUT body raceId 与 GET query raceId 解析 ----
  {
    const saved = await expectJson(await runner.api('/gear/checklist', {
      method: 'PUT', body: { raceId: oldA, group: '50K', item: '头灯', checked: true },
    }), 200)
    assert.deepEqual(saved, { raceId: newA, group: '50K', item: '头灯', checked: true })
    const checklist = await expectJson(await runner.api(`/gear/checklist?raceId=${oldA}&group=50K`), 200)
    assert.equal(checklist.raceId, newA)
    const stored = await database.query(
      `SELECT race_id FROM public.race_gear_checklist WHERE user_id=$1 AND item='头灯'`, [runnerId],
    )
    assert.deepEqual(stored.rows.map((row) => row.race_id), [newA])
  }

  // ---- 相册 GET query raceId 解析：旧 UUID 查询能命中已按新短码存储的照片 ----
  await database.query(
    `INSERT INTO public.race_photos(user_id,race_id,object_key,content_type,byte_size)
     VALUES($1,$2,'photos/00000000-0000-4000-8000-000000000000/00000000-0000-4000-8000-000000000001.png','image/png',10)`,
    [runnerId, newA],
  )
  {
    const photos = await expectJson(await runner.api('/race-photos?raceId=' + oldA), 200)
    assert.equal(photos.length, 1)
    assert.equal(photos[0].raceId, newA)
  }
})

test('赛事新建短码：管理端连续 100 次新建不冲突、AI 导入幂等生成短码', async (t) => {
  const database = await fixture()
  const port = Number(process.env.RACE_SHORT_ID_CREATE_TEST_PORT || 18842)
  const base = 'http://127.0.0.1:' + port
  const distRoot = makeDist()
  const child = await bootServer(database, port, distRoot)
  t.after(async () => {
    await stopServer(child)
    await database.close()
    rmSync(distRoot, { recursive: true, force: true })
  })

  const admin = makeClient(base)
  await expectJson(await admin.api('/auth/setup', {
    method: 'POST', body: { username: 'admin', password: 'AdminPassphrase-2026!' },
  }), 200)

  const adminInput = (name, extra = {}) => ({
    name,
    location: '杭州',
    type: 'trail',
    status: 'open',
    date: '2028-05-12',
    deadline: '2028-05-01',
    groups: [{ name: '50K' }],
    note: '内部备注',
    ...extra,
  })

  // AI 导入：新建生成 8 位短码；相同身份重复导入返回同一短码且不新增赛事。
  const keyRecord = await expectJson(await admin.api('/admin/ai-import-keys', {
    method: 'POST', body: { label: 'short-id-bot' },
  }), 201)
  const importPayload = {
    name: 'AI 短码赛事',
    location: '杭州',
    type: 'trail',
    status: 'open',
    date: '2028-05-12',
    deadline: '2028-05-01',
    sourceUrl: 'https://example.gov/ai-short-id',
    groups: [{ name: '50K' }, { name: '100K' }],
  }
  async function aiImport(body) {
    return fetch(base + '/api/v1/admin/races/ai-import', {
      method: 'POST',
      redirect: 'manual',
      headers: {
        origin: base,
        authorization: `Bearer ${keyRecord.key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })
  }
  const firstImport = await expectJson(await aiImport(importPayload), 201)
  assert.match(firstImport.id, SHORT_ID_PATTERN)
  assert.equal(firstImport.id.length, 8)
  assert.equal(firstImport.id.includes('-'), false)
  const secondImport = await expectJson(await aiImport({
    ...importPayload, deadline: '2028-04-20', sourceName: '赛事官网',
  }), 201)
  assert.equal(secondImport.id, firstImport.id)
  const importedCount = (await database.query(
    "SELECT count(*)::int AS count FROM public.races WHERE name='AI 短码赛事'",
  )).rows[0].count
  assert.equal(importedCount, 1)

  // 管理端连续新建 100 次：id 全部为 8 位合法短码、无连字符、互不冲突；客户端传入的 id 被忽略。
  const createdIds = new Set()
  for (let index = 0; index < 100; index += 1) {
    const created = await expectJson(await admin.api('/admin/races', {
      method: 'POST',
      body: adminInput(`批量短码赛事 ${index}`, index === 0 ? { id: 'client-supplied-id' } : {}),
    }), 201)
    assert.match(created.id, SHORT_ID_PATTERN, `第 ${index + 1} 个 id 非法：${created.id}`)
    assert.equal(created.id.length, 8)
    assert.equal(created.id.includes('-'), false)
    assert.notEqual(created.id, 'client-supplied-id')
    assert.notEqual(created.id, firstImport.id)
    createdIds.add(created.id)
  }
  assert.equal(createdIds.size, 100)
  const dbCount = (await database.query(
    "SELECT count(*)::int AS count FROM public.races WHERE name LIKE '批量短码赛事 %'",
  )).rows[0].count
  assert.equal(dbCount, 100)
  const legacyResidue = (await database.query(
    `SELECT count(*)::int AS count FROM public.races
     WHERE id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'`,
  )).rows[0].count
  assert.equal(legacyResidue, 0)
})
