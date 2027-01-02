import { reviewAuthor } from './reviews.mjs'

const statusKey = value => ({ upcoming: 'soon', not_started: 'soon', pending: 'soon' })[value] || value
const text = value => typeof value === 'string' ? value : ''
const firstText = (...values) => values.find(value => text(value) !== '') || ''
function isoTime(value) {
  if (value === null || value === undefined) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isFinite(date.getTime()) ? date.toISOString() : String(value)
}

// 历史数据曾将 ITRA 积分写入 requirements.itra，而页面和导入逻辑读取 editor_options.itraPoints。
// 仅在新字段为空时回退旧字段，不改变已迁移或有明确新值的数据。
// selected 是公共查询直接选取的 g.editor_options->'itraPoints'，与 privileged 的 options 等价。
export const fallbackItraPoints = (options, requirements, selected) =>
  firstText(text(options?.itraPoints), text(selected), text(requirements?.itra))

// 「正在报名」统一口径（Asia/Shanghai 墙钟）：
// - 沿用公共查询的可见性约定：e.hidden IS NOT TRUE
// - 赛事状态为 open
// - deadline 非空且严格晚于当前时刻（timestamptz 精确比较，不按日期截断）
// - 报名开始时间已到：优先使用精确到分钟的 register_start_at，否则按 register_start
//   当日 00:00（上海时区）计算；两者都为空时视为已开放
// 空截止时间、已过截止时间、未到报名开始时间的赛事均不计入正在报名。
const OPEN_NOW_WHERE = `
  e.hidden IS NOT TRUE
  AND r.status = 'open'
  AND r.deadline IS NOT NULL
  AND r.deadline > now()
  AND (
    (e.register_start_at IS NULL AND e.register_start IS NULL)
    OR COALESCE(e.register_start_at, e.register_start::timestamp) <= (now() AT TIME ZONE 'Asia/Shanghai')
  )`

function selectColumns(privileged) {
  return `
    ${privileged ? 'e.note,e.hidden,e.version,e.review_status,' : ''}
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
      FROM race_groups g WHERE g.race_id=r.id),'[]') AS groups`
}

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
  const groups = row.groups.map(g => {
    const itraPoints = fallbackItraPoints(g.options, g.requirements, g.itraPoints)
    return {
      code: g.code, name: g.name, distance: text(g.distance), elevation: text(g.elevation),
      ...(g.actualDistance ? { actualDistance: text(g.actualDistance) } : {}),
      cutoff: text(g.cutoff), startTime: text(g.start_time), fee: text(g.fee), earlyBirdFee: text(g.early_bird_fee),
      itraPoints,
      capacity: text(g.capacity), status: statusKey(g.status || row.status),
      qualifying: text(g.requirements?.qualifying), experience: text(g.requirements?.experience),
      earlyBirdUntil: text(g.requirements?.earlyBirdUntil),
      description: text(g.requirements?.description), itra: text(g.requirements?.itra),
      other: text(g.requirements?.other),
      ...(Object.hasOwn(g, 'options') ? {
        teamFee: text(g.options?.teamFee), specialFee: text(g.options?.specialFee),
        itraPoints, utmbPoints: text(g.options?.utmbPoints),
        extraPoints: Array.isArray(g.options?.extraPoints) ? g.options.extraPoints : [],
      } : {}),
    }
  })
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

// statusMap 将 upcoming/not_started/pending 统一折算为 soon，管理端与公共查询口径一致。
const statusFilterSql = value =>
  `CASE WHEN r.status IN ('upcoming','not_started','pending') THEN 'soon' ELSE r.status::text END = ${value}`

