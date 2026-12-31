import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import {
  MIGRATION_ACTION_DETAILS,
  MIGRATION_ACTION_LABELS,
  MIGRATION_ACTION_TONES,
  MIGRATION_FIELD_LABELS,
  MY_RACES_LOCAL_KEY,
  applyMyRaceMigration,
  backupFileName,
  backupTimestamp,
  buildMyRacesBackup,
  canCleanLocalAfterApply,
  clearLocalLegacyRaces,
  dryRunMyRaceMigration,
  formatChangedFields,
  formatGroupList,
  hasLocalLegacyRaces,
  mergeApplyResult,
  migrationActionDetail,
  migrationActionLabel,
  migrationActionTone,
  normalizeApplyResult,
  normalizeDryRunResult,
  normalizeMigrationAddedAt,
  normalizeSelectedGroups,
  readLocalLegacyRaces,
  toMigrationItems,
} from '../src/data/myRaces.js'
import { ROLES, ROUTES, canAccess, resolveHashRoute } from '../src/data/roles.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const readSrc = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
const migrationSource = readSrc('pages/DataMigration.jsx')
const migrationCode = transformSync(
  migrationSource
    .replace(/^\uFEFF/, '')
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"]\s*$/gm, '')
    .replace(/^export default function DataMigration/m, 'function DataMigration'),
  { loader: 'jsx' },
).code
const styles = readSrc('styles.css')
const theme = readSrc('theme.css')

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  const calls = { set: [], remove: [] }
  return {
    calls,
    map,
    getItem(key) { return map.has(key) ? map.get(key) : null },
    setItem(key, value) { calls.set.push([key, value]); map.set(key, String(value)) },
    removeItem(key) { calls.remove.push(key); map.delete(key) },
  }
}

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

// ---------- 迁移纯函数 ----------

test('迁移纯函数：本地旧键读取/备份结构与备份文件名', () => {
  const rawItems = [{ raceId: 'r1', name: '旧赛事', extra: 1 }, null, 'weird']
  const storage = memoryStorage({ [MY_RACES_LOCAL_KEY]: JSON.stringify(rawItems) })
  assert.deepEqual(readLocalLegacyRaces(storage), rawItems, '原样读取，不过滤不改写')
  assert.equal(hasLocalLegacyRaces(storage), true)
  assert.deepEqual(storage.calls.set, [], '读取不写存储')
  clearLocalLegacyRaces(storage)
  assert.deepEqual(storage.calls.remove, [MY_RACES_LOCAL_KEY])
  assert.equal(hasLocalLegacyRaces(storage), false)

  assert.deepEqual(readLocalLegacyRaces(memoryStorage({ [MY_RACES_LOCAL_KEY]: '{bad json' })), [])
  assert.deepEqual(readLocalLegacyRaces(memoryStorage({ [MY_RACES_LOCAL_KEY]: '{"raceId":"obj"}' })), [])
  assert.deepEqual(readLocalLegacyRaces(memoryStorage()), [])
  assert.deepEqual(readLocalLegacyRaces({ getItem: () => { throw new Error('denied') } }), [])
  assert.deepEqual(readLocalLegacyRaces(null), [])

  const now = new Date('2026-12-31T02:03:04.000Z')
  const backup = buildMyRacesBackup(rawItems, now)
  assert.deepEqual(backup, {
    key: MY_RACES_LOCAL_KEY,
    exportedAt: '2026-12-31T02:03:04.000Z',
    count: 3,
    items: rawItems,
  })
  assert.deepEqual(buildMyRacesBackup(null, now), {
    key: MY_RACES_LOCAL_KEY,
    exportedAt: '2026-12-31T02:03:04.000Z',
    count: 0,
    items: [],
  })

  const localDate = new Date(2026, 11, 31, 9, 8, 7)
  assert.equal(backupTimestamp(localDate), '20261231-090807')
  assert.equal(backupFileName(localDate), 'racepro-my-races-backup-20261231-090807.json')
  assert.match(backupFileName(), /^racepro-my-races-backup-\d{8}-\d{6}\.json$/)
  assert.equal(backupFileName(new Date('invalid')), 'racepro-my-races-backup-00000000-000000.json')
  assert.equal(backupFileName(localDate), backupFileName(localDate))
})

test('迁移纯函数：迁移载荷映射只发送 raceId/selectedGroups/addedAt，addedAt 归一化', () => {
  assert.equal(normalizeMigrationAddedAt('2026-01-02'), '2026-01-02T00:00:00.000Z')
  assert.equal(normalizeMigrationAddedAt(' 2026-01-02 '), '2026-01-02T00:00:00.000Z')
  assert.equal(normalizeMigrationAddedAt('2026-02-03T04:05:06.000Z'), '2026-02-03T04:05:06.000Z')
  assert.equal(normalizeMigrationAddedAt('2026-02-30'), undefined)
  assert.equal(normalizeMigrationAddedAt('2026-13-01'), undefined)
  assert.equal(normalizeMigrationAddedAt('not-a-date'), undefined)
  assert.equal(normalizeMigrationAddedAt(''), undefined)
  assert.equal(normalizeMigrationAddedAt(null), undefined)
  assert.equal(normalizeMigrationAddedAt(123), undefined)

  const mapped = toMigrationItems([
    { raceId: 'r1', name: '赛事A', date: '2026-05-01', selectedGroups: ['A', 'B', 3, 'A'], addedAt: '2026-01-02' },
    { raceId: 'r2', selectedGroups: 'not-array', addedAt: 'bad-date', name: '赛事B' },
    { raceId: 'r3', addedAt: '2026-02-03T04:05:06.000Z' },
    'plain-id',
    null,
    { name: '无 ID' },
  ])
  assert.deepEqual(mapped[0], { raceId: 'r1', selectedGroups: ['A', 'B'], addedAt: '2026-01-02T00:00:00.000Z' })
  assert.deepEqual(Object.keys(mapped[0]).sort(), ['addedAt', 'raceId', 'selectedGroups'])
  assert.deepEqual(mapped[1], { raceId: 'r2' })
  assert.deepEqual(mapped[2], { raceId: 'r3', addedAt: '2026-02-03T04:05:06.000Z' })
  assert.deepEqual(mapped[3], { raceId: 'plain-id' })
  assert.deepEqual(mapped[4], { raceId: null })
  assert.deepEqual(mapped[5], { raceId: undefined })
  assert.deepEqual(toMigrationItems(null), [])
  assert.deepEqual(normalizeSelectedGroups([' A ', 'A', 'B', '', 2]), ['A', 'B'])
})

