// 个人信息字段校验与脱敏：身份证号仅接收明文写入，读取接口只返回脱敏结果。
export const GENDERS = ['male', 'female']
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

const PHONE_RE = /^1[3-9]\d{9}$/
const ID_CARD_RE = /^[1-9]\d{5}(?:18|19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dX]$/
const ID_WEIGHTS = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2]
const ID_CHECK_CODES = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2']
const ITRA_ID_RE = /^[A-Za-z0-9-]+$/

function invalid(message) {
  return Object.assign(new Error(message), { status: 422 })
}

export function normalizeIdCard(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : ''
}

export function isValidPhone(value) {
  return typeof value === 'string' && PHONE_RE.test(value.trim())
}

export function isValidIdCard(value) {
  const id = normalizeIdCard(value)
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

export function maskIdCard(value) {
  const id = normalizeIdCard(value)
  if (!id) return ''
  if (id.length <= 8) return '*'.repeat(id.length)
  return id.slice(0, 4) + '*'.repeat(Math.max(4, id.length - 8)) + id.slice(-4)
}

// 合并更新：未提交的字段沿用当前值，以兼容旧版只保存昵称/头像的调用；
// 一旦提交某字段则按完整个人信息规则校验（必填项不允许被清空）。
export function buildProfileUpdate(data, current = {}) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw invalid('资料格式错误')
  const has = (key) => Object.hasOwn(data, key)
  const nickname = typeof data.nickname === 'string' ? data.nickname.trim() : ''
  if (!nickname) throw invalid('昵称不能为空')
  if (nickname.length > PROFILE_LIMITS.nickname)
    throw invalid(`昵称不能超过 ${PROFILE_LIMITS.nickname} 个字符。`)

  function text(key, label, max, required) {
    if (!has(key)) {
      const existing = current?.[key]
      return typeof existing === 'string' ? existing : ''
    }
    const raw = data[key]
    if (raw !== null && typeof raw !== 'string') throw invalid(`${label}格式错误。`)
    const value = (raw ?? '').trim()
    if (required && !value) throw invalid(`请填写${label}。`)
    if (value.length > max) throw invalid(`${label}不能超过 ${max} 个字符。`)
    return value
  }

  function phoneValue(key, label) {
    if (!has(key)) {
      const existing = current?.[key]
      return typeof existing === 'string' ? existing : ''
    }
    if (typeof data[key] !== 'string') throw invalid(`${label}格式错误。`)
    const value = data[key].trim()
    if (!value) throw invalid(`请填写${label}。`)
    if (!isValidPhone(value)) throw invalid(`请填写正确的 11 位${label}。`)
    return value
  }

  function integerValue(key, label, min, max, rangeMessage) {
    if (!has(key)) {
      const existing = current?.[key]
      return existing === null || existing === undefined || existing === '' ? null : Number(existing)
    }
    const raw = data[key]
    if (raw === null || raw === undefined || (typeof raw === 'string' && !raw.trim()))
      throw invalid(`请填写${label}。`)
    if (typeof raw === 'boolean' || (typeof raw !== 'number' && typeof raw !== 'string'))
      throw invalid(`${label}格式错误。`)
    const value = typeof raw === 'number' ? raw : Number(raw.trim())
    if (!Number.isInteger(value)) throw invalid(`${label}应为整数。`)
    if (value < min || value > max) throw invalid(rangeMessage)
    return value
  }

  const realName = text('realName', '姓名', PROFILE_LIMITS.realName, true)
  const phone = phoneValue('phone', '手机号')

  let gender
  if (!has('gender')) gender = typeof current?.gender === 'string' ? current.gender : ''
  else {
    if (typeof data.gender !== 'string' || !GENDERS.includes(data.gender))
      throw invalid('请选择有效的性别。')
    gender = data.gender
  }

  const age = integerValue('age', '年龄', PROFILE_LIMITS.age.min, PROFILE_LIMITS.age.max,
    `年龄应在 ${PROFILE_LIMITS.age.min} 到 ${PROFILE_LIMITS.age.max} 岁之间。`)
  const height = integerValue('height', '身高', PROFILE_LIMITS.height.min, PROFILE_LIMITS.height.max,
    `身高应在 ${PROFILE_LIMITS.height.min} 到 ${PROFILE_LIMITS.height.max} 厘米之间。`)

  let idCard = typeof current?.idCard === 'string' ? current.idCard : ''
  if (has('idCard')) {
    if (typeof data.idCard !== 'string') throw invalid('身份证号格式错误。')
    const value = normalizeIdCard(data.idCard)
    if (!value) throw invalid('请填写身份证号。')
    if (!isValidIdCard(value)) throw invalid('请填写有效的 18 位居民身份证号。')
    idCard = value
  }

  const address = text('address', '地址', PROFILE_LIMITS.address, false)
  const emergencyContactName = text('emergencyContactName', '紧急联系人姓名', PROFILE_LIMITS.emergencyContactName, true)
  const emergencyContactPhone = phoneValue('emergencyContactPhone', '紧急联系人手机号')

  // ITRA 跑者自填信息：均为选填，可随时清空（提交空值/null 即清除）。
  function alnumText(key, label, max) {
    if (!has(key)) {
      const existing = current?.[key]
      return typeof existing === 'string' ? existing : ''
    }
    const raw = data[key]
    if (raw !== null && typeof raw !== 'string') throw invalid(`${label}格式错误。`)
    const value = (raw ?? '').trim()
    if (!value) return ''
    if (value.length > max) throw invalid(`${label}不能超过 ${max} 个字符。`)
    if (!ITRA_ID_RE.test(value)) throw invalid(`${label}只能包含字母、数字和连字符。`)
    return value
  }

  function optionalInteger(key, label, min, max, rangeMessage) {
    if (!has(key)) {
      const existing = current?.[key]
      return existing === null || existing === undefined || existing === '' ? null : Number(existing)
    }
    const raw = data[key]
    if (raw === null || raw === undefined || (typeof raw === 'string' && !raw.trim())) return null
    if (typeof raw === 'boolean' || (typeof raw !== 'number' && typeof raw !== 'string'))
      throw invalid(`${label}格式错误。`)
    const value = typeof raw === 'number' ? raw : Number(raw.trim())
    if (!Number.isFinite(value)) throw invalid(`${label}应为数字。`)
    if (!Number.isInteger(value)) throw invalid(`${label}应为整数。`)
    if (value < min || value > max) throw invalid(rangeMessage)
    return value
  }

  function optionalScore(key, label, min, max, rangeMessage) {
    if (!has(key)) {
      const existing = current?.[key]
      return existing === null || existing === undefined || existing === '' ? null : Number(existing)
    }
    const raw = data[key]
    if (raw === null || raw === undefined || (typeof raw === 'string' && !raw.trim())) return null
    if (typeof raw === 'boolean' || (typeof raw !== 'number' && typeof raw !== 'string'))
      throw invalid(`${label}格式错误。`)
    const value = typeof raw === 'number' ? raw : Number(raw.trim())
    if (!Number.isFinite(value)) throw invalid(`${label}应为数字。`)
    if (value < min || value > max) throw invalid(rangeMessage)
    return Math.round(value * 100) / 100
  }

  const itraId = alnumText('itraId', 'ITRA 编号', PROFILE_LIMITS.itraId)
  const itraIndex = optionalInteger('itraIndex', 'ITRA 指数',
    PROFILE_LIMITS.itraIndex.min, PROFILE_LIMITS.itraIndex.max,
    `ITRA 指数应在 ${PROFILE_LIMITS.itraIndex.min} 到 ${PROFILE_LIMITS.itraIndex.max} 之间。`)
  const itraPerformanceScore = optionalScore('itraPerformanceScore', 'ITRA 历史最高表现分',
    PROFILE_LIMITS.itraPerformanceScore.min, PROFILE_LIMITS.itraPerformanceScore.max,
    `ITRA 历史最高表现分应在 ${PROFILE_LIMITS.itraPerformanceScore.min} 到 ${PROFILE_LIMITS.itraPerformanceScore.max} 之间。`)

  return {
    nickname,
    realName,
    phone,
    gender,
    age,
    height,
    idCard,
    address,
    emergencyContactName,
    emergencyContactPhone,
    itraId,
    itraIndex,
    itraPerformanceScore,
  }
}
