import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { request as httpRequest } from 'node:http'
import { fixture } from './fixture.mjs'
import { createAdminProxy } from './admin-proxy.mjs'
import { startFakeS3, TINY_PNG } from './s3-test-server.mjs'
import { buildAvatarUrl, isRelativeKey, normalizeAvatarKey, resetBucketState, s3Config, uploadAvatar, AVATAR_DIMENSIONS, MAX_AVATAR_BYTES, isGpxContent, isTrackKey, uploadTrack } from './s3.mjs'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import test from 'node:test'

function multipart(field, filename, contentType, content) {
  const boundary = '----racepro-' + randomUUID()
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${filename}"\r\n` +
    `Content-Type: ${contentType}\r\n\r\n`,
  )
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`)
  return { boundary, body: Buffer.concat([head, content, tail]) }
}

async function startServer(database, s3, port) {
  const env = {
    ...database.env,
    PORT: String(port),
    RUSTFS_API_URL: s3.env.RUSTFS_API_URL,
    RUSTFS_ACCESS_KEY: s3.env.RUSTFS_ACCESS_KEY,
    RUSTFS_SECRET_KEY: s3.env.RUSTFS_SECRET_KEY,
    PUBLIC_HOST: 'www.racepro.run',
  }
  const child = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
    env,
    windowsHide: true,
  })
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => { throw Error('服务未启动') }),
  ])
  return child
}

function rawRequest(port, method, path, headers = {}, body) {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ hostname: '127.0.0.1', port, method, path, headers }, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }))
    })
    req.on('error', reject)
    if (body) req.write(body)
    req.end()
  })
}

test('头像对象路径、代理 URL 与旧数据兼容', () => {
  const config = s3Config({
    RUSTFS_API_URL: 'http://192.168.3.42:9000/',
    RUSTFS_ACCESS_KEY: 'a',
    RUSTFS_SECRET_KEY: 'b',
  })
  const key = 'avatars/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.png'
  assert.equal(isRelativeKey(key), true)
  assert.equal(isRelativeKey('https://evil.example/' + key), false)
  assert.equal(isRelativeKey('data:image/png;base64,AAAA'), false)
  assert.equal(normalizeAvatarKey(key), key)
  assert.equal(normalizeAvatarKey('avatars/../../etc/passwd'), '')
  assert.equal(normalizeAvatarKey('javascript:alert(1)'), '')
  const proxyUrl = '/api/v1/avatars/' + key.slice('avatars/'.length)
  assert.equal(buildAvatarUrl(key, 'https://www.racepro.run/', config), proxyUrl)
  assert.equal(buildAvatarUrl(key, 'http://192.168.3.42:8787', config), proxyUrl)
  assert.equal(buildAvatarUrl(key, '127.0.0.1:8080', config), proxyUrl)
  // Legacy full S3 URLs are migrated to relative keys / site-relative proxy paths.
  for (const legacyUrl of [
    'https://s3api.rustfs.charlesin4g.icu/' + key,
    'https://s3api.rustfs.charlesin4g.icu/racepro/' + key + '?X-Amz-Signature=example',
    'http://192.168.3.42:9000/racepro/' + key + '#frag',
  ]) {
    assert.equal(normalizeAvatarKey(legacyUrl), key)
    assert.equal(buildAvatarUrl(legacyUrl, 'https://www.racepro.run', config), proxyUrl)
  }
  assert.equal(normalizeAvatarKey('https://s3api.rustfs.charlesin4g.icu/racepro/avatars/%2E%2E%2Fother.png'), 'https://s3api.rustfs.charlesin4g.icu/racepro/avatars/%2E%2E%2Fother.png')
  // Data URLs, unrelated external URLs and local paths are preserved as-is.
  const dataUrl = 'data:image/png;base64,' + TINY_PNG.toString('base64')
  assert.equal(buildAvatarUrl(dataUrl, 'http://127.0.0.1:8787', config), dataUrl)
  assert.equal(buildAvatarUrl('https://cdn.example.com/a.png', 'http://127.0.0.1:8787', config), 'https://cdn.example.com/a.png')
  assert.equal(buildAvatarUrl('/uploads/avatar.png', 'http://127.0.0.1:8787', config), '/uploads/avatar.png')
  assert.equal(buildAvatarUrl('', 'http://127.0.0.1:8787', config), '')
  // 旧数据头像上限与 racepro_profiles.avatar CHECK (400000) 对齐。
  const prefix = 'data:image/png;base64,'
  const atLimit = prefix + 'A'.repeat(400000 - prefix.length)
  assert.equal(normalizeAvatarKey(atLimit), atLimit)
  const overLimit = prefix + 'A'.repeat(400001 - prefix.length)
  assert.equal(normalizeAvatarKey(overLimit), '')
})

test('头像上传、数据库相对路径、代理 URL 与旧数据兼容（端到端）', async (t) => {
  resetBucketState()
  const database = await fixture()
  const s3 = await startFakeS3()
  const port = Number(process.env.AVATAR_TEST_PORT || 18795)
  let child
  t.after(async () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
    await s3.close()
    await database.close()
  })
  child = await startServer(database, s3, port)
  const origin = 'http://127.0.0.1:' + port
  const call = async (path, method = 'GET', data, headers = {}) => {
    const res = await fetch(origin + '/api/v1' + path, {
      method,
      headers: { origin, 'Content-Type': 'application/json', ...headers },
      ...(data ? { body: JSON.stringify(data) } : {}),
    })
    const value = await res.json()
    return { status: res.status, value }
  }

  // Setup account and obtain session cookie.
  const password = crypto.randomUUID()
  const setupRes = await fetch(origin + '/api/v1/auth/setup', {
    method: 'POST',
    headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password }),
  })
  assert.equal(setupRes.status, 200, await setupRes.text())
  const authCookie = setupRes.headers.get('set-cookie').split(';')[0]
  const authed = (path, method = 'GET', data, headers = {}) =>
    call(path, method, data, { cookie: authCookie, ...headers })

  const session = await authed('/auth/session')
  assert.equal(session.value.username, 'admin')

  // Unauthenticated upload is rejected.
  const bad = multipart('avatar', 'a.png', 'image/png', TINY_PNG)
  const unauth = await rawRequest(port, 'POST', '/api/v1/profile/avatar', {
    host: '127.0.0.1:' + port,
    origin,
    'content-type': 'multipart/form-data; boundary=' + bad.boundary,
    'content-length': bad.body.length,
  }, bad.body)
  assert.equal(unauth.status, 401)

  // Type, magic bytes and size validation.
  for (const [filename, type, buffer, expected] of [
    ['a.txt', 'text/plain', Buffer.from('hello'), 422],
    ['fake.png', 'image/png', Buffer.from('not an image'), 422],
    ['big.png', 'image/png', Buffer.alloc(MAX_AVATAR_BYTES + 1), 413],
  ]) {
    const part = multipart('avatar', filename, type, buffer)
    const res = await rawRequest(port, 'POST', '/api/v1/profile/avatar', {
      host: '127.0.0.1:' + port,
      origin,
      cookie: authCookie,
      'content-type': 'multipart/form-data; boundary=' + part.boundary,
      'content-length': part.body.length,
    }, part.body)
    assert.equal(res.status, expected, `${filename}: ${res.body.toString()}`)
    if (expected === 413) assert.match(JSON.parse(res.body).error, /1024 KB/)
    else assert.ok(JSON.parse(res.body).error)
  }

  // Valid upload stores only a relative key in the database.
  const part = multipart('avatar', 'runner.png', 'image/png', TINY_PNG)
  const upload = await rawRequest(port, 'POST', '/api/v1/profile/avatar', {
    host: '127.0.0.1:' + port,
    origin,
    cookie: authCookie,
    'content-type': 'multipart/form-data; boundary=' + part.boundary,
    'content-length': part.body.length,
  }, part.body)
  assert.equal(upload.status, 200, upload.body.toString())
  const uploaded = JSON.parse(upload.body)
  assert.equal(uploaded.avatarUrl, '/api/v1/avatars/' + uploaded.avatar.slice('avatars/'.length))
  assert.equal(isRelativeKey(uploaded.avatar), true)
  assert.match(uploaded.avatar, /^avatars\/[0-9a-f-]+\/[0-9a-f-]+\.png$/)
  const row = await database.query('SELECT nickname,avatar FROM racepro_profiles')
  assert.equal(row.rows.length, 1)
  assert.equal(row.rows[0].avatar, uploaded.avatar)
  assert.equal(s3.objects.get(uploaded.avatar).body.toString('base64'), TINY_PNG.toString('base64'))
  assert.equal(s3.objects.get(uploaded.avatar).contentType, 'image/png')
  // The newly uploaded avatar is immediately readable via the signed proxy route.
  const proxyPath = '/api/v1/avatars/' + uploaded.avatar.slice('avatars/'.length)
  const immediate = await rawRequest(port, 'GET', proxyPath, { host: '127.0.0.1:' + port })
  assert.equal(immediate.status, 200, immediate.body.toString())
  assert.equal(immediate.headers['content-type'], 'image/png')
  assert.equal(immediate.headers['cache-control'], 'public, max-age=300, stale-while-revalidate=86400')
  assert.equal(immediate.body.toString('base64'), TINY_PNG.toString('base64'))
  // Path traversal and invalid keys are rejected before touching S3.
  for (const badPath of [
    '/api/v1/avatars/../../etc/passwd',
    '/api/v1/avatars/11111111-1111-4111-8111-111111111111/..%2Fsecret.png',
    '/api/v1/avatars/11111111-1111-4111-8111-111111111111/missing.png',
  ]) {
    const rejected = await rawRequest(port, 'GET', badPath, { host: '127.0.0.1:' + port })
    assert.ok(rejected.status === 400 || rejected.status === 404, badPath + ': ' + rejected.status)
  }
  // Saving the returned avatar URL would violate the relative-key rule; only the key is persisted.
  const reuse = await authed('/profile', 'PUT', { nickname: '越野跑者', avatarKey: uploaded.avatar })
  assert.equal(reuse.status, 200, JSON.stringify(reuse.value))
  assert.equal((await database.query('SELECT avatar FROM racepro_profiles')).rows[0].avatar, uploaded.avatar)
  assert.equal(reuse.value.avatarKey, uploaded.avatar)

  // Public Host gets the same site-relative proxy URL.
  const publicProfileHost = 'www.racepro.run'
  const publicProfile = await rawRequest(port, 'GET', '/api/v1/profile', {
    host: '127.0.0.1:8080',
    'x-forwarded-host': publicProfileHost,
    origin: 'https://' + publicProfileHost,
    cookie: authCookie,
  })
  assert.equal(publicProfile.status, 200, publicProfile.body.toString())
  const publicAvatar = JSON.parse(publicProfile.body).avatar
  assert.equal(publicAvatar, '/api/v1/avatars/' + uploaded.avatar.slice('avatars/'.length))
  assert.equal(JSON.parse(publicProfile.body).avatarKey, uploaded.avatar)


  // A full S3 URL saved in the DB is normalized to a relative key and served via proxy.
  const oldS3Url = 'https://s3api.rustfs.charlesin4g.icu/racepro/' + uploaded.avatar
  await database.query('UPDATE racepro_profiles SET avatar=$1', [oldS3Url])
  const migratedGet = await authed('/profile')
  assert.equal(migratedGet.status, 200, JSON.stringify(migratedGet.value))
  assert.equal(migratedGet.value.avatarKey, uploaded.avatar)
  assert.equal(migratedGet.value.avatar, proxyPath)
  const migratedSave = await authed('/profile', 'PUT', { nickname: '迁移用户', avatar: oldS3Url })
  assert.equal(migratedSave.status, 200, JSON.stringify(migratedSave.value))
  assert.equal((await database.query('SELECT avatar FROM racepro_profiles')).rows[0].avatar, uploaded.avatar)
  assert.equal(migratedSave.value.avatar, proxyPath)

  // Nickname and legacy avatars (data URL / full URL / local path) round-trip.
  let saved = await authed('/profile', 'PUT', { nickname: '越野跑者', avatar: uploaded.avatar })
  assert.equal(saved.status, 200, JSON.stringify(saved.value))
  assert.equal(saved.value.avatar, '/api/v1/avatars/' + uploaded.avatar.slice('avatars/'.length))
  const dataUrl = 'data:image/png;base64,' + TINY_PNG.toString('base64')
  const largeDataUrl = 'data:image/png;base64,' + 'A'.repeat(350000)
  for (const legacy of [dataUrl, 'https://cdn.example.com/old.png', '/uploads/old.png']) {
    saved = await authed('/profile', 'PUT', { nickname: '老用户', avatar: legacy })
    assert.equal(saved.status, 200, JSON.stringify(saved.value))
    assert.equal(saved.value.avatar, legacy)
    const legacyRow = await database.query('SELECT avatar FROM racepro_profiles')
    assert.equal(legacyRow.rows[0].avatar, legacy)
  }
  // Large legacy data URL is accepted by the database schema and returned verbatim.
  saved = await authed('/profile', 'PUT', { nickname: '老用户', avatar: largeDataUrl })
  assert.equal(saved.status, 200, JSON.stringify(saved.value).slice(0, 200))
  assert.equal(saved.value.avatar, largeDataUrl)
  assert.equal((await database.query('SELECT avatar FROM racepro_profiles')).rows[0].avatar, largeDataUrl)

  // Reject unsafe avatar values without clobbering the stored profile.
  saved = await authed('/profile', 'PUT', { nickname: 'x', avatar: 'javascript:alert(1)' })
  assert.equal(saved.status, 422)
  assert.equal((await database.query('SELECT avatar FROM racepro_profiles')).rows[0].avatar, largeDataUrl)

  // 400001–600000 长度的旧数据 URL 不再放行（表 CHECK 上限 400000），返回 422 且不覆盖原头像。
  const overLimitDataUrl = 'data:image/png;base64,' + 'A'.repeat(450000)
  saved = await authed('/profile', 'PUT', { nickname: '老用户', avatar: overLimitDataUrl })
  assert.equal(saved.status, 422, JSON.stringify(saved.value))
  assert.match(saved.value.error || '', /头像.*400000/)
  assert.equal((await database.query('SELECT avatar FROM racepro_profiles')).rows[0].avatar, largeDataUrl)
})

test('圆形 PNG 校验与 1024 KB 边界', async (t) => {
  resetBucketState()
  const s3 = await startFakeS3()
  t.after(async () => { resetBucketState(); await s3.close() })
  const config = s3Config(s3.env)
  const { uploadAvatar } = await import('./s3.mjs')
  const crc32 = (buf) => {
    let c = 0xffffffff
    for (const b of buf) {
      c ^= b
      for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
    }
    return (c ^ 0xffffffff) >>> 0
  }
  const png = (width, height, colorType) => {
    const ihdrData = Buffer.alloc(13)
    ihdrData.writeUInt32BE(width, 0); ihdrData.writeUInt32BE(height, 4)
    ihdrData[8] = 8; ihdrData[9] = colorType
    const make = (tag, data) => {
      const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
      const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([tag, data])))
      return Buffer.concat([len, tag, data, crc])
    }
    return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), make(Buffer.from('IHDR'), ihdrData), make(Buffer.from('IEND'), Buffer.alloc(0))])
  }
  const transparentCircle = png(AVATAR_DIMENSIONS, AVATAR_DIMENSIONS, 6)
  const key = await uploadAvatar(transparentCircle, 'image/png', randomUUID(), config)
  assert.equal(isRelativeKey(key), true)
  assert.equal(s3.objects.get(key).contentType, 'image/png')
  await assert.rejects(
    () => uploadAvatar(png(AVATAR_DIMENSIONS, AVATAR_DIMENSIONS, 2), 'image/png', randomUUID(), config),
    /透明背景/,
  )
  const opaqueLarge = Buffer.concat([TINY_PNG, Buffer.alloc(MAX_AVATAR_BYTES - TINY_PNG.length)])
  const ok = await uploadAvatar(opaqueLarge, 'image/png', randomUUID(), config)
  assert.equal(isRelativeKey(ok), true)
  await assert.rejects(
    () => uploadAvatar(Buffer.concat([TINY_PNG, Buffer.alloc(MAX_AVATAR_BYTES - TINY_PNG.length + 1)]), 'image/png', randomUUID(), config),
    /1024 KB/,
  )
})

test('上传失败后重置桶就绪状态，下一次上传会重新检查桶', async (t) => {
  resetBucketState()
  const s3 = await startFakeS3()
  t.after(() => s3.close())
  const config = s3Config({ ...s3.env, RUSTFS_BUCKET: 'racepro' })
  const first = await uploadAvatar(TINY_PNG, 'image/png', randomUUID(), config)
  assert.equal(isRelativeKey(first), true)
  s3.setBuckets([])
  await assert.rejects(() => uploadAvatar(TINY_PNG, 'image/png', randomUUID(), config), /头像上传失败/)
  s3.setBuckets(['racepro'])
  const second = await uploadAvatar(TINY_PNG, 'image/png', randomUUID(), config)
  assert.equal(isRelativeKey(second), true)
  assert.equal(s3.objects.get(second).body.toString('base64'), TINY_PNG.toString('base64'))
})

test('桶不存在时自动创建，无法创建时给出明确错误', async (t) => {
  resetBucketState()
  const s3 = await startFakeS3()
  t.after(async () => {
    resetBucketState()
    await s3.close()
  })
  const config = s3Config(s3.env)
  const { uploadAvatar } = await import('./s3.mjs')
  const key = await uploadAvatar(TINY_PNG, 'image/png', randomUUID(), config)
  assert.equal(isRelativeKey(key), true)
  assert.ok(s3.requests.some((r) => r.method === 'PUT' && r.url === '/racepro/'), 'bucket should be created')

  resetBucketState()
  s3.setBuckets([])
  s3.setFailCreate(true)
  await assert.rejects(() => uploadAvatar(TINY_PNG, 'image/png', randomUUID(), config), /图片存储服务暂时不可用/)
})

test('管理代理 Host=127.0.0.1:8080 + X-Forwarded-Host=www.racepro.run 通过站点代理路径提供头像', async (t) => {
  resetBucketState()
  const database = await fixture()
  const s3 = await startFakeS3()
  const port = 18821
  let child, proxy
  t.after(async () => {
    if (proxy) await new Promise((resolve) => proxy.close(resolve))
    if (child && child.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
    await s3.close()
    await database.close()
  })
  child = await startServer(database, s3, port)
  proxy = createAdminProxy({
    host: 'www.racepro.run',
    lanHost: '192.168.3.42:8787',
    origins: new Set(['http://www.racepro.run', 'https://www.racepro.run']),
    publicPort: port,
    privatePort: port + 2,
    lanEnabled: false,
    lanClients: [],
  })
  await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve))
  const proxyPort = proxy.address().port
  const publicHost = 'www.racepro.run'

  // Create an account on the local listener (allowSetup=true in fixture), then
  // log in through the public gateway with a production-like Host.
  const password = crypto.randomUUID()
  const directSetup = await fetch('http://127.0.0.1:' + port + '/api/v1/auth/setup', {
    method: 'POST',
    headers: { origin: 'http://127.0.0.1:' + port, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'proxyadmin', password }),
  })
  assert.equal(directSetup.status, 200, await directSetup.text())
  const proxyLogin = await rawRequest(proxyPort, 'POST', '/api/v1/auth/login', {
    host: publicHost,
    origin: 'https://' + publicHost,
    'content-type': 'application/json',
  }, Buffer.from(JSON.stringify({ username: 'proxyadmin', password })))
  assert.equal(proxyLogin.status, 200, proxyLogin.body.toString())
  const cookie = String(proxyLogin.headers['set-cookie']).split(';')[0]

  // Upload through the public gateway: response URL uses the site-relative proxy path.
  const part = multipart('avatar', 'circle.png', 'image/png', TINY_PNG)
  const upload = await rawRequest(proxyPort, 'POST', '/api/v1/profile/avatar', {
    host: publicHost,
    origin: 'https://' + publicHost,
    cookie,
    'content-type': 'multipart/form-data; boundary=' + part.boundary,
    'content-length': part.body.length,
  }, part.body)
  assert.equal(upload.status, 200, upload.body.toString())
  const uploaded = JSON.parse(upload.body)
  assert.equal(isRelativeKey(uploaded.avatar), true)
  assert.equal(uploaded.avatarUrl, '/api/v1/avatars/' + uploaded.avatar.slice('avatars/'.length))
  assert.equal((await database.query('SELECT avatar FROM racepro_profiles')).rows[0].avatar, uploaded.avatar)

  // Profile GET through the gateway also returns the proxy path.
  const profile = await rawRequest(proxyPort, 'GET', '/api/v1/profile', {
    host: publicHost,
    origin: 'https://' + publicHost,
    cookie,
  })
  assert.equal(profile.status, 200, profile.body.toString())
  assert.equal(JSON.parse(profile.body).avatar, '/api/v1/avatars/' + uploaded.avatar.slice('avatars/'.length))

  // Allowlisted LAN Host through the proxy gets the same site-relative proxy URL.
  const lanHost = '192.168.3.42:8787'
  const lan = await rawRequest(proxyPort, 'GET', '/api/v1/profile', {
    host: lanHost,
    origin: 'http://' + lanHost,
    cookie,
  })
  assert.equal(lan.status, 200, lan.body.toString())
  assert.equal(JSON.parse(lan.body).avatar, '/api/v1/avatars/' + uploaded.avatar.slice('avatars/'.length))

  // Direct non-loopback access to the backend is rejected by its loopback check.
  const directLan = await rawRequest(port, 'GET', '/api/v1/profile', {
    host: '192.168.3.42:' + port,
    origin: 'http://192.168.3.42:' + port,
    cookie,
  })
  assert.equal(directLan.status, 403)

  // Spoofed X-Forwarded-Host on a direct loopback request is ignored.
  const spoofed = await rawRequest(port, 'GET', '/api/v1/profile', {
    host: '127.0.0.1:' + port,
    origin: 'http://127.0.0.1:' + port,
    cookie,
    'x-forwarded-host': publicHost,
    'x-forwarded-proto': 'https',
  })
  assert.equal(spoofed.status, 200, spoofed.body.toString())
  assert.equal(JSON.parse(spoofed.body).avatar, '/api/v1/avatars/' + uploaded.avatar.slice('avatars/'.length))
})

test('GPX 轨迹接受空 MIME/octet-stream 但按内容拒绝非 GPX 或不支持的类型', async (t) => {
  resetBucketState()
  const s3 = await startFakeS3()
  t.after(async () => { resetBucketState(); await s3.close() })
  const config = s3Config(s3.env)
  const gpx = Buffer.from('<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1"><trk><trkseg><trkpt lat="0" lon="0"/></trkseg></trk></gpx>')
  const bareGpx = Buffer.from('  <!-- exported --><gpx version="1.1"><trk/></gpx>')
  assert.equal(isGpxContent(gpx), true)
  assert.equal(isGpxContent(bareGpx), true)
  assert.equal(isGpxContent(Buffer.from('<!DOCTYPE gpx><gpx/>')), false)
  assert.equal(isGpxContent(Buffer.from('not gpx')), false)
  for (const type of ['', 'application/octet-stream', 'APPLICATION/OCTET-STREAM; charset=binary']) {
    const key = await uploadTrack(gpx, type, randomUUID(), config)
    assert.equal(isTrackKey(key), true)
  }
  await assert.rejects(() => uploadTrack(Buffer.from('not gpx'), 'application/octet-stream', randomUUID(), config), /仅支持 GPX/)
  await assert.rejects(() => uploadTrack(gpx, 'text/plain', randomUUID(), config), /仅支持 GPX/)
  await assert.rejects(() => uploadTrack(Buffer.from('<!DOCTYPE gpx><gpx/>'), 'application/octet-stream', randomUUID(), config), /仅支持 GPX/)
})
