// 装备管理：装备 CRUD、使用聚合与强制装备清单接口。
// 字段契约与后端 backend/gear.mjs、backend/gear-up.sql 一致：
// 装备对象由服务端返回聚合字段（usageKm/usageElevationM/useCount/remainingKm/lifespanPercent/wearState）。
import { request } from '../apiClient.js'

export const GEAR_API = 'gear'

export const GEAR_CATEGORIES = [
  { value: 'running_shoe', label: '跑鞋', tone: 'b' },
  { value: 'trail_shoe', label: '越野鞋', tone: 'a' },
  { value: 'pack', label: '背包', tone: 'g' },
  { value: 'headlamp', label: '头灯', tone: 'a' },
  { value: 'poles', label: '登山杖', tone: 'b' },
  { value: 'apparel', label: '服装', tone: 's' },
  { value: 'other', label: '其他', tone: 's' },
]
export const GEAR_CATEGORY_MAP = Object.fromEntries(GEAR_CATEGORIES.map((item) => [item.value, item]))

export const GEAR_STATUSES = [
  { value: 'active', label: '在用', tone: 'g' },
  { value: 'retired', label: '退役', tone: 's' },
]
export const GEAR_STATUS_MAP = Object.fromEntries(GEAR_STATUSES.map((item) => [item.value, item]))

export const GEAR_LIMITS = {
  name: 80,
  brand: 60,
  model: 60,
  notes: 500,
  priceMax: 99999999.99,
  lifespanKmMax: 999999.99,
  lifespanElevationMMax: 2147483647,
}

export const WEAR_STATES = [
  { value: 'ok', label: '状态正常', tone: 'g' },
  { value: 'near', label: '接近更换', tone: 'a' },
  { value: 'replace', label: '建议更换', tone: 'r' },
  { value: 'unknown', label: '未设阈值', tone: 's' },
]
export const WEAR_STATE_MAP = Object.fromEntries(WEAR_STATES.map((item) => [item.value, item]))

export function gearCategoryMeta(value) {
  return GEAR_CATEGORY_MAP[value] || { value: value || '', label: value || '未知类别', tone: 's' }
}

export function gearStatusMeta(value) {
  return GEAR_STATUS_MAP[value] || { value: value || '', label: value || '未知状态', tone: 's' }
}

export function wearStateLabel(value) {
  return (WEAR_STATE_MAP[value] || WEAR_STATE_MAP.unknown).label
}

export function wearStateTone(value) {
  return (WEAR_STATE_MAP[value] || WEAR_STATE_MAP.unknown).tone
}

// ---------- 表单 ----------

export function emptyGearForm() {
  return {
    name: '',
    brand: '',
    model: '',
    category: '',
    purchaseDate: '',
    priceCny: '',
    lifespanKm: '',
    lifespanElevationM: '',
    status: 'active',
    notes: '',
  }
}

export function gearFormFromRecord(record = {}) {
  return {
    name: String(record.name ?? ''),
    brand: String(record.brand ?? ''),
    model: String(record.model ?? ''),
    category: GEAR_CATEGORY_MAP[record.category] ? record.category : '',
    purchaseDate: record.purchaseDate ? String(record.purchaseDate) : '',
    priceCny: record.priceCny ?? '',
    lifespanKm: record.lifespanKm ?? '',
    lifespanElevationM: record.lifespanElevationM ?? '',
    status: GEAR_STATUS_MAP[record.status] ? record.status : 'active',
    notes: String(record.notes ?? ''),
  }
}

