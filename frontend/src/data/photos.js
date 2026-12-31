// 赛事照片（个人相册）：仅登录用户本人为「我的赛事」里的一场比赛上传、查看与删除。
// 与头像一致，前端不直连 S3：上传走后端 multipart 代理，读取走 /api/v1/race-photos/<id>/file。
import { notifyUnauthorized } from '../apiClient.js'

function photoHttpError(res, data, fallback) {
  if (res.status === 401) notifyUnauthorized()
  const error = new Error(data.error || fallback)
  error.status = res.status
  if (data.code !== undefined) error.code = data.code
  return error
}

export const RACE_PHOTOS_API = '/api/v1/race-photos'

export const MAX_PHOTO_BYTES = 8 * 1024 * 1024
export const MAX_PHOTOS_PER_RACE = 20

const ALLOWED_PHOTO_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

export function photoFileUrl(photo) {
  return `${RACE_PHOTOS_API}/${encodeURIComponent(photo.id)}/file`
}

export async function fetchPhotos(raceId) {
  const res = await fetch(`${RACE_PHOTOS_API}?${new URLSearchParams({ raceId })}`, {
    credentials: 'same-origin',
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw photoHttpError(res, data, '加载赛事照片失败。')
  return Array.isArray(data) ? data.map((photo) => ({ ...photo, fileUrl: photoFileUrl(photo) })) : []
}

export async function uploadPhotoFile(raceId, file) {
  if (!ALLOWED_PHOTO_TYPES.has(file?.type)) {
    throw new Error('仅支持 PNG、JPG、WebP 或 GIF 照片。')
  }
  if (file.size > MAX_PHOTO_BYTES) {
    throw new Error('单张照片不能超过 8 MB。')
  }
  const form = new FormData()
  form.append('photo', file)
  const res = await fetch(`${RACE_PHOTOS_API}?${new URLSearchParams({ raceId })}`, {
    method: 'POST',
    credentials: 'same-origin',
    body: form,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw photoHttpError(res, data, '照片上传失败，请稍后重试。')
  return { ...data, fileUrl: photoFileUrl(data) }
}

export async function deletePhoto(id) {
  const res = await fetch(`${RACE_PHOTOS_API}/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw photoHttpError(res, data, '删除照片失败，请稍后重试。')
  return true
}
