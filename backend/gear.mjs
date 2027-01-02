// 装备管理纯函数：字段校验与合并更新、强制装备清单文本解析。
export const GEAR_CATEGORIES = ['running_shoe', 'trail_shoe', 'pack', 'headlamp', 'poles', 'apparel', 'other']
export const GEAR_STATUSES = ['active', 'retired']
export const GEAR_LIMITS = {
  name: 80,
  brand: 60,
  model: 60,
  notes: 500,
  priceCnyMax: 99999999.99,
  lifespanKmMax: 999999.99,
  // 与 PostgreSQL integer 上限一致（规格只要求大于 0 且为整数）。
  lifespanElevationMMax: 2147483647,
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const DECIMAL2_RE = /^\d+(\.\d{1,2})?$/
const INTEGER_RE = /^\d+$/
const GEAR_ID_RE = /^\d{1,18}$/
export const GEAR_UNAVAILABLE_MESSAGE = '装备不存在或不可用。'
const GEAR_PHOTO_KEY_RE = /^photos\/[0-9a-f-]+\/[0-9a-f-]+\.(png|jpg|webp|gif)$/i

// 装备照片读取地址：与上传响应、前端 gearPhotoUrl 使用同一路径格式。
export function buildGearPhotoUrl(photoKey) {
  const key = typeof photoKey === 'string' ? photoKey.trim() : ''
  if (!GEAR_PHOTO_KEY_RE.test(key)) return ''
  return '/api/v1/gear-photos/' + key.slice('photos/'.length)
}

function invalid(message) {
  return Object.assign(new Error(message), { status: 422 })
}

// 装备不存在、不可用或不属于当前用户时的统一 422 错误（不泄漏他人装备是否存在）。
export function gearUnavailableError() {
  return invalid(GEAR_UNAVAILABLE_MESSAGE)
}

function charLength(value) {
  return [...value].length
}

// 可选数值（最多两位小数）：空值返回 null，否则返回规范化文本，避免浮点误差。
function normalizeDecimal(value, message, { allowZero, max }) {
  if (value === null || value === undefined) return null
  if (typeof value === 'boolean' || (typeof value !== 'number' && typeof value !== 'string'))
    throw invalid(message)
  const text = typeof value === 'number' ? String(value) : value.trim()
  if (text === '') return null
  if (!DECIMAL2_RE.test(text)) throw invalid(message)
  const number = Number(text)
  if (!Number.isFinite(number) || number > max || (allowZero ? number < 0 : number <= 0))
    throw invalid(message)
  return text
}

// 可选正整数：空值返回 null，否则返回数字。
function normalizePositiveInteger(value, message, max) {
  if (value === null || value === undefined) return null
  if (typeof value === 'boolean' || (typeof value !== 'number' && typeof value !== 'string'))
    throw invalid(message)
  const text = typeof value === 'number' ? String(value) : value.trim()
  if (text === '') return null
  if (!INTEGER_RE.test(text)) throw invalid(message)
  const number = Number(text)
  if (!Number.isSafeInteger(number) || number <= 0 || number > max) throw invalid(message)
  return number
}

// 装备 ID 归一化：接受正整数或可裁剪的纯数字字符串；非法/空值返回 null。
export function parseGearId(value) {
  if (typeof value === 'number')
    return Number.isInteger(value) && value > 0 && Number.isSafeInteger(value) ? String(value) : null
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (!text || !GEAR_ID_RE.test(text) || Number(text) <= 0) return null
  return text
}

// 装备 ID（训练/成绩关联）：null/'' 表示清除关联；数字或数字字符串透传为字符串；
// 其他形态一律按「装备不存在或不可用」处理，不泄漏他人装备是否存在。
export function normalizeGearId(value) {
  if (value === null || value === undefined) return null
  if (typeof value === 'string' && value.trim() === '') return null
  const id = parseGearId(value)
  if (!id) throw gearUnavailableError()
  return id
}

// 合并更新时沿用数据库/当前记录里的已有 gearId（与 normalizeGearId 同样 trim 归一化）。
export function existingGearId(value) {
  return parseGearId(value)
}

// 合并更新：未提交的字段沿用当前值，支持新增（current={}）与编辑两种场景；
// 一旦提交某字段则按完整规则校验，空值表示清空选填字段。
export function buildGearInput(data, current = {}, options = {}) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw invalid('装备信息格式错误。')
  const has = (key) => Object.hasOwn(data, key)
  const currentObj = current && typeof current === 'object' ? current : {}

  let name
  if (has('name')) {
    const raw = data.name
    if (typeof raw !== 'string') throw invalid('请填写装备名称。')
    name = raw.trim()
    if (!name) throw invalid('请填写装备名称。')
  } else {
    name = typeof currentObj.name === 'string' ? currentObj.name.trim() : ''
    if (!name) throw invalid('请填写装备名称。')
  }
  if (charLength(name) > GEAR_LIMITS.name)
    throw invalid(`装备名称不能超过 ${GEAR_LIMITS.name} 个字符。`)

  function optionalText(key, label, max, message) {
    const fallback = typeof currentObj[key] === 'string' ? currentObj[key] : ''
    if (!has(key)) return fallback
    const raw = data[key]
    if (raw === null || raw === undefined) return ''
    if (typeof raw !== 'string') throw invalid(`${label}格式错误。`)
    const value = raw.trim()
    if (charLength(value) > max) throw invalid(message ?? `${label}不能超过 ${max} 个字符。`)
    return value
  }

  const brand = optionalText('brand', '品牌', GEAR_LIMITS.brand)
  const model = optionalText('model', '型号', GEAR_LIMITS.model)

  let category
  if (has('category')) {
    if (typeof data.category !== 'string' || !GEAR_CATEGORIES.includes(data.category))
      throw invalid('装备类别无效。')
    category = data.category
  } else {
    if (typeof currentObj.category !== 'string' || !GEAR_CATEGORIES.includes(currentObj.category))
      throw invalid('装备类别无效。')
    category = currentObj.category
  }

  const purchaseDateMessage = '购入日期格式应为 YYYY-MM-DD 且为合法日期。'
  let purchaseDate
  if (has('purchaseDate')) {
    const raw = data.purchaseDate
    if (raw === null || raw === undefined) {
      purchaseDate = null
    } else if (typeof raw !== 'string') {
      throw invalid(purchaseDateMessage)
    } else {
      const text = raw.trim()
      if (!text) {
        purchaseDate = null
      } else {
        const parsed = new Date(text + 'T00:00:00.000Z')
        if (!DATE_RE.test(text) || !Number.isFinite(Date.parse(text + 'T00:00:00.000Z')) ||
            parsed.toISOString().slice(0, 10) !== text)
          throw invalid(purchaseDateMessage)
        purchaseDate = text
      }
    }
  } else {
    purchaseDate = typeof currentObj.purchaseDate === 'string' && currentObj.purchaseDate
      ? currentObj.purchaseDate : null
  }

  const priceMessage = '价格应为非负数字（最多两位小数）。'
  const lifespanKmMessage = '寿命里程应为大于 0 的数字（最多两位小数）。'
  const lifespanElevationMessage = '寿命爬升应为大于 0 的整数。'

  function optionalDecimal(key, message, rules) {
    if (has(key)) return normalizeDecimal(data[key], message, rules)
    const existing = currentObj[key]
    if (existing === null || existing === undefined || existing === '') return null
    return normalizeDecimal(existing, message, rules)
  }
  const priceCny = optionalDecimal('priceCny', priceMessage, {
    allowZero: true, max: GEAR_LIMITS.priceCnyMax,
  })
  const lifespanKm = optionalDecimal('lifespanKm', lifespanKmMessage, {
    allowZero: false, max: GEAR_LIMITS.lifespanKmMax,
  })

  let lifespanElevationM
  if (has('lifespanElevationM')) {
    lifespanElevationM = normalizePositiveInteger(
      data.lifespanElevationM, lifespanElevationMessage, GEAR_LIMITS.lifespanElevationMMax)
  } else if (currentObj.lifespanElevationM === null || currentObj.lifespanElevationM === undefined ||
      currentObj.lifespanElevationM === '') {
    lifespanElevationM = null
  } else {
    lifespanElevationM = normalizePositiveInteger(
      currentObj.lifespanElevationM, lifespanElevationMessage, GEAR_LIMITS.lifespanElevationMMax)
  }

  const notes = optionalText('notes', '备注', GEAR_LIMITS.notes,
    `备注不能超过 ${GEAR_LIMITS.notes} 个字符。`)

  // 装备照片 key：由 /api/v1/gear-photos 上传返回，空值表示无照片；携带 userId 时校验归属。
  let photoKey = ''
  const rawPhotoKey = has('photoKey') ? data.photoKey : currentObj.photoKey
  if (rawPhotoKey !== null && rawPhotoKey !== undefined) {
    if (typeof rawPhotoKey !== 'string') throw invalid('装备照片格式无效。')
    photoKey = rawPhotoKey.trim()
    if (photoKey && !GEAR_PHOTO_KEY_RE.test(photoKey)) throw invalid('装备照片格式无效。')
    if (photoKey && options.userId && !photoKey.startsWith(`photos/${options.userId}/`))
      throw invalid('装备照片无效，请重新上传。')
  }

  let status
  if (has('status')) {
    if (typeof data.status !== 'string' || !GEAR_STATUSES.includes(data.status))
      throw invalid('装备状态无效。')
    status = data.status
  } else {
    status = typeof currentObj.status === 'string' && GEAR_STATUSES.includes(currentObj.status)
      ? currentObj.status : 'active'
  }

  return {
    name,
    brand,
    model,
    category,
    purchaseDate,
    priceCny,
    lifespanKm,
    lifespanElevationM,
    status,
    notes,
    photoKey,
  }
}

