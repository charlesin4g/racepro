// 个人成绩字段校验：成绩直接绑定当前登录用户，不做姓名/身份证号匹配，不做管理员录入。
// source/sourceNote 为「AI 识别成绩单上传」预留，这里一律不接受客户端传入。
export const STATUSES = ['finished', 'dnf', 'dns', 'dq']
export const RESULT_LIMITS = {
  raceName: 100,
  groupName: 50,
  bibNo: 20,
  notes: 1000,
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^(\d{1,2}):([0-5]\d):([0-5]\d)$/

function invalid(message) {
  return Object.assign(new Error(message), { status: 422 })
}

function normalizeEventDate(value) {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw invalid('比赛日期格式错误。')
  const text = value.trim()
  if (!text) return null
  if (
    !DATE_RE.test(text) ||
    !Number.isFinite(Date.parse(text)) ||
    new Date(text).toISOString().slice(0, 10) !== text
  ) throw invalid('比赛日期格式应为 YYYY-MM-DD 且为合法日期。')
  return text
}

// 校验后统一成 HH:MM:SS 文本，交给 SQL 转 interval；越野赛常见的 30+ 小时完赛时间
// 不按 24 小时取模（已用 PGlite 验证 to_char(interval,'HH24:MI:SS') 对 30:00:00 这类
// 超过 24 小时的 interval 原样输出，不会被截断为 06:00:00）。
function normalizeFinishTime(value) {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw invalid('完赛时间格式错误。')
  const text = value.trim()
  if (!text) return null
  const match = TIME_RE.exec(text)
  if (!match) throw invalid('完赛时间格式应为 H:MM:SS 或 HH:MM:SS，例如 4:30:00 或 04:30:00。')
  return match[1].padStart(2, '0') + ':' + match[2] + ':' + match[3]
}

// 合并更新：未提交的字段沿用当前值，支持新增（current={}）和编辑两种场景；
// 一旦提交某字段则按完整规则校验。
export function buildResultInput(data, current = {}) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw invalid('成绩格式错误')
  const has = (key) => Object.hasOwn(data, key)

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

  function rank(key, label) {
    if (!has(key)) {
      const existing = current?.[key]
      return existing === null || existing === undefined || existing === '' ? null : Number(existing)
    }
    const raw = data[key]
    if (raw === null || raw === undefined || (typeof raw === 'string' && !raw.trim())) return null
    if (typeof raw === 'boolean' || (typeof raw !== 'number' && typeof raw !== 'string'))
      throw invalid(`${label}格式错误。`)
    const value = typeof raw === 'number' ? raw : Number(raw.trim())
    if (!Number.isInteger(value) || value <= 0) throw invalid(`${label}应为正整数。`)
    return value
  }

  const raceName = text('raceName', '赛事名称', RESULT_LIMITS.raceName, true)
  const groupName = text('groupName', '组别', RESULT_LIMITS.groupName, false)
  const bibNo = text('bibNo', '参赛号码', RESULT_LIMITS.bibNo, false)
  const notes = text('notes', '备注', RESULT_LIMITS.notes, false)

  let raceId = typeof current?.raceId === 'string' ? current.raceId : null
  if (has('raceId')) {
    if (data.raceId !== null && typeof data.raceId !== 'string') throw invalid('赛事 ID 格式错误。')
    const value = typeof data.raceId === 'string' ? data.raceId.trim() : ''
    raceId = value || null
  }

  let eventDate = typeof current?.eventDate === 'string' ? current.eventDate : null
  if (has('eventDate')) eventDate = normalizeEventDate(data.eventDate)

  let finishTime = typeof current?.finishTime === 'string' ? current.finishTime : null
  if (has('finishTime')) finishTime = normalizeFinishTime(data.finishTime)

  const rankOverall = rank('rankOverall', '总名次')
  const rankGender = rank('rankGender', '性别名次')
  const rankGroup = rank('rankGroup', '组别名次')

  let status = typeof current?.status === 'string' && STATUSES.includes(current.status) ? current.status : 'finished'
  if (has('status')) {
    if (typeof data.status !== 'string' || !STATUSES.includes(data.status)) throw invalid('请选择有效的成绩状态。')
    status = data.status
  }

  return {
    raceId,
    raceName,
    eventDate,
    groupName,
    bibNo,
    finishTime,
    rankOverall,
    rankGender,
    rankGroup,
    status,
    notes,
  }
}
