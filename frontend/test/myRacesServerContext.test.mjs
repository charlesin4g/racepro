import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import {
  MY_RACES_LOCAL_KEY,
  addMyRace,
  applyMyRaceMigration,
  deleteMyRace,
  dryRunMyRaceMigration,
  getMyRaceMigrationStatus,
  listMyRaces,
  myRacesErrorMessage,
  normalizeMigrationStatus,
  normalizeMyRaceRecord,
  normalizeSelectedGroups,
  readLocalLegacyRaces,
  updateMyRaceGroups,
} from '../src/data/myRaces.js'
import {
  avatarSrc,
  emptyProfileDetails,
  loadProfile,
  saveProfile,
  saveProfileDetails,
} from '../src/data/profile.js'
import { ROLES } from '../src/data/roles.js'
import { rememberLoginReturn } from '../src/data/loginReturn.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const appSource = readFileSync(new URL('../src/context/AppContext.jsx', import.meta.url), 'utf8')
const appCode = transformSync(
  appSource
    .replace(/^\uFEFF/, '')
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"]\s*$/gm, '')
    .replace(/^export\s+/gm, ''),
  { loader: 'jsx' },
).code

function loadAppContext(api) {
  const factory = new Function(
    'React', 'createContext', 'useCallback', 'useContext', 'useEffect', 'useRef', 'useState',
    'request',
    'emptyProfileDetails', 'avatarSrc', 'fetchProfileDetails', 'loadProfile', 'saveProfile', 'saveProfileDetails',
    'ROLES', 'rememberLoginReturn',
    'MY_RACES_LOCAL_KEY', 'addMyRaceRequest', 'deleteMyRaceRequest', 'getMyRaceMigrationStatus',
    'listMyRacesRequest', 'myRacesErrorMessage', 'normalizeMigrationStatus', 'normalizeMyRaceRecord',
    'normalizeSelectedGroups', 'readLocalLegacyRaces', 'updateMyRaceGroupsRequest',
    `${appCode}; return { AppProvider, useApp }`,
  )
  return factory(
    React, React.createContext, React.useCallback, React.useContext, React.useEffect, React.useRef, React.useState,
    api.request,
    emptyProfileDetails, avatarSrc, () => Promise.resolve({}), loadProfile, saveProfile, saveProfileDetails,
    ROLES, rememberLoginReturn,
    MY_RACES_LOCAL_KEY, api.add, api.remove, api.status,
    api.list, myRacesErrorMessage, normalizeMigrationStatus, normalizeMyRaceRecord,
    normalizeSelectedGroups, readLocalLegacyRaces, api.update,
  )
}

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function httpError(message, status) {
  return Object.assign(new Error(message), { status })
}

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => (String(name).toLowerCase() === 'content-type' ? 'application/json; charset=utf-8' : null) },
    json: async () => body,
  }
}

// ---------- 数据层：与定稿后端接口契约对齐 ----------