// 列表筛选参数：空值不过滤，非法枚举 422。
export function normalizeGearFilters(status = '', category = '') {
  const normalizedStatus = typeof status === 'string' ? status.trim() : ''
  const normalizedCategory = typeof category === 'string' ? category.trim() : ''
  if (normalizedStatus && !GEAR_STATUSES.includes(normalizedStatus)) throw invalid('筛选条件无效。')
  if (normalizedCategory && !GEAR_CATEGORIES.includes(normalizedCategory)) throw invalid('筛选条件无效。')
  return { status: normalizedStatus, category: normalizedCategory }
}

// 强制装备清单勾选写入校验。
export function normalizeChecklistEntry(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw invalid('勾选状态无效。')
  const raceId = typeof data.raceId === 'string' ? data.raceId.trim() : ''
  if (!raceId || charLength(raceId) > 200) throw invalid('请提供赛事 ID。')
  const item = typeof data.item === 'string' ? data.item.trim() : ''
  if (!item || charLength(item) > 200) throw invalid('请提供装备条目。')
  const rawGroup = data.group
  if (rawGroup !== undefined && rawGroup !== null && typeof rawGroup !== 'string')
    throw invalid('组别名称无效。')
  const group = (rawGroup ?? '').trim()
  if (charLength(group) > 120) throw invalid('组别名称无效。')
  if (typeof data.checked !== 'boolean') throw invalid('勾选状态无效。')
  return { raceId, group, item, checked: data.checked }
}

