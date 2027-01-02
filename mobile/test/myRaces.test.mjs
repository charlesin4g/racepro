import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  MY_RACES_API,
  MY_RACES_APPLY_API,
  MY_RACES_BACKUP_KEY,
  MY_RACES_DRY_RUN_API,
  MY_RACES_LOCAL_KEY,
  MY_RACES_MIGRATION_STATUS_API,
  backupFilename,
  backupLocalMyRaces,
  backupMatchesLocal,
  buildMigrationItems,
  clearLocalMyRaces,
  countLocalMyRaces,
  formatChangedFields,
  formatGroups,
  formatTimestamp,
  hasFailedItems,
  isApplyFullySuccessful,
  isBackupReady,
  localSnapshotNames,
  mergeApplyResults,
  migrationActionLabel,
  migrationActionNote,
  migrationItemLabel,
  myRacePath,
  normalizeApplyResult,
  normalizeDryRunResult,
  normalizeGroups,
  normalizeMigrationStatus,
  normalizeServerList,
  readMyRacesBackup,
  readRawLocalItems,
  retryItemsFor,
  sameGroups,
  shouldCleanLocal,
  shouldOfferMigration,
  summarizeDryRunItems,
  toggleGroupSelection,
  validDryRunCount,
} from '../src/myRaces.js'

const readSource = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)) },
    removeItem: (key) => { map.delete(key) },
  }
}

test('常量与本地旧键读取：racepro:my-races:v1 只读，不混入其他形状', () => {
  assert.equal(MY_RACES_LOCAL_KEY, 'racepro:my-races:v1')
  assert.equal(MY_RACES_BACKUP_KEY, 'racepro:my-races-backup-v1')
  assert.equal(MY_RACES_API, 'me/races')
  assert.equal(MY_RACES_MIGRATION_STATUS_API, 'me/races/migration-status')
  assert.equal(MY_RACES_DRY_RUN_API, 'me/races/migrate/dry-run')
  assert.equal(MY_RACES_APPLY_API, 'me/races/migrate/apply')

  const savedRacesSource = readSource('savedRaces.js')
  assert.ok(savedRacesSource.includes(`'${MY_RACES_LOCAL_KEY}'`))
  assert.match(savedRacesSource, /export function refreshSavedRaces/)

  const myRacesSource = readSource('myRaces.js')
  assert.doesNotMatch(myRacesSource, /from 'react'/)
  assert.doesNotMatch(myRacesSource, /from '\.\/api'/)

  const storage = memoryStorage({
    [MY_RACES_LOCAL_KEY]: JSON.stringify([
      { id: 'utmb-2027', name: 'UTMB' },
      null,
      'bad',
      ['array'],
      { name: 'missing id' },
    ]),
  })
  const items = readRawLocalItems(storage)
  assert.equal(items.length, 2)
  assert.equal(countLocalMyRaces(storage), 2)
  assert.deepEqual(readRawLocalItems(memoryStorage({ [MY_RACES_LOCAL_KEY]: 'not json' })), [])
  assert.deepEqual(readRawLocalItems(memoryStorage({ [MY_RACES_LOCAL_KEY]: '{"id":"x"}' })), [])
  assert.deepEqual(readRawLocalItems(memoryStorage()), [])
})

test('迁移映射：id → raceId，groups 缓存不迁入，已有 selectedGroups/addedAt 才带出', () => {
  const raw = [
    {
      id: 'utmb-2027',
      name: 'UTMB',
      groups: [{ code: '100k', name: '100km' }],
      type: 'trail',
      date: '2027-08-27',
    },
    {
      id: 'x',
      name: 'X 赛事',
      selectedGroups: [' 50km ', '50km', '', 3],
      addedAt: '2026-01-02T03:04:05.000Z',
    },
    { name: 'missing id' },
    { id: 123 },
  ]
  const items = buildMigrationItems(raw)
  assert.deepEqual(items, [
    { raceId: 'utmb-2027', selectedGroups: [] },
    { raceId: 'x', selectedGroups: ['50km'], addedAt: '2026-01-02T03:04:05.000Z' },
    { raceId: '', selectedGroups: [] },
    { raceId: '', selectedGroups: [] },
  ])
  assert.equal('groups' in items[0], false)
  assert.equal('name' in items[0], false)
  assert.deepEqual(localSnapshotNames(raw), { 'utmb-2027': 'UTMB', x: 'X 赛事' })
})

