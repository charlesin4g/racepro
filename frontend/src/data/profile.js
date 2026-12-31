// 个人信息接口与浏览器读取/裁剪逻辑；纯常量、头像地址归一与校验位于仓库根 shared/profile.js（PC 与移动端单一来源）。
// 服务端保存头像对象 key 与昵称，本地缓存旧版浏览器资料与草稿。
import { notifyUnauthorized } from '../apiClient.js'
import {
  ALLOWED_IMAGE_TYPES,
  AVATAR_CROP_SIZE,
  MAX_AVATAR_BYTES,
  avatarKeyValue,
  avatarSrc,
  normalizeProfileDetails,
} from '../../../shared/profile.js'

export * from '../../../shared/profile.js'

export const PROFILE_API = '/api/v1/profile'
export const AVATAR_UPLOAD_API = '/api/v1/profile/avatar'

function profileHttpError(res, data, fallback) {
  if (res.status === 401) notifyUnauthorized()
  const error = new Error(data.error || fallback)
  error.status = res.status
  if (data.code !== undefined) error.code = data.code
  return error
}

// 读取用户选择的图片为 data URL；限制类型与体积，超出时返回可读错误。
export function readAvatarFile(file) {
  return new Promise((resolve, reject) => {
    if (!file || !ALLOWED_IMAGE_TYPES.has(file.type)) {
      reject(new Error('请选择 PNG、JPG、WebP 或 GIF 图片。'))
      return
    }
    if (file.size > MAX_AVATAR_BYTES) {
      reject(new Error('头像图片不能超过 1024 KB。'))
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const result = reader.result
      if (typeof result !== 'string' || !/^data:image\/(png|jpeg|webp|gif);base64,/.test(result)) {
        reject(new Error('无法读取该图片，请更换文件。'))
        return
      }
      resolve(result)
    }
    reader.onerror = () => reject(new Error('读取图片失败，请重试。'))
    reader.readAsDataURL(file)
  })
}

export async function fetchProfile() {
  const res = await fetch(PROFILE_API, { credentials: 'same-origin' })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw profileHttpError(res, data, '加载个人资料失败。')
  return {
    nickname: typeof data.nickname === 'string' ? data.nickname : '',
    avatar: avatarSrc(data.avatar),
    avatarKey: avatarKeyValue(data.avatarKey || data.avatar),
  }
}

export async function fetchProfileDetails(username = '') {
  const res = await fetch(PROFILE_API, { credentials: 'same-origin' })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw profileHttpError(res, data, '加载个人资料失败。')
  return normalizeProfileDetails(data, username)
}

export async function saveProfileDetails(profile) {
  const payload = {
    nickname: profile.nickname,
    avatar: avatarKeyValue(profile.avatarKey !== undefined ? profile.avatarKey : (profile.avatar || '')),
    realName: profile.realName ?? '',
    phone: profile.phone ?? '',
    gender: profile.gender ?? '',
    age: profile.age === '' || profile.age === null || profile.age === undefined ? null : Number(profile.age),
    height: profile.height === '' || profile.height === null || profile.height === undefined ? null : Number(profile.height),
    address: profile.address ?? '',
    emergencyContactName: profile.emergencyContactName ?? '',
    emergencyContactPhone: profile.emergencyContactPhone ?? '',
    itraId: profile.itraId ? String(profile.itraId).trim() : '',
    itraIndex: profile.itraIndex === '' || profile.itraIndex === null || profile.itraIndex === undefined ? null : Number(profile.itraIndex),
    itraPerformanceScore: profile.itraPerformanceScore === '' || profile.itraPerformanceScore === null || profile.itraPerformanceScore === undefined ? null : Number(profile.itraPerformanceScore),
  }
  const idCard = typeof profile.idCard === 'string' ? profile.idCard.trim() : ''
  if (idCard) payload.idCard = idCard.toUpperCase()
  const res = await fetch(PROFILE_API, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw profileHttpError(res, data, '保存个人资料失败。')
  return normalizeProfileDetails(data, payload.nickname)
}

export async function saveServerProfile({ nickname, avatar, avatarKey }) {
  const res = await fetch(PROFILE_API, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nickname, avatar: avatarKeyValue(avatarKey !== undefined ? avatarKey : avatar) }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw profileHttpError(res, data, '保存个人资料失败。')
  return {
    nickname: data.nickname || nickname,
    avatar: avatarSrc(data.avatar),
    avatarKey: avatarKeyValue(data.avatarKey || data.avatar || avatarKey),
  }
}

export async function uploadAvatarFile(file) {
  if (!file || !ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error('请选择 PNG、JPG、WebP 或 GIF 图片。')
  }
  if (file.size > MAX_AVATAR_BYTES) {
    throw new Error('头像图片不能超过 1024 KB。')
  }
  const form = new FormData()
  form.append('avatar', file)
  const res = await fetch(AVATAR_UPLOAD_API, {
    method: 'POST',
    credentials: 'same-origin',
    body: form,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw profileHttpError(res, data, '头像上传失败，请稍后重试。')
  return { avatar: avatarSrc(data.avatarUrl), key: avatarKeyValue(data.avatar) }
}

// 圆形裁剪：把用户选定的缩放/平移/旋转参数渲染为 256x256 透明背景 PNG。
// transform: { scale, offsetX, offsetY, rotation }（offset 为裁剪框内的 CSS 像素）。
export function cropAvatarToCircle(image, size = AVATAR_CROP_SIZE, transform = {}) {
  const width = Number(image?.naturalWidth || image?.width || 0)
  const height = Number(image?.naturalHeight || image?.height || 0)
  if (!width || !height) return Promise.reject(new Error('无法读取图片尺寸，请更换文件。'))
  const scale = Number.isFinite(transform.scale) && transform.scale > 0 ? transform.scale : 1
  const offsetX = Number.isFinite(transform.offsetX) ? transform.offsetX : 0
  const offsetY = Number.isFinite(transform.offsetY) ? transform.offsetY : 0
  const rotation = Number.isFinite(transform.rotation) ? transform.rotation : 0
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return Promise.reject(new Error('当前浏览器不支持图片裁剪。'))
  const baseScale = Math.max(size / width, size / height) * scale
  ctx.save()
  ctx.beginPath()
  ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2)
  ctx.closePath()
  ctx.clip()
  ctx.translate(size / 2 + offsetX, size / 2 + offsetY)
  ctx.rotate((rotation * Math.PI) / 180)
  ctx.drawImage(image, -width * baseScale / 2, -height * baseScale / 2, width * baseScale, height * baseScale)
  ctx.restore()
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) { reject(new Error('裁剪头像失败，请重试。')); return }
      resolve(blob)
    }, 'image/png')
  })
}

export async function readAvatarSource(file) {
  const dataUrl = await readAvatarFile(file)
  const image = await new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('无法读取该图片，请更换文件。'))
    img.src = dataUrl
  })
  return { image, dataUrl, source: file }
}

export async function readCroppedAvatarFile(file) {
  const { image } = await readAvatarSource(file)
  const blob = await cropAvatarToCircle(image)
  if (blob.size > MAX_AVATAR_BYTES) throw new Error('头像图片不能超过 1024 KB。')
  return { dataUrl: URL.createObjectURL(blob), blob, source: file }
}
