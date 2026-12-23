// 个人信息仅保存在当前浏览器（按登录账号隔离）；后端未提供用户资料或头像接口。
// 这里集中处理校验与存储键，便于单测并保持与「我的赛事」一致的本地存储语义。
export const PROFILE_KEY_PREFIX = 'race-assistant-profile-v1'
export const MAX_AVATAR_BYTES = 256 * 1024
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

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
  const avatar = typeof value.avatar === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(value.avatar)
    && value.avatar.length <= Math.ceil(MAX_AVATAR_BYTES * 4 / 3) + 64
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
      reject(new Error('头像图片不能超过 256 KB。'))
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