test('迁移纯函数：四类判定文案、组别/字段格式化与 dry-run/apply 结果归一化', () => {
  assert.deepEqual(MIGRATION_ACTION_LABELS, {
    insert: '新增',
    same: '一致',
    overwrite: '以服务端为准覆盖本地',
    invalid: '无效跳过',
  })
  assert.deepEqual(MIGRATION_ACTION_TONES, { insert: 'g', same: 'b', overwrite: 'a', invalid: 'r' })
  assert.equal(MIGRATION_ACTION_DETAILS.invalid, '记录无效，应用时将跳过。')
  assert.equal(MIGRATION_FIELD_LABELS.selectedGroups, '实际参加组别')
  assert.equal(migrationActionLabel('overwrite'), '以服务端为准覆盖本地')
  assert.equal(migrationActionDetail('invalid'), '记录无效，应用时将跳过。')
  assert.equal(migrationActionTone('invalid'), 'r')
  assert.equal(migrationActionLabel('unknown'), '未知状态')
  assert.equal(migrationActionTone('unknown'), 's')

  assert.equal(formatGroupList(['A', 'B']), 'A、B')
  assert.equal(formatGroupList([' A ', 'A']), 'A')
  assert.equal(formatGroupList([]), '未选择组别')
  assert.equal(formatGroupList(null), '—')
  assert.equal(formatGroupList(undefined), '—')
  assert.equal(formatGroupList('oops'), '未选择组别')
  assert.equal(formatChangedFields(['selectedGroups']), '实际参加组别')
  assert.equal(formatChangedFields(['addedAt', 'updatedAt', 'custom']), '加入时间、更新时间、custom')
  assert.equal(formatChangedFields([]), '—')
  assert.equal(formatChangedFields(null), '—')
  assert.equal(formatChangedFields([null, 3]), '—')

  const dryRun = normalizeDryRunResult({
    items: [
      { raceId: 'a', action: 'insert', authority: null, local: { selectedGroups: ['G1'], addedAt: '2026-01-01T00:00:00.000Z' }, changedFields: [] },
      { raceId: 'b', action: 'overwrite', authority: { selectedGroups: ['S1', 'S1'], addedAt: '2026-01-02T00:00:00.000Z', updatedAt: '2026-01-03T00:00:00.000Z' }, local: { selectedGroups: ['L1'] }, changedFields: ['selectedGroups'] },
      { raceId: 'c', action: 'mystery', authority: null, local: null, changedFields: ['x', 2] },
    ],
    summary: { insert: 1, same: 0, overwrite: 1, invalid: 1 },
  })
  assert.deepEqual(dryRun.summary, { insert: 1, same: 0, overwrite: 1, invalid: 1 })
  assert.equal(dryRun.items[0].key, 'a-0')
  assert.deepEqual(dryRun.items[0].local, { selectedGroups: ['G1'], addedAt: '2026-01-01T00:00:00.000Z' })
  assert.equal(dryRun.items[0].authority, null)
  assert.deepEqual(dryRun.items[1].authority, {
    selectedGroups: ['S1'], addedAt: '2026-01-02T00:00:00.000Z', updatedAt: '2026-01-03T00:00:00.000Z',
  })
  assert.deepEqual(dryRun.items[1].local, { selectedGroups: ['L1'], addedAt: '' })
  assert.deepEqual(dryRun.items[1].changedFields, ['selectedGroups'])
  assert.equal(dryRun.items[2].action, 'invalid')
  assert.deepEqual(dryRun.items[2].changedFields, ['x'])

  const derived = normalizeDryRunResult({
    items: [{ raceId: 'a', action: 'same' }, { raceId: 'b', action: 'invalid' }],
  })
  assert.deepEqual(derived.summary, { insert: 0, same: 1, overwrite: 0, invalid: 1 })
  assert.deepEqual(normalizeDryRunResult(null), {
    items: [],
    summary: { insert: 0, same: 0, overwrite: 0, invalid: 0 },
  })

  const applied = normalizeApplyResult({
    inserted: 1,
    same: 2,
    overwritten: 3,
    skipped: 4,
    failed: [{ raceId: 'a', reason: ' 写入失败，请稍后重试。 ' }, { raceId: 7 }, {}],
  })
  assert.deepEqual(applied, {
    inserted: 1,
    same: 2,
    overwritten: 3,
    skipped: 4,
    failed: [
      { raceId: 'a', reason: '写入失败，请稍后重试。' },
      { raceId: '7', reason: '迁移失败' },
      { raceId: '', reason: '迁移失败' },
    ],
  })
  assert.deepEqual(normalizeApplyResult(null), { inserted: 0, same: 0, overwritten: 0, skipped: 0, failed: [] })

  const previous = normalizeApplyResult({ inserted: 1, same: 1, overwritten: 0, skipped: 2, failed: [{ raceId: 'f', reason: 'x' }] })
  const next = normalizeApplyResult({ inserted: 2, same: 0, overwritten: 1, skipped: 0, failed: [] })
  assert.deepEqual(mergeApplyResult(previous, next), { inserted: 3, same: 1, overwritten: 1, skipped: 2, failed: [] })
  assert.equal(mergeApplyResult(null, next), next)

  assert.equal(canCleanLocalAfterApply(normalizeApplyResult({ inserted: 1, skipped: 0, failed: [] }), true), true)
  assert.equal(canCleanLocalAfterApply(normalizeApplyResult({ inserted: 1, skipped: 0, failed: [] }), false), false)
  assert.equal(canCleanLocalAfterApply(normalizeApplyResult({ inserted: 1, skipped: 1, failed: [] }), true), false)
  assert.equal(canCleanLocalAfterApply(normalizeApplyResult({ inserted: 0, failed: [{ raceId: 'a' }] }), true), false)
  assert.equal(canCleanLocalAfterApply(null, true), false)
})

