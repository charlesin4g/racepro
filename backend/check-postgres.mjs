import { Client } from 'pg'

import { target, databaseError } from './postgres.mjs'
const db = new Client({
  ...target(),
  options: '-c default_transaction_read_only=on -c statement_timeout=5000',
})
try {
  await db.connect()
  console.log((await db.query('SHOW server_version')).rows)
  console.table((await db.query(`
    SELECT table_schema, table_name, column_name, data_type, is_nullable
    FROM information_schema.columns
    WHERE table_schema NOT IN ('pg_catalog','information_schema')
    ORDER BY table_schema, table_name, ordinal_position
  `)).rows)
} catch (error) {
  console.error(databaseError(error))
  process.exitCode = 1
} finally {
  await db.end()
}
