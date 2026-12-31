// 成绩来源：链接校验、来源展示信息、导入候选映射与 import-url 响应归一。
// 纯函数模块，供 MyRaceDetail / ResultSourceImport 与单测共用。
export const SOURCE_URL_MAX_LENGTH = 500
export const SOURCE_URL_REQUIRED_MESSAGE = '请填写成绩页链接。'
export const SOURCE_URL_INVALID_MESSAGE = '请输入以 http:// 或 https:// 开头的有效链接。'
export const SOURCE_URL_TOO_LONG_MESSAGE = '链接不能超过 500 个字符。'
export const SOURCE_PARSE_FAILED_MESSAGE = '该来源暂不支持自动识别，请手动填写并附来源链接'
export const SOURCE_NO_FIELDS_MESSAGE = '页面已读取，但没有可填入的成绩字段，请手动填写。'
export const SOURCE_IMPORT_FAILED_MESSAGE = '读取成绩页失败，请稍后重试。'
export const SOURCE_IMPORT_LOGIN_MESSAGE = '登录已失效，请重新登录后再试。'
export const SOURCE_RATE_LIMITED_MESSAGE = '读取过于频繁，请稍后再试。'

const SOURCE_LABELS = {
  manual: '手动填写',
  ai_import: 'AI 识别',
  web_import: '成绩页导入',
}

const BASIC_FIELDS = new Set(['groupName', 'bibNo', 'gunTime', 'netTime'])
const RANK_FIELDS = new Set([
  'rankOverall', 'rankGender', 'rankGroup',
  'rankOverallGun', 'rankOverallNet', 'rankGenderGun', 'rankGenderNet',
  'totalOverall', 'totalGender', 'totalGroup',
])
const TRAIL_UNSUPPORTED = new Set([
  'rankOverallGun', 'rankOverallNet', 'rankGenderGun', 'rankGenderNet',
  'totalOverall', 'totalGender', 'totalGroup',
])
const RANK_MAX = 2147483647
const TIME_PATTERN = /^\d{1,2}:[0-5]\d:[0-5]\d$/

export function normalizeSourceUrl(value) {
  return typeof value === 'string' ? value.trim() : ''
}

export function isHttpUrl(value) {
  const text = normalizeSourceUrl(value)
  if (!text) return false
  if (!/^https?:\/\//i.test(text)) return false
  try {
    const parsed = new URL(text)
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname)
  } catch {
    return false
  }
}

