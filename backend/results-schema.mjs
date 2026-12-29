// 个人成绩表（public.race_results）的结构核对：线上旧库存在同名表但列完全不同，
// results-up.sql 的 CREATE TABLE IF NOT EXISTS 会静默跳过，导致 /api/v1/results
// 持续 500 且健康检查仍显示 healthy。启动时先核对关键列，结构不匹配则明确报错。
const REQUIRED_COLUMNS = [
  'user_id',
  'race_name',
  'event_date',
  'group_name',
  'bib_no',
  'finish_time',
  'gun_time',
  'net_time',
  'race_type',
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
  'created_at',
  'updated_at',
]

export async function assertResultsSchema(pool) {
  const { rows } = await pool.query(`
    SELECT column_name, data_type
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'race_results'`,
  )
  const types = Object.fromEntries(rows.map((row) => [row.column_name, row.data_type]))
  if (!rows.length) {
    throw Error('Missing public.race_results table. Apply backend/results-up.sql to the target database.')
  }
  const missing = REQUIRED_COLUMNS.filter((column) => !Object.hasOwn(types, column))
  const invalidRankTypes = ['rank_overall_gun', 'rank_overall_net', 'rank_gender_gun', 'rank_gender_net', 'total_overall', 'total_gender', 'total_group'].filter((column) => types[column] && types[column] !== 'integer')
  if (missing.length || invalidRankTypes.length || types.id !== 'bigint') {
    throw Error(
      'Incompatible public.race_results schema (missing columns: ' +
      (missing.length ? missing.join(', ') : 'none') + '; id type: ' + (types.id || 'missing') + '; invalid rank types: ' + (invalidRankTypes.join(', ') || 'none') + '). ' +
      'Apply backend/results-up.sql after resolving the legacy race_results table.',
    )
  }
}
