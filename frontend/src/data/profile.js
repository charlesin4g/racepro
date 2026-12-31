// 个人信息：服务端保存头像对象 key 与昵称，本地缓存旧版浏览器资料与草稿。
import { notifyUnauthorized } from '../apiClient.js'

function profileHttpError(res, data, fallback) {
  if (res.status === 401) notifyUnauthorized()
  const error = new Error(data.error || fallback)
  error.status = res.status
  if (data.code !== undefined) error.code = data.code
  return error
}

export const PROFILE_KEY_PREFIX = 'race-assistant-profile-v1'
export const MAX_AVATAR_BYTES = 1024 * 1024
export const AVATAR_CROP_SIZE = 256
export const PROFILE_API = '/api/v1/profile'
export const AVATAR_UPLOAD_API = '/api/v1/profile/avatar'
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

const AVATAR_KEY_TAIL = /avatars\/[0-9a-f-]+\/[0-9a-f-]+\.(png|jpg|webp|gif)$/i

// Legacy cached/DB values may hold full S3 URLs. Extract their object key so
// browsers always load avatars through /api/v1/avatars/... on this site.
export function normalizeAvatarSrc(value) {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 400000) return ''
  const dataUrl = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
  if (dataUrl) return trimmed
  const localPath = /^\/(?:api\/v1\/avatars|avatars|uploads|images|static|assets)\/[\w./-]+$/i.test(trimmed)
  if (localPath) return trimmed
  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    try {
      const url = new URL(trimmed)
      if (!/%2f/i.test(url.pathname)) {
        const tail = AVATAR_KEY_TAIL.exec(url.pathname)
        if (tail) return '/api/v1/avatars/' + tail[0].slice('avatars/'.length)
      }
    } catch {
      return ''
    }
    return trimmed
  }
  return ''
}

export function avatarSrc(value) {
  return normalizeAvatarSrc(value)
}

export function avatarKeyValue(value) {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (/^avatars\/[0-9a-f-]+\/[0-9a-f-]+\.(png|jpg|webp|gif)$/i.test(trimmed)) return trimmed
  const src = normalizeAvatarSrc(trimmed)
  if (src.startsWith('/api/v1/avatars/')) return 'avatars/' + src.slice('/api/v1/avatars/'.length)
  return src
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
  const avatar = avatarSrc(value.avatar)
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

export const GENDER_OPTIONS = [
  { value: 'male', label: '男' },
  { value: 'female', label: '女' },
]
export const PROFILE_LIMITS = {
  nickname: 32,
  realName: 50,
  address: 200,
  emergencyContactName: 50,
  itraId: 50,
  age: { min: 1, max: 120 },
  height: { min: 100, max: 250 },
  itraIndex: { min: 0, max: 1000 },
  itraPerformanceScore: { min: 0, max: 1000 },
}
const PERSONAL_PHONE_RE = /^1[3-9]\d{9}$/
const ID_CARD_RE = /^[1-9]\d{5}(?:18|19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dX]$/
const ID_WEIGHTS = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2]
const ID_CHECK_CODES = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2']

export function emptyProfileDetails(username = '') {
  return {
    nickname: String(username || '').trim(),
    avatar: '',
    avatarKey: '',
    realName: '',
    phone: '',
    gender: '',
    age: null,
    height: null,
    address: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    hasIdCard: false,
    idCardMasked: '',
    itraId: '',
    itraIndex: null,
    itraPerformanceScore: null,
  }
}

