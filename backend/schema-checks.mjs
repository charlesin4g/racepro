// Shared read-only schema validation and snapshot helpers.
// Used by server startup (strict, before serving requests) and by the deploy
// probe (inside a read-only transaction) so both check the same expectations.
import { createHash } from 'node:crypto'

const RESULTS_REQUIRED_COLUMNS = [
  'user_id',
  'race_id',
  'race_name',
  'event_date',
  'group_name',
  'bib_no',
  'finish_time',
  'gun_time',
  'net_time',
  'race_type',
  'standard_group',
  'net_distance_km',
  'elevation_gain_m',
  'elevation_loss_m',
  'track_key',
  'track_name',
  'itra_score',
  'rank_overall',
  'rank_gender',
  'rank_group',
  'rank_overall_gun',
  'rank_overall_net',
  'rank_gender_gun',
  'rank_gender_net',
  'total_overall',
  'total_gender',
  'total_group',
  'status',
  'notes',
  'source',
  'source_note',
  'source_url',
  'verified',
  'created_at',
  'updated_at',
]

const PHOTOS_REQUIRED_TYPES = {
  id: 'uuid',
  user_id: 'uuid',
  race_id: 'text',
  object_key: 'text',
  content_type: 'text',
  byte_size: 'integer',
  created_at: 'timestamp with time zone',
}

const PROFILE_REQUIRED_TYPES = {
  user_id: 'uuid',
  nickname: 'text',
  avatar: 'text',
  real_name: 'text',
  phone: 'text',
  gender: 'text',
  age: 'smallint',
  height: 'smallint',
  id_card: 'text',
  address: 'text',
  emergency_contact_name: 'text',
  emergency_contact_phone: 'text',
  itra_id: 'text',
  itra_index: 'smallint',
  itra_performance_score: 'numeric',
  updated_at: 'timestamp with time zone',
}

// Legacy production accounts store username/email as citext; the shared
// lower(username) unique index keeps case-insensitive uniqueness for both
// citext and text columns, so both udt types are compatible.
const USERS_REQUIRED_UDT_TYPES = {
  id: 'uuid',
  username: ['text', 'citext'],
  email: ['text', 'citext'],
  display_name: 'text',
  role: 'text',
  password_hash: 'text',
}

async function fetchColumns(pool, table) {
  const { rows } = await pool.query(`
    SELECT column_name, data_type, udt_name
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = $1`, [table])
  return rows
}

function columnTypes(rows, field = 'data_type') {
  return Object.fromEntries(rows.map((row) => [row.column_name, row[field]]))
}

function describeTypeMismatches(rows, required, field = 'data_type') {
  const types = columnTypes(rows, field)
  return {
    types,
    missing: Object.keys(required).filter((column) => !Object.hasOwn(types, column)),
    incompatible: Object.entries(required)
      .filter(([column, type]) => {
        if (!Object.hasOwn(types, column)) return false
        const allowed = Array.isArray(type) ? type : [type]
        return !allowed.includes(types[column])
      })
      .map(([column]) => column + '=' + types[column]),
  }
}

