import { timingSafeEqual, randomUUID, createHash } from 'node:crypto'
import { mergeScrapedForm, nonEmptyFields, observedFields, hasSourceConflict, carryGroupCodes, planGroupCodes, cleanGroupDescription, cleanPoints, groupPointsFromDescription } from './ai-import.mjs'
import { AI_IMPORT_KEY_PATTERN, AI_IMPORT_SCOPE, generateAiImportKey, hashAiImportKey } from './ai-import-keys.mjs'
import { planMyRaceMigration, sameSelectedGroups } from './race-my-races.mjs'
import { reviewAuthor } from './reviews.mjs'
import { generateRaceShortId } from '../shared/race-id.mjs'
import { encode, checkConstraintError } from './auth.mjs'
import {
  buildGearPhotoUrl,
  deriveGearUsage,
  gearUnavailableError,
  parseGearId,
  parseMandatoryGear,
} from './gear.mjs'

export { encode }
const DUPLICATE_RACE_MESSAGE = '该赛事已有成绩记录，请直接修正已有成绩'
function duplicateRaceError() {
  return Object.assign(Error(DUPLICATE_RACE_MESSAGE), { status: 409, code: 'duplicate' })
}
// 创建/修改成绩时由唯一索引 (user_id, race_id) 拦下的冲突统一转成 409；
// 其余唯一冲突（如旧表主键）不在个人成绩表上出现，故 23505 都按赛事重复处理。
function isUniqueViolation(error) {
  return error?.code === '23505'
}
export const RACE_SHORT_ID_MAX_ATTEMPTS = 4
// 仅 races 主键冲突（PGlite / PostgreSQL 均为 23505，约束 races_pkey，table=races）视为短码撞车可重试；
// 其它唯一冲突（如 race_import_identities、race_groups）保持原有错误语义。
export function isRacePrimaryKeyConflict(error) {
  return error?.code === '23505' && (error.constraint === 'races_pkey' || error.table === 'races')
}

// 生成赛事短码并插入；主键冲突时重新生成重试，最多 3 次重试（共 4 次尝试），仍失败抛 500。
export async function insertRaceWithShortId(attempt, {
  generate = generateRaceShortId,
  maxAttempts = RACE_SHORT_ID_MAX_ATTEMPTS,
} = {}) {
  for (let index = 0; index < maxAttempts; index += 1) {
    const id = generate()
    try {
      return await attempt(id)
    } catch (error) {
      if (!isRacePrimaryKeyConflict(error)) throw error
    }
  }
  throw Object.assign(Error('生成赛事 ID 失败，请重试。'), { status: 500 })
}

async function withTransaction(pool, fn) {
  if (typeof pool.connect !== 'function') return fn(pool)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const value = await fn(client)
    await client.query('COMMIT')
    return value
  } catch (error) {
    try { await client.query('ROLLBACK') } catch {}
    throw error
  } finally {
    client.release()
  }
}
const status = value => value === 'soon' ? 'upcoming' : value
function isoTime(value) {
  if (value === null || value === undefined) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isFinite(date.getTime()) ? date.toISOString() : String(value)
}
const MY_RACE_COLUMNS = `race_id AS "raceId",selected_groups AS "selectedGroups",
  added_at AS "addedAt",updated_at AS "updatedAt"`
function myRaceRecord(row) {
  return {
    raceId: row.raceId,
    addedAt: isoTime(row.addedAt),
    selectedGroups: Array.isArray(row.selectedGroups) ? row.selectedGroups : [],
    updatedAt: isoTime(row.updatedAt),
  }
}
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const passwordStamp = value => createHash('sha256').update(String(value)).digest()
function parseAccount(user) {
  if (!user || !/^racepro-scrypt-v1\$[a-f0-9]{32}\$[a-f0-9]{128}$/.test(user.password_hash)) return null
  const [,salt,digest] = user.password_hash.split('$')
  return {
    id:user.id,username:user.username,role:user.role,salt:Buffer.from(salt,'hex'),digest:Buffer.from(digest,'hex'),
    mustChangePassword:Boolean(user.must_change_password),passwordStamp:passwordStamp(user.password_hash),
  }
}
function reviewRecord(row) {
  return {
    id: Number(row.id),
    raceId: row.raceId,
    rating: row.rating,
    content: row.content,
    status: row.status,
    createdAt: isoTime(row.createdAt),
    updatedAt: isoTime(row.updatedAt),
  }
}
function adminReviewRecord(row) {
  return {
    id: Number(row.id),
    raceId: row.raceId,
    raceName: row.raceName,
    userId: row.userId,
    username: row.username,
    author: reviewAuthor(row.nickname, row.username),
    rating: row.rating,
    content: row.content,
    status: row.status,
    createdAt: isoTime(row.createdAt),
    updatedAt: isoTime(row.updatedAt),
  }
}
const REFRESH_REQUEST_COLUMNS = `id::text AS "requestId",race_id AS "raceId",
  requested_by AS "requestedBy",status,payload,source_name AS "sourceName",
  source_url AS "sourceUrl",error,created_at AS "createdAt",updated_at AS "updatedAt",
  applied_at AS "appliedAt"`
function refreshRequestRecord(row) {
  if (!row) return null
  return {
    requestId: row.requestId,
    raceId: row.raceId,
    requestedBy: row.requestedBy,
    status: row.status,
    payload: row.payload ?? null,
    sourceName: row.sourceName,
    sourceUrl: row.sourceUrl,
    error: row.error,
    createdAt: isoTime(row.createdAt),
    updatedAt: isoTime(row.updatedAt),
    appliedAt: isoTime(row.appliedAt),
  }
}
// 计入装备累计里程/爬升/次数的口径：训练仅 run/trail，成绩仅 finished。
const GEAR_COUNTED_TRAINING_TYPES = ['run', 'trail']
const GEAR_COUNTED_RESULT_STATUS = 'finished'
const GEAR_COUNTED_TRAINING_SQL = GEAR_COUNTED_TRAINING_TYPES.map((type) => `'${type}'`).join(',')

// 装备列表/详情的单 SQL 聚合：训练仅 run/trail，成绩仅 finished；一次查询完成，无 N+1。
const GEAR_SELECT = `SELECT g.id::text AS id,g.name,g.brand,g.model,g.category,
    to_char(g.purchase_date,'YYYY-MM-DD') AS "purchaseDate",
    g.price_cny::text AS "priceCny",
    g.lifespan_km::text AS "lifespanKm",
    g.lifespan_elevation_m AS "lifespanElevationM",
    g.status,g.notes,g.photo_key AS "photoKey",
    COALESCE(u.usage_km,0)::text AS "usageKm",
    COALESCE(u.usage_elevation_m,0)::text AS "usageElevationM",
    COALESCE(u.use_count,0)::int AS "useCount",
    g.created_at AS "createdAt",g.updated_at AS "updatedAt"
  FROM public.race_gear g
  LEFT JOIN LATERAL (
    SELECT COALESCE(sum(x.km),0) AS usage_km,
      COALESCE(sum(x.elev),0) AS usage_elevation_m,
      count(*)::int AS use_count
    FROM (
      SELECT t.distance_km AS km,t.elevation_gain_m AS elev
      FROM public.race_trainings t
      WHERE t.gear_id=g.id AND t.user_id=g.user_id AND t.training_type IN (${GEAR_COUNTED_TRAINING_SQL})
      UNION ALL
      SELECT r.net_distance_km AS km,r.elevation_gain_m AS elev
      FROM public.race_results r
      WHERE r.gear_id=g.id AND r.user_id=g.user_id AND r.status='${GEAR_COUNTED_RESULT_STATUS}'
    ) x
  ) u ON true`

function gearRecord(row) {
  const lifespanKm = row.lifespanKm === null || row.lifespanKm === undefined ? null : Number(row.lifespanKm)
  const lifespanElevationM = row.lifespanElevationM === null || row.lifespanElevationM === undefined
    ? null : Number(row.lifespanElevationM)
  const usage = deriveGearUsage({
    usageKm: Number(row.usageKm) || 0,
    usageElevationM: Number(row.usageElevationM) || 0,
    lifespanKm,
    lifespanElevationM,
  })
  const photoKey = typeof row.photoKey === 'string' ? row.photoKey : ''
  return {
    id: row.id,
    name: row.name,
    brand: row.brand,
    model: row.model,
    category: row.category,
    purchaseDate: row.purchaseDate === undefined ? null : row.purchaseDate,
    priceCny: row.priceCny === null || row.priceCny === undefined ? null : Number(row.priceCny),
    lifespanKm,
    lifespanElevationM,
    status: row.status,
    notes: row.notes,
    photoKey,
    photoUrl: buildGearPhotoUrl(photoKey),
    usageKm: usage.usageKm,
    usageElevationM: usage.usageElevationM,
    useCount: Number(row.useCount) || 0,
    remainingKm: usage.remainingKm,
    lifespanPercent: usage.lifespanPercent,
    wearState: usage.wearState,
    createdAt: isoTime(row.createdAt),
    updatedAt: isoTime(row.updatedAt),
  }
}

function gearUsageItem(row) {
  const numberOrNull = (value) => value === null || value === undefined || value === '' ? null : Number(value)
  if (row.kind === 'training') {
    return {
      kind: 'training',
      id: row.id,
      date: row.date ?? null,
      type: row.type,
      distanceKm: numberOrNull(row.distanceKm),
      durationMin: numberOrNull(row.durationMin),
      elevationGainM: numberOrNull(row.elevationGainM),
      rpe: numberOrNull(row.rpe),
      notes: row.notes ?? '',
      counted: GEAR_COUNTED_TRAINING_TYPES.includes(row.type),
    }
  }
  return {
    kind: 'result',
    id: row.id,
    date: row.date ?? null,
    raceId: row.raceId ?? null,
    raceName: row.raceName ?? '',
    raceType: row.raceType ?? null,
    groupName: row.groupName ?? '',
    netTime: row.netTime ?? null,
    finishTime: row.finishTime ?? null,
    netDistanceKm: numberOrNull(row.netDistanceKm),
    elevationGainM: numberOrNull(row.elevationGainM),
    status: row.resultStatus,
    counted: row.resultStatus === GEAR_COUNTED_RESULT_STATUS,
  }
}

function trainingColumns(alias) {
  const c = (column) => `${alias}.${column}`
  return `${c('id')}::text AS id,to_char(${c('training_date')},'YYYY-MM-DD') AS date,
    ${c('training_type')} AS type,${c('distance_km')}::text AS "distanceKm",
    ${c('duration_min')} AS "durationMin",${c('elevation_gain_m')} AS "elevationGainM",
    ${c('rpe')},${c('notes')},${c('gear_id')}::text AS "gearId",
    ${c('created_at')} AS "createdAt",${c('updated_at')} AS "updatedAt"`
}

