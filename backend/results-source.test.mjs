import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { fixture } from './fixture.mjs'
import {
  RESULT_SOURCES,
  buildResultInput,
  normalizeSourceUrl,
  resolveResultSource,
  shanghaiDate,
  sourceHost,
} from './results.mjs'
import { assertResultsSchema } from './results-schema.mjs'

const SOURCE_URL_MESSAGE = '来源链接需为 http/https 地址且不超过 500 个字符。'

test('来源字段纯逻辑：normalizeSourceUrl、sourceHost、shanghaiDate 与 resolveResultSource 规则', () => {
  assert.deepEqual(RESULT_SOURCES, ['manual', 'ai_import', 'web_import'])
  assert.equal(normalizeSourceUrl('  https://example.com/a?b=1  '), 'https://example.com/a?b=1')
  assert.equal(normalizeSourceUrl('http://example.com'), 'http://example.com')
  assert.equal(normalizeSourceUrl(''), '')
  assert.equal(normalizeSourceUrl('   '), '')
  for (const bad of [
    123, null, undefined, {}, [], 'ftp://example.com/a', 'javascript:alert(1)', 'not-a-url',
    '/relative', 'https://user:pass@example.com/a', 'https://user@example.com/a',
    'http://example.com/' + 'a'.repeat(500),
  ]) {
    assert.throws(() => normalizeSourceUrl(bad), (error) => {
      assert.equal(error.status, 422)
      assert.equal(error.message, SOURCE_URL_MESSAGE)
      return true
    }, JSON.stringify(bad))
  }
  assert.equal(normalizeSourceUrl('https://example.com/' + 'a'.repeat(500 - 'https://example.com/'.length)).length, 500)

  assert.equal(sourceHost('https://www.Example.com:443/a'), 'example.com')
  assert.equal(sourceHost(new URL('https://sub.example.com/a')), 'sub.example.com')

  assert.equal(shanghaiDate(new Date('2026-12-31T15:59:59Z')), '2026-12-31')
  assert.equal(shanghaiDate(new Date('2026-12-31T16:00:00Z')), '2027-01-01')
  assert.equal(shanghaiDate(new Date('2026-01-01T00:00:00+08:00')), '2026-01-01')

  // 创建：非空 URL → web_import 待验证，备注「域名 · 上海日期」；空 → manual。
  assert.deepEqual(
    resolveResultSource({ current: null, sourceUrl: '', now: new Date('2026-12-31T02:00:00Z') }),
    { source: 'manual', sourceUrl: '', sourceNote: '', verified: false },
  )
  assert.deepEqual(
    resolveResultSource({ current: null, sourceUrl: 'https://www.example.com/r', now: new Date('2026-12-31T02:00:00Z') }),
    { source: 'web_import', sourceUrl: 'https://www.example.com/r', sourceNote: 'example.com · 2026-12-31', verified: false },
  )
  const longHost = 'a'.repeat(200) + '.example.com'
  const longNote = resolveResultSource({ current: null, sourceUrl: `https://${longHost}/r` }).sourceNote
  assert.equal(longNote.length, 200)
  assert.equal(longNote.startsWith('a'.repeat(200)), true)

  // 编辑：URL 未变保持 source/verified/sourceNote。
  const webCurrent = {
    source: 'web_import', sourceUrl: 'https://example.com/r', sourceNote: 'example.com · 2026-01-01', verified: true,
  }
  const now = new Date('2026-12-31T02:00:00Z')
  assert.deepEqual(
    resolveResultSource({ current: webCurrent, sourceUrl: 'https://example.com/r', now }),
    { source: 'web_import', sourceUrl: 'https://example.com/r', sourceNote: 'example.com · 2026-01-01', verified: true },
  )
  // 编辑：URL 变化 → 重新标记 web_import 待验证并更新备注。
  assert.deepEqual(
    resolveResultSource({ current: webCurrent, sourceUrl: 'https://new.example.com/r2', now }),
    { source: 'web_import', sourceUrl: 'https://new.example.com/r2', sourceNote: 'new.example.com · 2026-12-31', verified: false },
  )
  // 编辑：显式置空 → web_import 降回 manual。
  assert.deepEqual(
    resolveResultSource({ current: webCurrent, sourceUrl: '', now }),
    { source: 'manual', sourceUrl: '', sourceNote: '', verified: false },
  )
  // 编辑：manual 记录首次填写 URL → web_import。
  assert.deepEqual(
    resolveResultSource({ current: { source: 'manual', sourceUrl: '', sourceNote: '', verified: false }, sourceUrl: 'https://example.com/r', now }),
    { source: 'web_import', sourceUrl: 'https://example.com/r', sourceNote: 'example.com · 2026-12-31', verified: false },
  )
  // 编辑：ai_import 保持来源类型，只更新 URL/备注；清空也不降级；未提交时由调用方保证不变。
  const aiCurrent = { source: 'ai_import', sourceUrl: 'https://old.example.com/a', sourceNote: '旧备注', verified: true }
  assert.deepEqual(
    resolveResultSource({ current: aiCurrent, sourceUrl: 'https://new.example.com/b', now }),
    { source: 'ai_import', sourceUrl: 'https://new.example.com/b', sourceNote: 'new.example.com · 2026-12-31', verified: true },
  )
  assert.deepEqual(
    resolveResultSource({ current: aiCurrent, sourceUrl: '', now }),
    { source: 'ai_import', sourceUrl: '', sourceNote: '', verified: true },
  )
  assert.deepEqual(
    resolveResultSource({ current: aiCurrent, sourceUrl: 'https://old.example.com/a', now }),
    { source: 'ai_import', sourceUrl: 'https://old.example.com/a', sourceNote: '旧备注', verified: true },
  )
})

