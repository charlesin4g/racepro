// 赛事来源取值：NewRace 的人工来源选项与每日赛事检索自动写入的来源名。
// 统一放这里，管理端「来源」筛选与录入表单共用同一份取值，避免两处漂移。
export const SOURCE_OPTIONS = [
  'AI 抓取',
  '赛事官网',
  '官方 API',
  '报名平台',
  '第三方聚合',
  '人工录入',
]

export const AUTO_FETCH_SOURCE = '每日赛事检索(补录)'

export const RACE_SOURCE_FILTER_OPTIONS = [...SOURCE_OPTIONS, AUTO_FETCH_SOURCE]

export const AUDIT_ACTION_LABELS = {
  password_reset: '重置跑者密码',
  review_hide: '隐藏跑者评价',
  review_restore: '恢复跑者评价',
}

export function auditActionLabel(action) {
  return AUDIT_ACTION_LABELS[action] || action || '未知操作'
}
