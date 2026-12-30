import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fixture } from './fixture.mjs'

const schemaSql = readFileSync(new URL('./editor-review-auto-import.sql', import.meta.url), 'utf8')
const backfillSql = readFileSync(new URL('./editor-review-auto-import-backfill.sql', import.meta.url), 'utf8')

test('editor-review-auto-import.sql only manages the trigger and never rewrites existing rows', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  await database.query(
    `INSERT INTO races(id,name,name_norm,race_type,status,event_date,source_name)
     VALUES('daily-search-1','每日检索测试','每日检索测试','trail','open','2028-05-01','每日赛事检索(补录)')`,
  )
  await database.query(
    "INSERT INTO race_editor(race_id,review_status) VALUES('daily-search-1','unreviewed')",
  )
  await database.query(schemaSql)
  await database.query(schemaSql)
  const existing = (await database.query(
    "SELECT review_status,version FROM race_editor WHERE race_id='daily-search-1'",
  )).rows[0]
  assert.deepEqual(existing, { review_status: 'unreviewed', version: 1 })

  await database.query(
    `INSERT INTO races(id,name,name_norm,race_type,status,event_date,source_name)
     VALUES('daily-search-2','每日检索测试二','每日检索测试二','trail','open','2028-05-02','每日赛事检索(补录)')`,
  )
  await database.query(
    "INSERT INTO race_editor(race_id,review_status) VALUES('daily-search-2','unreviewed')",
  )
  const inserted = (await database.query(
    "SELECT review_status,version FROM race_editor WHERE race_id='daily-search-2'",
  )).rows[0]
  assert.deepEqual(inserted, { review_status: 'auto_fetched', version: 1 })

  await database.query(backfillSql)
  const backfilled = (await database.query(
    "SELECT review_status,version FROM race_editor WHERE race_id='daily-search-1'",
  )).rows[0]
  assert.deepEqual(backfilled, { review_status: 'auto_fetched', version: 2 })
})
