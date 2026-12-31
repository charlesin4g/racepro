import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { fixture } from './fixture.mjs'
import { buildResultInput } from './results.mjs'
import { isolatedStore } from './isolated-store.mjs'
import { startFakeS3 } from './s3-test-server.mjs'

const MESSAGE = '该赛事已有成绩记录，请直接修正已有成绩'
const INDEX = 'race_results_user_race_unique_idx'
const TINY_GPX = Buffer.from(
  '<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="RacePro"><trk><name>demo</name></trk></gpx>',
  'utf8',
)

test('同一用户同一赛事只允许一条成绩：创建校验、并发、修改/删除/轨迹与无赛事记录', async (t) => {
  const database = await fixture()
  const s3 = await startFakeS3()
  const port = Number(process.env.RESULTS_UNIQUE_TEST_PORT || 18802)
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
  const uploadTrack = async (path, cookie) => {
    const form = new FormData()
    form.append('track', new Blob([TINY_GPX], { type: 'application/gpx+xml' }), 'track.gpx')
    const res = await fetch(origin + '/api/v1/' + path, {
      method: 'POST',
      headers: { origin, cookie },
      body: form,
    })
    return { status: res.status, value: await res.json() }
  }
  const adminSetup = await fetch(origin + '/api/v1/auth/setup', {
    method: 'POST',
    headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'racepro-admin-test-pw-1' }),
  })
  assert.equal(adminSetup.status, 200, await adminSetup.clone().text())
  const cookie = adminSetup.headers.get('set-cookie').split(';')[0]
  const register = async (username) => {
    const res = await fetch(origin + '/api/v1/auth/register', {
      method: 'POST',
      headers: { origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password: 'racepro-runner-test-pw-1', nickname: username, consent: true }),
    })
    assert.equal(res.status, 201, await res.clone().text())
    return res.headers.get('set-cookie').split(';')[0]
  }
  const countRows = async (raceId) => (await database.query(
    `SELECT count(*)::int AS n FROM public.race_results
      WHERE user_id=(SELECT id FROM users WHERE username='admin') AND race_id=$1`, [raceId])).rows[0].n

  // 首次创建成功。
  const payload = { raceId: 'race-dup', raceType: 'trail', raceName: '同一赛事', eventDate: '2026-03-01', groupName: '男子组' }
  const first = await call('/results', 'POST', payload, cookie)
  assert.equal(first.status, 201, JSON.stringify(first.value))
  const firstId = first.value.id
  assert.equal(await countRows('race-dup'), 1)

  // 同一用户同一赛事第二次创建：409 + 明确中文提示，库中仍只有一条。
  const second = await call('/results', 'POST', { ...payload, raceName: '第二次提交' }, cookie)
  assert.equal(second.status, 409, JSON.stringify(second.value))
  assert.equal(second.value.error, MESSAGE)
  assert.equal(second.value.code, 'duplicate')
  assert.equal(await countRows('race-dup'), 1)
  const listed = await call('/results?raceId=race-dup', 'GET', undefined, cookie)
  assert.equal(listed.value.length, 1)
  assert.equal(listed.value[0].id, firstId)

  // 并发两个创建请求：只有一个成功，另一个 409，库中只有一条。
  const concurrentBody = { raceId: 'race-concurrent', raceType: 'trail', raceName: '并发赛事', eventDate: '2026-03-02' }
  const concurrent = await Promise.all([
    call('/results', 'POST', concurrentBody, cookie),
    call('/results', 'POST', concurrentBody, cookie),
  ])
  assert.deepEqual(concurrent.map((res) => res.status).sort(), [201, 409])
  const rejected = concurrent.find((res) => res.status === 409)
  assert.equal(rejected.value.error, MESSAGE)
  assert.equal(await countRows('race-concurrent'), 1)
  const concurrentList = await call('/results?raceId=race-concurrent', 'GET', undefined, cookie)
  assert.equal(concurrentList.value.length, 1)
  assert.ok(concurrent.some((res) => res.status === 201 && res.value.id === concurrentList.value[0].id))

  // 不同用户同一赛事、同一用户不同赛事均可各自创建。
  const cookie2 = await register('runner2')
  const otherUser = await call('/results', 'POST', payload, cookie2)
  assert.equal(otherUser.status, 201, JSON.stringify(otherUser.value))
  const otherRace = await call('/results', 'POST', { ...payload, raceId: 'race-other' }, cookie)
  assert.equal(otherRace.status, 201, JSON.stringify(otherRace.value))

  // 无 raceId / 空 raceId / 纯空白 raceId 均视为未关联赛事，允许多条，不互相拦截。
  for (const body of [
    { raceName: '无关联赛事 A' },
    { raceName: '无关联赛事 B', raceId: '' },
    { raceName: '无关联赛事 C', raceId: '   ' },
  ]) {
    const created = await call('/results', 'POST', body, cookie)
    assert.equal(created.status, 201, JSON.stringify(created.value))
    assert.equal(created.value.raceId, null)
  }
  assert.equal((await database.query(
    `SELECT count(*)::int AS n FROM public.race_results
      WHERE user_id=(SELECT id FROM users WHERE username='admin') AND race_id IS NULL`)).rows[0].n, 3)

  // 已有成绩的 PUT/PATCH 修改不受限制（同一记录的 raceId 不变不触发冲突）。
  const patched = await call('/results/' + firstId, 'PATCH', { notes: '修正备注' }, cookie)
  assert.equal(patched.status, 200, JSON.stringify(patched.value))
  assert.equal(patched.value.notes, '修正备注')
  const put = await call('/results/' + firstId, 'PUT', { ...payload, notes: '整条更新' }, cookie)
  assert.equal(put.status, 200, JSON.stringify(put.value))
  assert.equal(put.value.notes, '整条更新')
  assert.equal(put.value.raceId, 'race-dup')

  // 把一条成绩的 raceId 改成同一用户已有成绩的赛事：唯一索引拦截并返回 409，原值不变。
  const collide = await call('/results/' + firstId, 'PATCH', { raceId: 'race-other' }, cookie)
  assert.equal(collide.status, 409, JSON.stringify(collide.value))
  assert.equal(collide.value.error, MESSAGE)
  assert.equal((await database.query('SELECT race_id FROM public.race_results WHERE id=$1', [firstId])).rows[0].race_id, 'race-dup')

  // 轨迹上传不受限制，上传成功后再 POST 同赛事仍被拒绝，且不会留下或误删 S3 轨迹对象。
  const uploaded = await uploadTrack(`results/${firstId}/track`, cookie)
  assert.equal(uploaded.status, 200, JSON.stringify(uploaded.value))
  const trackKey = uploaded.value.result.trackKey
  assert.match(trackKey, /^tracks\/[0-9a-f-]+\/[0-9a-f-]+\.gpx$/)
  const dupWithTrack = await call('/results', 'POST', {
    ...payload, trackKey, trackName: 'track.gpx',
  }, cookie)
  assert.equal(dupWithTrack.status, 409, JSON.stringify(dupWithTrack.value))
  assert.deepEqual([...s3.objects.keys()].filter((key) => key.startsWith('tracks/')), [trackKey])
  assert.equal((await database.query('SELECT track_key FROM public.race_results WHERE id=$1', [firstId])).rows[0].track_key, trackKey)

  // DELETE 不受限制；删除后同一赛事可重新创建，且旧轨迹对象被清理、无悬挂对象。
  const deleted = await call('/results/' + firstId, 'DELETE', undefined, cookie)
  assert.equal(deleted.status, 200, JSON.stringify(deleted.value))
  assert.deepEqual([...s3.objects.keys()].filter((key) => key.startsWith('tracks/')), [])
  assert.equal(await countRows('race-dup'), 0)
  const recreated = await call('/results', 'POST', payload, cookie)
  assert.equal(recreated.status, 201, JSON.stringify(recreated.value))
  assert.notEqual(recreated.value.id, firstId)
  assert.equal(await countRows('race-dup'), 1)
  assert.deepEqual([...s3.objects.keys()].filter((key) => key.startsWith('tracks/')), [])
})