function publicFilters(page, idx = { type: 2, status: 3, keyword: 4, dateFrom: 7, dateTo: 8 }) {
  return `
    AND ($${idx.type} = '' OR r.race_type::text = $${idx.type})
    AND ($${idx.status} = '' OR ${statusFilterSql(`$${idx.status}`)})
    AND ($${idx.dateFrom}::date IS NULL OR r.event_date >= $${idx.dateFrom}::date)
    AND ($${idx.dateTo}::date IS NULL OR r.event_date <= $${idx.dateTo}::date)
    AND ($${idx.keyword} = '' OR strpos(lower(concat(r.name,' ',r.location,' ',r.region,' ',
      (SELECT string_agg(concat(g.name,' ',g.distance),' ' ORDER BY g.sort_order,g.code)
        FROM race_groups g WHERE g.race_id=r.id))), $${idx.keyword}) > 0)`
}

// 运营看板口径：每个指标一条 SQL 条件，qualitySummary() 与 admin/races?quality= 共用，
// 保证「看板计数 = 列表筛选 total」由同一条件保证。
const QUALITY_CONDITIONS = [
  ['no_groups', 'NOT EXISTS (SELECT 1 FROM race_groups g WHERE g.race_id=r.id)'],
  ['expired_unhidden', "r.event_date < (now() AT TIME ZONE 'Asia/Shanghai')::date AND e.hidden IS NOT TRUE"],
  ['missing_deadline', 'r.deadline IS NULL'],
  ['missing_url', "COALESCE(btrim(e.official_url),'') = '' AND COALESCE(btrim(e.source_url),'') = ''"],
  ['empty_description', "COALESCE(btrim(r.description),'') = ''"],
  ['pending_evidence', 'EXISTS (SELECT 1 FROM race_import_evidence ev WHERE ev.race_id=r.id AND ev.accepted = false)'],
]
const QUALITY_WHERE = Object.fromEntries(QUALITY_CONDITIONS)
export const ADMIN_QUALITY_FILTERS = QUALITY_CONDITIONS.map(([key]) => key)
const QUALITY_FILTER_SQL = `($6 = '' OR (${QUALITY_CONDITIONS
  .map(([key, sql]) => `($6 = '${key}' AND ${sql})`).join(' OR ')}))`

function adminFilters() {
  return `
    AND ($1 = '' OR r.race_type::text = $1)
    AND ($2 = '' OR ${statusFilterSql('$2')})
    AND ($3 = '' OR strpos(lower(concat_ws(' ',r.name,r.location,r.region,r.source_name)), $3) > 0)
    AND ($4 = '' OR COALESCE(e.review_status,'unreviewed') = $4)
    AND ($5 = '' OR r.source_name = $5)
    AND ${QUALITY_FILTER_SQL}`
}

