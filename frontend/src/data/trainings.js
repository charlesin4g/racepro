// 训练管理接口与请求函数；纯规则位于仓库根 shared/trainings.js（PC 与移动端单一来源）。
import { request } from '../apiClient.js'

export const TRAININGS_API = '/api/v1/trainings'

export * from '../../../shared/trainings.js'

export function fetchTrainings(range = {}) {
  const params = []
  if (range.from) params.push('from=' + encodeURIComponent(range.from))
  if (range.to) params.push('to=' + encodeURIComponent(range.to))
  return request('trainings' + (params.length ? '?' + params.join('&') : ''))
}

export function createTraining(payload) {
  return request('trainings', 'POST', payload)
}

export function updateTraining(id, payload) {
  return request('trainings/' + encodeURIComponent(id), 'PUT', payload)
}

export function deleteTraining(id) {
  return request('trainings/' + encodeURIComponent(id), 'DELETE')
}
