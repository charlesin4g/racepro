// 个人成绩：仅登录用户本人可见，手动录入/编辑/删除，不做姓名或身份证号匹配，也不做管理员录入。
// source/sourceNote 字段由服务端固定写入，前端不会提交。
export const RESULTS_API = '/api/v1/results'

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
    eventDate: '',
    groupName: '',
    bibNo: '',
    finishTime: '',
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
    eventDate: record.eventDate || '',
    groupName: record.groupName || '',
    bibNo: record.bibNo || '',
    finishTime: record.finishTime || '',
    rankOverall: record.rankOverall ?? '',
    rankGender: record.rankGender ?? '',
    rankGroup: record.rankGroup ?? '',
    status: record.status || 'finished',
    notes: record.notes || '',
  }
}

function payloadFromForm(form) {
  const numeric = (value) => {
    const text = String(value ?? '').trim()
    return text ? Number(text) : null
  }
  return {
    raceId: form.raceId?.trim() ? form.raceId.trim() : null,
    raceName: form.raceName?.trim() || '',
    eventDate: form.eventDate?.trim() ? form.eventDate.trim() : null,
    groupName: form.groupName?.trim() || '',
    bibNo: form.bibNo?.trim() || '',
    finishTime: form.finishTime?.trim() ? form.finishTime.trim() : null,
    rankOverall: numeric(form.rankOverall),
    rankGender: numeric(form.rankGender),
    rankGroup: numeric(form.rankGroup),
    status: form.status || 'finished',
    notes: form.notes?.trim() || '',
  }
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

export async function createResult(form) {
  const res = await fetch(RESULTS_API, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payloadFromForm(form)),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || '保存成绩失败。')
  return data
}

export async function updateResult(id, form) {
  const res = await fetch(`${RESULTS_API}/${encodeURIComponent(id)}`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payloadFromForm(form)),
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