// 四舍五入并规避二进制浮点误差。
function roundTo(value, digits) {
  const factor = 10 ** digits
  return Math.round(value * factor + (value >= 0 ? 1e-9 : -1e-9)) / factor
}

// 装备累计使用与寿命推导：
// - usageKm 保留 2 位小数；remainingKm 允许为负；
// - lifespanPercent 有任一阈值时按较大完成率计算并保留 1 位小数（仅用于展示）；
// - wearState 按未舍入的原始完成率与 90 / 100 阈值比较，避免四舍五入提前越档。
export function deriveGearUsage({ usageKm = 0, usageElevationM = 0, lifespanKm = null, lifespanElevationM = null } = {}) {
  const km = roundTo(Number(usageKm) || 0, 2)
  const elevation = Number(usageElevationM) || 0
  let rawPercent = null
  const kmLimit = lifespanKm === null || lifespanKm === undefined ? null : Number(lifespanKm)
  const elevationLimit = lifespanElevationM === null || lifespanElevationM === undefined
    ? null : Number(lifespanElevationM)
  if (kmLimit !== null && Number.isFinite(kmLimit) && kmLimit > 0) rawPercent = (km / kmLimit) * 100
  if (elevationLimit !== null && Number.isFinite(elevationLimit) && elevationLimit > 0) {
    const elevationPercent = (elevation / elevationLimit) * 100
    rawPercent = rawPercent === null ? elevationPercent : Math.max(rawPercent, elevationPercent)
  }
  const lifespanPercent = rawPercent === null ? null : roundTo(rawPercent, 1)
  const wearState = rawPercent === null ? 'unknown'
    : rawPercent >= 100 ? 'replace'
      : rawPercent >= 90 ? 'near'
        : 'ok'
  const remainingKm = kmLimit === null || !Number.isFinite(kmLimit) ? null : roundTo(kmLimit - km, 2)
  return { usageKm: km, usageElevationM: elevation, remainingKm, lifespanPercent, wearState }
}