export function normalizeProfileDetails(data, username = '') {
  const fallback = emptyProfileDetails(username)
  const value = data && typeof data === 'object' ? data : {}
  const numeric = (input, min, max) => {
    const number = typeof input === 'number' ? input : Number(input)
    return Number.isInteger(number) && number >= min && number <= max ? number : null
  }
  const text = (input, max) => typeof input === 'string' ? input.slice(0, max) : ''
  const floatValue = (input, min, max) => {
    if (input === null || input === undefined || input === '') return null
    const number = typeof input === 'number' ? input : Number(input)
    if (!Number.isFinite(number) || number < min || number > max) return null
    return Math.round(number * 100) / 100
  }
  return {
    nickname: (typeof value.nickname === 'string' ? value.nickname.trim().slice(0, PROFILE_LIMITS.nickname) : '') || fallback.nickname,
    avatar: avatarSrc(value.avatar),
    avatarKey: avatarKeyValue(value.avatarKey || value.avatar),
    realName: text(value.realName, PROFILE_LIMITS.realName),
    phone: text(value.phone, 20),
    gender: GENDER_OPTIONS.some((option) => option.value === value.gender) ? value.gender : '',
    age: numeric(value.age, PROFILE_LIMITS.age.min, PROFILE_LIMITS.age.max),
    height: numeric(value.height, PROFILE_LIMITS.height.min, PROFILE_LIMITS.height.max),
    address: text(value.address, PROFILE_LIMITS.address),
    emergencyContactName: text(value.emergencyContactName, PROFILE_LIMITS.emergencyContactName),
    emergencyContactPhone: text(value.emergencyContactPhone, 20),
    hasIdCard: Boolean(value.hasIdCard),
    idCardMasked: typeof value.idCardMasked === 'string' ? value.idCardMasked : '',
    itraId: typeof value.itraId === 'string' ? value.itraId.trim().slice(0, PROFILE_LIMITS.itraId) : '',
    itraIndex: numeric(value.itraIndex, PROFILE_LIMITS.itraIndex.min, PROFILE_LIMITS.itraIndex.max),
    itraPerformanceScore: floatValue(value.itraPerformanceScore, PROFILE_LIMITS.itraPerformanceScore.min, PROFILE_LIMITS.itraPerformanceScore.max),
  }
}

export function isValidPhone(value) {
  return typeof value === 'string' && PERSONAL_PHONE_RE.test(value.trim())
}

export function isValidIdCard(value) {
  const id = typeof value === 'string' ? value.trim().toUpperCase() : ''
  if (!ID_CARD_RE.test(id)) return false
  const year = Number(id.slice(6, 10))
  const month = Number(id.slice(10, 12))
  const day = Number(id.slice(12, 14))
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    date.getTime() > Date.now()
  ) return false
  const sum = ID_WEIGHTS.reduce((total, weight, index) => total + Number(id[index]) * weight, 0)
  return ID_CHECK_CODES[sum % 11] === id[17]
}

export function validatePhone(value, label = '手机号') {
  const text = String(value ?? '').trim()
  if (!text) return `请填写${label}。`
  if (!isValidPhone(text)) return `请填写正确的 11 位${label}。`
  return ''
}

export function validateIdCard(value) {
  const id = String(value ?? '').trim().toUpperCase()
  if (!id) return '请填写身份证号。'
  if (!isValidIdCard(id)) return '请填写有效的 18 位居民身份证号。'
  return ''
}

