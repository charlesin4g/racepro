// 每公里分段：后端计算，前端只做格式化和兜底展示，不自行编造分段数据。
const EMPTY_VALUE = '—'

export const SPLITS_UNAVAILABLE_TEXT = '该轨迹缺少有效时间信息，暂无分段数据'
export const SPLITS_EMPTY_TEXT = '暂无分段数据'

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

export function normalizeSplits(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null
  const available = payload.available === true
  const items = available && Array.isArray(payload.items)
    ? payload.items.filter((item) => item && typeof item === 'object' && !Array.isArray(item))
    : []
  return {
    available,
    reason: typeof payload.reason === 'string' && payload.reason ? payload.reason : null,
    items,
  }
}

export function splitsUnavailableMessage(reason) {
  if (reason === 'no_time') return SPLITS_UNAVAILABLE_TEXT
  return SPLITS_EMPTY_TEXT
}

// 用时：不足 1 小时显示 mm:ss，满 1 小时显示 h:mm:ss；异常/负数返回占位符。
export function formatSplitDuration(seconds) {
  const value = toFiniteNumber(seconds)
  if (value === null || value < 0) return EMPTY_VALUE
  const total = Math.round(value)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  const mm = String(minutes).padStart(2, '0')
  const ss = String(secs).padStart(2, '0')
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

// 配速：m'ss"/km；异常/负数返回占位符。
export function formatSplitPace(secondsPerKm) {
  const value = toFiniteNumber(secondsPerKm)
  if (value === null || value < 0) return EMPTY_VALUE
  const total = Math.round(value)
  const minutes = Math.floor(total / 60)
  const secs = total % 60
  return `${minutes}'${String(secs).padStart(2, '0')}"/km`
}

function formatDistanceKm(distanceM) {
  const value = toFiniteNumber(distanceM)
  if (value === null || value < 0) return null
  return (value / 1000).toFixed(2)
}

// 完整公里显示「第 N 公里」，尾段显示「尾段 X.XX 公里」。
export function formatSplitLabel(split, fallbackIndex) {
  const item = split && typeof split === 'object' ? split : {}
  const rawIndex = toFiniteNumber(item.index)
  const index = rawIndex !== null && rawIndex >= 1
    ? Math.trunc(rawIndex)
    : Math.max(1, Math.trunc(Number(fallbackIndex) || 1))
  const distance = toFiniteNumber(item.distanceM)
  const isFullKm = item.isTail !== true && (distance === null || Math.abs(distance - 1000) <= 1)
  if (isFullKm) return `第 ${index} 公里`
  const km = formatDistanceKm(item.distanceM)
  return km === null ? `尾段 ${EMPTY_VALUE}` : `尾段 ${km} 公里`
}

// 累计爬升 / 海拔：米取整，null 或异常值显示占位符。
export function formatSplitMeters(value) {
  const number = toFiniteNumber(value)
  if (number === null || number < 0) return EMPTY_VALUE
  return `${Math.round(number)} m`
}

export function formatSplitElevation(value) {
  return formatSplitMeters(value)
}
