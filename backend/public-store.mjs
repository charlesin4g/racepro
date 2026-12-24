const statusKey = value => ({ upcoming: 'soon', not_started: 'soon', pending: 'soon' })[value] || value
const text = value => typeof value === 'string' ? value : ''
const firstText = (...values) => values.find(value => text(value) !== '') || ''

// 历史数据曾将 ITRA 积分写入 requirements.itra，而页面和导入逻辑读取 editor_options.itraPoints。
// 仅在新字段为空时回退旧字段，不改变已迁移或有明确新值的数据。
export const fallbackItraPoints = (options, requirements) =>
  firstText(text(options?.itraPoints), text(requirements?.itra))

function publicUrl(value) {
  if (!/^https?:\/\/\S+$/i.test(value)) return ''
  try {
    const url = new URL(value)
    return url.username || url.password ? '' : value
  } catch {
    return ''
  }
}

export function publicRecord(row, statusMap) {
  const groups = row.groups.map(g => ({
    code: g.code, name: g.name, distance: text(g.distance), elevation: text(g.elevation),
    ...(g.actualDistance ? { actualDistance: text(g.actualDistance) } : {}),
    cutoff: text(g.cutoff), startTime: text(g.start_time), fee: text(g.fee), earlyBirdFee: text(g.early_bird_fee),
    itraPoints: fallbackItraPoints(g.options, g.requirements),
    capacity: text(g.capacity), status: statusKey(g.status || row.status),
    qualifying: text(g.requirements?.qualifying), experience: text(g.requirements?.experience),
    earlyBirdUntil: text(g.requirements?.earlyBirdUntil),
    description: text(g.requirements?.description), itra: text(g.requirements?.itra),
    other: text(g.requirements?.other),
    ...(Object.hasOwn(g, 'options') ? {
      teamFee: text(g.options?.teamFee), specialFee: text(g.options?.specialFee),
      itraPoints: fallbackItraPoints(g.options, g.requirements), utmbPoints: text(g.options?.utmbPoints),
      extraPoints: Array.isArray(g.options?.extraPoints) ? g.options.extraPoints : [],
    } : {}),
  }))
  const form = {
    name: row.name, type: row.race_type, status: statusKey(row.status), date: row.event_date,
    category: text(row.series), distance: text(row.distance), location: text(row.location),
    elevation: text(row.elevation), description: text(row.description), deadline: text(row.deadline),
    ...Object.fromEntries(["certifier","guidance","host","operator","coOrganizer","titleSponsor","partners","expoVenue"].map(k=>[k,text(row.organizations?.[k])])),
    capacity: row.scale_count?.toString() || '', sourceType: text(row.source_name), groups,
    sourceUrl: publicUrl(row.source_url), officialUrl: publicUrl(row.official_url), organizer: text(row.organizer),
    registerStart: text(row.register_start), method: text(row.method), fee: text(row.fee),
    ...(Object.hasOwn(row, 'note') ? { note: text(row.note) } : {}),
  }
  const payload = {
    manual: true, demo: false, form, name: form.name, type: form.type, status: form.status,
    date: form.date, dateEnd: row.date_end, startTime: row.start_time,
    series: form.category, region: text(row.region), location: form.location,
    distance: form.distance, distanceShort: form.distance, elevation: form.elevation,
    scale: text(row.scale_text), subtitle: text(row.subtitle), description: form.description,
    deadline: form.deadline, deadlineText: row.deadline_text || form.deadline,
    source: form.sourceType, sourceTime: text(row.source_time), tags: row.tags || [],
    groups: groups.map(g => ({ ...g, status: statusMap[g.status]?.label || g.status })),
  }
  const recommendationStars = Number(row.recommendation_stars)
  if (recommendationStars >= 1 && recommendationStars <= 5)
    payload.recommendationStars = recommendationStars
  return {
    id: row.id, payload: JSON.stringify(payload), hidden: row.hidden || false, version: row.version || 1,
    ...(Object.hasOwn(row, 'review_status') ? { review_status: row.review_status } : {}),
    created: row.created_at?.toISOString() || '', updated: row.updated_at?.toISOString() || '',
  }
}

