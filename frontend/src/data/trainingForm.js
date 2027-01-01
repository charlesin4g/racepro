// 手动打卡抽屉（PC）专用纯规则：类型卡片元信息、字段可见性、RPE 分档、
// 配速/爬升比推导、日期快捷与底部摘要。
// 字段契约、校验与载荷仍以 shared/trainings.js 为单一来源；本模块只做前端展示与按类型适配。
import {
  TRAINING_LIMITS,
  formatDuration,
  todayISO,
  trainingPayload,
  trainingTypeMeta,
} from './trainings.js'
import { formatSplitPace } from './resultSplits.js'

export const TRAINING_TYPE_UI = {
  run: { description: '路跑与场地', icon: 'runner' },
  trail: { description: '山路与爬升', icon: 'mountain' },
  strength: { description: '时长与强度', icon: 'strength' },
  rest: { description: '恢复与调整', icon: 'rest' },
}

export function trainingTypeCardMeta(value) {
  const meta = trainingTypeMeta(value)
  const ui = TRAINING_TYPE_UI[meta.value] || TRAINING_TYPE_UI.run
  return { ...meta, description: ui.description, icon: ui.icon }
}

// 各类型可填写/可提交的字段：休息日只保留日期、类型与备注；力量只保留时长、RPE、装备与备注。
const FIELDS_BY_TYPE = {
  run: ['distanceKm', 'durationMin', 'elevationGainM', 'rpe', 'gearId', 'notes'],
  trail: ['distanceKm', 'durationMin', 'elevationGainM', 'rpe', 'gearId', 'notes'],
  strength: ['durationMin', 'rpe', 'gearId', 'notes'],
  rest: ['notes'],
}

export function visibleTrainingFields(type) {
  return FIELDS_BY_TYPE[type] || FIELDS_BY_TYPE.run
}

// 提交/校验前的类型净化：不属于当前类型的隐藏字段先清空，再由 shared.trainingPayload 统一置为 null。
// 表单 state 里仍保留用户输入，切回原类型时不会丢失。
export function trainingFormForType(form = {}) {
  const allowed = new Set(visibleTrainingFields(form && form.type))
  const next = { ...form }
  for (const key of ['distanceKm', 'durationMin', 'elevationGainM', 'rpe', 'gearId']) {
    if (!allowed.has(key)) next[key] = ''
  }
  return next
}

export function trainingFormPayload(form = {}) {
  return trainingPayload(trainingFormForType(form))
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const DECIMAL_RE = /^\d+(\.\d{1,2})?$/
const INTEGER_RE = /^\d+$/

// 日期加减：按 UTC 计算，避免夏令时造成日期偏移；非法输入返回空串。
export function shiftISODate(dateText, deltaDays = 0) {
  const text = String(dateText ?? '').trim()
  if (!ISO_DATE_RE.test(text)) return ''
  const [year, month, day] = text.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + deltaDays))
  return date.toISOString().slice(0, 10)
}

export function trainingDateLabel(dateText, today = todayISO()) {
  const date = String(dateText ?? '').trim()
  if (!date) return ''
  if (date === today) return '今天'
  if (date === shiftISODate(today, -1)) return '昨天'
  const match = ISO_DATE_RE.exec(date)
  if (!match) return date
  const year = Number(date.slice(0, 4))
  const month = Number(date.slice(5, 7))
  const day = Number(date.slice(8, 10))
  if (year === Number(String(today).slice(0, 4))) return `${month}月${day}日`
  return `${year}年${month}月${day}日`
}

function parseDecimal(value, max) {
  const text = String(value ?? '').trim()
  if (!DECIMAL_RE.test(text)) return null
  const number = Number(text)
  if (!Number.isFinite(number) || number > max) return null
  return number
}

function parseInteger(value, max, min = 0) {
  const text = String(value ?? '').trim()
  if (!INTEGER_RE.test(text)) return null
  const number = Number(text)
  if (!Number.isFinite(number) || number < min || number > max) return null
  return number
}