test('数据层 myRaces API：路径、方法、请求体、URL 编码与错误状态', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  let responder = () => ({ status: 200, body: {} })
  globalThis.fetch = async (url, init = {}) => {
    requests.push({ url, method: init.method || 'GET', body: init.body, headers: init.headers })
    const { status, body } = responder(url, init)
    return jsonResponse(status, body)
  }
  try {
    responder = () => ({ status: 200, body: [{ raceId: 'r1', addedAt: '2026-05-01T00:00:00.000Z', selectedGroups: ['A'], updatedAt: '2026-05-02T00:00:00.000Z' }] })
    assert.equal((await listMyRaces())[0].raceId, 'r1')
    assert.deepEqual(requests.at(-1), { url: '/api/v1/me/races', method: 'GET', body: undefined, headers: {} })

    responder = () => ({ status: 201, body: { raceId: 'race 01', addedAt: '2026-05-01T00:00:00.000Z', selectedGroups: ['A', 'B'], updatedAt: '2026-05-01T00:00:00.000Z' } })
    await addMyRace({ raceId: 'race 01', selectedGroups: ['A', 'B'] })
    assert.deepEqual(requests.at(-1), {
      url: '/api/v1/me/races',
      method: 'POST',
      body: JSON.stringify({ raceId: 'race 01', selectedGroups: ['A', 'B'] }),
      headers: { 'Content-Type': 'application/json' },
    })

    responder = () => ({ status: 200, body: { raceId: 'only', addedAt: '2026-05-01T00:00:00.000Z', selectedGroups: [], updatedAt: '2026-05-01T00:00:00.000Z' } })
    await addMyRace({ raceId: 'only' })
    assert.equal(requests.at(-1).body, JSON.stringify({ raceId: 'only' }))

    responder = () => ({ status: 200, body: { raceId: 'r/1 ?#', addedAt: '2026-05-01T00:00:00.000Z', selectedGroups: ['G1'], updatedAt: '2026-05-01T00:00:00.000Z' } })
    await updateMyRaceGroups('r/1 ?#', ['G1'])
    assert.deepEqual(requests.at(-1), {
      url: '/api/v1/me/races/r%2F1%20%3F%23',
      method: 'PUT',
      body: JSON.stringify({ selectedGroups: ['G1'] }),
      headers: { 'Content-Type': 'application/json' },
    })

    await updateMyRaceGroups('r1', [])
    assert.equal(requests.at(-1).body, JSON.stringify({ selectedGroups: [] }))
    assert.equal(requests.at(-1).url, '/api/v1/me/races/r1')

    responder = () => ({ status: 200, body: { deleted: true } })
    assert.deepEqual(await deleteMyRace('a/b'), { deleted: true })
    assert.deepEqual(requests.at(-1), { url: '/api/v1/me/races/a%2Fb', method: 'DELETE', body: undefined, headers: {} })

    responder = () => ({ status: 200, body: { items: [], summary: { insert: 0, same: 0, overwrite: 0, invalid: 0 } } })
    await dryRunMyRaceMigration([{ raceId: 'r1' }])
    assert.deepEqual(requests.at(-1), {
      url: '/api/v1/me/races/migrate/dry-run',
      method: 'POST',
      body: JSON.stringify({ items: [{ raceId: 'r1' }] }),
      headers: { 'Content-Type': 'application/json' },
    })
    await dryRunMyRaceMigration(null)
    assert.equal(requests.at(-1).body, JSON.stringify({ items: [] }))

    responder = () => ({ status: 200, body: { inserted: 1, same: 0, overwritten: 0, skipped: 0, failed: [] } })
    await applyMyRaceMigration([{ raceId: 'r1' }])
    assert.deepEqual(requests.at(-1), {
      url: '/api/v1/me/races/migrate/apply',
      method: 'POST',
      body: JSON.stringify({ items: [{ raceId: 'r1' }] }),
      headers: { 'Content-Type': 'application/json' },
    })

    responder = () => ({ status: 200, body: { migrated: true, migratedAt: '2026-12-30T00:00:00.000Z' } })
    assert.equal((await getMyRaceMigrationStatus()).migrated, true)
    assert.deepEqual(requests.at(-1), { url: '/api/v1/me/races/migration-status', method: 'GET', body: undefined, headers: {} })

    // 定稿后端错误：PUT 缺少 selectedGroups → 422；DELETE 不存在 → 404；未登录 → 401。
    responder = () => ({ status: 422, body: { error: '缺少实际参加组别。' } })
    await assert.rejects(updateMyRaceGroups('r1', undefined), (error) => {
      assert.equal(error.message, '缺少实际参加组别。')
      assert.equal(error.status, 422)
      return true
    })
    assert.equal(requests.at(-1).body, JSON.stringify({ selectedGroups: undefined }))

    responder = () => ({ status: 404, body: { error: '未找到该个人赛事' } })
    await assert.rejects(deleteMyRace('gone'), (error) => {
      assert.equal(error.message, '未找到该个人赛事')
      assert.equal(error.status, 404)
      return true
    })

    responder = () => ({ status: 401, body: { error: '未登录' } })
    await assert.rejects(listMyRaces(), (error) => {
      assert.equal(error.status, 401)
      assert.equal(myRacesErrorMessage(error), '登录已失效，请重新登录。')
      return true
    })
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('数据层：记录/状态归一化与本地旧键只读检测', () => {
  assert.deepEqual(normalizeSelectedGroups([' G1 ', 'G1', 'G2', '', 3, null]), ['G1', 'G2'])
  assert.deepEqual(normalizeSelectedGroups('G1'), [])
  assert.deepEqual(normalizeMyRaceRecord({ raceId: 'r1', addedAt: 'a', selectedGroups: ['X', 'X'], updatedAt: 'u', extra: 1 }), {
    raceId: 'r1', addedAt: 'a', selectedGroups: ['X'], updatedAt: 'u',
  })
  assert.equal(normalizeMyRaceRecord({ addedAt: 'a' }), null)
  assert.equal(normalizeMyRaceRecord(null), null)
  assert.deepEqual(normalizeMigrationStatus({ migrated: 1, migratedAt: 't' }), { migrated: true, migratedAt: 't' })
  assert.deepEqual(normalizeMigrationStatus(null), { migrated: false, migratedAt: null })
  assert.equal(myRacesErrorMessage(httpError('', 500), '兜底'), '兜底')
  assert.equal(myRacesErrorMessage(httpError('后端原文', 422), '兜底'), '后端原文')

  const store = new Map([[MY_RACES_LOCAL_KEY, JSON.stringify([{ raceId: 'old', extra: true }, null])]])
  const storage = { getItem: (key) => store.get(key) ?? null }
  assert.deepEqual(readLocalLegacyRaces(storage), [{ raceId: 'old', extra: true }, null])
  assert.deepEqual(readLocalLegacyRaces({ getItem: () => '{bad' }), [])
  assert.deepEqual(readLocalLegacyRaces({ getItem: () => '{"raceId":"x"}' }), [])
  assert.deepEqual(readLocalLegacyRaces({ getItem: () => { throw new Error('denied') } }), [])
  assert.deepEqual(readLocalLegacyRaces(null), [])
})

// ---------- AppContext：服务端读写、乐观更新回滚与账号隔离 ----------

async function setupContext(t, options = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  if (options.localLegacyRaw !== undefined) {
    dom.window.localStorage.setItem(MY_RACES_LOCAL_KEY, options.localLegacyRaw)
  }

  const calls = { list: [], add: [], update: [], remove: [], status: [], request: [] }
  const impl = {
    list: () => Promise.resolve(options.initialList || []),
    add: () => new Promise(() => {}),
    update: () => new Promise(() => {}),
    remove: () => new Promise(() => {}),
    status: () => Promise.resolve(options.status || { migrated: false, migratedAt: null }),
    ...(options.impl || {}),
  }
  if (impl.session === undefined && options.session !== undefined) impl.session = options.session

  function request(path, method = 'GET', data) {
    calls.request.push({ path, method, data })
    if (path === 'auth/session') {
      if (typeof impl.session === 'function') return impl.session()
      if (impl.session !== undefined) return Promise.resolve(impl.session)
      return Promise.reject(new Error('未登录'))
    }
    if (path === 'auth/login') {
      return Promise.resolve(typeof impl.login === 'function'
        ? impl.login(data)
        : { username: data.username, role: 'runner', setup: false, needsReset: false })
    }
    if (path === 'auth/logout') return Promise.resolve({})
    return Promise.resolve({})
  }

  const api = {
    request,
    list: (...args) => { calls.list.push(args); return impl.list(...args) },
    add: (...args) => { calls.add.push(args); return impl.add(...args) },
    update: (...args) => { calls.update.push(args); return impl.update(...args) },
    remove: (...args) => { calls.remove.push(args); return impl.remove(...args) },
    status: (...args) => { calls.status.push(args); return impl.status(...args) },
  }
  options.beforeRender?.(dom)

  const { AppProvider, useApp } = loadAppContext(api)
  let app = null
  function Probe() {
    app = useApp()
    return null
  }
  const root = createRoot(document.getElementById('root'))
  await act(async () => {
    root.render(React.createElement(AppProvider, null, React.createElement(Probe)))
  })
  const flush = async (rounds = 4) => {
    for (let i = 0; i < rounds; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await act(async () => { await Promise.resolve() })
    }
  }
  await flush(4)
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })
  return {
    dom, calls, impl, flush,
    get app() { return app },
  }
}

