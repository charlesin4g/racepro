// 我的成绩中心（/#results）筛选与排序纯函数，与页面组件分离便于测试。
export const RESULT_STATUS_FILTERS = [
  { value: 'all', label: '全部状态' },
  { value: 'finished', label: '完赛' },
  { value: 'dnf', label: 'DNF' },
  { value: 'dns', label: 'DNS' },
  { value: 'dq', label: 'DQ' },
]

export function parseResultsQuery(hash = '') {
  const query = String(hash || '').includes('?') ? String(hash).split('?')[1] : ''
  const params = new URLSearchParams(query)
  return {
    year: /^\d{4}$/.test(params.get('year') || '') ? params.get('year') : 'all',
    status: RESULT_STATUS_FILTERS.some((item) => item.value === params.get('status')) ? params.get('status') : 'all',
    type: ['all', 'trail', 'marathon'].includes(params.get('type')) ? params.get('type') : 'all',
  }
}

export function filterResultRecords(records, { year = 'all', status = 'all', type = 'all' } = {}) {
  return (records || []).filter((record) => {
    if (year !== 'all' && !String(record.eventDate || '').startsWith(year)) return false
    if (status !== 'all' && record.status !== status) return false
    if (type !== 'all' && record.raceType !== type) return false
    return true
  })
}

export function collectResultYears(records) {
  return [...new Set((records || [])
    .map((record) => String(record.eventDate || '').slice(0, 4))
    .filter((value) => /^\d{4}$/.test(value)))].sort((a, b) => b.localeCompare(a))
}

export function resultTimeText(record) {
  if (record.status && record.status !== 'finished') return record.status.toUpperCase()
  return record.netTime || record.gunTime || record.finishTime || '—'
}

export function resultDistanceText(record) {
  const value = record.netDistanceKm ?? record.distanceKm
  return value === null || value === undefined || value === '' ? '—' : Number(value).toFixed(2) + ' km'
}
