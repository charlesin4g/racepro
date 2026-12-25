import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'
import { assertResultsSchema } from './results-schema.mjs'

test('results schema check: accepts current schema and rejects legacy race_results', async (t) => {
  const database = await fixture()
  t.after(() => database.close())

  await assertResultsSchema(database)

  // 旧线上库存在同名 race_results 表，但列是赛事成绩统计（uuid/year/stats/...）。
  await database.query('DROP TABLE public.race_results')
  await database.query(`
    CREATE TABLE public.race_results (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      race_id text NOT NULL,
      year integer NOT NULL,
      stats jsonb NOT NULL DEFAULT '{}'::jsonb,
      podium jsonb NOT NULL DEFAULT '[]'::jsonb,
      distribution jsonb NOT NULL DEFAULT '[]'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now()
    )`)
  await assert.rejects(
    () => assertResultsSchema(database),
    /Incompatible public\.race_results schema.*user_id.*race_name.*Apply backend\/results-up\.sql/s,
  )

  await database.query('DROP TABLE public.race_results')
  await assert.rejects(
    () => assertResultsSchema(database),
    /Missing public\.race_results table\. Apply backend\/results-up\.sql/,
  )
})