const ALICE = { username: 'alice', role: 'runner', setup: false, needsReset: false }

test('AppContext：登录后加载服务端个人赛事与迁移状态，不写回本地旧键', async (t) => {
  const writtenKeys = []
  let domRef = null
  const ctx = await setupContext(t, {
    session: ALICE,
    localLegacyRaw: JSON.stringify([{ raceId: 'legacy-1', name: '旧赛事' }]),
    initialList: [
      { raceId: 'r1', addedAt: '2026-05-02T08:00:00.000Z', selectedGroups: [' G1 ', 'G1', 'G2', 7], updatedAt: '2026-05-03T08:00:00.000Z', name: '不应保留的字段' },
      { raceId: '', addedAt: '2026-05-01T00:00:00.000Z', selectedGroups: [] },
      { raceId: 'r2', addedAt: '2026-05-01T08:00:00.000Z', selectedGroups: null },
    ],
    status: { migrated: true, migratedAt: '2026-05-04T00:00:00.000Z' },
    beforeRender: (dom) => {
      domRef = dom
      const original = dom.window.Storage.prototype.setItem
      dom.window.Storage.prototype.setItem = function setItem(key, value) {
        writtenKeys.push(key)
        return original.call(this, key, value)
      }
    },
  })
  void domRef
  const { app } = ctx
  assert.equal(app.session.loading, false)
  assert.equal(app.isLoggedIn, true)
  assert.equal(app.role, 'runner')
  assert.equal(ctx.calls.request[0].path, 'auth/session')
  assert.equal(ctx.calls.list.length, 1)
  assert.equal(ctx.calls.status.length, 1)
  assert.equal(app.myRacesLoading, false)
  assert.equal(app.myRacesError, '')
  assert.deepEqual(app.myRaces.map((item) => item.raceId), ['r1', 'r2'])
  assert.deepEqual(app.myRaces[0].selectedGroups, ['G1', 'G2'])
  assert.equal(app.myRaces[0].addedAt, '2026-05-02T08:00:00.000Z')
  assert.equal('name' in app.myRaces[0], false)
  assert.deepEqual(app.myRaces[1].selectedGroups, [])
  assert.deepEqual(app.migrationStatus, { migrated: true, migratedAt: '2026-05-04T00:00:00.000Z' })
  assert.equal(app.localLegacyCount, 1)
  assert.equal(app.hasLocalLegacyRaces, true)
  assert.deepEqual(app.localLegacyRaces, [{ raceId: 'legacy-1', name: '旧赛事' }])
  // 旧键仅用于迁移检测：内容保持原样，且上下文从不写入该键。
  assert.equal(domRef.window.localStorage.getItem(MY_RACES_LOCAL_KEY), JSON.stringify([{ raceId: 'legacy-1', name: '旧赛事' }]))
  assert.equal(writtenKeys.includes(MY_RACES_LOCAL_KEY), false)
  assert.equal(app.isMyRace('r1'), true)
  assert.equal(app.isMyRace('missing'), false)
})

