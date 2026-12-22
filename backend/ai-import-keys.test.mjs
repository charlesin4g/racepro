import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { fixture } from './fixture.mjs'

const sha256 = value => createHash('sha256').update(value).digest()

function runCli(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [fileURLToPath(new URL('./ai-import-key-cli.mjs', import.meta.url)), ...args], {
      env,
      windowsHide: true,
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', chunk => { stdout += chunk })
    child.stderr.on('data', chunk => { stderr += chunk })
    child.on('error', reject)
    child.on('exit', code => resolve({ code, stdout, stderr }))
  })
}

test('AI import keys: legacy migration, per-bot keys, scopes and CLI', async t => {
  const database = await fixture()
  const port = Number(process.env.AI_IMPORT_TEST_PORT || 18831)
  const base = 'http://127.0.0.1:' + port
  let child
  t.after(async () => {
    if (child?.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
    await database.close()
  })

  const legacyKey = 'b'.repeat(64)
  await database.query('INSERT INTO public.ai_import_keys(id,digest) VALUES(true,$1)', [sha256(legacyKey)])
  const details = readFileSync(new URL('./editor-details.sql', import.meta.url), 'utf8')
  await database.query(details)
  await database.query(details)
  const legacyDigest = sha256(legacyKey)
  const legacyVerify = async key => {
    const rows = (await database.query('SELECT digest FROM public.ai_import_keys WHERE id=true')).rows
    return rows.length === 1 && rows[0].digest.length === legacyDigest.length &&
      timingSafeEqual(rows[0].digest, sha256(key))
  }
  assert.equal(await legacyVerify(legacyKey), true)
  assert.equal((await database.query('SELECT id,digest FROM public.ai_import_keys')).rows.length, 1)
  let migrated = (await database.query(
    'SELECT id,key_hash,label,scope,created_by,last_used_at,revoked_at FROM public.ai_import_keys_v2',
  )).rows
  assert.equal(migrated.length, 1)
  assert.match(migrated[0].id, /^[0-9a-f-]{36}$/)
  assert.equal(migrated[0].label, 'legacy')
  assert.equal(migrated[0].scope, 'ai-import')
  assert.equal(migrated[0].created_by, 'legacy')
  assert.deepEqual(migrated[0].key_hash, sha256(legacyKey))
  assert.equal(migrated[0].last_used_at, null)
  assert.equal(migrated[0].revoked_at, null)
  await assert.rejects(database.query(
    `INSERT INTO public.ai_import_keys_v2(key_hash,label,scope,created_by)
     VALUES($1,'bad-scope','admin','test')`,
    [Buffer.alloc(32, 1)],
  ))

  child = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
    env: { ...database.env, PORT: port },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stderr.on('data', chunk => process.stderr.write(chunk))
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => { throw Error('服务未启动') }),
  ])

  let cookie = ''
  async function call(path, method = 'GET', bodyValue, expected = 200) {
    const res = await fetch(base + '/api/v1' + path, {
      method,
      headers: { origin: base, cookie, 'Content-Type': 'application/json' },
      ...(bodyValue !== undefined ? { body: JSON.stringify(bodyValue) } : {}),
    })
    if (res.headers.has('set-cookie'))
      cookie = res.headers.get('set-cookie').split(';')[0]
    const value = await res.json()
    assert.equal(res.status, expected, JSON.stringify(value))
    return value
  }
  const payload = name => ({
    name,
    location: '杭州',
    type: 'trail',
    status: 'open',
    date: '2028-05-12',
    deadline: '2028-05-01',
    groups: [{ name: '50K' }],
  })
  function importWith(key, name) {
    return fetch(base + '/api/v1/admin/races/ai-import', {
      method: 'POST',
      headers: {
        origin: base,
        authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload(name)),
    })
  }
  function adminWithBearer(path, method = 'GET', key) {
    return fetch(base + '/api/v1' + path, {
      method,
      headers: {
        origin: base,
        authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      ...(method === 'POST' ? { body: '{}' } : {}),
    })
  }

  await call('/auth/setup', 'POST', { username: 'admin', password: 'test-password-1234' })
  assert.deepEqual(await call('/admin/ai-import-key'), { configured: true })
  assert.equal((await importWith(legacyKey, 'Legacy Race')).status, 201)
  await call('/admin/ai-import-key', 'POST', {}, 410)
  await call('/admin/ai-import-key', 'DELETE', undefined, 410)

  let keys = await call('/admin/ai-import-keys')
  assert.ok(Array.isArray(keys))
  assert.equal(keys.length, 1)
  assert.equal(keys[0].label, 'legacy')
  assert.equal(keys[0].scope, 'ai-import')
  assert.ok(keys[0].last_used_at)
  assert.ok(!JSON.stringify(keys).includes(legacyKey))
  assert.ok(!Object.hasOwn(keys[0], 'key_hash'))
  assert.ok(!Object.hasOwn(keys[0], 'digest'))
  assert.ok(!Object.hasOwn(keys[0], 'key'))

  const first = await call('/admin/ai-import-keys', 'POST', { label: ' bot-alpha ' }, 201)
  const second = await call('/admin/ai-import-keys', 'POST', { label: 'bot-beta' }, 201)
  assert.equal(first.label, 'bot-alpha')
  assert.equal(first.scope, 'ai-import')
  assert.equal(second.label, 'bot-beta')
  assert.equal(second.scope, 'ai-import')
  assert.ok(first.id && second.id && first.id !== second.id)
  assert.notEqual(first.key, second.key)
  assert.match(first.key, /^[a-f0-9]{64}$/)
  assert.match(second.key, /^[a-f0-9]{64}$/)
  await call('/admin/ai-import-keys', 'POST', { label: 'bot-alpha' }, 409)
  for (const invalid of [{}, { label: '' }, { label: '   ' }, { label: 'a'.repeat(65) },
    { label: 'bad\nlabel' }, { label: 123 }])
    await call('/admin/ai-import-keys', 'POST', invalid, 422)
  assert.equal((await importWith(first.key, 'Bot Alpha Race')).status, 201)
  assert.equal((await importWith(second.key, 'Bot Beta Race')).status, 201)

  keys = await call('/admin/ai-import-keys')
  assert.equal(keys.length, 3)
  for (const row of keys) {
    assert.ok(!Object.hasOwn(row, 'key_hash'))
    assert.ok(!Object.hasOwn(row, 'key'))
  }
  assert.ok(!JSON.stringify(keys).includes(first.key))
  assert.ok(!JSON.stringify(keys).includes(second.key))
  assert.ok(keys.find(row => row.id === first.id).last_used_at)
  assert.ok(keys.find(row => row.id === second.id).last_used_at)
  const dbRows = (await database.query('SELECT * FROM public.ai_import_keys_v2')).rows
  assert.ok(!JSON.stringify(dbRows).includes(first.key))
  assert.equal((await database.query(
    'SELECT created_by FROM public.ai_import_keys_v2 WHERE id=$1', [first.id],
  )).rows[0].created_by, 'admin')

  const revoked = await call('/admin/ai-import-keys/' + first.id, 'DELETE')
  assert.equal(revoked.revoked, true)
  assert.equal(await legacyVerify(second.key), true)
  assert.ok(revoked.key.revoked_at)
  const revokedAt = revoked.key.revoked_at
  const revokedAgain = await call('/admin/ai-import-keys/' + first.id, 'DELETE')
  assert.equal(revokedAgain.revoked, true)
  assert.equal(revokedAgain.key.revoked_at, revokedAt)
  await call('/admin/ai-import-keys/' + randomUUID(), 'DELETE', undefined, 404)
  await call('/admin/ai-import-keys/not-a-uuid', 'DELETE', undefined, 404)

  const revokedImport = await importWith(first.key, 'Revoked Race')
  assert.equal(revokedImport.status, 401)
  assert.deepEqual(await revokedImport.json(), { error: 'Invalid API key' })
  assert.equal((await importWith(second.key, 'Still Active Race')).status, 201)
  assert.equal(await legacyVerify(second.key), true)

  for (const authorization of [
    undefined,
    'Bearer ' + '0'.repeat(64),
    'Bearer ' + second.key.toUpperCase(),
    'Bearer ' + second.key.slice(0, 63),
    'Bearer ' + 'g'.repeat(64),
    'Bearer ' + second.key.slice(0, 63) + 'Z',
    second.key,
    'Basic ' + Buffer.from('admin:test-password-1234').toString('base64'),
  ]) {
    const res = await fetch(base + '/api/v1/admin/races/ai-import', {
      method: 'POST',
      headers: {
        origin: base,
        cookie,
        'Content-Type': 'application/json',
        ...(authorization ? { authorization } : {}),
      },
      body: JSON.stringify(payload('Unauthorized Race')),
    })
    assert.equal(res.status, 401, authorization)
    assert.deepEqual(await res.json(), { error: 'Invalid API key' })
  }
  for (const [path, method] of [
    ['/admin/races', 'GET'],
    ['/admin/races', 'POST'],
    ['/admin/ai-import-keys', 'GET'],
    ['/admin/ai-import-keys', 'POST'],
    ['/admin/ai-import-keys/' + second.id, 'DELETE'],
  ]) {
    const res = await adminWithBearer(path, method, second.key)
    assert.equal(res.status, 401, method + ' ' + path)
    const body = await res.json()
    assert.notEqual(body.error, 'Invalid API key')
  }
  assert.equal((await importWith(second.key, 'Key Still Valid Race')).status, 201)

  const cliEnv = {
    ...process.env,
    RACEPRO_DB_HOST: '127.0.0.1',
    RACEPRO_DB_PORT: database.env.RACEPRO_TEST_PORT,
    RACEPRO_DB_NAME: 'racepro_test',
    RACEPRO_DB_USER: 'race_test',
  }
  delete cliEnv.RACEPRO_DB_PASSWORD
  const cli = await runCli(['--label', 'cli-bot', '--scope', 'ai-import'], cliEnv)
  assert.equal(cli.code, 0, cli.stderr)
  const cliKey = /key: ([a-f0-9]{64})/.exec(cli.stdout)?.[1]
  assert.ok(cliKey, cli.stdout)
  assert.equal((await importWith(cliKey, 'CLI Bot Race')).status, 201)
  assert.equal((await database.query(
    "SELECT created_by FROM public.ai_import_keys_v2 WHERE label='cli-bot'",
  )).rows[0].created_by, 'local-cli')
  const duplicateCli = await runCli(['--label', 'cli-bot'], cliEnv)
  assert.equal(duplicateCli.code, 1)
  assert.match(duplicateCli.stderr, /同名标签/)
  assert.ok(!duplicateCli.stdout.includes('key: '))
  const invalidCli = await runCli(['--scope', 'admin'], cliEnv)
  assert.equal(invalidCli.code, 1)
  assert.match(invalidCli.stderr, /--scope/)
  const noDbEnv = { ...process.env }
  for (const key of ['RACEPRO_DB_HOST', 'RACEPRO_DB_PORT', 'RACEPRO_DB_NAME', 'RACEPRO_DB_USER', 'RACEPRO_DB_PASSWORD'])
    delete noDbEnv[key]
  const missingConfig = await runCli(['--label', 'missing-db'], noDbEnv)
  assert.equal(missingConfig.code, 1)
  assert.match(missingConfig.stderr, /无法读取数据库连接配置/)

  keys = await call('/admin/ai-import-keys')
  const legacyRow = keys.find(row => row.label === 'legacy')
  const cliRow = keys.find(row => row.label === 'cli-bot')
  await call('/admin/ai-import-keys/' + legacyRow.id, 'DELETE')
  assert.deepEqual(await call('/admin/ai-import-key'), { configured: true })
  await call('/admin/ai-import-keys/' + second.id, 'DELETE')
  assert.deepEqual(await call('/admin/ai-import-key'), { configured: true }) // cli-bot still active
  await call('/admin/ai-import-keys/' + cliRow.id, 'DELETE')
  assert.deepEqual(await call('/admin/ai-import-key'), { configured: false })
  assert.equal((await database.query('SELECT count(*)::int AS n FROM public.ai_import_keys WHERE id=true')).rows[0].n, 0)
  assert.equal(await legacyVerify(legacyKey), false)
  assert.equal(await legacyVerify(first.key), false)
  assert.equal(await legacyVerify(second.key), false)
  assert.equal(await legacyVerify(cliKey), false)
  const client = await database.pool.connect()
  try {
    const txHash = sha256('c'.repeat(64))
    await client.query('BEGIN')
    const txKey = (await client.query(
      `SELECT id,label_name AS label,scope_name AS scope FROM public.racepro_create_ai_import_key($1,$2,$3,$4)`,
      [txHash, 'tx-bot', 'ai-import', 'admin'],
    )).rows[0]
    await client.query('SELECT public.racepro_revoke_ai_import_key($1)', [txKey.id])
    assert.equal((await client.query('SELECT count(*)::int AS n FROM public.ai_import_keys WHERE id=true')).rows[0].n, 0)
    await client.query('COMMIT')
    assert.equal((await database.query('SELECT count(*)::int AS n FROM public.ai_import_keys WHERE id=true')).rows[0].n, 0)
  } finally {
    client.release()
  }
})
