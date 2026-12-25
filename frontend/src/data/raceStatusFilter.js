// 赛事状态筛选的默认口径与 URL 同步规则（纯函数，便于 Node 单元测试直接导入）。
export const DEFAULT_STATUSES = ['open']

export const STATUS_FILTERS = [
  ['open', '报名中'],
  ['soon', '即将开放'],
  ['today', '今日新增'],
  ['closed', '已截止'],
]

/** 默认勾选「报名中」；只有显式 status=all 表示不限制状态，未知值回退默认。 */
export function resolveStatuses(searchParams) {
  const raw = searchParams.get('status')
  if (raw === null || raw === 'all') return raw === 'all' ? [] : DEFAULT_STATUSES
  const values = raw.split(',').filter((value) =>
    STATUS_FILTERS.some(([key]) => key === value),
  )
  return [...new Set(values)]
}

export function statusSearchParam(statuses) {
  if (statuses.length === STATUS_FILTERS.length) return 'all'
  if (statuses.length === 1 && statuses[0] === DEFAULT_STATUSES[0]) return null
  return statuses.length ? statuses.join(',') : 'all'
}

/** 仅勾选「报名中」时走后端 openNow=1 全局分页，首屏请求与默认勾选一致。 */
export function useOpenNowFeed(statuses) {
  return statuses.length === 1 && statuses[0] === DEFAULT_STATUSES[0]
}