// 个人成绩表（public.race_results）的结构核对：线上旧库存在同名表但列完全不同，
// results-up.sql 的 CREATE TABLE IF NOT EXISTS 会静默跳过，导致 /api/v1/results
// 持续 500 且健康检查仍显示 healthy。启动和部署探测都先核对关键列。
export async function assertResultsSchema(pool) {
  const rows = await fetchColumns(pool, 'race_results')
  const types = columnTypes(rows)
  if (!rows.length) {
    throw Error('Missing public.race_results table. Apply backend/results-up.sql to the target database.')
  }
  const missing = RESULTS_REQUIRED_COLUMNS.filter((column) => !Object.hasOwn(types, column))
  const invalidRankTypes = ['rank_overall_gun', 'rank_overall_net', 'rank_gender_gun', 'rank_gender_net', 'total_overall', 'total_gender', 'total_group'].filter((column) => types[column] && types[column] !== 'integer')
  const invalidSourceTypes = [
    ['source_url', 'text'],
    ['verified', 'boolean'],
  ].filter(([column, expected]) => Object.hasOwn(types, column) && types[column] !== expected)
    .map(([column]) => column + '=' + types[column])
  if (missing.length || invalidRankTypes.length || invalidSourceTypes.length || types.id !== 'bigint') {
    throw Error(
      'Incompatible public.race_results schema (missing columns: ' +
      (missing.length ? missing.join(', ') : 'none') + '; id type: ' + (types.id || 'missing') + '; invalid rank types: ' + (invalidRankTypes.join(', ') || 'none') +
      '; incompatible source columns: ' + (invalidSourceTypes.join(', ') || 'none') + '). ' +
      'Apply backend/results-up.sql after resolving the legacy race_results table.',
    )
  }
  const { rows: constraints } = await pool.query(`
    SELECT conname, pg_get_constraintdef(oid) AS definition
    FROM pg_constraint
    WHERE conrelid = 'public.race_results'::regclass AND contype = 'c'`)
  const hasSourceCheck = constraints.some((row) => row.conname === 'race_results_source_check' &&
    /'manual'/.test(row.definition) && /'ai_import'/.test(row.definition) && /'web_import'/.test(row.definition))
  const hasSourceUrlCheck = constraints.some((row) => row.conname === 'race_results_source_url_check')
  if (!hasSourceCheck || !hasSourceUrlCheck) {
    throw Error(
      'Incompatible public.race_results schema (missing source/source_url CHECK constraints: ' +
      [!hasSourceCheck ? 'race_results_source_check' : '', !hasSourceUrlCheck ? 'race_results_source_url_check' : ''].filter(Boolean).join(', ') + '). ' +
      'Apply backend/results-up.sql to the target database.',
    )
  }
  const { rows: indexes } = await pool.query(`
    SELECT indexname
    FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'race_results'
      AND indexname = 'race_results_user_race_unique_idx'`)
  if (!indexes.length) {
    throw Error('Missing public.race_results_user_race_unique_idx index. Apply backend/results-up.sql to the target database.')
  }
  return {
    table: 'public.race_results',
    columns: rows.length,
    requiredColumns: RESULTS_REQUIRED_COLUMNS.length + 1,
    indexes: ['race_results_user_race_unique_idx'],
  }
}

export async function assertPhotosSchema(pool) {
  const rows = await fetchColumns(pool, 'race_photos')
  if (!rows.length) {
    throw Error('Missing public.race_photos table. Apply backend/photos-up.sql to the target database.')
  }
  const { missing, incompatible } = describeTypeMismatches(rows, PHOTOS_REQUIRED_TYPES)
  if (missing.length || incompatible.length) {
    throw Error('Incompatible public.race_photos schema (missing columns: ' +
      (missing.length ? missing.join(', ') : 'none') + '; incompatible types: ' +
      (incompatible.length ? incompatible.join(', ') : 'none') + '). ' +
      'Apply backend/photos-up.sql after resolving the existing race_photos table.')
  }
  return {
    table: 'public.race_photos',
    columns: rows.length,
    requiredColumns: Object.keys(PHOTOS_REQUIRED_TYPES).length,
  }
}

const TRAININGS_REQUIRED_TYPES = {
  id: 'bigint',
  user_id: 'uuid',
  training_date: 'date',
  training_type: 'text',
  distance_km: 'numeric',
  duration_min: 'integer',
  elevation_gain_m: 'integer',
  rpe: 'integer',
  notes: 'text',
  created_at: 'timestamp with time zone',
  updated_at: 'timestamp with time zone',
}

export async function assertTrainingsSchema(pool) {
  const rows = await fetchColumns(pool, 'race_trainings')
  if (!rows.length) {
    throw Error('Missing public.race_trainings table. Apply backend/trainings-up.sql to the target database.')
  }
  const { missing, incompatible } = describeTypeMismatches(rows, TRAININGS_REQUIRED_TYPES)
  if (missing.length || incompatible.length) {
    throw Error('Incompatible public.race_trainings schema (missing columns: ' +
      (missing.length ? missing.join(', ') : 'none') + '; incompatible types: ' +
      (incompatible.length ? incompatible.join(', ') : 'none') + '). ' +
      'Apply backend/trainings-up.sql after resolving the existing race_trainings table.')
  }
  return {
    table: 'public.race_trainings',
    columns: rows.length,
    requiredColumns: Object.keys(TRAININGS_REQUIRED_TYPES).length,
  }
}

const MY_RACES_REQUIRED_TYPES = {
  id: 'bigint',
  user_id: 'uuid',
  race_id: 'text',
  selected_groups: 'jsonb',
  added_at: 'timestamp with time zone',
  updated_at: 'timestamp with time zone',
}

