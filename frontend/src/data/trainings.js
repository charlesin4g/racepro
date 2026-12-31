// 训练管理（阶段 03 首版）：仅手动打卡，按账号保存在服务端，仅本人可见。
// 字段契约与后端 backend/trainings.mjs 一致：日期必填且不允许未来日期；类型四枚举；
// 距离/时长/爬升/RPE 选填，非负；RPE 为 1–10 整数；备注最多 1000 字。
import { request } from '../apiClient.js'

export const TRAININGS_API = '/api/v1/trainings'
export const TRAINING_LIMITS = {
  notes: 1000,
  distanceKm: 1000,
  durationMin: 10000,
  elevationGainM: 50000,
  rpeMin: 1,
  rpeMax: 10,
}

export const TRAINING_TYPES = [
  { value: 'run', label: '跑', tone: 'b' },
  { value: 'trail', label: '越野', tone: 'a' },
  { value: 'strength', label: '力量', tone: 'g' },
  { value: 'rest', label: '休息', tone: 's' },
]

export const TRAINING_TYPE_MAP = Object.fromEntries(TRAINING_TYPES.map((item) => [item.value, item]))

export function trainingTypeMeta(value) {
  return TRAINING_TYPE_MAP[value] || { value: value || '', label: value || '未知类型', tone: 's' }
}

export function emptyTrainingForm() {
  return {
    date: '',
    type: 'run',
    distanceKm: '',
    durationMin: '',
    elevationGainM: '',
    rpe: '',
    gearId: '',
    notes: '',
  }
}

export function trainingFormFromRecord(record = {}) {
  return {
    date: record.date || '',
    type: TRAINING_TYPE_MAP[record.type] ? record.type : 'run',
    distanceKm: record.distanceKm ?? '',
    durationMin: record.durationMin ?? '',
    elevationGainM: record.elevationGainM ?? '',
    rpe: record.rpe ?? '',
    gearId: record.gearId !== null && record.gearId !== undefined ? String(record.gearId) : '',
    notes: record.notes || '',
  }
}

export function todayISO(now = new Date()) {
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
  return local.toISOString().slice(0, 10)
}

export function monthOf(dateText) {
  return { year: Number(dateText.slice(0, 4)), month: Number(dateText.slice(5, 7)) }
}

// 日期输入上限：允许到本地当天，不允许选未来日期（服务端另有同样的校验）。
export function maxTrainingDate(now = new Date()) {
  return todayISO(now)
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function validateTrainingForm(form, { now = new Date() } = {}) {
  const errors = {}
  const date = String(form.date || '').trim()
  if (!date) errors.date = '请填写训练日期。'
  else if (!DATE_RE.test(date) || Number.isNaN(Date.parse(date)) ||
    new Date(date + 'T00:00:00.000Z').toISOString().slice(0, 10) !== date)
    errors.date = '训练日期格式应为 YYYY-MM-DD 且为合法日期。'
  else if (date > maxTrainingDate(now)) errors.date = '训练日期不能是未来日期。'

  if (!TRAINING_TYPE_MAP[form.type]) errors.type = '请选择训练类型。'

  const distance = String(form.distanceKm ?? '').trim()
  if (distance && (!/^\d+(\.\d{1,2})?$/.test(distance) || Number(distance) > TRAINING_LIMITS.distanceKm))
    errors.distanceKm = `距离应为 0 至 ${TRAINING_LIMITS.distanceKm} 之间、最多两位小数的数字。`

  for (const [key, label, max] of [
    ['durationMin', '时长', TRAINING_LIMITS.durationMin],
    ['elevationGainM', '爬升', TRAINING_LIMITS.elevationGainM],
  ]) {
    const value = String(form[key] ?? '').trim()
    if (value && (!/^\d+$/.test(value) || Number(value) > max))
      errors[key] = `${label}应为 0 至 ${max} 之间的整数。`
  }

  const rpe = String(form.rpe ?? '').trim()
  if (rpe && (!/^\d+$/.test(rpe) || Number(rpe) < TRAINING_LIMITS.rpeMin || Number(rpe) > TRAINING_LIMITS.rpeMax))
    errors.rpe = `RPE 应为 ${TRAINING_LIMITS.rpeMin} 至 ${TRAINING_LIMITS.rpeMax} 的整数。`

  if (String(form.notes ?? '').length > TRAINING_LIMITS.notes)
    errors.notes = `备注不能超过 ${TRAINING_LIMITS.notes} 个字符。`

  return errors
}

export function trainingPayload(form) {
  const value = (key) => String(form[key] ?? '').trim()
  return {
    date: value('date'),
    type: form.type,
    distanceKm: value('distanceKm') || null,
    durationMin: value('durationMin') === '' ? null : Number(value('durationMin')),
    elevationGainM: value('elevationGainM') === '' ? null : Number(value('elevationGainM')),
    rpe: value('rpe') === '' ? null : Number(value('rpe')),
    gearId: value('gearId') || null,
    notes: String(form.notes ?? '').trim(),
  }
}

export function fetchTrainings(range = {}) {
  const params = []
  if (range.from) params.push('from=' + encodeURIComponent(range.from))
  if (range.to) params.push('to=' + encodeURIComponent(range.to))
  return request('trainings' + (params.length ? '?' + params.join('&') : ''))
}

export function createTraining(payload) {
  return request('trainings', 'POST', payload)
}

export function updateTraining(id, payload) {
  return request('trainings/' + encodeURIComponent(id), 'PUT', payload)
}

export function deleteTraining(id) {
  return request('trainings/' + encodeURIComponent(id), 'DELETE')
}

// ---------- 统计（日历 / 列表 / 周汇总共用） ----------

export const REST_TYPE = 'rest'

export function sortedByDateDesc(items) {
  return [...items].sort((a, b) =>
    (b.date || '').localeCompare(a.date || '') || Number(b.id || 0) - Number(a.id || 0))
}

export function summarizeTrainings(items) {
  const list = Array.isArray(items) ? items : []
  const distance = list.reduce((sum, item) => sum + (Number(item.distanceKm) || 0), 0)
  const duration = list.reduce((sum, item) => sum + (Number(item.durationMin) || 0), 0)
  const rpes = list.map((item) => item.rpe).filter((rpe) => rpe !== null && rpe !== undefined && rpe !== '')
  const averageRpe = rpes.length ? rpes.reduce((sum, rpe) => sum + Number(rpe), 0) / rpes.length : null
  return {
    count: list.length,
    distanceKm: Math.round(distance * 100) / 100,
    durationMin: duration,
    averageRpe: averageRpe === null ? null : Math.round(averageRpe * 10) / 10,
  }
}

export function formatDistance(value) {
  if (value === null || value === undefined || value === '') return '—'
  return Number(value).toFixed(2) + ' km'
}

export function formatDuration(value) {
  if (value === null || value === undefined || value === '') return '—'
  const total = Math.max(0, Math.round(Number(value)))
  if (total < 60) return total + ' min'
  const hours = Math.floor(total / 60)
  const minutes = total % 60
  return minutes ? `${hours} 小时 ${minutes} min` : `${hours} 小时`
}

export function formatAverageRpe(value) {
  return value === null || value === undefined ? '—' : Number(value).toFixed(1)
}
