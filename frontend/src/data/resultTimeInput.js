// PC 成绩表单「单格时间输入」的纯解析、掩码与逐键编辑逻辑。
// 提交口径沿用 shared/resultTime.js：规范值为 H:MM:SS（小时 0–99，分钟/秒 00–59）。
// 解析支持 : / ：/ h m s / 时 分 秒 / ' " / 空格 分隔，以及纯数字按末两位为秒的推断规则。
import { isResultTime } from './resultTime.js'

export const RESULT_TIME_INPUT_HINT = '例如 3:45:12'
export const RESULT_TIME_INPUT_FORMAT_ERROR = '时间格式无法识别，请按 3:45:12 填写。'
export const RESULT_TIME_INPUT_INCOMPLETE_ERROR = '请填写完整的时间，例如 3:45:12。'
const MAX_TIME_DIGITS = 6

const pad2 = (value) => String(value).padStart(2, '0')

function normalizeInputText(value) {
  return String(value ?? '')
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/：/g, ':')
    .replace(/[′’]/g, "'")
    .replace(/[″”]/g, '"')
}

function emptyParsed(raw) {
  return {
    status: 'empty',
    error: '',
    errorField: '',
    hours: null,
    minutes: null,
    seconds: null,
    canonical: '',
    display: '',
    raw,
  }
}

function formatInvalid(raw) {
  return {
    status: 'invalid',
    error: RESULT_TIME_INPUT_FORMAT_ERROR,
    errorField: 'format',
    hours: null,
    minutes: null,
    seconds: null,
    canonical: '',
    display: String(raw ?? '').trim(),
    raw,
  }
}

// 规范输出：小时不补零，分钟和秒固定两位（0:45:12 / 3:45:12 / 30:25:08）。
export function formatCanonicalResultTime(hours, minutes, seconds) {
  return `${Number(hours)}:${pad2(Number(minutes))}:${pad2(Number(seconds))}`
}

// 纯数字掩码：≤2 位为秒；3–4 位为 分:秒；5–6 位为 时:分:秒（末两位永远是秒）。
export function maskResultTimeDigits(value) {
  const digits = String(value ?? '').replace(/\D/g, '').slice(0, MAX_TIME_DIGITS)
  if (!digits) return ''
  if (digits.length <= 2) return digits
  if (digits.length <= 4) return `${digits.slice(0, -2)}:${digits.slice(-2)}`
  return `${digits.slice(0, -4)}:${digits.slice(-4, -2)}:${digits.slice(-2)}`
}

// 输入框下方的中文读数：3 小时 45 分 12 秒 / 45 分 12 秒 / 30 秒 / 0 秒。
export function formatResultTimeReading(parts) {
  if (!parts || parts.hours === null || parts.hours === undefined
    || parts.minutes === null || parts.minutes === undefined
    || parts.seconds === null || parts.seconds === undefined) return ''
  const hours = Number(parts.hours)
  const minutes = Number(parts.minutes)
  const seconds = Number(parts.seconds)
  if (![hours, minutes, seconds].every(Number.isFinite)) return ''
  if (hours > 0) return `${hours} 小时 ${minutes} 分 ${seconds} 秒`
  if (minutes > 0) return `${minutes} 分 ${seconds} 秒`
  return `${seconds} 秒`
}

const UNIT_TOKEN_RE = /^\s*(\d+)\s*(小时|时|hours?|hrs?|h|分钟|分|minutes?|mins?|m|秒钟|秒|seconds?|secs?|s)\s*/i

function unitField(token) {
  const value = token.toLowerCase()
  if (['小时', '时', 'h', 'hr', 'hrs', 'hour', 'hours'].includes(value)) return 'hours'
  if (['分钟', '分', 'm', 'min', 'mins', 'minute', 'minutes'].includes(value)) return 'minutes'
  if (['秒钟', '秒', 's', 'sec', 'secs', 'second', 'seconds'].includes(value)) return 'seconds'
  return ''
}

// 解析 3h45m12s / 3 小时 45 分 12 秒 等带单位写法；未匹配任何单位返回 null。
function parseUnitText(text) {
  let rest = text
  const values = {}
  let tokens = 0
  while (rest.trim()) {
    const match = UNIT_TOKEN_RE.exec(rest)
    if (!match) break
    const field = unitField(match[2])
    if (!field || Object.hasOwn(values, field)) return { malformed: true }
    values[field] = match[1]
    rest = rest.slice(match[0].length)
    tokens += 1
  }
  if (!tokens) return null
  if (rest.trim()) return { malformed: true }
  return { values }
}

