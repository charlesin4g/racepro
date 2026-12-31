// 个人成绩：仅登录用户本人可见，手动录入/编辑/删除，不做姓名或身份证号匹配，也不做管理员录入。
// source/sourceNote/verified 由服务端固定写入；前端只提交用户填写的 sourceUrl（空串表示手动来源）。
export const RESULTS_API = '/api/v1/results'
export const MAX_TRACK_BYTES = 8 * 1024 * 1024
export const TRACK_ACCEPT = '.gpx,application/gpx+xml,application/xml,text/xml'
// 部分浏览器/系统对 .gpx 不识别 MIME，会给空类型或 application/octet-stream；
// 这些候选类型只允许上传由后端按 .gpx 扩展名与 GPX 内容校验的文件。
export const TRACK_CONTENT_TYPES = ['application/gpx+xml', 'application/xml', 'text/xml', 'application/octet-stream']

export const RESULT_STATUSES = [
  { value: 'finished', label: '完赛' },
  { value: 'dnf', label: 'DNF 未完赛' },
  { value: 'dns', label: 'DNS 未出发' },
  { value: 'dq', label: 'DQ 取消资格' },
]

export { formatRank, resultStatusMeta } from './resultPresentation.js'

export function emptyResultForm() {
  return {
    raceId: '',
    raceName: '',
    raceType: '',
    eventDate: '',
    groupName: '',
    bibNo: '',
    gunTime: '',
    netTime: '',
    netDistanceKm: '',
    elevationGainM: '',
    elevationLossM: '',
    itraScore: '',
    trackKey: '',
    trackName: '',
    rankOverall: '',
    rankGender: '',
    rankGroup: '',
    rankOverallGun: '', rankOverallNet: '', rankGenderGun: '', rankGenderNet: '',
    totalOverall: '', totalGender: '', totalGroup: '',
    status: 'finished',
    sourceUrl: '',
    // 备注界面已移除；保留字段仅用于兼容读取历史数据，不会提交到后端。
    notes: '',
  }
}

export function resultFormFromRecord(record, fallback = {}) {
  return {
    raceId: record.raceId || fallback.raceId || '',
    raceName: record.raceName || '',
    raceType: record.raceType || fallback.raceType || '',
    eventDate: record.eventDate || '',
    groupName: record.groupName || '',
    bibNo: record.bibNo || '',
    gunTime: record.gunTime || '',
    netTime: record.netTime || record.finishTime || '',
    netDistanceKm: record.netDistanceKm ?? '',
    elevationGainM: record.elevationGainM ?? '',
    elevationLossM: record.elevationLossM ?? '',
    itraScore: record.itraScore ?? '',
    trackKey: record.trackKey || '',
    trackName: record.trackName || '',
    rankOverall: record.rankOverall ?? '',
    rankGender: record.rankGender ?? '',
    rankGroup: record.rankGroup ?? '',
    rankOverallGun: record.rankOverallGun ?? '',
    rankOverallNet: record.rankOverallNet ?? record.rankOverall ?? '',
    rankGenderGun: record.rankGenderGun ?? '',
    rankGenderNet: record.rankGenderNet ?? record.rankGender ?? '',
    totalOverall: record.totalOverall ?? '', totalGender: record.totalGender ?? '', totalGroup: record.totalGroup ?? '',
    status: record.status || 'finished',
    sourceUrl: record.sourceUrl || '',
    // 兼容读取历史备注，界面不展示、保存不提交。
    notes: record.notes || '',
  }
}

const VALID_RACE_TYPES = new Set(['trail', 'marathon'])

export function resolveRaceType(form, isTrail = false, fallbackType = '') {
  const valid = (value) => {
    const text = typeof value === 'string' ? value.trim() : ''
    return VALID_RACE_TYPES.has(text) ? text : ''
  }
  // 当前赛事详情的 type 是权威口径：历史成绩记录的 raceType 可能为空或旧口径。
  if (isTrail) return 'trail'
  return valid(fallbackType) || valid(form?.raceType)
}

export function payloadFromForm(form, isTrail = false, fallbackRaceType = '') {
  const numeric = (value) => {
    const text = String(value ?? '').trim()
    return text ? Number(text) : null
  }
  const payload = {
    raceId: form.raceId?.trim() ? form.raceId.trim() : null,
    raceName: form.raceName?.trim() || '',
    eventDate: form.eventDate?.trim() ? form.eventDate.trim() : null,
    groupName: form.groupName?.trim() || '',
    bibNo: form.bibNo?.trim() || '',
    gunTime: form.gunTime?.trim() ? form.gunTime.trim() : null,
    netTime: form.netTime?.trim() ? form.netTime.trim() : null,
    rankGroup: numeric(form.rankGroup),
    status: form.status || 'finished',
    // 空串表示手动来源；编辑时清空来源链接即提交空串。
    sourceUrl: String(form.sourceUrl ?? '').trim(),
  }
  // 仅在能确定赛事类型时提交 raceType；为空时省略字段，让后端按 raceId 查询 races.race_type。
  // 若提交 raceType: null，后端 resolveResultRaceType 会跳过 races 表推断，导致越野赛被误判。
  const raceType = resolveRaceType(form, isTrail, fallbackRaceType)
  if (raceType) payload.raceType = raceType
  if (isTrail) {
    payload.rankOverall = numeric(form.rankOverall)
    payload.rankGender = numeric(form.rankGender)
    payload.netDistanceKm = numeric(form.netDistanceKm)
    payload.elevationGainM = numeric(form.elevationGainM)
    payload.elevationLossM = numeric(form.elevationLossM)
    payload.itraScore = numeric(form.itraScore)
  }
  if (!isTrail) {
    for (const field of ['rankOverallGun', 'rankOverallNet', 'rankGenderGun', 'rankGenderNet', 'totalOverall', 'totalGender', 'totalGroup']) payload[field] = numeric(form[field])
  }
  return payload
}

