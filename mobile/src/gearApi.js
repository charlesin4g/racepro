// 装备管理接口请求（移动端自己的 request 层，前缀 /api/v1/）。
// 纯规则/校验/展示统一在仓库根 shared/gear.js，此文件只负责网络调用。
import { request } from './api.jsx'

// 一次拉全量（含退役），类别/状态筛选与退役折叠在本地用 shared/gear.js 的 filterGear 完成。
export function fetchGearList() {
  return request('gear')
}

export function createGear(payload) {
  return request('gear', { method: 'POST', data: payload })
}

export function updateGear(id, payload) {
  return request(`gear/${encodeURIComponent(id)}`, { method: 'PUT', data: payload })
}

export function deleteGear(id) {
  return request(`gear/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function fetchGearUsage(id) {
  return request(`gear/${encodeURIComponent(id)}/usage`)
}
