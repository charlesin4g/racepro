import { Pool } from 'pg'
import { target, testConnection } from './postgres.mjs'
import { publicStore } from './public-store.mjs'
import {
  assertResultsSchema,
  assertPhotosSchema,
  assertProfileSchema,
  assertRolesSchema,
  assertTrainingsSchema,
  assertMyRacesSchema,
  assertAccountsSchema,
  assertReviewsSchema,
  assertGearSchema,
  assertRaceShortIdSchema,
  assertRaceRefreshSchema,
} from './schema-checks.mjs'

export async function openStore(statusMap) {
  // PGlite-backed local tests use a fresh in-memory database per test, so no
  // per-schema isolation is needed. Its socket server ignores startup options,
  // therefore search_path stays public.
  const pglite = process.env.RACEPRO_TEST_PGLITE === '1'
  const schema = process.env.RACEPRO_TEST_SCHEMA
  if (!pglite && schema !== undefined && !/^race_test_[a-f0-9]{24}$/.test(schema))
    throw Error('Invalid test schema')
  const config = pglite || schema
    ? {
        ...testConnection(),
        // 本地 PGlite 套接字在多连接并发下会交错 extended protocol 消息（未命名
        // prepared statement 丢失），测试环境统一单连接串行访问，避免与服务实现无关的假失败。
        ...(pglite ? { max: 1 } : {}),
        options: '-c timezone=UTC -c search_path=' + (pglite ? 'public' : schema),
      }
    : { ...target(), options: '-c timezone=UTC -c search_path=public' }
  const pool = new Pool(config)
  pool.on('error', () => console.error('PostgreSQL connection lost'))
  const reads = await publicStore(pool, statusMap)
  
  const { isolatedStore } = await import('./isolated-store.mjs')
  await assertResultsSchema(pool)
  await assertPhotosSchema(pool)
  await assertProfileSchema(pool)
  await assertRolesSchema(pool)
  await assertTrainingsSchema(pool)
  await assertMyRacesSchema(pool)
  await assertAccountsSchema(pool)
  await assertReviewsSchema(pool)
  await assertGearSchema(pool)
  await assertRaceShortIdSchema(pool)
  await assertRaceRefreshSchema(pool)
  return isolatedStore(pool, reads, Boolean(pglite || schema))
}
