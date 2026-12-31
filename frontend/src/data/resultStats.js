// C：同场成绩分布 / 百分位（登录只读聚合接口，绝不消费任何他人明细字段）。
// 响应形状见后端契约：sampleSize / minimumSampleSize / sufficient / notice /
// distribution { p25,p50,p75,fastest,slowest,buckets } | null / me { ... } | null。
import { request } from '../apiClient.js'

export const RESULT_STATS_MIN_SAMPLE = 5

export function resultStatsPath(raceId, group = '') {
  const id = String(raceId ?? '').trim()
  const name = typeof group === 'string' ? group.trim() : ''
  const query = name ? `?${new URLSearchParams({ group: name })}` : ''
  return `races/${encodeURIComponent(id)}/result-stats${query}`
}

export async function getResultStats(raceId, group = '', signal) {
  const data = await request(resultStatsPath(raceId, group), 'GET', undefined, signal)
  return normalizeResultStats(data)
}

// 只保留聚合所需字段：任何逐条成绩/用户字段都不会进入 UI 状态。
export function normalizeResultStats(data) {
  const raw = data && typeof data === 'object' ? data : {}
  const sampleSize = Number(raw.sampleSize) || 0
  const minimumSampleSize = Number(raw.minimumSampleSize) || RESULT_STATS_MIN_SAMPLE
  const sufficient = raw.sufficient === true
  if (!sufficient) {
    return {
      sampleSize,
      minimumSampleSize,
      sufficient: false,
      notice: typeof raw.notice === 'string' ? raw.notice : '',
      distribution: null,
      me: null,
    }
  }
  const dist = raw.distribution && typeof raw.distribution === 'object' ? raw.distribution : null
  const distribution = dist
    ? {
        p25: String(dist.p25 ?? ''),
        p50: String(dist.p50 ?? ''),
        p75: String(dist.p75 ?? ''),
        fastest: String(dist.fastest ?? ''),
        slowest: String(dist.slowest ?? ''),
        buckets: Array.isArray(dist.buckets)
          ? dist.buckets.map((bucket) => ({
              key: String(bucket?.key ?? ''),
              label: String(bucket?.label ?? ''),
              count: Number(bucket?.count) || 0,
            }))
          : [],
      }
    : null
  const meRaw = raw.me && typeof raw.me === 'object' ? raw.me : null
  const percentile = meRaw ? Number(meRaw.percentile) : NaN
  const me = meRaw && Number.isFinite(percentile)
    ? {
        netTime: String(meRaw.netTime ?? ''),
        basis: meRaw.basis === 'official' ? 'official' : 'aggregate',
        percentile,
        label: typeof meRaw.label === 'string' && meRaw.label
          ? meRaw.label
          : `超过 ${percentile}% 的完赛选手`,
      }
    : null
  return { sampleSize, minimumSampleSize, sufficient: true, notice: '', distribution, me }
}

// 百分位口径的中文说明：官方名次口径与站内样本口径必须让跑者一眼看懂。
export function percentileBasisLabel(me) {
  return me?.basis === 'official' ? '官方名次口径' : '站内样本口径'
}