test('buildResultInput：接受并校验 sourceUrl，忽略客户端 source/verified/sourceNote', () => {
  const created = buildResultInput({
    raceName: '赛事',
    sourceUrl: ' https://example.com/x ',
    source: 'ai_import',
    verified: true,
    sourceNote: '伪造',
  })
  assert.equal(created.sourceUrl, 'https://example.com/x')
  assert.equal('source' in created, false)
  assert.equal('verified' in created, false)
  assert.equal('sourceNote' in created, false)
  assert.equal(buildResultInput({ raceName: '赛事' }).sourceUrl, '')
  assert.equal(buildResultInput({ raceName: '赛事', sourceUrl: '   ' }).sourceUrl, '')
  assert.throws(
    () => buildResultInput({ raceName: '赛事', sourceUrl: null }),
    (error) => error.status === 422 && error.message === SOURCE_URL_MESSAGE,
  )
  const currentWithUrl = buildResultInput({ raceName: '赛事', sourceUrl: 'https://example.com/old' })
  assert.equal(buildResultInput({ raceName: '赛事' }, currentWithUrl).sourceUrl, 'https://example.com/old')
  assert.equal(buildResultInput({ raceName: '赛事', sourceUrl: '' }, currentWithUrl).sourceUrl, '')
})

test('成绩来源字段端到端：import-url 鉴权与错误、创建/编辑来源规则、GET 列表字段', async (t) => {
  const database = await fixture()
  const port = Number(process.env.RESULTS_SOURCE_TEST_PORT || 18831)
  let child
  t.after(async () => {
    if (child?.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
    await database.close()
  })
  child = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
    env: { ...database.env, PORT: String(port) },
    windowsHide: true,
  })
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => { throw Error('服务未启动') }),
  ])
  const origin = 'http://127.0.0.1:' + port
  const rawCall = async (path, method, data, cookie, headers = {}) => {
    const res = await fetch(origin + '/api/v1' + path, {
      method,
      headers: {
        ...(cookie !== null ? { cookie: cookie || '' } : {}),
        ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    })
    return { status: res.status, value: await res.json(), headers: res.headers }
  }
  const call = (path, method = 'GET', data, cookie = '') =>
    rawCall(path, method, data, cookie, { origin })
  const adminSetup = await fetch(origin + '/api/v1/auth/setup', {
    method: 'POST',
    headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'racepro-admin-test-pw-1' }),
  })
  assert.equal(adminSetup.status, 200, await adminSetup.clone().text())
  const cookie = adminSetup.headers.get('set-cookie').split(';')[0]

  // ---- import-url：未登录 401；无同源 Origin 403；非 POST 405 ----
  assert.equal((await call('/results/import-url', 'POST', { url: 'https://example.com/r' })).status, 401)
  assert.equal((await call('/results/import-url', 'GET')).status, 401)
  const noOrigin = await rawCall('/results/import-url', 'POST', { url: 'https://example.com/r' }, cookie)
  assert.equal(noOrigin.status, 403)
  assert.equal((await call('/results/import-url', 'GET', undefined, cookie)).status, 405)

  // 请求体不合法 → 422 invalid_url（缺 url、非字符串、非法 URL/端口/凭据、超长、非法 raceId）。
  for (const [body, label] of [
    [{}, 'missing url'],
    [{ url: 123 }, 'numeric url'],
    [{ url: null }, 'null url'],
    [{ url: '' }, 'empty url'],
    [{ url: 'ftp://example.com/r' }, 'ftp'],
    [{ url: 'http://example.com:8080/r' }, 'port 8080'],
    [{ url: 'https://example.com:8443/r' }, 'port 8443'],
    [{ url: 'http://user:pass@example.com/r' }, 'credentials'],
    [{ url: 'https://example.com/' + 'a'.repeat(500) }, 'too long'],
    [{ url: 'http://127.0.0.1/r', raceId: 7 }, 'numeric raceId'],
    [{ url: 'http://127.0.0.1/r', raceId: 'r'.repeat(201) }, 'long raceId'],
  ]) {
    const res = await call('/results/import-url', 'POST', body, cookie)
    assert.equal(res.status, 422, label)
    assert.equal(res.value.code, 'invalid_url', label)
    assert.match(res.value.error, /^该来源/, label)
    assert.match(res.value.error, /手动填写/, label)
  }
  // 私网/环回目标 → 422 blocked_target（不发任何外网请求）。
  for (const url of ['http://127.0.0.1/r', 'http://[::1]/r', 'http://10.0.0.1/r', 'http://169.254.169.254/latest']) {
    const res = await call('/results/import-url', 'POST', { url }, cookie)
    assert.equal(res.status, 422, url)
    assert.equal(res.value.code, 'blocked_target', url)
    assert.match(res.value.error, /^该来源/, url)
    assert.match(res.value.error, /手动填写/, url)
  }
  // 限频：同一用户同一 raceId 10 分钟内 ≤1 次，429 + retryAfterSeconds + Retry-After。
  const firstLimited = await call('/results/import-url', 'POST', { url: 'http://127.0.0.1/rl-a', raceId: 'race-rl' }, cookie)
  assert.equal(firstLimited.status, 422)
  const rateLimited = await call('/results/import-url', 'POST', { url: 'http://127.0.0.1/rl-b', raceId: 'race-rl' }, cookie)
  assert.equal(rateLimited.status, 429)
  assert.equal(rateLimited.value.error, '操作过于频繁，请稍后再试')
  assert.equal(rateLimited.value.code, 'rate_limited')
  assert.ok(Number.isInteger(rateLimited.value.retryAfterSeconds))
  assert.ok(rateLimited.value.retryAfterSeconds >= 1 && rateLimited.value.retryAfterSeconds <= 600)
  assert.equal(rateLimited.headers.get('retry-after'), String(rateLimited.value.retryAfterSeconds))

  // ---- 成绩来源：创建时服务端推导 source/verified/sourceNote ----
  const today = shanghaiDate(new Date())
  const created = await call('/results', 'POST', {
    raceName: '2026上海马拉松',
    sourceUrl: '  https://www.Example.com/result/1?x=1  ',
    source: 'manual',
    verified: true,
    sourceNote: '伪造备注',
  }, cookie)
  assert.equal(created.status, 201, JSON.stringify(created.value))
  assert.equal(created.value.source, 'web_import')
  assert.equal(created.value.sourceUrl, 'https://www.Example.com/result/1?x=1')
  assert.equal(created.value.sourceNote, `example.com · ${today}`)
  assert.equal(created.value.verified, false)

  const manual = await call('/results', 'POST', {
    raceName: '2026北京马拉松',
    source: 'ai_import',
    verified: true,
    sourceNote: '伪造',
  }, cookie)
  assert.equal(manual.status, 201, JSON.stringify(manual.value))
  assert.equal(manual.value.source, 'manual')
  assert.equal(manual.value.sourceUrl, '')
  assert.equal(manual.value.sourceNote, '')
  assert.equal(manual.value.verified, false)

  const blankUrl = await call('/results', 'POST', { raceName: '空白链接', sourceUrl: '   ' }, cookie)
  assert.equal(blankUrl.status, 201)
  assert.equal(blankUrl.value.source, 'manual')
  assert.equal(blankUrl.value.sourceUrl, '')

  // 非法 sourceUrl → 422 + 固定中文文案，不产生记录。
  const beforeInvalidCount = (await call('/results', 'GET', undefined, cookie)).value.length
  for (const bad of [
    123, null, 'ftp://example.com/r', 'not-a-url', '/relative', 'https://user:pass@example.com/r',
    'https://example.com/' + 'a'.repeat(500),
  ]) {
    const res = await call('/results', 'POST', { raceName: '非法链接', sourceUrl: bad }, cookie)
    assert.equal(res.status, 422, JSON.stringify(bad))
    assert.equal(res.value.error, SOURCE_URL_MESSAGE, JSON.stringify(bad))
  }
  assert.equal((await call('/results', 'GET', undefined, cookie)).value.length, beforeInvalidCount)

  // ---- GET 列表返回 source/sourceUrl/sourceNote/verified ----
  const listed = await call('/results', 'GET', undefined, cookie)
  assert.equal(listed.status, 200)
  const listedCreated = listed.value.find((row) => row.id === created.value.id)
  assert.equal(listedCreated.source, 'web_import')
  assert.equal(listedCreated.sourceUrl, 'https://www.Example.com/result/1?x=1')
  assert.equal(listedCreated.sourceNote, `example.com · ${today}`)
  assert.equal(listedCreated.verified, false)
  const listedManual = listed.value.find((row) => row.id === manual.value.id)
  assert.equal(listedManual.source, 'manual')
  assert.equal(listedManual.sourceUrl, '')
  assert.equal(listedManual.sourceNote, '')
  assert.equal(listedManual.verified, false)
  for (const row of listed.value) {
    for (const key of ['source', 'sourceUrl', 'sourceNote', 'verified']) assert.ok(key in row, key)
  }

  // ---- 编辑：未提交 sourceUrl 时来源字段不变；客户端 source/verified/sourceNote 被忽略 ----
  const renamed = await call(`/results/${created.value.id}`, 'PUT', { raceName: '2026上海马拉松（改名）' }, cookie)
  assert.equal(renamed.status, 200, JSON.stringify(renamed.value))
  assert.equal(renamed.value.source, 'web_import')
  assert.equal(renamed.value.sourceUrl, 'https://www.Example.com/result/1?x=1')
  assert.equal(renamed.value.sourceNote, `example.com · ${today}`)
  assert.equal(renamed.value.verified, false)

  const forged = await call(`/results/${created.value.id}`, 'PUT', {
    raceName: '2026上海马拉松（改名）',
    source: 'manual',
    verified: true,
    sourceNote: '伪造',
  }, cookie)
  assert.equal(forged.status, 200)
  assert.equal(forged.value.source, 'web_import')
  assert.equal(forged.value.verified, false)
  assert.equal(forged.value.sourceNote, `example.com · ${today}`)

  // ---- 编辑：URL 未变化保持 verified/sourceNote；URL 变化重新标记待验证 ----
  await database.query('UPDATE public.race_results SET verified=true, source_note=$2 WHERE id=$1', [
    created.value.id, '人工核实',
  ])
  const sameUrl = await call(`/results/${created.value.id}`, 'PUT', {
    raceName: '2026上海马拉松（改名）',
    sourceUrl: 'https://www.Example.com/result/1?x=1',
  }, cookie)
  assert.equal(sameUrl.status, 200, JSON.stringify(sameUrl.value))
  assert.equal(sameUrl.value.source, 'web_import')
  assert.equal(sameUrl.value.verified, true)
  assert.equal(sameUrl.value.sourceNote, '人工核实')

  const changedUrl = await call(`/results/${created.value.id}`, 'PATCH', {
    sourceUrl: 'https://new.example.com/result/2',
  }, cookie)
  assert.equal(changedUrl.status, 200, JSON.stringify(changedUrl.value))
  assert.equal(changedUrl.value.source, 'web_import')
  assert.equal(changedUrl.value.sourceUrl, 'https://new.example.com/result/2')
  assert.equal(changedUrl.value.sourceNote, `new.example.com · ${today}`)
  assert.equal(changedUrl.value.verified, false)

  // ---- 编辑：显式置空 sourceUrl → web_import 降回 manual ----
  const cleared = await call(`/results/${created.value.id}`, 'PUT', { sourceUrl: '' }, cookie)
  assert.equal(cleared.status, 200, JSON.stringify(cleared.value))
  assert.equal(cleared.value.source, 'manual')
  assert.equal(cleared.value.sourceUrl, '')
  assert.equal(cleared.value.sourceNote, '')
  assert.equal(cleared.value.verified, false)

  // manual 记录填写 URL → web_import。
  const filled = await call(`/results/${manual.value.id}`, 'PUT', { sourceUrl: 'https://manual.example.org/r' }, cookie)
  assert.equal(filled.status, 200, JSON.stringify(filled.value))
  assert.equal(filled.value.source, 'web_import')
  assert.equal(filled.value.sourceUrl, 'https://manual.example.org/r')
  assert.equal(filled.value.sourceNote, `manual.example.org · ${today}`)
  assert.equal(filled.value.verified, false)

  // 编辑时非法 sourceUrl → 422 且不改动记录。
  for (const bad of [null, 123, 'ftp://x', 'javascript:alert(1)', 'https://example.com/' + 'a'.repeat(500)]) {
    const res = await call(`/results/${manual.value.id}`, 'PUT', { sourceUrl: bad }, cookie)
    assert.equal(res.status, 422, JSON.stringify(bad))
    assert.equal(res.value.error, SOURCE_URL_MESSAGE, JSON.stringify(bad))
  }
  const afterBad = (await call('/results', 'GET', undefined, cookie)).value.find((row) => row.id === manual.value.id)
  assert.equal(afterBad.sourceUrl, 'https://manual.example.org/r')

  // ---- ai_import 记录：编辑 URL 保持 ai_import 与 verified，只更新 url/note；置空也不降级 ----
  const aiCreated = await call('/results', 'POST', { raceName: 'AI 导入赛事' }, cookie)
  assert.equal(aiCreated.status, 201)
  await database.query(
    `UPDATE public.race_results SET source='ai_import', source_url='https://old.example.com/a', source_note='旧来源', verified=true WHERE id=$1`,
    [aiCreated.value.id],
  )
  const aiUrlChanged = await call(`/results/${aiCreated.value.id}`, 'PUT', { sourceUrl: 'https://ai-new.example.com/b' }, cookie)
  assert.equal(aiUrlChanged.status, 200, JSON.stringify(aiUrlChanged.value))
  assert.equal(aiUrlChanged.value.source, 'ai_import')
  assert.equal(aiUrlChanged.value.sourceUrl, 'https://ai-new.example.com/b')
  assert.equal(aiUrlChanged.value.sourceNote, `ai-new.example.com · ${today}`)
  assert.equal(aiUrlChanged.value.verified, true)

  const aiUnrelated = await call(`/results/${aiCreated.value.id}`, 'PUT', {
    raceName: 'AI 导入赛事（改名）',
    source: 'manual',
    verified: false,
    sourceNote: '覆盖尝试',
  }, cookie)
  assert.equal(aiUnrelated.status, 200)
  assert.equal(aiUnrelated.value.source, 'ai_import')
  assert.equal(aiUnrelated.value.verified, true)
  assert.equal(aiUnrelated.value.sourceUrl, 'https://ai-new.example.com/b')

  const aiCleared = await call(`/results/${aiCreated.value.id}`, 'PUT', { sourceUrl: '' }, cookie)
  assert.equal(aiCleared.status, 200, JSON.stringify(aiCleared.value))
  assert.equal(aiCleared.value.source, 'ai_import')
  assert.equal(aiCleared.value.sourceUrl, '')
  assert.equal(aiCleared.value.sourceNote, '')
  assert.equal(aiCleared.value.verified, true)

  // ---- 账号隔离：其他用户的成绩不可编辑 ----
  const registered = await fetch(origin + '/api/v1/auth/register', {
    method: 'POST',
    headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'runner1', password: 'racepro-runner-test-pw-1', nickname: 'runner1', consent: true }),
  })
  assert.equal(registered.status, 201, await registered.clone().text())
  const runnerCookie = registered.headers.get('set-cookie').split(';')[0]
  const otherEdit = await call(`/results/${manual.value.id}`, 'PUT', { sourceUrl: 'https://evil.example.com/x' }, runnerCookie)
  assert.equal(otherEdit.status, 404)
  const runnerList = await call('/results', 'GET', undefined, runnerCookie)
  assert.equal(runnerList.status, 200)
  assert.deepEqual(runnerList.value, [])
})

