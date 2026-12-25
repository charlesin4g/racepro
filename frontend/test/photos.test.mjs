// 赛事照片前端数据模块：请求路径、成功与失败分支（不渲染 React 组件）。
import test from 'node:test'
import assert from 'node:assert/strict'

const { fetchPhotos, uploadPhotoFile, deletePhoto, photoFileUrl, MAX_PHOTO_BYTES, MAX_PHOTOS_PER_RACE } = await import('../src/data/photos.js')

function withFetch(handler) {
  const calls = []
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url
    calls.push({ url, init: init || {} })
    return handler(url, init || {}, calls.length)
  }
  return calls
}

test('photoFileUrl 走代理路径，不含裸 S3 地址', () => {
  assert.equal(photoFileUrl({ id: 'abc-123' }), '/api/v1/race-photos/abc-123/file')
  assert.equal(String(photoFileUrl({ id: 'a/b?c' })).includes('a%2Fb%3Fc'), true)
})

test('fetchPhotos 拼接 raceId 并给每条记录补 fileUrl', async () => {
  const calls = withFetch(async (url) => ({
    ok: true,
    status: 200,
    json: async () => [
      { id: 'p1', raceId: 'race-a', objectKey: 'photos/u1/x.png' },
      { id: 'p2', raceId: 'race-a', objectKey: 'photos/u1/y.jpg' },
    ],
  }))
  const photos = await fetchPhotos('race-a')
  assert.equal(calls[0].url, '/api/v1/race-photos?raceId=race-a')
  assert.deepEqual(photos.map((photo) => photo.fileUrl), [
    '/api/v1/race-photos/p1/file',
    '/api/v1/race-photos/p2/file',
  ])
})

test('fetchPhotos 非 JSON 响应时抛出兜底错误', async () => {
  withFetch(async () => ({ ok: false, status: 500, json: async () => { throw new Error('bad json') } }))
  await assert.rejects(() => fetchPhotos('race-a'), /加载赛事照片失败/)
})

test('fetchPhotos 空数组返回空列表', async () => {
  withFetch(async () => ({ ok: true, status: 200, json: async () => [] }))
  assert.deepEqual(await fetchPhotos('race-a'), [])
})

test('uploadPhotoFile 用 multipart 提交并拒绝超大或类型不符的文件', async () => {
  const calls = withFetch(async (url) => ({
    ok: true,
    status: 200,
    json: async () => ({ id: 'p9', raceId: 'race-a', objectKey: 'photos/u1/z.png' }),
  }))
  const file = { type: 'image/png', size: 1234 }
  const photo = await uploadPhotoFile('race-a', file)
  assert.equal(calls[0].url, '/api/v1/race-photos?raceId=race-a')
  assert.equal(calls[0].init.method, 'POST')
  assert.equal(calls[0].init.body instanceof FormData, true)
  assert.equal(photo.fileUrl, '/api/v1/race-photos/p9/file')

  await assert.rejects(() => uploadPhotoFile('race-a', { type: 'text/plain', size: 1 }), /仅支持 PNG/)
  await assert.rejects(() => uploadPhotoFile('race-a', { type: 'image/png', size: MAX_PHOTO_BYTES + 1 }), /8 MB/)
})

test('uploadPhotoFile 服务端错误透出后端消息', async () => {
  withFetch(async () => ({ ok: false, status: 422, json: async () => ({ error: '每场赛事最多保存 20 张照片，请先删除部分照片再上传。' }) }))
  await assert.rejects(() => uploadPhotoFile('race-a', { type: 'image/png', size: 1 }), /最多保存 20 张/)
})

test('deletePhoto 走 DELETE 方法并容忍非 JSON 错误体', async () => {
  const calls = withFetch(async () => ({ ok: true, status: 200, json: async () => ({ deleted: true }) }))
  assert.equal(await deletePhoto('p1'), true)
  assert.equal(calls[0].init.method, 'DELETE')

  withFetch(async () => ({ ok: false, status: 404, json: async () => { throw new Error('no body') } }))
  await assert.rejects(() => deletePhoto('p1'), /删除照片失败/)
})

test('限额常量与后端口径一致', () => {
  assert.equal(MAX_PHOTOS_PER_RACE, 20)
  assert.equal(MAX_PHOTO_BYTES, 8 * 1024 * 1024)
})