function resultColumns(alias) {
  const c = (column) => `${alias}.${column}`
  return `${c('id')}::text AS id,${c('race_id')} AS "raceId",${c('race_name')} AS "raceName",
    ${c('race_type')} AS "raceType",to_char(${c('event_date')},'YYYY-MM-DD') AS "eventDate",
    ${c('group_name')} AS "groupName",${c('standard_group')} AS "standardGroup",${c('bib_no')} AS "bibNo",
    to_char(${c('finish_time')},'HH24:MI:SS') AS "finishTime",
    to_char(${c('gun_time')},'HH24:MI:SS') AS "gunTime",
    to_char(${c('net_time')},'HH24:MI:SS') AS "netTime",
    ${c('net_distance_km')}::text AS "netDistanceKm",
    ${c('elevation_gain_m')}::text AS "elevationGainM",
    ${c('elevation_loss_m')}::text AS "elevationLossM",
    ${c('track_key')} AS "trackKey",${c('track_name')} AS "trackName",${c('itra_score')} AS "itraScore",
    ${c('gear_id')}::text AS "gearId",
    ${c('rank_overall_gun')} AS "rankOverallGun",
    CASE WHEN ${c('race_type')} IS DISTINCT FROM 'trail' THEN COALESCE(${c('rank_overall_net')}, ${c('rank_overall')}) ELSE ${c('rank_overall_net')} END AS "rankOverallNet",
    ${c('rank_gender_gun')} AS "rankGenderGun",
    CASE WHEN ${c('race_type')} IS DISTINCT FROM 'trail' THEN COALESCE(${c('rank_gender_net')}, ${c('rank_gender')}) ELSE ${c('rank_gender_net')} END AS "rankGenderNet",
    ${c('total_overall')} AS "totalOverall",
    ${c('total_gender')} AS "totalGender",
    ${c('total_group')} AS "totalGroup",
    ${c('rank_overall')} AS "rankOverall",
    ${c('rank_gender')} AS "rankGender",${c('rank_group')} AS "rankGroup",${c('status')},${c('notes')},${c('source')},
    ${c('source_note')} AS "sourceNote",${c('source_url')} AS "sourceUrl",${c('verified')},
    ${c('created_at')} AS "createdAt",${c('updated_at')} AS "updatedAt"`
}

async function save(client, id, payload, create, options = {}) {
  const r = JSON.parse(payload)
  const f = r.form
  const args = [id,r.name,r.type,status(r.status),r.series,r.date,r.location,r.region,r.distance,
    r.elevation,r.scale,r.subtitle,r.description,(r.deadline.length===10?r.deadline+'T00:00':r.deadline)+'+08:00',r.source,f.capacity || null,r.deadline.replace('T',' ')]
  await client.query(create ? `
    INSERT INTO races(id,name,name_norm,race_type,status,series,event_date,location,region,distance,
      elevation,scale_text,subtitle,description,deadline,deadline_text,source_name,scale_count)
    VALUES($1,$2::text,lower($2::text),$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$17,$15,$16)`
    : `UPDATE races SET name=$2::text,name_norm=lower($2::text),race_type=$3,status=$4,series=$5,event_date=$6,
      location=$7,region=$8,distance=$9,elevation=$10,scale_text=$11,subtitle=$12,description=$13,
      deadline=$14,deadline_text=$17,source_name=$15,scale_count=$16,
      updated_at=now() WHERE id=$1`, args)
  await client.query(`INSERT INTO race_editor(race_id,organizer,register_start,method,fee,official_url,source_url,note,organizations,register_start_at,review_status,recommendation_stars)
    VALUES($1,$2,$3::timestamp::date,$4,$5,$6,$7,$8,$9,
      CASE WHEN $10::boolean THEN $3::timestamp END,$11,$12) ON CONFLICT(race_id) DO UPDATE SET
    organizer=$2,register_start=excluded.register_start,method=$4,fee=$5,official_url=$6,source_url=$7,note=$8,organizations=$9,register_start_at=excluded.register_start_at,
    review_status=excluded.review_status,recommendation_stars=excluded.recommendation_stars`,
    [id,f.organizer,f.registerStart || null,f.method,f.fee,f.officialUrl,f.sourceUrl,f.note,Object.fromEntries(["certifier","guidance","host","operator","coOrganizer","titleSponsor","partners","expoVenue"].map(k=>[k,f[k]])),Boolean(f.registerStart?.includes('T')),f.reviewStatus || 'unreviewed',f.recommendationStars || null])
  const {rows:existing} = await client.query(
    'SELECT id,code,name FROM race_groups WHERE race_id=$1 ORDER BY sort_order FOR UPDATE',[id])
  const existingByCode = new Map(existing.map(group => [group.code, group]))
  for (const group of existing) {
    const temporary = '__editing__' + group.id
    await client.query('UPDATE race_groups SET code=$2,name=$2 WHERE id=$1',[group.id,temporary])
  }
  const planned = planGroupCodes(f.groups, existing, Boolean(options.generateCodes))
  const codes = planned.map(item => item.code)
  const keptIds = new Set()
  for (const [i,g] of f.groups.entries()) {
    const code = codes[i]
    if (codes.slice(0, i).some(c => c.toLowerCase() === code.toLowerCase()))
      throw Object.assign(Error('Duplicate group code'), {status:422})
    const { qualifying,experience,other,teamFee,specialFee,itraPoints,utmbPoints,extraPoints,earlyBirdUntil,description } = g
    const normalizedDesc = cleanGroupDescription(description, g)
    const mergedItraPoints = cleanPoints(String(itraPoints || '').trim() ||
      cleanPoints(g?.itra) ||
      cleanPoints(groupPointsFromDescription({ description: normalizedDesc || description }, 'itraPoints')))
    const values = [code,g.name,g.distance,g.elevation,status(g.status),g.cutoff,g.startTime,g.fee,g.capacity,
      { qualifying,experience,other,earlyBirdUntil,description: normalizedDesc },i,g.earlyBirdFee,
      { actualDistance:g.actualDistance,teamFee,specialFee,itraPoints:mergedItraPoints,utmbPoints,extraPoints }]
    const previous = planned[i].existingIndex >= 0 && !keptIds.has(existing[planned[i].existingIndex].id)
      ? existing[planned[i].existingIndex]
      : existingByCode.get(code)
    if (previous && !keptIds.has(previous.id)) {
      keptIds.add(previous.id)
      await client.query(`UPDATE race_groups SET code=$2,name=$3,distance=$4,elevation=$5,status=$6,
        cutoff=$7,start_time=$8,fee=$9,capacity=$10,
        requirements=$11::jsonb,sort_order=$12,
        early_bird_fee=$13,editor_options=$14 WHERE id=$1`, [previous.id,...values])
    } else {
      await client.query(`INSERT INTO race_groups(race_id,code,name,distance,elevation,status,cutoff,start_time,
        fee,capacity,requirements,sort_order,early_bird_fee,editor_options)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`, [id,...values])
    }
  }
  const removed = existing.filter(g => !keptIds.has(g.id)).map(g => g.id)
  if (removed.length) {
    const linked = await client.query(`SELECT 1 FROM registration_windows WHERE group_id=ANY($1::uuid[])
      UNION ALL SELECT 1 FROM status_history WHERE group_id=ANY($1::uuid[])
      UNION ALL SELECT 1 FROM subscriptions WHERE current_group_id=ANY($1::uuid[]) LIMIT 1`,[removed])
    if (linked.rowCount) throw Object.assign(Error('组别已有报名窗口、历史或订阅，无法移除或更改编码。'),{status:409})
  }
  await client.query('DELETE FROM race_groups WHERE race_id=$1 AND NOT(code=ANY($2::text[]))',[id,codes])
}

