import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { request as httpRequest } from 'node:http'
import { fixture } from './fixture.mjs'
import { fileURLToPath } from 'node:url'

// Port 18791..18795 are dedicated to this file so `node --test` can run files
// concurrently without colliding with server.test.mjs (18789) or others.
const PORT = Number(process.env.ROLES_TEST_PORT || 18791)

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

function client(port = PORT, ip = '') {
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
          // Direct loopback requests spoofing X-Forwarded-For must not bypass
          // the IP rate limit; only the trusted gateway's header is honored.
          ...(ip ? { 'X-Forwarded-For': ip } : {}),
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

test('跑者自助注册、加盐哈希、角色固定与管理员严格隔离', async (t) => {
  const database = await fixture()
  const child = await boot(database)
  t.after(async () => {
    await stop(child)
    await database.close()
  })
  const admin = client()
  const runner = client()

  // Host-provisioned admin still bootstraps via setup.
  const adminPassword = 'AdminPassphrase-2026!'
  await admin.call('/auth/session').then(s => assert.deepEqual(s, {
    setup: true, needsReset: false, username: null, role: null, mustChangePassword: false,
  }))
  assert.equal((await admin.call('/auth/setup', 'POST', { username: 'raceadmin', password: adminPassword })).role, 'admin')
  assert.equal((await admin.call('/auth/session')).role, 'admin')

  const runnerPassword = 'TrailRunnerPassword-2026!'
  const registered = await runner.call('/auth/register', 'POST', {
    username: 'TrailRunner',
    password: runnerPassword,
    confirmPassword: runnerPassword,
    nickname: '山野跑者',
    consent: true,
  }, 201)
  assert.equal(registered.username, 'TrailRunner')
  assert.equal(registered.role, 'runner')
  assert.ok(registered.expires > Date.now())
  assert.match(runner.state.cookie, /^racepro_session=[a-f0-9]{64}$/)

  // Password is stored as an adaptive salted scrypt digest, never plaintext.
  const { rows } = await database.query(
    "SELECT username,display_name,email,role,password_hash FROM users WHERE lower(username)='trailrunner'",
  )
  assert.equal(rows.length, 1)
  assert.equal(rows[0].role, 'runner')
  assert.equal(rows[0].display_name, '山野跑者')
  assert.match(rows[0].password_hash, /^racepro-scrypt-v1\$[a-f0-9]{32}\$[a-f0-9]{128}$/)
  assert.ok(!rows[0].password_hash.includes(runnerPassword))

  // Session reflects the runner role.
  const session = await runner.call('/auth/session')
  assert.equal(session.username, 'TrailRunner')
  assert.equal(session.role, 'runner')
  assert.equal(session.setup, false)
  const adminSession = await admin.call('/auth/session')
  assert.equal(adminSession.username, 'raceadmin')
  assert.equal(adminSession.role, 'admin')

  // Both roles can read and write their own profile.
  const runnerProfile = await runner.call('/profile')
  assert.equal(runnerProfile.nickname, '山野跑者')
  await runner.call('/profile', 'PUT', { nickname: '山野跑者', realName: '张三' })
  assert.equal((await runner.call('/profile')).realName, '张三')
  assert.equal((await admin.call('/profile')).nickname, 'raceadmin')

  // Runner is forbidden from every admin surface; admin retains full access.
  await admin.call('/admin/races', 'GET', undefined, 200)
  await admin.call('/admin/ai-import-keys', 'GET', undefined, 200)
  for (const path of ['/admin/races', '/admin/ai-import-key', '/admin/ai-import-keys']) {
    await runner.call(path, 'GET', undefined, 403)
  }
  await runner.call('/admin/ai-import-keys', 'POST', { label: 'bot' }, 403)
  await runner.call('/admin/races', 'POST', {}, 403)
  const key = await admin.call('/admin/ai-import-keys', 'POST', { label: 'bot' }, 201)
  await runner.call('/admin/ai-import-keys/' + key.id, 'DELETE', undefined, 403)
  await admin.call('/admin/ai-import-keys/' + key.id, 'DELETE', undefined, 200)

  // Logout clears the role; login restores the correct role for both accounts.
  const cookieBefore = runner.state.cookie
  await runner.call('/auth/logout', 'POST', {})
  assert.deepEqual(await runner.call('/auth/session'), {
    setup: false, needsReset: false, username: null, role: null, mustChangePassword: false,
  })
  runner.state.cookie = cookieBefore
  assert.deepEqual(await runner.call('/auth/session'), {
    setup: false, needsReset: false, username: null, role: null, mustChangePassword: false,
  })
  await runner.call('/auth/login', 'POST', { username: 'trailrunner', password: runnerPassword })
  assert.equal((await runner.call('/auth/session')).role, 'runner')
  await runner.call('/admin/races', 'GET', undefined, 403)
  await runner.call('/auth/login', 'POST', { username: 'raceadmin', password: adminPassword })
  assert.equal((await runner.call('/auth/session')).role, 'admin')
  await runner.call('/admin/races', 'GET', undefined, 200)
})

test('注册字段校验、角色提权防护与全局大小写不敏感唯一性', async (t) => {
  const database = await fixture()
  const child = await boot(database, PORT + 1)
  t.after(async () => {
    await stop(child)
    await database.close()
  })
  const admin = client(PORT + 1)
  const valid = {
    username: 'RunnerOne',
    password: 'LongEnoughPassword-2026!',
    nickname: '跑者一号',
    consent: true,
  }
  await admin.call('/auth/setup', 'POST', { username: 'SiteAdmin', password: 'AdminPassphrase-2026!' })
  await admin.call('/auth/logout', 'POST', {})
  const duplicate = client(PORT + 1, '198.51.100.10')
  await duplicate.call('/auth/register', 'POST', valid, 201)

  // Client-supplied role is rejected and never persisted.
  const roleCheck = client(PORT + 1, '198.51.100.11')
  await roleCheck.call('/auth/register', 'POST', { ...valid, username: 'OtherRunner', role: 'admin' }, 422)
  assert.equal((await database.query("SELECT count(*)::int AS n FROM users WHERE username='OtherRunner'")).rows[0].n, 0)

  // Case-insensitive uniqueness across admins and runners, non-enumerating error.
  for (const name of ['siteadmin', 'SITEADMIN', 'runnerone', 'RUNNERONE']) {
    const body = await duplicate.call('/auth/register', 'POST', { ...valid, username: name }, 409)
    assert.deepEqual(body, { error: '账号不可用或注册受限，请更换账号或稍后重试。' })
  }

  // Field validation.
  const validator = client(PORT + 1, '198.51.100.12')
  for (const [patch, message] of [
    [{ username: 'ab' }, '跑者账号需为 3 至 64 位字母、数字、下划线或短横线。'],
    [{ username: 'bad user' }, '跑者账号需为 3 至 64 位字母、数字、下划线或短横线。'],
    [{ password: 'short' }, '密码需为 12 至 256 个字符。'],
    [{ nickname: 'x'.repeat(33) }, '昵称需为 1 至 32 个字符。'],
    [{ consent: false }, '请先阅读并同意服务与隐私说明。'],
    [{ username: 'samepass-and-longer', password: 'samepass-and-longer' }, '密码不能与账号相同。'],
  ]) {
    const body = await validator.call('/auth/register', 'POST', { ...valid, ...patch }, 422)
    assert.equal(body.error, message)
  }
})

test('注册频率限制按 IP 与账号窗口生效', async (t) => {
  const database = await fixture()
  const child = await boot(database, PORT + 2)
  t.after(async () => {
    await stop(child)
    await database.close()
  })
  const base = {
    password: 'LongEnoughPassword-2026!',
    nickname: '',
    consent: true,
  }
  // 5 attempts per IP per minute, including duplicate names; X-Forwarded-For
  // from a direct loopback caller is ignored (gateway trust boundary).
  const guest = client(PORT + 2, '198.51.100.20')
  for (let i = 0; i < 5; i++)
    await guest.call('/auth/register', 'POST', { ...base, username: 'Name' + i }, 201)
  await guest.call('/auth/register', 'POST', { ...base, username: 'SixthName' }, 429)
  // Even a new connection spoofing another X-Forwarded-For shares the real IP limit.
  assert.deepEqual(await client(PORT + 2, '203.0.113.99').call('/auth/register', 'POST', { ...base, username: 'SeventhName' }, 429),
    { error: '注册尝试过于频繁，请一分钟后重试。' })
  // Only the trusted local gateway's forwarded peer gets a separate bucket.
  // Node's fetch forbids overriding Host, so send the gateway-shaped request
  // with node:http (matching admin-proxy.mjs's upstream headers).
  const gateway = await new Promise((resolve, reject) => {
    const req = httpRequest({
      hostname: '127.0.0.1', port: PORT + 2, path: '/api/v1/auth/register', method: 'POST',
      headers: {
        host: '127.0.0.1:8080', origin: 'http://127.0.0.1:8080',
        'content-type': 'application/json', 'x-forwarded-for': '198.51.100.77',
      },
    }, res => {
      let text = ''
      res.on('data', chunk => { text += chunk })
      res.on('end', () => resolve({ status: res.statusCode, text }))
    })
    req.on('error', reject)
    req.end(JSON.stringify({ ...base, username: 'GatewayRunner' }))
  })
  assert.equal(gateway.status, 201, gateway.text)
  assert.equal(JSON.parse(gateway.text).role, 'runner')
})
