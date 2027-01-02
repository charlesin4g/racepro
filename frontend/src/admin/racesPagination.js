/** Pure helpers for the admin races table's viewport-adaptive paging. */

// 行高按 46px 估算；可用高度减去表头及分页栏等固定占用后决定单页行数。
export const MIN_PAGE_SIZE = 8
export const MAX_PAGE_SIZE = 40
export const ROW_HEIGHT = 46
export const TABLE_CHROME_HEIGHT = 220
export const TABLE_HEADER_HEIGHT = 40
export const RESIZE_DEBOUNCE_MS = 100

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

/**
 * 表格区域（表头 + rowCount 行）的最小高度（px）。
 * 加载态与末页行数较少时用它撑住表格容器，避免整页高度塌缩带动滚动条跳动。
 */
export function tableAreaMinHeight(rowCount) {
  const rows = Math.floor(Number(rowCount))
  return TABLE_HEADER_HEIGHT + (Number.isFinite(rows) && rows > 0 ? rows : 0) * ROW_HEIGHT
}

/**
 * 根据视口/页面可用高度计算每页行数，夹在 [MIN_PAGE_SIZE, MAX_PAGE_SIZE] 内。
 * 同时支持传入元素顶部偏移（页面滚动后局部可见高度变化也按需重算）。
 */
export function pageSizeForViewport(viewportHeight, offsetTop = 0) {
  const height = Number(viewportHeight)
  const top = Number(offsetTop)
  if (!Number.isFinite(height) || height <= 0) return MIN_PAGE_SIZE
  const available = height - (Number.isFinite(top) && top > 0 ? top : 0) - TABLE_CHROME_HEIGHT
  const rows = Math.floor(available / ROW_HEIGHT)
  return clamp(rows, MIN_PAGE_SIZE, MAX_PAGE_SIZE)
}

/** 页面缩小或筛选后，把当前页码收敛到合法范围。 */
export function clampPage(page, total, limit) {
  const safePage = Number.isInteger(page) && page > 0 ? page : 1
  const pages = Math.max(1, Math.ceil(Math.max(0, Number(total) || 0) / Math.max(1, limit)))
  return Math.min(safePage, pages)
}

/** 构造当页管理端赛事请求：只请求当前页，且携带全部筛选条件（空值不写，保证 URL 稳定）。 */
export function adminRacesPageUrl({
  page = 1,
  limit,
  q = '',
  type = '',
  status = '',
  reviewStatus = '',
  sourceType = '',
  quality = '',
}) {
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String((Math.max(1, page) - 1) * limit),
  })
  if (q.trim()) params.set('q', q.trim())
  if (type) params.set('type', type)
  if (status) params.set('status', status)
  if (reviewStatus) params.set('reviewStatus', reviewStatus)
  if (sourceType) params.set('sourceType', sourceType)
  if (quality) params.set('quality', quality)
  return 'admin/races?' + params
}
