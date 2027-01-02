// 赛事照片（个人相册）端到端测试：上传、列表、代理读取、删除与越权防护。
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { createServer, request as httpRequest } from 'node:http'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture } from './fixture.mjs'
import { startFakeS3, TINY_PNG } from './s3-test-server.mjs'
import { isPhotoKey, MAX_PHOTO_BYTES } from './s3.mjs'
import { createAdminProxy } from './admin-proxy.mjs'

async function listen(server, port = 0) {
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  return server.address().port
}
const close = server => new Promise(resolve => server.close(resolve))

function multipart(field, filename, contentType, content) {
  const boundary = '----racepro-' + randomUUID()
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${filename}"\r\n` +
    `Content-Type: ${contentType}\r\n\r\n`,
  )
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`)
  return { boundary, body: Buffer.concat([head, content, tail]) }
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

test('赛事照片上传、列表、代理读取、删除与越权防护', async (t) => {
  const database = await fixture()
  const s3 = await startFakeS3()
  const backendPort = Number(process.env.PHOTO_TEST_PORT || 18799)
  let port
  let proxy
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
  child = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
    env: {
      ...database.env,
      PORT: String(backendPort),
      RUSTFS_API_URL: s3.env.RUSTFS_API_URL,
      RUSTFS_ACCESS_KEY: s3.env.RUSTFS_ACCESS_KEY,
      RUSTFS_SECRET_KEY: s3.env.RUSTFS_SECRET_KEY,
    },
    windowsHide: true,
  })
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => { throw Error('服务未启动') }),
  ])
  const reservation = createServer()
  const proxyPort = await listen(reservation)
  await close(reservation)
  const proxyHost = '127.0.0.1:' + proxyPort
  const origin = 'http://' + proxyHost
  proxy = createAdminProxy({
    host: proxyHost,
    origins: new Set([origin]),
    publicPort: backendPort,
    privatePort: backendPort,
    lanEnabled: false,
    lanClients: [],
  })
  proxy.listen(proxyPort, '127.0.0.1')
  await once(proxy, 'listening')
  port = proxyPort
  t.after(() => close(proxy))

  // 两个独立账号，用于验证照片互不可见。
  const cookies = {}
  for (const username of ['alice', 'bob']) {
    const setupRes = await fetch(origin + '/api/v1/auth/register', {
      method: 'POST',
      headers: { origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password: 'photo-test-password-' + randomUUID(), nickname: username, consent: true }),
    })
    assert.equal(setupRes.status, 201, await setupRes.text())
    cookies[username] = setupRes.headers.get('set-cookie').split(';')[0]
  }
  const call = async (path, method = 'GET', data, cookie) => {
    const res = await fetch(origin + '/api/v1' + path, {
      method,
      headers: {
        origin,
        cookie,
        ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    })
    return { status: res.status, value: await res.json().catch(() => ({})) }
  }
  const upload = async (username, raceId, filename, contentType, content) => {
    const part = multipart('photo', filename, contentType, content)
    const headers = {
      host: '127.0.0.1:' + port,
      origin,
      'content-type': 'multipart/form-data; boundary=' + part.boundary,
      'content-length': part.body.length,
    }
    if (username) headers.cookie = cookies[username]
    return rawRequest(port, 'POST', `/api/v1/race-photos?raceId=${encodeURIComponent(raceId)}`, headers, part.body)
  }

  // 未登录一律 401。
  const unauthList = await call('/race-photos?raceId=r1', 'GET', undefined, '')
  assert.equal(unauthList.status, 401)
  const unauthUpload = await upload(null, 'r1', 'a.png', 'image/png', TINY_PNG)
  assert.equal(unauthUpload.status, 401)

  // raceId 缺失时拒绝上传。
  const missingRace = await upload('alice', '', 'a.png', 'image/png', TINY_PNG)
  assert.equal(missingRace.status, 422, missingRace.body.toString())

  // 类型 / 魔数 / 大小校验。
  for (const [filename, type, buffer, expected] of [
    ['a.txt', 'text/plain', Buffer.from('hello'), 422],
    ['fake.png', 'image/png', Buffer.from('not an image'), 422],
    ['big.png', 'image/png', Buffer.alloc(MAX_PHOTO_BYTES + 1), 413],
  ]) {
    const res = await upload('alice', 'r1', filename, type, buffer)
    assert.equal(res.status, expected, `${filename}: ${res.body.toString()}`)
  }

  // alice 为 race-a 上传两张、为 race-b 上传一张。
  const a1 = await upload('alice', 'race-a', 'one.png', 'image/png', TINY_PNG)
  assert.equal(a1.status, 200, a1.body.toString())
  const photo1 = JSON.parse(a1.body)
  assert.equal(photo1.raceId, 'race-a')
  assert.equal(isPhotoKey(photo1.objectKey), true)
  assert.match(photo1.objectKey, /^photos\/[0-9a-f-]+\/[0-9a-f-]+\.png$/)
  assert.equal(photo1.fileUrl, '/api/v1/race-photos/' + photo1.id + '/file')
  const a2 = await upload('alice', 'race-a', 'two.png', 'image/png', TINY_PNG)
  const a3 = await upload('alice', 'race-b', 'three.png', 'image/png', TINY_PNG)
  assert.equal(a2.status, 200)
  assert.equal(a3.status, 200)
  const photo3 = JSON.parse(a3.body)

  // bob 看不到 alice 的照片；alice 的列表按 raceId 过滤。
  const bobList = await call('/race-photos?raceId=race-a', 'GET', undefined, cookies.bob)
  assert.equal(bobList.status, 200)
  assert.deepEqual(bobList.value, [])
  const aliceAll = await call('/race-photos', 'GET', undefined, cookies.alice)
  assert.equal(aliceAll.status, 200)
  assert.equal(aliceAll.value.length, 3)
  const aliceA = await call('/race-photos?raceId=race-a', 'GET', undefined, cookies.alice)
  assert.equal(aliceA.value.length, 2)
  assert.deepEqual(aliceA.value.map((row) => row.raceId), ['race-a', 'race-a'])

  // 代理读取：仅所有者可读，bob 读 alice 的照片是 404。
  const fileA = photo1.fileUrl
  const ownerRead = await rawRequest(port, 'GET', fileA, { host: '127.0.0.1:' + port, cookie: cookies.alice })
  assert.equal(ownerRead.status, 200, ownerRead.body.toString())
  assert.equal(ownerRead.headers['content-type'], 'image/png')
  assert.equal(ownerRead.headers['cache-control'], 'private, max-age=60')
  assert.equal(ownerRead.body.toString('base64'), TINY_PNG.toString('base64'))
  const strangerRead = await rawRequest(port, 'GET', fileA, { host: '127.0.0.1:' + port, cookie: cookies.bob })
  assert.equal(strangerRead.status, 404)
  const anonRead = await rawRequest(port, 'GET', fileA, { host: '127.0.0.1:' + port })
  assert.equal(anonRead.status, 401)

  // 越权删除无效：bob 删 alice 的照片是 404，照片仍在。
  const strangerDelete = await call('/race-photos/' + photo1.id, 'DELETE', undefined, cookies.bob)
  assert.equal(strangerDelete.status, 404)
  assert.equal((await database.query('SELECT count(*)::int AS n FROM race_photos')).rows[0].n, 3)
  const notFoundDelete = await call('/race-photos/' + randomUUID(), 'DELETE', undefined, cookies.alice)
  assert.equal(notFoundDelete.status, 404)

  // 删除后数据库行与 S3 对象都被清掉。
  const ownDelete = await call('/race-photos/' + photo1.id, 'DELETE', undefined, cookies.alice)
  assert.equal(ownDelete.status, 200)
  assert.equal((await database.query('SELECT count(*)::int AS n FROM race_photos')).rows[0].n, 2)
  assert.equal(s3.objects.has(photo1.objectKey), false)
  const goneRead = await rawRequest(port, 'GET', fileA, { host: '127.0.0.1:' + port, cookie: cookies.alice })
  assert.equal(goneRead.status, 404)

  // 同一用户同一赛事最多 20 张。
  for (let i = 0; i < 20; i++) {
    const res = await upload('alice', 'race-c', `c${i}.png`, 'image/png', TINY_PNG)
    assert.equal(res.status, 200, `${i}: ${res.body.toString()}`)
  }
  const overflow = await upload('alice', 'race-c', 'overflow.png', 'image/png', TINY_PNG)
  assert.equal(overflow.status, 422, overflow.body.toString())
  assert.match(JSON.parse(overflow.body).error, /上传 20 张照片/)
  // 限额拒绝时 S3 对象也应被清理：race-c 恰好 20 个对象，无孤儿。
  assert.equal([...s3.objects.keys()].filter((key) => key.startsWith('photos/')).length, 22)

  // 并发上传同一赛事不能突破 20 张上限：先写入 15 张，再并发发起 10 张，
  // 最终恰好 20 张入库（5 成功、5 个 422），被拒绝的 S3 对象已清理。
  for (let i = 0; i < 15; i++) {
    const base = await upload('alice', 'race-concurrent', `concurrent-base-${i}.png`, 'image/png', TINY_PNG)
    assert.equal(base.status, 200, `base ${i}: ${base.body.toString()}`)
  }
  const raceConcurrent = await Promise.all(Array.from({ length: 10 }, (_, i) =>
    upload('alice', 'race-concurrent', `concurrent-${i}.png`, 'image/png', TINY_PNG)))
  const concurrentSummary = raceConcurrent.map((res) => res.status + ':' + res.body.toString().slice(0, 120)).join('\n')
  assert.equal(raceConcurrent.filter((res) => res.status === 200).length, 5, concurrentSummary)
  const rejectedConcurrent = raceConcurrent.filter((res) => res.status === 422)
  assert.equal(rejectedConcurrent.length, 5, concurrentSummary)
  for (const res of rejectedConcurrent) {
    assert.match(JSON.parse(res.body).error, /上传 20 张照片/, res.body.toString())
  }
  assert.equal((await database.query(
    `SELECT count(*)::int AS n FROM race_photos
      WHERE race_id='race-concurrent' AND user_id=(SELECT id FROM users WHERE username='alice')`)).rows[0].n, 20)
  assert.equal([...s3.objects.keys()].filter((key) => key.startsWith('photos/')).length, 42)

  // Exercise a near-limit payload through the real proxy, then read and delete it there too.
  const nearLimitPng = Buffer.concat([TINY_PNG, Buffer.alloc(MAX_PHOTO_BYTES - TINY_PNG.length)])
  const largeUpload = await upload('alice', 'race-d', 'near-limit.png', 'image/png', nearLimitPng)
  assert.equal(largeUpload.status, 200, largeUpload.body.toString())
  const largePhoto = JSON.parse(largeUpload.body)
  const largeRead = await rawRequest(port, 'GET', largePhoto.fileUrl, {
    host: '127.0.0.1:' + port, origin, cookie: cookies.alice,
  })
  assert.equal(largeRead.status, 200, largeRead.body.toString().slice(0, 200))
  assert.equal(largeRead.body.length, MAX_PHOTO_BYTES)
  assert.equal(largeRead.body.subarray(0, TINY_PNG.length).equals(TINY_PNG), true)
  const largeDelete = await call('/race-photos/' + largePhoto.id, 'DELETE', undefined, cookies.alice)
  assert.equal(largeDelete.status, 200)
  assert.equal(s3.objects.has(largePhoto.objectKey), false)

  // 无效 id 形态直接 404，不触发 uuid 参数报错。
  const badId = await call('/race-photos/not-a-uuid', 'DELETE', undefined, cookies.alice)
  assert.equal(badId.status, 404)
  const badFile = await rawRequest(port, 'GET', '/api/v1/race-photos/xxx/file', { host: '127.0.0.1:' + port, cookie: cookies.alice })
  assert.equal(badFile.status, 404)

  // 照片列表与成绩列表互不影响。
  const results = await call('/results', 'GET', undefined, cookies.alice)
  assert.equal(results.status, 200)
  assert.deepEqual(results.value, [])
})