test('唯一索引冲突 23505 转为 409 并回滚事务，不泄漏其他错误', async () => {
  const events = []
  const queries = []
  const client = {
    async query(sql) {
      queries.push(sql)
      if (sql === 'BEGIN' || sql === 'ROLLBACK' || sql === 'COMMIT') {
        events.push(sql)
        return { rows: [] }
      }
      if (/SELECT id FROM public\.race_results WHERE user_id=\$1 AND race_id=\$2/.test(sql)) return { rows: [] }
      if (/^INSERT INTO public\.race_results/.test(sql.replace(/^\s+/, ''))) {
        throw Object.assign(
          Error(`duplicate key value violates unique constraint "${INDEX}"`),
          { code: '23505', constraint: INDEX },
        )
      }
      throw Error('unexpected query: ' + sql)
    },
    release() { events.push('release') },
  }
  const store = isolatedStore({ connect: async () => client }, null, false)
  await assert.rejects(
    () => store.createResult('user-1', buildResultInput({ raceId: 'race-1', raceName: '赛事' })),
    (error) => {
      assert.equal(error.status, 409)
      assert.equal(error.code, 'duplicate')
      assert.equal(error.message, MESSAGE)
      return true
    },
  )
  assert.deepEqual(events, ['BEGIN', 'ROLLBACK', 'release'])
  assert.ok(queries.some((sql) => /INSERT INTO public\.race_results/.test(sql)))

  // 修改成绩撞唯一索引同样转为 409。
  const updateStore = isolatedStore({
    query: async () => { throw Object.assign(Error('duplicate key'), { code: '23505', constraint: INDEX }) },
  }, null, false)
  await assert.rejects(
    () => updateStore.updateResult('user-1', '1', { raceId: 'race-1' }, ['raceId']),
    (error) => error.status === 409 && error.code === 'duplicate' && error.message === MESSAGE,
  )

  // 预检查命中时直接 409，不执行 INSERT。
  const precheckEvents = []
  const precheckClient = {
    async query(sql) {
      if (sql === 'BEGIN' || sql === 'ROLLBACK' || sql === 'COMMIT') {
        precheckEvents.push(sql)
        return { rows: [] }
      }
      if (/SELECT id FROM public\.race_results WHERE user_id=\$1 AND race_id=\$2/.test(sql)) {
        return { rows: [{ id: '7' }] }
      }
      throw Error('unexpected query: ' + sql)
    },
    release() { precheckEvents.push('release') },
  }
  const precheckStore = isolatedStore({ connect: async () => precheckClient }, null, false)
  await assert.rejects(
    () => precheckStore.createResult('user-1', buildResultInput({ raceId: 'race-1', raceName: '赛事' })),
    (error) => error.status === 409 && error.message === MESSAGE,
  )
  assert.deepEqual(precheckEvents, ['BEGIN', 'ROLLBACK', 'release'])
})

