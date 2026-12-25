import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { fixture } from './fixture.mjs'

// 一次性验证脚本：复现并确认 "/admin/races 分页改造后记录数显示为 0" 的回归已修复。
// 不走 node --test 的默认发现（不以 .test.mjs 结尾），按需单独运行：
//   node backend/verify-admin-races-nonzero.mjs

const PORT = Number(process.env.VERIFY_PORT || 18899)
const RACE_COUNT = 299 // 对应线上报告的 299 场真实赛事

async function boot(database) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
    env: { ...database.env, PORT },
    windowsHide: true,
  })
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => { throw Error('服务未启动') }),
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

function client() {
  const state = { cookie: '' }
  return {
    async call(path, method = 'GET', body, code = 200) {
      const res = await fetch('http://127.0.0.1:' + PORT + '/api/v1' + path, {
        method,
        headers: { origin: 'http://127.0.0.1:' + PORT, cookie: state.cookie, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      if (res.headers.has('set-cookie')) state.cookie = res.headers.get('set-cookie').split(';')[0]
      const value = await res.json()
      assert.equal(res.status, code, JSON.stringify(value))
      return value
    },
  }
}

async function seed(database, count) {
  const types = ['trail', 'marathon']
  const statuses = ['open', 'upcoming', 'not_started', 'pending', 'closed', 'full']
  for (let i = 0; i < count; i++) {
    const id = 'race-' + String(i).padStart(4, '0')
    await database.query(`
      INSERT INTO races(id,name,name_norm,race_type,status,event_date,location,region,source_name,
        description,deadline,deadline_text,created_at)
      VALUES($1,$2,lower($2),$3,$4,$5,$6,$7,$8,$9,'2028-04-01T00:00+08:00','2028-04-01',now() - ($10 || ' seconds')::interval)`,
      [id, '赛事 ' + i, types[i % types.length], statuses[i % statuses.length],
        '2028-0' + ((i % 9) + 1) + '-01', '城市' + i, '区域' + (i % 5), '人工录入',
        '描述 ' + i, String((count - i) * 10)])
    await database.query(`
      INSERT INTO race_editor(race_id,version,hidden,review_status) VALUES($1,2,$2,'reviewed')`,
      [id, i % 11 === 0]) // 少量下架记录，贴近真实数据分布
  }
}

test('验证: 管理员分页请求 limit=16&offset=0 不再把 299 场赛事显示为 0 场', async (t) => {
  const database = await fixture()
  await seed(database, RACE_COUNT)
  const child = await boot(database)
  t.after(async () => { await stop(child); await database.close() })

  const admin = client()
  await admin.call('/auth/setup', 'POST', { username: 'verifyadmin', password: 'Verify#Pass123' })

  const page = await admin.call('/admin/races?limit=16&offset=0')

  console.log('races.length =', page.races.length)
  console.log('total =', page.total)
  console.log('hasMore =', page.hasMore)
  console.log('publishedCount + hiddenCount =', page.publishedCount + page.hiddenCount)

  assert.ok(Array.isArray(page.races) && page.races.length > 0, 'races 数组不应为空')
  assert.equal(page.races.length, 16, 'limit=16 时应返回 16 条')
  assert.equal(page.total, RACE_COUNT, `total 应等于数据库里的赛事总数 ${RACE_COUNT}`)
  assert.equal(page.hasMore, true)
  assert.equal(page.publishedCount + page.hiddenCount, RACE_COUNT)

  console.log('\n✅ 验证通过：299 场赛事场景下，/admin/races?limit=16&offset=0 返回 races 非空且 total=299，回归已修复。')
})
