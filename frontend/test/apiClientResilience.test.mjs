// P3-13：API 层超时/统一 401 处理与个人域数据接口错误对象附带 status/code。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { request, DEFAULT_TIMEOUT_MS } from '../src/apiClient.js'
import * as results from '../src/data/results.js'
import * as profile from '../src/data/profile.js'
import * as photos from '../src/data/photos.js'
import { fetchSiteStatus } from '../src/data/siteStatus.js'

const bootstrap = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' })
globalThis.window = bootstrap.window
globalThis.document = bootstrap.window.document

const jsonResponse = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: () => 'application/json' },
  json: async () => body,
})

function withFetch(t, impl) {
  const previous = globalThis.fetch
  globalThis.fetch = impl
  t.after(() => { if (previous === undefined) delete globalThis.fetch; else globalThis.fetch = previous })
}

function withUnauthorizedCounter(t) {
  let count = 0
  const listener = () => { count += 1 }
  window.addEventListener('unauthorized', listener)
  t.after(() => window.removeEventListener('unauthorized', listener))
  return () => count
}

test('apiClient.request：可选超时中止请求并抛出统一 code=timeout 错误', async (t) => {
  assert.ok(DEFAULT_TIMEOUT_MS > 0)
  const signals = []
  withFetch(t, (url, init) => {
    signals.push(init.signal)
    return new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    })
  })
  await assert.rejects(
    () => request('races', 'GET', undefined, undefined, { timeoutMs: 15 }),
    (error) => error.code === 'timeout' && /超时/.test(error.message),
  )
  assert.equal(signals.length, 1)
  assert.equal(signals[0].aborted, true)
})

test('apiClient.request：调用方 AbortSignal 中止保持 AbortError 而不是超时错误', async (t) => {
  withFetch(t, (url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
  }))
  const controller = new AbortController()
  const pending = request('races', 'GET', undefined, controller.signal, { timeoutMs: 1000 })
  controller.abort()
  await assert.rejects(
    () => pending,
    (error) => error.name === 'AbortError' && error.code !== 'timeout',
  )
})

test('apiClient.request：401 统一派发 unauthorized（登录接口除外）并附 status/code', async (t) => {
  const events = withUnauthorizedCounter(t)
  withFetch(t, async () => jsonResponse(401, { error: '请先登录', code: 'unauthorized' }))
  for (const [path, method, data] of [
    ['profile', 'GET', undefined],
    ['results', 'GET', undefined],
    ['admin/accounts', 'GET', undefined],
    ['races/race-1/review', 'PUT', { rating: 5, content: '好' }],
  ]) {
    await assert.rejects(
      () => request(path, method, data),
      (error) => error.status === 401 && error.code === 'unauthorized' && /请先登录/.test(error.message),
    )
  }
  assert.equal(events(), 4)
  // 登录/注册/初始化失败返回 401 时不应触发全局会话清理（否则登录框会被关掉）
  for (const path of ['auth/login', 'auth/register', 'auth/setup']) {
    await assert.rejects(() => request(path, 'POST', { username: 'a', password: 'b' }), (error) => error.status === 401)
  }
  assert.equal(events(), 4)
})

test('个人成绩/资料/照片裸 fetch 的错误对象统一附带 status/code，并在 401 时派发 unauthorized', async (t) => {
  const events = withUnauthorizedCounter(t)
  let status = 401
  withFetch(t, async () => jsonResponse(status, status === 401
    ? { error: '登录已过期，请重新登录。', code: 'unauthorized' }
    : { error: '服务维护中。', code: 'maintenance' }))
  const gpx = { name: 'run.gpx', type: 'application/gpx+xml', size: 10 }
  const image = { name: 'a.png', type: 'image/png', size: 10 }
  const ops = [
    () => results.fetchResults(),
    () => results.fetchResultsSummary(),
    () => results.createResult(results.emptyResultForm(), true, 'trail'),
    () => results.updateResult('1', results.emptyResultForm(), true, 'trail'),
    () => results.deleteResult('1'),
    () => results.uploadResultTrack('1', gpx),
    () => results.deleteResultTrack('1'),
    () => results.fetchResultTrackSplits('1'),
    () => profile.fetchProfile(),
    () => profile.fetchProfileDetails('runner'),
    () => profile.saveProfileDetails({ nickname: '跑者' }),
    () => profile.saveServerProfile({ nickname: '跑者', avatar: '' }),
    () => profile.uploadAvatarFile(image),
    () => photos.fetchPhotos('race-1'),
    () => photos.uploadPhotoFile('race-1', image),
    () => photos.deletePhoto('p1'),
  ]
  for (const op of ops) {
    await assert.rejects(op, (error) => error.status === 401 && error.code === 'unauthorized')
  }
  assert.equal(events(), ops.length, '每个个人域 401 都应派发 unauthorized')
  status = 503
  await assert.rejects(() => results.fetchResults(), (error) => error.status === 503 && error.code === 'maintenance' && /维护/.test(error.message))
  await assert.rejects(() => results.updateResult('1', results.emptyResultForm(), true, 'trail'), (error) => error.status === 503 && error.code === 'maintenance')
  await assert.rejects(() => results.deleteResult('1'), (error) => error.status === 503 && error.code === 'maintenance')
  await assert.rejects(() => profile.fetchProfile(), (error) => error.status === 503 && error.code === 'maintenance')
  await assert.rejects(() => photos.deletePhoto('p1'), (error) => error.status === 503 && error.code === 'maintenance')
  assert.equal(events(), ops.length, '非 401 错误不派发 unauthorized')
})

test('个人端 AppContext 监听 unauthorized 并清理登录态；fetchSiteStatus 带超时保护', async (t) => {
  const appContext = readFileSync(new URL('../src/context/AppContext.jsx', import.meta.url), 'utf8')
  assert.match(appContext, /window\.addEventListener\('unauthorized', onUnauthorized\)/)
  assert.match(appContext, /const onUnauthorized = \(\) => clearSession\(\)/)

  let aborted = false
  withFetch(t, (url, init = {}) => new Promise((resolve, reject) => {
    init.signal?.addEventListener('abort', () => {
      aborted = true
      reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
    })
  }))
  assert.equal(await fetchSiteStatus({ timeoutMs: 15 }), null)
  assert.equal(aborted, true)
})
