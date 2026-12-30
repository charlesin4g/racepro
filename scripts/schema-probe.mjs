#!/usr/bin/env node
// Read-only database compatibility probe used by scripts/deploy.sh. It runs the
// same schema checks as server startup plus the public/admin read queries used
// by the app, inside a read-only transaction, and captures a public-schema
// metadata snapshot. It never writes to the database.
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { target } from '../backend/postgres.mjs'
import { publicStore } from '../backend/public-store.mjs'
import {
  runSchemaChecks,
  captureSchemaSnapshot,
  formatSchemaChecks,
} from '../backend/schema-checks.mjs'

const root = resolve(import.meta.dirname, '..')
const statusMapUrl = new URL('../backend/status.json', import.meta.url)

export async function probeDatabase(pool, { statusMap, onCheck } = {}) {
  const { rows: [readOnly] } = await pool.query(
    "SELECT current_setting('transaction_read_only') AS read_only",
  )
  if (readOnly?.read_only !== 'on') {
    throw Error('Database schema probe must run inside a read-only transaction.')
  }
  const checks = []
  const record = (result) => {
    checks.push(result)
    onCheck?.(result)
  }
  let schemaChecks
  try {
    schemaChecks = await runSchemaChecks(pool, {
      onResult: (result) => {
        // runSchemaChecks reports failure by throwing; keep only successful
        // checks here and let the catch below attach the failed record.
        if (result.ok) record(result)
      },
    })
  } catch (error) {
    const failed = error.checks?.at(-1)
    if (failed) record(failed)
    throw error
  }
  const store = await publicStore(pool, statusMap, { logSource: false })
  await store.list(false)
  await store.list(true)
  record({ name: 'public_admin_reads', ok: true, detail: 'public/admin list queries succeeded' })
  const schema = await captureSchemaSnapshot(pool)
  return {
    ok: true,
    readOnly: true,
    checks,
    schema,
    summary: formatSchemaChecks(schemaChecks) + '; public/admin reads ok',
  }
}

async function main() {
  const require = createRequire(resolve(root, 'backend/package.json'))
  const { Pool } = require('pg')
  const statusMap = JSON.parse(readFileSync(statusMapUrl, 'utf8'))
  const pool = new Pool({
    ...target(),
    options: '-c default_transaction_read_only=on -c statement_timeout=10000',
  })
  const client = await pool.connect()
  try {
    await client.query('BEGIN TRANSACTION READ ONLY')
    let result
    try {
      result = await probeDatabase(client, { statusMap })
    } finally {
      try { await client.query('ROLLBACK') } catch {}
    }
    console.log(JSON.stringify(result))
  } finally {
    client.release()
    await pool.end()
  }
}

const invokedDirectly = process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
if (invokedDirectly) {
  main().catch((error) => {
    console.error(error.message)
    if (error.checks) console.error(formatSchemaChecks(error.checks))
    process.exitCode = 1
  })
}