// ---- 强制装备清单解析 ----

// 强制装备语境关键词（最长优先：必须携带 需排在 须携带 前，强制装备 需排在 强制 类其它词前）。
const MANDATORY_KEYWORDS = [
  '必须携带', '强制装备', '强制携带', '强制要求', '须携带', '需携带', '必备',
]
const MANDATORY_KEYWORD_RE = new RegExp(MANDATORY_KEYWORDS.join('|'), 'g')
// 「必备」「需携带」易出现在报名资格/参赛经历文本中，后接这些非装备语境时不解析。
const AMBIGUOUS_MANDATORY_KEYWORDS = new Set(['必备', '需携带'])
const NON_GEAR_KEYWORD_CONTEXT_RE =
  /^\s*[:：]?\s*(?:条件|资格|材料|证件|证明|资料|报名|参赛经历|经历|经验|须知|说明|短信|确认|领取|领物)/
// 「建议/可选/非强制/选备」等可选或否定语境在条目段落处截断。
const OPTIONAL_MARKERS = ['建议', '可选', '选备', '推荐', '自愿']
const NEGATIVE_MARKERS = [
  '非强制', '不强制', '不建议', '不推荐', '不主张', '不提倡', '不要',
  '无须', '无需', '不必', '不需要', '不须', '非必备', '不要求', '勿需',
]
const NEGATED_PREFIX_RE = /(?:不|非|无|未|免|勿)$/
const NEGATED_PHRASE_RE = /(?:不是|并非|无需|不必|不用|无须|不需要|没有必要|不要求|不建议|不推荐|不主张|不提倡|不要)$/
const LIST_MARKER_RE = /^(?:\d{1,3}\s*[.、)）]|[（(]\s*\d{1,3}\s*[)）]|[①-⑳]|[a-zA-Z]\s*[.、)）]|[-•·*])\s*/

function isNegatedBefore(text, index) {
  const before = text.slice(0, index).replace(/\s+$/, '')
  return NEGATED_PREFIX_RE.test(before) || NEGATED_PHRASE_RE.test(before)
}

function isContextStart(text, index) {
  if (OPTIONAL_MARKERS.some((marker) => text.startsWith(marker, index))) return true
  if (NEGATIVE_MARKERS.some((marker) => text.startsWith(marker, index))) return true
  return MANDATORY_KEYWORDS.some((keyword) => text.startsWith(keyword, index))
}

