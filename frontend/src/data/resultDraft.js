import { payloadFromForm, resultFormFromRecord } from './results.js'

export const TRACK_FIELDS = ['netDistanceKm', 'elevationGainM', 'elevationLossM']
const labels = { netDistanceKm: '净距离', elevationGainM: '净爬升', elevationLossM: '净下降' }

export function dirtyPayload(form, dirty, isTrail, raceType, updatedAt) {
  const payload = payloadFromForm(form, isTrail, raceType)
  const result = Object.fromEntries(Object.entries(payload).filter(([key]) => dirty.has(key)))
  if (updatedAt) result.expectedUpdatedAt = updatedAt
  return result
}

export function creationPayload(form, raceType, incomplete = {}) {
  const payload = payloadFromForm(form, true, raceType)
  const required = new Set(['raceId', 'raceName', 'eventDate', 'raceType', 'status'])
  for (const [key, value] of Object.entries(payload)) {
    if (required.has(key)) continue
    let valid = value !== '' && value !== null && value !== undefined
    if (typeof value === 'number') {
      valid = Number.isFinite(value) && value >= 0 && value <= 2147483647
      if (key === 'netDistanceKm') valid = valid && value > 0 && value <= 1000 && Math.round(value * 100) > 0
      else if (key === 'elevationGainM' || key === 'elevationLossM') valid = valid && Number.isInteger(value) && value <= 50000
      else valid = valid && Number.isInteger(value) && (!key.startsWith('rank') || value > 0)
    }
    if (incomplete[key]) valid = false
    if ((key === 'gunTime' || key === 'netTime') && !/^\d{1,2}:[0-5]\d:[0-5]\d$/.test(value || '')) valid = false
    if (!valid) delete payload[key]
  }
  return payload
}

export function mergeConflict(form, current, dirty, fallback) {
  const server = resultFormFromRecord(current, fallback)
  return Object.fromEntries(Object.keys(server).map((key) => [key, dirty.has(key) ? form[key] : server[key]]))
}

// 正常成功（含全部回填成功）不再提示；仅保留异常说明与未回填原因。
export function backfillMessage(backfill) {
  if (!backfill) return ''
  const warnings = Array.isArray(backfill.warnings) ? backfill.warnings : []
  const details = []
  for (const field of TRACK_FIELDS) {
    const item = backfill.fields?.[field]
    if (item && !item.updated) {
      const warning = warnings.find((entry) => entry.field === field)
      details.push(`${labels[field]}未更新：${item.message || warning?.message || item.reason || warning?.reason || '服务端未提供原因'}`)
    }
  }
  for (const warning of warnings) {
    const item = backfill.fields?.[warning.field]
    if (!item || item.updated || !TRACK_FIELDS.includes(warning.field)) {
      details.push(`${labels[warning.field] ? `${labels[warning.field]}：` : ''}${warning.message || warning.reason || '计算警告'}`)
    }
  }
  if (backfill.status === 'error') return ['轨迹已上传，但数值计算失败，原值保留。', ...details].join(' ')
  if (backfill.status === 'partial' || backfill.status === 'none') {
    if (!details.length) return ''
    return ['轨迹已上传，部分或全部数值未更新。', ...details].join(' ')
  }
  return details.join(' ')
}