test('AppContext：未登录不请求个人赛事，写操作提示需登录', async (t) => {
  const ctx = await setupContext(t, {
    session: null,
    localLegacyRaw: JSON.stringify([{ raceId: 'legacy-1' }, { raceId: 'legacy-2' }]),
  })
  const { app } = ctx
  assert.equal(app.isLoggedIn, false)
  assert.equal(ctx.calls.list.length, 0)
  assert.equal(ctx.calls.status.length, 0)
  assert.deepEqual(app.myRaces, [])
  assert.equal(app.myRacesLoading, false)
  assert.equal(app.localLegacyCount, 2)
  let added
  await act(async () => { added = await app.addMyRace({ id: 'r1' }) })
  assert.deepEqual(added, { ok: false, error: '请先登录。', needLogin: true })
  assert.equal(ctx.calls.add.length, 0)
  let reloaded
  await act(async () => { reloaded = await app.reloadMyRaces() })
  assert.deepEqual(reloaded, { ok: false, items: [], error: '' })
  assert.equal(ctx.calls.list.length, 0)
  let status
  await act(async () => { status = await app.refreshMigrationStatus() })
  assert.equal(status, null)
  assert.equal(ctx.calls.status.length, 0)
})

test('AppContext：addMyRace 乐观加入、POST 载荷与服务器记录合并，重复点击不重复提交', async (t) => {
  const ctx = await setupContext(t, { session: ALICE, initialList: [] })
  const pendingAdd = deferred()
  ctx.impl.add = () => pendingAdd.promise
  let adding
  await act(async () => {
    adding = ctx.app.addMyRace({ id: 'r-new', name: '新赛事', date: '2026-06-01', location: '杭州', status: 'open', type: 'trail', deadline: '2026-05-01' })
    await Promise.resolve()
  })
  assert.equal(ctx.calls.add.length, 1)
  assert.deepEqual(ctx.calls.add[0][0], { raceId: 'r-new', selectedGroups: [] })
  assert.equal(ctx.app.myRaces.length, 1)
  const optimistic = ctx.app.myRaces[0]
  assert.equal(optimistic.raceId, 'r-new')
  assert.equal(optimistic.name, '新赛事')
  assert.match(optimistic.addedAt, /^\d{4}-\d{2}-\d{2}$/)
  assert.deepEqual(optimistic.selectedGroups, [])
  assert.equal(ctx.app.isMyRace('r-new'), true)

  // 请求在途时重复加入：不重复 POST。
  let duplicate
  await act(async () => { duplicate = await ctx.app.addMyRace({ id: 'r-new' }) })
  assert.equal(duplicate.ok, true)
  assert.equal(ctx.calls.add.length, 1)

  let result
  await act(async () => {
    pendingAdd.resolve({
      raceId: 'r-new',
      addedAt: '2026-01-01T00:00:00.000Z',
      selectedGroups: ['G9'],
      updatedAt: '2026-02-01T00:00:00.000Z',
    })
    result = await adding
  })
  assert.equal(result.ok, true)
  const merged = ctx.app.myRaces[0]
  assert.equal(merged.name, '新赛事', '保留赛事快照用于展示')
  assert.equal(merged.addedAt, '2026-01-01T00:00:00.000Z', '以服务端记录为准')
  assert.deepEqual(merged.selectedGroups, ['G9'])
  assert.equal(merged.updatedAt, '2026-02-01T00:00:00.000Z')

  // toggleMyRace 已加入 → 走删除。
  const pendingDelete = deferred()
  ctx.impl.remove = () => pendingDelete.promise
  let toggling
  await act(async () => {
    toggling = ctx.app.toggleMyRace({ id: 'r-new' })
    await Promise.resolve()
  })
  assert.equal(ctx.calls.remove.length, 1)
  assert.equal(ctx.calls.remove[0][0], 'r-new')
  assert.equal(ctx.app.isMyRace('r-new'), false, '乐观移出')
  let toggled
  await act(async () => {
    pendingDelete.resolve({ deleted: true })
    toggled = await toggling
  })
  assert.equal(toggled.ok, true)
  assert.deepEqual(ctx.app.myRaces, [])
})