test('预检查漏网时由 PGlite 唯一索引 23505 兜底转 409 并回滚事务', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  const user = (await database.query(
    "INSERT INTO users(username,email,display_name,password_hash) VALUES ('race-race','race-race@example.test','R','x') RETURNING id",
  )).rows[0].id
  await database.query(
    `INSERT INTO public.race_results(user_id,race_id,race_name) VALUES ($1,'race-a','已有成绩')`, [user])
  let sawBegin = false
  let sawPrecheck = false
  let sawRollback = false
  // 让预检查返回空，模拟真实 PostgreSQL 下两个并发事务都通过预检查的窗口；
  // INSERT 仍打到 PGlite，由真实部分唯一索引返回 23505。
  const client = {
    query(sql, params) {
      if (sql === 'BEGIN') sawBegin = true
      if (sql === 'ROLLBACK') sawRollback = true
      if (/SELECT id FROM public\.race_results WHERE user_id=\$1 AND race_id=\$2/.test(sql)) {
        sawPrecheck = true
        return Promise.resolve({ rows: [] })
      }
      return database.query(sql, params)
    },
    release() {},
  }
  const store = isolatedStore({ connect: async () => client }, null, false)
  await assert.rejects(
    () => store.createResult(user, buildResultInput({ raceId: 'race-a', raceName: '重复成绩' })),
    (error) => {
      assert.equal(error.status, 409)
      assert.equal(error.code, 'duplicate')
      assert.equal(error.message, MESSAGE)
      return true
    },
  )
  assert.equal(sawBegin, true)
  assert.equal(sawPrecheck, true)
  assert.equal(sawRollback, true)
  assert.equal((await database.query('SELECT count(*)::int AS n FROM public.race_results')).rows[0].n, 1)
  // 回滚后连接可继续使用，新赛事可以正常创建。
  await store.createResult(user, buildResultInput({ raceId: 'race-b', raceName: '新赛事' }))
  assert.equal((await database.query('SELECT count(*)::int AS n FROM public.race_results')).rows[0].n, 2)
})