const MY_RACES_MIGRATION_REQUIRED_TYPES = {
  user_id: 'uuid',
  migrated_at: 'timestamp with time zone',
}

// 个人赛事表（public.race_my_races）与迁移完成标记表（public.race_user_migrations）：
// 生产库可能已存在同名空表，迁移 SQL 只用 IF NOT EXISTS 补齐；这里核对列类型与索引/唯一约束。
export async function assertMyRacesSchema(pool) {
  const rows = await fetchColumns(pool, 'race_my_races')
  if (!rows.length) {
    throw Error('Missing public.race_my_races table. Apply backend/race-my-races-up.sql to the target database.')
  }
  const { missing, incompatible } = describeTypeMismatches(rows, MY_RACES_REQUIRED_TYPES)
  if (missing.length || incompatible.length) {
    throw Error('Incompatible public.race_my_races schema (missing columns: ' +
      (missing.length ? missing.join(', ') : 'none') + '; incompatible types: ' +
      (incompatible.length ? incompatible.join(', ') : 'none') + '). ' +
      'Apply backend/race-my-races-up.sql after resolving the existing race_my_races table.')
  }
  const { rows: indexes } = await pool.query(`
    SELECT c.relname AS name, i.indisunique AS unique
    FROM pg_index i
    JOIN pg_class c ON c.oid = i.indexrelid
    JOIN pg_class t ON t.oid = i.indrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public' AND t.relname = 'race_my_races'`)
  const indexMap = new Map(indexes.map((row) => [row.name, Boolean(row.unique)]))
  if (indexMap.get('race_my_races_user_race_idx') !== true) {
    throw Error('Missing unique public.race_my_races_user_race_idx index. Apply backend/race-my-races-up.sql to the target database.')
  }
  if (!indexMap.has('race_my_races_user_idx')) {
    throw Error('Missing public.race_my_races_user_idx index. Apply backend/race-my-races-up.sql to the target database.')
  }
  const markerRows = await fetchColumns(pool, 'race_user_migrations')
  if (!markerRows.length) {
    throw Error('Missing public.race_user_migrations table. Apply backend/race-my-races-up.sql to the target database.')
  }
  const marker = describeTypeMismatches(markerRows, MY_RACES_MIGRATION_REQUIRED_TYPES)
  if (marker.missing.length || marker.incompatible.length) {
    throw Error('Incompatible public.race_user_migrations schema (missing columns: ' +
      (marker.missing.length ? marker.missing.join(', ') : 'none') + '; incompatible types: ' +
      (marker.incompatible.length ? marker.incompatible.join(', ') : 'none') + '). ' +
      'Apply backend/race-my-races-up.sql after resolving the existing race_user_migrations table.')
  }
  return {
    table: 'public.race_my_races',
    columns: rows.length,
    indexes: ['race_my_races_user_race_idx', 'race_my_races_user_idx'],
    migrationTable: 'public.race_user_migrations',
  }
}

export async function assertProfileSchema(pool) {
  const rows = await fetchColumns(pool, 'racepro_profiles')
  if (!rows.length) {
    throw Error('Missing public.racepro_profiles table. Apply backend/profile-up.sql to the target database.')
  }
  const { missing, incompatible } = describeTypeMismatches(rows, PROFILE_REQUIRED_TYPES)
  if (missing.length || incompatible.length) {
    throw Error('Incompatible public.racepro_profiles schema (missing columns: ' +
      (missing.length ? missing.join(', ') : 'none') + '; incompatible types: ' +
      (incompatible.length ? incompatible.join(', ') : 'none') + '). ' +
      'Apply backend/profile-up.sql after resolving the existing racepro_profiles table.')
  }
  return {
    table: 'public.racepro_profiles',
    columns: rows.length,
    requiredColumns: Object.keys(PROFILE_REQUIRED_TYPES).length,
  }
}