// ---------- 页面渲染（jsdom + 源码剥离 import 后注入） ----------

function loadDataMigration({ useApp, dryRun, apply }) {
  const icon = () => null
  const Link = ({ to, children, ...rest }) => React.createElement('a', { href: to, ...rest }, children)
  const factory = new Function(
    'React', 'useCallback', 'useEffect', 'useMemo', 'useRef', 'useState',
    'Link', 'IconAlert', 'IconCheck', 'IconDownload', 'IconRefresh', 'useApp',
    'applyMyRaceMigration', 'backupFileName', 'buildMyRacesBackup', 'canCleanLocalAfterApply',
    'clearLocalLegacyRaces', 'dryRunMyRaceMigration', 'formatChangedFields', 'formatGroupList',
    'mergeApplyResult', 'migrationActionDetail', 'migrationActionLabel', 'migrationActionTone',
    'normalizeApplyResult', 'normalizeDryRunResult', 'readLocalLegacyRaces', 'toMigrationItems',
    `${migrationCode}; return DataMigration`,
  )
  return factory(
    React, React.useCallback, React.useEffect, React.useMemo, React.useRef, React.useState,
    Link, icon, icon, icon, icon, useApp,
    apply, backupFileName, buildMyRacesBackup, canCleanLocalAfterApply, clearLocalLegacyRaces,
    dryRun, formatChangedFields, formatGroupList, mergeApplyResult, migrationActionDetail,
    migrationActionLabel, migrationActionTone, normalizeApplyResult, normalizeDryRunResult,
    readLocalLegacyRaces, toMigrationItems,
  )
}

async function setupMigration(t, options = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/#data-migration' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  if (options.localRaw !== undefined) dom.window.localStorage.setItem(MY_RACES_LOCAL_KEY, options.localRaw)
  else if (options.local) dom.window.localStorage.setItem(MY_RACES_LOCAL_KEY, JSON.stringify(options.local))

  const state = {
    calls: { dryRun: [], apply: [], refreshStatus: 0, reload: 0, refreshLocal: 0 },
    backups: [],
    clicked: [],
    migrationStatus: options.migrationStatus ?? null,
    impl: {
      dryRun: options.dryRunImpl || (() => Promise.resolve({ items: [], summary: { insert: 0, same: 0, overwritten: 0, invalid: 0 } })),
      apply: options.applyImpl || (() => Promise.resolve({ inserted: 0, same: 0, overwritten: 0, skipped: 0, failed: [] })),
    },
    setDryRunImpl(fn) { state.impl.dryRun = fn },
    setApplyImpl(fn) { state.impl.apply = fn },
  }

  const originalCreate = URL.createObjectURL
  const originalRevoke = URL.revokeObjectURL
  let createObjectURL = options.createObjectURL || ((blob) => { state.backups.push(blob); return 'blob:racepro-backup' })
  URL.createObjectURL = (blob) => createObjectURL(blob)
  URL.revokeObjectURL = () => {}
  const anchorProto = dom.window.HTMLAnchorElement.prototype
  const originalClick = anchorProto.click
  anchorProto.click = function click() {
    state.clicked.push({ download: this.download, href: this.href })
  }

  const useApp = () => ({
    migrationStatus: state.migrationStatus,
    refreshMigrationStatus: async () => {
      state.calls.refreshStatus += 1
      state.migrationStatus = { migrated: true, migratedAt: '2026-12-30T10:00:00.000Z' }
      return state.migrationStatus
    },
    reloadMyRaces: async () => {
      state.calls.reload += 1
      return { ok: true, items: [], error: '' }
    },
    refreshLocalLegacyRaces: () => {
      state.calls.refreshLocal += 1
      return readLocalLegacyRaces(dom.window.localStorage)
    },
    ...(options.useApp || {}),
  })
  const dryRun = (...args) => {
    state.calls.dryRun.push(args)
    return state.impl.dryRun(...args)
  }
  const apply = (...args) => {
    state.calls.apply.push(args)
    return state.impl.apply(...args)
  }
  const DataMigration = loadDataMigration({ useApp, dryRun, apply })
  const root = createRoot(document.getElementById('root'))
  await act(async () => { root.render(React.createElement(DataMigration)) })

  const flush = async (rounds = 4) => {
    for (let i = 0; i < rounds; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await act(async () => { await Promise.resolve() })
    }
  }
  const button = (text) => [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === text)
  const link = (text) => [...document.querySelectorAll('a')].find((node) => node.textContent.trim() === text)
  const click = async (node) => { await act(async () => { node.click() }) }
  t.after(async () => {
    await act(async () => root.unmount())
    URL.createObjectURL = originalCreate
    URL.revokeObjectURL = originalRevoke
    anchorProto.click = originalClick
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })
  return { dom, state, flush, button, link, click }
}

const FOUR_LOCALS = [
  { raceId: 'r-insert', name: '新增赛事A', selectedGroups: ['G1', 'G2'], addedAt: '2026-01-01' },
  { raceId: 'r-same', name: '一致赛事B', selectedGroups: [], addedAt: '2026-01-02' },
  { raceId: 'r-over', name: '覆盖赛事C', selectedGroups: ['本地组'], addedAt: '2026-01-03' },
  { raceId: 'r-bad', name: '无效赛事D', selectedGroups: ['X'] },
]

