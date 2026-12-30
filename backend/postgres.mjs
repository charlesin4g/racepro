import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import pgpass from 'pgpass'

export function target() {
  let local = {}
  try {
    local = parseEnv(readFileSync(new URL('./.env.local', import.meta.url), 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  function required(key) {
    const value = process.env[key] ?? local[key]
    if (!value?.trim()) throw Error('Missing ' + key)
    return value
  }
  const port = Number(required('RACEPRO_DB_PORT'))
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error('Invalid RACEPRO_DB_PORT')
  const password = process.env.RACEPRO_DB_PASSWORD ?? local.RACEPRO_DB_PASSWORD
  const config = {
    host: required('RACEPRO_DB_HOST'),
    port,
    database: required('RACEPRO_DB_NAME'),
    user: required('RACEPRO_DB_USER'),
    ...(password?.trim() ? { password } : {}),
    connectionTimeoutMillis: 5000,
  }
  if (!config.password) {
    // pg@8 emits a deprecation warning when it falls back to pgpass itself.
    // Resolve the password explicitly through an async function, as pg@9 requires.
    config.password = () => new Promise((resolve, reject) => {
      try {
        pgpass({
          host: config.host,
          port: config.port,
          database: config.database,
          user: config.user,
        }, (value) => resolve(value))
      } catch (error) {
        reject(error)
      }
    })
  }
  return config
}

export function testConnection() {
  if (!process.env.RACEPRO_TEST_PORT)
    throw Error('Set RACEPRO_TEST_PORT for a local racepro_test database')
  return {
    connectionTimeoutMillis: 5000,
    host: '127.0.0.1',
    port: Number(process.env.RACEPRO_TEST_PORT),
    database: 'racepro_test',
    user: 'race_test',
  }
}

export function databaseError(error) {
  if (error.code?.startsWith('28') || /password|SCRAM/i.test(error.message))
    return 'PostgreSQL authentication failed. Check pgpass.conf or PGPASSFILE.'
  return 'PostgreSQL connection or schema check failed: ' + (error.code || 'check configuration')
}
