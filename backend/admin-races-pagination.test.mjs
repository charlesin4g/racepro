import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { fixture } from './fixture.mjs'

const PORT = Number(process.env.ADMIN_RACES_TEST_PORT || 18801)

async function boot(database, port = PORT) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
    env: { ...database.env, PORT: port },
    windowsHide: true,
  })
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => {
      throw Error('服务未启动')
    }),
  ])
  return child
}

async function stop(child) {
  if (child?.exitCode === null && child.signalCode === null) {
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

// 依次插入以控制 created_at 顺序（相同时间戳时按 r.id 升序作为次级排序）。
async function seedRaces(database) {
  const races = [
    { id: 'r01', name: '青山越野赛', race_type: 'trail', status: 'open',
      event_date: '2028-05-01', location: '杭州西湖', region: '浙江', source_name: '人工录入',
      hidden: false, review_status: 'reviewed', note: '内部备注一' },
    { id: 'r02', name: '西湖马拉松', race_type: 'marathon', status: 'upcoming',
      event_date: '2028-06-01', location: '杭州', region: '浙江', source_name: 'AI 抓取',
      hidden: false, review_status: 'auto_fetched', note: '内部备注二' },
    { id: 'r03', name: '滨海山地跑', race_type: 'trail', status: 'upcoming',
      event_date: '2028-07-01', location: '厦门', region: '福建', source_name: '赛事官网',
      hidden: true, review_status: 'needs_review', note: '已下架备注' },
    { id: 'r04', name: '城市夜跑', race_type: 'marathon', status: 'not_started',
      event_date: '2028-08-01', location: '上海', region: '上海', source_name: '报名平台',
      hidden: false, review_status: 'unreviewed', note: '' },
    { id: 'r05', name: 'pending 越野', race_type: 'trail', status: 'pending',
      event_date: '2028-09-01', location: '成都', region: '四川', source_name: '第三方聚合',
      hidden: false, review_status: 'unreviewed', note: '' },
    { id: 'r06', name: 'closed 收官赛', race_type: 'trail', status: 'closed',
      event_date: '2028-10-01', location: '南京', region: '江苏', source_name: '官方 API',
      hidden: false, review_status: 'reviewed', note: '' },
    { id: 'r07', name: 'full 满额赛', race_type: 'marathon', status: 'full',
      event_date: '2028-11-01', location: '北京', region: '北京', source_name: '人工录入',
      hidden: true, review_status: 'reviewed', note: '第二个下架' },
  ]
  for (let i = 0; i < races.length; i++) {
    const r = races[i]
    await database.query(`
      INSERT INTO races(id,name,name_norm,race_type,status,event_date,location,region,source_name,
        description,deadline,deadline_text,created_at)
      VALUES($1,$2,lower($2),$3,$4,$5,$6,$7,$8,$9,'2028-04-01T00:00+08:00','2028-04-01',now() - ($10 || ' seconds')::interval)`,
      [r.id, r.name, r.race_type, r.status, r.event_date, r.location, r.region,
        r.source_name, r.name + ' 描述内容', String((races.length - i) * 60)])
    await database.query(`
      INSERT INTO race_editor(race_id,version,hidden,review_status,note,recommendation_stars)
      VALUES($1,2,$2,$3,$4,${i === 0 ? 5 : 'NULL'})`,
      [r.id, r.hidden, r.review_status, r.note])
  }
  return races
}

test('管理端赛事分页接口：鉴权、参数校验、完整记录口径与 SQL 筛选分页', async (t) => {
  const database = await fixture()
  const child = await boot(database)
  t.after(async () => {
    await stop(child)
    await database.close()
  })

  const guest = client()
  const admin = client()
  const runner = client()

  await guest.call('/admin/races?limit=8&offset=0', 'GET', undefined, 401)
  await guest.call('/admin/races', 'GET', undefined, 401)

  const password = 'AdminPassphrase-2026!'
  await admin.call('/auth/setup', 'POST', { username: 'pageadmin', password })
  await runner.call('/auth/register', 'POST', {
    username: 'pagerunner', password: 'RunnerPassword-2026!',
    confirmPassword: 'RunnerPassword-2026!', nickname: '跑者', consent: true,
  }, 201)
  await runner.call('/admin/races?limit=8&offset=0', 'GET', undefined, 403)

  // 未登录/非管理员均不能通过分页参数绕过鉴权；管理员无参数时返回默认分页对象。
  assert.deepEqual(await admin.call('/admin/races'), {
    races: [], total: 0, hasMore: false, publishedCount: 0, hiddenCount: 0,
  })

  for (const bad of [
    'limit=0', 'limit=101', 'limit=-1', 'limit=1.5', 'limit=abc',
    'limit=8&offset=-1', 'limit=8&offset=1.5', 'limit=8&offset=abc',
    'limit=8&offset=9007199254740992',
  ]) {
    const { error } = await admin.call('/admin/races?' + bad, 'GET', undefined, 422)
    assert.ok(error, bad)
  }

  const races = await seedRaces(database)
  // 按 created_at DESC, r.id（插入顺序从新到旧）：r07..r01
  const expectedOrder = races.slice().reverse().map(r => r.id)

  const first = await admin.call('/admin/races?limit=3&offset=0')
  assert.deepEqual(Object.keys(first).sort(),
    ['hasMore', 'hiddenCount', 'publishedCount', 'races', 'total'])
  assert.deepEqual(first.races.map(r => r.id), ['r07', 'r06', 'r05'])
  assert.equal(first.total, 7)
  assert.equal(first.hasMore, true)
  assert.equal(first.publishedCount, 5)
  assert.equal(first.hiddenCount, 2)

  const second = await admin.call('/admin/races?limit=3&offset=3')
  assert.deepEqual(second.races.map(r => r.id), ['r04', 'r03', 'r02'])
  assert.equal(second.total, 7)
  assert.equal(second.hasMore, true)
  assert.equal(second.publishedCount, 5)
  assert.equal(second.hiddenCount, 2)

  const third = await admin.call('/admin/races?limit=3&offset=6')
  assert.deepEqual(third.races.map(r => r.id), ['r01'])
  assert.equal(third.total, 7)
  assert.equal(third.hasMore, false)

  const emptyPage = await admin.call('/admin/races?limit=5&offset=100')
  assert.deepEqual(emptyPage.races, [])
  assert.equal(emptyPage.total, 7)
  assert.equal(emptyPage.hasMore, false)

  // 无分页参数统一返回分页对象，默认 limit=100, offset=0。
  const defaultPage = await admin.call('/admin/races')
  assert.deepEqual(defaultPage.races.map(r => r.id), expectedOrder)
  assert.equal(defaultPage.total, 7)
  assert.equal(defaultPage.hasMore, false)
  assert.equal(defaultPage.publishedCount, 5)
  assert.equal(defaultPage.hiddenCount, 2)

  // 记录字段与 record(row, true) 一致：包含 hidden、version、updated、reviewStatus、note 等。
  const row = first.races[0]
  assert.equal(row.id, 'r07')
  assert.equal(row.hidden, true)
  assert.equal(row.version, 2)
  assert.equal(typeof row.updated, 'string')
  assert.equal(row.reviewStatus, 'reviewed')
  assert.equal(row.created, row.created)
  assert.ok(row.form)
  assert.equal(row.form.note, '第二个下架')
  const direct = await admin.call('/admin/races/r07')
  assert.deepEqual(row, direct)

  // hidden=true 的赛事包含在分页中且保留私有字段。
  assert.equal(first.races.find(r => r.id === 'r07').hidden, true)
  assert.equal(second.races.find(r => r.id === 'r03').hidden, true)

  // type 筛选
  const trail = await admin.call('/admin/races?limit=10&type=trail')
  assert.deepEqual(trail.races.map(r => r.id), ['r06', 'r05', 'r03', 'r01'])
  assert.equal(trail.total, 4)

  // status 筛选：soon 折算覆盖 upcoming/not_started/pending
  const soon = await admin.call('/admin/races?limit=10&status=soon')
  assert.deepEqual(soon.races.map(r => r.id), ['r05', 'r04', 'r03', 'r02'])
  assert.equal(soon.total, 4)
  for (const status of ['open', 'closed', 'full']) {
    const res = await admin.call('/admin/races?limit=10&status=' + status)
    assert.ok(res.total > 0, status)
    assert.ok(res.races.every(r => r.status === status), status)
  }

  // q 匹配 name/location/region/source，前后空白应被裁剪
  const hangzhou = await admin.call('/admin/races?limit=10&q=%20%E6%9D%AD%E5%B7%9E%20')
  assert.deepEqual(hangzhou.races.map(r => r.id), ['r02', 'r01'])
  const source = await admin.call('/admin/races?limit=10&q=AI')
  assert.deepEqual(source.races.map(r => r.id), ['r02'])
  const region = await admin.call('/admin/races?limit=10&q=%E7%A6%8F%E5%BB%BA')
  assert.deepEqual(region.races.map(r => r.id), ['r03'])

  // reviewStatus 可选筛选：NULL 折算为 unreviewed
  const needsReview = await admin.call('/admin/races?limit=10&reviewStatus=needs_review')
  assert.deepEqual(needsReview.races.map(r => r.id), ['r03'])
  assert.equal(needsReview.total, 1)
  const unreviewed = await admin.call('/admin/races?limit=10&reviewStatus=unreviewed')
  assert.deepEqual(unreviewed.races.map(r => r.id), ['r05', 'r04'])
  assert.equal(unreviewed.total, 2)

  // sourceType 可选筛选：对应 races.source_name（即 form.sourceType）
  const manual = await admin.call('/admin/races?limit=10&sourceType=%E4%BA%BA%E5%B7%A5%E5%BD%95%E5%85%A5')
  assert.deepEqual(manual.races.map(r => r.id), ['r07', 'r01'])
  assert.equal(manual.total, 2)

  // 筛选与 SQL 分页组合：type+status+q+reviewStatus+sourceType 同时作用于 r03（下架赛事），
  // total 为当前筛选条件下的总数，publishedCount/hiddenCount 始终是全局统计，不受筛选影响。
  const combined = await admin.call(
    '/admin/races?limit=2&offset=0&type=trail&status=soon&q=%E8%B7%91&reviewStatus=needs_review&sourceType=%E8%B5%9B%E4%BA%8B%E5%AE%98%E7%BD%91',
  )
  assert.deepEqual(combined.races.map(r => r.id), ['r03'])
  assert.equal(combined.total, 1)
  assert.equal(combined.hasMore, false)
  assert.equal(combined.publishedCount, 5)
  assert.equal(combined.hiddenCount, 2)

  const pagedTrail = await admin.call('/admin/races?limit=2&offset=1&type=trail')
  assert.deepEqual(pagedTrail.races.map(r => r.id), ['r05', 'r03'])
  assert.equal(pagedTrail.total, 4)
  assert.equal(pagedTrail.hasMore, true)
  assert.equal(pagedTrail.publishedCount, 5)
  assert.equal(pagedTrail.hiddenCount, 2)

  // 下架/上架切换后，统计与分页随之更新。
  const toggled = await admin.call('/admin/races/r01', 'PATCH', { hidden: true, version: row.version }, 200)
  assert.equal(toggled.hidden, true)
  const afterToggle = await admin.call('/admin/races?limit=100')
  assert.equal(afterToggle.publishedCount, 4)
  assert.equal(afterToggle.hiddenCount, 3)
  assert.equal(afterToggle.total, 7)
})
