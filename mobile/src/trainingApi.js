// 训练管理与打卡表单的接口请求（移动端自己的 request 层，前缀 /api/v1/）。
// 纯规则/校验在 shared/trainings.js 与 shared/gear.js，此文件只负责网络调用。
import { request } from './api.jsx'

export function fetchTrainings(range = {}) {
  const params = new URLSearchParams()
  if (range.from) params.set('from', range.from)
  if (range.to) params.set('to', range.to)
  const query = params.toString()
  return request(`trainings${query ? `?${query}` : ''}`)
}

export function createTraining(payload) {
  return request('trainings', { method: 'POST', data: payload })
}

export function updateTraining(id, payload) {
  return request(`trainings/${encodeURIComponent(id)}`, { method: 'PUT', data: payload })
}

export function deleteTraining(id) {
  return request(`trainings/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

// 装备下拉数据：不带 status 过滤拉全量（含退役），由 shared/gear.js 的 gearSelectOptions
// 只列 active 并为已退役关联追加兜底选项，避免编辑旧记录时静默丢关联。
export function fetchGearItems() {
  return request('gear')
}