const FOUR_DRY_RUN = {
  items: [
    { raceId: 'r-insert', action: 'insert', authority: null, local: { selectedGroups: ['G1', 'G2'], addedAt: '2026-01-01T00:00:00.000Z' }, changedFields: [] },
    { raceId: 'r-same', action: 'same', authority: { selectedGroups: [], addedAt: '2026-01-02T00:00:00.000Z', updatedAt: '2026-01-03T00:00:00.000Z' }, local: { selectedGroups: [], addedAt: '2026-01-02T00:00:00.000Z' }, changedFields: [] },
    { raceId: 'r-over', action: 'overwrite', authority: { selectedGroups: ['服务端组'], addedAt: '2026-01-04T00:00:00.000Z', updatedAt: '2026-01-05T00:00:00.000Z' }, local: { selectedGroups: ['本地组'], addedAt: '2026-01-03T00:00:00.000Z' }, changedFields: ['selectedGroups'] },
    { raceId: 'r-bad', action: 'invalid', authority: null, local: null, changedFields: [] },
  ],
  summary: { insert: 1, same: 1, overwrite: 1, invalid: 1 },
}

async function backupToStep2(ui) {
  await ui.click(ui.button('下载本地 JSON 备份'))
  await ui.click(ui.button('下一步：查看差异预览'))
}

test('迁移页：无本地旧数据时显示空态与返回我的赛事入口', async (t) => {
  const ui = await setupMigration(t)
  assert.equal(document.querySelector('.data-migration'), null)
  assert.match(document.body.textContent, /当前浏览器没有需要迁移的本地记录/)
  assert.match(document.body.textContent, /当前账号的个人赛事直接保存在服务端，不需要迁移/)
  assert.equal(ui.link('查看我的赛事').getAttribute('href'), '/#my-races')
  assert.equal(document.querySelector('.migration-steps'), null)
  assert.equal(document.querySelectorAll('button').length, 0)
  assert.equal(ui.state.calls.dryRun.length, 0)
})

test('迁移页：本地旧数据损坏时按无数据处理，不崩溃', async (t) => {
  const ui = await setupMigration(t, { localRaw: '{broken json' })
  assert.match(document.body.textContent, /当前浏览器没有需要迁移的本地记录/)
  assert.equal(ui.button('下载本地 JSON 备份'), undefined)
  assert.equal(ui.state.calls.dryRun.length, 0)
})

test('迁移页：未下载备份禁用下一步，下载后生成合法文件名/备份 JSON 并可进入差异预览', async (t) => {
  const ui = await setupMigration(t, { local: FOUR_LOCALS })
  assert.match(document.querySelector('.migration-panel').textContent, /检测到当前浏览器有\s*4\s*条本地旧记录/)
  assert.match(document.querySelector('.migration-panel').textContent, /race-assistant-my-races-v1/)
  const current = document.querySelector('.migration-step.current')
  assert.match(current.textContent, /备份与检测/)
  assert.equal(current.getAttribute('aria-current'), 'step')
  const next = ui.button('下一步：查看差异预览')
  assert.equal(next.disabled, true, '未下载备份时禁用下一步')
  assert.match(document.body.textContent, /下载备份文件后才会启用「下一步」/)

  await ui.click(ui.button('下载本地 JSON 备份'))
  assert.equal(ui.state.backups.length, 1)
  assert.equal(ui.state.clicked.length, 1)
  const fileName = ui.state.clicked[0].download
  assert.match(fileName, /^racepro-my-races-backup-\d{8}-\d{6}\.json$/)
  assert.equal(ui.state.clicked[0].href, 'blob:racepro-backup')
  const backupJson = JSON.parse(await ui.state.backups[0].text())
  assert.equal(backupJson.key, MY_RACES_LOCAL_KEY)
  assert.ok(!Number.isNaN(Date.parse(backupJson.exportedAt)))
  assert.equal(backupJson.count, 4)
  assert.deepEqual(backupJson.items, FOUR_LOCALS)
  assert.match(document.querySelector('.migration-backup-done').textContent, new RegExp(`已备份：${fileName}`))
  assert.equal(ui.button('重新下载本地 JSON 备份') !== undefined, true)
  assert.equal(ui.button('下一步：查看差异预览').disabled, false)
  assert.equal(ui.state.calls.dryRun.length, 0, '下载备份本身不触发 dry-run')
})

test('迁移页：备份下载失败时提示错误并保持下一步禁用', async (t) => {
  const ui = await setupMigration(t, {
    local: [{ raceId: 'a', name: '赛事A' }],
    createObjectURL: () => { throw new Error('浏览器阻止了下载') },
  })
  await ui.click(ui.button('下载本地 JSON 备份'))
  const alert = document.querySelector('.field-error[role="alert"]')
  assert.ok(alert)
  assert.match(alert.textContent, /下载备份失败：浏览器阻止了下载；请重试备份后再继续/)
  assert.equal(ui.button('下一步：查看差异预览').disabled, true)
  assert.equal(document.querySelector('.migration-backup-done'), null)
})