export function trackFileUrl(record) {
  return record?.trackFileUrl || (record?.trackKey && record?.id
    ? `${RESULTS_API}/${encodeURIComponent(record.id)}/track/file`
    : '')
}

export async function fetchResults(raceId) {
  const query = typeof raceId === 'string' && raceId.trim()
    ? `?${new URLSearchParams({ raceId: raceId.trim() })}`
    : ''
  const res = await fetch(RESULTS_API + query, { credentials: 'same-origin' })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || '加载成绩记录失败。')
  return Array.isArray(data) ? data : []
}

export async function createResult(form, isTrail = false, fallbackRaceType = '', payloadOverride) {
  let res
  try {
    res = await fetch(RESULTS_API, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payloadOverride || payloadFromForm(form, isTrail, fallbackRaceType)),
    })
  } catch (cause) {
    const error = new Error('成绩是否已保存还不确定，请刷新成绩列表确认后再操作。', { cause })
    error.uncertain = true
    throw error
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const fallback = res.status === 409 ? '该赛事已有成绩记录，请直接修正已有成绩。' : '保存成绩失败。'
    const error = new Error(res.status >= 500 ? '成绩是否已保存还不确定，请刷新成绩列表确认后再操作。' : data.error || fallback)
    // 附上 HTTP 状态与可选 code，便于页面区分 409（已有成绩）与 5xx（结果不确定）。
    error.status = res.status
    if (data.code) error.code = data.code
    if (res.status >= 500) error.uncertain = true
    throw error
  }
  if (!data.id) {
    const error = new Error('成绩是否已保存还不确定，请刷新成绩列表确认后再操作。')
    error.uncertain = true
    throw error
  }
  return data
}

export async function updateResult(id, form, isTrail = false, fallbackRaceType = '', payloadOverride) {
  const res = await fetch(`${RESULTS_API}/${encodeURIComponent(id)}`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payloadOverride || payloadFromForm(form, isTrail, fallbackRaceType)),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const error = new Error(data.error || '更新成绩失败。')
    error.code = data.code
    error.current = data.current
    throw error
  }
  return data
}

export async function deleteResult(id) {
  const res = await fetch(`${RESULTS_API}/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || '删除成绩失败。')
  return true
}

export async function uploadResultTrack(resultId, file) {
  if (!file) throw new Error('请选择 GPX 轨迹文件。')
  if (file.size > MAX_TRACK_BYTES) throw new Error('轨迹文件不能超过 8 MB。')
  const name = String(file.name || '').toLowerCase()
  const type = String(file.type || '').split(';')[0].trim().toLowerCase()
  const allowedType = !type || TRACK_CONTENT_TYPES.includes(type)
  if (!name.endsWith('.gpx') || !allowedType) throw new Error('仅支持 GPX 轨迹文件。')
  const form = new FormData()
  form.append('track', file)
  let res
  try {
    res = await fetch(`${RESULTS_API}/${encodeURIComponent(resultId)}/track`, {
      method: 'POST', credentials: 'same-origin', body: form,
    })
  } catch (cause) {
    const error = new Error('不确定轨迹是否已上传。请取消并刷新确认。', { cause })
    error.uncertain = true
    throw error
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || '轨迹上传失败，请稍后重试。')
  return data
}

export async function deleteResultTrack(resultId) {
  const res = await fetch(`${RESULTS_API}/${encodeURIComponent(resultId)}/track/delete`, {
    method: 'DELETE',
    credentials: 'same-origin',
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || '删除轨迹失败。')
  return data
}

// 已保存轨迹的每公里分段：404 视为无轨迹/无分段（不显示错误），其它非 2xx 抛出带 status 的错误。
export async function fetchResultTrackSplits(resultId) {
  const res = await fetch(`${RESULTS_API}/${encodeURIComponent(resultId)}/track/splits`, {
    credentials: 'same-origin',
  })
  if (res.status === 404) return null
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const error = new Error(data.error || '加载每公里分段失败。')
    error.status = res.status
    throw error
  }
  return data
}