test('迁移：历史重复时整体回滚不改数据，无重复时建部分唯一索引并保持幂等', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  const migration = readFileSync(new URL('./results-up.sql', import.meta.url), 'utf8')
  const down = readFileSync(new URL('./results-down.sql', import.meta.url), 'utf8')
  const [user, other] = (await database.query(`
    INSERT INTO users(username,email,display_name,password_hash) VALUES
      ('mig-a','mig-a@example.test','A','x'),
      ('mig-b','mig-b@example.test','B','x')
    RETURNING id`)).rows.map((row) => row.id)

  // 模拟唯一索引尚未建立的旧库；无 raceId（NULL/空串）多条、不同用户/不同赛事重复均不拦截。
  await database.query(`DROP INDEX public.${INDEX}`)
  await database.query(`
    INSERT INTO public.race_results(user_id,race_id,race_name,race_type,rank_overall) VALUES
      ($1, NULL, '无赛事 1', 'marathon', 5),
      ($1, NULL, '无赛事 2', 'marathon', NULL),
      ($1, '', '空赛事 1', 'marathon', NULL),
      ($1, '', '空赛事 2', 'marathon', NULL),
      ($1, 'race-a', '赛事 A', 'marathon', NULL),
      ($2, 'race-a', '另一人赛事 A', 'marathon', NULL),
      ($1, 'race-b', '赛事 B', 'marathon', NULL)`, [user, other])
  await database.query(migration)
  await database.query(migration)
  const { rows: [index] } = await database.query(
    `SELECT indexdef FROM pg_indexes
      WHERE schemaname='public' AND tablename='race_results' AND indexname=$1`, [INDEX])
  assert.match(index.indexdef, /CREATE UNIQUE INDEX/)
  assert.match(index.indexdef, /ON public\.race_results USING btree \(user_id, race_id\)/)
  assert.match(index.indexdef, /WHERE \(\(race_id IS NOT NULL\) AND \(race_id <> ''::text\)\)/)
  assert.equal((await database.query('SELECT count(*)::int AS n FROM public.race_results')).rows[0].n, 7)
  // 迁移既有的名次回填仍生效。
  assert.equal((await database.query("SELECT rank_overall_net FROM public.race_results WHERE race_name='无赛事 1'")).rows[0].rank_overall_net, 5)
  // 唯一索引拦截同用户同赛事重复插入；NULL/空 race_id 仍可继续多插。
  await assert.rejects(
    () => database.query(`INSERT INTO public.race_results(user_id,race_id,race_name) VALUES ($1,'race-a','重复')`, [user]),
    (error) => error.code === '23505' && error.constraint === INDEX,
  )
  await database.query(`INSERT INTO public.race_results(user_id,race_id,race_name) VALUES ($1, NULL, '无赛事 3'), ($1, '', '空赛事 3')`, [user])

  // 制造历史重复 (user_id, race_id)，并删除一个列/改一条数据以验证失败迁移不会留下半成品。
  await database.query(`DROP INDEX public.${INDEX}`)
  await database.query(`INSERT INTO public.race_results(user_id,race_id,race_name) VALUES ($1,'race-a','重复历史成绩')`, [user])
  await database.query('ALTER TABLE public.race_results DROP COLUMN total_group')
  await database.query("UPDATE public.race_results SET rank_overall=9, rank_overall_net=NULL WHERE race_name='赛事 B'")
  const snapshot = async () => (await database.query(
    `SELECT id,user_id,race_id,race_name,rank_overall,rank_overall_net FROM public.race_results ORDER BY id`)).rows
  const before = await snapshot()
  const duplicateError = /race_results 存在 1 组重复的 \(user_id, race_id\) 历史成绩；唯一索引 race_results_user_race_unique_idx 未创建，本次迁移已整体回滚/
  await assert.rejects(() => database.query(migration), duplicateError)
  await database.query('ROLLBACK')
  assert.deepEqual(await snapshot(), before)
  assert.equal((await database.query(
    `SELECT 1 FROM pg_indexes WHERE schemaname='public' AND tablename='race_results' AND indexname=$1`, [INDEX])).rows.length, 0)
  assert.equal((await database.query(
    `SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='race_results' AND column_name='total_group'`)).rows.length, 0)
  assert.equal((await database.query("SELECT rank_overall_net FROM public.race_results WHERE race_name='赛事 B'")).rows[0].rank_overall_net, null)
  // 重复执行迁移仍拒绝且不改数据。
  await assert.rejects(() => database.query(migration), duplicateError)
  await database.query('ROLLBACK')
  assert.deepEqual(await snapshot(), before)

  // down 迁移：非空表拒绝（保留既有行为，索引与数据不变）；清空后可删索引与表。
  await assert.rejects(() => database.query(down), /Refusing rollback of nonempty race_results/)
  await database.query('ROLLBACK')
  assert.deepEqual(await snapshot(), before)
  await database.query('DELETE FROM public.race_results')
  await database.query(down)
  assert.equal((await database.query("SELECT to_regclass('public.race_results') AS table_name")).rows[0].table_name, null)
  assert.equal((await database.query(
    `SELECT 1 FROM pg_indexes WHERE schemaname='public' AND indexname=$1`, [INDEX])).rows.length, 0)
})