function validateSegment(field, text) {
  if (text === '') return { incomplete: true }
  if (!/^\d+$/.test(text)) return { error: RESULT_TIME_INPUT_FORMAT_ERROR, errorField: 'format' }
  const value = Number(text)
  if (field === 'hours' && (text.length > 2 || value > 99)) return { error: '小时需为 0–99。', errorField: 'hours' }
  if (field === 'minutes' && (text.length > 2 || value > 59)) return { error: '分钟需为 00–59。', errorField: 'minutes' }
  if (field === 'seconds' && (text.length > 2 || value > 59)) return { error: '秒需为 00–59。', errorField: 'seconds' }
  return { value }
}

function buildParsed({ display, hoursText, minutesText, secondsText, raw }) {
  const texts = { hours: hoursText, minutes: minutesText, seconds: secondsText }
  const checks = {
    hours: validateSegment('hours', hoursText),
    minutes: validateSegment('minutes', minutesText),
    seconds: validateSegment('seconds', secondsText),
  }
  const numeric = !checks.hours.incomplete && checks.hours.value !== undefined
    && !checks.minutes.incomplete && checks.minutes.value !== undefined
    && !checks.seconds.incomplete && checks.seconds.value !== undefined
  const hours = numeric ? checks.hours.value : null
  const minutes = numeric ? checks.minutes.value : null
  const seconds = numeric ? checks.seconds.value : null
  for (const field of ['hours', 'minutes', 'seconds']) {
    const check = checks[field]
    if (check.error) {
      return { status: 'invalid', error: check.error, errorField: check.errorField, hours, minutes, seconds, canonical: '', display, raw }
    }
  }
  if (checks.hours.incomplete || checks.minutes.incomplete || checks.seconds.incomplete) {
    return { status: 'incomplete', error: RESULT_TIME_INPUT_INCOMPLETE_ERROR, errorField: 'incomplete', hours: null, minutes: null, seconds: null, canonical: '', display, raw }
  }
  // 范围为合法整数后再与共享口径对齐一次（小时最多两位、分钟秒 00–59）。
  const canonical = formatCanonicalResultTime(checks.hours.value, checks.minutes.value, checks.seconds.value)
  if (!isResultTime(canonical)) {
    return { status: 'invalid', error: RESULT_TIME_INPUT_FORMAT_ERROR, errorField: 'format', hours, minutes, seconds, canonical: '', display, raw }
  }
  return {
    status: 'valid',
    error: '',
    errorField: '',
    hours: checks.hours.value,
    minutes: checks.minutes.value,
    seconds: checks.seconds.value,
    canonical,
    display,
    raw,
  }
}

function buildFromSegments(segments, { raw, display }) {
  if (segments.length > 3) return formatInvalid(raw)
  if (segments.some((segment) => /[^\d]/.test(segment))) return formatInvalid(raw)
  let hoursText = '0'
  let minutesText = '0'
  let secondsText = segments[0] ?? ''
  if (segments.length === 3) [hoursText, minutesText, secondsText] = segments
  else if (segments.length === 2) [minutesText, secondsText] = segments
  return buildParsed({ display: display ?? segments.join(':'), hoursText, minutesText, secondsText, raw })
}

