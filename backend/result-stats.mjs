// 同场成绩分布 / 百分位纯函数（无 IO，便于单测）。
export const MIN_SAMPLE_SIZE = 5
export const INSUFFICIENT_NOTICE = '样本不足，暂不展示分布与百分位'

// 秒 → HH:MM:SS（小时至少两位，可超过两位）。
export function formatDuration(totalSeconds) {
  const seconds = Math.max(0, Math.round(Number(totalSeconds) || 0))
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  return [h, m, s].map((value) => String(value).padStart(2, '0')).join(':')
}

// 最近秩法（nearest-rank）：sorted[ceil(p/100 * n) - 1]，下标夹在 [0, n-1]。
export function percentileNearestRank(sortedSeconds, p) {
  const n = sortedSeconds.length
  if (n === 0) return null
  const index = Math.min(n - 1, Math.max(0, Math.ceil((p / 100) * n) - 1))
  return sortedSeconds[index]
}

// 分位与四桶分布：t <= p25 / p25 < t <= p50 / p50 < t <= p75 / t > p75，四桶之和 = n。
export function buildDistribution(times) {
  const sorted = [...times].sort((a, b) => a - b)
  const n = sorted.length
  if (n === 0) return null
  const p25 = percentileNearestRank(sorted, 25)
  const p50 = percentileNearestRank(sorted, 50)
  const p75 = percentileNearestRank(sorted, 75)
  const counts = { q1: 0, q2: 0, q3: 0, q4: 0 }
  for (const t of sorted) {
    if (t <= p25) counts.q1 += 1
    else if (t <= p50) counts.q2 += 1
    else if (t <= p75) counts.q3 += 1
    else counts.q4 += 1
  }
  return {
    p25: formatDuration(p25),
    p50: formatDuration(p50),
    p75: formatDuration(p75),
    fastest: formatDuration(sorted[0]),
    slowest: formatDuration(sorted[n - 1]),
    buckets: [
      { key: 'q1', label: '前 25%', count: counts.q1 },
      { key: 'q2', label: '25%–50%', count: counts.q2 },
      { key: 'q3', label: '50%–75%', count: counts.q3 },
      { key: 'q4', label: '后 25%', count: counts.q4 },
    ],
  }
}

const validRankPair = (rank, total) =>
  Number.isInteger(rank) && Number.isInteger(total) &&
  rank >= 1 && total >= 2 && rank <= total

// 官方名次百分位：按选择顺序取第一个有效的 (rank, total) 对。
// 传了 group 时优先组别名次，否则总体 → 性别 → 组别。
// 公式：round((total - rank) / total * 1000) / 10；无有效官方名次返回 null。
export function officialPercentile(record, grouped = false) {
  if (!record) return null
  const pairs = grouped
    ? [
        [record.rankGroup, record.totalGroup],
        [record.rankOverall, record.totalOverall],
      ]
    : [
        [record.rankOverall, record.totalOverall],
        [record.rankGender, record.totalGender],
        [record.rankGroup, record.totalGroup],
      ]
  for (const [rank, total] of pairs) {
    if (!validRankPair(rank, total)) continue
    return Math.round(((total - rank) / total) * 1000) / 10
  }
  return null
}

// 站内聚合百分位：fasterThan = 样本中净成绩严格大于本人净成绩（即比本人慢）的条数，
// 样本含本人，分母为 sampleSize - 1。
export function aggregatePercentile(mySeconds, sortedSeconds) {
  const n = sortedSeconds.length
  if (n < 2 || !Number.isFinite(mySeconds)) return null
  const slower = sortedSeconds.filter((t) => t > mySeconds).length
  return Math.round((slower / (n - 1)) * 1000) / 10
}

// 组装接口响应：样本不足时只返回 sampleSize/阈值/提示，distribution 与 me 均为 null。
// 样本达标时返回匿名分布与当前用户百分位；绝不包含任何他人明细或个人标识。
export function buildResultStats({ raceId, group = '', sampleSeconds = [], meRecord = null }) {
  const sorted = [...sampleSeconds].sort((a, b) => a - b)
  const sampleSize = sorted.length
  const base = {
    raceId,
    group,
    sampleSize,
    minimumSampleSize: MIN_SAMPLE_SIZE,
  }
  if (sampleSize < MIN_SAMPLE_SIZE) {
    return {
      ...base,
      sufficient: false,
      notice: INSUFFICIENT_NOTICE,
      distribution: null,
      me: null,
    }
  }
  const distribution = buildDistribution(sorted)
  let me = null
  const mySeconds = Number(meRecord?.netSeconds)
  if (meRecord && Number.isFinite(mySeconds)) {
    const official = officialPercentile(meRecord, Boolean(group))
    const aggregate = aggregatePercentile(mySeconds, sorted)
    if (official != null) {
      me = {
        netTime: formatDuration(mySeconds),
        basis: 'official',
        officialPercentile: official,
        aggregatePercentile: aggregate,
        percentile: official,
        label: `超过 ${official}% 的完赛选手`,
      }
    } else if (aggregate != null) {
      me = {
        netTime: formatDuration(mySeconds),
        basis: 'aggregate',
        officialPercentile: null,
        aggregatePercentile: aggregate,
        percentile: aggregate,
        label: `超过 ${aggregate}% 的站内完赛样本`,
      }
    }
  }
  return {
    ...base,
    sufficient: true,
    distribution,
    me,
  }
}
