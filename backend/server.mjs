import { databaseError } from './postgres.mjs'
import { createServer } from 'node:http'
import { openStore } from './store.mjs'
import { isLegacyUuidId } from '../shared/race-id.mjs'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createAuth, hashPassword } from './auth.mjs'
import { generateTemporaryPassword } from './accounts.mjs'
import { normalizeReviewInput, containsBlockedContent } from './reviews.mjs'
import {
  buildGearInput,
  buildGearPhotoUrl,
  gearUnavailableError,
  normalizeChecklistEntry,
  normalizeGearFilters,
} from './gear.mjs'
import { buildResultStats } from './result-stats.mjs'
import { ADMIN_QUALITY_FILTERS } from './public-store.mjs'
import { buildAvatarUrl, normalizeAvatarKey, readAvatar, uploadAvatar, isRelativeKey, extractAvatarKeyFromUrl, s3Config, MAX_AVATAR_BYTES, MAX_AVATAR_STORED_LENGTH, uploadPhoto, readPhoto, deletePhoto, isPhotoKey, MAX_PHOTO_BYTES, uploadTrack, readTrack, deleteTrack, isTrackKey, MAX_TRACK_BYTES, GENERIC_TRACK_CONTENT_TYPES, normalizeTrackContentType } from './s3.mjs'
import { isNativeClientRequest, NATIVE_ORIGINS } from './native-client.mjs'
import { buildProfileUpdate, maskIdCard } from './profile.mjs'
import { buildResultInput, resolveResultSource, summarizeResults } from './results.mjs'
import { buildTrainingInput } from './trainings.mjs'
import { createUrlImporter, UrlImportError, IMPORT_LIMITS, IMPORT_MESSAGES } from './url-import.mjs'
import {
  buildMyRaceCreate,
  buildMyRaceUpdate,
  dryRunMyRaceMigration,
  normalizeRaceId,
  validateMigrationItems,
} from './race-my-races.mjs'
import { parseGpx, analyzeGpx } from './gpx-stats.mjs'
import { createPrivateAiImportServer, requireAiImportCredential } from './private-ai-import.mjs'
import { raceIdentityKey, normalizeUniformGroupFees, normalizeUniformGroupSchedule, cleanGroupDescription, cleanPoints } from './ai-import.mjs'
import {
  AI_IMPORT_SCOPE,
  normalizeAiImportKeyLabel,
  validAiImportKeyLabel,
} from './ai-import-keys.mjs'
const statusMap = JSON.parse(
  readFileSync(new URL('./status.json', import.meta.url), 'utf8'),
)
// Tests may point static serving at a fixture build; deployments use frontend/dist.
const dist = process.env.RACEPRO_DIST_ROOT
  ? resolve(process.env.RACEPRO_DIST_ROOT)
  : fileURLToPath(new URL('../frontend/dist', import.meta.url))

