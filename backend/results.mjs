// 个人成绩字段校验：成绩直接绑定当前登录用户，不做姓名/身份证号匹配，不做管理员录入。
// source/sourceNote/verified 由服务端控制（阶段 04-B 起 source 可为 manual/ai_import/web_import），
// 客户端只能提交 sourceUrl（http/https、≤500 字符），其余来源字段一律忽略。
// 枪声成绩 gunTime 与净成绩 netTime 分开维护；历史 finishTime 等价于 netTime。
// 越野赛专属字段（净距离、净爬升、净下降、GPX 轨迹、单场 ITRA 表现分）仅对 trail 类型维护。
// 装备关联（gearId）选填：null/空串表示清除，数字或数字字符串由路由层校验归属。
import { normalizeGearId, existingGearId } from './gear.mjs'
export const STATUSES = ['finished', 'dnf', 'dns', 'dq']
export const RACE_TYPES = ['trail', 'marathon']
export const RESULT_SOURCES = ['manual', 'ai_import', 'web_import']
// 标准距离组别（阶段 04-A）：PB 按该组别分组取最短用时；空值不参与 PB。
// 与 race_results.standard_group 的 CHECK 约束保持一致。
export const STANDARD_GROUPS = ['5', '10', '半马', '全马', '50', '100', '其他']
export const RESULT_LIMITS = {
  raceName: 100,
  groupName: 50,
  bibNo: 20,
  notes: 1000,
  trackName: 200,
  sourceUrl: 500,
  sourceNote: 200,
}
const SOURCE_URL_MESSAGE = '来源链接需为 http/https 地址且不超过 500 个字符。'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^(\d{1,2}):([0-5]\d):([0-5]\d)$/
const DECIMAL_RE = /^\d+(\.\d+)?$/

// 来源链接：仅接受 http/https 的合法 URL，trim 后可为空串（表示清除来源链接）。
export function normalizeSourceUrl(value) {
  if (typeof value !== 'string') throw invalid(SOURCE_URL_MESSAGE)
  const text = value.trim()
  if (!text) return ''
  if (text.length > RESULT_LIMITS.sourceUrl || !/^https?:\/\//i.test(text)) throw invalid(SOURCE_URL_MESSAGE)
  let url
  try {
    url = new URL(text)
  } catch {
    throw invalid(SOURCE_URL_MESSAGE)
  }
  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    !url.hostname || url.username || url.password
  ) throw invalid(SOURCE_URL_MESSAGE)
  return text
}

// 来源域名：取 URL host（含非默认端口时同 host），去掉常见的 www. 前缀，用于展示与 source_note。
export function sourceHost(value) {
  const url = value instanceof URL ? value : new URL(value)
  return url.host.replace(/^www\./i, '')
}