test('AppContext：addMyRace 失败回滚并暴露错误（含 401 文案），不清空已有赛事', async (t) => {
  const ctx = await setupContext(t, {
    session: ALICE,
    initialList: [{ raceId: 'keep', addedAt: '2026-01-01T00:00:00.000Z', selectedGroups: ['A'], updatedAt: '2026-01-02T00:00:00.000Z' }],
  })
  assert.equal(ctx.app.myRaces.length, 1)
  ctx.impl.add = () => Promise.reject(httpError('服务繁忙', 500))
  let result
  await act(async () => { result = await ctx.app.addMyRace({ id: 'r-fail', name: '失败赛事' }) })
  assert.deepEqual(result, { ok: false, error: '服务繁忙' })
  assert.deepEqual(ctx.app.myRaces.map((item) => item.raceId), ['keep'])
  assert.equal(ctx.app.myRacesActionError, '服务繁忙')
  assert.equal(ctx.app.myRacesError, '')

  ctx.impl.add = () => Promise.reject(httpError('未登录', 401))
  await act(async () => { result = await ctx.app.addMyRace({ id: 'r-401', name: '未登录赛事' }) })
  assert.deepEqual(result, { ok: false, error: '登录已失效，请重新登录。' })
  assert.deepEqual(ctx.app.myRaces.map((item) => item.raceId), ['keep'])
  assert.equal(ctx.app.myRacesActionError, '登录已失效，请重新登录。')
})

