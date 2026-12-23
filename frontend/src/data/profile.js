// 个人信息：服务端保存头像对象 key 与昵称，本地缓存旧版浏览器资料与草稿。
export const PROFILE_KEY_PREFIX = 'race-assistant-profile-v1'
export const MAX_AVATAR_BYTES = 1024 * 1024
export const AVATAR_CROP_SIZE = 256
export const PROFILE_API = '/api/v1/profile'
export const AVATAR_UPLOAD_API = '/api/v1/profile/avatar'
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

function isSupportedAvatar(value) {
  if (value.length > 400000) return false
  return /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(value) ||
    /^https?:\/\/\S+$/i.test(value) ||
    /^\/(?:api\/v1\/avatars|avatars|uploads|images|static|assets)\/[\w./-]+$/i.test(value)
}

export function profileKey(username) {
  return PROFILE_KEY_PREFIX + ':' + String(username || '')
}

export function defaultProfile(username) {
  return { nickname: String(username || '').trim(), avatar: '' }
}

export function normalizeProfile(value, username) {
  const fallback = defaultProfile(username)
  if (!value || typeof value !== 'object') return fallback
  const nickname = typeof value.nickname === 'string' ? value.nickname.trim().slice(0, 32) : ''
  const avatar = typeof value.avatar === 'string' && isSupportedAvatar(value.avatar)
    ? value.avatar : ''
  return { nickname: nickname || fallback.nickname, avatar }
}

export function loadProfile(storage, username) {
  if (!username) return defaultProfile('')
  try {
    const stored = storage.getItem(profileKey(username))
    return stored ? normalizeProfile(JSON.parse(stored), username) : defaultProfile(username)
  } catch {
    return defaultProfile(username)
  }
}

export function saveProfile(storage, username, profile) {
  if (!username) return false
  const normalized = normalizeProfile(profile, username)
  try {
    storage.setItem(profileKey(username), JSON.stringify(normalized))
    return true
  } catch {
    return false
  }
}

export function validateNickname(nickname) {
  const value = String(nickname ?? '').trim()
  if (!value) return '昵称不能为空。'
  if (value.length > 32) return '昵称不能超过 32 个字符。'
  return ''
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

export function avatarInitial(profile, username) {
  const text = (profile?.nickname || username || '').trim()
  return text ? Array.from(text)[0].toUpperCase() : '?'
}

export function avatarSrc(value) {
  return typeof value === 'string' && isSupportedAvatar(value.trim()) ? value.trim() : ''
}

export async function fetchProfile() {
  const res = await fetch(PROFILE_API, { credentials: 'same-origin' })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || '加载个人资料失败。')
  return {
    nickname: typeof data.nickname === 'string' ? data.nickname : '',
    avatar: avatarSrc(data.avatar),
    avatarKey: typeof data.avatarKey === 'string' ? data.avatarKey : '',
  }
}

export async function saveServerProfile({ nickname, avatar, avatarKey }) {
  const res = await fetch(PROFILE_API, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nickname, avatar: avatarKey !== undefined ? avatarKey : avatar }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || '保存个人资料失败。')
  return {
    nickname: data.nickname || nickname,
    avatar: avatarSrc(data.avatar),
    avatarKey: typeof data.avatarKey === 'string' ? data.avatarKey : (avatarKey || ''),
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
  if (!res.ok) throw new Error(data.error || '头像上传失败，请稍后重试。')
  return { avatar: avatarSrc(data.avatarUrl), key: typeof data.avatar === 'string' ? data.avatar : '' }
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