const port = Number(process.env.PORT || 8787)
const db = await openStore(statusMap).catch(error => {
  console.error(databaseError(error))
  process.exit(1)
})
// Each result has one queue for update, upload and deletion in this server process.
const resultQueues = new Map()
// 成绩来源 URL 导入：进程内限频与 24h 缓存（仅保存解析候选，不保存页面原文）。
// 单次导入总超时默认 8s，可通过 RACEPRO_URL_IMPORT_TIMEOUT_MS 在 5–10s 内调整。
function urlImportTimeoutMs() {
  const raw = Number(process.env.RACEPRO_URL_IMPORT_TIMEOUT_MS)
  if (!Number.isFinite(raw)) return 8000
  return Math.min(10000, Math.max(5000, Math.trunc(raw)))
}
const urlImporter = createUrlImporter({ limits: { timeoutMs: urlImportTimeoutMs() } })
async function withResultLock(id, fn) {
  const previous = resultQueues.get(id) || Promise.resolve()
  let release
  const next = new Promise(resolve => { release = resolve })
  resultQueues.set(id, next)
  await previous
  try { return await fn() } finally { release(); if (resultQueues.get(id) === next) resultQueues.delete(id) }
}
function backfillResult(stats, previous, failed = false) {
  const fields = {}, warnings = []
  for (const key of ['netDistanceKm', 'elevationGainM', 'elevationLossM']) {
    const prior = previous[key] == null ? null : Number(previous[key])
    const reason = failed ? 'backfill_error' : stats[key].reason
    const message = failed ? '轨迹已保存，但自动回填失败，请稍后手动更新' : stats[key].message
    fields[key] = { updated: !reason, value: reason ? prior : stats[key].value, previous: prior, reason, message }
    if (reason) warnings.push({ field: key, reason, message })
  }
  const count = Object.values(fields).filter(field => field.updated).length
  return { status: failed ? 'error' : count === 3 ? 'updated' : count ? 'partial' : 'none', fields, warnings }
}
const REVIEW_WINDOW_MS = 10 * 60 * 1000
const REVIEW_LIMIT = 20
function fail(status, message, code) {
  throw Object.assign(new Error(message), { status, ...(code ? { code } : {}) })
}
function check(ok, message) {
  if (!ok) fail(422, message)
}
function validDate(value, allowTime = false) {
  const date = value.slice(0, 10)
  check(
    /^\d{4}-\d{2}-\d{2}(T([01]\d|2[0-3]):[0-5]\d)?$/.test(value) &&
      (allowTime || value.length === 10) && !date.startsWith('0000-') &&
      Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date),
    '请输入有效日期时间',
  )
}
function fields(obj, names) {
  return Object.fromEntries(
    names.split(' ').map((k) => {
      const val = obj?.[k] ?? ''
      check(
        typeof val === 'string' && val.length <= 4000,
        '字段格式错误或过长：' + k,
      )
      return [k, val.trim()]
    }),
  )
}
function validate(input) {
  const f = fields(
    input,
    'name type category distance elevation date location organizer certifier guidance host operator coOrganizer titleSponsor partners expoVenue status registerStart deadline fee capacity method officialUrl sourceType sourceUrl note description',
  )
  const reviewStatus = input.aiFetched === true
    ? 'auto_fetched'
    : input.reviewStatus || 'unreviewed'
  check(['auto_fetched', 'needs_review', 'reviewed', 'unreviewed'].includes(reviewStatus), '审核状态无效')
  const recommendationStars = input.recommendationStars ?? 0
  check(Number.isInteger(recommendationStars) && recommendationStars >= 0 && recommendationStars <= 5,
    '推荐星级必须为 1 至 5 星或不推荐')
  f.reviewStatus = reviewStatus
  f.recommendationStars = recommendationStars
  check(
    f.name &&
      f.location &&
      ['trail', 'marathon'].includes(f.type) &&
      Object.hasOwn(statusMap, f.status),
    '请检查赛事名称、地点、类型和状态',
  )
  validDate(f.date)
  validDate(f.deadline,true)
  if(f.registerStart) validDate(f.registerStart,true)
  check(f.registerStart <= (f.deadline.length===10 ? f.deadline+'T23:59' : f.deadline) && f.deadline.slice(0,10)<=f.date,'报名开放、截止和比赛日期顺序有误')
  for (const v of [f.sourceUrl, f.officialUrl].filter(Boolean)) {
    let url
    try {
      url = new URL(v)
    } catch {}
    check(
      url && /^https?:\/\/\S+$/i.test(v) && !url.username && !url.password,
      '请填写有效的 HTTP 或 HTTPS 链接',
    )
  }
  check(
    Array.isArray(input.groups) &&
      input.groups.length > 0 &&
      input.groups.length <= 100,
    '请填写 1 至 100 个组别',
  )
  const seen = new Set()
  f.groups = input.groups.map((raw) => {
    const g = fields(
      raw,
      'name code distance actualDistance elevation cutoff startTime fee earlyBirdFee earlyBirdUntil description capacity status qualifying experience other',
    )
    const optional = (value) => {
      if (value == null || value === '') return ''
      const number = typeof value === 'number' ? String(value) : value
      check(typeof number === 'string' && number.length <= 4000 &&
        /^\d+(\.\d+)?$/.test(number.trim()) && Number.isFinite(Number(number)), '价格和积分应为非负数字')
      return number.trim()
    }
    for (const key of ['teamFee','specialFee','itraPoints','utmbPoints'])
      g[key] = optional(raw?.[key])
    if (!g.itraPoints && cleanPoints(raw?.itra)) g.itraPoints = cleanPoints(raw?.itra)
    const points = raw?.extraPoints ?? []
    check(Array.isArray(points), '其他积分格式错误')
    g.extraPoints = points.map(point => {
      const { name } = fields(point, 'name')
      const value = optional(point?.value)
      check(name && value, '请完整填写积分名称和值')
      return { name, value }
    })
    g.status ||= f.status
    check(
      g.name &&
        !seen.has(g.name.toLowerCase()) &&
        Object.hasOwn(statusMap, g.status),
      '组别名称不能为空或重复，状态必须有效',
    )
    seen.add(g.name.toLowerCase())
    check(
      !g.distance ||
        (/^\d+(\.\d+)?\s*(km|公里|英里|m|米)?$/i.test(g.distance) &&
          parseFloat(g.distance) > 0),
      '组别距离格式错误',
    )
    g.distance = (g.distance || '').replace(/\s*(km|公里|英里|m|米)$/i, '').trim()
    check(!g.actualDistance || (/^\d+(\.\d+)?\s*(km|公里)?$/i.test(g.actualDistance) &&
      parseFloat(g.actualDistance) > 0), '组别实际距离应为大于零的公里数')
    g.actualDistance = g.actualDistance.replace(/\s*(km|公里)$/i, '').trim()
    if (/^\d+(\.\d+)?$/.test(g.cutoff)) g.cutoff += ' 小时'
    if (g.startTime.includes('T') && /^\d{4}-/.test(g.startTime)) validDate(g.startTime,true)
    if (g.description) g.description = cleanGroupDescription(g.description, g)
    check(!g.earlyBirdFee || /^\d+(\.\d+)?$/.test(g.earlyBirdFee), '早鸟价应为非负数字')
    check(!g.earlyBirdFee || Boolean(g.earlyBirdUntil), '请填写早鸟价截止日期')
    if (g.earlyBirdUntil) validDate(g.earlyBirdUntil, false)
    return g
  })
  for (const x of [f, ...f.groups]) {
    check(
      (!x.capacity || /^\d+$/.test(x.capacity)) &&
        (!x.fee || /^\d+(\.\d+)?$/.test(x.fee)),
      '名额应为整数，费用应为非负数字',
    )
  }
  const normalized = input.aiFetched === true
    ? normalizeUniformGroupSchedule(normalizeUniformGroupFees(f)) : f
  const prices = normalized.groups.flatMap(g => [g.earlyBirdFee,g.fee]).filter(Boolean)
  const counts = normalized.groups.map(g=>g.capacity).filter(Boolean)
  normalized.category = normalized.groups.map(g=>g.name).join(' / ')
  normalized.distance = normalized.groups.map(g=>g.distance).filter(Boolean).join(' / ') || normalized.distance
  normalized.elevation = (normalized.groups[0].elevation || normalized.elevation).replace(/^\+/, '')
  if(prices.length) normalized.fee = String(Math.min(...prices))
  if(counts.length) normalized.capacity = String(counts.reduce((sum,n)=>sum+Number(n),0))
  return normalized
}
function manual(f, demo) {
  const distance =
    f.distance ||
    f.groups
      .map((g) => g.distance)
      .filter(Boolean)
      .join(' / ') ||
    '待公布'
  return {
    manual: true,
    demo,
    form: f,
    name: f.name,
    type: f.type,
    status: f.status,
    series: f.category || '人工录入',
    date: f.date,
    location: f.location,
    region: f.location.split(/[·\s]/)[0] || f.location,
    distance,
    distanceShort: distance,
    elevation: f.elevation ? '+' + f.elevation : '待公布',
    scale: f.capacity ? f.capacity + ' 人' : '待公布',
    deadline: f.deadline,
    deadlineText: f.deadline,
    source: f.sourceType || '人工录入',
    recommendationStars: f.recommendationStars,
    subtitle: [f.organizer, f.location].filter(Boolean).join(' · '),
    description: f.description,
    groups: f.groups.map((g) => ({ ...g, status: statusMap[g.status].label })),
  }
}
function record(row, admin) {
  if (!row || (!admin && row.hidden)) fail(404, '赛事不存在或已下架')
  const r = JSON.parse(row.payload)
  if (!admin && r.form) delete r.form.note
  return {
    ...r,
    id: row.id,
    ...(admin ? {
      hidden: !!row.hidden,
      version: row.version,
      updated: row.updated,
      reviewStatus: row.review_status || 'unreviewed',
    } : {}),
    created: row.created,
    sourceTime: row.updated ? row.updated.slice(0, 10) : r.sourceTime,
  }
}
async function body(req, maxBytes = 262144) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json')
    fail(415, '需要 JSON')
  let size = 0
  const parts = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > maxBytes) fail(413, '请求过大')
    parts.push(chunk)
  }
  try {
    const v = JSON.parse(Buffer.concat(parts).toString())
    if (v && typeof v === 'object' && !Array.isArray(v)) return v
  } catch {}
  fail(400, 'JSON 格式错误')
}
// 可选 JSON body：空 body（包括没有 content-type）按 {} 处理，避免 apply 因缺少 JSON 报 415/400。
async function optionalJsonBody(req, maxBytes = 262144) {
  const parts = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > maxBytes) fail(413, '请求过大')
    parts.push(chunk)
  }
  const raw = Buffer.concat(parts).toString()
  if (!raw.trim()) return {}
  if (req.headers['content-type']?.split(';')[0] !== 'application/json')
    fail(415, '需要 JSON')
  try {
    const v = JSON.parse(raw)
    if (v && typeof v === 'object' && !Array.isArray(v)) return v
  } catch {}
  fail(400, 'JSON 格式错误')
}
function validHttpUrl(value) {
  let url
  try {
    url = new URL(value)
  } catch {}
  return Boolean(url && /^https?:\/\/\S+$/i.test(value) && !url.username && !url.password)
}
const MAX_UPLOAD_BYTES = MAX_AVATAR_BYTES + 8192
const MAX_PHOTO_UPLOAD_BYTES = MAX_PHOTO_BYTES + 8192
const MAX_TRACK_UPLOAD_BYTES = MAX_TRACK_BYTES + 8192
const MIGRATION_BODY_LIMIT = 2 * 1024 * 1024
function decodeRaceId(value) {
  try {
    return normalizeRaceId(decodeURIComponent(value))
  } catch {
    return null
  }
}
async function multipartFile(req, { field, maxBytes, emptyMessage, oversizeMessage }) {
  const contentType = req.headers['content-type'] || ''
  const match = /^multipart\/form-data;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType)
  check(match, '上传格式错误，需要 multipart/form-data')
  const boundary = Buffer.from('--' + (match[1] || match[2]))
  const parts = []
  let size = 0
  let file = null
  for await (const chunk of req) {
    size += chunk.length
    if (size > maxBytes) fail(413, oversizeMessage)
    parts.push(chunk)
  }
  const raw = Buffer.concat(parts)
  let cursor = raw.indexOf(boundary)
  while (cursor >= 0) {
    const start = cursor + boundary.length
    if (raw.subarray(start, start + 2).toString() === '--') break
    const headerEnd = raw.indexOf('\r\n\r\n', start)
    if (headerEnd < 0) break
    const bodyEnd = raw.indexOf(Buffer.concat([Buffer.from('\r\n'), boundary]), headerEnd)
    if (bodyEnd < 0) break
    const headers = raw.subarray(start + 2, headerEnd).toString('utf8')
    const name = /name="([^"]+)"/i.exec(headers)?.[1]
    if (name === field) {
      const type = /Content-Type:\s*([^\r\n]+)/i.exec(headers)?.[1]?.trim().toLowerCase() || ''
      const fileName = /filename="([^"]*)"/i.exec(headers)?.[1] || ''
      const content = raw.subarray(headerEnd + 4, bodyEnd)
      file = { type, name: fileName, content }
    }
    cursor = bodyEnd + 2
  }
  check(file && file.content.length, emptyMessage)
  return file
}
function multipartAvatar(req) {
  return multipartFile(req, {
    field: 'avatar',
    maxBytes: MAX_UPLOAD_BYTES,
    emptyMessage: '请选择头像图片',
    oversizeMessage: '头像图片不能超过 1024 KB。',
  })
}
function multipartPhoto(req) {
  return multipartFile(req, {
    field: 'photo',
    maxBytes: MAX_PHOTO_UPLOAD_BYTES,
    emptyMessage: '请选择照片文件',
    oversizeMessage: '单张照片不能超过 8 MB。',
  })
}
function multipartTrack(req) {
  return multipartFile(req, {
    field: 'track',
    maxBytes: MAX_TRACK_UPLOAD_BYTES,
    emptyMessage: '请选择 GPX 轨迹文件',
    oversizeMessage: '轨迹文件不能超过 8 MB。',
  })
}
function pathBasename(value) {
  return String(value || '').split(/[\\/]/).pop().trim().slice(0, 200)
}
// 分段按需从当前保存的 GPX 计算；trackKey 每次上传都是新 UUID，对象内容不可变，
// 因此按 trackKey 做有界内存缓存（读取路径免重复下载/解析），替换后自然失效。
const splitsCache = new Map()
const SPLITS_CACHE_LIMIT = 32
async function savedTrackSplits(trackKey) {
  if (splitsCache.has(trackKey)) return splitsCache.get(trackKey)
  const object = await readTrack(trackKey)
  const { splits } = analyzeGpx(parseGpx(object.body))
  splitsCache.set(trackKey, splits)
  if (splitsCache.size > SPLITS_CACHE_LIMIT) splitsCache.delete(splitsCache.keys().next().value)
  return splits
}
function trackDownloadName(value) {
  const safe = String(value || 'track').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120)
  return safe.endsWith('.gpx') ? safe : safe + '.gpx'
}
const auth = createAuth(db, fail, body)
function profilePayload(row, user, avatarOrigin, avatarConfig) {
  const avatarKey = normalizeAvatarKey(row?.avatar)
  const age = row?.age === null || row?.age === undefined ? null : Number(row.age)
  const height = row?.height === null || row?.height === undefined ? null : Number(row.height)
  const idCard = typeof row?.idCard === 'string' ? row.idCard : ''
  return {
    nickname: row?.nickname || user.username,
    avatarKey,
    avatar: buildAvatarUrl(avatarKey, avatarOrigin, avatarConfig),
    realName: row?.realName || '',
    phone: row?.phone || '',
    gender: row?.gender || '',
    age: Number.isFinite(age) ? age : null,
    height: Number.isFinite(height) ? height : null,
    address: row?.address || '',
    emergencyContactName: row?.emergencyContactName || '',
    emergencyContactPhone: row?.emergencyContactPhone || '',
    itraId: row?.itraId || '',
    itraIndex: row?.itraIndex === null || row?.itraIndex === undefined ? null : Number(row.itraIndex),
    itraPerformanceScore: row?.itraPerformanceScore === null || row?.itraPerformanceScore === undefined
      ? null : Number(row.itraPerformanceScore),
    hasIdCard: Boolean(idCard),
    idCardMasked: maskIdCard(idCard),
  }
}
const API_RACE_ID_PATHS = [
  { pattern: /^(\/api\/v1\/races\/)([^/]+)(\/review|\/reviews|\/result-stats)?$/, readRedirect: true },
  { pattern: /^(\/api\/v1\/admin\/races\/)([^/]+)(\/import-evidence)?$/, readRedirect: true },
  { pattern: /^(\/api\/v1\/admin\/races\/)([^/]+)(\/refresh-requests(?:\/[0-9a-fA-F-]{36}(?:\/(?:apply|dismiss|result))?)?)$/, readRedirect: true },
  { pattern: /^(\/api\/v1\/me\/races\/)([^/]+)()$/, readRedirect: false },
]
function matchApiRacePath(pathname) {
  for (const entry of API_RACE_ID_PATHS) {
    const match = entry.pattern.exec(pathname)
    if (!match) continue
    let id = match[2]
    try { id = decodeURIComponent(id) } catch {}
    return { prefix: match[1], rawId: match[2], id, suffix: match[3] || '', readRedirect: entry.readRedirect }
  }
  return null
}
function rawQuery(req) {
  const value = typeof req.url === 'string' ? req.url : ''
  const index = value.indexOf('?')
  return index >= 0 ? value.slice(index) : ''
}
// 旧 UUID 赛事 id 解析：仅小写 UUID 形态查映射，未命中或查询失败按原值放行。
async function resolveRaceIdValue(value) {
  if (typeof value !== 'string') return value
  const text = value.trim()
  if (!isLegacyUuidId(text)) return value
  try {
    const resolved = await db.resolveRaceId(text)
    return resolved && resolved !== text ? resolved : value
  } catch (error) {
    console.error('赛事 ID 重定向查询失败:', error?.message || error)
    return value
  }
}
// API 路由分发前的统一解析：
// - GET/HEAD 命中映射：301 到新 id 路径（保留原始 query；管理端先校验管理员身份）；
// - 写请求命中映射：直接改写路径为新 id 后正常处理（不返回 301，避免方法被改写）；
// - 查询参数 raceId 按映射替换（不 301）。
async function applyRaceIdResolution(req, url, res) {
  const pathMatch = matchApiRacePath(url.pathname)
  if (pathMatch) {
    const resolved = await resolveRaceIdValue(pathMatch.id)
    if (resolved !== pathMatch.id) {
      const newPath = pathMatch.prefix + encodeURIComponent(resolved) + pathMatch.suffix
      const isRead = req.method === 'GET' || req.method === 'HEAD'
      if (isRead && pathMatch.readRedirect) {
        if (url.pathname.startsWith('/api/v1/admin/')) await auth.requireAdmin(req)
        if (res) {
          res.writeHead(301, { Location: newPath + rawQuery(req) })
          res.end()
          return true
        }
      } else if (!isRead) {
        url.pathname = newPath
      }
    }
  }
  if (url.searchParams.has('raceId')) {
    const values = url.searchParams.getAll('raceId')
    const mapped = []
    let changed = false
    for (const value of values) {
      const resolved = await resolveRaceIdValue(value)
      mapped.push(resolved)
      if (resolved !== value) changed = true
    }
    if (changed) {
      url.searchParams.delete('raceId')
      for (const value of mapped) url.searchParams.append('raceId', value)
    }
  }
  return false
}
async function resolveMigrationRaceIds(items) {
  const cache = new Map()
  return Promise.all(items.map(async (item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item) || typeof item.raceId !== 'string') return item
    const trimmed = item.raceId.trim()
    if (!isLegacyUuidId(trimmed)) return item
    if (!cache.has(trimmed)) cache.set(trimmed, await resolveRaceIdValue(trimmed))
    const resolved = cache.get(trimmed)
    return resolved !== trimmed ? { ...item, raceId: resolved } : item
  }))
}
async function api(req, url, res, trustedPrivateImport = false, requestHost = '') {
  if (await applyRaceIdResolution(req, url, res)) return undefined
  const avatarOrigin = requestHost || req.headers.host
  const avatarConfig = s3Config()
  if (url.pathname === '/api/v1/profile' && req.method === 'GET') {
    const user = await auth.requireUser(req)
    const row = await db.profile(user.id)
    return profilePayload(row, user, avatarOrigin, avatarConfig)
  }
  if (url.pathname === '/api/v1/profile' && req.method === 'PUT') {
    const user = await auth.requireUser(req)
    const data = await body(req, 600000)
    const current = await db.profile(user.id)
    const update = buildProfileUpdate(data, current || {})
    const avatar = Object.hasOwn(data, 'avatar')
      ? normalizeAvatarKey(data.avatar)
      : normalizeAvatarKey(current?.avatar)
    if (Object.hasOwn(data, 'avatar')) {
      const rawAvatar = typeof data.avatar === 'string' ? data.avatar.trim() : ''
      if (rawAvatar.length > MAX_AVATAR_STORED_LENGTH)
        fail(422, `头像数据过长，最多允许 ${MAX_AVATAR_STORED_LENGTH} 个字符。`)
      check(
        rawAvatar === '' || rawAvatar === avatar ||
          (avatar !== '' && isRelativeKey(avatar) && extractAvatarKeyFromUrl(rawAvatar) === avatar),
        '头像格式无效',
      )
    }
    const saved = await db.saveProfile(user.id, { ...update, avatar })
    return profilePayload(saved, user, avatarOrigin, avatarConfig)
  }
  async function resolveResultRaceType(userId, data, current = null) {
    if (Object.hasOwn(data, 'raceType')) return null
    const raceId = Object.hasOwn(data, 'raceId')
      ? (typeof data.raceId === 'string' ? data.raceId.trim() : null)
      : current?.raceId
    if (!raceId || raceId.length > 200) return null
    const row = await db.raceTypeById(raceId)
    return row?.race_type || null
  }
  if (url.pathname === '/api/v1/results' && req.method === 'GET') {
    const user = await auth.requireUser(req)
    return db.listResults(user.id, url.searchParams.get('raceId'))
  }
  // 个人成绩汇总（阶段 04-A）：按标准距离组别的 PB 与总完赛数，仅当前登录用户本人数据。
  // 单次聚合查询，不产生 N+1；口径见 backend/isolated-store.mjs summaryResults。
  if (url.pathname === '/api/v1/results/summary' && req.method === 'GET') {
    const user = await auth.requireUser(req)
    return summarizeResults(await db.summaryResults(user.id))
  }
  if (url.pathname === '/api/v1/results' && req.method === 'POST') {
    const user = await auth.requireUser(req)
    const data = await body(req)
    if (Object.hasOwn(data, 'raceId')) data.raceId = await resolveRaceIdValue(data.raceId)
    const raceType = await resolveResultRaceType(user.id, data)
    const input = buildResultInput(data, {}, {
      raceType,
      isValidTrackKey: isTrackKey,
    })
    if (input.gearId) await db.assertGearOwned(user.id, input.gearId)
    // source/verified/sourceNote 一律由服务端推导；客户端仅可提交 sourceUrl。
    const source = resolveResultSource({ current: null, sourceUrl: input.sourceUrl })
    return db.createResult(user.id, { ...input, ...source })
  }
  // 成绩来源 URL 导入（阶段 04-B）：仅登录用户本人可用，按会话 user.id 归属，无需 raceId 即可导入。
  if (url.pathname === '/api/v1/results/import-url') {
    if (trustedPrivateImport) fail(404, 'Not found')
    const user = await auth.requireUser(req)
    if (req.method !== 'POST') fail(405, 'Method not allowed')
    const data = await body(req)
    if (
      data.raceId !== undefined && data.raceId !== null &&
      (typeof data.raceId !== 'string' || data.raceId.trim().length > IMPORT_LIMITS.raceIdMaxLength)
    ) {
      throw new UrlImportError('invalid_url', IMPORT_MESSAGES.invalid_request, { status: 422 })
    }
    let raceId = typeof data.raceId === 'string' ? data.raceId.trim() : undefined
    if (raceId) raceId = await resolveRaceIdValue(raceId)
    return urlImporter.importUrl({ userId: user.id, raceId, url: data.url })
  }
  const resultMatch = /^\/api\/v1\/results\/(\d+)$/.exec(url.pathname)
  if (resultMatch) {
    const user = await auth.requireUser(req)
    const id = resultMatch[1]
    if (req.method === 'PUT' || req.method === 'PATCH') {
      const data = await body(req)
      if (Object.hasOwn(data, 'raceId')) data.raceId = await resolveRaceIdValue(data.raceId)
      return withResultLock(id, async () => {
        const current = await db.findResult(user.id, id)
        if (!current) fail(404, '未找到该成绩记录')
        if (Object.hasOwn(data, 'expectedUpdatedAt') && String(data.expectedUpdatedAt) !== new Date(current.updatedAt).toISOString()) {
          throw Object.assign(Error('成绩已被修改，请刷新后重试。'), { status: 409, code: 'conflict', current })
        }
        const raceType = await resolveResultRaceType(user.id, data, current)
        const input = buildResultInput(data, current, { raceType, isValidTrackKey: isTrackKey })
        if (Object.hasOwn(data, 'gearId') && input.gearId)
          await db.assertGearOwned(user.id, input.gearId)
        // 来源字段仅服务端可改：忽略客户端直接提交的 source/verified/sourceNote；
        // 仅在显式提交 sourceUrl 时重算来源类型、备注与验证状态。
        const fields = Object.keys(data).filter(key => key !== 'source' && key !== 'verified' && key !== 'sourceNote')
        if (fields.includes('sourceUrl')) {
          Object.assign(input, resolveResultSource({ current, sourceUrl: input.sourceUrl }))
          fields.push('source', 'sourceNote', 'verified')
        }
        if (fields.includes('netTime') || fields.includes('finishTime')) fields.push('netTime', 'finishTime')
        if (fields.includes('rankOverall') || fields.includes('rankOverallNet')) fields.push('rankOverall', 'rankOverallNet')
        if (fields.includes('rankGender') || fields.includes('rankGenderNet')) fields.push('rankGender', 'rankGenderNet')
        if (fields.includes('raceId') && raceType) fields.push('raceType')
        if (fields.includes('raceType') && input.raceType !== 'trail') fields.push('netDistanceKm', 'elevationGainM', 'elevationLossM', 'trackKey', 'trackName', 'itraScore')
        const updated = await db.updateResult(user.id, id, input, fields)
        if (!updated) fail(404, '未找到该成绩记录')
        if (current.trackKey && current.trackKey !== updated.trackKey) await deleteTrack(current.trackKey)
        return updated
      })
    }
    if (req.method === 'DELETE') {
      return withResultLock(id, async () => {
        const current = await db.findResult(user.id, id)
        if (!current) fail(404, '未找到该成绩记录')
        const deleted = await db.deleteResult(user.id, id)
        if (!deleted) fail(404, '未找到该成绩记录')
        if (current.trackKey) await deleteTrack(current.trackKey)
        return { deleted: true }
      })
    }
    fail(405, 'Method not allowed')
  }
  // 训练管理（阶段 03 首版）：仅手动打卡，登录用户可用（与成绩同口径：跑者与管理员账号均可使用）。
  // 以会话中的 user.id 归属，不信任客户端传入的 userId。
  if (url.pathname === '/api/v1/trainings' && req.method === 'GET') {
    const user = await auth.requireUser(req)
    const from = url.searchParams.get('from') || ''
    const to = url.searchParams.get('to') || ''
    for (const [value, label] of [[from, '开始日期'], [to, '结束日期']]) {
      if (!value) continue
      check(/^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
        new Date(value + 'T00:00:00.000Z').toISOString().slice(0, 10) === value, `${label}格式应为 YYYY-MM-DD 且为合法日期。`)
    }
    if (from && to && from > to) fail(422, '开始日期不能晚于结束日期。')
    return db.listTrainings(user.id, { from, to })
  }
  if (url.pathname === '/api/v1/trainings' && req.method === 'POST') {
    const user = await auth.requireUser(req)
    const data = await body(req)
    const input = buildTrainingInput(data, {})
    if (input.gearId) await db.assertGearOwned(user.id, input.gearId)
    return db.createTraining(user.id, input)
  }
  const trainingMatch = /^\/api\/v1\/trainings\/(\d+)$/.exec(url.pathname)
  if (trainingMatch) {
    const user = await auth.requireUser(req)
    const id = trainingMatch[1]
    if (req.method === 'PUT' || req.method === 'PATCH') {
      const data = await body(req)
      const current = await db.findTraining(user.id, id)
      if (!current) fail(404, '未找到该训练记录')
      const input = buildTrainingInput(data, current)
      if (Object.hasOwn(data, 'gearId') && input.gearId)
        await db.assertGearOwned(user.id, input.gearId)
      const fields = Object.keys(data).map((key) => {
        if (key === 'date' || key === 'trainingDate') return 'date'
        if (key === 'type' || key === 'trainingType') return 'type'
        return key
      })
      const updated = await db.updateTraining(user.id, id, input, fields.length ? fields : Object.keys(input))
      if (!updated) fail(404, '未找到该训练记录')
      return updated
    }
    if (req.method === 'DELETE') {
      const deleted = await db.deleteTraining(user.id, id)
      if (!deleted) fail(404, '未找到该训练记录')
      return { deleted: true }
    }
    fail(405, 'Method not allowed')
  }
  // 装备管理：按会话 user.id 归属，仅本人可见；累计里程/爬升/次数由 db 单 SQL 聚合。
  // /api/v1/gear 与 /api/v1/gear/checklist 先于 /:id 匹配，:id 仅匹配数字。
  if (url.pathname === '/api/v1/gear') {
    const user = await auth.requireUser(req)
    if (req.method === 'GET') {
      const filters = normalizeGearFilters(
        url.searchParams.get('status') ?? '',
        url.searchParams.get('category') ?? '',
      )
      return { items: await db.listGear(user.id, filters) }
    }
    if (req.method === 'POST') {
      const data = await body(req)
      const input = buildGearInput(data, {}, { userId: user.id })
      return db.createGear(user.id, input)
    }
    fail(405, 'Method not allowed')
  }
  if (url.pathname === '/api/v1/gear/checklist') {
    const user = await auth.requireUser(req)
    if (req.method === 'GET') {
      const raceId = (url.searchParams.get('raceId') || '').trim()
      if (!raceId || raceId.length > 200) fail(422, '请提供赛事 ID。')
      const group = (url.searchParams.get('group') || '').trim()
      const result = await db.gearChecklist(user.id, raceId, group)
      if (!result) fail(404, '未找到该赛事。')
      return result
    }
    if (req.method === 'PUT') {
      const data = await body(req)
      if (typeof data.raceId === 'string') data.raceId = await resolveRaceIdValue(data.raceId)
      const entry = normalizeChecklistEntry(data)
      const saved = await db.saveGearChecklist(user.id, entry)
      if (!saved) fail(404, '未找到该赛事。')
      return saved
    }
    fail(405, 'Method not allowed')
  }
  const gearUsageMatch = /^\/api\/v1\/gear\/(\d+)\/usage$/.exec(url.pathname)
  if (gearUsageMatch) {
    const user = await auth.requireUser(req)
    if (req.method !== 'GET') fail(405, 'Method not allowed')
    const result = await db.gearUsage(user.id, gearUsageMatch[1])
    if (!result) throw gearUnavailableError()
    return result
  }
  const gearMatch = /^\/api\/v1\/gear\/(\d+)$/.exec(url.pathname)
  if (gearMatch) {
    const user = await auth.requireUser(req)
    const id = gearMatch[1]
    if (req.method === 'PUT' || req.method === 'PATCH') {
      const data = await body(req)
      const current = await db.findGear(user.id, id)
      if (!current) throw gearUnavailableError()
      const input = buildGearInput(data, current, { userId: user.id })
      const updated = await db.updateGear(user.id, id, input)
      if (!updated) throw gearUnavailableError()
      if (current.photoKey && current.photoKey !== input.photoKey) await deletePhoto(current.photoKey)
      return updated
    }
    if (req.method === 'DELETE') {
      const current = await db.findGear(user.id, id)
      if (!current) throw gearUnavailableError()
      const deleted = await db.deleteGear(user.id, id)
      if (!deleted) throw gearUnavailableError()
      if (current.photoKey) await deletePhoto(current.photoKey)
      return { deleted: true }
    }
    fail(405, 'Method not allowed')
  }
  // 装备照片：复用赛事照片的 multipart 代理、对象存储、8 MB 与格式校验；
  // 上传仅返回 photoKey/photoUrl，随装备 photoKey 保存；读取按用户隔离。
  if (url.pathname === '/api/v1/gear-photos') {
    if (req.method !== 'POST') fail(405, 'Method not allowed')
    const user = await auth.requireUser(req)
    const file = await multipartPhoto(req)
    const key = await uploadPhoto(file.content, file.type, user.id)
    return { photoKey: key, photoUrl: buildGearPhotoUrl(key) }
  }
  if (url.pathname.startsWith('/api/v1/gear-photos/')) {
    if (req.method !== 'GET') fail(405, 'Method not allowed')
    const user = await auth.requireUser(req)
    const key = 'photos/' + url.pathname.slice('/api/v1/gear-photos/'.length)
    if (!isPhotoKey(key) || !key.startsWith(`photos/${user.id}/`)) fail(404, '照片不存在。')
    const object = await readPhoto(key)
    res.setHeader('Content-Type', object.contentType)
    res.setHeader('Cache-Control', 'private, max-age=300, stale-while-revalidate=86400')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.end(object.body)
    return
  }
  // 个人赛事（阶段 01）：按账号保存在服务端，登录用户以会话 user.id 归属，仅本人可见；
  // 忽略客户端传入的 userId/user_id（body 与 query 都不读取）。路径族 /api/v1/me/races。
  // migrate/dry-run、migrate/apply、migration-status 必须优先于 /:raceId 匹配。
  if (url.pathname === '/api/v1/me/races') {
    const user = await auth.requireUser(req)
    if (req.method === 'GET') return db.listMyRaces(user.id)
    if (req.method === 'POST') {
      const data = await body(req)
      if (typeof data.raceId === 'string') data.raceId = await resolveRaceIdValue(data.raceId)
      const input = buildMyRaceCreate(data)
      const { record, created } = await db.addMyRace(user.id, input)
      res.statusCode = created ? 201 : 200
      return record
    }
    fail(405, 'Method not allowed')
  }
  if (url.pathname === '/api/v1/me/races/migrate/dry-run') {
    const user = await auth.requireUser(req)
    if (req.method !== 'POST') fail(405, 'Method not allowed')
    const data = await body(req, MIGRATION_BODY_LIMIT)
    const items = await resolveMigrationRaceIds(validateMigrationItems(data.items))
    const existing = await db.listMyRaces(user.id)
    return dryRunMyRaceMigration(items, existing)
  }
  if (url.pathname === '/api/v1/me/races/migrate/apply') {
    const user = await auth.requireUser(req)
    if (req.method !== 'POST') fail(405, 'Method not allowed')
    const data = await body(req, MIGRATION_BODY_LIMIT)
    const items = await resolveMigrationRaceIds(validateMigrationItems(data.items))
    return db.applyMigration(user.id, items)
  }
  if (url.pathname === '/api/v1/me/races/migration-status') {
    const user = await auth.requireUser(req)
    if (req.method !== 'GET') fail(405, 'Method not allowed')
    return db.getMigrationStatus(user.id)
  }
  const myRaceMatch = /^\/api\/v1\/me\/races\/(.+)$/.exec(url.pathname)
  if (myRaceMatch) {
    const user = await auth.requireUser(req)
    if (req.method !== 'PUT' && req.method !== 'DELETE') fail(405, 'Method not allowed')
    const raceId = decodeRaceId(myRaceMatch[1])
    if (req.method === 'PUT') {
      if (!raceId) fail(422, '赛事 ID 无效。')
      const data = await body(req)
      if (typeof data.raceId === 'string') data.raceId = await resolveRaceIdValue(data.raceId)
      const input = buildMyRaceUpdate(data, raceId)
      const updated = await db.updateMyRaceGroups(user.id, raceId, input.selectedGroups)
      if (!updated) fail(404, '未找到该个人赛事')
      return updated
    }
    if (!raceId) fail(404, '未找到该个人赛事')
    const deleted = await db.deleteMyRace(user.id, raceId)
    if (!deleted) fail(404, '未找到该个人赛事')
    return { deleted: true }
  }
  const resultTrackMatch = /^\/api\/v1\/results\/(\d+)\/track(?:\/(file|delete|splits))?$/.exec(url.pathname)
  if (resultTrackMatch) {
    const user = await auth.requireUser(req)
    const id = resultTrackMatch[1]
    const action = resultTrackMatch[2] || ''
    if (action === 'splits' && req.method === 'GET') {
      const current = await db.findResult(user.id, id)
      if (!current) fail(404, '未找到该成绩记录')
      if (current.raceType !== 'trail' || !current.trackKey) fail(404, '该成绩没有轨迹文件。')
      return savedTrackSplits(current.trackKey)
    }
    if (action === 'file' && req.method === 'GET') {
      const current = await db.findResult(user.id, id)
      if (!current) fail(404, '未找到该成绩记录')
      check(current.raceType === 'trail' && current.trackKey, '该成绩没有轨迹文件。')
      const object = await readTrack(current.trackKey)
      res.setHeader('Content-Type', 'application/gpx+xml; charset=utf-8')
      res.setHeader('Content-Disposition', `attachment; filename="${trackDownloadName(current.trackName)}"`)
      res.setHeader('Cache-Control', 'private, max-age=60')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.end(object.body)
      return
    }
    if (action === 'delete' && req.method === 'DELETE') {
      return withResultLock(id, async () => {
        const current = await db.findResult(user.id, id)
        if (!current) fail(404, '未找到该成绩记录')
        const updated = await db.setResultTrack(user.id, current.id, null, '')
        if (!updated) fail(422, '仅越野赛支持删除轨迹文件。')
        if (current.trackKey) await deleteTrack(current.trackKey)
        return { ...updated, result: updated }
      })
    }
    if (!action && req.method === 'POST') {
      const file = await multipartTrack(req)
      if (file.content.length > MAX_TRACK_BYTES) fail(413, '轨迹文件不能超过 8 MB。')
      // 空 MIME 经 multipart 会变成 application/octet-stream；该类型必须同时具备
      // .gpx 扩展名与有效 GPX 内容（下方 parseGpx 完整校验），不信任浏览器声明的 MIME。
      if (GENERIC_TRACK_CONTENT_TYPES.has(normalizeTrackContentType(file.type)) &&
          !/\.gpx$/i.test(pathBasename(file.name)))
        fail(422, '仅支持 GPX 轨迹文件。')
      const segments = parseGpx(file.content)
      // 一次解析/平滑同时产出回填统计与每公里分段；时间戳无效只影响 splits 可用性。
      const analysis = analyzeGpx(segments)
      return withResultLock(id, async () => {
        const current = await db.findResult(user.id, id)
        if (!current) fail(404, '未找到该成绩记录')
        check(current.raceType === 'trail', '仅越野赛支持上传轨迹文件。')
        const key = await uploadTrack(file.content, file.type, user.id)
        let updated
        try {
          updated = await db.setResultTrack(user.id, id, key, pathBasename(file.name))
          if (!updated) fail(404, '未找到该成绩记录')
        } catch (error) { await deleteTrack(key); throw error }
        if (current.trackKey && current.trackKey !== key) await deleteTrack(current.trackKey)
        let backfill
        try {
          backfill = backfillResult(analysis.stats, current)
          const fields = Object.keys(backfill.fields).filter(key => backfill.fields[key].updated)
          if (fields.length) {
            const input = Object.fromEntries(fields.map(key => [key, backfill.fields[key].value]))
            updated = await db.updateResult(user.id, id, input, fields)
            if (!updated) throw Error('result disappeared')
          }
        } catch (error) {
          console.error('GPX backfill failed:', error)
          backfill = backfillResult(null, current, true)
        }
        return { ok: true, result: updated, track: { name: updated.trackName }, backfill, splits: analysis.splits }
      })
    }
    fail(405, 'Method not allowed')
  }
  // 赛事照片（个人相册）：仅登录用户本人上传、查看与删除，与 results 同口径按 raceId 过滤。
  if (url.pathname === '/api/v1/race-photos' && req.method === 'GET') {
    const user = await auth.requireUser(req)
    return db.listPhotos(user.id, url.searchParams.get('raceId'))
  }
  if (url.pathname === '/api/v1/race-photos' && req.method === 'POST') {
    const user = await auth.requireUser(req)
    const file = await multipartPhoto(req)
    const raceId = url.searchParams.get('raceId')?.trim() || ''
    check(raceId.length <= 200, '赛事标识无效')
    const key = await uploadPhoto(file.content, file.type, user.id)
    try {
      const photo = await db.createPhoto(user.id, raceId, key, file.content.length)
      return { ...photo, fileUrl: '/api/v1/race-photos/' + photo.id + '/file' }
    } catch (error) {
      await deletePhoto(key)
      throw error
    }
  }
  const photoMatch = /^\/api\/v1\/race-photos\/([0-9a-f-]{36})$/.exec(url.pathname)
  if (photoMatch) {
    const user = await auth.requireUser(req)
    const id = photoMatch[1]
    if (req.method === 'DELETE') {
      const photo = await db.findPhoto(user.id, id)
      if (!photo) fail(404, '未找到该照片')
      await db.deletePhoto(user.id, id)
      await deletePhoto(photo.objectKey)
      return { deleted: true }
    }
    fail(405, 'Method not allowed')
  }
  const photoFileMatch = /^\/api\/v1\/race-photos\/([0-9a-f-]{36})\/file$/.exec(url.pathname)
  if (photoFileMatch) {
    const user = await auth.requireUser(req)
    const photo = await db.findPhoto(user.id, photoFileMatch[1])
    if (!photo) fail(404, '未找到该照片')
    const object = await readPhoto(photo.objectKey)
    res.setHeader('Content-Type', object.contentType)
    res.setHeader('Cache-Control', 'private, max-age=60')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.end(object.body)
    return
  }
  if (url.pathname === '/api/v1/profile/avatar') {
    const user = await auth.requireUser(req)
    if (req.method !== 'POST') fail(405, '请使用 POST')
    const file = await multipartAvatar(req)
    const key = await uploadAvatar(file.content, file.type, user.id)
    const current = await db.profile(user.id)
    await db.saveProfile(user.id, { ...(current || {}), nickname: current?.nickname || user.username, avatar: key })
    return { avatar: key, avatarUrl: buildAvatarUrl(key, avatarOrigin, avatarConfig) }
  }
  if (url.pathname.startsWith('/api/v1/avatars/')) {
    if (req.method !== 'GET') fail(405, '仅支持 GET')
    const key = 'avatars/' + url.pathname.slice('/api/v1/avatars/'.length)
    if (!isRelativeKey(key)) fail(400, '头像路径无效')
    const object = await readAvatar(key)
    res.setHeader('Content-Type', object.contentType)
    res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=86400')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.end(object.body)
    return
  }
  if (url.pathname.startsWith('/api/v1/auth/'))
    return auth.handle(req, res, url.pathname.slice('/api/v1/auth/'.length))
  if (url.pathname === '/api/v1/admin/ai-import-keys') {
    const createdBy = await auth.requireAdmin(req)
    if (req.method === 'GET') return db.listAiImportKeys()
    if (req.method === 'POST') {
      const data = await body(req)
      const label = normalizeAiImportKeyLabel(data.label)
      check(validAiImportKeyLabel(label), '标签不能为空、超过 64 个字符或包含控制字符')
      try {
        return await db.createAiImportKey({
          label,
          scope: AI_IMPORT_SCOPE,
          createdBy: createdBy || 'admin',
        })
      } catch (error) {
        if (error.code === '23505') fail(409, '同名标签的有效密钥已存在')
        throw error
      }
    }
    fail(405, 'Method not allowed')
  }
  const aiImportKeyMatch = /^\/api\/v1\/admin\/ai-import-keys\/([^/]+)$/.exec(url.pathname)
  if (aiImportKeyMatch) {
    await auth.requireAdmin(req)
    if (req.method !== 'DELETE') fail(405, 'Method not allowed')
    const id = aiImportKeyMatch[1]
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
      fail(404, '密钥不存在')
    const key = await db.revokeAiImportKey(id)
    if (!key) fail(404, '密钥不存在')
    return { revoked: true, key }
  }
  if (url.pathname === '/api/v1/admin/ai-import-key') {
    await auth.requireAdmin(req)
    if (req.method === 'GET') return { configured: await db.hasAiImportKey() }
    if (req.method === 'POST' || req.method === 'DELETE')
      fail(410, '旧版全局密钥接口已停用，请使用 /api/v1/admin/ai-import-keys 管理每把专属密钥')
    fail(405, 'Method not allowed')
  }
  if (url.pathname === '/api/v1/admin/races/ai-import') {
    if (req.method !== 'POST') fail(405, '请使用 POST')
    await requireAiImportCredential(req, db, trustedPrivateImport)
    const data = await body(req)
    check(!String(data.description || '').includes('\uFFFD') && !(Array.isArray(data.groups) && data.groups.some((group) => String(group.description || '').includes('\uFFFD'))), '赛事简介或组别描述包含替换字符，请核对原始编码并重新采集')
    const form = validate({ ...data, aiFetched: true, sourceType: 'AI 抓取' })
    const identityKey = raceIdentityKey(form)
    check(identityKey, '请填写赛事名称、比赛日期和地点以唯一标识赛事')
    const sourceName = typeof data.sourceName === 'string' && data.sourceName.trim()
      ? data.sourceName.trim().slice(0, 120) : 'AI 抓取'
    return record(await db.importRace({
      identityKey, sourceName, sourceUrl: form.sourceUrl,
      payload: JSON.stringify(manual(form, false)), generateCodes: true,
    }), true)
  }
  // 赛事详情「用 AI 重新抓取」：新路径必须在通用 /api/v1/admin/races/:id 之前匹配，
  // 尤其是 /api/v1/admin/races/refresh-requests 不能落入 :id。
  const REFRESH_STATUSES = ['pending', 'ready', 'applied', 'dismissed', 'failed']
  if (url.pathname === '/api/v1/admin/races/refresh-requests') {
    // 执行器拉取待处理请求：只接受有效 AI 导入 key，管理员 session 不作为备用认证。
    await requireAiImportCredential(req, db, trustedPrivateImport)
    if (req.method !== 'GET') fail(405, 'Method not allowed')
    const status = url.searchParams.has('status') ? url.searchParams.get('status') : 'pending'
    check(REFRESH_STATUSES.includes(status), '状态筛选条件无效')
    const requests = []
    for (const request of await db.listRefreshRequests(status)) {
      const raceRow = await db.find(request.raceId, true)
      if (!raceRow) continue
      requests.push({
        requestId: request.requestId,
        raceId: request.raceId,
        status: request.status,
        createdAt: request.createdAt,
        requestedBy: request.requestedBy,
        race: record(raceRow, true),
      })
    }
    return { requests }
  }
  const refreshCreateMatch = /^\/api\/v1\/admin\/races\/([a-zA-Z0-9_-]+)\/refresh-requests$/.exec(url.pathname)
  if (refreshCreateMatch) {
    const actor = await auth.requireAdmin(req)
    if (req.method !== 'POST') fail(405, 'Method not allowed')
    const raceId = refreshCreateMatch[1]
    if (!(await db.find(raceId, true))) fail(404, '赛事不存在')
    const { request, reused } = await db.createRefreshRequest(raceId, typeof actor === 'string' ? actor : '')
    if (!request) fail(404, '赛事不存在')
    res.statusCode = reused ? 200 : 201
    return { requestId: request.requestId, status: request.status, reused }
  }
  const refreshItemMatch = /^\/api\/v1\/admin\/races\/([a-zA-Z0-9_-]+)\/refresh-requests\/([0-9a-fA-F-]{36})(?:\/(apply|dismiss|result))?$/.exec(url.pathname)
  if (refreshItemMatch) {
    const [, raceId, requestId, action = ''] = refreshItemMatch
    if (action === 'result') {
      // 执行器回填候选或失败原因：只接受有效 AI 导入 key，不写 races 表。
      await requireAiImportCredential(req, db, trustedPrivateImport)
      if (req.method !== 'POST') fail(405, 'Method not allowed')
      const request = await db.findRefreshRequest(raceId, requestId)
      if (!request) fail(404, '抓取请求不存在')
      if (!['pending', 'ready'].includes(request.status))
        fail(409, '该抓取请求已结束，无法回填结果')
      const data = await body(req)
      if (data.error !== undefined && data.error !== null) {
        check(typeof data.error === 'string' && data.error.trim() !== '', '失败原因不能为空')
        const error = data.error.trim().slice(0, 2000)
        const updated = await db.updateRefreshRequestResult(raceId, requestId, {
          status: 'failed', payload: null,
          sourceName: request.sourceName, sourceUrl: request.sourceUrl, error,
        })
        if (!updated) {
          const current = await db.findRefreshRequest(raceId, requestId)
          if (!current) fail(404, '抓取请求不存在')
          fail(409, '该抓取请求已结束，无法回填结果')
        }
        return { requestId: updated.requestId, status: 'failed' }
      }
      check(data.payload && typeof data.payload === 'object' && !Array.isArray(data.payload), '缺少抓取结果 payload')
      check(
        !String(data.payload.description || '').includes('\uFFFD') &&
          !(Array.isArray(data.payload.groups) && data.payload.groups.some((group) => String(group?.description || '').includes('\uFFFD'))),
        '赛事简介或组别描述包含替换字符，请核对原始编码并重新采集',
      )
      const form = validate({ ...data.payload, aiFetched: true, sourceType: 'AI 抓取' })
      if (data.sourceUrl !== undefined && data.sourceUrl !== null && typeof data.sourceUrl !== 'string')
        fail(422, '来源链接格式错误')
      const sourceUrlInput = typeof data.sourceUrl === 'string' ? data.sourceUrl.trim() : ''
      if (sourceUrlInput && !validHttpUrl(sourceUrlInput)) fail(422, '请填写有效的 HTTP 或 HTTPS 链接')
      const sourceUrl = sourceUrlInput || form.sourceUrl || ''
      const sourceName = typeof data.sourceName === 'string' && data.sourceName.trim()
        ? data.sourceName.trim().slice(0, 120) : 'AI 抓取'
      const updated = await db.updateRefreshRequestResult(raceId, requestId, {
        status: 'ready', payload: manual(form, false), sourceName, sourceUrl, error: '',
      })
      if (!updated) {
        const current = await db.findRefreshRequest(raceId, requestId)
        if (!current) fail(404, '抓取请求不存在')
        fail(409, '该抓取请求已结束，无法回填结果')
      }
      return { requestId: updated.requestId, status: 'ready', sourceName: updated.sourceName, sourceUrl: updated.sourceUrl }
    }
    await auth.requireAdmin(req)
    if (action === '') {
      if (req.method !== 'GET') fail(405, 'Method not allowed')
      const request = await db.findRefreshRequest(raceId, requestId)
      if (!request) fail(404, '抓取请求不存在')
      const result = {
        requestId: request.requestId,
        status: request.status,
        sourceName: request.sourceName,
        sourceUrl: request.sourceUrl,
        error: request.error,
        updatedAt: request.updatedAt,
        createdAt: request.createdAt,
      }
      if (request.status === 'ready') {
        const race = await db.find(raceId, true)
        if (!race) fail(404, '赛事不存在')
        result.payload = request.payload
        result.raceVersion = race.version
      }
      return result
    }
    if (action === 'dismiss') {
      if (req.method !== 'POST') fail(405, 'Method not allowed')
      const request = await db.dismissRefreshRequest(raceId, requestId)
      if (!request) fail(404, '抓取请求不存在')
      return { requestId: request.requestId, status: request.status }
    }
    // action === 'apply'
    if (req.method !== 'POST') fail(405, 'Method not allowed')
    const request = await db.findRefreshRequest(raceId, requestId)
    if (!request) fail(404, '抓取请求不存在')
    const raceRow = await db.find(raceId, true)
    if (!raceRow) fail(404, '赛事不存在')
    if (request.status !== 'ready') fail(409, '该抓取结果当前不可覆盖，请重新抓取')
    const data = await optionalJsonBody(req)
    const currentVersion = raceRow.version
    let expectedVersion = currentVersion
    if (Object.hasOwn(data, 'version') && data.version !== undefined && data.version !== null) {
      check(Number.isSafeInteger(data.version) && data.version > 0, '需要有效的版本号')
      if (data.version !== currentVersion) fail(409, '赛事数据已被修改，请刷新后重试')
      expectedVersion = data.version
    }
    check(
      request.payload && typeof request.payload === 'object' && !Array.isArray(request.payload) &&
        request.payload.form && typeof request.payload.form === 'object' && !Array.isArray(request.payload.form),
      '抓取结果无效，请重新抓取',
    )
    const prev = record(raceRow, true)
    const form = validate({
      ...request.payload.form,
      aiFetched: false,
      sourceType: 'AI 抓取',
      reviewStatus: prev.reviewStatus,
    })
    const payload = manual(form, !!prev.demo)
    const applied = await db.applyRefreshRequest({
      raceId, requestId, payload: JSON.stringify(payload), version: expectedVersion,
    })
    if (applied.error === 'not_found') fail(404, '抓取请求不存在')
    if (applied.error === 'not_ready') fail(409, '该抓取结果当前不可覆盖，请重新抓取')
    if (applied.error === 'conflict') fail(409, '赛事数据已被修改，请刷新后重试')
    return record(applied.row, true)
  }
  const evidenceMatch = /^\/api\/v1\/admin\/races\/([a-zA-Z0-9_-]+)\/import-evidence$/.exec(url.pathname)
  if (evidenceMatch) {
    await auth.requireAdmin(req)
    if (req.method === 'GET') return db.importEvidence(evidenceMatch[1])
    if (req.method !== 'POST') fail(405, '请使用 POST')
    const choice = await body(req)
    check(typeof choice.field === 'string' && typeof choice.source === 'string' && Object.hasOwn(choice, 'value'), '请选择字段和值')
    const result = await db.resolveImportEvidence(evidenceMatch[1], choice)
    if (!result) fail(404, '来源证据不存在')
    return record(result, true)
  }
  // A. 运营看板：管理端质量汇总（计数与 admin/races?quality= 共用同一 SQL 口径）。
  if (url.pathname === '/api/v1/admin/quality-summary') {
    await auth.requireAdmin(req)
    if (req.method !== 'GET') fail(405, 'Method not allowed')
    return db.qualitySummary()
  }
  // B2. 管理员账号管理：列出跑者、重置密码（一次性临时密码）、审计日志。
  if (url.pathname === '/api/v1/admin/accounts') {
    await auth.requireAdmin(req)
    if (req.method !== 'GET') fail(405, 'Method not allowed')
    return { accounts: await db.listRunnerAccounts() }
  }
  const resetPasswordMatch = /^\/api\/v1\/admin\/accounts\/([^/]+)\/reset-password$/.exec(url.pathname)
  if (resetPasswordMatch) {
    const actor = await auth.requireAdmin(req)
    if (req.method !== 'POST') fail(405, 'Method not allowed')
    const targetId = resetPasswordMatch[1]
    const target = await db.findRunnerAccount(targetId)
    if (!target) fail(404, '跑者账号不存在')
    const temporaryPassword = generateTemporaryPassword(target.username)
    const result = await db.resetRunnerPassword(
      targetId, await hashPassword(temporaryPassword), actor)
    if (!result) fail(404, '跑者账号不存在')
    return {
      userId: result.userId,
      username: result.username,
      temporaryPassword,
      mustChangePassword: true,
    }
  }
  if (url.pathname === '/api/v1/admin/audit-log') {
    await auth.requireAdmin(req)
    if (req.method !== 'GET') fail(405, 'Method not allowed')
    const q = url.searchParams
    const limit = q.has('limit') ? Number(q.get('limit')) : 20
    const offset = q.has('offset') ? Number(q.get('offset')) : 0
    check(Number.isInteger(limit) && limit >= 1 && limit <= 100, '每页条数必须在 1 到 100 之间')
    check(Number.isSafeInteger(offset) && offset >= 0, '分页偏移无效')
    return db.listAuditLog({ limit, offset })
  }
  // D. 管理端口碑列表与隐藏/恢复。
  if (url.pathname === '/api/v1/admin/reviews') {
    await auth.requireAdmin(req)
    if (req.method !== 'GET') fail(405, 'Method not allowed')
    const q = url.searchParams
    const status = q.get('status') || ''
    check(['', 'published', 'hidden'].includes(status), '筛选条件无效')
    const limit = q.has('limit') ? Number(q.get('limit')) : 20
    const offset = q.has('offset') ? Number(q.get('offset')) : 0
    check(Number.isInteger(limit) && limit >= 1 && limit <= 100, '每页条数必须在 1 到 100 之间')
    check(Number.isSafeInteger(offset) && offset >= 0, '分页偏移无效')
    const raceId = (q.get('raceId') || '').trim()
    const page = await db.adminReviewPage({ status, raceId, limit, offset })
    return { ...page, limit, offset }
  }
  const reviewHideMatch = /^\/api\/v1\/admin\/reviews\/([^/]+)\/hide$/.exec(url.pathname)
  if (reviewHideMatch) {
    const actor = await auth.requireAdmin(req)
    if (req.method !== 'POST') fail(405, 'Method not allowed')
    const id = reviewHideMatch[1]
    if (!/^\d+$/.test(id)) fail(404, '评价不存在')
    const data = await body(req)
    if (typeof data.hidden !== 'boolean') fail(422, '请指定隐藏状态')
    const review = await db.setReviewHidden(id, data.hidden, actor)
    if (!review) fail(404, '评价不存在')
    return { review }
  }
  // C. 同场成绩分布 / 百分位（登录只读；不返回任何他人明细）。
  const resultStatsMatch = /^\/api\/v1\/races\/([^/]+)\/result-stats$/.exec(url.pathname)
  if (resultStatsMatch) {
    const user = await auth.requireUser(req)
    if (req.method !== 'GET') fail(405, 'Method not allowed')
    const raceId = decodeRaceId(resultStatsMatch[1])
    if (!raceId || !(await db.raceExists(raceId))) fail(404, '赛事不存在')
    const group = (url.searchParams.get('group') || '').trim()
    const { sampleSeconds, meRecord } = await db.resultStats(raceId, group, user.id)
    return buildResultStats({ raceId, group, sampleSeconds, meRecord })
  }
  // D. 赛事口碑公开读（无需登录；软会话识别本人点评）。
  const raceReviewsMatch = /^\/api\/v1\/races\/([^/]+)\/reviews$/.exec(url.pathname)
  if (raceReviewsMatch) {
    if (req.method !== 'GET') fail(405, 'Method not allowed')
    const q = url.searchParams
    const limit = q.has('limit') ? Number(q.get('limit')) : 10
    const offset = q.has('offset') ? Number(q.get('offset')) : 0
    check(Number.isInteger(limit) && limit >= 1 && limit <= 50, '每页条数必须在 1 到 50 之间')
    check(Number.isSafeInteger(offset) && offset >= 0, '分页偏移无效')
    const raceId = decodeRaceId(raceReviewsMatch[1])
    if (!raceId || !(await db.raceExists(raceId))) fail(404, '赛事不存在')
    const viewer = await auth.optionalUser(req)
    const page = await db.reviewPage(raceId, { limit, offset, viewerId: viewer?.id || null })
    const myReview = viewer ? await db.myReview(raceId, viewer.id) : null
    return {
      raceId,
      summary: page.summary,
      reviews: page.reviews,
      myReview,
      total: page.total,
      limit,
      offset,
      hasMore: offset + page.reviews.length < page.total,
    }
  }
  // D. 跑者点评创建/更新（一人一条）与删除。
  const raceReviewMatch = /^\/api\/v1\/races\/([^/]+)\/review$/.exec(url.pathname)
  if (raceReviewMatch) {
    const user = await auth.requireUser(req)
    if (req.method === 'DELETE') {
      const raceId = decodeRaceId(raceReviewMatch[1])
      if (!raceId) fail(404, '评价不存在')
      const deleted = await db.deleteReview(user.id, raceId)
      if (!deleted) fail(404, '评价不存在')
      return { deleted: true }
    }
    if (req.method !== 'PUT') fail(405, 'Method not allowed')
    const raceId = decodeRaceId(raceReviewMatch[1])
    if (!raceId || !(await db.raceExists(raceId))) fail(404, '赛事不存在')
    const data = await body(req)
    const normalized = normalizeReviewInput(data)
    if (normalized.error) fail(422, normalized.error)
    const { rating, content } = normalized.value
    if (containsBlockedContent(content)) fail(422, '内容包含不当用语，请修改后再提交。')
    if (!(await db.hasFinishedResult(user.id, raceId)))
      fail(422, '只有在该赛事有完赛成绩后才能评价。')
    const reviewKey = `user:${user.id}`
    if ((await db.countAttempts('review', reviewKey, REVIEW_WINDOW_MS)) >= REVIEW_LIMIT)
      fail(429, '评价过于频繁，请稍后再试。')
    const result = await db.saveReview(user.id, raceId, { rating, content })
    await db.recordAttempt('review', reviewKey)
    return result
  }
  const match = /^\/api\/v1\/(admin\/)?races(?:\/([a-zA-Z0-9_-]+))?$/.exec(
    url.pathname,
  )
  if (!match) fail(404, '接口不存在')
  const [, admin, id] = match
  if (admin) await auth.requireAdmin(req)
  if (req.method === 'GET') {
    if (id) return record(await db.find(id, admin), admin)
    const q = url.searchParams
    if (admin) {
      const limit = q.has('limit') ? Number(q.get('limit')) : 100
      const offset = q.has('offset') ? Number(q.get('offset')) : 0
      check(Number.isInteger(limit) && limit >= 1 && limit <= 100, '每页条数必须在 1 到 100 之间')
      check(Number.isSafeInteger(offset) && offset >= 0, '分页偏移无效')
      const quality = q.get('quality') || ''
      check(!quality || ADMIN_QUALITY_FILTERS.includes(quality), '筛选条件无效')
      const result = await db.adminPage({
        limit,
        offset,
        type: q.get('type') || '',
        status: q.get('status') || '',
        keyword: (q.get('q') || '').trim().toLowerCase(),
        reviewStatus: q.get('reviewStatus') || '',
        sourceType: q.get('sourceType') || '',
        quality: q.get('quality') || '',
      })
      return {
        races: result.rows.slice(0, limit).map((row) => record(row, true)),
        total: result.total,
        hasMore: result.hasMore,
        publishedCount: result.publishedCount,
        hiddenCount: result.hiddenCount,
      }
    }
    const dateFrom = q.get('dateFrom') || ''
    const dateTo = q.get('dateTo') || ''
    const openNow = q.get('openNow') === '1'
    const sort = q.get('sort') === 'date' ? 'date' : ''
    if (dateFrom) validDate(dateFrom)
    if (dateTo) validDate(dateTo)
    check(!dateFrom || !dateTo || dateFrom <= dateTo, '结束日期不能早于开始日期')
    if (q.has('limit')) {
      const limit = Number(q.get('limit'))
      const offset = Number(q.get('offset') ?? 0)
      check(Number.isInteger(limit) && limit >= 1 && limit <= 100, '每页条数必须在 1 到 100 之间')
      check(Number.isSafeInteger(offset) && offset >= 0, '分页偏移无效')
      const page = {
        limit,
        offset,
        type: q.get('type') || '',
        status: q.get('status') || '',
        keyword: (q.get('q') || '').trim().toLowerCase(),
        dateFrom,
        dateTo,
        sort,
      }
      if (openNow) {
        const result = await db.openNow(page)
        return {
          races: result.rows.slice(0, limit).map((row) => record(row, false)),
          hasMore: result.hasMore,
          total: result.total,
        }
      }
      const rows = await db.listPage(page)
      const result = {
        races: rows.slice(0, limit).map((row) => record(row, false)),
        hasMore: rows.length > limit,
      }
      if (dateFrom || dateTo) result.total = await db.countPage(page)
      if (q.get('summary') === '1') {
        const today = q.get('today') || ''
        if (today) validDate(today)
        const summary = (await db.list(false))
          .map((row) => record(row, false))
          .filter(
            (r) =>
              ['type', 'region', 'status'].every(
                (k) => !q.get(k) || q.get(k) === r[k],
              ) &&
              (!dateFrom || (r.date && r.date >= dateFrom)) &&
              (!dateTo || (r.date && r.date <= dateTo)) &&
              [r.name, r.location, r.region, r.source]
                .join(' ')
                .toLowerCase()
                .includes((q.get('q') || '').trim().toLowerCase()),
          )
        const localDay = (value) => String(value || '').match(/\d{4}-\d{2}-\d{2}/)?.[0] || ''
        // 与 /races?openNow=1 使用同一条 SQL 口径，确保首页列表与 summary.open 一致。
        const openPage = await db.openNow({ limit: 4, offset: 0 })
        const open = openPage.rows.map((row) => record(row, false))
        result.summary = {
          total: summary.length,
          open: openPage.total,
          today: summary.filter((row) => localDay(row.created) === today).length,
          months: Object.entries(summary.reduce((counts, race) => {
            const month = localDay(race.date).slice(0, 7)
            if (month) counts[month] = (counts[month] || 0) + 1
            return counts
          }, {})).sort(([a], [b]) => a.localeCompare(b)),
          regions: Object.entries(summary.reduce((counts, race) => {
            if (race.region) counts[race.region] = (counts[race.region] || 0) + 1
            return counts
          }, {})).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN')),
          dates: summary.map((race) => localDay(race.date)).filter(Boolean),
          focusRaces: summary.filter((race) => today && race.date >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 3),
          upcoming: open.map((row) => ({
            id: row.id,
            date: localDay(row.deadline).slice(5),
            title: row.name,
          })),
        }
      }
      return result
    }
    return (await db.list(false))
      .map((row) => record(row, false))
      .filter(
        (r) =>
          ['type', 'region', 'status'].every(
            (k) => !q.get(k) || q.get(k) === r[k],
          ) &&
          (!dateFrom || (r.date && r.date >= dateFrom)) &&
          (!dateTo || (r.date && r.date <= dateTo)) &&
          [r.name, r.location, r.region, r.source]
            .join(' ')
            .toLowerCase()
            .includes((q.get('q') || '').trim().toLowerCase()),
      )
  }
  if (!admin || !(id ? ['PUT', 'PATCH'] : ['POST']).includes(req.method))
    fail(405, '不支持此操作')
  // 管理端鉴权已在路由匹配后（GET 与写路径共用）统一执行，这里不再重复查询会话。
  const data = await body(req)
  const now = new Date().toISOString()
  if (!id) {
    const form = validate(data)
    if (['AI 抓取', '每日赛事检索(补录)'].includes(form.sourceType))
      form.reviewStatus = 'auto_fetched'
    // 赛事 id 由服务端生成 8 位短码并在主键冲突时重试；忽略客户端传入的任何自定义 id。
    return record(await db.createRace(JSON.stringify(manual(form, false))), true)
  }
  const prev = record(await db.find(id, true), true)
  check(
    Number.isSafeInteger(data.version) && data.version > 0,
    '需要有效的版本号',
  )
  let result
  if (req.method === 'PATCH') {
    check(typeof data.hidden === 'boolean', '请指定上下架状态')
    result = await db.update(true, +data.hidden, now, id, data.version ?? 0)
  } else {
    const payload = manual(validate(data), !!prev.demo)
    result = await db.update(false, JSON.stringify(payload), now, id, data.version ?? 0)
  }
  if (!result) fail(409, '记录已被修改，请刷新后重试')
  return record(result, true)
}
const server = createServer(async (req, res) => {
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  try {
    const localHost = req.headers.host
    if (!['127.0.0.1:' + port, 'localhost:' + port, '127.0.0.1:8080'].includes(localHost))
      fail(403, '仅供本机访问')
    // Only the local gateway (127.0.0.1:8080) may supply the real external Host.
    // It validates the browser Host before forwarding; external callers cannot
    // reach this loopback listener directly, so client-supplied X-Forwarded-*
    // headers are ignored.
    const fromGateway = localHost === '127.0.0.1:8080'
    // The gateway reconstructs X-Forwarded-For from its validated TCP peer;
    // only forwarded headers from that loopback gateway are trusted.
    req.trustedGateway = fromGateway
    const forwarded = fromGateway && req.headers['x-forwarded-host']
      ? String(req.headers['x-forwarded-host']).split(',')[0].trim() : ''
    const requestHost = /^[a-z0-9.-]+(?::\d+)?$/i.test(forwarded) ? forwarded : localHost
    const url = new URL(req.url, 'http://' + requestHost)
    if (url.pathname.startsWith('/api/')) {
      const origin = req.headers.origin
      const sameOrigin = origin === 'http://' + requestHost || origin === 'https://' + requestHost
      const nativeAllowed = isNativeClientRequest(req.headers) &&
        (origin === undefined || NATIVE_ORIGINS.has(origin))
      if (!sameOrigin && !(origin === undefined && req.method === 'GET') && !nativeAllowed)
        fail(403, '来源不匹配')
      req.headers.host = requestHost
      const result = await api(req, url, res, false, requestHost)
      if (res.writableEnded) return
      if ((url.pathname === '/api/v1/me/races' && req.method === 'POST') ||
          (req.method === 'POST' && /\/refresh-requests$/.test(url.pathname))) {
        // POST 个人赛事与刷新请求由路由按新建/复用（已存在）分别设置 201/200。
      } else {
        res.statusCode =
          req.method === 'POST' &&
          (url.pathname.endsWith('/races') ||
            url.pathname.endsWith('/races/ai-import') ||
            url.pathname === '/api/v1/auth/register' ||
            url.pathname === '/api/v1/admin/ai-import-keys' ||
            url.pathname === '/api/v1/results' ||
            url.pathname === '/api/v1/trainings' ||
            url.pathname === '/api/v1/gear')
            ? 201
            : 200
      }
      res.end(JSON.stringify(result))
      return
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      const pageMatch = /^\/(m\/)?races\/([^/]+)$/.exec(url.pathname)
      if (pageMatch) {
        let pageId = pageMatch[2]
        try { pageId = decodeURIComponent(pageId) } catch {}
        let resolved = null
        try {
          resolved = await db.resolveRaceId(pageId)
        } catch (error) {
          // 映射表查询失败不影响正常页面加载，回退 index.html。
          console.error('赛事页面重定向查询失败:', error?.message || error)
        }
        if (resolved && resolved !== pageId) {
          res.writeHead(301, {
            Location: `/${pageMatch[1] || ''}races/${encodeURIComponent(resolved)}` + rawQuery(req),
          })
          res.end()
          return
        }
      }
    }
    if (req.method !== 'GET') fail(405, '仅支持 GET')
    if (url.pathname === '/status.json') {
      try {
        const { version, sha } = JSON.parse(
          readFileSync(join(dist, 'status.json'), 'utf8'),
        )
        // New releases are vX.Y.Z-YYYYMMDD-<4-char-sha>; legacy X.Y.Z remains readable.
        const validVersion = /^(?:v\d+\.\d+\.\d+-\d{8}-[a-f0-9]{4}|\d+\.\d+\.\d+)$/.test(version)
        if (!validVersion || !/^[a-f0-9]{40}$/.test(sha))
          fail(500, '发布信息无效')
        res.end(JSON.stringify({ version, sha }))
        return
      } catch (error) {
        if (error.code === 'ENOENT') fail(404, '暂无发布信息')
        throw error
      }
    }
    if (url.pathname === '/admin') {
      res.writeHead(302, { Location: '/admin/' })
      res.end()
      return
    }
    if (url.pathname === '/m') {
      res.writeHead(302, { Location: '/m/' })
      res.end()
      return
    }
    const prefix = url.pathname.startsWith('/m/')
      ? '/m'
      : url.pathname.startsWith('/admin/') ? '/admin' : ''
    const local = url.pathname.slice(prefix.length)
    const asset = /^\/assets\/[\w.-]+\.(css|js)$/.exec(local)
    const path = prefix + (asset ? local : '/index.html')
    const file = readFileSync(join(dist, path))
    res.setHeader(
      'Content-Type',
      (asset
        ? { css: 'text/css', js: 'text/javascript' }[asset[1]]
        : 'text/html') + '; charset=utf-8',
    )
    res.end(file)
  } catch (err) {
    if (!err.status && err.code === '23514') {
      err.status = 422
      err.message = '提交的数据不符合要求，请检查后重试。'
    }
    if (!err.status) console.error(err.stack || err.message || err)
    res.statusCode = err.status || 500
    if (err.retryAfterSeconds) res.setHeader('Retry-After', String(err.retryAfterSeconds))
    res.end(
      JSON.stringify({
        ...(err.code === 'conflict' ? { ok: false, code: 'conflict', current: err.current } : {}),
        ...(err.code === 'duplicate' ? { code: 'duplicate' } : {}),
        ...(err.exposeCode ? { code: err.code } : {}),
        ...(err.exposeCode && err.retryAfterSeconds ? { retryAfterSeconds: err.retryAfterSeconds } : {}),
        ...(err.code === 'must_change_password' ? { code: 'must_change_password' } : {}),
        error: err.status ? err.message : '服务异常，请稍后重试。',
      }),
    )
  }
})
server.listen(port, '127.0.0.1', () =>
  console.log('RacePro http://127.0.0.1:' + port),
)

const privateEnabled = process.env.RACEPRO_AI_IMPORT_PRIVATE_ENABLED === 'true'
if (privateEnabled) {
  const privatePort = Number(process.env.RACEPRO_AI_IMPORT_PRIVATE_PORT)
  if (!Number.isInteger(privatePort) || privatePort < 1 || privatePort > 65535)
    throw Error('Private AI import requires a valid local port')
  const privateServer = createPrivateAiImportServer({
    clients: ['127.0.0.1'],
    handle: req => api(req, new URL(req.url, 'http://private-import.invalid'), null, true),
  })
  privateServer.listen(privatePort, '127.0.0.1', () =>
    console.log(`RacePro private AI import 127.0.0.1:${privatePort}`),
  )
}