// 说明/否定/规则类小句不是装备条目（如「沿途不提供统一发放的装备」「否则不予参赛」）。
const NON_ITEM_CLAUSE_RE = /(?:不提供|不发放|不予|否则|禁止|严禁|不要|不建议|不推荐|无需|无须|不必|不需要|不用|不得|不能|请勿|统一发放|缺一不可)/
// 时间/资格/费用等规则小句也不是条目（如「关门时间 12 小时」「年满 20 周岁」）。
const NON_GEAR_CLAUSE_RE = /(?:关门|截止|小时|分钟|周岁|年龄|起跑|检录|费用|名额)/

// 分号后若仍是同一组条列（短条目、无省略号/句号/逗号、无新语境词、非说明/规则小句），继续读取；
// 否则在分号处结束当前语境（下一个语境由外层关键词扫描继续处理）。
function semicolonEndsSegment(text, index) {
  const rest = text.slice(index + 1)
  const end = rest.search(/[;；。！？\n]/)
  const clause = (end === -1 ? rest : rest.slice(0, end)).trim()
  if (!clause) return true
  if (isContextStart(clause, 0)) return true
  if (/[,，。！？]/.test(clause)) return true
  if (NON_ITEM_CLAUSE_RE.test(clause) || NON_GEAR_CLAUSE_RE.test(clause)) return true
  return charLength(clause) > 24
}

// 关键词后紧跟逗号/分号时多为句子继续（如「全程须自带强制装备，沿途不提供统一发放的装备。」），
// 仅当同一句内随后出现冒号或顿号列举时才视为引出名录。
const CLAUSE_CONTINUATION_PUNCTUATION = new Set(['，', ',', '；', ';'])

function keywordIntroducesList(source, endIndex) {
  const after = source.slice(endIndex)
  const lead = (after.match(/^\s*/) || [''])[0].length
  const first = after[lead]
  if (first === undefined) return false
  if (!CLAUSE_CONTINUATION_PUNCTUATION.has(first)) return true
  const sentence = after.slice(lead + 1).split(/[。！？!?\n]/)[0]
  return /[：:]/.test(sentence) || /、/.test(sentence)
}

// 关键词后的引导词（如「必备装备：」「强制装备清单如下：」「以下装备：」「（必带）：」）在读取条目前跳过。
const LEADING_FILLER_UNIT = '(?:以下|如下|下列|强制|装备|物品|清单|列表|要求|包括|包含|含|携带|自备|必带|所需)'
const LEADING_FILLER_STICKY_RE = new RegExp(
  '(?:[\\s:：\\-—]+|[（(][^）)]{1,20}[）)]\\s*[:：]?|' +
  LEADING_FILLER_UNIT + '{1,3}(?=[\\s:：\\-—]|$)\\s*[:：]?)',
  'y',
)
// 关键词后的整句引导语（如「须为：」「参赛者须全程携带以下物品：」）只跳过到冒号为止。
const INTRO_LABEL_RE = /(?:须|需|必须|应|请|以下|如下|下列|物品|装备|清单|列表|包括|包含|携带|自备|必带|所需|要求|准备|备齐)/

function introLabelLength(text, start) {
  let depth = 0
  let hasParen = false
  for (let i = start; i < text.length && i - start < 60; i++) {
    const ch = text[i]
    if (ch === '(' || ch === '（' || ch === '[' || ch === '【') {
      depth += 1
      hasParen = true
      continue
    }
    if (ch === ')' || ch === '）' || ch === ']' || ch === '】') {
      depth = Math.max(0, depth - 1)
      continue
    }
    if (depth > 0) continue
    if (ch === '\n' || ch === '。' || ch === '！' || ch === '？' || ch === '!' || ch === '?' ||
        ch === '、' || ch === ',' || ch === '，' || ch === ';' || ch === '；') return 0
    if (ch === ':' || ch === '：') {
      if (hasParen || i === start) return 0
      return INTRO_LABEL_RE.test(text.slice(start, i)) ? i + 1 - start : 0
    }
  }
  return 0
}

