// 训练管理（阶段 03 首版）：仅手动打卡，按账号归属，仅本人可见。
// 字段契约（Q5）：日期必填且不允许未来日期；类型四枚举；距离/时长/爬升/RPE 选填，非负；
// RPE 为 1–10 整数；备注最多 1000 字。首版不做计划/完成拆分，也不接穿戴设备。
// 装备关联（gearId）选填：null/空串表示清除，数字或数字字符串由路由层校验归属。
import { normalizeGearId, existingGearId } from './gear.mjs'
export const TRAINING_TYPES = ['run', 'trail', 'strength', 'rest']
export const TRAINING_LIMITS = {
  notes: 1000,
  distanceKm: 1000,
  durationMin: 10000,
  elevationGainM: 50000,
  rpeMin: 1,
  rpeMax: 10,
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const DECIMAL_RE = /^\d+(\.\d{1,2})?$/

function invalid(message) {
  return Object.assign(new Error(message), { status: 422 })
}

function todayUtc(now = new Date()) {
  return now.toISOString().slice(0, 10)
}

// 服务端按 UTC 取「今天」，再放宽一天覆盖 UTC+14 以内的东时区，
// 避免跑者在本地已是次日凌晨时无法记录当天的训练。
export function latestAllowedDate(now = new Date()) {
  const base = new Date(todayUtc(now) + 'T00:00:00.000Z')
  base.setUTCDate(base.getUTCDate() + 1)
  return base.toISOString().slice(0, 10)
}

function normalizeDate(value, now) {
  if (value === null || value === undefined) throw invalid('请填写训练日期。')
  if (typeof value !== 'string') throw invalid('训练日期格式错误。')
  const text = value.trim()
  if (!text) throw invalid('请填写训练日期。')
  if (
    !DATE_RE.test(text) ||
    !Number.isFinite(Date.parse(text)) ||
    new Date(text + 'T00:00:00.000Z').toISOString().slice(0, 10) !== text
  ) throw invalid('训练日期格式应为 YYYY-MM-DD 且为合法日期。')
  if (text > latestAllowedDate(now)) throw invalid('训练日期不能是未来日期。')
  return text
}

function normalizeNumber(value, label, { max, integer = false, min = 0 }) {
  if (value === null || value === undefined) return null
  if (typeof value === 'boolean' || (typeof value !== 'number' && typeof value !== 'string'))
    throw invalid(`${label}格式错误。`)
  const text = typeof value === 'number' ? String(value) : value.trim()
  if (text === '') return null
  const pattern = integer ? /^\d+$/ : DECIMAL_RE
  if (!pattern.test(text) || !Number.isFinite(Number(text))) {
    throw invalid(integer ? `${label}应为非负整数。` : `${label}应为最多两位小数的非负数字。`)
  }
  const number = Number(text)
  if (number < min || number > max) throw invalid(`${label}应在 ${min} 至 ${max} 之间。`)
  return integer ? Math.floor(number) : text
}

// 合并更新：未提交的字段沿用当前值，支持新增（current={}）与编辑两种场景；
// 一旦提交某字段则按完整规则校验，空值表示清空选填字段。
export function buildTrainingInput(data, current = {}, options = {}) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw invalid('训练记录格式错误')
  const has = (key) => Object.hasOwn(data, key)
  const now = options.now instanceof Date ? options.now : new Date()

  let trainingDate
  if (has('date') || has('trainingDate')) {
    trainingDate = normalizeDate(has('date') ? data.date : data.trainingDate, now)
  } else if (typeof current?.date === 'string' && current.date) {
    trainingDate = normalizeDate(current.date, now)
  } else {
    throw invalid('请填写训练日期。')
  }

  let trainingType
  if (has('type') || has('trainingType')) {
    const raw = has('type') ? data.type : data.trainingType
    if (typeof raw !== 'string' || !TRAINING_TYPES.includes(raw))
      throw invalid('训练类型应为跑、越野、力量或休息。')
    trainingType = raw
  } else if (typeof current?.type === 'string' && TRAINING_TYPES.includes(current.type)) {
    trainingType = current.type
  } else {
    throw invalid('请选择训练类型。')
  }

  function optional(key, label, rules) {
    if (has(key)) return normalizeNumber(data[key], label, rules)
    if (Object.hasOwn(current, key)) {
      const existing = current[key]
      if (existing === null || existing === undefined || existing === '') return null
      return normalizeNumber(existing, label, rules)
    }
    return null
  }

  const distanceKm = optional('distanceKm', '距离', { max: TRAINING_LIMITS.distanceKm })
  const durationMin = optional('durationMin', '时长', { max: TRAINING_LIMITS.durationMin, integer: true })
  const elevationGainM = optional('elevationGainM', '爬升', { max: TRAINING_LIMITS.elevationGainM, integer: true })
  const rpe = optional('rpe', 'RPE', { max: TRAINING_LIMITS.rpeMax, min: TRAINING_LIMITS.rpeMin, integer: true })

  let notes
  if (has('notes')) {
    const raw = data.notes
    if (raw !== null && raw !== undefined && typeof raw !== 'string') throw invalid('备注格式错误。')
    notes = (raw ?? '').trim()
    if (notes.length > TRAINING_LIMITS.notes) throw invalid(`备注不能超过 ${TRAINING_LIMITS.notes} 个字符。`)
  } else {
    notes = typeof current?.notes === 'string' ? current.notes : ''
  }

  const gearId = has('gearId') ? normalizeGearId(data.gearId) : existingGearId(current?.gearId)

  return { date: trainingDate, type: trainingType, distanceKm, durationMin, elevationGainM, rpe, notes, gearId }
}