export async function assertRolesSchema(pool) {
  const rows = await fetchColumns(pool, 'users')
  if (!rows.length) {
    throw Error('Missing public.users table. Apply the base schema and backend/roles-up.sql to the target database.')
  }
  const { missing, incompatible } = describeTypeMismatches(rows, USERS_REQUIRED_UDT_TYPES, 'udt_name')
  if (missing.length || incompatible.length) {
    throw Error('Incompatible public.users schema (missing columns: ' +
      (missing.length ? missing.join(', ') : 'none') + '; incompatible types: ' +
      (incompatible.length ? incompatible.join(', ') : 'none') + '). ' +
      'Apply backend/roles-up.sql after resolving the existing users table.')
  }
  const { rows: indexes } = await pool.query(`
    SELECT indexname
    FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'users'
      AND indexname = 'users_username_lower_key'`)
  if (!indexes.length) {
    throw Error('Missing public.users_username_lower_key index. Apply backend/roles-up.sql to the target database.')
  }
  return {
    table: 'public.users',
    columns: rows.length,
    indexes: ['users_username_lower_key'],
  }
}

const USER_SESSIONS_REQUIRED_TYPES = {
  token_hash: 'bytea',
  user_id: 'uuid',
  expires_at: 'timestamp with time zone',
  created_at: 'timestamp with time zone',
  password_stamp: 'bytea',
}

const AUTH_ATTEMPTS_REQUIRED_TYPES = {
  kind: 'text',
  key: 'text',
  at: 'timestamp with time zone',
}

const ADMIN_AUDIT_LOG_REQUIRED_TYPES = {
  id: 'bigint',
  actor: 'text',
  action: 'text',
  target_user_id: 'uuid',
  target_username: 'text',
  detail: 'jsonb',
  created_at: 'timestamp with time zone',
}

const USERS_ACCOUNT_REQUIRED_TYPES = {
  must_change_password: 'boolean',
  created_at: 'timestamp with time zone',
}

const ACCOUNTS_REQUIRED_INDEXES = [
  'user_sessions_user_idx',
  'user_sessions_expires_idx',
  'auth_attempts_kind_key_at_idx',
  'admin_audit_log_created_idx',
]

// 账号体系（会话持久化/限流/审计与 users 强制改密列）结构核对。
export async function assertAccountsSchema(pool) {
  const checks = [
    ['user_sessions', USER_SESSIONS_REQUIRED_TYPES],
    ['auth_attempts', AUTH_ATTEMPTS_REQUIRED_TYPES],
    ['admin_audit_log', ADMIN_AUDIT_LOG_REQUIRED_TYPES],
    ['users', USERS_ACCOUNT_REQUIRED_TYPES],
  ]
  let columns = 0
  for (const [table, required] of checks) {
    const rows = await fetchColumns(pool, table)
    if (!rows.length) {
      throw Error(`Missing public.${table} table. Apply backend/accounts-up.sql to the target database.`)
    }
    const { missing, incompatible } = describeTypeMismatches(rows, required)
    if (missing.length || incompatible.length) {
      throw Error('Incompatible public.' + table + ' schema (missing columns: ' +
        (missing.length ? missing.join(', ') : 'none') + '; incompatible types: ' +
        (incompatible.length ? incompatible.join(', ') : 'none') + '). ' +
        'Apply backend/accounts-up.sql after resolving the existing ' + table + ' table.')
    }
    columns += rows.length
  }
  const { rows: indexes } = await pool.query(`
    SELECT indexname FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname IN ('user_sessions_user_idx', 'user_sessions_expires_idx',
        'auth_attempts_kind_key_at_idx', 'admin_audit_log_created_idx')`)
  const found = new Set(indexes.map((row) => row.indexname))
  const missingIndexes = ACCOUNTS_REQUIRED_INDEXES.filter((name) => !found.has(name))
  if (missingIndexes.length) {
    throw Error('Missing public accounts index(es): ' + missingIndexes.join(', ') +
      '. Apply backend/accounts-up.sql to the target database.')
  }
  return {
    table: 'public.user_sessions',
    columns,
    tables: checks.map(([table]) => `public.${table}`),
    indexes: ACCOUNTS_REQUIRED_INDEXES,
  }
}

const REVIEWS_REQUIRED_TYPES = {
  id: 'bigint',
  user_id: 'uuid',
  race_id: 'text',
  rating: 'smallint',
  content: 'text',
  status: 'text',
  created_at: 'timestamp with time zone',
  updated_at: 'timestamp with time zone',
}

