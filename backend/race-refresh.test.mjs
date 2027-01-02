import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { fixture } from './fixture.mjs'

const ADMIN_USERNAME = 'raceadmin'
const ADMIN_PASSWORD = 'AdminPassphrase-2026!'
const RUNNER_PASSWORD = 'RunnerPassword-2026!'
const PORT = Number(process.env.RACE_REFRESH_TEST_PORT || 18861)
const BASE = 'http://127.0.0.1:' + PORT
const ISO_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

async function expectJson(res, expectedStatus) {
  const text = await res.text()
  assert.equal(res.status, expectedStatus, text)
  return text ? JSON.parse(text) : null
}

function makeClient(base) {
  const state = { cookie: '' }
  async function send(path, {
    method = 'GET',
    body,
    cookie = state.cookie,
    headers = {},
    contentType,
  } = {}) {
    const hasBody = body !== undefined
    const res = await fetch(base + path, {
      method,
      redirect: 'manual',
      headers: {
        origin: base,
        ...(cookie ? { cookie } : {}),
        ...(hasBody || contentType ? { 'Content-Type': contentType || 'application/json' } : {}),
        ...headers,
      },
      body: hasBody ? JSON.stringify(body) : undefined,
    })
    const setCookie = res.headers.get('set-cookie')
    if (setCookie) state.cookie = setCookie.split(';')[0]
    return res
  }
  return {
    state,
    send,
    api(path, options) {
      return send('/api/v1' + path, options)
    },
    async call(path, method = 'GET', body, expectedStatus = 200) {
      return expectJson(await send('/api/v1' + path, { method, body }), expectedStatus)
    },
  }
}

async function boot(t) {
  const database = await fixture()
  const child = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
    env: { ...database.env, PORT: String(PORT) },
    windowsHide: true,
  })
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => { throw Error('服务未启动') }),
  ])
  t.after(async () => {
    if (child?.exitCode === null && child?.signalCode === null) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
    await database.close()
  })

  const admin = makeClient(BASE)
  await expectJson(await admin.api('/auth/setup', {
    method: 'POST', body: { username: ADMIN_USERNAME, password: ADMIN_PASSWORD },
  }), 200)
  const runner = makeClient(BASE)
  await expectJson(await runner.api('/auth/register', {
    method: 'POST',
    body: {
      username: 'refreshrunner', password: RUNNER_PASSWORD,
      confirmPassword: RUNNER_PASSWORD, nickname: '刷新跑者', consent: true,
    },
  }), 201)
  const guest = makeClient(BASE)
  const executor = makeClient(BASE)
  const keyRecord = await admin.call('/admin/ai-import-keys', 'POST', { label: 'refresh-bot' }, 201)
  const apiKey = keyRecord.key

  async function createRace(overrides = {}) {
    return admin.call('/admin/races', 'POST', {
      name: '刷新测试越野',
      location: '杭州',
      type: 'trail',
      status: 'open',
      date: '2028-05-12',
      deadline: '2028-05-01',
      officialUrl: 'https://example.org/signup',
      sourceUrl: 'https://example.org/source',
      description: '旧简介',
      groups: [{ name: '50K', code: '50K', distance: '50', elevation: '2000', cutoff: '10', fee: '500' }],
      ...overrides,
    }, 201)
  }
  function resultApi(path, { method = 'GET', body, key = apiKey } = {}) {
    return executor.api(path, {
      method,
      body,
      headers: key ? { authorization: 'Bearer ' + key } : {},
    })
  }
  return { database, admin, runner, guest, executor, apiKey, createRace, resultApi }
}

const READY_CANDIDATE = {
  name: '刷新后越野',
  location: '宁波',
  type: 'trail',
  status: 'open',
  date: '2028-06-11',
  deadline: '2028-05-20T18:00',
  officialUrl: 'https://example.org/new-signup',
  sourceUrl: 'https://example.org/new-source',
  description: '新简介',
  fee: '300',
  groups: [
    { name: '50K', distance: '50', elevation: '2200', cutoff: '6', startTime: '07:00', fee: '300', capacity: '200', qualifying: 'ITRA 2' },
    { name: '25K', distance: '25', elevation: '1000', cutoff: '4', fee: '200', capacity: '100' },
  ],
}