function isValidDateText(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const [year, month, day] = text.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

const DECIMAL_RE = /^\d+(\.\d{1,2})?$/
const INTEGER_RE = /^\d+$/

// 与后端 422 中文错误口径保持一致。
export function validateGearForm(form = {}) {
  const errors = {}
  const text = (key) => String(form?.[key] ?? '').trim()

  const name = text('name')
  if (!name) errors.name = '请填写装备名称。'
  else if (name.length > GEAR_LIMITS.name) errors.name = `装备名称不能超过 ${GEAR_LIMITS.name} 个字符。`

  if (text('brand').length > GEAR_LIMITS.brand) errors.brand = `品牌不能超过 ${GEAR_LIMITS.brand} 个字符。`
  if (text('model').length > GEAR_LIMITS.model) errors.model = `型号不能超过 ${GEAR_LIMITS.model} 个字符。`

  if (!GEAR_CATEGORY_MAP[form?.category]) errors.category = '装备类别无效。'

  const purchaseDate = text('purchaseDate')
  if (purchaseDate && !isValidDateText(purchaseDate)) errors.purchaseDate = '购入日期格式应为 YYYY-MM-DD 且为合法日期。'

  const price = text('priceCny')
  if (price && (!DECIMAL_RE.test(price) || Number(price) > GEAR_LIMITS.priceMax)) {
    errors.priceCny = '价格应为非负数字（最多两位小数）。'
  }

  const lifespanKm = text('lifespanKm')
  if (lifespanKm && (!DECIMAL_RE.test(lifespanKm) || !(Number(lifespanKm) > 0) || Number(lifespanKm) > GEAR_LIMITS.lifespanKmMax)) {
    errors.lifespanKm = '寿命里程应为大于 0 的数字（最多两位小数）。'
  }

  const lifespanElevationM = text('lifespanElevationM')
  if (lifespanElevationM && (!INTEGER_RE.test(lifespanElevationM) || Number(lifespanElevationM) <= 0 || Number(lifespanElevationM) > GEAR_LIMITS.lifespanElevationMMax)) {
    errors.lifespanElevationM = '寿命爬升应为大于 0 的整数。'
  }

  if (text('notes').length > GEAR_LIMITS.notes) errors.notes = `备注不能超过 ${GEAR_LIMITS.notes} 个字符。`

  if (!GEAR_STATUS_MAP[form?.status]) errors.status = '装备状态无效。'

  return errors
}

export function gearPayload(form = {}) {
  const text = (key) => String(form?.[key] ?? '').trim()
  const numberOrNull = (key) => {
    const value = text(key)
    return value === '' ? null : Number(value)
  }
  return {
    name: text('name'),
    brand: text('brand'),
    model: text('model'),
    category: form?.category || '',
    purchaseDate: text('purchaseDate') || null,
    priceCny: numberOrNull('priceCny'),
    lifespanKm: numberOrNull('lifespanKm'),
    lifespanElevationM: numberOrNull('lifespanElevationM'),
    status: GEAR_STATUS_MAP[form?.status] ? form.status : 'active',
    notes: text('notes'),
  }
}

// 以现有装备记录为底，叠加局部覆盖（如退役/恢复）后生成 PUT 全量载荷。
export function gearRecordPayload(record = {}, overrides = {}) {
  return gearPayload({ ...gearFormFromRecord(record), ...overrides })
}

// ---------- 展示 ----------

// 展示名：品牌/型号按 品牌→型号 顺序去重（忽略大小写），把 name 中尚未包含的部分前置，再拼上 name。
// 例：name "Vaporfly 3" + brand "Nike" + model "Vaporfly 3" → "Nike Vaporfly 3"。
export function gearDisplayName(gear = {}) {
  const name = String(gear?.name ?? '').trim()
  const brand = String(gear?.brand ?? '').trim()
  const model = String(gear?.model ?? '').trim()
  const uniqueParts = []
  for (const part of [brand, model]) {
    if (!part) continue
    if (uniqueParts.some((existing) => existing.toLowerCase() === part.toLowerCase())) continue
    uniqueParts.push(part)
  }
  if (!name) return uniqueParts.join(' ') || '未命名装备'
  const lowerName = name.toLowerCase()
  const missing = uniqueParts.filter((part) => !lowerName.includes(part.toLowerCase()))
  return [...missing, name].join(' ')
}

export function formatGearKm(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return '0.0'
  const rounded = Math.round(number * 100) / 100
  return rounded.toFixed(Number.isInteger(rounded) ? 1 : 2)
}

export function formatUsageKm(value) {
  return `${formatGearKm(value)} km`
}

// lifespanPercent 为 null/空时返回空串：页面据此不显示百分比。
export function formatGearPercent(value) {
  if (value === null || value === undefined || value === '') return ''
  const number = Number(value)
  if (!Number.isFinite(number)) return ''
  return `${(Math.round(number * 10) / 10).toFixed(1)}%`
}

export function gearItemsFrom(data) {
  if (Array.isArray(data)) return data
  return Array.isArray(data?.items) ? data.items : []
}

// 列表本地筛选：status='all' 时在用放 primary、退役放 retired（页面折叠展示）；
// status='retired' 时退役直接作为 primary 展示；默认只看在用。
export function filterGear(items, { category = 'all', status = 'active' } = {}) {
  const list = gearItemsFrom(items)
  const byCategory = category && category !== 'all' ? list.filter((item) => item?.category === category) : list
  if (status === 'retired') {
    return { primary: byCategory.filter((item) => item?.status === 'retired'), retired: [] }
  }
  if (status === 'all') {
    return {
      primary: byCategory.filter((item) => item?.status !== 'retired'),
      retired: byCategory.filter((item) => item?.status === 'retired'),
    }
  }
  return { primary: byCategory.filter((item) => item?.status !== 'retired'), retired: [] }
}

export function sortUsageItems(items) {
  return [...(Array.isArray(items) ? items : [])].sort((a, b) =>
    String(b?.date || '').localeCompare(String(a?.date || '')) ||
    Number(b?.id || 0) - Number(a?.id || 0))
}

// ---------- 训练 / 成绩下拉共用 ----------

export function activeGearOptions(items) {
  return gearItemsFrom(items)
    .filter((gear) => gear && gear.status === 'active')
    .map((gear) => ({ value: String(gear.id), label: gearDisplayName(gear) }))
}

export function gearSelectValue(record) {
  if (!record) return ''
  const value = record.gearId
  if (value === null || value === undefined) return ''
  return String(value).trim()
}

// 下拉选项：不关联装备 + 仅 active 装备；当前已关联的退役/不可用装备追加为单独选项，
// 避免编辑已有记录时静默丢失关联（用户可保留或改回「不关联装备」清除）。
// - loading：加载中禁用占位，已有当前关联时保留当前名称；
// - listLoaded=false（列表加载失败）：无法判断当前装备是否退役/不可用，仅保留当前名称占位，不误标状态。
export function gearSelectOptions(items, {
  currentGearId = '',
  currentGearName = '',
  loading = false,
  listLoaded = true,
} = {}) {
  const id = currentGearId === null || currentGearId === undefined ? '' : String(currentGearId).trim()
  const fallbackName = String(currentGearName ?? '').trim()
  if (loading) {
    if (id) return [{ value: id, label: fallbackName || '当前关联装备', disabled: true }]
    return [{ value: '', label: '正在加载装备…', disabled: true }]
  }
  const list = gearItemsFrom(items)
  const options = [{ value: '', label: '不关联装备' }, ...activeGearOptions(list)]
  if (id && !options.some((option) => option.value === id)) {
    const found = list.find((gear) => String(gear?.id) === id)
    let label
    if (found) label = `${gearDisplayName(found)}${found.status === 'retired' ? '（已退役）' : '（不可用）'}`
    else if (!listLoaded) label = fallbackName || '当前关联装备'
    else if (fallbackName) label = `${fallbackName}（已退役或不可用）`
    else label = `当前关联装备（#${id}，已退役或不可用）`
    // 兜底选项仅用于保留/展示当前关联，禁止重新选中，避免把已退役装备关联到新记录。
    options.push({ value: id, label, disabled: true })
  }
  return options
}

// 记录展示用装备名：优先 record.gearName，其次用已加载装备列表按 gearId 查名；
// 拿不到 id 但有 gearName 时仍返回名字（调用方按有无 id 决定是否加链接）。
export function gearNameForRecord(record, items) {
  const name = String(record?.gearName ?? '').trim()
  if (name) return name
  const id = gearSelectValue(record)
  if (!id) return ''
  const found = gearItemsFrom(items).find((gear) => String(gear?.id) === id)
  return found ? gearDisplayName(found) : ''
}

// ---------- 接口 ----------

export function listGear(params = {}) {
  const query = new URLSearchParams()
  if (params?.status) query.set('status', String(params.status))
  if (params?.category) query.set('category', String(params.category))
  const text = query.toString()
  return request(`${GEAR_API}${text ? `?${text}` : ''}`)
}

export function createGear(payload) {
  return request(GEAR_API, 'POST', payload)
}

export function updateGear(id, payload) {
  return request(`${GEAR_API}/${encodeURIComponent(id)}`, 'PUT', payload)
}

export function deleteGear(id) {
  return request(`${GEAR_API}/${encodeURIComponent(id)}`, 'DELETE')
}

export function getGearUsage(id) {
  return request(`${GEAR_API}/${encodeURIComponent(id)}/usage`)
}

export function getGearChecklist(raceId, group = '') {
  const query = new URLSearchParams()
  query.set('raceId', String(raceId ?? ''))
  query.set('group', String(group ?? ''))
  return request(`${GEAR_API}/checklist?${query.toString()}`)
}

export function saveGearChecklist({ raceId, group = '', item, checked }) {
  return request(`${GEAR_API}/checklist`, 'PUT', {
    raceId,
    group,
    item,
    checked: Boolean(checked),
  })
}