test('迁移页 dry-run：加载态、只读差异表四类判定、overwrite 双方组别与无效条目提示不阻塞', async (t) => {
  const dryRunDeferred = deferred()
  const ui = await setupMigration(t, { local: FOUR_LOCALS, dryRunImpl: () => dryRunDeferred.promise })
  await backupToStep2(ui)
  assert.equal(ui.state.calls.dryRun.length, 1)
  assert.deepEqual(ui.state.calls.dryRun[0][0], [
    { raceId: 'r-insert', selectedGroups: ['G1', 'G2'], addedAt: '2026-01-01T00:00:00.000Z' },
    { raceId: 'r-same', selectedGroups: [], addedAt: '2026-01-02T00:00:00.000Z' },
    { raceId: 'r-over', selectedGroups: ['本地组'], addedAt: '2026-01-03T00:00:00.000Z' },
    { raceId: 'r-bad', selectedGroups: ['X'] },
  ])
  const loading = document.querySelector('.migration-panel p[role="status"]')
  assert.ok(loading)
  assert.match(loading.textContent, /正在比对服务端与本地记录（dry-run）…/)
  assert.equal(ui.button('下一步：确认应用').disabled, true, 'dry-run 完成前禁用下一步')
  assert.match(document.querySelector('.migration-step.current').textContent, /差异预览/)
  assert.match(document.querySelectorAll('.migration-step')[0].className, /done/)

  await act(async () => {
    dryRunDeferred.resolve(FOUR_DRY_RUN)
    await Promise.resolve()
  })
  await ui.flush()
  assert.equal(
    [...document.querySelectorAll('.migration-panel p[role="status"]')].some((node) => node.textContent.includes('正在比对服务端与本地记录')),
    false,
  )
  const summary = document.querySelector('.migration-summary')
  assert.match(summary.textContent, /共 4 条：新增 1 条、一致 1 条、以服务端为准覆盖本地 1 条、无效跳过 1 条/)
  const invalidHint = [...document.querySelectorAll('.migration-panel p[role="status"]')].find((node) => node.textContent.includes('无效记录'))
  assert.ok(invalidHint)
  assert.match(invalidHint.textContent, /有 1 条无效记录将被跳过，不影响其余条目继续应用/)
  assert.equal(ui.button('下一步：确认应用').disabled, false, '无效条目不阻塞应用其余条目')
  assert.match(document.body.textContent, /判定为「以服务端为准覆盖本地」的条目会保留服务端当前组别，不采用本地旧值/)

  const rows = [...document.querySelectorAll('.migration-table tbody tr')]
  assert.equal(rows.length, 4)
  assert.equal(rows[0].className.includes('migration-row-insert'), true)
  assert.match(rows[0].textContent, /新增赛事A/)
  assert.match(rows[0].textContent, /r-insert/)
  assert.match(rows[0].querySelector('.pill').textContent, /^新增$/)
  assert.equal(rows[0].querySelector('.pill').className, 'pill g')
  assert.match(rows[0].textContent, /服务端没有该赛事，将新增到当前账号。/)
  let cells = rows[0].querySelectorAll('td')
  assert.equal(cells[1].textContent, '—')
  assert.equal(cells[2].textContent, 'G1、G2')
  assert.equal(cells[3].textContent, '—')

  assert.match(rows[1].querySelector('.pill').textContent, /^一致$/)
  assert.equal(rows[1].querySelector('.pill').className, 'pill b')
  assert.match(rows[1].textContent, /与服务端已有记录一致，无需变更。/)
  cells = rows[1].querySelectorAll('td')
  assert.equal(cells[1].textContent, '—')
  assert.equal(cells[2].textContent, '未选择组别')
  assert.equal(cells[3].textContent, '未选择组别')

  assert.equal(rows[2].className.includes('migration-row-overwrite'), true)
  assert.match(rows[2].querySelector('.pill').textContent, /以服务端为准覆盖本地/)
  assert.equal(rows[2].querySelector('.pill').className, 'pill a')
  assert.match(rows[2].textContent, /以服务端当前值为准，不采用本地旧值。/)
  cells = rows[2].querySelectorAll('td')
  assert.equal(cells[1].textContent, '实际参加组别')
  assert.equal(cells[2].textContent, '本地组')
  assert.equal(cells[3].textContent, '服务端组')

  assert.equal(rows[3].className.includes('migration-row-invalid'), true)
  assert.match(rows[3].querySelector('.pill').textContent, /无效跳过/)
  assert.equal(rows[3].querySelector('.pill').className, 'pill r')
  assert.match(rows[3].textContent, /新增赛事A|无效赛事D/)
  assert.match(rows[3].textContent, /记录无效，应用时将跳过。/)
  cells = rows[3].querySelectorAll('td')
  assert.equal(cells[1].textContent, '—')
  assert.equal(cells[2].textContent, '—')
  assert.equal(cells[3].textContent, '—')
})

test('迁移页 dry-run：失败可重试重新加载；全部无效时禁用确认应用', async (t) => {
  let attempt = 0
  const second = deferred()
  const ui = await setupMigration(t, {
    local: [{ raceId: 'a', name: '赛事A' }],
    dryRunImpl: () => {
      attempt += 1
      if (attempt === 1) return Promise.reject(new Error('比对服务异常'))
      return second.promise
    },
  })
  await backupToStep2(ui)
  await ui.flush()
  let alert = document.querySelector('.my-race-load-error[role="alert"]')
  assert.ok(alert)
  assert.match(alert.textContent, /差异预览失败：比对服务异常/)
  assert.equal(ui.button('下一步：确认应用').disabled, true)
  assert.equal(ui.button('重新加载差异') !== undefined, true)

  await ui.click(ui.button('重新加载差异'))
  assert.equal(ui.state.calls.dryRun.length, 2)
  assert.equal(document.querySelector('.my-race-load-error'), null)
  assert.match(document.querySelector('.migration-panel p[role="status"]').textContent, /正在比对服务端与本地记录/)

  await act(async () => {
    second.resolve({
      items: [{ raceId: 'a', action: 'invalid', authority: null, local: null, changedFields: [] }],
      summary: { insert: 0, same: 0, overwrite: 0, invalid: 1 },
    })
    await Promise.resolve()
  })
  await ui.flush()
  assert.match(document.querySelector('.migration-summary').textContent, /无效跳过 1 条/)
  assert.equal(ui.button('下一步：确认应用').disabled, true)
  assert.match(document.body.textContent, /没有可应用的条目（全部为无效记录）/)
})