test('AppContext：setMyRaceGroups 乐观保存、失败回滚、重试与乱序保护', async (t) => {
  const raceId = 'r/1?a'
  const record = { raceId, addedAt: '2026-01-01T00:00:00.000Z', selectedGroups: ['A', 'B'], updatedAt: '2026-01-02T00:00:00.000Z' }
  const ctx = await setupContext(t, { session: ALICE, initialList: [record] })
  const groups = () => ctx.app.myRaces.find((item) => item.raceId === raceId).selectedGroups
  assert.deepEqual(groups(), ['A', 'B'])

  const first = deferred()
  ctx.impl.update = () => first.promise
  let saving
  await act(async () => {
    saving = ctx.app.setMyRaceGroups(raceId, ['B', ' C ', 'B', ''])
    await Promise.resolve()
  })
  assert.deepEqual(ctx.calls.update[0], [raceId, ['B', 'C']])
  assert.deepEqual(groups(), ['B', 'C'], '乐观更新为归一化后的组别')
  let result
  await act(async () => {
    first.reject(httpError('实际参加组别应为文本。', 422))
    result = await saving
  })
  assert.deepEqual(result, { ok: false, error: '实际参加组别应为文本。' })
  assert.deepEqual(groups(), ['A', 'B'], '失败回滚到上次保存的组别')
  assert.equal(ctx.app.myRacesActionError, '实际参加组别应为文本。')

  // 重试成功：以服务端返回记录为准并清除错误。
  ctx.impl.update = () => Promise.resolve({ ...record, selectedGroups: ['C'], updatedAt: '2026-05-05T00:00:00.000Z' })
  await act(async () => { result = await ctx.app.setMyRaceGroups(raceId, ['C']) })
  assert.equal(result.ok, true)
  assert.deepEqual(groups(), ['C'])
  assert.equal(ctx.app.myRacesActionError, '')

  // 未知赛事不发请求。
  const callsBefore = ctx.calls.update.length
  await act(async () => { result = await ctx.app.setMyRaceGroups('missing', ['X']) })
  assert.deepEqual(result, { ok: false, error: '未找到该赛事，请刷新我的赛事后重试。' })
  assert.equal(ctx.calls.update.length, callsBefore)

  // 乱序保护：较早请求晚返回时不覆盖较新的选择。
  const older = deferred()
  const newer = deferred()
  let olderPromise
  let newerPromise
  ctx.impl.update = () => older.promise
  await act(async () => {
    olderPromise = ctx.app.setMyRaceGroups(raceId, ['X'])
    await Promise.resolve()
  })
  ctx.impl.update = () => newer.promise
  await act(async () => {
    newerPromise = ctx.app.setMyRaceGroups(raceId, ['Y'])
    await Promise.resolve()
  })
  assert.deepEqual(groups(), ['Y'])
  let olderResult
  await act(async () => {
    older.resolve({ ...record, selectedGroups: ['X'] })
    olderResult = await olderPromise
  })
  assert.deepEqual(olderResult, { ok: true, superseded: true })
  assert.deepEqual(groups(), ['Y'], '旧响应不覆盖新选择')
  await act(async () => {
    newer.resolve({ ...record, selectedGroups: ['Y'] })
    await newerPromise
  })
  assert.deepEqual(groups(), ['Y'])

  // 较早请求失败且已过期：不回滚、不报错，由最新请求决定状态。
  const staleFail = deferred()
  const latest = deferred()
  let stalePromise
  let latestPromise
  ctx.impl.update = () => staleFail.promise
  await act(async () => {
    stalePromise = ctx.app.setMyRaceGroups(raceId, ['P'])
    await Promise.resolve()
  })
  ctx.impl.update = () => latest.promise
  await act(async () => {
    latestPromise = ctx.app.setMyRaceGroups(raceId, ['Q'])
    await Promise.resolve()
  })
  assert.deepEqual(groups(), ['Q'])
  let staleResult
  await act(async () => {
    staleFail.reject(httpError('过期请求失败', 500))
    staleResult = await stalePromise
  })
  assert.deepEqual(staleResult, { ok: true, superseded: true })
  assert.deepEqual(groups(), ['Q'], '过期失败不回滚新选择')
  assert.equal(ctx.app.myRacesActionError, '')
  await act(async () => {
    latest.resolve({ ...record, selectedGroups: ['Q'] })
    await latestPromise
  })
  assert.deepEqual(groups(), ['Q'])
})