test('刷新请求：创建/复用/并发去重、执行器鉴权与列表、权限与索引约束', async (t) => {
  const { database, admin, runner, guest, apiKey, createRace, resultApi } = await boot(t)
  const raceA = await createRace({ name: '刷新测试 A' })
  const raceB = await createRace({ name: '刷新测试 B', date: '2028-07-12', deadline: '2028-07-01' })
  assert.match(raceA.id, /^[a-z2-9]{8}$/)

  // 未登录/跑者访问管理端 4 个接口：401 / 403。
  const someRequestId = randomUUID()
  for (const [method, path, body] of [
    ['POST', `/admin/races/${raceA.id}/refresh-requests`, undefined],
    ['GET', `/admin/races/${raceA.id}/refresh-requests/${someRequestId}`, undefined],
    ['POST', `/admin/races/${raceA.id}/refresh-requests/${someRequestId}/apply`, {}],
    ['POST', `/admin/races/${raceA.id}/refresh-requests/${someRequestId}/dismiss`, undefined],
  ]) {
    const unauth = await guest.api(path, { method, body })
    assert.equal(unauth.status, 401, `${method} ${path}`)
    assert.equal(Boolean((await unauth.json()).error), true)
    const forbidden = await runner.api(path, { method, body })
    assert.equal(forbidden.status, 403, `${method} ${path}`)
    assert.match((await forbidden.json()).error, /仅管理员/)
  }

  // 创建请求 → pending；重复 POST 复用同一 requestId；requested_by 记录管理员用户名。
  const created = await admin.call(`/admin/races/${raceA.id}/refresh-requests`, 'POST', undefined, 201)
  assert.equal(created.status, 'pending')
  assert.equal(created.reused, false)
  assert.match(created.requestId, /^[0-9a-f-]{36}$/)
  const reused = await admin.call(`/admin/races/${raceA.id}/refresh-requests`, 'POST', undefined, 200)
  assert.equal(reused.requestId, created.requestId)
  assert.equal(reused.status, 'pending')
  assert.equal(reused.reused, true)
  const stored = (await database.query(
    'SELECT race_id, requested_by, status, payload, source_name, source_url, error FROM public.race_refresh_requests WHERE id=$1',
    [created.requestId],
  )).rows
  assert.equal(stored.length, 1)
  assert.equal(stored[0].race_id, raceA.id)
  assert.equal(stored[0].requested_by, ADMIN_USERNAME)
  assert.equal(stored[0].status, 'pending')
  assert.equal(stored[0].payload, null)
  assert.equal(stored[0].source_name, '')
  assert.equal(stored[0].source_url, '')
  assert.equal(stored[0].error, '')

  // 赛事不存在 → 404。
  const missing = await admin.api('/admin/races/__missing__/refresh-requests', { method: 'POST' })
  assert.equal(missing.status, 404)
  assert.equal(Boolean((await missing.json()).error), true)

  // 并发两个 POST：只落一行，两者返回同一 requestId。
  const raceC = await createRace({ name: '刷新测试 C', date: '2028-08-12', deadline: '2028-08-01' })
  const concurrent = await Promise.all([
    admin.api(`/admin/races/${raceC.id}/refresh-requests`, { method: 'POST' }),
    admin.api(`/admin/races/${raceC.id}/refresh-requests`, { method: 'POST' }),
  ])
  const concurrentBodies = await Promise.all(concurrent.map((res) => expectJson(res, res.status)))
  assert.deepEqual(concurrent.map((res) => res.status).sort(), [200, 201])
  assert.equal(concurrentBodies[0].requestId, concurrentBodies[1].requestId)
  assert.equal(concurrentBodies[0].status, 'pending')
  assert.equal(concurrentBodies[1].status, 'pending')
  const raceCRows = (await database.query(
    'SELECT count(*)::int AS count FROM public.race_refresh_requests WHERE race_id=$1', [raceC.id],
  )).rows[0].count
  assert.equal(raceCRows, 1)

  // 执行器列表：无 key / 错误 key / 仅管理员 session → 401 Invalid API key（session 不作备用认证）。
  const execPath = '/admin/races/refresh-requests?status=pending'
  const noKey = await guest.api(execPath)
  assert.equal(noKey.status, 401)
  assert.deepEqual(await noKey.json(), { error: 'Invalid API key' })
  const adminSessionNoKey = await admin.api(execPath)
  assert.equal(adminSessionNoKey.status, 401)
  assert.deepEqual(await adminSessionNoKey.json(), { error: 'Invalid API key' })
  const wrongKey = await resultApi(execPath, { key: '0'.repeat(64) })
  assert.equal(wrongKey.status, 401)
  assert.deepEqual(await wrongKey.json(), { error: 'Invalid API key' })

  const listed = await resultApi(execPath)
  assert.equal(listed.status, 200)
  const { requests } = await listed.json()
  const requestIds = requests.map((item) => item.requestId)
  assert.ok(requestIds.includes(created.requestId))
  assert.ok(requestIds.includes(concurrentBodies[0].requestId))
  for (let i = 1; i < requests.length; i += 1)
    assert.ok(new Date(requests[i - 1].createdAt) <= new Date(requests[i].createdAt))
  const entry = requests.find((item) => item.requestId === created.requestId)
  assert.equal(entry.raceId, raceA.id)
  assert.equal(entry.status, 'pending')
  assert.equal(entry.requestedBy, ADMIN_USERNAME)
  assert.match(entry.createdAt, ISO_PATTERN)
  assert.equal(entry.race.id, raceA.id)
  assert.equal(entry.race.name, '刷新测试 A')
  assert.equal(entry.race.version, 1)
  assert.equal(entry.race.form.name, '刷新测试 A')
  assert.equal(entry.race.form.location, '杭州')
  assert.ok(Array.isArray(entry.race.form.groups) && entry.race.form.groups.length === 1)

  // 默认 status=pending；非法 status → 422；无匹配状态返回空数组。
  const defaultListed = await resultApi('/admin/races/refresh-requests')
  assert.equal(defaultListed.status, 200)
  assert.ok((await defaultListed.json()).requests.length >= 2)
  const invalidStatus = await resultApi('/admin/races/refresh-requests?status=running')
  assert.equal(invalidStatus.status, 422)
  assert.equal(Boolean((await invalidStatus.json()).error), true)
  const emptyStatus = await resultApi('/admin/races/refresh-requests?status=applied')
  assert.equal(emptyStatus.status, 200)
  assert.deepEqual(await emptyStatus.json(), { requests: [] })

  // 执行器 result 无 key / 仅管理员 session → 401 Invalid API key。
  const resultPath = `/admin/races/${raceA.id}/refresh-requests/${created.requestId}/result`
  for (const res of [
    await guest.api(resultPath, { method: 'POST', body: { error: 'x' } }),
    await admin.api(resultPath, { method: 'POST', body: { error: 'x' } }),
  ]) {
    assert.equal(res.status, 401)
    assert.deepEqual(await res.json(), { error: 'Invalid API key' })
  }

  // 部分唯一索引：同一 race 再插入一条 pending 触发 23505；其他状态可多行并存。
  await assert.rejects(
    () => database.query(
      `INSERT INTO public.race_refresh_requests(race_id, status) VALUES($1, 'pending')`, [raceA.id],
    ),
    (error) => error.code === '23505',
  )
  await assert.rejects(
    () => database.query(
      `INSERT INTO public.race_refresh_requests(race_id, status) VALUES($1, 'ready')`, [raceA.id],
    ),
    (error) => error.code === '23505',
  )
  for (const status of ['applied', 'dismissed', 'failed']) {
    await database.query(
      `INSERT INTO public.race_refresh_requests(race_id, status) VALUES($1, $2)`, [raceA.id, status],
    )
  }
  assert.equal((await database.query(
    'SELECT count(*)::int AS count FROM public.race_refresh_requests WHERE race_id=$1', [raceA.id],
  )).rows[0].count, 4)
  assert.equal(apiKey.length, 64)
})