test('迁移与约束：旧 source 约束升级为含 web_import，新增 source_url/verified，幂等且 schema-checks 生效', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  const migration = readFileSync(new URL('./results-up.sql', import.meta.url), 'utf8')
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
      rank_overall integer,
      rank_gender integer,
      rank_group integer,
      status text NOT NULL DEFAULT 'finished' CHECK (status IN ('finished','dnf','dns','dq')),
      notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000),
      source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','ai_import')),
      source_note text NOT NULL DEFAULT '' CHECK (char_length(source_note) <= 200),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )`)
  const { rows: [user] } = await database.query(`
    INSERT INTO users(username,display_name,email,role,password_hash)
      VALUES ('legacy-src','Legacy','legacy-src@example.invalid','runner','legacy')
      RETURNING id`)
  await database.query(
    `INSERT INTO public.race_results(user_id,race_name,source,source_note) VALUES($1,'旧 AI 成绩','ai_import','旧备注')`,
    [user.id],
  )
  // 升级前旧约束拒绝 web_import。
  await assert.rejects(
    database.query(`INSERT INTO public.race_results(user_id,race_name,source) VALUES($1,'x','web_import')`, [user.id]),
    /race_results_source_check/,
  )

  await database.query(migration)
  await database.query(migration)

  const { rows: [legacy] } = await database.query(
    `SELECT source, source_url AS "sourceUrl", source_note AS "sourceNote", verified FROM public.race_results WHERE race_name='旧 AI 成绩'`,
  )
  assert.deepEqual(legacy, { source: 'ai_import', sourceUrl: '', sourceNote: '旧备注', verified: false })

  // 升级后接受 web_import 且约束、默认值、长度限制生效。
  const { rows: [webRow] } = await database.query(
    `INSERT INTO public.race_results(user_id,race_name,source,source_url) VALUES($1,'新 Web 成绩','web_import','https://example.com/r') RETURNING source, source_url, verified`,
    [user.id],
  )
  assert.deepEqual(webRow, { source: 'web_import', source_url: 'https://example.com/r', verified: false })
  await assert.rejects(
    database.query(`INSERT INTO public.race_results(user_id,race_name,source) VALUES($1,'bad','other')`, [user.id]),
    /race_results_source_check/,
  )
  await assert.rejects(
    database.query(`UPDATE public.race_results SET source_url=$1 WHERE race_name='新 Web 成绩'`, ['https://example.com/' + 'a'.repeat(500)]),
    /race_results_source_url_check/,
  )

  const { rows: [constraint] } = await database.query(
    `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid='public.race_results'::regclass AND conname='race_results_source_check'`,
  )
  assert.match(constraint.def, /web_import/)
  assert.match(constraint.def, /manual/)
  assert.match(constraint.def, /ai_import/)

  await assertResultsSchema(database)

  // schema-checks 能发现旧版 source 约束（缺少 web_import）。
  await database.query(`UPDATE public.race_results SET source='manual' WHERE source='web_import'`)
  await database.query(`ALTER TABLE public.race_results DROP CONSTRAINT race_results_source_check`)
  await database.query(`ALTER TABLE public.race_results ADD CONSTRAINT race_results_source_check CHECK (source IN ('manual','ai_import'))`)
  await assert.rejects(assertResultsSchema(database), /source/)
  // 重新执行迁移修复约束并保持幂等。
  await database.query(migration)
  await assertResultsSchema(database)
})