export function validatePersonalInfo(form, { hasIdCard = false, editingIdCard = false } = {}) {
  const errors = {}
  const nicknameError = validateNickname(form.nickname)
  if (nicknameError) errors.nickname = nicknameError

  const realName = String(form.realName ?? '').trim()
  if (!realName) errors.realName = '请填写姓名。'
  else if (realName.length > PROFILE_LIMITS.realName) errors.realName = `姓名不能超过 ${PROFILE_LIMITS.realName} 个字符。`

  const phoneError = validatePhone(form.phone)
  if (phoneError) errors.phone = phoneError

  if (!GENDER_OPTIONS.some((option) => option.value === form.gender)) errors.gender = '请选择性别。'

  const ageText = String(form.age ?? '').trim()
  if (!ageText) errors.age = '请填写年龄。'
  else if (!/^\d+$/.test(ageText)) errors.age = '年龄应为整数。'
  else {
    const age = Number(ageText)
    if (age < PROFILE_LIMITS.age.min || age > PROFILE_LIMITS.age.max)
      errors.age = `年龄应在 ${PROFILE_LIMITS.age.min} 到 ${PROFILE_LIMITS.age.max} 岁之间。`
  }

  const heightText = String(form.height ?? '').trim()
  if (!heightText) errors.height = '请填写身高。'
  else if (!/^\d+$/.test(heightText)) errors.height = '身高应为整数。'
  else {
    const height = Number(heightText)
    if (height < PROFILE_LIMITS.height.min || height > PROFILE_LIMITS.height.max)
      errors.height = `身高应在 ${PROFILE_LIMITS.height.min} 到 ${PROFILE_LIMITS.height.max} 厘米之间。`
  }

  if (!hasIdCard || editingIdCard) {
    const idError = validateIdCard(form.idCardInput)
    if (idError) errors.idCard = idError
  }

  const address = String(form.address ?? '').trim()
  if (address.length > PROFILE_LIMITS.address) errors.address = `地址不能超过 ${PROFILE_LIMITS.address} 个字符。`

  const emergencyName = String(form.emergencyContactName ?? '').trim()
  if (!emergencyName) errors.emergencyContactName = '请填写紧急联系人姓名。'
  else if (emergencyName.length > PROFILE_LIMITS.emergencyContactName)
    errors.emergencyContactName = `紧急联系人姓名不能超过 ${PROFILE_LIMITS.emergencyContactName} 个字符。`

  const emergencyPhoneError = validatePhone(form.emergencyContactPhone, '紧急联系人手机号')
  if (emergencyPhoneError) errors.emergencyContactPhone = emergencyPhoneError

  const itraId = String(form.itraId ?? '').trim()
  if (itraId) {
    if (itraId.length > PROFILE_LIMITS.itraId) errors.itraId = `ITRA 编号不能超过 ${PROFILE_LIMITS.itraId} 个字符。`
    else if (!/^[A-Za-z0-9-]+$/.test(itraId)) errors.itraId = 'ITRA 编号只能包含字母、数字和连字符。'
  }

  const itraIndexText = String(form.itraIndex ?? '').trim()
  if (itraIndexText) {
    if (!/^\d+$/.test(itraIndexText)) errors.itraIndex = 'ITRA 指数应为整数。'
    else {
      const itraIndexValue = Number(itraIndexText)
      if (itraIndexValue < PROFILE_LIMITS.itraIndex.min || itraIndexValue > PROFILE_LIMITS.itraIndex.max)
        errors.itraIndex = `ITRA 指数应在 ${PROFILE_LIMITS.itraIndex.min} 到 ${PROFILE_LIMITS.itraIndex.max} 之间。`
    }
  }

  const itraScoreText = String(form.itraPerformanceScore ?? '').trim()
  if (itraScoreText) {
    const itraScoreValue = Number(itraScoreText)
    if (!Number.isFinite(itraScoreValue)) errors.itraPerformanceScore = 'ITRA 表现分应为数字。'
    else if (itraScoreValue < PROFILE_LIMITS.itraPerformanceScore.min || itraScoreValue > PROFILE_LIMITS.itraPerformanceScore.max)
      errors.itraPerformanceScore = `ITRA 表现分应在 ${PROFILE_LIMITS.itraPerformanceScore.min} 到 ${PROFILE_LIMITS.itraPerformanceScore.max} 之间。`
  }

  return errors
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

// Preview dimensions are percentages of the crop frame; offsets use export pixels.
export function avatarCropPreviewStyle(image, transform) {
  const width = image.naturalWidth
  const height = image.naturalHeight
  const side = Math.min(width, height)
  return {
    width: `${width / side * 100}%`,
    height: `${height / side * 100}%`,
    left: `${50 + transform.offsetX / AVATAR_CROP_SIZE * 100}%`,
    top: `${50 + transform.offsetY / AVATAR_CROP_SIZE * 100}%`,
    transform: `translate(-50%, -50%) rotate(${transform.rotation}deg) scale(${transform.scale})`,
  }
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