test('刷新请求完整流程：执行器回填、不写 races、apply 覆盖与乐观锁、dismiss、失败回填', async (t) => {
  const { database, admin, createRace, resultApi } = await boot(t)
  const raceA = await createRace()
  await database.query("UPDATE public.race_editor SET review_status='reviewed' WHERE race_id=$1", [raceA.id])
  const racePath = `/admin/races/${raceA.id}`
  const beforeResult = await admin.call(racePath)
  assert.equal(beforeResult.reviewStatus, 'reviewed')
  assert.equal(beforeResult.version, 1)

  // 创建请求 → pending。
  const created = await admin.call(`${racePath}/refresh-requests`, 'POST', undefined, 201)
  const requestPath = `${racePath}/refresh-requests/${created.requestId}`
  const pending = await admin.call(requestPath)
  assert.equal(pending.requestId, created.requestId)
  assert.equal(pending.status, 'pending')
  assert.equal(pending.payload, undefined)
  assert.equal(pending.raceVersion, undefined)
  assert.equal(pending.sourceName, '')
  assert.equal(pending.sourceUrl, '')
  assert.equal(pending.error, '')
  assert.match(pending.createdAt, ISO_PATTERN)
  assert.match(pending.updatedAt, ISO_PATTERN)

  // 执行器 result 校验失败（422）：请求保持 pending 可重试，赛事不变。
  const invalid = await resultApi(`${requestPath}/result`, {
    method: 'POST',
    body: { payload: { name: '', location: '宁波', type: 'trail', status: 'open', date: '2028-06-11', deadline: '2028-05-01', groups: [] } },
  })
  assert.equal(invalid.status, 422)
  assert.equal(Boolean((await invalid.json()).error), true)
  assert.equal((await admin.call(requestPath)).status, 'pending')
  assert.deepEqual(await admin.call(racePath), beforeResult)

  // 执行器回填成功：validate 归一化（cutoff '6' → '6 小时'），source_name/source_url 保存，status=ready。
  const ready = await resultApi(`${requestPath}/result`, {
    method: 'POST',
    body: {
      payload: READY_CANDIDATE,
      sourceName: '赛事官网',
      sourceUrl: 'https://example.org/new-source-page',
    },
  })
  assert.equal(ready.status, 200)
  assert.deepEqual(await ready.json(), {
    requestId: created.requestId,
    status: 'ready',
    sourceName: '赛事官网',
    sourceUrl: 'https://example.org/new-source-page',
  })

  // races 表未被修改（payload / version / 更新时间一致）。
  const afterResult = await admin.call(racePath)
  assert.deepEqual(afterResult, beforeResult)
  const raceRowAfterResult = (await database.query(
    'SELECT name, source_name, updated_at FROM public.races WHERE id=$1', [raceA.id],
  )).rows[0]
  assert.equal(raceRowAfterResult.name, '刷新测试越野')
  const storedRequest = (await database.query(
    `SELECT status, payload, source_name, source_url, error FROM public.race_refresh_requests WHERE id=$1`,
    [created.requestId],
  )).rows[0]
  assert.equal(storedRequest.status, 'ready')
  assert.equal(storedRequest.source_name, '赛事官网')
  assert.equal(storedRequest.source_url, 'https://example.org/new-source-page')
  assert.equal(storedRequest.error, '')
  assert.equal(storedRequest.payload.form.groups[0].cutoff, '6 小时')
  assert.equal(storedRequest.payload.form.groups[1].cutoff, '4 小时')
  assert.equal(storedRequest.payload.form.sourceType, 'AI 抓取')
  assert.equal(storedRequest.payload.form.aiFetched, undefined)

  // GET ready 详情带 payload 与当前 raceVersion。
  const readyDetail = await admin.call(requestPath)
  assert.equal(readyDetail.status, 'ready')
  assert.equal(readyDetail.raceVersion, 1)
  assert.equal(readyDetail.sourceName, '赛事官网')
  assert.equal(readyDetail.sourceUrl, 'https://example.org/new-source-page')
  assert.equal(readyDetail.payload.form.name, '刷新后越野')
  assert.equal(readyDetail.payload.form.groups[0].cutoff, '6 小时')
  assert.equal(readyDetail.payload.manual, true)
  assert.equal(readyDetail.payload.demo, false)

  // apply 带错误 version → 409，赛事未变，请求保持 ready 可重试。
  const staleApply = await admin.api(`${requestPath}/apply`, { method: 'POST', body: { version: 99 } })
  assert.equal(staleApply.status, 409)
  assert.deepEqual(await staleApply.json(), { error: '赛事数据已被修改，请刷新后重试' })
  assert.deepEqual(await admin.call(racePath), beforeResult)
  assert.equal((await admin.call(requestPath)).status, 'ready')

  // apply 正确 version → 覆盖赛事，reviewStatus 保持原值，sourceType/source 为 AI 抓取，version+1。
  const applied = await admin.call(`${requestPath}/apply`, 'POST', { version: 1 }, 200)
  assert.equal(applied.id, raceA.id)
  assert.equal(applied.name, '刷新后越野')
  assert.equal(applied.date, '2028-06-11')
  assert.equal(applied.location, '宁波')
  assert.equal(applied.description, '新简介')
  assert.equal(applied.form.name, '刷新后越野')
  assert.equal(applied.form.location, '宁波')
  assert.equal(applied.form.description, '新简介')
  assert.equal(applied.form.officialUrl, 'https://example.org/new-signup')
  assert.equal(applied.form.sourceUrl, 'https://example.org/new-source')
  assert.equal(applied.form.sourceType, 'AI 抓取')
  assert.equal(applied.reviewStatus, 'reviewed')
  assert.equal(applied.source, 'AI 抓取')
  assert.equal(applied.version, 2)
  assert.equal(applied.form.groups.length, 2)
  assert.deepEqual(applied.form.groups.map((group) => group.name), ['50K', '25K'])
  assert.equal(applied.groups.length, 2)
  assert.equal(applied.form.groups[0].cutoff, '6 小时')
  assert.equal(applied.form.deadline, '2028-05-20T18:00')
  assert.match(applied.updated, ISO_PATTERN)
  assert.equal(applied.sourceTime, applied.updated.slice(0, 10))

  // DB 与 GET 详情一致；source_name 为 AI 抓取；review_status 保持 reviewed；请求置 applied。
  const raceDb = (await database.query(
    'SELECT name, location, source_name FROM public.races WHERE id=$1', [raceA.id],
  )).rows[0]
  assert.deepEqual(raceDb, { name: '刷新后越野', location: '宁波', source_name: 'AI 抓取' })
  const editorDb = (await database.query(
    'SELECT version, review_status FROM public.race_editor WHERE race_id=$1', [raceA.id],
  )).rows[0]
  assert.deepEqual(editorDb, { version: 2, review_status: 'reviewed' })
  assert.deepEqual(await admin.call(racePath), applied)
  const publicRace = await admin.call(`/races/${raceA.id}`)
  assert.equal(publicRace.name, '刷新后越野')
  assert.equal(publicRace.description, '新简介')
  const appliedRequest = (await database.query(
    'SELECT status, applied_at, updated_at FROM public.race_refresh_requests WHERE id=$1', [created.requestId],
  )).rows[0]
  assert.equal(appliedRequest.status, 'applied')
  assert.ok(appliedRequest.applied_at instanceof Date)
  assert.ok(appliedRequest.updated_at instanceof Date)
  const appliedDetail = await admin.call(requestPath)
  assert.equal(appliedDetail.status, 'applied')
  assert.equal(appliedDetail.payload, undefined)
  assert.equal(appliedDetail.raceVersion, undefined)
  assert.equal(appliedDetail.sourceName, '赛事官网')

  // 再次 apply → 409，不改赛事。
  const reapply = await admin.api(`${requestPath}/apply`, { method: 'POST', body: { version: 2 } })
  assert.equal(reapply.status, 409)
  assert.deepEqual(await reapply.json(), { error: '该抓取结果当前不可覆盖，请重新抓取' })
  assert.deepEqual(await admin.call(racePath), applied)

  // dismiss 已 applied：幂等返回 200 当前状态，不改写 applied 记录。
  const appliedAtBefore = appliedRequest.applied_at.toISOString()
  const dismissApplied = await admin.call(`${requestPath}/dismiss`, 'POST', undefined, 200)
  assert.deepEqual(dismissApplied, { requestId: created.requestId, status: 'applied' })
  const appliedAfterDismiss = (await database.query(
    'SELECT status, applied_at FROM public.race_refresh_requests WHERE id=$1', [created.requestId],
  )).rows[0]
  assert.equal(appliedAfterDismiss.status, 'applied')
  assert.equal(appliedAfterDismiss.applied_at.toISOString(), appliedAtBefore)
  assert.deepEqual(await admin.call(racePath), applied)

  // 已 applied 释放唯一槽位：可新建 pending 请求；dismiss → dismissed 幂等，且不写赛事。
  const second = await admin.call(`${racePath}/refresh-requests`, 'POST', undefined, 201)
  assert.equal(second.status, 'pending')
  const dismissed = await admin.call(`${racePath}/refresh-requests/${second.requestId}/dismiss`, 'POST', undefined, 200)
  assert.deepEqual(dismissed, { requestId: second.requestId, status: 'dismissed' })
  const dismissedAgain = await admin.call(`${racePath}/refresh-requests/${second.requestId}/dismiss`, 'POST', undefined, 200)
  assert.deepEqual(dismissedAgain, { requestId: second.requestId, status: 'dismissed' })
  assert.deepEqual(await admin.call(racePath), applied)
  // dismiss 后可以再次新建 pending（部分唯一索引释放）。
  const third = await admin.call(`${racePath}/refresh-requests`, 'POST', undefined, 201)
  assert.equal(third.status, 'pending')
  assert.notEqual(third.requestId, second.requestId)

  // 空 body / 无 content-type 的 apply：按 {} 处理，使用当前 version；候选缺省 sourceName 为「AI 抓取」。
  const thirdPath = `${racePath}/refresh-requests/${third.requestId}`
  const minimalCandidate = {
    name: '无版本覆盖越野', location: '杭州', type: 'trail', status: 'open',
    date: '2028-09-11', deadline: '2028-09-01', groups: [{ name: '10K', distance: '10' }],
  }
  const thirdReady = await resultApi(`${thirdPath}/result`, { method: 'POST', body: { payload: minimalCandidate } })
  assert.equal(thirdReady.status, 200)
  assert.deepEqual(await thirdReady.json(), {
    requestId: third.requestId, status: 'ready', sourceName: 'AI 抓取', sourceUrl: '',
  })
  const emptyBodyApply = await admin.send(`/api/v1${thirdPath}/apply`, { method: 'POST' })
  const emptyBodyApplied = await expectJson(emptyBodyApply, 200)
  assert.equal(emptyBodyApplied.name, '无版本覆盖越野')
  assert.equal(emptyBodyApplied.version, 3)
  assert.equal(emptyBodyApplied.reviewStatus, 'reviewed')
  assert.equal(emptyBodyApplied.source, 'AI 抓取')

  // 赛事不匹配 / 请求不存在 → 404。
  const raceB = await createRace({ name: '刷新测试 B', date: '2028-10-11', deadline: '2028-10-01' })
  const mismatched = await admin.api(`/admin/races/${raceB.id}/refresh-requests/${created.requestId}`)
  assert.equal(mismatched.status, 404)
  assert.equal(Boolean((await mismatched.json()).error), true)
  const missingRequest = await admin.api(`/admin/races/${raceB.id}/refresh-requests/${randomUUID()}`)
  assert.equal(missingRequest.status, 404)
  const missingDismiss = await admin.api(`/admin/races/${raceB.id}/refresh-requests/${randomUUID()}/dismiss`, { method: 'POST' })
  assert.equal(missingDismiss.status, 404)
  const missingApply = await admin.api(`/admin/races/${raceB.id}/refresh-requests/${randomUUID()}/apply`, { method: 'POST', body: {} })
  assert.equal(missingApply.status, 404)

  // 执行器失败回填：{ error } → failed + error 文本、payload=NULL，不改赛事；之后新建请求释放槽位。
  const raceBPath = `/admin/races/${raceB.id}`
  const raceBBefore = await admin.call(raceBPath)
  const failedRequest = await admin.call(`${raceBPath}/refresh-requests`, 'POST', undefined, 201)
  const failedPath = `${raceBPath}/refresh-requests/${failedRequest.requestId}`
  const failResult = await resultApi(`${failedPath}/result`, { method: 'POST', body: { error: '来源页面无法访问' } })
  assert.equal(failResult.status, 200)
  assert.deepEqual(await failResult.json(), { requestId: failedRequest.requestId, status: 'failed' })
  const failedRow = (await database.query(
    'SELECT status, error, payload FROM public.race_refresh_requests WHERE id=$1', [failedRequest.requestId],
  )).rows[0]
  assert.deepEqual(failedRow, { status: 'failed', error: '来源页面无法访问', payload: null })
  assert.deepEqual(await admin.call(raceBPath), raceBBefore)
  const failedDetail = await admin.call(failedPath)
  assert.equal(failedDetail.status, 'failed')
  assert.equal(failedDetail.error, '来源页面无法访问')
  assert.equal(failedDetail.payload, undefined)
  assert.equal(failedDetail.raceVersion, undefined)
  // 失败后请求不可再回填，也不可 apply。
  const failAgain = await resultApi(`${failedPath}/result`, { method: 'POST', body: { error: '再次失败' } })
  assert.equal(failAgain.status, 409)
  assert.equal(Boolean((await failAgain.json()).error), true)
  const applyFailed = await admin.api(`${failedPath}/apply`, { method: 'POST', body: {} })
  assert.equal(applyFailed.status, 409)
  assert.deepEqual(await applyFailed.json(), { error: '该抓取结果当前不可覆盖，请重新抓取' })

  // failed 后允许新建请求；error 超长截断到 2000 字符。
  const retryRequest = await admin.call(`${raceBPath}/refresh-requests`, 'POST', undefined, 201)
  assert.equal(retryRequest.status, 'pending')
  const longFail = await resultApi(`${raceBPath}/refresh-requests/${retryRequest.requestId}/result`, {
    method: 'POST', body: { error: 'e'.repeat(2500) },
  })
  assert.equal(longFail.status, 200)
  assert.equal((await longFail.json()).status, 'failed')
  const longError = (await database.query(
    'SELECT error FROM public.race_refresh_requests WHERE id=$1', [retryRequest.requestId],
  )).rows[0].error
  assert.equal(longError.length, 2000)
  // 空白 error 视为无效，422 且请求保持 pending；这里用新请求验证。
  const blankRequest = await admin.call(`${raceBPath}/refresh-requests`, 'POST', undefined, 201)
  const blankError = await resultApi(`${raceBPath}/refresh-requests/${blankRequest.requestId}/result`, {
    method: 'POST', body: { error: '   ' },
  })
  assert.equal(blankError.status, 422)
  assert.equal((await admin.call(`${raceBPath}/refresh-requests/${blankRequest.requestId}`)).status, 'pending')
})