test('迁移页应用：默认不勾选清理；部分失败展示原因与重试失败项（只提交失败项并合并计数）', async (t) => {
  const local = [
    { raceId: 'a', name: '赛事A', selectedGroups: ['G1'], addedAt: '2026-01-01' },
    { raceId: 'b', name: '赛事B' },
    { raceId: 'c', name: '赛事C', selectedGroups: [] },
  ]
  const payload = [
    { raceId: 'a', selectedGroups: ['G1'], addedAt: '2026-01-01T00:00:00.000Z' },
    { raceId: 'b' },
    { raceId: 'c', selectedGroups: [] },
  ]
  const firstApply = deferred()
  const ui = await setupMigration(t, {
    local,
    dryRunImpl: () => Promise.resolve({
      items: [
        { raceId: 'a', action: 'insert', authority: null, local: { selectedGroups: ['G1'] }, changedFields: [] },
        { raceId: 'b', action: 'insert', authority: null, local: { selectedGroups: [] }, changedFields: [] },
        { raceId: 'c', action: 'same', authority: { selectedGroups: [], addedAt: '2026-01-02T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z' }, local: { selectedGroups: [] }, changedFields: [] },
      ],
      summary: { insert: 2, same: 1, overwrite: 0, invalid: 0 },
    }),
    applyImpl: () => firstApply.promise,
  })
  await backupToStep2(ui)
  await ui.flush()
  await ui.click(ui.button('下一步：确认应用'))
  assert.match(document.querySelector('.migration-step.current').textContent, /确认应用与收尾/)

  const checkbox = document.querySelector('.migration-clean input[type="checkbox"]')
  assert.ok(checkbox)
  assert.equal(checkbox.checked, false, '清理本地复选框默认不勾选')
  assert.match(document.querySelector('.migration-clean').textContent, /仅全部成功且无跳过条目时才会清理/)

  await act(async () => { ui.button('确认应用').click() })
  assert.equal(ui.state.calls.apply.length, 1)
  assert.deepEqual(ui.state.calls.apply[0][0], payload)
  assert.equal(ui.button('正在应用…').disabled, true)
  assert.match(document.querySelector('.migration-panel p[role="status"]').textContent, /正在应用迁移，请稍候…/)

  await act(async () => {
    firstApply.resolve({
      inserted: 0,
      same: 1,
      overwritten: 0,
      skipped: 0,
      failed: [
        { raceId: 'a', reason: '写入失败，请稍后重试。' },
        { raceId: 'b', reason: '写入失败，请稍后重试。' },
      ],
    })
    await Promise.resolve()
  })
  await ui.flush()
  const failureBanner = document.querySelector('.migration-panel .success-banner.error')
  assert.ok(failureBanner)
  assert.equal(failureBanner.getAttribute('role'), 'alert')
  assert.match(failureBanner.textContent, /部分条目应用失败/)
  assert.match(failureBanner.textContent, /新增 0 条、一致 1 条、以服务端为准覆盖 0 条、跳过 0 条、失败 2 条/)
  const failedBox = document.querySelector('.migration-failed')
  assert.ok(failedBox)
  assert.equal(failedBox.getAttribute('role'), 'alert')
  const failedItems = [...failedBox.querySelectorAll('li')].map((node) => node.textContent)
  assert.equal(failedItems.length, 2)
  assert.match(failedItems[0], /赛事A：写入失败，请稍后重试。/)
  assert.match(failedItems[1], /赛事B：写入失败，请稍后重试。/)
  assert.match(document.querySelector('.migration-clean-result').textContent, /有失败条目，浏览器本地旧数据尚未清理/)
  assert.equal(ui.link('查看我的赛事'), undefined)
  assert.ok(ui.dom.window.localStorage.getItem(MY_RACES_LOCAL_KEY), '失败时保留本地旧数据')
  assert.equal(ui.state.calls.refreshStatus, 0)

  const retryApply = deferred()
  ui.state.setApplyImpl(() => retryApply.promise)
  await act(async () => { ui.button('重试失败项').click() })
  assert.equal(ui.state.calls.apply.length, 2)
  assert.deepEqual(ui.state.calls.apply[1][0], [payload[0], payload[1]], '只提交失败项')
  await act(async () => {
    retryApply.resolve({ inserted: 2, same: 0, overwritten: 0, skipped: 0, failed: [] })
    await Promise.resolve()
  })
  await ui.flush()
  const successBanner = document.querySelector('.migration-panel .success-banner:not(.error)')
  assert.ok(successBanner)
  assert.equal(successBanner.getAttribute('role'), 'status')
  assert.match(successBanner.textContent, /迁移已应用/)
  assert.match(successBanner.textContent, /新增 2 条、一致 1 条、以服务端为准覆盖 0 条、跳过 0 条/)
  assert.equal(document.querySelector('.migration-failed'), null)
  assert.match(document.querySelector('.migration-clean-result').textContent, /浏览器本地旧数据已保留（未勾选清理）/)
  assert.ok(ui.dom.window.localStorage.getItem(MY_RACES_LOCAL_KEY), '未勾选时即使全部成功也保留本地旧数据')
  assert.equal(ui.state.calls.refreshStatus, 1)
  assert.equal(ui.state.calls.reload, 1)
  assert.equal(ui.state.calls.refreshLocal, 0)
  assert.equal(ui.link('查看我的赛事').getAttribute('href'), '/#my-races')
  assert.match(document.querySelector('.migration-panel').textContent, /备份文件：racepro-my-races-backup-/)
})

test('迁移页应用：全部成功且显式勾选清理、无跳过时删除本地旧键并刷新状态', async (t) => {
  const local = [
    { raceId: 'a', name: '赛事A', selectedGroups: ['G1'] },
    { raceId: 'b', name: '赛事B' },
  ]
  const ui = await setupMigration(t, {
    local,
    dryRunImpl: () => Promise.resolve({
      items: [
        { raceId: 'a', action: 'insert', authority: null, local: { selectedGroups: ['G1'] }, changedFields: [] },
        { raceId: 'b', action: 'insert', authority: null, local: { selectedGroups: [] }, changedFields: [] },
      ],
      summary: { insert: 2, same: 0, overwrite: 0, invalid: 0 },
    }),
    applyImpl: () => Promise.resolve({ inserted: 2, same: 0, overwritten: 0, skipped: 0, failed: [] }),
  })
  await backupToStep2(ui)
  await ui.flush()
  await ui.click(ui.button('下一步：确认应用'))
  const checkbox = document.querySelector('.migration-clean input[type="checkbox"]')
  assert.equal(checkbox.checked, false)
  await ui.click(checkbox)
  assert.equal(document.querySelector('.migration-clean input[type="checkbox"]').checked, true)

  await ui.click(ui.button('确认应用'))
  await ui.flush()
  assert.equal(ui.dom.window.localStorage.getItem(MY_RACES_LOCAL_KEY), null, '全部成功且勾选后清理本地旧键')
  assert.match(document.querySelector('.migration-clean-result').textContent, /已清理浏览器本地旧数据（race-assistant-my-races-v1）。/)
  assert.equal(ui.state.calls.refreshStatus, 1)
  assert.equal(ui.state.calls.reload, 1)
  assert.equal(ui.state.calls.refreshLocal, 1)
  assert.equal(ui.link('查看我的赛事').getAttribute('href'), '/#my-races')
  assert.equal(document.querySelector('.migration-failed'), null)
})