test('AppContext：removeMyRace 乐观移出、失败按原位置恢复、404 视为成功', async (t) => {
  const initialList = ['a', 'b', 'c'].map((raceId) => ({
    raceId, addedAt: '2026-01-01T00:00:00.000Z', selectedGroups: [], updatedAt: '2026-01-02T00:00:00.000Z',
  }))
  const ctx = await setupContext(t, { session: ALICE, initialList })
  const ids = () => ctx.app.myRaces.map((item) => item.raceId)
  assert.deepEqual(ids(), ['a', 'b', 'c'])

  const failing = deferred()
  ctx.impl.remove = () => failing.promise
  let removing
  await act(async () => {
    removing = ctx.app.removeMyRace('b')
    await Promise.resolve()
  })
  assert.deepEqual(ctx.calls.remove[0], ['b'])
  assert.deepEqual(ids(), ['a', 'c'], '乐观移出')
  let result
  await act(async () => {
    failing.reject(httpError('网络失败', 500))
    result = await removing
  })
  assert.deepEqual(result, { ok: false, error: '网络失败' })
  assert.deepEqual(ids(), ['a', 'b', 'c'], '失败后按原位置恢复')
  assert.equal(ctx.app.myRacesActionError, '网络失败')

  // 404：服务端已无记录，与目标一致，不回滚且清除错误。
  ctx.impl.remove = () => Promise.reject(httpError('未找到该个人赛事', 404))
  await act(async () => { result = await ctx.app.removeMyRace('b') })
  assert.equal(result.ok, true)
  assert.deepEqual(ids(), ['a', 'c'])
  assert.equal(ctx.app.myRacesActionError, '')

  // 正常删除。
  ctx.impl.remove = () => Promise.resolve({ deleted: true })
  await act(async () => { result = await ctx.app.removeMyRace('a') })
  assert.equal(result.ok, true)
  assert.deepEqual(ids(), ['c'])

  // 已不在列表：直接成功，不发请求。
  const before = ctx.calls.remove.length
  await act(async () => { result = await ctx.app.removeMyRace('missing') })
  assert.equal(result.ok, true)
  assert.equal(ctx.calls.remove.length, before)
})

test('AppContext：reloadMyRaces 加载失败保留已有列表并暴露错误，重试成功后清除', async (t) => {
  const ctx = await setupContext(t, {
    session: ALICE,
    initialList: [{ raceId: 'x', addedAt: '2026-01-01T00:00:00.000Z', selectedGroups: ['A'], updatedAt: '2026-01-02T00:00:00.000Z' }],
  })
  assert.deepEqual(ctx.app.myRaces.map((item) => item.raceId), ['x'])

  ctx.impl.list = () => Promise.reject(httpError('服务不可用', 500))
  let result
  await act(async () => { result = await ctx.app.reloadMyRaces() })
  assert.deepEqual(result, { ok: false, items: [], error: '服务不可用' })
  assert.deepEqual(ctx.app.myRaces.map((item) => item.raceId), ['x'], '失败不清空已有列表')
  assert.equal(ctx.app.myRacesError, '服务不可用')
  assert.equal(ctx.app.myRacesLoading, false)

  ctx.impl.list = () => Promise.reject(httpError('未登录', 401))
  await act(async () => { result = await ctx.app.reloadMyRaces() })
  assert.equal(result.error, '登录已失效，请重新登录。')
  assert.equal(ctx.app.myRacesError, '登录已失效，请重新登录。')
  assert.deepEqual(ctx.app.myRaces.map((item) => item.raceId), ['x'])

  ctx.impl.list = () => Promise.resolve([{ raceId: 'y', addedAt: '2026-03-01T00:00:00.000Z', selectedGroups: ['Y'], updatedAt: '' }])
  await act(async () => { result = await ctx.app.reloadMyRaces() })
  assert.equal(result.ok, true)
  assert.deepEqual(ctx.app.myRaces.map((item) => item.raceId), ['y'])
  assert.deepEqual(ctx.app.myRaces[0].selectedGroups, ['Y'])
  assert.equal(ctx.app.myRacesError, '')
})