export async function publicStore(pool, statusMap, { logSource = true } = {}) {
  const { rows: [source] } = await pool.query(`
    SELECT current_database() AS db, current_schema() AS schema, current_setting('transaction_read_only') AS read_only,
      inet_server_addr() AS host, inet_server_port() AS port,
      (SELECT count(*) FROM races) AS races,
      (SELECT count(*) FROM race_groups) AS groups,
      (SELECT count(*) FROM race_editor) AS extensions`)
  if (logSource) console.error('PostgreSQL source', source)
  async function list(admin, id = null, client = pool, page) {
    const privileged = Boolean(admin)
    const params = page
      ? [id, page.type, page.status, page.keyword, page.limit + 1, page.offset, page.dateFrom || null, page.dateTo || null]
      : [id]
    const { rows } = await client.query(`
      SELECT ${selectColumns(privileged)}
      FROM races r LEFT JOIN race_editor e ON e.race_id=r.id
      WHERE ${privileged ? '' : 'e.hidden IS NOT TRUE AND'} ($1::text IS NULL OR r.id=$1)
      ${page ? publicFilters(page) : ''}
      ORDER BY ${page ? page.sort === 'date'
        ? 'r.event_date ASC,'
        : "(r.deadline AT TIME ZONE 'Asia/Shanghai')::date ASC NULLS LAST," : ''} r.created_at DESC,r.id
      ${page ? 'LIMIT $5 OFFSET $6' : ''}`, params)
    return rows.map(row => publicRecord(row, statusMap))
  }
  async function adminPage(page) {
    if (page.quality && !Object.hasOwn(QUALITY_WHERE, page.quality))
      throw Object.assign(Error('筛选条件无效'), { status: 422 })
    const params = [page.type || '', page.status || '', page.keyword || '',
      page.reviewStatus || '', page.sourceType || '', page.quality || '',
      page.limit + 1, page.offset]
    const where = 'FROM races r LEFT JOIN race_editor e ON e.race_id=r.id WHERE 1=1'
    // publishedCount/hiddenCount 是全局统计（供 hero 使用），不受本次筛选条件影响，
    // 因此单独查询，不拼接 adminFilters()。
    const [{ rows: [{ total }] }, { rows: [{ publishedCount, hiddenCount }] }, { rows }] = await Promise.all([
      pool.query(`SELECT count(*)::int AS total ${where} ${adminFilters()}`, params.slice(0, 6)),
      pool.query(`SELECT count(*) FILTER (WHERE e.hidden IS NOT TRUE)::int AS "publishedCount",
        count(*) FILTER (WHERE e.hidden IS TRUE)::int AS "hiddenCount"
        ${where}`),
      pool.query(`SELECT ${selectColumns(true)} ${where} ${adminFilters()}
        ORDER BY r.created_at DESC,r.id LIMIT $7 OFFSET $8`, params),
    ])
    return {
      rows: rows.map(row => publicRecord(row, statusMap)),
      total,
      hasMore: rows.length > page.limit,
      publishedCount,
      hiddenCount,
    }
  }
  async function qualitySummary() {
    const filter = (sql) => `count(*) FILTER (WHERE ${sql})::int`
    const review = (status) => `COALESCE(e.review_status,'unreviewed') = '${status}'`
    const { rows: [row] } = await pool.query(`
      SELECT
        ${filter(review('needs_review'))} AS "needsReview",
        ${filter(review('unreviewed'))} AS "unreviewed",
        ${filter(review('auto_fetched'))} AS "autoFetched",
        ${filter(review('reviewed'))} AS "reviewed",
        ${QUALITY_CONDITIONS.map(([key, sql]) =>
          `${filter(sql)} AS "${key.replace(/_([a-z])/g, (_, c) => c.toUpperCase())}"`).join(',\n        ')},
        count(*)::int AS total,
        to_char((now() AT TIME ZONE 'Asia/Shanghai')::date, 'YYYY-MM-DD') AS today
      FROM races r LEFT JOIN race_editor e ON e.race_id=r.id`)
    return {
      reviewStatus: {
        needs_review: row.needsReview,
        unreviewed: row.unreviewed,
        auto_fetched: row.autoFetched,
        reviewed: row.reviewed,
      },
      noGroups: row.noGroups,
      expiredUnhidden: row.expiredUnhidden,
      missingDeadline: row.missingDeadline,
      missingUrl: row.missingUrl,
      emptyDescription: row.emptyDescription,
      pendingEvidence: row.pendingEvidence,
      total: row.total,
      today: row.today,
    }
  }
  async function openNow(page, client = pool) {
    const filters = publicFilters(page, { type: 1, status: 2, keyword: 3, dateFrom: 4, dateTo: 5 })
    const params = [page.type || '', page.status || '', (page.keyword || '').trim().toLowerCase(),
      page.dateFrom || null, page.dateTo || null]
    const [{ rows: [{ total }] }, { rows }] = await Promise.all([
      client.query(`SELECT count(*)::int AS total FROM races r LEFT JOIN race_editor e ON e.race_id=r.id
        WHERE ${OPEN_NOW_WHERE} ${filters}`, params),
      client.query(`SELECT ${selectColumns(false)} FROM races r LEFT JOIN race_editor e ON e.race_id=r.id
        WHERE ${OPEN_NOW_WHERE} ${filters}
        ORDER BY r.deadline ASC, r.created_at DESC, r.id LIMIT $6 OFFSET $7`,
        [...params, page.limit + 1, page.offset]),
    ])
    return {
      rows: rows.map(row => publicRecord(row, statusMap)),
      total,
      hasMore: rows.length > page.limit,
    }
  }
  // 赛事口碑公开读：只读 published；作者名脱敏或昵称；不返回 userId 等隐私字段。
  async function reviewPage(raceId, { limit, offset, viewerId = null }) {
    const [{ rows: counts }, { rows }] = await Promise.all([
      pool.query(`SELECT rating, count(*)::int AS n FROM public.race_reviews
        WHERE race_id=$1 AND status='published' GROUP BY rating`, [raceId]),
      pool.query(`SELECT rv.id, rv.rating, rv.content, rv.created_at AS "createdAt",
          rv.updated_at AS "updatedAt", rv.user_id::text AS "userId", u.username,
          COALESCE(NULLIF(btrim(p.nickname),''), NULLIF(btrim(u.display_name),'')) AS nickname
        FROM public.race_reviews rv
        JOIN public.users u ON u.id=rv.user_id
        LEFT JOIN public.racepro_profiles p ON p.user_id=u.id
        WHERE rv.race_id=$1 AND rv.status='published'
        ORDER BY rv.created_at DESC, rv.id DESC
        LIMIT $2 OFFSET $3`, [raceId, limit, offset]),
    ])
    const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
    for (const row of counts)
      if (row.rating >= 1 && row.rating <= 5) distribution[row.rating] = row.n
    let total = 0
    let ratingSum = 0
    for (const rating of [1, 2, 3, 4, 5]) {
      total += distribution[rating]
      ratingSum += rating * distribution[rating]
    }
    return {
      summary: {
        average: total ? Math.round((ratingSum * 10) / total) / 10 : null,
        count: total,
        distribution,
      },
      total,
      reviews: rows.map(row => ({
        id: Number(row.id),
        rating: row.rating,
        content: row.content,
        author: reviewAuthor(row.nickname, row.username),
        createdAt: isoTime(row.createdAt),
        updatedAt: isoTime(row.updatedAt),
        mine: Boolean(viewerId && row.userId === viewerId),
      })),
    }
  }
  async function myReview(raceId, userId) {
    if (!userId) return null
    const { rows } = await pool.query(`SELECT id, rating, content, status,
        created_at AS "createdAt", updated_at AS "updatedAt"
      FROM public.race_reviews WHERE race_id=$1 AND user_id=$2`, [raceId, userId])
    const row = rows[0]
    if (!row) return null
    return {
      id: Number(row.id),
      rating: row.rating,
      content: row.content,
      status: row.status,
      createdAt: isoTime(row.createdAt),
      updatedAt: isoTime(row.updatedAt),
    }
  }
  return {
    list,
    listPage: (page) => list(false, null, pool, page),
    adminPage,
    qualitySummary,
    raceExists: async (id) => {
      if (typeof id !== 'string' || !id) return false
      const { rows } = await pool.query('SELECT 1 FROM races WHERE id=$1', [id])
      return rows.length > 0
    },
    // 旧 UUID 赛事 id → 新短码（public.race_id_redirects）；未命中原样返回。
    resolveRaceId: async (id) => {
      if (typeof id !== 'string' || !id || id.length > 200) return id
      const { rows } = await pool.query('SELECT new_id FROM public.race_id_redirects WHERE old_id=$1', [id])
      return rows[0]?.new_id || id
    },
    reviewPage,
    myReview,
    countPage: async (page) => {
      const { rows: [{ total }] } = await pool.query(
        `SELECT count(*)::int AS total FROM races r LEFT JOIN race_editor e ON e.race_id=r.id
         WHERE e.hidden IS NOT TRUE ${publicFilters(page, { type: 1, status: 2, keyword: 3, dateFrom: 4, dateTo: 5 })}`,
        [page.type || '', page.status || '', (page.keyword || '').trim().toLowerCase(),
          page.dateFrom || null, page.dateTo || null],
      )
      return total
    },
    openNow,
    find: async (id, admin, client) => (await list(admin, id, client))[0],
  }
}
