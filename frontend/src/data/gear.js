// 装备管理接口与请求函数；纯常量、表单校验与展示规则位于仓库根 shared/gear.js（PC 与移动端单一来源）。
import { request } from '../apiClient.js'

export const GEAR_API = 'gear'

export * from '../../../shared/gear.js'

export function listGear(params = {}) {
  const query = new URLSearchParams()
  if (params?.status) query.set('status', String(params.status))
  if (params?.category) query.set('category', String(params.category))
  const text = query.toString()
  return request(`${GEAR_API}${text ? `?${text}` : ''}`)
}

export function createGear(payload) {
  return request(GEAR_API, 'POST', payload)
}

export function updateGear(id, payload) {
  return request(`${GEAR_API}/${encodeURIComponent(id)}`, 'PUT', payload)
}

export function deleteGear(id) {
  return request(`${GEAR_API}/${encodeURIComponent(id)}`, 'DELETE')
}

export function getGearUsage(id) {
  return request(`${GEAR_API}/${encodeURIComponent(id)}/usage`)
}

export function getGearChecklist(raceId, group = '') {
  const query = new URLSearchParams()
  query.set('raceId', String(raceId ?? ''))
  query.set('group', String(group ?? ''))
  return request(`${GEAR_API}/checklist?${query.toString()}`)
}

export function saveGearChecklist({ raceId, group = '', item, checked }) {
  return request(`${GEAR_API}/checklist`, 'PUT', {
    raceId,
    group,
    item,
    checked: Boolean(checked),
  })
}