// 赛事口碑表（public.race_reviews）：列类型 + (user_id, race_id) 唯一约束与索引。
export async function assertReviewsSchema(pool) {
  const rows = await fetchColumns(pool, 'race_reviews')
  if (!rows.length) {
    throw Error('Missing public.race_reviews table. Apply backend/reviews-up.sql to the target database.')
  }
  const { missing, incompatible } = describeTypeMismatches(rows, REVIEWS_REQUIRED_TYPES)
  if (missing.length || incompatible.length) {
    throw Error('Incompatible public.race_reviews schema (missing columns: ' +
      (missing.length ? missing.join(', ') : 'none') + '; incompatible types: ' +
      (incompatible.length ? incompatible.join(', ') : 'none') + '). ' +
      'Apply backend/reviews-up.sql after resolving the existing race_reviews table.')
  }
  const { rows: indexes } = await pool.query(`
    SELECT c.relname AS name, i.indisunique AS unique
    FROM pg_index i
    JOIN pg_class c ON c.oid = i.indexrelid
    JOIN pg_class t ON t.oid = i.indrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public' AND t.relname = 'race_reviews'`)
  const indexMap = new Map(indexes.map((row) => [row.name, Boolean(row.unique)]))
  if (indexMap.get('race_reviews_user_race_key') !== true) {
    throw Error('Missing unique public.race_reviews_user_race_key constraint. Apply backend/reviews-up.sql to the target database.')
  }
  for (const name of ['race_reviews_race_status_idx', 'race_reviews_user_idx']) {
    if (!indexMap.has(name)) {
      throw Error(`Missing public.${name} index. Apply backend/reviews-up.sql to the target database.`)
    }
  }
  return {
    table: 'public.race_reviews',
    columns: rows.length,
    indexes: ['race_reviews_user_race_key', 'race_reviews_race_status_idx', 'race_reviews_user_idx'],
  }
}

const GEAR_REQUIRED_TYPES = {
  id: 'bigint',
  user_id: 'uuid',
  name: 'text',
  brand: 'text',
  model: 'text',
  category: 'text',
  purchase_date: 'date',
  price_cny: 'numeric',
  lifespan_km: 'numeric',
  lifespan_elevation_m: 'integer',
  status: 'text',
  notes: 'text',
  photo_key: 'text',
  created_at: 'timestamp with time zone',
  updated_at: 'timestamp with time zone',
}

const GEAR_CHECKLIST_REQUIRED_TYPES = {
  id: 'bigint',
  user_id: 'uuid',
  race_id: 'text',
  group_name: 'text',
  item: 'text',
  checked: 'boolean',
  updated_at: 'timestamp with time zone',
}

// 装备管理（public.race_gear / race_gear_checklist）与训练/成绩的 gear_id 关联列。
export async function assertGearSchema(pool) {
  const rows = await fetchColumns(pool, 'race_gear')
  if (!rows.length) {
    throw Error('Missing public.race_gear table. Apply backend/gear-up.sql to the target database.')
  }
  const { missing, incompatible } = describeTypeMismatches(rows, GEAR_REQUIRED_TYPES)
  if (missing.length || incompatible.length) {
    throw Error('Incompatible public.race_gear schema (missing columns: ' +
      (missing.length ? missing.join(', ') : 'none') + '; incompatible types: ' +
      (incompatible.length ? incompatible.join(', ') : 'none') + '). ' +
      'Apply backend/gear-up.sql after resolving the existing race_gear table.')
  }
  for (const table of ['race_trainings', 'race_results']) {
    const columns = await fetchColumns(pool, table)
    const gearId = columns.find((column) => column.column_name === 'gear_id')
    if (!gearId) {
      throw Error(`Missing public.${table}.gear_id column. Apply backend/gear-up.sql to the target database.`)
    }
    if (gearId.data_type !== 'bigint') {
      throw Error(`Incompatible public.${table}.gear_id column (gear_id=${gearId.data_type}). Apply backend/gear-up.sql to the target database.`)
    }
  }
  const checklistRows = await fetchColumns(pool, 'race_gear_checklist')
  if (!checklistRows.length) {
    throw Error('Missing public.race_gear_checklist table. Apply backend/gear-up.sql to the target database.')
  }
  const checklist = describeTypeMismatches(checklistRows, GEAR_CHECKLIST_REQUIRED_TYPES)
  if (checklist.missing.length || checklist.incompatible.length) {
    throw Error('Incompatible public.race_gear_checklist schema (missing columns: ' +
      (checklist.missing.length ? checklist.missing.join(', ') : 'none') + '; incompatible types: ' +
      (checklist.incompatible.length ? checklist.incompatible.join(', ') : 'none') + '). ' +
      'Apply backend/gear-up.sql after resolving the existing race_gear_checklist table.')
  }
  const { rows: indexes } = await pool.query(`
    SELECT c.relname AS name, i.indisunique AS unique
    FROM pg_index i
    JOIN pg_class c ON c.oid = i.indexrelid
    JOIN pg_class t ON t.oid = i.indrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public' AND t.relname = 'race_gear_checklist'`)
  const indexMap = new Map(indexes.map((row) => [row.name, Boolean(row.unique)]))
  if (indexMap.get('race_gear_checklist_unique_idx') !== true) {
    throw Error('Missing unique public.race_gear_checklist_unique_idx index. Apply backend/gear-up.sql to the target database.')
  }
  // 编排端详情/推荐/导入证据 schema 与 gear 检查一同执行；保持 SCHEMA_CHECKS 既有条目与
  // 外部 schema-probe 契约（固定条目与名称）不变。
  await assertEditorSchema(pool)
  return {
    table: 'public.race_gear',
    columns: rows.length,
    tables: ['public.race_gear', 'public.race_gear_checklist'],
    indexes: ['race_gear_checklist_unique_idx'],
  }
}