function skipLeadingFiller(text, start) {
  let i = start
  while (i < text.length) {
    LEADING_FILLER_STICKY_RE.lastIndex = i
    const match = LEADING_FILLER_STICKY_RE.exec(text)
    if (match && match[0].length > 0) {
      i += match[0].length
      continue
    }
    const intro = introLabelLength(text, i)
    if (intro > 0) {
      i += intro
      continue
    }
    break
  }
  return i
}

// 换行后的下一行是否仍可能是当前条列的条目（无冒号/句末标点、非语境或说明性开头）。
// 不按长度截断：装备条目可带较长括号说明，后续条目不得因此丢失。
const NON_ITEM_LINE_START_RE = /^(?:注意|请|以上|所有|选手|参赛|比赛|赛事|组委|关门|报名|其他|说明|备注|提醒|如|若|凡)/

function topLevelText(text) {
  let out = ''
  let depth = 0
  for (const ch of text) {
    if (ch === '(' || ch === '（' || ch === '[' || ch === '【') { depth += 1; continue }
    if (ch === ')' || ch === '）' || ch === ']' || ch === '】') { depth = Math.max(0, depth - 1); continue }
    if (depth === 0) out += ch
  }
  return out.trim()
}

function lineLooksLikeItem(line) {
  const text = String(line || '').trim()
  if (!text) return false
  if (LIST_MARKER_RE.test(text)) return true
  const core = topLevelText(text)
  if (!core) return false
  if (/[:：。！？!?]/.test(core)) return false
  if (NON_ITEM_LINE_START_RE.test(core)) return false
  if (isContextStart(core, 0)) return false
  return true
}

// 读取关键词后的条目段落，返回文本与结束位置（用于跳过括号内被误识别的关键词）。
function readMandatorySegment(text, start) {
  let i = skipLeadingFiller(text, start)
  let out = ''
  let depth = 0
  while (i < text.length) {
    const ch = text[i]
    if (ch === '(' || ch === '（' || ch === '[' || ch === '【') {
      depth += 1
      out += ch
      i += 1
      continue
    }
    if (ch === ')' || ch === '）' || ch === ']' || ch === '】') {
      depth = Math.max(0, depth - 1)
      out += ch
      i += 1
      continue
    }
    if (depth === 0) {
      if (ch === '。' || ch === '！' || ch === '？' || ch === '!' || ch === '?') break
      if (ch === '\n') {
        const after = text.slice(i + 1)
        const leading = (after.match(/^[ \t\u3000]*/) || [''])[0]
        const nextLine = after.slice(leading.length).split('\n')[0]
        if (!nextLine) break
        if (isContextStart(nextLine, 0)) break
        const current = out.trim()
        const lastLine = current ? current.split('\n').pop().trim() : ''
        const continues = LIST_MARKER_RE.test(nextLine) ||
          /[、，,；;]$/.test(current) ||
          (lineLooksLikeItem(nextLine) && (!lastLine || lineLooksLikeItem(lastLine)))
        if (!continues) break
        out += '\n'
        i = i + 1 + leading.length
        continue
      }
      if (isContextStart(text, i)) break
      if (ch === ';' || ch === '；') {
        if (semicolonEndsSegment(text, i)) break
      }
    }
    out += ch
    i += 1
  }
  return { text: out, end: i }
}

