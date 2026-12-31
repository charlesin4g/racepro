import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  MY_RACES_LOCAL_KEY,
  MY_RACES_MIGRATED_KEY,
  applyMyRacesMigration,
  backupLocalMyRaces,
  clearLocalMyRaces,
  diffMyRaces,
  hasLocalMyRaces,
  isMyRacesMigrated,
  markMyRacesMigrated,
  readLocalMyRaces,
  readMyRacesBackup,
} from '../src/data/myRaces.js'
import { resolveHashRoute } from '../src/data/roles.js'

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)) },
    removeItem: (key) => { map.delete(key) },
    get size() { return map.size },
  }
}

test('本地旧数据读取、备份与迁移标记', () => {
  const storage = memoryStorage({
    [MY_RACES_LOCAL_KEY]: JSON.stringify([
      { raceId: 'utmb-2027', name: 'UTMB', selectedGroups: ['100km'] },
      { raceId: '', name: 'bad' },
      null,
    ]),
  })
  assert.deepEqual(readLocalMyRaces(storage).map((item) => item.raceId), ['utmb-2027'])
  assert.equal(hasLocalMyRaces(storage), true)
  assert.equal(hasLocalMyRaces(memoryStorage()), false)
  assert.deepEqual(readLocalMyRaces(memoryStorage({ [MY_RACES_LOCAL_KEY]: 'not json' })), [])

  const backup = backupLocalMyRaces(storage)
  assert.equal(backup.count, 1)
  assert.equal(backup.items[0].raceId, 'utmb-2027')
  assert.match(backup.exportedAt, /^\d{4}-\d{2}-\d{2}T/)
  assert.deepEqual(readMyRacesBackup(storage).items, backup.items)

  assert.equal(isMyRacesMigrated(storage), false)
  markMyRacesMigrated(storage)
  assert.equal(storage.getItem(MY_RACES_MIGRATED_KEY), '1')
  assert.equal(isMyRacesMigrated(storage), true)
  clearLocalMyRaces(storage)
  assert.equal(hasLocalMyRaces(storage), false)
})

test('dry-run 差异判定：新增、一致、以服务端为准覆盖、仅服务端', () => {
  const local = [
    { raceId: 'a', name: 'A', selectedGroups: ['50km'] },
    { raceId: 'b', name: 'B', selectedGroups: ['10km', '全马'] },
    { raceId: 'c', name: 'C', selectedGroups: [] },
  ]
  const server = [
    { raceId: 'b', selectedGroups: ['10km'] },
    { raceId: 'c', selectedGroups: [] },
    { raceId: 'd', selectedGroups: ['半马'] },
  ]
  const { rows, counts } = diffMyRaces(local, server)
  assert.deepEqual(counts, { add: 1, same: 1, keepServer: 1, serverOnly: 1 })
  const byId = Object.fromEntries(rows.map((row) => [row.raceId, row]))
  assert.equal(byId.a.decision, 'add')
  assert.equal(byId.a.decisionLabel, '新增导入')
  assert.equal(byId.b.decision, 'keepServer')
  assert.equal(byId.b.decisionLabel, '以最新为准覆盖本地')
  assert.match(byId.b.detail, /服务端：10km；本地旧值：10km、全马/)
  assert.equal(byId.c.decision, 'same')
  assert.equal(byId.d.decision, 'serverOnly')
  // 空本地
  assert.deepEqual(diffMyRaces([], server).counts, { add: 0, same: 0, keepServer: 0, serverOnly: 3 })
  // 组别顺序不同视为一致（集合比较）
  assert.equal(diffMyRaces([{ raceId: 'x', selectedGroups: ['a', 'b'] }], [{ raceId: 'x', selectedGroups: ['b', 'a'] }]).rows[0].decision, 'same')
})

test('应用迁移：只新增缺失赛事，失败计数且不触碰服务端已有', async () => {
  const calls = []
  const local = [
    { raceId: 'a', selectedGroups: ['50km'] },
    { raceId: 'b', selectedGroups: ['10km'] },
    { raceId: 'c', selectedGroups: ['fail'] },
  ]
  const server = [{ raceId: 'b', selectedGroups: ['10km'] }]
  const result = await applyMyRacesMigration(local, server, {
    create: async (raceId, groups) => {
      calls.push([raceId, groups])
      if (raceId === 'c') throw Error('boom')
    },
  })
  assert.deepEqual(calls, [['a', ['50km']], ['c', ['fail']]])
  assert.equal(result.added, 1)
  assert.equal(result.failed, 1)
  assert.equal(result.results.find((item) => item.raceId === 'c').error, 'boom')
  assert.equal(result.results.find((item) => item.raceId === 'b').decision, 'same')
})

test('迁移向导页面：备份门禁、dry-run 表格、默认不清理、路由与提示条', () => {
  const page = read('pages/DataMigration.jsx')
  const myRaces = read('pages/MyRaces.jsx')
  const app = read('App.jsx')
  const layout = read('components/Layout.jsx')
  assert.match(page, /backupLocalMyRaces\(window\.localStorage\)/)
  assert.match(page, /disabled=\{applying \|\| needsBackup\}/)
  assert.match(page, /needsBackup = localItems\.length > 0 && !backup/)
  assert.match(page, /dry-run 差异预览|差异预览（dry-run）/)
  assert.match(page, /migration-table/)
  assert.match(page, /<caption className="visually-hidden">/)
  assert.match(page, /默认不勾选/)
  assert.match(page, /if \(cleanLocal\) clearLocalMyRaces\(window\.localStorage\)/)
  assert.match(page, /markMyRacesMigrated\(window\.localStorage\)/)
  assert.match(page, /当前浏览器没有需要迁移的本地记录/)
  assert.match(page, /role="alert"/)
  assert.match(page, /role="status"/)
  assert.match(myRaces, /to="\/#data-migration"/)
  assert.match(myRaces, /localMyRacesCount > 0/)
  assert.match(app, /case 'data-migration':\n\s+return <RequireRole role=\{\[ROLES\.RUNNER, ROLES\.ADMIN\]\}><DataMigration \/><\/RequireRole>/)
  assert.match(layout, /case 'data-migration': return '本地数据迁移 · 赛事助手'/)
  assert.equal(resolveHashRoute('#data-migration').name, 'data-migration')
  // 旧 localStorage 键不再被当作账号数据自动使用
  const context = read('context/AppContext.jsx')
  assert.doesNotMatch(context, /loadList\(MY_RACES_KEY\)/)
  assert.doesNotMatch(context, /localStorage\.setItem\(MY_RACES_KEY/)
  assert.match(context, /fetchMyRacesRemote\(\)/)
  assert.match(context, /createMyRaceRemote/)
  assert.match(context, /saveMyRaceGroupsRemote/)
  assert.match(context, /deleteMyRaceRemote/)
  // 样式在双主题生效
  const styles = read('styles.css')
  const theme = read('theme.css')
  assert.match(styles, /\.migration-banner \{/)
  assert.match(styles, /\.migration-table \{/)
  assert.match(theme, /\[data-theme="trail"\] \.migration-panel/)
})