test('迁移页应用：勾选清理但存在跳过条目时不删除本地旧键', async (t) => {
  const local = [
    { raceId: 'a', name: '赛事A' },
    { raceId: '', name: '无效赛事B' },
  ]
  const ui = await setupMigration(t, {
    local,
    dryRunImpl: () => Promise.resolve({
      items: [
        { raceId: 'a', action: 'insert', authority: null, local: { selectedGroups: [] }, changedFields: [] },
        { raceId: '', action: 'invalid', authority: null, local: null, changedFields: [] },
      ],
      summary: { insert: 1, same: 0, overwrite: 0, invalid: 1 },
    }),
    applyImpl: () => Promise.resolve({ inserted: 1, same: 0, overwritten: 0, skipped: 1, failed: [] }),
  })
  await backupToStep2(ui)
  await ui.flush()
  await ui.click(ui.button('下一步：确认应用'))
  await ui.click(document.querySelector('.migration-clean input[type="checkbox"]'))
  await ui.click(ui.button('确认应用'))
  await ui.flush()
  assert.ok(ui.dom.window.localStorage.getItem(MY_RACES_LOCAL_KEY), '存在跳过条目时不清理')
  assert.match(document.querySelector('.migration-clean-result').textContent, /存在被跳过的无效记录，浏览器本地旧数据尚未清理/)
  assert.equal(ui.state.calls.refreshLocal, 0)
  assert.equal(ui.state.calls.refreshStatus, 1)
  assert.equal(ui.state.calls.reload, 1)
  assert.equal(ui.link('查看我的赛事').getAttribute('href'), '/#my-races')
})

test('迁移页应用：请求失败提示错误、保留本地旧数据，可再次确认应用', async (t) => {
  const ui = await setupMigration(t, {
    local: [{ raceId: 'a', name: '赛事A' }],
    dryRunImpl: () => Promise.resolve({
      items: [{ raceId: 'a', action: 'insert', authority: null, local: { selectedGroups: [] }, changedFields: [] }],
      summary: { insert: 1, same: 0, overwrite: 0, invalid: 0 },
    }),
    applyImpl: () => Promise.reject(new Error('服务器暂不可用')),
  })
  await backupToStep2(ui)
  await ui.flush()
  await ui.click(ui.button('下一步：确认应用'))
  await ui.click(ui.button('确认应用'))
  await ui.flush()
  const alert = document.querySelector('.migration-panel .success-banner.error[role="alert"]')
  assert.ok(alert)
  assert.match(alert.textContent, /应用失败：服务器暂不可用（本地旧数据未清理，可重试）/)
  assert.ok(ui.dom.window.localStorage.getItem(MY_RACES_LOCAL_KEY))
  assert.equal(ui.state.calls.refreshStatus, 0)
  assert.equal(ui.button('确认应用').disabled, false, '失败后可再次确认应用')

  ui.state.setApplyImpl(() => Promise.resolve({ inserted: 1, same: 0, overwritten: 0, skipped: 0, failed: [] }))
  await ui.click(ui.button('确认应用'))
  await ui.flush()
  assert.equal(document.querySelector('.migration-panel .success-banner.error'), null)
  assert.match(document.querySelector('.migration-panel .success-banner').textContent, /迁移已应用/)
  assert.ok(ui.dom.window.localStorage.getItem(MY_RACES_LOCAL_KEY), '未勾选清理，成功也保留本地旧键')
  assert.equal(ui.state.calls.refreshStatus, 1)
})

test('迁移页：已迁移账号仍可查看本地面板，并展示此前已完成迁移提示', async (t) => {
  const ui = await setupMigration(t, {
    local: [{ raceId: 'a', name: '赛事A' }],
    migrationStatus: { migrated: true, migratedAt: '2026-12-30T10:00:00.000Z' },
  })
  const info = document.querySelector('.success-banner.info[role="status"]')
  assert.ok(info)
  assert.match(info.textContent, /当前账号此前已完成迁移/)
  assert.equal(ui.button('下一步：查看差异预览').disabled, true, '仍需先备份')
  assert.match(document.body.textContent, /当前浏览器有\s*1\s*条本地旧记录/)
})

// ---------- 静态契约：路由、入口、样式与撤回边界 ----------