test('AppContext：退出与切换账号清空个人赛事并忽略旧账号在途响应', async (t) => {
  const aliceList = deferred()
  const aliceStatus = deferred()
  const ctx = await setupContext(t, {
    session: ALICE,
    impl: {
      list: () => aliceList.promise,
      status: () => aliceStatus.promise,
    },
  })
  assert.equal(ctx.app.isLoggedIn, true)
  assert.equal(ctx.app.myRacesLoading, true)
  assert.equal(ctx.calls.list.length, 1)
  assert.equal(ctx.calls.status.length, 1)

  // 退出：立即清空列表、状态与加载态。
  await act(async () => { await ctx.app.logout() })
  await ctx.flush(2)
  assert.equal(ctx.app.isLoggedIn, false)
  assert.deepEqual(ctx.app.myRaces, [])
  assert.equal(ctx.app.myRacesLoading, false)
  assert.equal(ctx.app.migrationStatus, null)
  assert.equal(ctx.calls.list.length, 1, '退出不重新拉取列表')

  // 旧账号响应晚到：不得落地。
  await act(async () => {
    aliceList.resolve([{ raceId: 'alice-race', addedAt: '2026-01-01T00:00:00.000Z', selectedGroups: ['A'], updatedAt: '' }])
    aliceStatus.resolve({ migrated: true, migratedAt: '2026-01-02T00:00:00.000Z' })
    await aliceList.promise
    await aliceStatus.promise
  })
  await ctx.flush(2)
  assert.deepEqual(ctx.app.myRaces, [], '旧账号在途列表响应被忽略')
  assert.equal(ctx.app.migrationStatus, null, '旧账号在途迁移状态被忽略')

  // 登录另一账号：加载该账号自己的列表与迁移状态。
  ctx.impl.list = () => Promise.resolve([{ raceId: 'bob-race', addedAt: '2026-05-01T00:00:00.000Z', selectedGroups: ['B'], updatedAt: '' }])
  ctx.impl.status = () => Promise.resolve({ migrated: false, migratedAt: null })
  await act(async () => { await ctx.app.login('bob', 'password-123') })
  await ctx.flush(4)
  assert.equal(ctx.app.session.username, 'bob')
  assert.deepEqual(ctx.app.myRaces.map((item) => item.raceId), ['bob-race'])
  assert.deepEqual(ctx.app.myRaces[0].selectedGroups, ['B'])
  assert.deepEqual(ctx.app.migrationStatus, { migrated: false, migratedAt: null })
  assert.equal(ctx.calls.list.length, 2)
  assert.equal(ctx.calls.status.length, 2)
  const loginCall = ctx.calls.request.find((call) => call.path === 'auth/login')
  assert.deepEqual(loginCall, { path: 'auth/login', method: 'POST', data: { username: 'bob', password: 'password-123' } })
})

test('AppContext：refreshMigrationStatus 刷新与失败保留，本地旧数据检测可刷新', async (t) => {
  const ctx = await setupContext(t, {
    session: ALICE,
    localLegacyRaw: JSON.stringify([{ raceId: 'legacy-1' }, { raceId: 'legacy-2' }]),
    status: { migrated: false, migratedAt: null },
  })
  assert.deepEqual(ctx.app.migrationStatus, { migrated: false, migratedAt: null })
  assert.equal(ctx.app.localLegacyCount, 2)

  ctx.impl.status = () => Promise.resolve({ migrated: true, migratedAt: '2026-12-30T10:00:00.000Z' })
  let refreshed
  await act(async () => { refreshed = await ctx.app.refreshMigrationStatus() })
  assert.deepEqual(refreshed, { migrated: true, migratedAt: '2026-12-30T10:00:00.000Z' })
  assert.deepEqual(ctx.app.migrationStatus, { migrated: true, migratedAt: '2026-12-30T10:00:00.000Z' })

  ctx.impl.status = () => Promise.reject(new Error('网络异常'))
  await act(async () => { refreshed = await ctx.app.refreshMigrationStatus() })
  assert.equal(refreshed, null)
  assert.deepEqual(ctx.app.migrationStatus, { migrated: true, migratedAt: '2026-12-30T10:00:00.000Z' }, '刷新失败保留上次状态')

  ctx.dom.window.localStorage.removeItem(MY_RACES_LOCAL_KEY)
  let items
  await act(async () => { items = ctx.app.refreshLocalLegacyRaces() })
  assert.deepEqual(items, [])
  assert.equal(ctx.app.localLegacyCount, 0)
  assert.equal(ctx.app.hasLocalLegacyRaces, false)
})