// 按顿号/逗号/分号/间隔号/换行切条（括号内不切分），并识别行内编号条列。
function splitGearItems(segment) {
  const items = []
  let current = ''
  let depth = 0
  let i = 0
  const flush = () => {
    if (current.trim()) items.push(current)
    current = ''
  }
  while (i < segment.length) {
    const ch = segment[i]
    if (ch === '(' || ch === '（' || ch === '[' || ch === '【') {
      depth += 1
      current += ch
      i += 1
      continue
    }
    if (ch === ')' || ch === '）' || ch === ']' || ch === '】') {
      depth = Math.max(0, depth - 1)
      current += ch
      i += 1
      continue
    }
    if (depth === 0) {
      if ('、，,；;·\n'.includes(ch)) {
        flush()
        i += 1
        continue
      }
      if ((ch === ' ' || ch === '\t' || ch === '\u3000') &&
          /^\s*\d{1,2}[.、](?!\d)/.test(segment.slice(i))) {
        flush()
        i += 1
        while (i < segment.length && (segment[i] === ' ' || segment[i] === '\t' || segment[i] === '\u3000')) i++
        continue
      }
      if ((ch === '（' || ch === '(') && current.trim() &&
          /^[（(]\s*\d{1,3}\s*[)）]/.test(segment.slice(i))) {
        flush()
        continue
      }
      if (/[①-⑳]/.test(ch) && current.trim()) {
        flush()
        continue
      }
    }
    current += ch
    i += 1
  }
  flush()
  return items
}

function stripItemPunctuation(text) {
  return text
    .replace(/^[\s:：,，、;；。.·•]+/, '')
    .replace(/[\s:：,，、;；。.·•!！?？]+$/, '')
}

function cleanGearItem(raw) {
  let text = String(raw ?? '').trim()
  if (!text) return ''
  let previous
  do {
    previous = text
    text = text.replace(/^[\s\-–—•·*]+/, '')
    text = text.replace(/^(?:[（(]\s*\d{1,3}\s*[)）]|\d{1,3}\s*[.、)）]|[①-⑳]|[a-zA-Z]\s*[.、)）])\s*/, '')
  } while (text !== previous)
  text = text.replace(/^[“”"'‘’「」『』]+/, '').replace(/[“”"'‘’「」『』]+$/, '')
  text = text.replace(/^(?:必须|须|需|应|请|随身)?携带|^(?:包括|包含|含)|^自备/, '')
  text = text.replace(/^(?:须|需|必须|应|请)?(?:为|是)[:：]/, '')
  text = stripItemPunctuation(text)
  text = text.replace(/等+$/u, '')
  text = stripItemPunctuation(text)
  if (!text) return ''
  if (/^\d{1,3}$/.test(text)) return ''
  if (/^[不非无未勿免]+$/.test(text)) return ''
  if (/^[\p{P}\p{S}\s]+$/u.test(text)) return ''
  if (NON_ITEM_CLAUSE_RE.test(text)) return ''
  return text
}

// 从公开详情「参赛要求」文本解析强制装备条目：
// - 识别强制装备/强制携带/须携带/必备/需携带/强制要求/必须携带等语境，忽略否定语境，
//   并排除「必备条件」「需携带报名…」等报名资格/参赛经历非装备语境；
// - 每条语境读取到句号/换行/分号/建议或可选语境处截断，按 、，,；;· 与换行切条；
// - 清理序号、标点、引导语与尾部「等」，去重保序；不设静默条数或长度上限。
export function parseMandatoryGear(text) {
  const source = typeof text === 'string' ? text.replace(/\r\n?/g, '\n') : ''
  if (!source.trim()) return []
  const results = []
  const seen = new Set()
  const addItem = (raw) => {
    const item = cleanGearItem(raw)
    if (!item || seen.has(item)) return
    seen.add(item)
    results.push(item)
  }
  let cursor = 0
  for (const match of source.matchAll(MANDATORY_KEYWORD_RE)) {
    if (match.index < cursor) continue
    const keyword = match[0]
    if (isNegatedBefore(source, match.index)) continue
    const afterKeyword = source.slice(match.index + keyword.length)
    if (AMBIGUOUS_MANDATORY_KEYWORDS.has(keyword) &&
        NON_GEAR_KEYWORD_CONTEXT_RE.test(afterKeyword)) continue
    if (!keywordIntroducesList(source, match.index + keyword.length)) continue
    const segment = readMandatorySegment(source, match.index + keyword.length)
    cursor = Math.max(segment.end, match.index + keyword.length)
    for (const raw of splitGearItems(segment.text)) addItem(raw)
  }
  return results
}