test('静态契约：data-migration 路由、角色守卫、标题与各入口接线', () => {
  assert.deepEqual(resolveHashRoute('#data-migration'), {
    name: 'data-migration',
    guard: [ROLES.RUNNER, ROLES.ADMIN],
    params: {},
  })
  assert.equal(ROUTES.DATA_MIGRATION, '/#data-migration')
  assert.equal(canAccess(ROUTES.DATA_MIGRATION, ROLES.RUNNER), true)
  assert.equal(canAccess(ROUTES.DATA_MIGRATION, ROLES.ADMIN), true)
  assert.equal(canAccess(ROUTES.DATA_MIGRATION, null), false)

  const app = readSrc('App.jsx')
  assert.match(app, /import DataMigration from '\.\/pages\/DataMigration'/)
  assert.match(app, /case 'data-migration':\s*return <RequireRole role=\{\[ROLES\.RUNNER, ROLES\.ADMIN\]\}><DataMigration \/><\/RequireRole>/)

  const layout = readSrc('components/Layout.jsx')
  assert.match(layout, /case 'data-migration': return '本地数据迁移 · 赛事助手'/)

  const accountMenu = readSrc('components/AccountMenu.jsx')
  assert.match(accountMenu, /migrationStatus\?\.migrated !== true/)
  assert.match(accountMenu, /label: '本地数据迁移'/)
  assert.match(accountMenu, /to: '\/#data-migration'/)
  assert.match(accountMenu, /IconDownload/)

  const profile = readSrc('pages/Profile.jsx')
  assert.match(profile, /profile-migration/)
  assert.match(profile, /本地数据迁移/)
  assert.match(profile, /to="\/#data-migration"/)
  assert.match(profile, /先下载备份/)

  const myRaces = readSrc('pages/MyRaces.jsx')
  assert.match(myRaces, /查看并迁移/)
  assert.match(myRaces, /to="\/#data-migration"/)
  assert.match(myRaces, />稍后<\/button>/)
  assert.match(myRaces, /localLegacyCount/)
  assert.match(myRaces, /MIGRATION_BANNER_DISMISS_KEY/)
  assert.match(myRaces, /sessionStorage/)
  assert.match(myRaces, /myRacesLoading/)
  assert.match(myRaces, /myRacesError/)
  assert.match(myRaces, /重新加载/)
  assert.match(myRaces, /重试移除/)
  assert.match(myRaces, /当前账号下还没有加入任何赛事/)
  assert.match(myRaces, /已填写的成绩记录不会被删除/)
  assert.match(myRaces, /role="alert"/)

  assert.match(migrationSource, /readLocalLegacyRaces/)
  assert.match(migrationSource, /buildMyRacesBackup/)
  assert.match(migrationSource, /dryRunMyRaceMigration/)
  assert.match(migrationSource, /applyMyRaceMigration/)
  assert.match(migrationSource, /clearLocalLegacyRaces/)
  assert.match(migrationSource, /refreshMigrationStatus/)
  assert.match(migrationSource, /canCleanLocalAfterApply/)
  assert.match(migrationSource, /to="\/#my-races"/)
  assert.match(migrationSource, /默认不勾选/)

  const raceDetail = readSrc('pages/RaceDetail.jsx')
  assert.match(raceDetail, /async function handleToggleMyRace/)
  assert.match(raceDetail, /const result = await toggleMyRace\(race\)/)
  assert.match(raceDetail, /setJoinError/)
  assert.match(raceDetail, /aria-busy=\{joinBusy \|\| undefined\}/)
  assert.match(raceDetail, /async function saveGroups/)
  assert.match(raceDetail, /await setMyRaceGroups\(race\.id, nextGroups\)/)
  assert.match(raceDetail, /setGroupError/)
  assert.match(raceDetail, /组别保存失败，未同步，已恢复为上次保存的组别/)
  assert.match(raceDetail, /重试保存组别/)
  assert.match(raceDetail, /role="alert"/)
  // 移出个人赛事必须二次确认，且文案说明成绩/照片/训练不会删除。
  assert.match(raceDetail, /import ConfirmDialog from '\.\.\/components\/ConfirmDialog'/)
  assert.match(raceDetail, /removeConfirmOpen/)
  assert.match(raceDetail, /仅移除个人赛事记录，已填写的成绩记录不会被删除，赛事照片与训练记录也会保留/)
  assert.match(raceDetail, /confirmLabel="确认移除"/)
  assert.match(raceDetail, /onConfirm=\{confirmRemoveMyRace\}/)

  const myRaceDetail = readSrc('pages/MyRaceDetail.jsx')
  assert.match(myRaceDetail, /正在加载我的赛事…/)
  assert.match(myRaceDetail, /我的赛事加载失败/)
  assert.match(myRaceDetail, /myRacesError/)
  assert.match(myRaceDetail, /reloadMyRaces/)
})

test('静态契约：未恢复已撤回的 #results / Results.jsx / 主导航我的成绩入口', () => {
  assert.equal(existsSync(new URL('../src/pages/Results.jsx', import.meta.url)), false)
  assert.equal(existsSync(new URL('../src/data/resultList.js', import.meta.url)), false)
  const app = readSrc('App.jsx')
  const layout = readSrc('components/Layout.jsx')
  const roles = readSrc('data/roles.js')
  const myRaces = readSrc('pages/MyRaces.jsx')
  for (const source of [app, layout, roles, myRaces, migrationSource]) {
    assert.doesNotMatch(source, /#results/)
    assert.doesNotMatch(source, /\bResults\b/)
    assert.doesNotMatch(source, /resultList/)
  }
  assert.doesNotMatch(app, /case 'results'/)
  assert.doesNotMatch(layout, /我的成绩/)
  assert.doesNotMatch(roles, /RESULTS/)
})

test('静态契约：迁移样式覆盖经典与山野日历双主题，且未新增移动端断点', () => {
  const classicMarker = '/* ---------- 阶段 01：个人赛事迁移向导与提示条 ---------- */'
  const themeMarker = '/* 阶段 01：个人赛事迁移向导（山野日历主题） */'
  const classicStart = styles.indexOf(classicMarker)
  const themeStart = theme.indexOf(themeMarker)
  assert.ok(classicStart >= 0, 'styles.css 缺少迁移样式块')
  assert.ok(themeStart >= 0, 'theme.css 缺少迁移主题覆盖块')
  const classicBlock = styles.slice(classicStart)
  const themeBlock = theme.slice(themeStart)
  assert.doesNotMatch(classicBlock, /@media/, '迁移样式不得新增移动端/媒体查询断点')
  assert.doesNotMatch(themeBlock, /@media/)
  for (const cls of [
    '.migration-banner', '.migration-banner-actions', '.migration-steps', '.migration-step.current',
    '.migration-panel', '.migration-actions', '.migration-backup-done', '.migration-table',
    '.migration-row-overwrite', '.migration-row-invalid', '.migration-clean', '.migration-failed',
    '.migration-clean-result',
  ]) assert.ok(classicBlock.includes(cls), `styles.css 迁移块缺少 ${cls}`)
  for (const cls of [
    '.migration-banner', '.migration-step', '.migration-step.current', '.migration-panel',
    '.migration-note', '.migration-table', '.migration-row-overwrite', '.migration-clean',
    '.migration-failed', '.profile-migration',
  ]) assert.ok(themeBlock.includes(`[data-theme="trail"] ${cls}`), `theme.css 缺少 trail 主题覆盖 ${cls}`)
  // 页面与样式中不出现移动端专属断点样式。
  assert.doesNotMatch(migrationSource, /@media/)
})