export function isolatedStore(pool, reads, allowSetup) {
  async function importRaceAttempt({ id, payload, identityKey, sourceName, sourceUrl, generateCodes = false }) {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [identityKey])
      let raceId = (await client.query(
        'SELECT race_id FROM race_import_identities WHERE identity_key=$1 FOR UPDATE', [identityKey],
      )).rows[0]?.race_id
      const incoming = JSON.parse(payload)
      if (!raceId) {
        const possible = await client.query(`SELECT id FROM races
          WHERE lower(name)=lower($1) AND event_date=$2::date AND lower(coalesce(location,''))=lower($3)
          ORDER BY id LIMIT 2`, [incoming.name, incoming.date, incoming.location])
        if (possible.rows.length > 1) throw Object.assign(Error('Ambiguous race identity'), { status: 409 })
        raceId = possible.rows[0]?.id || id
        if (possible.rows[0]) await client.query(
          'INSERT INTO race_import_identities(identity_key,race_id) VALUES($1,$2) ON CONFLICT(identity_key) DO NOTHING',
          [identityKey, raceId],
        )
      }
      await client.query('SELECT id FROM races WHERE id=$1 FOR UPDATE', [raceId])
      const existing = await reads.find(raceId, true, client)
      let next = incoming
      let conflicts = false
      const conflictFields = new Set()
      if (existing) {
        const current = JSON.parse(existing.payload)
        const currentSource = (await client.query('SELECT source_name FROM races WHERE id=$1', [raceId])).rows[0]?.source_name || ''
        const manualSource = existing.review_status === 'reviewed' || !/ai|抓取|检索/i.test(currentSource)
        const priorValues = nonEmptyFields(current.form)
        const observations = nonEmptyFields(incoming.form)
        const priorEvidence = await client.query(`SELECT field_name,source_name,observed_value,accepted,protected
          FROM race_import_evidence WHERE race_id=$1 ORDER BY observed_at DESC`, [raceId])
        for (const [field, value] of Object.entries(priorValues)) {
          const existingField = priorEvidence.rows.filter(row => row.field_name === field)
          if (manualSource && !existingField.some(row => row.protected)) {
            await client.query('UPDATE race_import_evidence SET accepted=false WHERE race_id=$1 AND field_name=$2', [raceId,field])
            await client.query(`INSERT INTO race_import_evidence
              (race_id,field_name,source_name,source_url,observed_value,accepted,protected)
              VALUES($1,$2,'人工录入',$3,$4::jsonb,true,true)`, [raceId,field,current.form.sourceUrl || null,JSON.stringify(value)])
          } else if (!manualSource && !existingField.length) {
            await client.query(`INSERT INTO race_import_evidence
              (race_id,field_name,source_name,source_url,observed_value,accepted,protected)
              VALUES($1,$2,$3,$4,$5::jsonb,true,false)`, [raceId,field,currentSource || '历史记录',current.form.sourceUrl || null,JSON.stringify(value)])
          }
        }
        const completeEvidence = await client.query(`SELECT field_name,source_name,observed_value,accepted,protected
          FROM race_import_evidence WHERE race_id=$1 ORDER BY observed_at DESC`, [raceId])
        const protectedFields = new Set(completeEvidence.rows.filter(row => row.protected).map(row => row.field_name))
        for (const [field, value] of Object.entries(observations)) {
          if (hasSourceConflict(completeEvidence.rows, field, value, sourceName)) {
            conflicts = true
            conflictFields.add(field)
          }
          if (protectedFields.has(field) && priorValues[field] !== undefined && JSON.stringify(priorValues[field]) !== JSON.stringify(value)) {
            conflicts = true
            conflictFields.add(field)
          }
        }
        const form = mergeScrapedForm(current.form, incoming.form)
        if (Array.isArray(form.groups) && form.groups.length) {
          form.category = form.groups.map(group => group.name).join(' / ')
          form.distance = form.groups.map(group => group.distance).filter(Boolean).join(' / ') || form.distance
          form.elevation = form.groups[0].elevation || form.elevation
          const prices = form.groups.flatMap(group => [group.earlyBirdFee,group.fee]).filter(Boolean).map(Number)
          if (prices.length) form.fee = String(Math.min(...prices))
          const capacities = form.groups.map(group => Number(group.capacity)).filter(value => Number.isFinite(value) && value > 0)
          if (capacities.length) form.capacity = String(capacities.reduce((sum, value) => sum + value, 0))
        }
        next = { ...current, ...incoming, form }
        Object.assign(next, {
          name: form.name, type: form.type, status: form.status, date: form.date,
          series: form.category || incoming.series, location: form.location,
          distance: form.distance, distanceShort: form.distance, elevation: form.elevation,
          deadline: form.deadline, deadlineText: form.deadline, description: form.description,
          source: form.sourceType, subtitle: [form.organizer,form.location].filter(Boolean).join(' · '),
        })
        for (const field of protectedFields) {
          const [root, ...path] = field.split('.')
          if (root !== 'groups') {
            if (root === 'reviewStatus') next.form[root] = current.form[root] || 'auto_fetched'
            else next.form[root] = current.form[root]
          }
          else if (path.length === 2 && current.form.groups?.[Number(path[0])])
            next.form.groups[Number(path[0])][path[1]] = current.form.groups[Number(path[0])][path[1]]
        }
        if (generateCodes) {
          next.form.groups = next.form.groups.map((group, i) => {
            const { code, ...rest } = group
            return { ...rest, code: incoming.form.groups?.[i]?.code || '' }
          })
          const codes = carryGroupCodes(current.form.groups, next.form.groups)
          next.form.groups = next.form.groups.map((group, i) => ({ ...group, code: codes[i] }))
        }
      }
      const existingRace = Boolean(existing)
      await save(client, raceId, JSON.stringify(next), !existingRace, { generateCodes })
      await client.query(`INSERT INTO race_import_identities(identity_key,race_id) VALUES($1,$2)
        ON CONFLICT(identity_key) DO UPDATE SET race_id=excluded.race_id`, [identityKey, raceId])
      const evidenceValues = observedFields(incoming.form)
      for (const [field, value] of Object.entries(evidenceValues)) {
        if (value !== '' && value != null)
          await client.query('UPDATE race_import_evidence SET accepted=false WHERE race_id=$1 AND field_name=$2', [raceId, field])
        await client.query(`INSERT INTO race_import_evidence
          (race_id,field_name,source_name,source_url,observed_value,accepted)
          VALUES($1,$2,$3,$4,$5::jsonb,$6)`, [raceId, field, sourceName, sourceUrl || null,
          JSON.stringify(value), value !== '' && value != null && !conflictFields.has(field)])
      }
      if (existing) await client.query(`UPDATE race_editor SET review_status=$2,version=version+1 WHERE race_id=$1`,
        [raceId, conflicts ? 'needs_review' : 'auto_fetched'])
      const row = await reads.find(raceId, true, client)
      await client.query('COMMIT')
      return row
    } catch (error) {
      await client.query('ROLLBACK')
      if (isRacePrimaryKeyConflict(error)) throw error
      if (error.code === '23505') throw Object.assign(Error('Concurrent race identity import; retry'), { status: 409 })
      throw error
    } finally {
      client.release()
    }
  }
  // 幂等导入：identityKey 命中既有赛事时走更新（新生成的短码不使用），仅新建赛事时用短码并做冲突重试。
  async function importRace(params) {
    return insertRaceWithShortId(id => importRaceAttempt({ ...params, id }))
  }
  // 单个事务内的赛事写入；返回 null 表示版本条件不满足（由调用方回滚并决定响应）。
  async function writeOnClient(client, id, value, version, visibility) {
    if (version) {
      await client.query('SELECT id FROM races WHERE id=$1 FOR UPDATE',[id])
      await client.query('INSERT INTO race_editor(race_id) VALUES($1) ON CONFLICT DO NOTHING',[id])
      const result = await client.query(`UPDATE race_editor SET version=version+1,
        hidden=coalesce($3::boolean,hidden) WHERE race_id=$1 AND version=$2`,
        [id,version,visibility ? Boolean(value) : null])
      if (!result.rowCount) return null
    }
    const oldRow = !visibility && version ? await reads.find(id, true, client) : null
    if (!visibility) await save(client,id,value,!version)
    if (!visibility) {
      const nextPayload = JSON.parse(value)
      const oldForm = oldRow ? JSON.parse(oldRow.payload).form : null
      const sourceName = oldForm
        ? '人工编辑'
        : (/人工|manual/i.test(nextPayload.form.sourceType || '') ? '人工录入' : '')
      if (sourceName) {
        const oldFields = nonEmptyFields(oldForm)
        const nextFields = nonEmptyFields(nextPayload.form)
        for (const [field, observed] of Object.entries(nextFields)) {
          if (oldForm && JSON.stringify(oldFields[field]) === JSON.stringify(observed)) continue
          await client.query('UPDATE race_import_evidence SET accepted=false WHERE race_id=$1 AND field_name=$2', [id,field])
          await client.query(`INSERT INTO race_import_evidence
            (race_id,field_name,source_name,source_url,observed_value,accepted,protected)
            VALUES($1,$2,$3,$4,$5::jsonb,true,true)`, [id,field,sourceName,nextPayload.form.sourceUrl || null,JSON.stringify(observed)])
        }
      }
    }
    return reads.find(id,true,client)
  }
  function mapRaceWriteError(error) {
    if (['22003','22007','23514','22008'].includes(error.code)) return Object.assign(Error('请检查日期和数字范围。'),{status:422})
    if (isRacePrimaryKeyConflict(error)) return error
    if (error.code === '23505') return Object.assign(Error('Duplicate name or code'), {status:422})
    return error
  }
  async function write(id, value, version, visibility) {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const row = await writeOnClient(client, id, value, version, visibility)
      if (!row) {
        await client.query('ROLLBACK')
        return
      }
      await client.query('COMMIT')
      return row
    } catch (error) {
      await client.query('ROLLBACK')
      throw mapRaceWriteError(error)
    } finally {
      client.release()
    }
  }
  async function listMyRaceRows(userId) {
    const { rows } = await pool.query(`SELECT ${MY_RACE_COLUMNS}
      FROM public.race_my_races WHERE user_id=$1 ORDER BY added_at DESC, id DESC`, [userId])
    return rows.map(myRaceRecord)
  }
  async function findMyRaceRow(userId, raceId) {
    const { rows } = await pool.query(`SELECT ${MY_RACE_COLUMNS}
      FROM public.race_my_races WHERE user_id=$1 AND race_id=$2`, [userId, raceId])
    return rows[0] ? myRaceRecord(rows[0]) : null
  }
  async function findGearRow(userId, id) {
    const gearId = parseGearId(id)
    if (!gearId) return null
    const { rows } = await pool.query(`${GEAR_SELECT} WHERE g.id=$1 AND g.user_id=$2`, [gearId, userId])
    return rows[0] ? gearRecord(rows[0]) : null
  }
  return {
    ...reads, allowSetup,
    importRace,
    async importEvidence(id) {
      const { rows } = await pool.query(`SELECT field_name,source_name,source_url,observed_value,observed_at,accepted,protected
        FROM race_import_evidence WHERE race_id=$1 ORDER BY field_name,observed_at DESC`, [id])
      return rows
    },
    async resolveImportEvidence(id, choice) {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        await client.query('SELECT id FROM races WHERE id=$1 FOR UPDATE', [id])
        const { rows } = await client.query(`SELECT observed_value FROM race_import_evidence
          WHERE race_id=$1 AND field_name=$2 AND source_name=$3 AND observed_value=$4::jsonb
          ORDER BY observed_at DESC LIMIT 1 FOR UPDATE`, [id, choice.field, choice.source, JSON.stringify(choice.value)])
        if (!rows.length) { await client.query('ROLLBACK'); return null }
        const row = await reads.find(id, true, client)
        if (!row) { await client.query('ROLLBACK'); return null }
        const payload = JSON.parse(row.payload)
        const value = rows[0].observed_value
        const parts = choice.field.split('.')
        if (parts[0] === 'groups' && parts.length === 3 && payload.form.groups[Number(parts[1])])
          payload.form.groups[Number(parts[1])][parts[2]] = value
        else if (parts.length === 1 && parts[0] in payload.form) payload.form[parts[0]] = value
        else throw Object.assign(Error('Unsupported evidence field'), { status: 422 })
        payload.form.reviewStatus = 'reviewed'
        // save() persists the top-level fields, so keep them in sync with form.
        Object.assign(payload, {
          name: payload.form.name, type: payload.form.type, status: payload.form.status,
          date: payload.form.date, series: payload.form.category || payload.series,
          location: payload.form.location, distance: payload.form.distance,
          distanceShort: payload.form.distance, elevation: payload.form.elevation,
          deadline: payload.form.deadline,
          deadlineText: payload.form.deadlineText || payload.form.deadline,
          description: payload.form.description,
          source: payload.form.sourceType || payload.source,
          subtitle: [payload.form.organizer, payload.form.location].filter(Boolean).join(' · '),
        })
        await save(client, id, JSON.stringify(payload), false)
        await client.query('UPDATE race_import_evidence SET accepted=false,protected=false WHERE race_id=$1 AND field_name=$2', [id, choice.field])
        await client.query(`UPDATE race_import_evidence SET accepted=true,protected=(source_name IN ('人工录入','人工编辑')) WHERE race_id=$1 AND field_name=$2
          AND source_name=$3 AND observed_value=$4::jsonb`, [id, choice.field, choice.source, JSON.stringify(choice.value)])
        await client.query("UPDATE race_editor SET review_status='reviewed',version=version+1 WHERE race_id=$1", [id])
        const updated = await reads.find(id, true, client)
        await client.query('COMMIT')
        return updated
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      } finally { client.release() }
    },
    createRace: (payload) => insertRaceWithShortId(id => write(id, payload)),
    update: (visibility,value,now,id,version) => write(id,value,version,visibility),
    // 赛事刷新请求：同一赛事最多一个 pending/ready 请求（部分唯一索引兜底并发）。
    async createRefreshRequest(raceId, requestedBy) {
      try {
        const { rows } = await pool.query(
          `INSERT INTO public.race_refresh_requests(race_id,requested_by) VALUES($1,$2)
           RETURNING ${REFRESH_REQUEST_COLUMNS}`, [raceId, requestedBy])
        return { request: refreshRequestRecord(rows[0]), reused: false }
      } catch (error) {
        if (error.code === '23503') return { request: null, reused: false }
        if (error.code !== '23505') throw error
      }
      const { rows } = await pool.query(
        `SELECT ${REFRESH_REQUEST_COLUMNS} FROM public.race_refresh_requests
         WHERE race_id=$1 AND status IN ('pending','ready')
         ORDER BY created_at ASC, id ASC LIMIT 1`, [raceId])
      if (!rows.length) throw Object.assign(Error('并发请求冲突，请重试'), { status: 409 })
      return { request: refreshRequestRecord(rows[0]), reused: true }
    },
    async findRefreshRequest(raceId, requestId) {
      if (!UUID_PATTERN.test(String(requestId || ''))) return null
      const { rows } = await pool.query(
        `SELECT ${REFRESH_REQUEST_COLUMNS} FROM public.race_refresh_requests
         WHERE id=$1 AND race_id=$2`, [requestId, raceId])
      return refreshRequestRecord(rows[0])
    },
    async listRefreshRequests(status) {
      const { rows } = await pool.query(
        `SELECT ${REFRESH_REQUEST_COLUMNS} FROM public.race_refresh_requests
         WHERE status=$1 ORDER BY created_at ASC, id ASC`, [status])
      return rows.map(refreshRequestRecord)
    },
    async updateRefreshRequestResult(raceId, requestId, { status, payload, sourceName, sourceUrl, error }) {
      if (!UUID_PATTERN.test(String(requestId || ''))) return null
      const { rows } = await pool.query(
        `UPDATE public.race_refresh_requests
         SET status=$3,payload=$4::jsonb,source_name=$5,source_url=$6,error=$7,updated_at=now()
         WHERE id=$1 AND race_id=$2 AND status IN ('pending','ready')
         RETURNING ${REFRESH_REQUEST_COLUMNS}`,
        [requestId, raceId, status, payload == null ? null : JSON.stringify(payload), sourceName, sourceUrl, error])
      return refreshRequestRecord(rows[0])
    },
    async dismissRefreshRequest(raceId, requestId) {
      if (!UUID_PATTERN.test(String(requestId || ''))) return null
      const updated = await pool.query(
        `UPDATE public.race_refresh_requests SET status='dismissed',updated_at=now()
         WHERE id=$1 AND race_id=$2 AND status IN ('pending','ready')
         RETURNING ${REFRESH_REQUEST_COLUMNS}`, [requestId, raceId])
      if (updated.rows.length) return refreshRequestRecord(updated.rows[0])
      const { rows } = await pool.query(
        `SELECT ${REFRESH_REQUEST_COLUMNS} FROM public.race_refresh_requests
         WHERE id=$1 AND race_id=$2`, [requestId, raceId])
      return refreshRequestRecord(rows[0])
    },
    // 覆盖赛事与置 applied 在同一事务内完成：任一失败回滚，不留半成品。
    async applyRefreshRequest({ raceId, requestId, payload, version }) {
      if (!UUID_PATTERN.test(String(requestId || ''))) return { error: 'not_found' }
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        const { rows } = await client.query(
          `SELECT status FROM public.race_refresh_requests WHERE id=$1 AND race_id=$2 FOR UPDATE`,
          [requestId, raceId])
        if (!rows.length) {
          await client.query('ROLLBACK')
          return { error: 'not_found' }
        }
        if (rows[0].status !== 'ready') {
          await client.query('ROLLBACK')
          return { error: 'not_ready' }
        }
        const exists = await client.query('SELECT id FROM races WHERE id=$1 FOR UPDATE', [raceId])
        if (!exists.rowCount) {
          await client.query('ROLLBACK')
          return { error: 'not_found' }
        }
        const row = await writeOnClient(client, raceId, payload, version, false)
        if (!row) {
          await client.query('ROLLBACK')
          return { error: 'conflict' }
        }
        await client.query(
          `UPDATE public.race_refresh_requests SET status='applied',applied_at=now(),updated_at=now()
           WHERE id=$1 AND race_id=$2`, [requestId, raceId])
        await client.query('COMMIT')
        return { row }
      } catch (error) {
        await client.query('ROLLBACK')
        throw mapRaceWriteError(error)
      } finally {
        client.release()
      }
    },
    async profile(id) {
      const { rows } = await pool.query(`SELECT nickname,avatar,
        real_name AS "realName",phone,gender,age,height,id_card AS "idCard",address,
        emergency_contact_name AS "emergencyContactName",
        emergency_contact_phone AS "emergencyContactPhone",
        itra_id AS "itraId",itra_index AS "itraIndex",
        itra_performance_score AS "itraPerformanceScore"
        FROM racepro_profiles WHERE user_id=$1`, [id])
      return rows[0] || null
    },
    async saveProfile(id, profile = {}) {
      let rows
      try {
        ;({ rows } = await pool.query(`INSERT INTO racepro_profiles(user_id,nickname,avatar,
          real_name,phone,gender,age,height,id_card,address,emergency_contact_name,emergency_contact_phone,
          itra_id,itra_index,itra_performance_score)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
        ON CONFLICT(user_id) DO UPDATE SET nickname=excluded.nickname,avatar=excluded.avatar,
          real_name=excluded.real_name,phone=excluded.phone,gender=excluded.gender,age=excluded.age,
          height=excluded.height,id_card=excluded.id_card,address=excluded.address,
          emergency_contact_name=excluded.emergency_contact_name,
          emergency_contact_phone=excluded.emergency_contact_phone,
          itra_id=excluded.itra_id,itra_index=excluded.itra_index,
          itra_performance_score=excluded.itra_performance_score,updated_at=now()
        RETURNING nickname,avatar,real_name AS "realName",phone,gender,age,height,
          id_card AS "idCard",address,emergency_contact_name AS "emergencyContactName",
          emergency_contact_phone AS "emergencyContactPhone",
          itra_id AS "itraId",itra_index AS "itraIndex",
          itra_performance_score AS "itraPerformanceScore"`,
        [id, profile.nickname || '', profile.avatar || '', profile.realName || '', profile.phone || '',
          profile.gender || '', profile.age ?? null, profile.height ?? null, profile.idCard || '',
          profile.address || '', profile.emergencyContactName || '', profile.emergencyContactPhone || '',
          profile.itraId || '', profile.itraIndex ?? null, profile.itraPerformanceScore ?? null]))
      } catch (error) {
        throw checkConstraintError(error, '个人资料不符合格式要求，请检查后重试。')
      }
      return rows[0]
    },
    async raceTypeById(raceId) {
      if (typeof raceId !== 'string' || !raceId || raceId.length > 200) return null
      const { rows } = await pool.query('SELECT race_type FROM races WHERE id=$1', [raceId])
      return rows[0] || null
    },
    async listResults(userId, raceId) {
      const filter = typeof raceId === 'string' && raceId.trim() ? raceId.trim() : null
      const { rows } = await pool.query(`SELECT ${resultColumns('r')},gr.name AS "gearName"
        FROM public.race_results r LEFT JOIN public.race_gear gr ON gr.id=r.gear_id
        WHERE r.user_id=$1${filter ? ' AND r.race_id=$2' : ''}
        ORDER BY r.event_date DESC NULLS LAST, r.created_at DESC`, filter ? [userId, filter] : [userId])
      return rows.map((row) => ({ ...row, trackFileUrl: row.trackKey ? `/api/v1/results/${row.id}/track/file` : '' }))
    },
    async createResult(userId, input) {
      const raceId = typeof input.raceId === 'string' && input.raceId !== '' ? input.raceId : null
      // 来源字段由服务端 resolveResultSource 计算；缺省时保持旧行为 manual/''/false。
      const source = ['manual','ai_import','web_import'].includes(input.source) ? input.source : 'manual'
      const sourceUrl = typeof input.sourceUrl === 'string' ? input.sourceUrl : ''
      const sourceNote = typeof input.sourceNote === 'string' ? input.sourceNote : ''
      const verified = Boolean(input.verified)
      let row
      try {
        row = await withTransaction(pool, async (client) => {
          // 事务性预检查给出明确的 409；并发窗口由 (user_id, race_id) 部分唯一索引兜底。
          if (raceId) {
            const { rows: existing } = await client.query(
              'SELECT id FROM public.race_results WHERE user_id=$1 AND race_id=$2 LIMIT 1',
              [userId, raceId],
            )
            if (existing.length) throw duplicateRaceError()
          }
          const { rows } = await client.query(`INSERT INTO public.race_results AS r(user_id,race_id,race_name,race_type,event_date,
              group_name,bib_no,finish_time,gun_time,net_time,
              net_distance_km,elevation_gain_m,elevation_loss_m,track_key,track_name,
              rank_overall,rank_gender,rank_group,status,notes,source,source_note,itra_score,rank_overall_gun,rank_overall_net,rank_gender_gun,rank_gender_net,total_overall,total_gender,total_group,source_url,verified,standard_group,gear_id)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8::interval,$9::interval,$10::interval,
              $11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$29,$30,$21,$22,$23,$24,$25,$26,$27,$28,$31,$32,$33,$34)
            RETURNING ${resultColumns('r')},(SELECT gr.name FROM public.race_gear gr WHERE gr.id=r.gear_id) AS "gearName"`,
            [userId, input.raceId, input.raceName, input.raceType, input.eventDate, input.groupName, input.bibNo,
              input.finishTime, input.gunTime, input.netTime,
              input.netDistanceKm, input.elevationGainM, input.elevationLossM, input.trackKey, input.trackName,
              input.rankOverall, input.rankGender, input.rankGroup, input.status, input.notes, input.itraScore,
              input.rankOverallGun ?? null, input.rankOverallNet ?? null, input.rankGenderGun ?? null, input.rankGenderNet ?? null, input.totalOverall ?? null, input.totalGender ?? null, input.totalGroup ?? null,
              source, sourceNote, sourceUrl, verified, input.standardGroup ?? null, input.gearId ?? null])
          return rows[0]
        })
      } catch (error) {
        if (isUniqueViolation(error)) throw duplicateRaceError()
        throw checkConstraintError(error, '成绩数据不符合格式要求，请检查数值范围。')
      }
      return { ...row, trackFileUrl: row.trackKey ? `/api/v1/results/${row.id}/track/file` : '' }
    },
    async findResult(userId, id) {
      if (!/^\d+$/.test(String(id))) return null
      const { rows } = await pool.query(`SELECT ${resultColumns('r')},gr.name AS "gearName"
        FROM public.race_results r LEFT JOIN public.race_gear gr ON gr.id=r.gear_id
        WHERE r.id=$1 AND r.user_id=$2`, [id, userId])
      return rows[0] ? { ...rows[0], trackFileUrl: rows[0].trackKey ? `/api/v1/results/${rows[0].id}/track/file` : '' } : null
    },
    async updateResult(userId, id, input, fields = Object.keys(input)) {
      if (!/^\d+$/.test(String(id))) return null
      const columns = {
        raceId: 'race_id', raceName: 'race_name', raceType: 'race_type', eventDate: 'event_date',
        groupName: 'group_name', standardGroup: 'standard_group', bibNo: 'bib_no', finishTime: 'finish_time', gunTime: 'gun_time', netTime: 'net_time',
        netDistanceKm: 'net_distance_km', elevationGainM: 'elevation_gain_m', elevationLossM: 'elevation_loss_m',
        trackKey: 'track_key', trackName: 'track_name', itraScore: 'itra_score', rankOverall: 'rank_overall',
        rankGender: 'rank_gender', rankGroup: 'rank_group', rankOverallGun: 'rank_overall_gun',
        rankOverallNet: 'rank_overall_net', rankGenderGun: 'rank_gender_gun', rankGenderNet: 'rank_gender_net',
        totalOverall: 'total_overall', totalGender: 'total_gender', totalGroup: 'total_group', status: 'status', notes: 'notes',
        source: 'source', sourceNote: 'source_note', sourceUrl: 'source_url', verified: 'verified',
        gearId: 'gear_id',
      }
      const keys = [...new Set(fields)].filter(key => Object.hasOwn(columns, key))
      const assignments = keys.map((key, i) => `${columns[key]}=$${i + 3}`)
      assignments.push("updated_at=GREATEST(date_trunc('milliseconds', clock_timestamp()), date_trunc('milliseconds', updated_at) + interval '1 millisecond')")
      let rows
      try {
        ;({ rows } = await pool.query(`WITH updated AS (
          UPDATE public.race_results SET ${assignments.join(',')} WHERE id=$1 AND user_id=$2
          RETURNING *
        )
        SELECT ${resultColumns('r')},gr.name AS "gearName"
        FROM updated r LEFT JOIN public.race_gear gr ON gr.id=r.gear_id`, [id, userId, ...keys.map(key => input[key])]))
      } catch (error) {
        // 修改 raceId 撞到同一用户已有赛事的唯一索引时同样返回 409，不泄漏 500。
        if (isUniqueViolation(error)) throw duplicateRaceError()
        throw checkConstraintError(error, '成绩数据不符合格式要求，请检查数值范围。')
      }
      return rows[0] ? { ...rows[0], trackFileUrl: rows[0].trackKey ? `/api/v1/results/${rows[0].id}/track/file` : '' } : null
    },
    async setResultTrack(userId, id, trackKey, trackName) {
      if (!/^\d+$/.test(String(id))) return null
      const { rows } = await pool.query(`WITH updated AS (
          UPDATE public.race_results
          SET track_key=$3,track_name=$4,updated_at=GREATEST(date_trunc('milliseconds', clock_timestamp()), date_trunc('milliseconds', updated_at) + interval '1 millisecond')
          WHERE id=$1 AND user_id=$2 AND race_type='trail'
          RETURNING *
        )
        SELECT ${resultColumns('r')},gr.name AS "gearName"
        FROM updated r LEFT JOIN public.race_gear gr ON gr.id=r.gear_id`,
        [id, userId, trackKey, trackName])
      return rows[0] ? { ...rows[0], trackFileUrl: rows[0].trackKey ? `/api/v1/results/${rows[0].id}/track/file` : '' } : null
    },
    // 个人成绩汇总（阶段 04-A）：单次聚合查询，不产生 N+1。
    // 口径：只统计 finished 且 COALESCE(net_time, gun_time) 非空的成绩；PB 取每个标准距离组别的
    // 最短用时（按秒比较，EXTRACT(EPOCH ...) 支持 >24h），standard_group 为空不参与 PB。
    // 并列最佳时按 event_date 倒序、id 倒序取第一条，保证结果稳定。
    async summaryResults(userId) {
      const { rows } = await pool.query(`WITH usable AS (
          SELECT id,race_id,race_name,race_type,to_char(event_date,'YYYY-MM-DD') AS event_date,
            group_name,standard_group,
            to_char(net_time,'HH24:MI:SS') AS net_time,
            to_char(gun_time,'HH24:MI:SS') AS gun_time,
            EXTRACT(EPOCH FROM COALESCE(net_time, gun_time)) AS time_seconds,
            source,verified,
            ROW_NUMBER() OVER (
              PARTITION BY standard_group
              ORDER BY EXTRACT(EPOCH FROM COALESCE(net_time, gun_time)) ASC, event_date DESC NULLS LAST, id DESC
            ) AS rn,
            COUNT(*) OVER (PARTITION BY standard_group) AS group_count
          FROM public.race_results
          WHERE user_id=$1 AND status='finished'
            AND COALESCE(net_time, gun_time) IS NOT NULL
            AND standard_group IS NOT NULL AND standard_group <> ''
        )
        SELECT 'best' AS kind,id::text AS id,race_id AS "raceId",race_name AS "raceName",
          event_date AS "eventDate",race_type AS "raceType",net_time AS "netTime",gun_time AS "gunTime",
          time_seconds::bigint::text AS "timeSeconds",standard_group AS "standardGroup",
          group_name AS "groupName",source,verified,group_count::text AS "groupCount",NULL::text AS "totalsTotal",NULL::text AS "totalsFinished"
        FROM usable WHERE rn=1
        UNION ALL
        SELECT 'totals',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,
          count(*)::text,count(*) FILTER (WHERE status='finished')::text
        FROM public.race_results WHERE user_id=$1`, [userId])
      return rows
    },
    async deleteResult(userId, id) {
      if (!/^\d+$/.test(String(id))) return false
      const result = await pool.query('DELETE FROM public.race_results WHERE id=$1 AND user_id=$2', [id, userId])
      return result.rowCount > 0
    },
    async listPhotos(userId, raceId) {
      const filter = typeof raceId === 'string' && raceId.trim() ? raceId.trim() : null
      const { rows } = await pool.query(`SELECT id::text AS id,race_id AS "raceId",object_key AS "objectKey",
          content_type AS "contentType",byte_size AS "byteSize",created_at AS "createdAt"
        FROM public.race_photos WHERE user_id=$1${filter ? ' AND race_id=$2' : ''}
        ORDER BY created_at DESC, id DESC`, filter ? [userId, filter] : [userId])
      return rows
    },
    async createPhoto(userId, raceId, objectKey, byteSize) {
      const contentType = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }
        [objectKey.split('.').pop()?.toLowerCase()]
      if (!contentType || !raceId) throw Object.assign(Error('请先选择要上传照片的赛事。'), { status: 422 })
      // 同一用户同一赛事的并发表单上传串行化，避免 count-then-insert 竞态突破 20 张上限。
      return withTransaction(pool, async (client) => {
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`photo:${userId}:${raceId}`])
        const { rows: counted } = await client.query(
          'SELECT count(*)::int AS n FROM public.race_photos WHERE user_id=$1 AND race_id=$2', [userId, raceId])
        if (counted[0].n >= 20)
          throw Object.assign(Error('你已为该赛事上传 20 张照片，请先删除部分照片再上传。'), { status: 422 })
        const { rows } = await client.query(`INSERT INTO public.race_photos(user_id,race_id,object_key,content_type,byte_size)
            VALUES($1,$2,$3,$4,$5)
            RETURNING id::text AS id,race_id AS "raceId",object_key AS "objectKey",
              content_type AS "contentType",byte_size AS "byteSize",created_at AS "createdAt"`,
          [userId, raceId, objectKey, contentType, byteSize])
        return rows[0]
      })
    },
    async findPhoto(userId, id) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id))) return null
      const { rows } = await pool.query(`SELECT id::text AS id,race_id AS "raceId",object_key AS "objectKey",
          content_type AS "contentType",byte_size AS "byteSize",created_at AS "createdAt"
        FROM public.race_photos WHERE id=$1::uuid AND user_id=$2`, [id, userId])
      return rows[0] || null
    },
    async deletePhoto(userId, id) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id))) return false
      const result = await pool.query('DELETE FROM public.race_photos WHERE id=$1::uuid AND user_id=$2', [id, userId])
      return result.rowCount > 0
    },
    // 个人赛事（阶段 01）：按账号保存在服务端，仅本人可见；归属只取会话 user.id。
    // 同一用户同一赛事唯一；POST 幂等 upsert：已存在返回已有记录（created:false），不修改组别。
    listMyRaces: listMyRaceRows,
    getMyRace: findMyRaceRow,
    async addMyRace(userId, { raceId, selectedGroups }) {
      const existing = await findMyRaceRow(userId, raceId)
      if (existing) return { record: existing, created: false }
      try {
        const { rows } = await pool.query(`INSERT INTO public.race_my_races(user_id,race_id,selected_groups)
            VALUES($1,$2,$3::jsonb)
            RETURNING ${MY_RACE_COLUMNS}`, [userId, raceId, JSON.stringify(selectedGroups)])
        return { record: myRaceRecord(rows[0]), created: true }
      } catch (error) {
        if (!isUniqueViolation(error)) throw error
        // 并发插入撞唯一约束时回读已有记录，仍按幂等返回已有记录。
        const current = await findMyRaceRow(userId, raceId)
        if (current) return { record: current, created: false }
        throw error
      }
    },
    async updateMyRaceGroups(userId, raceId, selectedGroups) {
      const { rows } = await pool.query(`UPDATE public.race_my_races
          SET selected_groups=$3::jsonb,
            updated_at=GREATEST(date_trunc('milliseconds', clock_timestamp()), date_trunc('milliseconds', updated_at) + interval '1 millisecond')
          WHERE user_id=$1 AND race_id=$2
          RETURNING ${MY_RACE_COLUMNS}`, [userId, raceId, JSON.stringify(selectedGroups)])
      return rows[0] ? myRaceRecord(rows[0]) : null
    },
    // 只删除 race_my_races 行，绝不触碰 race_results / race_photos / race_trainings。
    async deleteMyRace(userId, raceId) {
      const result = await pool.query('DELETE FROM public.race_my_races WHERE user_id=$1 AND race_id=$2', [userId, raceId])
      return result.rowCount > 0
    },
    async getMigrationStatus(userId) {
      const { rows } = await pool.query(
        'SELECT migrated_at AS "migratedAt" FROM public.race_user_migrations WHERE user_id=$1', [userId])
      if (!rows.length) return { migrated: false, migratedAt: null }
      return { migrated: true, migratedAt: isoTime(rows[0].migratedAt) }
    },
    // 本地数据迁移：逐条独立执行，某条失败不影响其它条目。
    // overwrite 以服务端为准，不修改服务端已有记录，仅计数 overwritten。
    // 仅当 failed 为空且提交的 items 非空时写入迁移完成标记（保留首次 migrated_at，重复写入幂等）。
    async applyMigration(userId, items) {
      const existing = await listMyRaceRows(userId)
      const plans = planMyRaceMigration(items, existing)
      const result = { inserted: 0, same: 0, overwritten: 0, skipped: 0, failed: [] }
      for (const plan of plans) {
        if (plan.action === 'invalid') { result.skipped += 1; continue }
        if (plan.action === 'same') { result.same += 1; continue }
        if (plan.action === 'overwrite') { result.overwritten += 1; continue }
        try {
          const inserted = await pool.query(`INSERT INTO public.race_my_races(user_id,race_id,selected_groups,added_at,updated_at)
              VALUES($1,$2,$3::jsonb,COALESCE($4::timestamptz, now()), now())
              ON CONFLICT (user_id, race_id) DO NOTHING
              RETURNING id`,
          [userId, plan.normalizedRaceId, JSON.stringify(plan.local.selectedGroups), plan.local.addedAt || null])
          if (inserted.rowCount > 0) { result.inserted += 1; continue }
          // 并发写入已存在记录时按当前服务端值重新判定（服务端权威，不覆盖组别）。
          const current = await findMyRaceRow(userId, plan.normalizedRaceId)
          if (!current) {
            result.failed.push({ raceId: plan.raceId, reason: '写入失败，请稍后重试。' })
          } else if (sameSelectedGroups(plan.local.selectedGroups, current.selectedGroups)) {
            result.same += 1
          } else {
            result.overwritten += 1
          }
        } catch (error) {
          console.error('my-races migration item failed:', error?.message || error)
          result.failed.push({ raceId: plan.raceId, reason: '写入失败，请稍后重试。' })
        }
      }
      if (result.failed.length === 0 && items.length > 0) {
        await pool.query(`INSERT INTO public.race_user_migrations(user_id, migrated_at)
            VALUES($1, now()) ON CONFLICT (user_id) DO NOTHING`, [userId])
      }
      return result
    },
    // 训练打卡（阶段 03 首版）：仅手动打卡，与成绩同口径按 user_id 归属、仅本人可见。
    async listTrainings(userId, range = {}) {
      const from = typeof range.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(range.from) ? range.from : null
      const to = typeof range.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(range.to) ? range.to : null
      const params = [userId]
      const clauses = ['t.user_id=$1']
      if (from) { params.push(from); clauses.push(`t.training_date >= $${params.length}::date`) }
      if (to) { params.push(to); clauses.push(`t.training_date <= $${params.length}::date`) }
      const { rows } = await pool.query(`SELECT ${trainingColumns('t')},gr.name AS "gearName"
        FROM public.race_trainings t LEFT JOIN public.race_gear gr ON gr.id=t.gear_id
        WHERE ${clauses.join(' AND ')}
        ORDER BY t.training_date DESC, t.created_at DESC, t.id DESC`, params)
      return rows
    },
    async createTraining(userId, input) {
      const { rows } = await pool.query(`WITH inserted AS (
          INSERT INTO public.race_trainings(user_id,training_date,training_type,
            distance_km,duration_min,elevation_gain_m,rpe,notes,gear_id)
          VALUES($1,$2::date,$3,$4,$5,$6,$7,$8,$9)
          RETURNING *
        )
        SELECT ${trainingColumns('t')},gr.name AS "gearName"
        FROM inserted t LEFT JOIN public.race_gear gr ON gr.id=t.gear_id`,
        [userId, input.date, input.type, input.distanceKm, input.durationMin, input.elevationGainM, input.rpe, input.notes, input.gearId ?? null])
      return rows[0]
    },
    async findTraining(userId, id) {
      if (!/^\d+$/.test(String(id))) return null
      const { rows } = await pool.query(`SELECT ${trainingColumns('t')},gr.name AS "gearName"
        FROM public.race_trainings t LEFT JOIN public.race_gear gr ON gr.id=t.gear_id
        WHERE t.id=$1 AND t.user_id=$2`, [id, userId])
      return rows[0] || null
    },
    async updateTraining(userId, id, input, fields = Object.keys(input)) {
      if (!/^\d+$/.test(String(id))) return null
      const columns = {
        date: 'training_date', type: 'training_type', distanceKm: 'distance_km',
        durationMin: 'duration_min', elevationGainM: 'elevation_gain_m', rpe: 'rpe', notes: 'notes',
        gearId: 'gear_id',
      }
      const keys = [...new Set(fields)].filter(key => Object.hasOwn(columns, key))
      const assignments = keys.map((key, i) => `${columns[key]}=$${i + 3}${key === 'date' ? '::date' : ''}`)
      assignments.push("updated_at=GREATEST(date_trunc('milliseconds', clock_timestamp()), date_trunc('milliseconds', updated_at) + interval '1 millisecond')")
      const { rows } = await pool.query(`WITH updated AS (
          UPDATE public.race_trainings SET ${assignments.join(',')}
          WHERE id=$1 AND user_id=$2
          RETURNING *
        )
        SELECT ${trainingColumns('t')},gr.name AS "gearName"
        FROM updated t LEFT JOIN public.race_gear gr ON gr.id=t.gear_id`,
        [id, userId, ...keys.map(key => input[key])])
      return rows[0] || null
    },
    async deleteTraining(userId, id) {
      if (!/^\d+$/.test(String(id))) return false
      const result = await pool.query('DELETE FROM public.race_trainings WHERE id=$1 AND user_id=$2', [id, userId])
      return result.rowCount > 0
    },
    // 装备管理：仅本人可见，累计里程/爬升/次数在单条 SQL 内聚合，避免 N+1。
    async listGear(userId, { status = '', category = '' } = {}) {
      const params = [userId]
      const clauses = ['g.user_id=$1']
      if (status) { params.push(status); clauses.push(`g.status=$${params.length}`) }
      if (category) { params.push(category); clauses.push(`g.category=$${params.length}`) }
      const { rows } = await pool.query(`${GEAR_SELECT} WHERE ${clauses.join(' AND ')}
        ORDER BY (g.status='active') DESC, g.created_at DESC, g.id DESC`, params)
      return rows.map(gearRecord)
    },
    findGear: findGearRow,
    async createGear(userId, input) {
      const { rows } = await pool.query(`INSERT INTO public.race_gear(user_id,name,brand,model,category,
          purchase_date,price_cny,lifespan_km,lifespan_elevation_m,status,notes,photo_key)
        VALUES($1,$2,$3,$4,$5,$6::date,$7,$8,$9,$10,$11,$12)
        RETURNING id::text AS id`,
        [userId, input.name, input.brand, input.model, input.category, input.purchaseDate,
          input.priceCny, input.lifespanKm, input.lifespanElevationM, input.status, input.notes,
          input.photoKey || ''])
      return findGearRow(userId, rows[0].id)
    },
    async updateGear(userId, id, input) {
      const gearId = parseGearId(id)
      if (!gearId) return null
      const { rows } = await pool.query(`UPDATE public.race_gear SET name=$3,brand=$4,model=$5,category=$6,
          purchase_date=$7::date,price_cny=$8,lifespan_km=$9,lifespan_elevation_m=$10,status=$11,notes=$12,photo_key=$13,
          updated_at=GREATEST(date_trunc('milliseconds', clock_timestamp()), date_trunc('milliseconds', updated_at) + interval '1 millisecond')
        WHERE id=$1 AND user_id=$2 RETURNING id`,
        [gearId, userId, input.name, input.brand, input.model, input.category, input.purchaseDate,
          input.priceCny, input.lifespanKm, input.lifespanElevationM, input.status, input.notes,
          input.photoKey || ''])
      if (!rows.length) return null
      return findGearRow(userId, gearId)
    },
    async deleteGear(userId, id) {
      const gearId = parseGearId(id)
      if (!gearId) return false
      const result = await pool.query('DELETE FROM public.race_gear WHERE id=$1 AND user_id=$2', [gearId, userId])
      return result.rowCount > 0
    },
    async assertGearOwned(userId, gearId) {
      const id = parseGearId(gearId)
      if (!id) throw gearUnavailableError()
      const { rows } = await pool.query('SELECT 1 FROM public.race_gear WHERE id=$1 AND user_id=$2', [id, userId])
      if (!rows.length) throw gearUnavailableError()
    },
    async gearUsage(userId, id) {
      const gearId = parseGearId(id)
      const gear = gearId ? await findGearRow(userId, gearId) : null
      if (!gear) return null
      const { rows } = await pool.query(`SELECT * FROM (
          SELECT 'training' AS kind,t.id::text AS id,to_char(t.training_date,'YYYY-MM-DD') AS date,
            t.training_type AS type,t.distance_km::text AS "distanceKm",
            t.duration_min AS "durationMin",t.elevation_gain_m::text AS "elevationGainM",
            t.rpe AS rpe,t.notes AS notes,
            NULL::text AS "raceId",NULL::text AS "raceName",NULL::text AS "raceType",
            NULL::text AS "groupName",NULL::text AS "netTime",NULL::text AS "finishTime",
            NULL::text AS "netDistanceKm",NULL::text AS "resultStatus",
            t.created_at AS "createdAt",t.id AS "rawId"
          FROM public.race_trainings t
          WHERE t.gear_id=$1 AND t.user_id=$2
          UNION ALL
          SELECT 'result' AS kind,r.id::text AS id,to_char(r.event_date,'YYYY-MM-DD') AS date,
            NULL::text AS type,NULL::text AS "distanceKm",
            NULL::integer AS "durationMin",r.elevation_gain_m::text AS "elevationGainM",
            NULL::integer AS rpe,NULL::text AS notes,
            r.race_id AS "raceId",r.race_name AS "raceName",r.race_type::text AS "raceType",
            r.group_name AS "groupName",to_char(r.net_time,'HH24:MI:SS') AS "netTime",
            to_char(r.finish_time,'HH24:MI:SS') AS "finishTime",
            r.net_distance_km::text AS "netDistanceKm",r.status AS "resultStatus",
            r.created_at AS "createdAt",r.id AS "rawId"
          FROM public.race_results r
          WHERE r.gear_id=$1 AND r.user_id=$2
        ) gear_items
        ORDER BY date DESC NULLS LAST,"createdAt" DESC,"rawId" DESC,kind`, [gearId, userId])
      return { gear, items: rows.map(gearUsageItem) }
    },
    // 强制装备清单：从赛事公开详情（与 GET /api/v1/races/:id 同源的可见性口径）解析，
    // 勾选状态仅读当前用户自己的记录。
    async gearChecklist(userId, raceId, group) {
      const row = await reads.find(raceId, false)
      if (!row) return null
      const payload = JSON.parse(row.payload)
      const groups = Array.isArray(payload?.form?.groups) ? payload.form.groups
        : Array.isArray(payload?.groups) ? payload.groups : []
      const target = group ? groups.find((item) => String(item?.name ?? '').trim() === group) : null
      const rawText = target
        ? [target.qualifying, target.experience, target.description, target.other]
          .map((value) => typeof value === 'string' ? value.trim() : '')
          .filter(Boolean)
          .join('\n')
        : ''
      const parsed = rawText ? parseMandatoryGear(rawText) : []
      const checkedMap = new Map()
      if (parsed.length) {
        const { rows } = await pool.query(`SELECT item,checked FROM public.race_gear_checklist
          WHERE user_id=$1 AND race_id=$2 AND group_name=$3`, [userId, row.id, group])
        for (const checkedRow of rows) checkedMap.set(checkedRow.item, Boolean(checkedRow.checked))
      }
      const items = parsed.map((item) => ({ item, checked: checkedMap.get(item) ?? false }))
      return {
        raceId: row.id,
        group,
        rawText,
        items,
        readyCount: items.filter((entry) => entry.checked).length,
        total: items.length,
      }
    },
    async saveGearChecklist(userId, { raceId, group, item, checked }) {
      // 与 GET 相同的可见性口径：赛事不存在（或已下架）时不写入弱引用勾选记录。
      const race = await reads.find(raceId, false)
      if (!race) return null
      await pool.query(`INSERT INTO public.race_gear_checklist(user_id,race_id,group_name,item,checked)
        VALUES($1,$2,$3,$4,$5)
        ON CONFLICT (user_id,race_id,group_name,item)
        DO UPDATE SET checked=EXCLUDED.checked,updated_at=now()`,
        [userId, race.id, group, item, checked])
      return { raceId: race.id, group, item, checked }
    },
    async accountById(id) {
      if (!id || !UUID_PATTERN.test(id)) return null
      const { rows } = await pool.query(
        "SELECT id,username,role,password_hash,must_change_password FROM users WHERE role IN ('admin','runner') AND id=$1",
        [id],
      )
      return rows.length ? parseAccount(rows[0]) : null
    },
    async findAccount(username) {
      const { rows } = await pool.query(
        "SELECT id,username,role,password_hash,must_change_password FROM users WHERE lower(username)=lower($1) ORDER BY CASE WHEN role='admin' THEN 0 ELSE 1 END, id LIMIT 1",
        [username],
      )
      return rows.length ? parseAccount(rows[0]) : null
    },
    async account() {
      const { rows } = await pool.query("SELECT id,username,role,password_hash,must_change_password FROM users WHERE role='admin'")
      return rows.length === 1 ? parseAccount(rows[0]) : null
    },
    async hasAdmin() {
      const { rows } = await pool.query("SELECT 1 FROM users WHERE role='admin' LIMIT 1")
      return rows.length > 0
    },
    async setup(name,salt,digest) {
      if (!allowSetup) return false
      return withTransaction(pool, async (client) => {
        // 串行化并发 /auth/setup：锁内重新检查管理员是否存在，避免创建多个管理员。
        await client.query("SELECT pg_advisory_xact_lock(hashtext('racepro_admin_setup'))")
        const result = await client.query(`INSERT INTO users(username,display_name,email,role,password_hash)
          SELECT $1,$1,'test@example.invalid','admin',$2
          WHERE NOT EXISTS (SELECT 1 FROM users WHERE role='admin')
          ON CONFLICT DO NOTHING`, [name, encode(salt, digest)])
        return result.rowCount
      })
    },
    async change(salt,digest,previous) {
      return withTransaction(pool, async client => {
        const result = await client.query(`UPDATE users SET password_hash=$1,must_change_password=false
          WHERE role IN ('admin','runner') AND id=$3 AND password_hash=$2`,
          [encode(salt,digest),encode(previous.salt,previous.digest),previous.id])
        if (!result.rowCount) return 0
        await client.query('DELETE FROM public.user_sessions WHERE user_id=$1', [previous.id])
        return result.rowCount
      })
    },
    // 会话持久化：DB 只存 token 的 sha256 与密码指纹，校验时比对当前 users.password_hash。
    async createSession({ tokenHash, userId, expiresAt, passwordStamp: stamp }) {
      await pool.query('DELETE FROM public.user_sessions WHERE expires_at <= now()')
      await pool.query(`INSERT INTO public.user_sessions(token_hash,user_id,expires_at,password_stamp)
        VALUES($1,$2,$3,$4)`, [tokenHash, userId, new Date(expiresAt), stamp])
    },
    async findSession(tokenHash) {
      const { rows } = await pool.query(`SELECT s.user_id::text AS "userId", s.expires_at AS "expiresAt",
          s.password_stamp AS "passwordStamp", u.username, u.role,
          u.password_hash AS "passwordHash", u.must_change_password AS "mustChangePassword"
        FROM public.user_sessions s JOIN public.users u ON u.id=s.user_id
        WHERE s.token_hash=$1 AND s.expires_at > now() AND u.role IN ('admin','runner')`, [tokenHash])
      return rows[0] || null
    },
    async deleteSession(tokenHash) {
      await pool.query('DELETE FROM public.user_sessions WHERE token_hash=$1', [tokenHash])
    },
    async deleteUserSessions(userId) {
      return (await pool.query('DELETE FROM public.user_sessions WHERE user_id=$1', [userId])).rowCount
    },
    // 限流持久化：auth_attempts 按 (kind, key, at) 统计窗口内次数。
    async countAttempts(kind, key, windowMs) {
      const { rows } = await pool.query(`SELECT count(*)::int AS n FROM public.auth_attempts
        WHERE kind=$1 AND key=$2 AND at > now() - ($3::double precision * interval '1 millisecond')`,
        [kind, key, windowMs])
      return rows[0].n
    },
    async recordAttempt(kind, key) {
      await pool.query('INSERT INTO public.auth_attempts(kind,key) VALUES($1,$2)', [kind, key])
    },
    // 原子限流：同一 kind 串行化，先校验窗口内每个 key 的计数，再一次性写入全部 key，
    // 避免并发 count-then-insert 绕过登录/注册限制。
    async consumeAttempts(kind, entries, windowMs) {
      return withTransaction(pool, async (client) => {
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`auth_attempts:${kind}`])
        for (const { key, limit } of entries) {
          const { rows } = await client.query(`SELECT count(*)::int AS n FROM public.auth_attempts
            WHERE kind=$1 AND key=$2 AND at > now() - ($3::double precision * interval '1 millisecond')`,
            [kind, key, windowMs])
          if (rows[0].n >= limit) return false
        }
        for (const { key } of entries) {
          await client.query('INSERT INTO public.auth_attempts(kind,key) VALUES($1,$2)', [kind, key])
        }
        return true
      })
    },
    async clearAttempts(kind, key) {
      await pool.query('DELETE FROM public.auth_attempts WHERE kind=$1 AND key=$2', [kind, key])
    },
    async listRunnerAccounts() {
      const { rows } = await pool.query(`SELECT u.id::text AS id, u.username,
          COALESCE(NULLIF(btrim(p.nickname),''), NULLIF(btrim(u.display_name),''), u.username) AS nickname,
          u.created_at AS "createdAt", u.must_change_password AS "mustChangePassword"
        FROM public.users u LEFT JOIN public.racepro_profiles p ON p.user_id=u.id
        WHERE u.role='runner'
        ORDER BY u.created_at DESC, u.username`)
      return rows.map(row => ({
        id: row.id,
        username: row.username,
        nickname: row.nickname || row.username,
        role: 'runner',
        createdAt: isoTime(row.createdAt),
        mustChangePassword: Boolean(row.mustChangePassword),
      }))
    },
    async findRunnerAccount(userId) {
      if (!UUID_PATTERN.test(String(userId))) return null
      const { rows } = await pool.query(
        "SELECT id::text AS id, username FROM public.users WHERE id=$1 AND role='runner'", [userId])
      return rows[0] || null
    },
    async resetRunnerPassword(userId, passwordHash, actor) {
      if (!UUID_PATTERN.test(String(userId))) return null
      return withTransaction(pool, async client => {
        const { rows } = await client.query(
          "SELECT id::text AS id, username FROM public.users WHERE id=$1 AND role='runner' FOR UPDATE",
          [userId])
        const target = rows[0]
        if (!target) return null
        await client.query('UPDATE public.users SET password_hash=$2, must_change_password=true WHERE id=$1',
          [userId, passwordHash])
        await client.query('DELETE FROM public.user_sessions WHERE user_id=$1', [userId])
        await client.query(`INSERT INTO public.admin_audit_log(actor,action,target_user_id,target_username,detail)
          VALUES($1,'password_reset',$2,$3,$4::jsonb)`,
          [actor, userId, target.username, JSON.stringify({ mustChangePassword: true })])
        return { userId: target.id, username: target.username }
      })
    },
    async listAuditLog({ limit, offset }) {
      const [{ rows: [{ total }] }, { rows }] = await Promise.all([
        pool.query('SELECT count(*)::int AS total FROM public.admin_audit_log'),
        pool.query(`SELECT id, actor, action, target_user_id::text AS "targetUserId",
            target_username AS "targetUsername", detail, created_at AS "createdAt"
          FROM public.admin_audit_log ORDER BY created_at DESC, id DESC LIMIT $1 OFFSET $2`,
          [limit, offset]),
      ])
      return {
        entries: rows.map(row => ({
          id: Number(row.id),
          actor: row.actor,
          action: row.action,
          targetUserId: row.targetUserId,
          targetUsername: row.targetUsername,
          detail: row.detail ?? null,
          createdAt: isoTime(row.createdAt),
        })),
        total,
        limit,
        offset,
      }
    },
    async hasFinishedResult(userId, raceId) {
      const { rows } = await pool.query(`SELECT 1 FROM public.race_results
        WHERE user_id=$1 AND race_id=$2 AND status='finished' LIMIT 1`, [userId, raceId])
      return rows.length > 0
    },
    async saveReview(userId, raceId, { rating, content }) {
      const returning = `id, race_id AS "raceId", rating, content, status,
        created_at AS "createdAt", updated_at AS "updatedAt"`
      try {
        return await withTransaction(pool, async client => {
          const { rows: existing } = await client.query(
            'SELECT id FROM public.race_reviews WHERE user_id=$1 AND race_id=$2 FOR UPDATE',
            [userId, raceId])
          if (existing.length) {
            const { rows } = await client.query(`UPDATE public.race_reviews
              SET rating=$3, content=$4, updated_at=now()
              WHERE user_id=$1 AND race_id=$2 RETURNING ${returning}`, [userId, raceId, rating, content])
            return { review: reviewRecord(rows[0]), created: false }
          }
          const { rows } = await client.query(`INSERT INTO public.race_reviews(user_id,race_id,rating,content)
            VALUES($1,$2,$3,$4) RETURNING ${returning}`, [userId, raceId, rating, content])
          return { review: reviewRecord(rows[0]), created: true }
        })
      } catch (error) {
        if (!isUniqueViolation(error)) throw error
        const { rows } = await pool.query(`UPDATE public.race_reviews
          SET rating=$3, content=$4, updated_at=now()
          WHERE user_id=$1 AND race_id=$2 RETURNING ${returning}`, [userId, raceId, rating, content])
        return { review: reviewRecord(rows[0]), created: false }
      }
    },
    async deleteReview(userId, raceId) {
      const result = await pool.query(
        'DELETE FROM public.race_reviews WHERE user_id=$1 AND race_id=$2', [userId, raceId])
      return result.rowCount > 0
    },
    async adminReviewPage({ status = '', raceId = '', limit, offset }) {
      const [{ rows: [{ total }] }, { rows: [{ publishedCount, hiddenCount }] }, { rows }] = await Promise.all([
        pool.query(`SELECT count(*)::int AS total FROM public.race_reviews
          WHERE ($1 = '' OR status = $1) AND ($2 = '' OR race_id = $2)`, [status, raceId]),
        pool.query(`SELECT count(*) FILTER (WHERE status='published')::int AS "publishedCount",
          count(*) FILTER (WHERE status='hidden')::int AS "hiddenCount" FROM public.race_reviews`),
        pool.query(`SELECT rv.id, rv.race_id AS "raceId", r.name AS "raceName",
            rv.user_id::text AS "userId", u.username,
            COALESCE(NULLIF(btrim(p.nickname),''), NULLIF(btrim(u.display_name),'')) AS nickname,
            rv.rating, rv.content, rv.status,
            rv.created_at AS "createdAt", rv.updated_at AS "updatedAt"
          FROM public.race_reviews rv
          JOIN public.users u ON u.id=rv.user_id
          JOIN public.races r ON r.id=rv.race_id
          LEFT JOIN public.racepro_profiles p ON p.user_id=u.id
          WHERE ($1 = '' OR rv.status = $1) AND ($2 = '' OR rv.race_id = $2)
          ORDER BY rv.updated_at DESC, rv.id DESC
          LIMIT $3 OFFSET $4`, [status, raceId, limit, offset]),
      ])
      return { reviews: rows.map(adminReviewRecord), total, publishedCount, hiddenCount }
    },
    async setReviewHidden(id, hidden, actor) {
      if (!/^\d+$/.test(String(id))) return null
      const status = hidden ? 'hidden' : 'published'
      return withTransaction(pool, async client => {
        const { rows: updated } = await client.query(`UPDATE public.race_reviews
          SET status=$2, updated_at=now() WHERE id=$1
          RETURNING id, race_id AS "raceId", user_id::text AS "userId", rating, content, status,
            created_at AS "createdAt", updated_at AS "updatedAt"`, [id, status])
        const row = updated[0]
        if (!row) return null
        const { rows: owner } = await client.query(`SELECT u.username,
            COALESCE(NULLIF(btrim(p.nickname),''), NULLIF(btrim(u.display_name),'')) AS nickname
          FROM public.users u LEFT JOIN public.racepro_profiles p ON p.user_id=u.id
          WHERE u.id=$1`, [row.userId])
        const username = owner[0]?.username || ''
        const nickname = owner[0]?.nickname || ''
        await client.query(`INSERT INTO public.admin_audit_log(actor,action,target_user_id,target_username,detail)
          VALUES($1,$2,$3,$4,$5::jsonb)`,
          [actor, hidden ? 'review_hide' : 'review_restore', row.userId, username || null,
            JSON.stringify({ reviewId: Number(row.id), raceId: row.raceId })])
        return {
          id: Number(row.id),
          raceId: row.raceId,
          userId: row.userId,
          username,
          author: reviewAuthor(nickname, username),
          rating: row.rating,
          content: row.content,
          status: row.status,
          createdAt: isoTime(row.createdAt),
          updatedAt: isoTime(row.updatedAt),
        }
      })
    },
    // 同场成绩分布原始样本（仅净成绩秒数），不查询任何用户标识或他人明细。
    async resultStats(raceId, group, userId) {
      const grouped = Boolean(group)
      const sampleParams = grouped ? [raceId, group] : [raceId]
      const { rows: sampleRows } = await pool.query(`SELECT extract(epoch FROM net_time)::double precision AS seconds
        FROM public.race_results
        WHERE race_id=$1 AND status='finished' AND net_time IS NOT NULL${grouped ? ' AND group_name=$2' : ''}
        ORDER BY net_time ASC, id ASC`, sampleParams)
      const meParams = grouped ? [userId, raceId, group] : [userId, raceId]
      const { rows: meRows } = await pool.query(`SELECT extract(epoch FROM net_time)::double precision AS "netSeconds",
          rank_overall AS "rankOverall", total_overall AS "totalOverall",
          rank_gender AS "rankGender", total_gender AS "totalGender",
          rank_group AS "rankGroup", total_group AS "totalGroup"
        FROM public.race_results
        WHERE user_id=$1 AND race_id=$2 AND status='finished' AND net_time IS NOT NULL${grouped ? ' AND group_name=$3' : ''}
        ORDER BY id LIMIT 1`, meParams)
      return {
        sampleSeconds: sampleRows.map(row => Number(row.seconds)),
        meRecord: meRows[0] || null,
      }
    },
    async createRunner({ username, nickname, salt, digest }) {
      try {
        const { rows } = await pool.query(
          `WITH created AS (
            INSERT INTO users(username,display_name,email,role,password_hash)
            VALUES($1,$2,$3,'runner',$4) ON CONFLICT DO NOTHING RETURNING id
          )
          INSERT INTO racepro_profiles(user_id,nickname)
            SELECT id,$2 FROM created RETURNING user_id AS id`,
          [username, nickname, `runner-${randomUUID()}@users.racepro.invalid`, encode(salt, digest)],
        )
        return rows[0]?.id || null
      } catch (error) {
        throw checkConstraintError(error, '注册信息不符合格式要求，请检查账号或昵称。')
      }
    },
    async createAiImportKey({ label, scope = AI_IMPORT_SCOPE, createdBy = 'admin' }) {
      const key = generateAiImportKey()
      const { rows } = await pool.query(
        `SELECT id,label_name AS label,scope_name AS scope,created_at FROM public.racepro_create_ai_import_key($1,$2,$3,$4)`,
        [hashAiImportKey(key), label, scope, createdBy],
      )
      return { ...rows[0], key }
    },
    async listAiImportKeys() {
      const { rows } = await pool.query(
        `SELECT id,label,scope,created_at,last_used_at,revoked_at
         FROM ai_import_keys_v2 ORDER BY created_at DESC, id`,
      )
      return rows
    },
    async revokeAiImportKey(id) {
      const { rows } = await pool.query(
        `SELECT id,label_name AS label,scope_name AS scope,created_at,last_used_at,revoked_at
         FROM public.racepro_revoke_ai_import_key($1)`,
        [id],
      )
      if (rows.length) return rows[0]
      const existing = await pool.query(
        `SELECT id,label,scope,created_at,last_used_at,revoked_at
         FROM ai_import_keys_v2 WHERE id=$1`,
        [id],
      )
      return existing.rows[0] || null
    },
    async verifyAiImportKey(key, scope = AI_IMPORT_SCOPE) {
      if (typeof key !== 'string' || !AI_IMPORT_KEY_PATTERN.test(key)) return null
      const digest = hashAiImportKey(key)
      const { rows } = await pool.query(
        `SELECT id,label,scope,key_hash FROM ai_import_keys_v2
         WHERE scope=$1 AND revoked_at IS NULL`,
        [scope],
      )
      let matched = null
      for (const row of rows) {
        if (row.key_hash?.length === digest.length && timingSafeEqual(digest, row.key_hash))
          matched = row
      }
      if (!matched) return null
      try {
        await pool.query('UPDATE ai_import_keys_v2 SET last_used_at=now() WHERE id=$1', [matched.id])
      } catch {
        console.error('Failed to update AI import key last_used_at')
      }
      return { id: matched.id, label: matched.label, scope: matched.scope }
    },
    async hasAiImportKey() {
      return (await pool.query(
        `SELECT 1 FROM ai_import_keys_v2 WHERE scope=$1 AND revoked_at IS NULL LIMIT 1`,
        [AI_IMPORT_SCOPE],
      )).rowCount > 0
    },
  }
}
