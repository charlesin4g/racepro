// 个人成绩纯规则：标准距离组别、表单/载荷转换、汇总展示与轨迹地址；
// 接口请求（fetchResults/createResult/...）留在 frontend/src/data/results.js。

export const RESULTS_API = '/api/v1/results'
// 标准距离组别（阶段 04-A）：与后端 backend/results.mjs 的 STANDARD_GROUPS 保持一致。
export const STANDARD_GROUPS = ['5', '10', '半马', '全马', '50', '100', '其他']
const STANDARD_GROUP_LABELS = { 5: '5 km', 10: '10 km', 半马: '半马', 全马: '全马', 50: '50 km', 100: '100 km', 其他: '其他' }

export function standardGroupLabel(group) {
  return STANDARD_GROUP_LABELS[group] || String(group || '')
}

// 按距离推荐标准距离组别；范围按产品口径：约 5km、约 10km、20.5–22.5 半马、41.5–43.5 全马、45–55 50、90–110 100，其余归「其他」。
// 距离文本可能来自官方赛事/组别（如 "42.195" 或 "42.195 / 21.0975"），取第一个数值。
// 距离未知（空或无数值）时返回空字符串：不替用户猜「其他」，保留「未选择（不参与 PB）」。
export function recommendStandardGroup(distance) {
  const text = String(distance ?? '').trim()
  const match = /\d+(?:\.\d+)?/.exec(text)
  if (!match) return ''
  const km = Number(match[0])
  if (!Number.isFinite(km) || km <= 0) return ''
  if (km >= 4.5 && km <= 5.5) return '5'
  if (km >= 9 && km <= 11) return '10'
  if (km >= 20.5 && km <= 22.5) return '半马'
  if (km >= 41.5 && km <= 43.5) return '全马'
  if (km >= 45 && km <= 55) return '50'
  if (km >= 90 && km <= 110) return '100'
  return '其他'
}

export function resultSourceLabel(source) {
  if (source === 'ai_import') return 'AI 识别'
  if (source === 'web_import') return '成绩页导入'
  return '手动录入'
}

// PB 展示用时：把接口返回的 HH:MM:SS 去掉小时前导零（03:45:12 → 3:45:12）；超过 24 小时保持原样。
export function formatSummaryTime(time) {
  const text = String(time ?? '').trim()
  const match = /^(\d{1,2}):([0-5]\d):([0-5]\d)$/.exec(text)
  if (!match) return text || '—'
  return `${Number(match[1])}:${match[2]}:${match[3]}`
}

// 我的赛事 hero 的 PB 概览卡：优先展示全马，其次按组别顺序取第一个；无成绩返回 null（不渲染卡片）。
export function summaryHeadline(summary) {
  const groups = Array.isArray(summary?.groups) ? summary.groups : []
  if (!groups.length) return null
  const preferred = groups.find((item) => item.group === '全马') || groups[0]
  const best = preferred.best || {}
  const time = best.netTime || best.gunTime || ''
  if (!time) return null
  return {
    label: `最佳${standardGroupLabel(preferred.group)}`,
    time: formatSummaryTime(time),
    covered: groups.length,
  }
}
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
    standardGroup: '',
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
    gearId: '',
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
    standardGroup: record.standardGroup || '',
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
    gearId: record.gearId !== null && record.gearId !== undefined ? String(record.gearId) : '',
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
    standardGroup: form.standardGroup?.trim() || null,
    bibNo: form.bibNo?.trim() || '',
    gunTime: form.gunTime?.trim() ? form.gunTime.trim() : null,
    netTime: form.netTime?.trim() ? form.netTime.trim() : null,
    rankGroup: numeric(form.rankGroup),
    status: form.status || 'finished',
    // 空串表示手动来源；编辑时清空来源链接即提交空串。
    sourceUrl: String(form.sourceUrl ?? '').trim(),
    // 装备（选填）：空串 / null 表示不关联（编辑时清空会解除关联）。
    gearId: String(form.gearId ?? '').trim() || null,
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