// 配速：距离 (km) + 时长 (min) → m'ss"/km，与 shared/resultSplits.js 的 formatSplitPace 口径一致；
// 缺值或非法输入返回空串。
export function trainingPaceText(distanceKm, durationMin) {
  const distance = parseDecimal(distanceKm, TRAINING_LIMITS.distanceKm)
  const duration = parseInteger(durationMin, TRAINING_LIMITS.durationMin)
  if (distance === null || duration === null || !(distance > 0) || !(duration > 0)) return ''
  const secondsPerKm = (duration * 60) / distance
  if (!Number.isFinite(secondsPerKm) || secondsPerKm <= 0) return ''
  return formatSplitPace(secondsPerKm)
}

// 爬升比：爬升 (m) / 距离 (km) → 四舍五入整数 m/km；缺值或非法输入返回空串。
export function trainingClimbRatioText(elevationGainM, distanceKm) {
  const gain = parseInteger(elevationGainM, TRAINING_LIMITS.elevationGainM)
  const distance = parseDecimal(distanceKm, TRAINING_LIMITS.distanceKm)
  if (gain === null || distance === null || !(distance > 0)) return ''
  return `${Math.round(gain / distance)} m/km`
}

export const RPE_BANDS = [
  { id: 1, min: 1, max: 2, label: '很轻松' },
  { id: 2, min: 3, max: 4, label: '轻松' },
  { id: 3, min: 5, max: 6, label: '适中' },
  { id: 4, min: 7, max: 8, label: '吃力' },
  { id: 5, min: 9, max: 10, label: '极限' },
]

export const RPE_OPTIONS = Array.from({ length: 10 }, (_, index) => {
  const value = index + 1
  const band = RPE_BANDS.find((item) => value >= item.min && value <= item.max)
  return { value, label: band.label, band: band.id }
})

export function rpeValue(value) {
  if (value === null || value === undefined || value === '') return null
  const text = String(value).trim()
  if (!INTEGER_RE.test(text)) return null
  const number = Number(text)
  if (number < TRAINING_LIMITS.rpeMin || number > TRAINING_LIMITS.rpeMax) return null
  return number
}

export function rpeLabel(value) {
  const number = rpeValue(value)
  if (number === null) return ''
  const band = RPE_BANDS.find((item) => number >= item.min && number <= item.max)
  return band ? band.label : ''
}

export function formatRpeDisplay(value) {
  const number = rpeValue(value)
  if (number === null) return '未填写'
  return `${number} · ${rpeLabel(number)}`
}

// 底部操作条实时摘要，例：今天 · 跑 · 10 km · 50 min · 适中；隐藏字段不进入摘要。
export function trainingSummary(form = {}, { today = todayISO() } = {}) {
  const type = form && form.type
  const effective = trainingFormForType(form)
  const parts = []
  const dateLabel = trainingDateLabel(effective.date, today)
  if (dateLabel) parts.push(dateLabel)
  parts.push(trainingTypeMeta(type).label)
  if (type === 'run' || type === 'trail') {
    const distance = parseDecimal(effective.distanceKm, TRAINING_LIMITS.distanceKm)
    if (distance !== null) parts.push(`${Number(distance.toFixed(2))} km`)
  }
  if (type === 'run' || type === 'trail' || type === 'strength') {
    const duration = parseInteger(effective.durationMin, TRAINING_LIMITS.durationMin)
    if (duration !== null) parts.push(formatDuration(duration))
  }
  if (type === 'trail') {
    const gain = parseInteger(effective.elevationGainM, TRAINING_LIMITS.elevationGainM)
    if (gain !== null) parts.push(`爬升 ${gain} m`)
  }
  if (type !== 'rest') {
    const label = rpeLabel(effective.rpe)
    if (label) parts.push(label)
  }
  return parts.join(' · ')
}