export function validateSourceUrl(value, { required = false } = {}) {
  const text = normalizeSourceUrl(value)
  if (!text) return required ? SOURCE_URL_REQUIRED_MESSAGE : ''
  if (!/^https?:\/\//i.test(text)) return SOURCE_URL_INVALID_MESSAGE
  if (text.length > SOURCE_URL_MAX_LENGTH) return SOURCE_URL_TOO_LONG_MESSAGE
  if (!isHttpUrl(text)) return SOURCE_URL_INVALID_MESSAGE
  return ''
}

export function isSourceUrlError(message) {
  return message === SOURCE_URL_INVALID_MESSAGE
    || message === SOURCE_URL_TOO_LONG_MESSAGE
    || message === SOURCE_URL_REQUIRED_MESSAGE
}

export function sourceHost(value) {
  const text = normalizeSourceUrl(value)
  if (!isHttpUrl(text)) return ''
  try {
    return new URL(text).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return ''
  }
}

export function sourceLabel(source) {
  return SOURCE_LABELS[source] || ''
}

// 查看态来源信息：sourceUrl 非法时不生成链接（保守不渲染坏链接）。
export function resultSourceMeta(record) {
  const source = typeof record?.source === 'string' ? record.source : ''
  const raw = normalizeSourceUrl(record?.sourceUrl)
  const url = isHttpUrl(raw) ? raw : ''
  const host = url ? sourceHost(url) : ''
  const label = sourceLabel(source)
  const note = typeof record?.sourceNote === 'string' ? record.sourceNote.trim() : ''
  const pending = source === 'web_import' && record?.verified === false
  const visible = Boolean(url) || source === 'ai_import' || source === 'web_import' || (source !== '' && source !== 'manual')
  return { url, host, source, label, note, pending, visible }
}

function candidateValue(field, value) {
  const text = typeof value === 'number'
    ? String(value)
    : (typeof value === 'string' ? value.trim() : '')
  if (!text) return { value: '', valid: false }
  if (field === 'gunTime' || field === 'netTime') {
    return { value: text, valid: TIME_PATTERN.test(text) }
  }
  if (field === 'groupName') return { value: text, valid: text.length <= 50 }
  if (field === 'bibNo') return { value: text, valid: text.length <= 20 }
  if (field === 'raceName' || field === 'eventDate') return { value: text, valid: true }
  if (RANK_FIELDS.has(field)) {
    if (!/^\d+$/.test(text)) return { value: text, valid: false }
    const number = Number(text)
    return { value: String(number), valid: Number.isInteger(number) && number >= 1 && number <= RANK_MAX }
  }
  return { value: text, valid: false }
}

export function candidateTarget(field, isTrail) {
  if (BASIC_FIELDS.has(field)) return field
  if (isTrail) {
    return field === 'rankOverall' || field === 'rankGender' || field === 'rankGroup' ? field : ''
  }
  // 路跑：后端候选 rankOverall/rankGender 无枪声/净计时之分，统一写入净计时名次（表单最常用）。
  if (field === 'rankOverall') return 'rankOverallNet'
  if (field === 'rankGender') return 'rankGenderNet'
  if (field === 'rankOverallNet' || field === 'rankGenderNet' || field === 'rankGroup'
    || field === 'rankOverallGun' || field === 'rankGenderGun'
    || field === 'totalOverall' || field === 'totalGender' || field === 'totalGroup') return field
  return ''
}

function ignoreReason(field, isTrail) {
  if (field === 'raceName' || field === 'eventDate') return '由当前赛事信息决定'
  if (isTrail && TRAIL_UNSUPPORTED.has(field)) return '越野赛不使用该字段'
  return '当前赛事类型不支持该字段'
}

// 把 import-url 返回的候选映射到当前赛事类型的表单字段，并列出未采用的候选。
// 绝不为越野赛写入路跑字段或 total*，也绝不为路跑写入越野专用的 rankOverall/rankGender。
export function mapCandidatesToForm(candidates, { isTrail = false } = {}) {
  const list = Array.isArray(candidates) ? candidates : []
  const order = list.map((candidate, index) => ({ candidate, index }))
  if (!isTrail) {
    // 显式净计时候选优先于不带后缀的通用候选。
    const generic = (candidate) => (candidate?.field === 'rankOverall' || candidate?.field === 'rankGender') ? 1 : 0
    order.sort((a, b) => generic(a.candidate) - generic(b.candidate) || a.index - b.index)
  }
  const items = []
  const ignored = []
  const usedTargets = new Set()
  for (const { candidate, index } of order) {
    if (!candidate || typeof candidate !== 'object') continue
    const field = typeof candidate.field === 'string' ? candidate.field.trim() : ''
    if (!field) continue
    const label = typeof candidate.label === 'string' && candidate.label.trim() ? candidate.label.trim() : field
    const parsed = candidateValue(field, candidate.value)
    if (field === 'raceName' || field === 'eventDate') {
      ignored.push({ field, label, value: parsed.value, reason: ignoreReason(field, isTrail) })
      continue
    }
    const target = candidateTarget(field, isTrail)
    if (!target) {
      ignored.push({ field, label, value: parsed.value, reason: ignoreReason(field, isTrail) })
      continue
    }
    if (!parsed.valid) {
      ignored.push({ field, label, value: parsed.value, reason: '格式无法识别' })
      continue
    }
    if (usedTargets.has(target)) {
      ignored.push({ field, label, value: parsed.value, reason: '与已识别字段重复' })
      continue
    }
    usedTargets.add(target)
    items.push({ key: `${index}:${field}`, field, target, label, value: parsed.value })
  }
  const fields = {}
  for (const item of items) fields[item.target] = item.value
  return { items, ignored, fields }
}

export function fieldsFromCandidateItems(items, selected) {
  const chosen = selected instanceof Set ? selected : new Set(selected || [])
  const fields = {}
  for (const item of Array.isArray(items) ? items : []) {
    if (chosen.has(item.key)) fields[item.target] = item.value
  }
  return fields
}

// 归一 import-url 的 2xx 响应：成功候选 / 解析失败降级。
export function describeImportResult(value, { fallbackSourceUrl = '', isTrail = false } = {}) {
  const sourceUrl = normalizeSourceUrl(value?.sourceUrl) || normalizeSourceUrl(fallbackSourceUrl)
  const host = (typeof value?.host === 'string' && value.host.trim()) ? value.host.trim() : sourceHost(sourceUrl)
  if (value && value.parsed === true && Array.isArray(value.candidates)) {
    const plan = mapCandidatesToForm(value.candidates, { isTrail })
    if (plan.items.length > 0) {
      return { status: 'ok', sourceUrl, host, message: '', items: plan.items, ignored: plan.ignored }
    }
    const message = (typeof value.error === 'string' && value.error.trim()) ? value.error.trim() : SOURCE_NO_FIELDS_MESSAGE
    return { status: 'parse_failed', sourceUrl, host, message, items: [], ignored: plan.ignored }
  }
  const message = (typeof value?.error === 'string' && value.error.trim()) ? value.error.trim() : SOURCE_PARSE_FAILED_MESSAGE
  return { status: 'parse_failed', sourceUrl, host, message, items: [], ignored: [] }
}

// 归一 import-url 的非 2xx 错误（request() 抛出的 error 带 status/code/retryAfterSeconds）。
export function describeImportError(error) {
  const status = Number(error?.status)
  if (status === 401) {
    return { message: SOURCE_IMPORT_LOGIN_MESSAGE, loginRequired: true, retryMinutes: 0 }
  }
  const raw = typeof error?.message === 'string' ? error.message.trim() : ''
  const retrySeconds = Number(error?.retryAfterSeconds)
  if (status === 429 || error?.code === 'rate_limited') {
    const base = raw || SOURCE_RATE_LIMITED_MESSAGE
    if (Number.isFinite(retrySeconds) && retrySeconds > 0) {
      const minutes = Math.max(1, Math.ceil(retrySeconds / 60))
      return {
        message: `${base.replace(/[。.!！]+$/, '')}，约 ${minutes} 分钟后再试。`,
        loginRequired: false,
        retryMinutes: minutes,
      }
    }
    const message = base.includes('稍后') || base.includes('再试')
      ? base
      : `${base.replace(/[。.!！]+$/, '')}，请稍后再试。`
    return { message, loginRequired: false, retryMinutes: 0 }
  }
  return { message: raw || SOURCE_IMPORT_FAILED_MESSAGE, loginRequired: false, retryMinutes: 0 }
}