const EDITOR_DETAILS_COLUMNS = {
  race_editor: {
    organizations: 'jsonb',
    register_start_at: 'timestamp without time zone',
  },
  race_groups: {
    early_bird_fee: 'text',
    editor_options: 'jsonb',
  },
}
const EDITOR_RECOMMENDATION_COLUMNS = {
  review_status: 'text',
  recommendation_stars: 'smallint',
}
const EDITOR_IMPORT_TABLES = [
  ['ai_import_keys_v2', 'backend/editor-details.sql', {
    id: 'uuid',
    key_hash: 'bytea',
    label: 'text',
    scope: 'text',
    created_at: 'timestamp with time zone',
    created_by: 'text',
  }],
  ['race_import_evidence', 'backend/editor-ai-import.sql', {
    race_id: 'text',
    field_name: 'text',
    source_name: 'text',
    observed_value: 'jsonb',
    observed_at: 'timestamp with time zone',
    accepted: 'boolean',
    protected: 'boolean',
  }],
  ['race_import_identities', 'backend/editor-ai-import.sql', {
    identity_key: 'text',
    race_id: 'text',
    created_at: 'timestamp with time zone',
  }],
]

async function assertTableColumns(pool, table, required, sqlFile) {
  const rows = await fetchColumns(pool, table)
  if (!rows.length) {
    throw Error(`Missing public.${table} table. Apply ${sqlFile} to the target database.`)
  }
  const { missing, incompatible } = describeTypeMismatches(rows, required)
  if (missing.length || incompatible.length) {
    throw Error(`Incompatible public.${table} schema (missing columns: ` +
      (missing.length ? missing.join(', ') : 'none') + '; incompatible types: ' +
      (incompatible.length ? incompatible.join(', ') : 'none') + '). ' +
      `Apply ${sqlFile} to the target database.`)
  }
}

// 赛事编排端详情（race_editor / race_groups 扩展列）、推荐字段与 AI 导入证据表。
// 仅校验关键列/类型，不限制可空列与默认值；缺失时提示对应迁移文件。
export async function assertEditorSchema(pool) {
  await assertTableColumns(pool, 'race_editor', EDITOR_DETAILS_COLUMNS.race_editor, 'backend/editor-details.sql')
  await assertTableColumns(pool, 'race_editor', EDITOR_RECOMMENDATION_COLUMNS, 'backend/editor-review-recommendation.sql')
  await assertTableColumns(pool, 'race_groups', EDITOR_DETAILS_COLUMNS.race_groups, 'backend/editor-details.sql')
  for (const [table, sqlFile, required] of EDITOR_IMPORT_TABLES) {
    await assertTableColumns(pool, table, required, sqlFile)
  }
}

const RACE_REDIRECTS_REQUIRED_TYPES = {
  old_id: 'text',
  new_id: 'text',
  created_at: 'timestamp with time zone',
}