// 统一按 Asia/Shanghai（UTC+8，无夏令时）取自然日，供来源备注日期与每日限频共用。
export function shanghaiDate(now = new Date()) {
  const date = now instanceof Date ? now : new Date(now)
  return new Date(date.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

function buildSourceNote(sourceUrl, now) {
  const note = `${sourceHost(sourceUrl)} · ${shanghaiDate(now)}`
  return note.length > RESULT_LIMITS.sourceNote ? note.slice(0, RESULT_LIMITS.sourceNote) : note
}

// 由服务端决定 source/verified/source_note：
// - 创建（current 为空/undefined）：sourceUrl 非空 → web_import + 待验证；为空 → manual。
// - 编辑（仅当提交里显式带 sourceUrl 时由调用方传入）：URL 变化才重新标记待验证，
//   ai_import 保持来源类型不变（只更新 source_url/source_note）；显式置空时 web_import 降回 manual。
export function resolveResultSource({ current = null, sourceUrl = '', now = new Date() } = {}) {
  const nextUrl = normalizeSourceUrl(sourceUrl)
  if (!current || typeof current !== 'object') {
    if (nextUrl) {
      return {
        source: 'web_import',
        sourceUrl: nextUrl,
        sourceNote: buildSourceNote(nextUrl, now),
        verified: false,
      }
    }
    return { source: 'manual', sourceUrl: '', sourceNote: '', verified: false }
  }
  const currentSource = RESULT_SOURCES.includes(current.source) ? current.source : 'manual'
  const currentUrl = typeof current.sourceUrl === 'string' ? current.sourceUrl : ''
  const currentNote = typeof current.sourceNote === 'string' ? current.sourceNote : ''
  const currentVerified = Boolean(current.verified)
  // URL 未变化：保持现有来源类型、备注与验证状态，不清空也不重置。
  if (nextUrl && nextUrl === currentUrl) {
    return {
      source: currentSource,
      sourceUrl: nextUrl,
      sourceNote: currentNote,
      verified: currentVerified,
    }
  }
  if (!nextUrl) {
    if (currentSource === 'ai_import') {
      return { source: 'ai_import', sourceUrl: '', sourceNote: '', verified: currentVerified }
    }
    return { source: 'manual', sourceUrl: '', sourceNote: '', verified: false }
  }
  if (currentSource === 'ai_import') {
    return {
      source: 'ai_import',
      sourceUrl: nextUrl,
      sourceNote: buildSourceNote(nextUrl, now),
      verified: currentVerified,
    }
  }
  return {
    source: 'web_import',
    sourceUrl: nextUrl,
    sourceNote: buildSourceNote(nextUrl, now),
    verified: false,
  }
}

function invalid(message) {
  return Object.assign(new Error(message), { status: 422 })
}

function normalizeEventDate(value) {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw invalid('比赛日期格式错误。')
  const text = value.trim()
  if (!text) return null
  if (
    !DATE_RE.test(text) ||
    !Number.isFinite(Date.parse(text)) ||
    new Date(text).toISOString().slice(0, 10) !== text
  ) throw invalid('比赛日期格式应为 YYYY-MM-DD 且为合法日期。')
  return text
}

// 校验后统一成 HH:MM:SS 文本，交给 SQL 转 interval；越野赛常见的 30+ 小时完赛时间
// 不按 24 小时取模（已用 PGlite 验证 to_char(interval,'HH24:MI:SS') 对 30:00:00 这类
// 超过 24 小时的 interval 原样输出，不会被截断为 06:00:00）。
function normalizeTime(value, label) {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw invalid(`${label}格式错误。`)
  const text = value.trim()
  if (!text) return null
  const match = TIME_RE.exec(text)
  if (!match) throw invalid(`${label}格式应为 H:MM:SS 或 HH:MM:SS，例如 4:30:00 或 04:30:00。`)
  return match[1].padStart(2, '0') + ':' + match[2] + ':' + match[3]
}

function normalizeStandardGroup(value) {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw invalid('标准距离组别无效。')
  const text = value.trim()
  if (!text) return null
  if (!STANDARD_GROUPS.includes(text)) throw invalid('标准距离组别无效。')
  return text
}

function normalizeDecimal(value, label, max, { integer = false, scale, positive = false } = {}) {
  if (value === null || value === undefined) return null
  if (typeof value === 'boolean' || (typeof value !== 'number' && typeof value !== 'string'))
    throw invalid(`${label}格式错误。`)
  const text = (typeof value === 'number' ? String(value) : value.trim())
  if (text === '') return null
  const pattern = integer ? /^\d+$/ : DECIMAL_RE
  const limit = integer ? Math.floor(max) : max
  const numeric = Number(text)
  if (!pattern.test(text) || !Number.isFinite(numeric) || numeric > limit ||
      (positive && numeric <= 0)) {
    throw invalid(positive
      ? `${label}应为大于 0 且不超过 ${limit} 的数字。`
      : `${label}应为不超过 ${limit} 的非负数字。`)
  }
  if (!integer && scale !== undefined) {
    // 与数据库 numeric(p,s) 精度对齐，避免多出的小数位被静默四舍五入。
    const decimals = text.includes('.') ? text.split('.')[1].length : 0
    if (decimals > scale) throw invalid(`${label}最多保留 ${scale} 位小数。`)
  }
  return text
}

// 合并更新：未提交的字段沿用当前值，支持新增（current={}）和编辑两种场景；
// 一旦提交某字段则按完整规则校验。
export function buildResultInput(data, current = {}, options = {}) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw invalid('成绩格式错误')
  const has = (key) => Object.hasOwn(data, key)

  function text(key, label, max, required) {
    if (!has(key)) {
      const existing = current?.[key]
      return typeof existing === 'string' ? existing : ''
    }
    const raw = data[key]
    if (raw !== null && typeof raw !== 'string') throw invalid(`${label}格式错误。`)
    const value = (raw ?? '').trim()
    if (required && !value) throw invalid(`请填写${label}。`)
    if (value.length > max) throw invalid(`${label}不能超过 ${max} 个字符。`)
    return value
  }

  function rank(key, label) {
    if (!has(key)) {
      const existing = current?.[key]
      return existing === null || existing === undefined || existing === '' ? null : Number(existing)
    }
    const raw = data[key]
    if (raw === null || raw === undefined || (typeof raw === 'string' && !raw.trim())) return null
    if (typeof raw === 'boolean' || (typeof raw !== 'number' && typeof raw !== 'string'))
      throw invalid(`${label}格式错误。`)
    if (typeof raw === 'string' && !/^\d+$/.test(raw.trim())) throw invalid(`${label}应为正整数。`)
    const value = typeof raw === 'number' ? raw : Number(raw.trim())
    if (!Number.isInteger(value) || value <= 0 || value > 2147483647) throw invalid(`${label}应为正整数。`)
    return value
  }

  const raceName = text('raceName', '赛事名称', RESULT_LIMITS.raceName, true)
  const groupName = text('groupName', '组别', RESULT_LIMITS.groupName, false)

  // 标准距离组别：未提交时沿用当前记录；固定枚举，空值表示不参与 PB。
  let standardGroup = typeof current?.standardGroup === 'string' && STANDARD_GROUPS.includes(current.standardGroup)
    ? current.standardGroup : null
  if (has('standardGroup')) standardGroup = normalizeStandardGroup(data.standardGroup)
  const bibNo = text('bibNo', '参赛号码', RESULT_LIMITS.bibNo, false)
  const notes = text('notes', '备注', RESULT_LIMITS.notes, false)

  // 来源链接：未提交时沿用当前值；提交时必须是字符串（trim 后可为空串）且为合法 http/https URL。
  // 客户端提交的 source/verified/sourceNote 一律忽略，不进入返回值。
  let sourceUrl = typeof current?.sourceUrl === 'string' ? current.sourceUrl : ''
  if (has('sourceUrl')) sourceUrl = normalizeSourceUrl(data.sourceUrl)

  let raceId = typeof current?.raceId === 'string' ? current.raceId : null
  if (has('raceId')) {
    if (data.raceId !== null && typeof data.raceId !== 'string') throw invalid('赛事 ID 格式错误。')
    const value = typeof data.raceId === 'string' ? data.raceId.trim() : ''
    raceId = value || null
  }

  let eventDate = typeof current?.eventDate === 'string' ? current.eventDate : null
  if (has('eventDate')) eventDate = normalizeEventDate(data.eventDate)

  // 赛事类型：优先显式传入，其次查询 races 表按 raceId 推断，最后沿用当前记录。
  // 未关联公共赛事（raceId 为空或查无此赛事）时保持 null，后续可按公开赛事同步。
  let raceType = typeof current?.raceType === 'string' && RACE_TYPES.includes(current.raceType)
    ? current.raceType : null
  if (has('raceType')) {
    if (data.raceType !== null && data.raceType !== undefined && data.raceType !== '' &&
        !RACE_TYPES.includes(data.raceType))
      throw invalid('赛事类型无效。')
    raceType = data.raceType || null
  } else if (options.raceType && RACE_TYPES.includes(options.raceType)) {
    raceType = options.raceType
  }

  let gunTime = typeof current?.gunTime === 'string' ? current.gunTime : null
  if (has('gunTime')) gunTime = normalizeTime(data.gunTime, '枪声成绩')

  let netTime = typeof current?.netTime === 'string' ? current.netTime : null
  let finishTime = netTime
  if (has('netTime')) {
    netTime = normalizeTime(data.netTime, '净成绩')
  } else if (has('finishTime')) {
    // 兼容旧客户端提交单一 finishTime：视为净成绩。
    netTime = normalizeTime(data.finishTime, '完赛时间')
  } else if (netTime === null && typeof current?.finishTime === 'string') {
    // 兼容历史记录尚未回填的 finishTime，编辑时不会把它清空。
    netTime = normalizeTime(current.finishTime, '完赛时间')
  }
  // 历史 finish_time 列与 net_time 同步，兼容尚未迁移的读取逻辑。
  finishTime = netTime

  const trailFields = {
    netDistanceKm: null,
    elevationGainM: null,
    elevationLossM: null,
    trackKey: null,
    trackName: '',
    itraScore: null,
  }
  if (raceType === 'trail') {
    for (const key of Object.keys(trailFields)) {
      if (Object.hasOwn(current, key)) trailFields[key] = current[key]
    }
    if (has('netDistanceKm')) trailFields.netDistanceKm = normalizeDecimal(data.netDistanceKm, '净距离', 1000, { scale: 2, positive: true })
    if (has('elevationGainM')) trailFields.elevationGainM = normalizeDecimal(data.elevationGainM, '净爬升', 50000, { integer: true })
    if (has('elevationLossM')) trailFields.elevationLossM = normalizeDecimal(data.elevationLossM, '净下降', 50000, { integer: true })
    if (has('trackName')) trailFields.trackName = text('trackName', '轨迹文件名', RESULT_LIMITS.trackName, false)
    if (has('trackKey')) {
      const raw = data.trackKey
      if (raw !== null && typeof raw !== 'string') throw invalid('轨迹文件无效。')
      const value = (raw ?? '').trim()
      if (value && !options.isValidTrackKey?.(value)) throw invalid('轨迹文件无效。')
      trailFields.trackKey = value || null
    }
    if (has('itraScore')) {
      const value = normalizeDecimal(data.itraScore, 'ITRA 表现分', 2147483647, { integer: true })
      trailFields.itraScore = value === null ? null : Number(value)
    } else if (trailFields.itraScore !== null && trailFields.itraScore !== '') {
      trailFields.itraScore = Number(trailFields.itraScore)
    } else {
      trailFields.itraScore = null
    }
  } else if (['netDistanceKm', 'elevationGainM', 'elevationLossM', 'trackKey', 'trackName'].some(has)) {
    throw invalid('仅越野赛支持维护净距离、净爬升、净下降和轨迹文件。')
  } else if (has('itraScore') && data.itraScore !== null && data.itraScore !== undefined &&
      !(typeof data.itraScore === 'string' && !data.itraScore.trim())) {
    throw invalid('仅越野赛支持维护 ITRA 表现分。')
  }

  let rankOverall = rank('rankOverall', '总名次')
  let rankGender = rank('rankGender', '性别名次')
  const rankGroup = rank('rankGroup', '组别名次')
  const rankFields = {
    rankOverallGun: rank('rankOverallGun', '总枪声名次'),
    rankOverallNet: rank('rankOverallNet', '总净名次'),
    rankGenderGun: rank('rankGenderGun', '性别枪声名次'),
    rankGenderNet: rank('rankGenderNet', '性别净名次'),
    totalOverall: rank('totalOverall', '总人数'),
    totalGender: rank('totalGender', '性别人数'),
    totalGroup: rank('totalGroup', '组别人数'),
  }
  if (raceType === 'trail') {
    if (Object.values(rankFields).some(value => value !== null))
      throw invalid('越野赛不支持枪声、净名次和人数。')
  } else {
    for (const [legacy, modern, label] of [
      ['rankOverall', 'rankOverallNet', '总净名次'],
      ['rankGender', 'rankGenderNet', '性别净名次'],
    ]) {
      const oldValue = legacy === 'rankOverall' ? rankOverall : rankGender
      if (has(legacy) && has(modern) && oldValue !== rankFields[modern])
        throw invalid(`${label}与旧名次不一致。`)
      if (has(legacy) && !has(modern)) rankFields[modern] = oldValue
      else if (!has(modern) && rankFields[modern] === null) rankFields[modern] = oldValue
      if (legacy === 'rankOverall') rankOverall = rankFields[modern]
      else rankGender = rankFields[modern]
    }
    for (const [key, total, label] of [
      ['rankOverallGun', 'totalOverall', '总枪声名次'],
      ['rankOverallNet', 'totalOverall', '总净名次'],
      ['rankGenderGun', 'totalGender', '性别枪声名次'],
      ['rankGenderNet', 'totalGender', '性别净名次'],
      ['rankGroup', 'totalGroup', '组别名次'],
    ]) {
      const value = key === 'rankGroup' ? rankGroup : rankFields[key]
      if (value !== null && rankFields[total] !== null && value > rankFields[total])
        throw invalid(`${label}不能大于对应人数。`)
    }
  }

  let status = typeof current?.status === 'string' && STATUSES.includes(current.status) ? current.status : 'finished'
  if (has('status')) {
    if (typeof data.status !== 'string' || !STATUSES.includes(data.status)) throw invalid('请选择有效的成绩状态。')
    status = data.status
  }

  const gearId = has('gearId') ? normalizeGearId(data.gearId) : existingGearId(current?.gearId)

  return {
    raceId,
    raceName,
    eventDate,
    raceType,
    groupName,
    standardGroup,
    bibNo,
    gunTime,
    netTime,
    finishTime,
    ...trailFields,
    rankOverall,
    rankGender,
    rankGroup,
    ...rankFields,
    status,
    notes,
    sourceUrl,
    gearId,
  }
}

// 汇总接口（GET /api/v1/results/summary）的行 → 响应体。
// 数据库返回两类行：kind='totals'（总数与完赛数）与 kind='best'（每组别最佳一条）。
// 这里统一换算 timeSeconds 为数字、按 5/10/半马/全马/50/100/其他 固定顺序输出，只保留有 best 的组别。
export function summarizeResults(rows) {
  const list = Array.isArray(rows) ? rows : []
  const totalsRow = list.find((row) => row?.kind === 'totals')
  const totals = {
    results: Number(totalsRow?.totalsTotal ?? 0),
    finished: Number(totalsRow?.totalsFinished ?? 0),
  }
  const byGroup = new Map()
  for (const row of list) {
    if (!row || row.kind !== 'best') continue
    const group = row.standardGroup
    if (!STANDARD_GROUPS.includes(group)) continue
    byGroup.set(group, {
      group,
      count: Number(row.groupCount ?? 1),
      best: {
        resultId: row.id,
        raceId: row.raceId ?? null,
        raceName: row.raceName ?? '',
        eventDate: row.eventDate ?? null,
        raceType: row.raceType ?? null,
        netTime: row.netTime ?? null,
        gunTime: row.gunTime ?? null,
        timeSeconds: Number(row.timeSeconds),
        groupName: row.groupName ?? '',
        source: row.source ?? 'manual',
        verified: Boolean(row.verified),
      },
    })
  }
  const groups = STANDARD_GROUPS.filter((group) => byGroup.has(group)).map((group) => byGroup.get(group))
  return { totals, groups }
}
