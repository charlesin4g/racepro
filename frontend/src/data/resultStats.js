// C：同场成绩分布 / 百分位接口；纯规则位于仓库根 shared/resultStats.js（PC 与移动端单一来源）。
import { request } from '../apiClient.js'
import { normalizeResultStats, resultStatsPath } from '../../../shared/resultStats.js'

export * from '../../../shared/resultStats.js'

export async function getResultStats(raceId, group = '', signal) {
  const data = await request(resultStatsPath(raceId, group), 'GET', undefined, signal)
  return normalizeResultStats(data)
}