export function parseResultTimeInput(value) {
  const raw = String(value ?? '')
  const trimmed = raw.trim()
  if (!trimmed) return emptyParsed(raw)
  const text = normalizeInputText(trimmed)

  const unit = parseUnitText(text)
  if (unit?.malformed) return formatInvalid(raw)
  if (unit) {
    const hoursText = unit.values.hours ?? '0'
    const minutesText = unit.values.minutes ?? '0'
    const secondsText = unit.values.seconds ?? '0'
    const parsed = buildParsed({ display: '', hoursText, minutesText, secondsText, raw })
    const display = parsed.status === 'valid'
      ? parsed.canonical
      : `${hoursText}:${pad2(minutesText)}:${pad2(secondsText)}`
    return { ...parsed, display }
  }

  if (/[:'"]/.test(text)) {
    const compact = text.replace(/\s*([:'"])\s*/g, '$1')
    const segments = compact.split(/[:'"]/)
    return buildFromSegments(segments, { raw })
  }

  if (/\s/.test(text)) {
    const segments = text.split(/\s+/)
    return buildFromSegments(segments, { raw })
  }

  if (/^\d+$/.test(text)) {
    if (text.length > MAX_TIME_DIGITS) return formatInvalid(raw)
    let hoursText = '0'
    let minutesText = '0'
    let secondsText = text
    if (text.length <= 2) {
      secondsText = text
    } else if (text.length <= 4) {
      minutesText = text.slice(0, -2)
      secondsText = text.slice(-2)
    } else {
      hoursText = text.slice(0, -4)
      minutesText = text.slice(-4, -2)
      secondsText = text.slice(-2)
    }
    return buildParsed({ display: maskResultTimeDigits(text), hoursText, minutesText, secondsText, raw })
  }

  return formatInvalid(raw)
}

// 初始/外部值 -> 输入框状态。有效值显示规范形式并按「分段」方式编辑；空值从纯数字键入开始。
export function resultTimeInputState(value) {
  const parsed = parseResultTimeInput(value)
  if (parsed.status === 'empty') return { text: '', mode: 'digits' }
  if (parsed.status === 'valid') return { text: parsed.canonical, mode: 'structured' }
  return { text: parsed.display, mode: 'structured' }
}

function diffText(previous, next) {
  let start = 0
  while (start < previous.length && start < next.length && previous[start] === next[start]) start += 1
  let previousEnd = previous.length
  let nextEnd = next.length
  while (previousEnd > start && nextEnd > start && previous[previousEnd - 1] === next[nextEnd - 1]) {
    previousEnd -= 1
    nextEnd -= 1
  }
  return { start, removed: previous.slice(start, previousEnd), inserted: next.slice(start, nextEnd) }
}

const SEPARATORS_ONLY_RE = /^[:：'"′’″”]+$/

// 逐键编辑的纯函数：输入上一状态与 DOM 产生的新文本/光标，返回格式化后的文本、模式与光标位置。
// - 空值或纯数字键入阶段：只敲数字 → 按「末两位为秒」右对齐补冒号（3 → 345 → 3:45 → 34:51 → 3:45:12）；
// - 粘贴/多字符替换：完整解析（支持 h/m/s、时/分/秒、' "、空格与全角冒号）后落成规范输入；
// - 规范值上继续编辑：按字段保留结构，逐位删除/追加不会跳位；删除分隔符只移动光标，溢出位直接拒绝。
export function applyResultTimeInputEdit(state, nextValue, caret) {
  const previous = state?.text ?? ''
  const mode = state?.mode === 'structured' ? 'structured' : 'digits'
  const next = String(nextValue ?? '')
  const domCaret = typeof caret === 'number' && Number.isFinite(caret) ? caret : next.length
  if (next === previous) return { text: previous, mode, caret: domCaret }
  if (next === '') return { text: '', mode: 'digits', caret: 0 }

  const diff = diffText(previous, next)
  const appendedDigit = diff.start === previous.length && diff.removed === ''
    && diff.inserted.length === 1 && /^\d$/.test(diff.inserted)

  if ((previous === '' || mode === 'digits') && appendedDigit) {
    const digits = previous.replace(/\D/g, '')
    if (digits.length >= MAX_TIME_DIGITS) return { text: previous, mode, caret: previous.length }
    const masked = maskResultTimeDigits(digits + diff.inserted)
    return { text: masked, mode: 'digits', caret: masked.length }
  }

  const singleInsert = diff.inserted.length === 1
  const singleDigit = singleInsert && /^\d$/.test(diff.inserted)
  const singleSeparator = singleInsert && /[:：'"′’″”]/.test(diff.inserted)
  const bulkInput = diff.inserted.length > 1 || (singleInsert && !singleDigit && !singleSeparator)
  if (bulkInput) {
    const parsed = parseResultTimeInput(next)
    if (parsed.status === 'empty') return { text: '', mode: 'digits', caret: 0 }
    const text = parsed.errorField === 'format' ? next : parsed.display
    return { text, mode: 'structured', caret: text.length }
  }

  // 删除分隔符时不让相邻数字被吞掉，只把光标移到分隔符之前。
  if (!diff.inserted && diff.removed && SEPARATORS_ONLY_RE.test(diff.removed)) {
    return { text: previous, mode: 'structured', caret: Math.min(diff.start, previous.length) }
  }

  const normalized = next
    .replace(/：/g, ':')
    .replace(/[′’]/g, "'")
    .replace(/[″”]/g, '"')
    .replace(/['"]/g, ':')
  if (!/^[\d:]*$/.test(normalized)) {
    return { text: next, mode: 'structured', caret: Math.min(domCaret, next.length) }
  }
  const segments = normalized.split(':')
  if (segments.length > 3 || segments.some((segment) => segment.length > 2)) {
    const fallbackCaret = diff.start >= previous.length ? previous.length : Math.min(diff.start, previous.length)
    return { text: previous, mode: 'structured', caret: fallbackCaret }
  }
  return { text: normalized, mode: 'structured', caret: Math.min(Math.max(domCaret, 0), normalized.length) }
}
