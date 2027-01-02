// 装备管理接口与请求函数；纯常量、表单校验与展示规则位于仓库根 shared/gear.js（PC 与移动端单一来源）。
import { notifyUnauthorized, request } from '../apiClient.js'
import {
  GEAR_PHOTO_MAX_BYTES,
  GEAR_PHOTO_TYPES,
  gearPhotoUrl,
} from '../../../shared/gear.js'

export const GEAR_API = 'gear'
export const GEAR_PHOTO_API = '/api/v1/gear-photos'

export * from '../../../shared/gear.js'

function withoutTrailingPunctuation(value) {
  return String(value ?? '').trim().replace(/[。.!！]+$/u, '')
}

// 装备照片：与赛事照片/头像共用后端 multipart 代理与对象存储；上传返回 { photoKey, photoUrl }，
// 保存装备时只持久化 photoKey，展示与读取统一走 /api/v1/gear-photos/<userId>/<file>。
export async function uploadGearPhotoFile(file) {
  if (!file) throw new Error('照片未上传。请重新选择要上传的图片。')
  const type = String(file.type || '').split(';')[0].trim().toLowerCase()
  if (!GEAR_PHOTO_TYPES.includes(type)) {
    throw new Error('照片未上传。仅支持 PNG、JPG、WebP 或 GIF 图片。请换一张支持的图片后重试。')
  }
  if (Number(file.size) > GEAR_PHOTO_MAX_BYTES) {
    throw new Error('照片未上传。文件超过 8 MB。请压缩图片或换一张更小的图片。')
  }
  const form = new FormData()
  form.append('photo', file)
  let res
  try {
    res = await fetch(GEAR_PHOTO_API, {
      method: 'POST',
      credentials: 'same-origin',
      body: form,
    })
  } catch {
    throw new Error('照片上传失败。网络连接异常。请检查网络后重试。')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401) notifyUnauthorized()
    const reason = withoutTrailingPunctuation(data?.error)
    let message
    if (res.status === 413) {
      message = '照片未上传。文件超过 8 MB。请压缩图片或换一张更小的图片。'
    } else if (res.status === 401) {
      message = '照片未上传。登录已失效，请重新登录。'
    } else if (res.status === 403) {
      message = '照片未上传。当前设备无法访问赛事服务，请确认使用的是官方地址后重试。'
    } else if (res.status === 503) {
      message = '照片上传失败。照片服务暂时不可用，请稍后重试。'
    } else if (res.status >= 500) {
      message = '照片上传失败。服务暂时不可用，请稍后重试。'
    } else if (/类型不符/.test(reason)) {
      message = '照片未上传。这个文件不是有效的 PNG、JPG、WebP 或 GIF 图片。请换一张图片后重试。'
    } else if (/仅支持/.test(reason)) {
      message = '照片未上传。仅支持 PNG、JPG、WebP 或 GIF 图片。请换一张支持的图片后重试。'
    } else {
      message = '照片未上传。请重新选择要上传的图片。'
    }
    const error = new Error(message)
    error.status = res.status
    throw error
  }
  const photoKey = typeof data.photoKey === 'string' ? data.photoKey : ''
  if (!photoKey) throw new Error('照片上传失败。请稍后重试。')
  return {
    photoKey,
    photoUrl: typeof data.photoUrl === 'string' && data.photoUrl ? data.photoUrl : gearPhotoUrl(photoKey),
  }
}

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
