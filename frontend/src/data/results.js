// 个人成绩接口与请求函数；纯规则位于仓库根 shared/results.js（PC 与移动端单一来源）。
// 仅登录用户本人可见，手动录入/编辑/删除，不做姓名或身份证号匹配，也不做管理员录入。
// source/sourceNote/verified 由服务端固定写入；前端只提交用户填写的 sourceUrl（空串表示手动来源）。
import { notifyUnauthorized } from '../apiClient.js'
import {
  MAX_TRACK_BYTES,
  RESULTS_API,
  TRACK_CONTENT_TYPES,
  payloadFromForm,
} from '../../../shared/results.js'

export * from '../../../shared/results.js'

function resultHttpError(res, data, fallback) {
  if (res.status === 401) notifyUnauthorized()
  const error = new Error(data.error || fallback)
  error.status = res.status
  if (data.code !== undefined) error.code = data.code
  return error
}

export async function fetchResults(raceId) {
  const query = typeof raceId === 'string' && raceId.trim()
    ? `?${new URLSearchParams({ raceId: raceId.trim() })}`
    : ''
  const res = await fetch(RESULTS_API + query, { credentials: 'same-origin' })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw resultHttpError(res, data, '加载成绩记录失败。')
  return Array.isArray(data) ? data : []
}

// 个人成绩汇总（阶段 04-A）：按标准距离组别的 PB 与总完赛数，仅当前登录用户。
export async function fetchResultsSummary() {
  const res = await fetch(RESULTS_API + '/summary', { credentials: 'same-origin' })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw resultHttpError(res, data, '加载个人最佳失败。')
  const groups = Array.isArray(data.groups) ? data.groups : []
  return {
    totals: {
      results: Number(data.totals?.results || 0),
      finished: Number(data.totals?.finished || 0),
    },
    groups,
  }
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
    if (res.status === 401) notifyUnauthorized()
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
    const error = resultHttpError(res, data, '更新成绩失败。')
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
  if (!res.ok) throw resultHttpError(res, data, '删除成绩失败。')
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
  if (!res.ok) throw resultHttpError(res, data, '轨迹上传失败，请稍后重试。')
  return data
}

export async function deleteResultTrack(resultId) {
  const res = await fetch(`${RESULTS_API}/${encodeURIComponent(resultId)}/track/delete`, {
    method: 'DELETE',
    credentials: 'same-origin',
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw resultHttpError(res, data, '删除轨迹失败。')
  return data
}

// 已保存轨迹的每公里分段：404 视为无轨迹/无分段（不显示错误），其它非 2xx 抛出带 status 的错误。
export async function fetchResultTrackSplits(resultId) {
  const res = await fetch(`${RESULTS_API}/${encodeURIComponent(resultId)}/track/splits`, {
    credentials: 'same-origin',
  })
  if (res.status === 404) return null
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw resultHttpError(res, data, '加载每公里分段失败。')
  return data
}
