const REQUIRED_TYPES = {
  id: 'uuid',
  user_id: 'uuid',
  race_id: 'text',
  object_key: 'text',
  content_type: 'text',
  byte_size: 'integer',
  created_at: 'timestamp with time zone',
}

export async function assertPhotosSchema(pool) {
  const { rows } = await pool.query(`
    SELECT column_name, data_type
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'race_photos'`)
  const types = Object.fromEntries(rows.map((row) => [row.column_name, row.data_type]))
  if (!rows.length) {
    throw Error('Missing public.race_photos table. Apply backend/photos-up.sql to the target database.')
  }
  const missing = Object.keys(REQUIRED_TYPES).filter((column) => !Object.hasOwn(types, column))
  const incompatible = Object.entries(REQUIRED_TYPES)
    .filter(([column, type]) => Object.hasOwn(types, column) && types[column] !== type)
    .map(([column]) => column + '=' + types[column])
  if (missing.length || incompatible.length) {
    throw Error('Incompatible public.race_photos schema (missing columns: ' +
      (missing.length ? missing.join(', ') : 'none') + '; incompatible types: ' +
      (incompatible.length ? incompatible.join(', ') : 'none') + '). ' +
      'Apply backend/photos-up.sql after resolving the existing race_photos table.')
  }
}