// 赛事短码迁移（backend/race-short-ids-up.sql）：旧→新映射表结构、主键/唯一约束，
// 以及 races 表中不得残留旧 UUID 形态的赛事 id。
export async function assertRaceShortIdSchema(pool) {
  const rows = await fetchColumns(pool, 'race_id_redirects')
  if (!rows.length) {
    throw Error('Missing public.race_id_redirects table. Apply backend/race-short-ids-up.sql to the target database.')
  }
  const { missing, incompatible } = describeTypeMismatches(rows, RACE_REDIRECTS_REQUIRED_TYPES)
  if (missing.length || incompatible.length) {
    throw Error('Incompatible public.race_id_redirects schema (missing columns: ' +
      (missing.length ? missing.join(', ') : 'none') + '; incompatible types: ' +
      (incompatible.length ? incompatible.join(', ') : 'none') + '). ' +
      'Apply backend/race-short-ids-up.sql after resolving the existing race_id_redirects table.')
  }
  const { rows: constraints } = await pool.query(`
    SELECT contype, pg_get_constraintdef(oid) AS definition
    FROM pg_constraint
    WHERE conrelid = 'public.race_id_redirects'::regclass`)
  const hasOldIdPrimaryKey = constraints.some((row) =>
    row.contype === 'p' && /PRIMARY KEY\s*\(old_id\)/i.test(row.definition))
  const hasNewIdUnique = constraints.some((row) =>
    row.contype === 'u' && /UNIQUE\s*\(new_id\)/i.test(row.definition))
  if (!hasOldIdPrimaryKey || !hasNewIdUnique) {
    throw Error('Incompatible public.race_id_redirects schema (constraints must keep PRIMARY KEY (old_id) and UNIQUE (new_id)). ' +
      'Apply backend/race-short-ids-up.sql to the target database.')
  }
  const { rows: [residue] } = await pool.query(`
    SELECT count(*)::int AS count
    FROM public.races
    WHERE id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'`)
  if (Number(residue?.count || 0) > 0) {
    throw Error(`public.races still contains ${residue.count} legacy UUID race id(s). Apply backend/race-short-ids-up.sql to the target database.`)
  }
  return {
    table: 'public.race_id_redirects',
    columns: rows.length,
    requiredColumns: Object.keys(RACE_REDIRECTS_REQUIRED_TYPES).length,
    constraints: ['PRIMARY KEY (old_id)', 'UNIQUE (new_id)'],
  }
}

const RACE_REFRESH_REQUIRED_TYPES = {
  id: 'uuid',
  race_id: 'text',
  requested_by: 'text',
  status: 'text',
  payload: 'jsonb',
  source_name: 'text',
  source_url: 'text',
  error: 'text',
  created_at: 'timestamp with time zone',
  updated_at: 'timestamp with time zone',
  applied_at: 'timestamp with time zone',
}
const RACE_REFRESH_STATUSES = ['pending', 'ready', 'applied', 'dismissed', 'failed']

// 赛事刷新请求表（backend/race-refresh-up.sql）：列类型、状态 CHECK 约束与两个索引。
export async function assertRaceRefreshSchema(pool) {
  const rows = await fetchColumns(pool, 'race_refresh_requests')
  if (!rows.length) {
    throw Error('Missing public.race_refresh_requests table. Apply backend/race-refresh-up.sql to the target database.')
  }
  const { missing, incompatible } = describeTypeMismatches(rows, RACE_REFRESH_REQUIRED_TYPES)
  if (missing.length || incompatible.length) {
    throw Error('Incompatible public.race_refresh_requests schema (missing columns: ' +
      (missing.length ? missing.join(', ') : 'none') + '; incompatible types: ' +
      (incompatible.length ? incompatible.join(', ') : 'none') + '). ' +
      'Apply backend/race-refresh-up.sql after resolving the existing race_refresh_requests table.')
  }
  const { rows: constraints } = await pool.query(`
    SELECT contype, pg_get_constraintdef(oid) AS definition
    FROM pg_constraint
    WHERE conrelid = 'public.race_refresh_requests'::regclass`)
  const statusCheck = constraints.find((row) =>
    row.contype === 'c' && RACE_REFRESH_STATUSES.every((value) => row.definition.includes(`'${value}'`)))
  if (!statusCheck) {
    throw Error('Incompatible public.race_refresh_requests schema (missing status CHECK constraint for ' +
      RACE_REFRESH_STATUSES.join('/') + '). Apply backend/race-refresh-up.sql to the target database.')
  }
  const { rows: indexes } = await pool.query(`
    SELECT c.relname AS name, i.indisunique AS unique, pg_get_indexdef(c.oid) AS definition
    FROM pg_index i
    JOIN pg_class c ON c.oid = i.indexrelid
    JOIN pg_class t ON t.oid = i.indrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public' AND t.relname = 'race_refresh_requests'`)
  const indexMap = new Map(indexes.map((row) => [row.name, row]))
  if (!indexMap.has('race_refresh_requests_race_status_idx')) {
    throw Error('Missing public.race_refresh_requests_race_status_idx index. Apply backend/race-refresh-up.sql to the target database.')
  }
  const active = indexMap.get('race_refresh_requests_active_idx')
  if (!active) {
    throw Error('Missing unique public.race_refresh_requests_active_idx index. Apply backend/race-refresh-up.sql to the target database.')
  }
  if (!active.unique || !/pending/.test(active.definition) || !/ready/.test(active.definition)) {
    throw Error('Incompatible public.race_refresh_requests_active_idx index (must be UNIQUE WHERE status IN (\'pending\',\'ready\')). ' +
      'Apply backend/race-refresh-up.sql to the target database.')
  }
  return {
    table: 'public.race_refresh_requests',
    columns: rows.length,
    requiredColumns: Object.keys(RACE_REFRESH_REQUIRED_TYPES).length,
    indexes: ['race_refresh_requests_race_status_idx', 'race_refresh_requests_active_idx'],
  }
}