export async function publicStore(pool, statusMap) {
  const { rows: [source] } = await pool.query(`
    SELECT current_database() AS db, current_schema() AS schema, current_setting('transaction_read_only') AS read_only,
      inet_server_addr() AS host, inet_server_port() AS port,
      (SELECT count(*) FROM races) AS races,
      (SELECT count(*) FROM race_groups) AS groups,
      (SELECT count(*) FROM race_editor) AS extensions`)
  console.error('PostgreSQL source', source)
  async function list(admin, id = null, client = pool, page) {
    const privileged = Boolean(admin)
    const params = page
      ? [id, page.type, page.status, page.keyword, page.limit + 1, page.offset, page.dateFrom || null, page.dateTo || null]
      : [id]
    const { rows } = await client.query(`
      SELECT ${privileged ? 'e.note,e.hidden,e.version,e.review_status,' : ''}
        e.recommendation_stars,
        e.organizer,e.organizations,CASE WHEN e.register_start_at::date = e.register_start
          THEN to_char(e.register_start_at,'YYYY-MM-DD"T"HH24:MI') ELSE e.register_start::text END AS register_start,e.method,e.fee,e.official_url,e.source_url,
        r.id,r.name,r.race_type,r.status,r.series,r.event_date::text,r.date_end::text,
        r.start_time,r.distance,r.location,r.region,r.elevation,r.description,to_char(r.deadline AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD"T"HH24:MI') AS deadline,
        r.scale_count,r.scale_text,r.subtitle,r.deadline_text,r.source_name,r.source_time,
        r.tags,r.created_at,r.updated_at,
        COALESCE((SELECT json_agg(json_build_object(
          ${privileged ? "'options',g.editor_options," : ''}
          'code',g.code,'name',g.name,'distance',g.distance,'elevation',g.elevation,
          'actualDistance',g.editor_options->>'actualDistance',
          'cutoff',g.cutoff,'start_time',g.start_time,'fee',g.fee,'early_bird_fee',g.early_bird_fee,'capacity',g.capacity,
          'itraPoints',g.editor_options->'itraPoints',
          'status',g.status,'requirements',json_build_object(
            'qualifying',g.requirements->'qualifying','experience',g.requirements->'experience',
            'earlyBirdFee',g.requirements->'earlyBirdFee',
            'earlyBirdUntil',g.requirements->'earlyBirdUntil',
            'description',g.requirements->'description',
            'itra',g.requirements->'itra',
            'other',g.requirements->'other')) ORDER BY g.sort_order,g.code)
          FROM race_groups g WHERE g.race_id=r.id),'[]') AS groups
      FROM races r LEFT JOIN race_editor e ON e.race_id=r.id
      WHERE ${privileged ? '' : 'e.hidden IS NOT TRUE AND'} ($1::text IS NULL OR r.id=$1)
      ${page ? `
        AND ($2 = '' OR r.race_type::text = $2)
        AND ($3 = '' OR CASE WHEN r.status IN ('upcoming','not_started','pending') THEN 'soon'
          ELSE r.status::text END = $3)
        AND ($7::date IS NULL OR r.event_date >= $7::date)
        AND ($8::date IS NULL OR r.event_date <= $8::date)
        AND ($4 = '' OR strpos(lower(concat(r.name,' ',r.location,' ',r.region,' ',
          (SELECT string_agg(concat(g.name,' ',g.distance),' ' ORDER BY g.sort_order,g.code)
            FROM race_groups g WHERE g.race_id=r.id))), $4) > 0)` : ''}
      ORDER BY ${page ? "(r.deadline AT TIME ZONE 'Asia/Shanghai')::date ASC NULLS LAST," : ''} r.created_at DESC,r.id
      ${page ? 'LIMIT $5 OFFSET $6' : ''}`, params)
    return rows.map(row => publicRecord(row, statusMap))
  }
  return {
    list,
    listPage: (page) => list(false, null, pool, page),
    find: async (id, admin, client) => (await list(admin, id, client))[0],
  }
}
