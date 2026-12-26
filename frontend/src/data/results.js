// 个人成绩：仅登录用户本人可见，手动录入/编辑/删除，不做姓名或身份证号匹配，也不做管理员录入。
// source/sourceNote 字段由服务端固定写入，前端不会提交。
export const RESULTS_API = '/api/v1/results'
export const MAX_TRACK_BYTES = 8 * 1024 * 1024
export const TRACK_ACCEPT = '.gpx,application/gpx+xml,application/xml,text/xml'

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
    status: 'finished',
    notes: '',
  }
}

export function resultFormFromRecord(record) {
  return {
    raceId: record.raceId || '',
    raceName: record.raceName || '',
    raceType: record.raceType || '',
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
    status: record.status || 'finished',
    notes: record.notes || '',
  }
}

export function payloadFromForm(form, isTrail = false) {
  const numeric = (value) => {
    const text = String(value ?? '').trim()
    return text ? Number(text) : null
  }
  const payload = {
    raceId: form.raceId?.trim() ? form.raceId.trim() : null,
    raceName: form.raceName?.trim() || '',
    raceType: form.raceType?.trim() || null,
    eventDate: form.eventDate?.trim() ? form.eventDate.trim() : null,
    groupName: form.groupName?.trim() || '',
    bibNo: form.bibNo?.trim() || '',
    gunTime: form.gunTime?.trim() ? form.gunTime.trim() : null,
    netTime: form.netTime?.trim() ? form.netTime.trim() : null,
    rankOverall: numeric(form.rankOverall),
    rankGender: numeric(form.rankGender),
    rankGroup: numeric(form.rankGroup),
    status: form.status || 'finished',
    notes: form.notes?.trim() || '',
  }
  if (isTrail) {
    payload.netDistanceKm = numeric(form.netDistanceKm)
    payload.elevationGainM = numeric(form.elevationGainM)
    payload.elevationLossM = numeric(form.elevationLossM)
    payload.itraScore = numeric(form.itraScore)
    // trackKey/trackName 由轨迹上传接口维护，表单提交时仅允许清空轨迹。
    if (form.trackKey === '' && form.trackName === '') {
      payload.trackKey = null
      payload.trackName = ''
    }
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

export async function createResult(form, isTrail = false) {
  const res = await fetch(RESULTS_API, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payloadFromForm(form, isTrail)),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || '保存成绩失败。')
  return data
}

export async function updateResult(id, form, isTrail = false) {
  const res = await fetch(`${RESULTS_API}/${encodeURIComponent(id)}`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payloadFromForm(form, isTrail)),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || '更新成绩失败。')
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
  const allowedType = !file.type || ['application/gpx+xml', 'application/xml', 'text/xml'].includes(file.type)
  if (!name.endsWith('.gpx') || !allowedType) throw new Error('仅支持 GPX 轨迹文件。')
  const form = new FormData()
  form.append('track', file)
  const res = await fetch(`${RESULTS_API}/${encodeURIComponent(resultId)}/track`, {
    method: 'POST',
    credentials: 'same-origin',
    body: form,
  })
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