const SCHEMA_CHECKS = [
  ['results', assertResultsSchema],
  ['photos', assertPhotosSchema],
  ['profile', assertProfileSchema],
  ['roles', assertRolesSchema],
  ['trainings', assertTrainingsSchema],
  ['my-races', assertMyRacesSchema],
  ['accounts', assertAccountsSchema],
  ['reviews', assertReviewsSchema],
  ['gear', assertGearSchema],
  ['short-ids', assertRaceShortIdSchema],
  ['race-refresh', assertRaceRefreshSchema],
]

// Runs every check in order, stopping at the first failure. The thrown error
// carries the checks completed so far (including the failed one) for reports.
export async function runSchemaChecks(pool, { onResult } = {}) {
  const checks = []
  for (const [name, check] of SCHEMA_CHECKS) {
    try {
      const summary = await check(pool)
      const result = { name, ok: true, ...summary }
      checks.push(result)
      onResult?.(result)
    } catch (error) {
      const failed = { name, ok: false, error: error.message }
      checks.push(failed)
      onResult?.(failed)
      error.checks = checks
      throw error
    }
  }
  return checks
}

export function formatSchemaChecks(checks) {
  return checks
    .map((check) => check.ok
      ? `${check.name} ok (${check.table}${check.columns !== undefined ? `, ${check.columns} columns` : ''})`
      : `${check.name} FAILED (${check.error})`)
    .join('; ')
}

// Read-only snapshot of the public schema; callers should run it inside a
// read-only transaction. Only metadata is captured, never row data.
export async function captureSchemaSnapshot(pool) {
  const { rows: columns } = await pool.query(`
    SELECT table_name, column_name, data_type, udt_name, is_nullable, ordinal_position
    FROM information_schema.columns
    WHERE table_schema = 'public'
    ORDER BY table_name, ordinal_position`)
  const { rows: indexes } = await pool.query(`
    SELECT tablename, indexname, indexdef
    FROM pg_indexes
    WHERE schemaname = 'public'
    ORDER BY tablename, indexname`)
  const tables = {}
  for (const row of columns) {
    if (!Object.hasOwn(tables, row.table_name)) tables[row.table_name] = []
    tables[row.table_name].push({
      name: row.column_name,
      type: row.data_type,
      udt: row.udt_name,
      nullable: row.is_nullable === 'YES',
      position: Number(row.ordinal_position),
    })
  }
  const snapshot = {
    schema: 'public',
    tables,
    indexes: indexes.map((row) => ({
      table: row.tablename,
      name: row.indexname,
      definition: row.indexdef,
    })),
  }
  const hash = createHash('sha256').update(JSON.stringify(snapshot)).digest('hex')
  return {
    snapshot,
    hash,
    tableCount: Object.keys(tables).length,
    columnCount: columns.length,
    indexCount: indexes.length,
  }
}
