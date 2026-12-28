// 个人成绩卡片展示辅助：状态标签与名次格式化，供成绩列表及单元测试共用。
export const RESULT_STATUS_META = {
  finished: { label: '完赛', tone: 'g' },
  dnf: { label: 'DNF 未完赛', tone: 'a' },
  dns: { label: 'DNS 未出发', tone: 's' },
  dq: { label: 'DQ 取消资格', tone: 'r' },
}

export function resultStatusMeta(status) {
  return RESULT_STATUS_META[status] || { label: status || '状态未知', tone: 's' }
}

export function hasResultValue(value) {
  return value !== null && value !== undefined && String(value).trim() !== ''
}

export function formatRank(value) {
  return hasResultValue(value) ? `第 ${value} 名` : '—'
}
