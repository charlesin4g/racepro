import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createHash, randomBytes } from 'node:crypto'
import { request as httpRequest } from 'node:http'
import { fileURLToPath } from 'node:url'
import { fixture } from './fixture.mjs'
import { hashPassword } from './auth.mjs'
import { TEMPORARY_PASSWORD_LENGTH, generateTemporaryPassword, isUuid } from './accounts.mjs'

const PORT_SESSION = Number(process.env.ACCOUNTS_SESSION_TEST_PORT || 18811)
const PORT_RATE = Number(process.env.ACCOUNTS_RATE_TEST_PORT || 18815)
const PORT_RESET = Number(process.env.ACCOUNTS_RESET_TEST_PORT || 18816)
const PORT_SELF = Number(process.env.ACCOUNTS_SELF_TEST_PORT || 18817)
const PORT_AUTH = Number(process.env.ACCOUNTS_AUTH_TEST_PORT || 18818)
const PORT_RACE = Number(process.env.ACCOUNTS_RACE_TEST_PORT || 18819)

async function boot(database, port) {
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

function client(port, { ip } = {}) {
  const state = { cookie: '', lastSetCookie: '' }
  return {
    state,
    async call(path, method = 'GET', body, code = 200) {
      const res = await fetch('http://127.0.0.1:' + port + '/api/v1' + path, {
        method,
        headers: {
          origin: 'http://127.0.0.1:' + port,
          cookie: state.cookie,
          'Content-Type': 'application/json',
          ...(ip ? { 'X-Forwarded-For': ip } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const setCookie = res.headers.get('set-cookie')
      if (setCookie) {
        state.lastSetCookie = setCookie
        state.cookie = setCookie.split(';')[0]
      }
      const value = await res.json()
      assert.equal(res.status, code, JSON.stringify(value))
      return value
    },
  }
}

// 经可信本地网关（Host 127.0.0.1:8080）发起请求，X-Forwarded-For 才被信任为客户端 IP。
function gatewayCall(port, path, { method = 'GET', ip, body, cookie } = {}) {
  return new Promise((resolve, reject) => {
    const headers = {
      host: '127.0.0.1:8080',
      origin: 'http://127.0.0.1:8080',
      'content-type': 'application/json',
    }
    if (ip) headers['x-forwarded-for'] = ip
    if (cookie) headers.cookie = cookie
    const req = httpRequest({
      hostname: '127.0.0.1', port, path: '/api/v1' + path, method, headers,
    }, res => {
      let text = ''
      res.on('data', chunk => { text += chunk })
      res.on('end', () => {
        let json = null
        try { json = JSON.parse(text) } catch {}
        resolve({ status: res.statusCode, json, text, setCookie: res.headers['set-cookie'] })
      })
    })
    req.on('error', reject)
    if (body === undefined) req.end()
    else req.end(JSON.stringify(body))
  })
}

async function gateway(port, path, opts, expectedStatus) {
  const result = await gatewayCall(port, path, opts)
  assert.equal(result.status, expectedStatus, result.text)
  return result
}

test('临时密码生成工具：16 位字母数字、去易混字符、带字母数字且不等于用户名', () => {
  assert.equal(TEMPORARY_PASSWORD_LENGTH, 16)
  assert.equal(isUuid('123e4567-e89b-42d3-a456-426614174000'), true)
  assert.equal(isUuid('not-a-uuid'), false)
  for (let i = 0; i < 30; i += 1) {
    const value = generateTemporaryPassword('sampleuser')
    assert.equal(value.length, 16)
    assert.match(value, /^[A-Za-z0-9]+$/)
    assert.doesNotMatch(value, /[IlO01]/)
    assert.match(value, /[A-Za-z]/)
    assert.match(value, /[0-9]/)
    assert.notEqual(value.toLowerCase(), 'sampleuser')
  }
})

test('会话持久化：DB 仅存 token 哈希、重启不掉线、password_stamp 不一致即失效', async (t) => {
  const database = await fixture()
  let server = await boot(database, PORT_SESSION)
  t.after(async () => {
    await stop(server)
    await database.close()
  })
  const admin = client(PORT_SESSION)
  const runner = client(PORT_SESSION)
  await admin.call('/auth/setup', 'POST', { username: 'sessionadmin', password: 'AdminPassphrase-2026!' })
  const registered = await runner.call('/auth/register', 'POST', {
    username: 'persistrunner', password: 'RunnerPassword-2026!',
    confirmPassword: 'RunnerPassword-2026!', nickname: '持久跑者', consent: true,
  }, 201)
  assert.deepEqual(Object.keys(registered).sort(),
    ['expires', 'mustChangePassword', 'role', 'username'])
  assert.equal(registered.mustChangePassword, false)
  const match = /^racepro_session=([a-f0-9]{64}); Path=\/api\/v1; HttpOnly; SameSite=Strict; Max-Age=28800$/
    .exec(runner.state.lastSetCookie)
  assert.ok(match, runner.state.lastSetCookie)
  const token = match[1]
  assert.equal(runner.state.cookie, 'racepro_session=' + token)

  const userRow = (await database.query(
    "SELECT id, password_hash FROM users WHERE username='persistrunner'")).rows[0]
  const hashOf = value => createHash('sha256').update(value).digest()
  const sessionRows = (await database.query(
    'SELECT token_hash, user_id, expires_at, created_at, password_stamp FROM user_sessions WHERE user_id=$1',
    [userRow.id])).rows
  assert.equal(sessionRows.length, 1)
  const row = sessionRows[0]
  assert.equal(Buffer.isBuffer(row.token_hash), true)
  assert.equal(row.token_hash.length, 32)
  assert.deepEqual(row.token_hash, hashOf(token))
  assert.notEqual(row.token_hash.toString('utf8'), token)
  assert.deepEqual(row.password_stamp, hashOf(userRow.password_hash))
  assert.equal(row.user_id, userRow.id)
  const ttlMs = row.expires_at.getTime() - row.created_at.getTime()
  assert.ok(ttlMs > 7.5 * 3600 * 1000 && ttlMs < 8.5 * 3600 * 1000, String(ttlMs))

  const before = await runner.call('/auth/session')
  assert.deepEqual(before, {
    setup: false, needsReset: false, username: 'persistrunner', role: 'runner',
    expires: registered.expires, mustChangePassword: false,
  })
  await runner.call('/profile')
  await runner.call('/results')

  // 重启服务进程：旧 cookie 仍有效
  await stop(server)
  server = await boot(database, PORT_SESSION)
  const afterRestart = await runner.call('/auth/session')
  assert.deepEqual(afterRestart, before)
  await runner.call('/profile')
  await runner.call('/results')

  // 直接变更 users.password_hash：password_stamp 不一致 → 删除该会话并视为未登录
  const directPassword = 'DirectChangedPassword-2026!'
  const directHash = await hashPassword(directPassword)
  await database.query('UPDATE users SET password_hash=$1 WHERE id=$2', [directHash, userRow.id])
  assert.equal((await database.query(
    'SELECT count(*)::int AS n FROM user_sessions WHERE user_id=$1', [userRow.id])).rows[0].n, 1)
  assert.equal((await runner.call('/auth/session')).username, null)
  await runner.call('/profile', 'GET', undefined, 401)
  assert.equal((await database.query(
    'SELECT count(*)::int AS n FROM user_sessions WHERE user_id=$1', [userRow.id])).rows[0].n, 0)

  // 旧密码不可登录，直接设定后的新密码可登录；建立会话时清理过期会话
  const expiredHash = randomBytes(32)
  await database.query(
    "INSERT INTO user_sessions(token_hash,user_id,expires_at,password_stamp) VALUES($1,$2,now()-interval '1 hour',$3)",
    [expiredHash, userRow.id, hashOf(directHash)])
  const fresh = client(PORT_SESSION)
  await fresh.call('/auth/login', 'POST', { username: 'persistrunner', password: 'RunnerPassword-2026!' }, 401)
  const login = await fresh.call('/auth/login', 'POST',
    { username: 'persistrunner', password: directPassword })
  assert.equal(login.username, 'persistrunner')
  assert.equal(login.role, 'runner')
  assert.equal(login.mustChangePassword, false)
  await fresh.call('/profile')
  assert.equal((await database.query(
    'SELECT count(*)::int AS n FROM user_sessions WHERE token_hash=$1', [expiredHash])).rows[0].n, 0)
  assert.equal((await database.query(
    'SELECT count(*)::int AS n FROM user_sessions WHERE user_id=$1', [userRow.id])).rows[0].n, 1)
})

test('登录/注册限流持久化：按 IP+账号隔离、换 IP/账号不受影响、重启后仍生效', async (t) => {
  const database = await fixture()
  let server = await boot(database, PORT_RATE)
  t.after(async () => {
    await stop(server)
    await database.close()
  })
  const admin = client(PORT_RATE)
  await admin.call('/auth/setup', 'POST', { username: 'rateadmin', password: 'AdminPassphrase-2026!' })

  const alicePassword = 'AliceLongPassword-2026!'
  const bobPassword = 'BobLongPassword-2026!'
  await gateway(PORT_RATE, '/auth/register', {
    method: 'POST', ip: '203.0.113.10',
    body: { username: 'loginalice', password: alicePassword, confirmPassword: alicePassword, nickname: 'Alice', consent: true },
  }, 201)
  await gateway(PORT_RATE, '/auth/register', {
    method: 'POST', ip: '203.0.113.11',
    body: { username: 'loginbob', password: bobPassword, confirmPassword: bobPassword, nickname: 'Bob', consent: true },
  }, 201)

  // 同账号同 IP：5 次失败后第 6 次 429（第 6 次即使密码正确也 429）
  for (let i = 0; i < 5; i += 1) {
    const result = await gateway(PORT_RATE, '/auth/login', {
      method: 'POST', ip: '203.0.113.20', body: { username: 'LoginAlice', password: 'WrongPassword-2026!' },
    }, 401)
    assert.equal(result.json.error, '账号或密码错误。')
  }
  const blocked = await gateway(PORT_RATE, '/auth/login', {
    method: 'POST', ip: '203.0.113.20', body: { username: 'loginalice', password: alicePassword },
  }, 429)
  assert.equal(blocked.json.error, '尝试次数过多，请一分钟后再试。')
  assert.equal((await database.query(
    "SELECT count(*)::int AS n FROM auth_attempts WHERE kind='login' AND key=$1",
    ['ip:203.0.113.20|user:loginalice'])).rows[0].n, 5)

  // 同 IP 另一账号不受影响；同账号换 IP 不受影响
  assert.equal((await gateway(PORT_RATE, '/auth/login', {
    method: 'POST', ip: '203.0.113.20', body: { username: 'loginbob', password: bobPassword },
  }, 200)).json.username, 'loginbob')
  assert.equal((await gateway(PORT_RATE, '/auth/login', {
    method: 'POST', ip: '203.0.113.21', body: { username: 'loginalice', password: alicePassword },
  }, 200)).json.username, 'loginalice')
  assert.equal((await database.query(
    "SELECT count(*)::int AS n FROM auth_attempts WHERE kind='login' AND key=$1",
    ['ip:203.0.113.21|user:loginalice'])).rows[0].n, 0)
  // .20 的 alice 仍在限流窗口内
  await gateway(PORT_RATE, '/auth/login', {
    method: 'POST', ip: '203.0.113.20', body: { username: 'loginalice', password: alicePassword },
  }, 429)

  // 成功登录清除本 key 的失败计数
  for (let i = 0; i < 2; i += 1)
    await gateway(PORT_RATE, '/auth/login', {
      method: 'POST', ip: '203.0.113.22', body: { username: 'loginalice', password: 'WrongPassword-2026!' },
    }, 401)
  assert.equal((await database.query(
    "SELECT count(*)::int AS n FROM auth_attempts WHERE kind='login' AND key=$1",
    ['ip:203.0.113.22|user:loginalice'])).rows[0].n, 2)
  await gateway(PORT_RATE, '/auth/login', {
    method: 'POST', ip: '203.0.113.22', body: { username: 'loginalice', password: alicePassword },
  }, 200)
  assert.equal((await database.query(
    "SELECT count(*)::int AS n FROM auth_attempts WHERE kind='login' AND key=$1",
    ['ip:203.0.113.22|user:loginalice'])).rows[0].n, 0)

  // 直连回环伪造 X-Forwarded-For 被忽略：按真实 socket IP 127.0.0.1 计数
  const spoof = client(PORT_RATE, { ip: '198.51.100.99' })
  await spoof.call('/auth/login', 'POST', { username: 'loginbob', password: 'WrongPassword-2026!' }, 401)
  assert.equal((await database.query(
    "SELECT count(*)::int AS n FROM auth_attempts WHERE kind='login' AND key=$1",
    ['ip:127.0.0.1|user:loginbob'])).rows[0].n, 1)
  assert.equal((await database.query(
    "SELECT count(*)::int AS n FROM auth_attempts WHERE kind='login' AND key LIKE '%198.51.100.99%'")).rows[0].n, 0)

  // 注册限流：用户名 3 次/60s（大小写不敏感）、IP 5 次/60s
  const regBase = { password: 'RegPassword-2026!', nickname: '', consent: true }
  await gateway(PORT_RATE, '/auth/register', {
    method: 'POST', ip: '203.0.113.40', body: { ...regBase, username: 'RegName' },
  }, 201)
  await gateway(PORT_RATE, '/auth/register', {
    method: 'POST', ip: '203.0.113.40', body: { ...regBase, username: 'RegName' },
  }, 409)
  await gateway(PORT_RATE, '/auth/register', {
    method: 'POST', ip: '203.0.113.40', body: { ...regBase, username: 'REGNAME' },
  }, 409)
  const nameLimited = await gateway(PORT_RATE, '/auth/register', {
    method: 'POST', ip: '203.0.113.40', body: { ...regBase, username: 'regname' },
  }, 429)
  assert.equal(nameLimited.json.error, '注册尝试过于频繁，请一分钟后重试。')
  await gateway(PORT_RATE, '/auth/register', {
    method: 'POST', ip: '203.0.113.40', body: { ...regBase, username: 'RegOther1' },
  }, 201)
  await gateway(PORT_RATE, '/auth/register', {
    method: 'POST', ip: '203.0.113.40', body: { ...regBase, username: 'RegOther2' },
  }, 201)
  const ipLimited = await gateway(PORT_RATE, '/auth/register', {
    method: 'POST', ip: '203.0.113.40', body: { ...regBase, username: 'RegOther3' },
  }, 429)
  assert.equal(ipLimited.json.error, '注册尝试过于频繁，请一分钟后重试。')
  assert.equal((await database.query(
    "SELECT count(*)::int AS n FROM auth_attempts WHERE kind='register' AND key=$1",
    ['ip:203.0.113.40'])).rows[0].n, 5)
  assert.equal((await database.query(
    "SELECT count(*)::int AS n FROM auth_attempts WHERE kind='register' AND key=$1",
    ['user:regname'])).rows[0].n, 3)

  // 重启后登录与注册限流仍生效
  await stop(server)
  server = await boot(database, PORT_RATE)
  await gateway(PORT_RATE, '/auth/login', {
    method: 'POST', ip: '203.0.113.20', body: { username: 'loginalice', password: alicePassword },
  }, 429)
  await gateway(PORT_RATE, '/auth/login', {
    method: 'POST', ip: '203.0.113.23', body: { username: 'loginalice', password: alicePassword },
  }, 200)
  await gateway(PORT_RATE, '/auth/register', {
    method: 'POST', ip: '203.0.113.40', body: { ...regBase, username: 'RegOther4' },
  }, 429)
  await gateway(PORT_RATE, '/auth/register', {
    method: 'POST', ip: '203.0.113.41', body: { ...regBase, username: 'regname' },
  }, 429)
  await gateway(PORT_RATE, '/auth/register', {
    method: 'POST', ip: '203.0.113.41', body: { ...regBase, username: 'RegFresh' },
  }, 201)
})

test('管理员重置跑者密码：临时密码一次性展示、强制改密、旧会话失效、审计可查', async (t) => {
  const database = await fixture()
  const server = await boot(database, PORT_RESET)
  t.after(async () => {
    await stop(server)
    await database.close()
  })
  const guest = client(PORT_RESET)
  const admin = client(PORT_RESET)
  const runner = client(PORT_RESET)
  const otherDevice = client(PORT_RESET)
  await admin.call('/auth/setup', 'POST', { username: 'resetadmin', password: 'AdminPassphrase-2026!' })
  const runnerPassword = 'RunnerPassword-2026!'
  await runner.call('/auth/register', 'POST', {
    username: 'resetrunner', password: runnerPassword, confirmPassword: runnerPassword,
    nickname: '重置跑者', consent: true,
  }, 201)
  await client(PORT_RESET).call('/auth/register', 'POST', {
    username: 'resetrunner2', password: runnerPassword, confirmPassword: runnerPassword,
    consent: true,
  }, 201)
  await otherDevice.call('/auth/login', 'POST', { username: 'resetrunner', password: runnerPassword })

  const rows = (await database.query(
    "SELECT id, username, password_hash FROM users WHERE username IN ('resetrunner','resetrunner2','resetadmin')")).rows
  const userIds = Object.fromEntries(rows.map(r => [r.username, r.id]))
  const oldHash = rows.find(r => r.username === 'resetrunner').password_hash
  assert.equal((await database.query(
    'SELECT count(*)::int AS n FROM user_sessions WHERE user_id=$1', [userIds.resetrunner])).rows[0].n, 2)
  assert.equal((await database.query(
    'SELECT count(*)::int AS n FROM user_sessions WHERE user_id=$1', [userIds.resetrunner2])).rows[0].n, 1)

  // 权限：仅管理员
  await guest.call('/admin/accounts', 'GET', undefined, 401)
  await runner.call('/admin/accounts', 'GET', undefined, 403)
  await guest.call('/admin/accounts', 'POST', {}, 401)
  await runner.call('/admin/accounts', 'POST', {}, 403)
  await guest.call('/admin/audit-log', 'GET', undefined, 401)
  await runner.call('/admin/audit-log', 'GET', undefined, 403)
  await guest.call(`/admin/accounts/${userIds.resetrunner}/reset-password`, 'POST', undefined, 401)
  await runner.call(`/admin/accounts/${userIds.resetrunner}/reset-password`, 'POST', undefined, 403)

  // 管理员列出跑者：仅 runner，含 createdAt/mustChangePassword/nickname，按创建时间倒序
  const listed = await admin.call('/admin/accounts')
  assert.deepEqual(Object.keys(listed), ['accounts'])
  assert.equal(listed.accounts.length, 2)
  for (const account of listed.accounts) {
    assert.deepEqual(Object.keys(account).sort(),
      ['createdAt', 'id', 'mustChangePassword', 'nickname', 'role', 'username'])
    assert.equal(account.role, 'runner')
    assert.equal(account.mustChangePassword, false)
    assert.match(account.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    assert.ok(!Number.isNaN(Date.parse(account.createdAt)))
  }
  assert.equal(listed.accounts.some(a => a.username === 'resetadmin'), false)
  const a1 = listed.accounts.find(a => a.username === 'resetrunner')
  const a2 = listed.accounts.find(a => a.username === 'resetrunner2')
  assert.equal(a1.id, userIds.resetrunner)
  assert.equal(a1.nickname, '重置跑者')
  assert.equal(a2.nickname, 'resetrunner2')
  const expectedOrder = [...listed.accounts].sort((x, y) =>
    y.createdAt.localeCompare(x.createdAt) || x.username.localeCompare(y.username))
  assert.deepEqual(listed.accounts.map(a => a.id), expectedOrder.map(a => a.id))

  // 非法 / 不存在 / admin 账号 → 404
  for (const target of ['not-a-uuid', '00000000-0000-4000-8000-000000000000', userIds.resetadmin]) {
    const missing = await admin.call(`/admin/accounts/${target}/reset-password`, 'POST', undefined, 404)
    assert.equal(missing.error, '跑者账号不存在')
  }

  // 重置：返回一次性临时密码，库中只存 scrypt 哈希，旧会话立即失效
  const reset = await admin.call(`/admin/accounts/${userIds.resetrunner}/reset-password`, 'POST', {})
  assert.deepEqual(Object.keys(reset).sort(),
    ['mustChangePassword', 'temporaryPassword', 'userId', 'username'])
  assert.equal(reset.userId, userIds.resetrunner)
  assert.equal(reset.username, 'resetrunner')
  assert.equal(reset.mustChangePassword, true)
  const temporaryPassword = reset.temporaryPassword
  assert.equal(typeof temporaryPassword, 'string')
  assert.ok(temporaryPassword.length >= 12)
  assert.match(temporaryPassword, /^[A-Za-z0-9]+$/)
  assert.match(temporaryPassword, /[A-Za-z]/)
  assert.match(temporaryPassword, /[0-9]/)
  assert.notEqual(temporaryPassword.toLowerCase(), 'resetrunner')
  assert.notEqual(temporaryPassword, runnerPassword)

  const afterReset = (await database.query(
    "SELECT password_hash, must_change_password FROM users WHERE id=$1", [userIds.resetrunner])).rows[0]
  assert.match(afterReset.password_hash, /^racepro-scrypt-v1\$[a-f0-9]{32}\$[a-f0-9]{128}$/)
  assert.notEqual(afterReset.password_hash, oldHash)
  assert.equal(afterReset.password_hash.includes(temporaryPassword), false)
  assert.equal(afterReset.must_change_password, true)
  assert.equal((await database.query(
    'SELECT count(*)::int AS n FROM user_sessions WHERE user_id=$1', [userIds.resetrunner])).rows[0].n, 0)

  // 旧会话立即 401；审计记录存在且无明文密码
  await runner.call('/profile', 'GET', undefined, 401)
  await otherDevice.call('/results', 'GET', undefined, 401)
  assert.deepEqual(await runner.call('/auth/session'), {
    setup: false, needsReset: false, username: null, role: null, mustChangePassword: false,
  })
  const auditRows = (await database.query(
    'SELECT actor, action, target_user_id::text AS "targetUserId", target_username AS "targetUsername", detail FROM admin_audit_log')).rows
  assert.equal(auditRows.length, 1)
  assert.deepEqual(auditRows[0], {
    actor: 'resetadmin', action: 'password_reset', targetUserId: userIds.resetrunner,
    targetUsername: 'resetrunner', detail: { mustChangePassword: true },
  })
  const auditRaw = JSON.stringify(auditRows)
  assert.equal(auditRaw.includes(temporaryPassword), false)
  assert.equal(auditRaw.includes(runnerPassword), false)

  const auditApi = await admin.call('/admin/audit-log')
  assert.equal(auditApi.total, 1)
  assert.equal(auditApi.limit, 20)
  assert.equal(auditApi.offset, 0)
  assert.equal(auditApi.entries.length, 1)
  const entry = auditApi.entries[0]
  assert.deepEqual(Object.keys(entry).sort(),
    ['action', 'actor', 'createdAt', 'detail', 'id', 'targetUserId', 'targetUsername'])
  assert.equal(typeof entry.id, 'number')
  assert.equal(entry.action, 'password_reset')
  assert.equal(entry.actor, 'resetadmin')
  assert.equal(entry.targetUserId, userIds.resetrunner)
  assert.equal(entry.targetUsername, 'resetrunner')
  assert.deepEqual(entry.detail, { mustChangePassword: true })
  assert.ok(!Number.isNaN(Date.parse(entry.createdAt)))
  assert.equal(JSON.stringify(auditApi).includes(temporaryPassword), false)

  // 管理员列表反映 mustChangePassword
  const listedAfter = await admin.call('/admin/accounts')
  assert.equal(listedAfter.accounts.find(a => a.id === userIds.resetrunner).mustChangePassword, true)

  // 旧密码不可登录；临时密码登录成功且 mustChangePassword: true
  const oldLogin = client(PORT_RESET)
  assert.equal((await oldLogin.call('/auth/login', 'POST',
    { username: 'resetrunner', password: runnerPassword }, 401)).error, '账号或密码错误。')
  const temp = client(PORT_RESET)
  const tempLogin = await temp.call('/auth/login', 'POST',
    { username: 'resetrunner', password: temporaryPassword })
  assert.deepEqual(Object.keys(tempLogin).sort(),
    ['expires', 'mustChangePassword', 'role', 'username'])
  assert.equal(tempLogin.username, 'resetrunner')
  assert.equal(tempLogin.role, 'runner')
  assert.equal(tempLogin.mustChangePassword, true)
  assert.ok(tempLogin.expires > Date.now())
  assert.deepEqual(await temp.call('/auth/session'), {
    setup: false, needsReset: false, username: 'resetrunner', role: 'runner',
    expires: tempLogin.expires, mustChangePassword: true,
  })

  // 强制改密：除 auth/session、auth/password、auth/logout 外需登录接口一律 403 + code
  for (const [path, method, body] of [
    ['/results', 'GET', undefined],
    ['/profile', 'GET', undefined],
    ['/profile', 'PUT', { nickname: '改不了' }],
    ['/me/races', 'GET', undefined],
  ]) {
    const denied = await temp.call(path, method, body, 403)
    assert.deepEqual(denied, { error: '请先修改初始密码。', code: 'must_change_password' }, path)
  }
  // 管理员不受影响
  await admin.call('/admin/accounts')

  // 改密校验
  assert.equal((await temp.call('/auth/password', 'POST',
    { currentPassword: 'WrongCurrentPassword!', newPassword: 'BrandNewRunnerPass-2026!' }, 422)).error,
  '当前密码错误。')
  assert.equal((await temp.call('/auth/password', 'POST',
    { currentPassword: temporaryPassword, newPassword: 'short' }, 422)).error,
  '新密码需为 12 至 256 个字符。')
  assert.equal((await temp.call('/auth/password', 'POST',
    { currentPassword: temporaryPassword, newPassword: temporaryPassword }, 422)).error,
  '新密码不能与当前密码相同。')
  assert.equal((await temp.call('/auth/session')).mustChangePassword, true)

  // 成功改密：must_change_password=false、删除全部会话、清 cookie、返回原形状
  const newPassword = 'BrandNewRunnerPass-2026!'
  const tempCookie = temp.state.cookie
  const changed = await temp.call('/auth/password', 'POST',
    { currentPassword: temporaryPassword, newPassword })
  assert.deepEqual(changed, { username: null, role: null })
  assert.match(temp.state.lastSetCookie, /^racepro_session=;.*Max-Age=0/)
  const afterChange = (await database.query(
    "SELECT password_hash, must_change_password FROM users WHERE id=$1", [userIds.resetrunner])).rows[0]
  assert.equal(afterChange.must_change_password, false)
  assert.notEqual(afterChange.password_hash, afterReset.password_hash)
  assert.equal(afterChange.password_hash.includes(newPassword), false)
  assert.equal((await database.query(
    'SELECT count(*)::int AS n FROM user_sessions WHERE user_id=$1', [userIds.resetrunner])).rows[0].n, 0)
  // 旧临时会话 cookie 已失效
  temp.state.cookie = tempCookie
  await temp.call('/results', 'GET', undefined, 401)
  assert.equal((await temp.call('/auth/session')).username, null)

  // 旧临时密码不可登录；新密码可登录且不再强制改密
  const tempAgain = client(PORT_RESET)
  assert.equal((await tempAgain.call('/auth/login', 'POST',
    { username: 'resetrunner', password: temporaryPassword }, 401)).error, '账号或密码错误。')
  const fresh = client(PORT_RESET)
  const freshLogin = await fresh.call('/auth/login', 'POST',
    { username: 'resetrunner', password: newPassword })
  assert.equal(freshLogin.mustChangePassword, false)
  assert.equal((await fresh.call('/profile')).nickname, '重置跑者')
  assert.equal((await fresh.call('/results')) !== undefined, true)

  // 其他跑者会话不受影响
  const otherStill = client(PORT_RESET)
  await otherStill.call('/auth/login', 'POST', { username: 'resetrunner2', password: runnerPassword })
  await otherStill.call('/profile')
  // 自助改密不写审计；审计仍只有一次 password_reset 且无密码明文
  const auditFinal = await admin.call('/admin/audit-log')
  assert.equal(auditFinal.total, 1)
  assert.equal(JSON.stringify(auditFinal).includes(temporaryPassword), false)
  assert.equal(JSON.stringify(auditFinal).includes(newPassword), false)
})

test('跑者自助改密：校验当前密码、改密后旧密码与所有旧会话失效、不写审计', async (t) => {
  const database = await fixture()
  const server = await boot(database, PORT_SELF)
  t.after(async () => {
    await stop(server)
    await database.close()
  })
  const admin = client(PORT_SELF)
  const deviceA = client(PORT_SELF)
  const deviceB = client(PORT_SELF)
  await admin.call('/auth/setup', 'POST', { username: 'selfadmin', password: 'AdminPassphrase-2026!' })
  const oldPassword = 'OldSelfPassword-2026!'
  const newPassword = 'NewSelfPassword-2026!x'
  await deviceA.call('/auth/register', 'POST', {
    username: 'selfrunner', password: oldPassword, confirmPassword: oldPassword,
    nickname: '自助改密', consent: true,
  }, 201)
  await deviceB.call('/auth/login', 'POST', { username: 'selfrunner', password: oldPassword })
  const user = (await database.query(
    "SELECT id, password_hash FROM users WHERE username='selfrunner'")).rows[0]
  assert.equal((await database.query(
    'SELECT count(*)::int AS n FROM user_sessions WHERE user_id=$1', [user.id])).rows[0].n, 2)
  await deviceA.call('/profile')
  await deviceB.call('/profile')
  await deviceB.call('/results')

  // 未登录不可改密
  await client(PORT_SELF).call('/auth/password', 'POST',
    { currentPassword: oldPassword, newPassword }, 401)
  // 当前密码错误、新密码过短、新旧相同
  assert.equal((await deviceA.call('/auth/password', 'POST',
    { currentPassword: 'WrongPassword-2026!', newPassword }, 422)).error, '当前密码错误。')
  assert.equal((await database.query(
    'SELECT count(*)::int AS n FROM user_sessions WHERE user_id=$1', [user.id])).rows[0].n, 2)
  assert.equal((await deviceA.call('/auth/password', 'POST',
    { currentPassword: oldPassword, newPassword: 'short' }, 422)).error, '新密码需为 12 至 256 个字符。')
  assert.equal((await deviceA.call('/auth/password', 'POST',
    { currentPassword: oldPassword, newPassword: oldPassword }, 422)).error, '新密码不能与当前密码相同。')

  const cookieA = deviceA.state.cookie
  const cookieB = deviceB.state.cookie
  const changed = await deviceA.call('/auth/password', 'POST',
    { currentPassword: oldPassword, newPassword })
  assert.deepEqual(changed, { username: null, role: null })
  assert.match(deviceA.state.lastSetCookie, /^racepro_session=;.*Max-Age=0/)
  const after = (await database.query(
    'SELECT password_hash, must_change_password FROM users WHERE id=$1', [user.id])).rows[0]
  assert.notEqual(after.password_hash, user.password_hash)
  assert.equal(after.password_hash.includes(newPassword), false)
  assert.match(after.password_hash, /^racepro-scrypt-v1\$[a-f0-9]{32}\$[a-f0-9]{128}$/)
  assert.equal(after.must_change_password, false)
  assert.equal((await database.query(
    'SELECT count(*)::int AS n FROM user_sessions WHERE user_id=$1', [user.id])).rows[0].n, 0)

  // 两端旧会话全部失效
  deviceB.state.cookie = cookieB
  await deviceB.call('/profile', 'GET', undefined, 401)
  await deviceB.call('/results', 'GET', undefined, 401)
  assert.equal((await deviceB.call('/auth/session')).username, null)
  deviceA.state.cookie = cookieA
  await deviceA.call('/profile', 'GET', undefined, 401)
  assert.equal((await deviceA.call('/auth/session')).username, null)

  // 旧密码不可登录，新密码可登录且不受强制改密限制
  const oldLogin = client(PORT_SELF)
  assert.equal((await oldLogin.call('/auth/login', 'POST',
    { username: 'selfrunner', password: oldPassword }, 401)).error, '账号或密码错误。')
  const fresh = client(PORT_SELF)
  const login = await fresh.call('/auth/login', 'POST',
    { username: 'selfrunner', password: newPassword })
  assert.equal(login.mustChangePassword, false)
  assert.equal(login.username, 'selfrunner')
  assert.equal((await fresh.call('/profile')).nickname, '自助改密')
  await fresh.call('/results')

  // 自助改密不产生管理审计
  const audit = await admin.call('/admin/audit-log')
  assert.equal(audit.total, 0)
  assert.deepEqual(audit.entries, [])
})

test('未知账号登录返回 401 不创建管理员，超长用户名默认昵称按 32 字符截断', async (t) => {
  const database = await fixture()
  const server = await boot(database, PORT_AUTH)
  t.after(async () => {
    await stop(server)
    await database.close()
  })
  const anon = client(PORT_AUTH)

  // allowSetup 环境（PGlite）且尚无管理员：登录未知账号不得触发 db.setup。
  const beforeSetup = await anon.call('/auth/login', 'POST',
    { username: 'ghost', password: 'GhostPassword-2026!' }, 403)
  assert.equal(beforeSetup.error, '请联系本机管理员配置登录凭据。')
  assert.equal((await database.query("SELECT count(*)::int AS n FROM users WHERE role='admin'")).rows[0].n, 0)
  assert.equal((await database.query(
    "SELECT count(*)::int AS n FROM users WHERE username='ghost'")).rows[0].n, 0)

  // /auth/setup 仍可正常创建管理员；已有管理员后未知账号登录返回 401 而不是 409。
  await anon.call('/auth/setup', 'POST', { username: 'setupadmin', password: 'AdminPassphrase-2026!' })
  assert.equal((await database.query("SELECT count(*)::int AS n FROM users WHERE role='admin'")).rows[0].n, 1)
  const unknown = await anon.call('/auth/login', 'POST',
    { username: 'nosuchuser', password: 'WhateverPassword-2026!' }, 401)
  assert.equal(unknown.error, '账号或密码错误。')
  assert.equal((await database.query("SELECT count(*)::int AS n FROM users WHERE role='admin'")).rows[0].n, 1)
  assert.equal((await database.query(
    "SELECT count(*)::int AS n FROM users WHERE username='nosuchuser'")).rows[0].n, 0)
  // 重复 setup 仍返回 409，不会覆盖现有管理员。
  await anon.call('/auth/setup', 'POST', { username: 'secondadmin', password: 'AdminPassphrase-2026!' }, 409)
  assert.equal((await database.query("SELECT count(*)::int AS n FROM users WHERE role='admin'")).rows[0].n, 1)

  // 长用户名（>32 字符）且不填昵称：回退昵称按码点截断到 32，不再因 CHECK 约束 500。
  const runner = client(PORT_AUTH)
  const username = 'Runner' + 'X'.repeat(40)
  const registered = await runner.call('/auth/register', 'POST', {
    username, password: 'LongNamePassword-2026!', consent: true,
  }, 201)
  assert.equal(registered.username, username)
  const nickname = (await database.query(
    `SELECT p.nickname FROM racepro_profiles p JOIN users u ON u.id=p.user_id WHERE u.username=$1`,
    [username])).rows[0].nickname
  assert.equal([...nickname].length, 32)
  assert.equal(nickname, [...username].slice(0, 32).join(''))
})

test('并发 /auth/setup 只创建一个管理员，并发注册限流原子生效', async (t) => {
  const database = await fixture()
  const server = await boot(database, PORT_RACE)
  t.after(async () => {
    await stop(server)
    await database.close()
  })

  const setups = await Promise.all(['raceadmin1', 'raceadmin2', 'raceadmin3'].map((username) =>
    gatewayCall(PORT_RACE, '/auth/setup', {
      method: 'POST', ip: '203.0.113.77',
      body: { username, password: 'AdminPassphrase-2026!' },
    })))
  assert.deepEqual(setups.map((result) => result.status).sort(), [200, 409, 409])
  assert.equal((await database.query("SELECT count(*)::int AS n FROM users WHERE role='admin'")).rows[0].n, 1)

  // 同名注册 3 次/60s 限制：4 个并发请求仅 3 个进入后续流程（1 个成功、2 个 409），第 4 个 429。
  const registrations = await Promise.all(Array.from({ length: 4 }, () =>
    gatewayCall(PORT_RACE, '/auth/register', {
      method: 'POST', ip: '203.0.113.88',
      body: { username: 'RaceUser', password: 'RacePassword-2026!', consent: true },
    })))
  assert.deepEqual(registrations.map((result) => result.status).sort(), [201, 409, 409, 429])
  assert.equal((await database.query(
    "SELECT count(*)::int AS n FROM auth_attempts WHERE kind='register' AND key='user:raceuser'")).rows[0].n, 3)
  assert.equal((await database.query(
    "SELECT count(*)::int AS n FROM users WHERE username='RaceUser'")).rows[0].n, 1)
})