test('备份：含导出时间，写入本机备份键；本地变化后原备份失效', () => {
  const raw = [
    { id: 'a', name: 'A', groups: [{ name: '10km' }] },
    { id: 'b', name: 'B' },
  ]
  const storage = memoryStorage({ [MY_RACES_LOCAL_KEY]: JSON.stringify(raw) })
  const now = new Date('2026-12-31T04:05:06.000Z')
  const backup = backupLocalMyRaces(storage, now)
  assert.equal(backup.exportedAt, '2026-12-31T04:05:06.000Z')
  assert.equal(backup.source, MY_RACES_LOCAL_KEY)
  assert.equal(backup.count, 2)
  assert.deepEqual(backup.items, raw)
  assert.equal(backupFilename(backup), 'racepro-mobile-my-races-backup-2026-12-31.json')

  const stored = readMyRacesBackup(storage)
  assert.equal(stored.exportedAt, backup.exportedAt)
  assert.deepEqual(stored.items, raw)
  assert.equal(isBackupReady(storage), true)

  // 本地新增后，旧备份不再覆盖当前本地数据，必须重新备份。
  const changed = [...raw, { id: 'c', name: 'C' }]
  assert.equal(backupMatchesLocal(backup, changed), false)
  assert.equal(isBackupReady(storage, changed), false)

  // 没有备份时不就绪。
  assert.equal(isBackupReady(memoryStorage({ [MY_RACES_LOCAL_KEY]: JSON.stringify(raw) })), false)

  clearLocalMyRaces(storage)
  assert.equal(storage.getItem(MY_RACES_LOCAL_KEY), null)
  assert.equal(countLocalMyRaces(storage), 0)
})

test('组别勾选与比较：去空白、去重、保序', () => {
  assert.deepEqual(normalizeGroups([' 50km ', '50km', '', null, '100km']), ['50km', '100km'])
  assert.deepEqual(normalizeGroups('nope'), [])
  assert.deepEqual(toggleGroupSelection(['50km'], '100km', true), ['50km', '100km'])
  assert.deepEqual(toggleGroupSelection(['50km', '100km'], '50km', false), ['100km'])
  assert.deepEqual(toggleGroupSelection(['50km'], '50km', true), ['50km'])
  assert.deepEqual(toggleGroupSelection(['50km'], '100km'), ['50km', '100km'])
  assert.equal(sameGroups(['a', 'b'], ['b', 'a']), true)
  assert.equal(sameGroups(['a'], ['a', 'b']), false)
})

