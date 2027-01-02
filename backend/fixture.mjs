import { readFileSync } from 'node:fs'
import { Client } from 'pg'
import { PGlite } from '@electric-sql/pglite'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'

// Local tests run against an in-process PostgreSQL (PGlite) exposed over the
// PostgreSQL wire protocol, so the server child processes can keep using `pg`
// and the production SQL unchanged. Every fixture gets a brand-new database,
// which replaces the per-test schema isolation used with an external server.
export async function fixture(withExamples = false) {
  const engine = await PGlite.create()
  const socket = new PGLiteSocketServer({
    db: engine,
    port: 0,
    host: '127.0.0.1',
    maxConnections: 12,
  })
  await socket.start()
  const db = new Client({
    host: '127.0.0.1',
    port: socket.port,
    database: 'racepro_test',
    user: 'race_test',
    connectionTimeoutMillis: 5000,
  })
  try {
    await db.connect()
    const migration = direction =>
      readFileSync(new URL('./editor-' + direction + '.sql', import.meta.url), 'utf8')
    await db.query(`
      CREATE TYPE race_type AS ENUM ('trail','marathon');
      CREATE TYPE reg_status AS ENUM ('not_started','upcoming','open','full','closed','pending');
      CREATE TABLE races(
        id text PRIMARY KEY,name text NOT NULL,name_norm text NOT NULL,race_type race_type NOT NULL,
        status reg_status,series text,event_date date NOT NULL,date_end date,start_time time,
        distance text,location text,region text,elevation text,description text,deadline timestamptz,
        scale_count integer,scale_text text,subtitle text,deadline_text text,source_name text,
        source_time text,tags text[],created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
      CREATE TABLE race_groups(
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),race_id text NOT NULL REFERENCES races(id) ON DELETE CASCADE,
        code text NOT NULL,name text NOT NULL,distance text,elevation text,status reg_status,
        cutoff text,start_time text,fee text,capacity text,requirements jsonb,sort_order integer,
        UNIQUE(race_id,code),UNIQUE(race_id,name),UNIQUE(id,race_id));
      CREATE TABLE registration_windows(group_id uuid); CREATE TABLE status_history(group_id uuid); CREATE TABLE subscriptions(current_group_id uuid);
      CREATE TABLE ai_import_keys(id boolean PRIMARY KEY DEFAULT true CHECK (id), digest bytea NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE users(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), username text NOT NULL UNIQUE,
        email text NOT NULL UNIQUE,display_name text NOT NULL,role text,password_hash text NOT NULL)`)
    await db.query(migration('up'))
    await db.query(migration('down'))
    await db.query(migration('up'))
    await db.query(migration('details'))
    await db.query(migration('details')) // upgrade must be repeatable
    await db.query(readFileSync(new URL('./profile-up.sql', import.meta.url), 'utf8'))
    await db.query(readFileSync(new URL('./profile-up.sql', import.meta.url), 'utf8'))
    await db.query(readFileSync(new URL('./roles-up.sql', import.meta.url), 'utf8'))
    await db.query(readFileSync(new URL('./roles-up.sql', import.meta.url), 'utf8'))
    await db.query(readFileSync(new URL('./results-up.sql', import.meta.url), 'utf8'))
    await db.query(readFileSync(new URL('./results-up.sql', import.meta.url), 'utf8'))
    await db.query(readFileSync(new URL('./photos-up.sql', import.meta.url), 'utf8'))
    await db.query(readFileSync(new URL('./photos-up.sql', import.meta.url), 'utf8'))
    await db.query(readFileSync(new URL('./trainings-up.sql', import.meta.url), 'utf8'))
    await db.query(readFileSync(new URL('./trainings-up.sql', import.meta.url), 'utf8'))
    await db.query(readFileSync(new URL('./race-my-races-up.sql', import.meta.url), 'utf8'))
    await db.query(readFileSync(new URL('./race-my-races-up.sql', import.meta.url), 'utf8'))
    await db.query(readFileSync(new URL('./accounts-up.sql', import.meta.url), 'utf8'))
    await db.query(readFileSync(new URL('./accounts-up.sql', import.meta.url), 'utf8'))
    await db.query(readFileSync(new URL('./reviews-up.sql', import.meta.url), 'utf8'))
    await db.query(readFileSync(new URL('./reviews-up.sql', import.meta.url), 'utf8'))
    await db.query(readFileSync(new URL('./gear-up.sql', import.meta.url), 'utf8'))
    await db.query(readFileSync(new URL('./gear-up.sql', import.meta.url), 'utf8'))
    await db.query(migration('review-recommendation'))
    await db.query(migration('review-recommendation'))
    await db.query(migration('ai-import'))
    await db.query(migration('ai-import'))
    await db.query(readFileSync(new URL('./race-short-ids-up.sql', import.meta.url), 'utf8'))
    await db.query(readFileSync(new URL('./race-short-ids-up.sql', import.meta.url), 'utf8')) // upgrade must be repeatable
    await db.query(readFileSync(new URL('./race-refresh-up.sql', import.meta.url), 'utf8'))
    await db.query(readFileSync(new URL('./race-refresh-up.sql', import.meta.url), 'utf8')) // upgrade must be repeatable
    if (withExamples) {
      const { races } = JSON.parse(readFileSync(new URL('./seed.json', import.meta.url)))
      for (const r of races)
        await db.query(`INSERT INTO races(id,name,name_norm,race_type,status,event_date,location,region,distance)
          VALUES($1,$2,$2,$3,$4,$5,$6,$7,$8)`, [r.id, r.name, r.type,
          r.status === 'soon' ? 'upcoming' : r.status, r.date, r.location, r.region, r.distance])
    }
  } catch (error) {
    await db.end()
    await socket.stop()
    await engine.close()
    throw error
  }
  return {
    env: {
      ...process.env,
      RACEPRO_TEST_PORT: String(socket.port),
      RACEPRO_TEST_PGLITE: '1',
    },
    query: (sql, params) => db.query(sql, params),
    pool: { connect: () => Promise.resolve({ query: (sql, params) => db.query(sql, params), release: () => {} }) },
    async close() {
      try {
        await db.end()
      } finally {
        try {
          await socket.stop()
        } finally {
          await engine.close()
        }
      }
    },
  }
}
