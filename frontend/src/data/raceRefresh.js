// 「用 AI 重新抓取赛事数据」管理端接口与轮询参数（PC 赛事详情页使用）。
import { request } from '../apiClient.js'

export const REFRESH_POLL_INTERVAL_MS = 2000
export const REFRESH_POLL_TIMEOUT_MS = 180000
export const REFRESH_MAX_FAILURES = 2
export const REFRESH_FALLBACK_ERROR = '抓取失败，请重试'
export const REFRESH_TIMEOUT_MESSAGE = '抓取耗时较长，稍后可刷新查看'

const base = (raceId) => `admin/races/${encodeURIComponent(raceId)}/refresh-requests`

export async function createRefreshRequest(raceId, signal) {
  return request(base(raceId), 'POST', {}, signal)
}

export async function fetchRefreshRequest(raceId, requestId, signal) {
  return request(`${base(raceId)}/${encodeURIComponent(requestId)}`, 'GET', undefined, signal)
}

export async function applyRefreshRequest(raceId, requestId, version, signal) {
  const body = Number.isFinite(version) ? { version } : {}
  return request(`${base(raceId)}/${encodeURIComponent(requestId)}/apply`, 'POST', body, signal)
}

export async function dismissRefreshRequest(raceId, requestId, signal) {
  return request(`${base(raceId)}/${encodeURIComponent(requestId)}/dismiss`, 'POST', {}, signal)
}

export function refreshErrorMessage(error, fallback = REFRESH_FALLBACK_ERROR) {
  const status = error?.status
  if (status === 401 || status === 403) return '需要管理员权限'
  const message = String(error?.message || '').trim()
  return message || fallback
}

export function resolveRaceVersion(race) {
  const candidates = [race?.version, race?.raceVersion]
  for (const value of candidates) {
    const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
    if (Number.isInteger(number)) return number
  }
  return null
}
