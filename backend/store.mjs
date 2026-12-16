import { Pool } from 'pg'
import { target, testConnection } from './postgres.mjs'
import { publicStore } from './public-store.mjs'

export async function openStore(statusMap) {
  const schema = process.env.RACEPRO_TEST_SCHEMA
  if (schema !== undefined && !/^race_test_[a-f0-9]{24}$/.test(schema))
    throw Error('Invalid test schema')
  const config = schema
    ? { ...testConnection(), options: '-c timezone=UTC -c search_path=' + schema }
    : { ...target(), options: '-c timezone=UTC -c search_path=public' }
  const pool = new Pool(config)
  pool.on('error', () => console.error('PostgreSQL connection lost'))
  const reads = await publicStore(pool, statusMap)
  
  const { isolatedStore } = await import('./isolated-store.mjs')
  return isolatedStore(pool, reads, Boolean(schema))
}
