import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { Client } from 'pg'
import { testConnection } from './postgres.mjs'

export async function fixture(withExamples = false) {
  const schema = 'race_test_' + randomBytes(12).toString('hex')
  const db = new Client(testConnection())
  const migration = direction => readFileSync(new URL('./editor-' + direction + '.sql', import.meta.url), 'utf8')
    .replaceAll('public.', schema + '.')
  await db.connect()
  try {
    await db.query('CREATE SCHEMA ' + schema)
    await db.query('SET search_path TO ' + schema)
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
      CREATE TABLE users(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), username text NOT NULL UNIQUE,
        email text NOT NULL UNIQUE,display_name text NOT NULL,role text,password_hash text NOT NULL)`)
    await db.query(migration('up'))
    await db.query(migration('down'))
    await db.query(migration('up'))
    await db.query(migration('details'))
    await db.query(migration('details')) // upgrade must be repeatable
    await db.query(migration('review-recommendation'))
    await db.query(migration('review-recommendation'))
    await db.query(migration('ai-import'))
    await db.query(migration('ai-import'))
    if (withExamples) {
      const { races } = JSON.parse(readFileSync(new URL('./seed.json', import.meta.url)))
      for (const r of races)
        await db.query(`INSERT INTO races(id,name,name_norm,race_type,status,event_date,location,region,distance)
          VALUES($1,$2,$2,$3,$4,$5,$6,$7,$8)`, [r.id,r.name,r.type,r.status === 'soon' ? 'upcoming' : r.status,r.date,r.location,r.region,r.distance])
    }
  } catch (error) {
    await db.query('ROLLBACK')
    await db.end()
    throw error
  }
  return {
    env: { ...process.env, RACEPRO_TEST_SCHEMA: schema },
    query: sql => db.query(sql),
    async close() {
      try {
        await db.query('DROP SCHEMA ' + schema + ' CASCADE')
      } finally {
        await db.end()
      }
    },
  }
}
