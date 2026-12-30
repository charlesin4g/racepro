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

export const ROAD_RANK_GROUPS = [
  { label: '全部选手', fields: [['rankOverallGun', '总名次（枪声）'], ['rankOverallNet', '总名次（净计时）'], ['totalOverall', '总人数']] },
  { label: '性别', fields: [['rankGenderGun', '性别名次（枪声）'], ['rankGenderNet', '性别名次（净计时）'], ['totalGender', '性别总人数']] },
  { label: '组别', fields: [['rankGroup', '组别名次'], ['totalGroup', '组别总人数']] },
]
export const TRAIL_RANK_GROUPS = [
  { label: '名次', fields: [['rankOverall', '总名次'], ['rankGender', '性别名次'], ['rankGroup', '组别名次']] },
]

export function validateRankFields(form, isTrail) {
  for (const group of isTrail ? TRAIL_RANK_GROUPS : ROAD_RANK_GROUPS) {
    for (const [field, label] of group.fields) {
      const text = String(form[field] ?? '').trim()
      if (text && (!/^\d+$/.test(text) || Number(text) < 1)) return { field, label, message: `${label}请输入正整数。` }
      if (text && Number(text) > 2147483647) return { field, label, message: `${label}不能超过 2147483647。` }
    }
  }
  if (!isTrail) {
    for (const [rank, total, label] of [['rankOverallGun', 'totalOverall', '总枪声名次'], ['rankOverallNet', 'totalOverall', '总净名次'], ['rankGenderGun', 'totalGender', '性别枪声名次'], ['rankGenderNet', 'totalGender', '性别净名次'], ['rankGroup', 'totalGroup', '组别名次']]) {
      if (hasResultValue(form[rank]) && hasResultValue(form[total]) && Number(form[rank]) > Number(form[total])) {
        return { field: rank, label, message: `${label}不能超过对应总人数。` }
      }
    }
  }
  return null
}

export function validateRanks(form, isTrail) {
  return validateRankFields(form, isTrail)?.message || ''
}

export function rankMetrics(record, isTrail) {
  if (isTrail) return [['总名次', record.rankOverall], ['性别名次', record.rankGender], ['组别名次', record.rankGroup]]
    .filter(([, rank]) => hasResultValue(rank)).map(([label, rank]) => ({ label, value: formatRank(rank) }))
  const rows = []
  for (const [label, gun, net, total] of [
    ['总名次', record.rankOverallGun, record.rankOverallNet ?? record.rankOverall, record.totalOverall],
    ['性别名次', record.rankGenderGun, record.rankGenderNet ?? record.rankGender, record.totalGender],
  ]) {
    if (hasResultValue(gun)) rows.push([`${label}（枪声）`, gun, total])
    if (hasResultValue(net)) rows.push([`${label}（净计时）`, net, total])
    if (!hasResultValue(gun) && !hasResultValue(net) && hasResultValue(total)) rows.push([label, null, total])
  }
  rows.push(['组别名次', record.rankGroup, record.totalGroup])
  return rows.filter(([, rank, total]) => hasResultValue(rank) || hasResultValue(total)).map(([label, rank, total]) => ({
    label, value: [hasResultValue(rank) ? formatRank(rank) : '', hasResultValue(total) ? `共 ${total} 人` : ''].filter(Boolean).join(' / '),
  }))
}