test('旧 UUID 赛事 id 访问刷新路由：写请求按映射解析、管理端 GET 301 到新短码', async (t) => {
  const { database, admin, createRace, resultApi } = await boot(t)
  const race = await createRace({ name: '旧 UUID 刷新赛事' })
  const oldId = '44444444-4444-4444-8444-444444444444'
  await database.query(
    'INSERT INTO public.race_id_redirects(old_id, new_id) VALUES($1, $2)', [oldId, race.id],
  )

  // POST 创建：不 301，按映射解析到新短码。
  const created = await admin.call(`/admin/races/${oldId}/refresh-requests`, 'POST', undefined, 201)
  assert.equal(created.status, 'pending')
  const storedRaceId = (await database.query(
    'SELECT race_id FROM public.race_refresh_requests WHERE id=$1', [created.requestId],
  )).rows[0].race_id
  assert.equal(storedRaceId, race.id)

  // 管理端 GET 详情：未登录 401；管理员 301 到新短码路径并保留 query。
  const unauth = await fetch(`${BASE}/api/v1/admin/races/${oldId}/refresh-requests/${created.requestId}`, {
    headers: { origin: BASE }, redirect: 'manual',
  })
  assert.equal(unauth.status, 401)
  assert.equal(unauth.headers.get('location'), null)
  const redirect = await admin.api(`/admin/races/${oldId}/refresh-requests/${created.requestId}?x=1`)
  assert.equal(redirect.status, 301)
  const location = redirect.headers.get('location')
  assert.equal(location, `/api/v1/admin/races/${race.id}/refresh-requests/${created.requestId}?x=1`)
  const followed = await admin.api(location.replace('/api/v1', ''))
  assert.equal(followed.status, 200)
  const detail = await expectJson(followed, 200)
  assert.equal(detail.requestId, created.requestId)
  assert.equal(detail.status, 'pending')

  // 执行器 result 与管理员 apply 以旧 UUID 写入均按映射改写到新短码。
  const ready = await resultApi(`/admin/races/${oldId}/refresh-requests/${created.requestId}/result`, {
    method: 'POST',
    body: {
      payload: {
        name: '旧 UUID 覆盖后', location: '杭州', type: 'trail', status: 'open',
        date: '2028-11-11', deadline: '2028-11-01', groups: [{ name: '10K', distance: '10' }],
      },
    },
  })
  assert.equal(ready.status, 200)
  assert.equal((await ready.json()).status, 'ready')
  const applied = await admin.call(`/admin/races/${oldId}/refresh-requests/${created.requestId}/apply`, 'POST', undefined, 200)
  assert.equal(applied.id, race.id)
  assert.equal(applied.name, '旧 UUID 覆盖后')
})