test('dry-run 归一化与展示文案：新增 / 一致 / 以服务端为准覆盖本地 / 无效跳过', () => {
  const dry = normalizeDryRunResult({
    items: [
      { raceId: 'a', action: 'insert', authority: null, local: { selectedGroups: [] }, changedFields: ['selectedGroups'] },
      {
        raceId: 'b',
        action: 'same',
        authority: { selectedGroups: ['10km'], addedAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' },
        local: { selectedGroups: ['10km'] },
        changedFields: [],
      },
      {
        raceId: 'c',
        action: 'overwrite',
        authority: { selectedGroups: ['10km'], addedAt: '2026-01-01T00:00:00.000Z' },
        local: { selectedGroups: ['10km', '全马'] },
        changedFields: ['selectedGroups'],
      },
      { raceId: '', action: 'invalid', authority: null, local: null, changedFields: [] },
      { raceId: 'weird', action: 'something-else' },
    ],
  })
  assert.deepEqual(dry.summary, { insert: 1, same: 1, overwrite: 1, invalid: 2 })
  assert.equal(dry.items[4].action, 'invalid')
  assert.equal(dry.items[3].local, null)
  assert.equal(dry.items[1].authority.selectedGroups[0], '10km')
  assert.equal(validDryRunCount(dry.summary), 3)

  assert.equal(migrationActionLabel('insert'), '新增')
  assert.equal(migrationActionLabel('same'), '一致')
  assert.equal(migrationActionLabel('overwrite'), '以服务端为准覆盖本地')
  assert.equal(migrationActionLabel('invalid'), '无效跳过')
  assert.match(migrationActionNote('overwrite'), /以服务端为准/)
  assert.match(migrationActionNote('invalid'), /跳过/)

  assert.equal(formatGroups(['A', 'B']), 'A、B')
  assert.equal(formatGroups([]), '未选择组别')
  assert.equal(formatGroups(null), '未选择组别')
  assert.equal(formatChangedFields(['selectedGroups', 'addedAt']), '实际参加组别、加入时间')
  assert.equal(formatChangedFields([]), '—')
  assert.equal(migrationItemLabel({ raceId: 'a' }, { a: '赛事 A' }), '赛事 A')
  assert.equal(migrationItemLabel({ raceId: 'a' }, {}), 'a')
  assert.equal(migrationItemLabel({ raceId: '' }, {}), '（空赛事 ID）')
  assert.match(formatTimestamp('2026-12-31T04:05:06.000Z'), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
  assert.equal(formatTimestamp(''), '')
  assert.equal(formatTimestamp('not-a-date'), 'not-a-date')

  assert.deepEqual(
    summarizeDryRunItems([{ action: 'insert' }, { action: 'same' }, { action: 'insert' }]),
    { insert: 2, same: 1, overwrite: 0, invalid: 0 },
  )
  const withSummary = normalizeDryRunResult({
    items: [],
    summary: { insert: 2, same: 0, overwrite: 1, invalid: 0 },
  })
  assert.deepEqual(withSummary.summary, { insert: 2, same: 0, overwrite: 1, invalid: 0 })
})

test('apply 结果、失败重试合并与清理条件：全部成功且显式勾选才清理', () => {
  const ok = normalizeApplyResult({ inserted: 2, same: 1, overwritten: 1, skipped: 0, failed: [] })
  assert.equal(isApplyFullySuccessful(ok), true)
  assert.equal(shouldCleanLocal({ cleanLocal: false, result: ok }), false)
  assert.equal(shouldCleanLocal({ cleanLocal: true, result: ok }), true)

  const withSkip = normalizeApplyResult({ inserted: 1, same: 0, overwritten: 0, skipped: 1, failed: [] })
  assert.equal(isApplyFullySuccessful(withSkip), false)
  assert.equal(shouldCleanLocal({ cleanLocal: true, result: withSkip }), false)

  const withFail = normalizeApplyResult({
    inserted: 1,
    same: 0,
    overwritten: 0,
    skipped: 0,
    failed: [{ raceId: 'b', reason: '服务异常' }],
  })
  assert.equal(isApplyFullySuccessful(withFail), false)
  assert.equal(shouldCleanLocal({ cleanLocal: true, result: withFail }), false)
  assert.equal(isApplyFullySuccessful(normalizeApplyResult({})), false)
  assert.equal(shouldCleanLocal({ cleanLocal: true, result: null }), false)

  const first = normalizeApplyResult({
    inserted: 1,
    same: 0,
    overwritten: 0,
    skipped: 0,
    failed: [{ raceId: 'b', reason: 'x' }, { raceId: 'c', reason: 'y' }],
  })
  const retry = normalizeApplyResult({
    inserted: 1,
    same: 1,
    overwritten: 0,
    skipped: 0,
    failed: [{ raceId: 'c', reason: 'z' }],
  })
  const merged = mergeApplyResults(first, retry)
  assert.equal(merged.inserted, 2)
  assert.equal(merged.same, 1)
  assert.deepEqual(merged.failed, [{ raceId: 'c', reason: 'z' }])
  assert.equal(hasFailedItems(merged), true)
  assert.equal(shouldCleanLocal({ cleanLocal: true, result: merged }), false)

  const items = [{ raceId: 'a' }, { raceId: 'b' }, { raceId: 'c' }]
  assert.deepEqual(retryItemsFor(items, first).map((item) => item.raceId), ['b', 'c'])

  const retryAll = normalizeApplyResult({ inserted: 1, same: 1, overwritten: 0, skipped: 0, failed: [] })
  const mergedOk = mergeApplyResults(first, retryAll)
  assert.equal(hasFailedItems(mergedOk), false)
  assert.equal(isApplyFullySuccessful(mergedOk), true)
  assert.equal(shouldCleanLocal({ cleanLocal: true, result: mergedOk }), true)
})

test('服务端记录归一化、路径编码与迁移提示条件', () => {
  assert.deepEqual(
    normalizeServerList([
      { raceId: 'a', selectedGroups: [' x ', 'x'], addedAt: 't', updatedAt: 'u' },
      { raceId: '' },
      null,
    ]),
    [{ raceId: 'a', addedAt: 't', selectedGroups: ['x'], updatedAt: 'u' }],
  )
  assert.deepEqual(normalizeMigrationStatus({ migrated: true, migratedAt: 't' }), {
    migrated: true,
    migratedAt: 't',
  })
  assert.deepEqual(normalizeMigrationStatus(null), { migrated: false, migratedAt: null })
  assert.equal(myRacePath('a/b c'), 'me/races/a%2Fb%20c')
  assert.equal(shouldOfferMigration({ migrated: false, localCount: 2 }), true)
  assert.equal(shouldOfferMigration({ migrated: undefined, localCount: 2 }), true)
  assert.equal(shouldOfferMigration({ migrated: true, localCount: 2 }), false)
  assert.equal(shouldOfferMigration({ migrated: undefined, localCount: 0 }), false)
})

test('服务端数据层：仅使用 /me/races 契约、编码 raceId、失败回滚且不写回本地旧键', () => {
  const store = readSource('myRacesStore.js')
  assert.match(store, /request\(MY_RACES_API, \{ method: 'POST', data: \{ raceId, selectedGroups \} \}\)/)
  assert.match(store, /request\(myRacePath\(raceId\), \{ method: 'PUT', data: \{ selectedGroups \} \}\)/)
  assert.match(store, /request\(myRacePath\(raceId\), \{ method: 'DELETE' \}\)/)
  assert.match(store, /request\(MY_RACES_DRY_RUN_API, \{ method: 'POST', data: \{ items \} \}\)/)
  assert.match(store, /request\(MY_RACES_APPLY_API, \{ method: 'POST', data: \{ items \} \}\)/)
  assert.match(store, /request\('races\/' \+ encodeURIComponent\(raceId\)\)/)
  assert.match(store, /ensureRaceDetail/)
  assert.match(store, /赛事信息暂时无法加载/)
  assert.match(store, /保存组别失败，未同步/)
  assert.match(store, /加入我的赛事失败|operationError\('加入我的赛事'/)
  assert.match(store, /移除我的赛事失败|operationError\('移除我的赛事'/)
  assert.match(store, /status === 401/)
  assert.match(store, /notice: makeNotice\('error'/)
  assert.match(store, /items\.filter\(\(item\) => item\.raceId !== raceId\)/)
  assert.match(store, /selectedGroups: previous/)
  assert.doesNotMatch(store, /localStorage\.setItem/)

  const myRaces = readSource('myRaces.js')
  assert.match(myRaces, /export const MY_RACES_API = 'me\/races'/)
  assert.match(myRaces, /export const MY_RACES_MIGRATION_STATUS_API = 'me\/races\/migration-status'/)
  assert.match(myRaces, /export const MY_RACES_DRY_RUN_API = 'me\/races\/migrate\/dry-run'/)
  assert.match(myRaces, /export const MY_RACES_APPLY_API = 'me\/races\/migrate\/apply'/)
  assert.match(myRaces, /encodeURIComponent\(String\(raceId\)\)/)

  const api = readSource('api.jsx')
  assert.match(api, /error\.status = status/)
  assert.match(api, /isRaceListPath\(path\)/)
  assert.doesNotMatch(api, /if \(Array\.isArray\(value\)\) value = \{ races: value, hasMore: false \}/)
})

test('页面与入口：未登录未同步、登录后服务端读写、组别勾选、移出确认', () => {
  const myRacesPage = readSource('pages/MobileMyRaces.jsx')
  assert.match(myRacesPage, /未同步/)
  assert.match(myRacesPage, /已同步/)
  assert.match(myRacesPage, /本地收藏仅保存在这台设备，未同步到账号/)
  assert.match(myRacesPage, /role="status"/)
  assert.match(myRacesPage, /role="alert"/)
  assert.match(myRacesPage, /重新加载/)
  assert.match(myRacesPage, /去发现赛事/)
  assert.match(myRacesPage, /MobileMyRaceCard/)
  assert.match(myRacesPage, /shouldOfferMigration/)
  assert.match(myRacesPage, /去迁移/)
  assert.match(myRacesPage, /成绩记录、赛事照片与训练记录都会保留/)
  assert.match(myRacesPage, /toggleMyRaceGroup/)
  assert.match(myRacesPage, /removeMyRace/)
  assert.match(myRacesPage, /reloadMyRaces/)
  assert.match(myRacesPage, /MobileBottomBar/)

  const myRaceCard = readSource('components/MobileMyRaceCard.jsx')
  assert.match(myRaceCard, /onToggleGroup/)
  assert.match(myRaceCard, /移除我的赛事/)
  assert.match(myRaceCard, /信息待恢复/)
  assert.match(myRaceCard, /重新加载赛事信息/)

  const raceCard = readSource('components/MobileRaceCard.jsx')
  assert.match(raceCard, /useMobileAuth/)
  assert.match(raceCard, /addMyRace/)
  assert.match(raceCard, /removeMyRace/)
  assert.match(raceCard, /toggleSavedRace/)
  assert.match(raceCard, /成绩记录、赛事照片与训练记录都会保留/)
  assert.match(raceCard, /未同步/)
  assert.match(raceCard, /MobileConfirmDialog/)

  const detail = readSource('pages/MobileRaceDetail.jsx')
  assert.match(detail, /useMobileAuth/)
  assert.match(detail, /addMyRace/)
  assert.match(detail, /removeMyRace/)
  assert.match(detail, /toggleMyRaceGroup/)
  assert.match(detail, /toggleSavedRace/)
  assert.match(detail, /成绩记录、赛事照片与训练记录都会保留/)
  assert.match(detail, /MobileConfirmDialog/)
  assert.match(detail, /加入「我的赛事」后可勾选实际参加的组别/)
  assert.match(detail, /当前浏览不会记录参加组别/)
  assert.match(detail, /rememberRaceDetail/)

  const groupRow = readSource('components/MobileGroupRow.jsx')
  assert.match(groupRow, /type="checkbox"/)
  assert.match(groupRow, /实际参加：/)

  const layout = readSource('components/MobileLayout.jsx')
  assert.match(layout, /syncSession\(username\)/)
  assert.match(layout, /MobileSyncNotice/)
  const syncNotice = readSource('components/MobileSyncNotice.jsx')
  assert.match(syncNotice, /role=\{isError \? 'alert' : 'status'\}/)
})

test('迁移页：备份门禁、dry-run 展示、默认不清理、显式勾选且全部成功才清理', () => {
  const page = readSource('pages/MobileDataMigration.jsx')
  assert.match(page, /backupLocalMyRaces\(window\.localStorage\)/)
  assert.match(page, /backupFilename\(created\)/)
  assert.match(page, /backupReady/)
  assert.match(page, /disabled=\{!canApply\}/)
  assert.match(page, /canApply = Boolean\(dryRun\)/)
  assert.match(page, /runMigrationDryRun\(migrationItems\)/)
  assert.match(page, /runMigrationApply\(itemsToSend\)/)
  assert.match(page, /normalizeDryRunResult/)
  assert.match(page, /migrationActionLabel\(action\)/)
  assert.match(page, /变化字段：/)
  assert.match(page, /无.*效.*跳过|无效跳过/)
  assert.match(page, /重试失败项/)
  assert.match(page, /查看我的赛事/)
  assert.match(page, /shouldCleanLocal\(\{ cleanLocal, result: merged \}\)/)
  assert.match(page, /clearLocalMyRaces\(window\.localStorage\)/)
  assert.match(page, /refreshSavedRaces\(\)/)
  assert.match(page, /reloadMigrationStatus\(\)/)
  assert.match(page, /reloadMyRaces\(\)/)
  assert.match(page, /role="alert"/)
  assert.match(page, /role="status"/)
  assert.match(page, /请先登录/)
  assert.match(page, /这台设备上没有需要迁移的本地旧记录/)
  assert.match(page, /默认不勾选/)
  assert.match(page, /<input\s+type="checkbox"[\s\S]*?checked=\{cleaned \|\| cleanLocal\}/)
  assert.doesNotMatch(page, /cleanLocal.*useState\(true\)/)

  const menu = readSource('components/MobileAccountMenu.jsx')
  assert.match(menu, /本地数据迁移/)
  assert.match(menu, /DATA_MIGRATION_ROUTE/)
  assert.match(menu, /showMigrationEntry = isLoggedIn && migrationStatus\?\.migrated !== true/)

  const app = readSource('App.jsx')
  assert.match(app, /path="\/my-races"/)
  assert.match(app, /path="\/data-migration"/)
  assert.match(app, /MobileDataMigration/)
  assert.doesNotMatch(app, /RunnerOnly/)

  // 底部导航 4 项（新增「训练」tab），不加入迁移入口。
  const bottomBar = readSource('components/MobileBottomBar.jsx')
  assert.equal((bottomBar.match(/\{ value: '/g) || []).length, 4)
  assert.match(bottomBar, /label: '训练'/)
  assert.match(bottomBar, /label: '我的赛事'/)
  assert.doesNotMatch(bottomBar, /迁移|data-migration/)

  const css = readSource('mobile.css')
  for (const klass of [
    '.mobile-sync-notice',
    '.mobile-sync-badge',
    '.mobile-confirm-dialog',
    '.mobile-migration-row',
    '.mobile-migration-badge',
    '.mobile-group-check',
    '.mobile-btn.is-primary',
    '.mobile-myrace-card',
  ]) {
    assert.ok(css.includes(klass), `mobile.css 缺少 ${klass}`)
  }
})