test('迁移幂等：down/up 可重复执行，状态约束与部分唯一索引生效', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  const upSql = readFileSync(new URL('./race-refresh-up.sql', import.meta.url), 'utf8')
  const downSql = readFileSync(new URL('./race-refresh-down.sql', import.meta.url), 'utf8')
  for (const sql of [upSql, downSql]) {
    assert.match(sql, /BEGIN;/)
    assert.match(sql, /COMMIT;/)
    assert.match(sql, /SET LOCAL lock_timeout = '2s'/)
    assert.match(sql, /SET LOCAL statement_timeout = '\d+s'/)
  }

  await database.query(downSql)
  await database.query(downSql)
  assert.equal((await database.query(
    `SELECT to_regclass('public.race_refresh_requests') AS name`,
  )).rows[0].name, null)
  await database.query(upSql)
  await database.query(upSql)
  assert.ok((await database.query(
    `SELECT to_regclass('public.race_refresh_requests') AS name`,
  )).rows[0].name)

  const indexes = (await database.query(
    `SELECT indexname FROM pg_indexes
     WHERE schemaname='public' AND tablename='race_refresh_requests' ORDER BY indexname`,
  )).rows.map((row) => row.indexname)
  assert.ok(indexes.includes('race_refresh_requests_race_status_idx'))
  assert.ok(indexes.includes('race_refresh_requests_active_idx'))

  await database.query(
    `INSERT INTO public.races(id,name,name_norm,race_type,status,event_date,location,region)
     VALUES('refresh1','迁移索引赛事','迁移索引赛事','trail','open','2028-05-01','杭州','浙江')`,
  )
  await database.query(
    `INSERT INTO public.race_refresh_requests(race_id, status) VALUES('refresh1','pending')`,
  )
  await assert.rejects(
    () => database.query(
      `INSERT INTO public.race_refresh_requests(race_id, status) VALUES('refresh1','ready')`,
    ),
    (error) => error.code === '23505',
  )
  await database.query(
    `INSERT INTO public.race_refresh_requests(race_id, status) VALUES('refresh1','dismissed')`,
  )
  await database.query(
    `INSERT INTO public.race_refresh_requests(race_id, status) VALUES('refresh1','dismissed')`,
  )
  await assert.rejects(
    () => database.query(
      `INSERT INTO public.race_refresh_requests(race_id, status) VALUES('refresh1','running')`,
    ),
    (error) => error.code === '23514',
  )
  // 删除赛事时级联删除请求。
  await database.query(`DELETE FROM public.races WHERE id='refresh1'`)
  assert.equal((await database.query(
    `SELECT count(*)::int AS count FROM public.race_refresh_requests`,
  )).rows[0].count, 0)
})
