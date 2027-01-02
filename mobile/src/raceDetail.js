// 个人赛事详情（/my-races/:raceId）的纯逻辑：接口路径、表单校验/载荷、展示文案与归一化。
// 所有跨端规则来自仓库根 shared/（与 PC 端单一来源），本文件不依赖 React / DOM，可被 node --test 直接 import。
import {
  MAX_TRACK_BYTES,
  TRACK_ACCEPT,
  TRACK_CONTENT_TYPES,
  STANDARD_GROUPS,
  emptyResultForm,
  formatSummaryTime,
  payloadFromForm,
  recommendStandardGroup,
  resolveRaceType,
  resultFormFromRecord,
  resultSourceLabel,
  standardGroupLabel,
  summaryHeadline,
  trackFileUrl,
} from '../../shared/results.js'
import {
  ROAD_RANK_GROUPS,
  TRAIL_RANK_GROUPS,
  formatRank,
  hasResultValue,
  rankMetrics,
  resultStatusMeta,
  validateRankFields,
} from '../../shared/resultPresentation.js'
import {
  formatResultTime,
  isResultTime,
  padResultTimePart,
  sanitizeResultTimePart,
  splitResultTime,
} from '../../shared/resultTime.js'
import {
  TRACK_FIELDS,
  backfillMessage,
  creationPayload,
  dirtyPayload,
  mergeConflict,
} from '../../shared/resultDraft.js'
import {
  describeImportError,
  describeImportResult,
  fieldsFromCandidateItems,
  normalizeSourceUrl,
  resultSourceMeta,
  validateSourceUrl,
} from '../../shared/resultSource.js'
import {
  formatSplitDuration,
  formatSplitElevation,
  formatSplitLabel,
  formatSplitMeters,
  formatSplitPace,
  normalizeSplits,
  splitsUnavailableMessage,
} from '../../shared/resultSplits.js'
import {
  RESULT_STATS_MIN_SAMPLE,
  normalizeResultStats,
  percentileBasisLabel,
  resultStatsPath,
} from '../../shared/resultStats.js'
import {
  MAX_TRACK_POINTS,
  parseGpxPoints,
  projectTrackToSvg,
  trackMapUrl,
} from '../../shared/gpx.js'
import {
  PREP_DAYS,
  prepWindow,
  summarizePrepWindow,
} from '../../shared/racePrep.js'
import { formatDistance } from '../../shared/trainings.js'
import {
  REVIEW_CONTENT_MAX,
  formatAverage,
  formatReviewDate,
  normalizeReviewList,
  reviewsPath,
  validateReviewInput,
} from '../../shared/reviews.js'
import {
  gearItemsFrom,
  gearNameForRecord,
  gearSelectOptions,
  gearSelectValue,
} from '../../shared/gear.js'
import { officialStatsForGroup } from '../../shared/raceOfficialStats.js'
import { cardLocation, shortRaceLocation } from '../../shared/raceLocation.js'
import { normalizeGroups, sameGroups } from '../../shared/myRaces.js'
import {
  ALLOWED_PHOTO_TYPES,
  MAX_PHOTO_BYTES,
  MAX_PHOTOS_PER_RACE,
  PHOTO_ACCEPT,
} from './photoBatch.js'

export {
  ALLOWED_PHOTO_TYPES,
  MAX_PHOTO_BYTES,
  MAX_PHOTOS_PER_RACE,
  PHOTO_ACCEPT,
  MAX_TRACK_BYTES,
  MAX_TRACK_POINTS,
  PREP_DAYS,
  RESULT_STATS_MIN_SAMPLE,
  REVIEW_CONTENT_MAX,
  ROAD_RANK_GROUPS,
  STANDARD_GROUPS,
  TRACK_ACCEPT,
  TRACK_CONTENT_TYPES,
  TRACK_FIELDS,
  TRAIL_RANK_GROUPS,
  backfillMessage,
  cardLocation,
  creationPayload,
  describeImportError,
  describeImportResult,
  dirtyPayload,
  emptyResultForm,
  fieldsFromCandidateItems,
  formatAverage,
  formatDistance,
  formatRank,
  formatResultTime,
  formatReviewDate,
  formatSplitDuration,
  formatSplitElevation,
  formatSplitLabel,
  formatSplitMeters,
  formatSplitPace,
  formatSummaryTime,
  gearItemsFrom,
  gearNameForRecord,
  gearSelectOptions,
  gearSelectValue,
  hasResultValue,
  isResultTime,
  mergeConflict,
  normalizeGroups,
  normalizeResultStats,
  normalizeReviewList,
  normalizeSplits,
  normalizeSourceUrl,
  officialStatsForGroup,
  padResultTimePart,
  parseGpxPoints,
  payloadFromForm,
  percentileBasisLabel,
  prepWindow,
  projectTrackToSvg,
  rankMetrics,
  recommendStandardGroup,
  resolveRaceType,
  resultFormFromRecord,
  resultSourceLabel,
  resultSourceMeta,
  resultStatsPath,
  resultStatusMeta,
  sameGroups,
  sanitizeResultTimePart,
  shortRaceLocation,
  splitsUnavailableMessage,
  splitResultTime,
  standardGroupLabel,
  summarizePrepWindow,
  summaryHeadline,
  trackFileUrl,
  trackMapUrl,
  validateRankFields,
  validateReviewInput,
  validateSourceUrl,
}

// ---------- 接口路径（request() 自动加 /api/v1/ 前缀，均使用相对路径） ----------

export const RESULTS_PATH = 'results'
export const RESULTS_SUMMARY_PATH = 'results/summary'
export const RESULT_IMPORT_PATH = 'results/import-url'
export const GEAR_LIST_PATH = 'gear'
export const GEAR_CHECKLIST_PATH = 'gear/checklist'
export const RACE_PHOTOS_PATH = 'race-photos'

export function resultsListPath(raceId) {
  const id = String(raceId ?? '').trim()
  return id ? `${RESULTS_PATH}?${new URLSearchParams({ raceId: id })}` : RESULTS_PATH
}

export function resultItemPath(resultId) {
  return `${RESULTS_PATH}/${encodeURIComponent(String(resultId ?? ''))}`
}

export function trackUploadPath(resultId) {
  return `${resultItemPath(resultId)}/track`
}

export function trackDeletePath(resultId) {
  return `${resultItemPath(resultId)}/track/delete`
}

export function trackSplitsPath(resultId) {
  return `${resultItemPath(resultId)}/track/splits`
}

export function photoListPath(raceId) {
  return `${RACE_PHOTOS_PATH}?${new URLSearchParams({ raceId: String(raceId ?? '') })}`
}

export function photoUploadPath(raceId) {
  return photoListPath(raceId)
}

export function photoDeletePath(photoId) {
  return `${RACE_PHOTOS_PATH}/${encodeURIComponent(String(photoId ?? ''))}`
}

// 照片文件地址（绝对路径）：Web 直接作为 <img src> 同源读取；原生需带 Cookie 走 CapacitorHttp 取 blob。
export function photoFileUrl(photo) {
  return `${photo?.fileUrl || `/api/v1/${RACE_PHOTOS_PATH}/${encodeURIComponent(String(photo?.id ?? ''))}/file`}`
}

export function gearChecklistGetPath(raceId, group = '') {
  const params = new URLSearchParams()
  params.set('raceId', String(raceId ?? ''))
  params.set('group', String(group ?? ''))
  return `${GEAR_CHECKLIST_PATH}?${params}`
}

export function reviewSavePath(raceId) {
  return `races/${encodeURIComponent(String(raceId ?? ''))}/review`
}

export function reviewListPath(raceId, { limit = 1 } = {}) {
  return reviewsPath(raceId, { limit })
}

export function trainingsRangePath(range) {
  if (!range?.from || !range?.to) return ''
  return `trainings?${new URLSearchParams({ from: range.from, to: range.to })}`
}

// ---------- 文案常量（与 PC 端一致，供页面与源码契约测试共用） ----------

export const RESULT_INCOMPLETE_TIME_PREFIX = '请完整填写'
export const ITRA_INVALID_MESSAGE = 'ITRA 表现分应为非负整数。'
export const TRACK_PICK_ERROR = '请选择不超过 8 MB 的 GPX 轨迹文件。'
export const CREATE_UNCERTAIN_MESSAGE = '成绩是否已保存还不确定，请刷新成绩列表确认后再操作。'
export const DUPLICATE_RESULT_MESSAGE = '该赛事已有成绩记录，请直接修正已有成绩。'
export const CONFLICT_RESULT_MESSAGE = '这条成绩已在其他窗口被修改。已保留你的内容，核对后请再次保存。'
export const CONFLICT_RELOAD_MESSAGE = '这条成绩已在其他窗口被修改，请刷新后重试。'
export const SAVE_RESULT_ERROR = '保存成绩失败，请稍后重试。'
export const DELETE_RESULT_ERROR = '删除成绩失败，请稍后重试。'
export const TRACK_UPLOAD_ERROR = '轨迹上传失败，请稍后重试。'
export const TRACK_DELETE_ERROR = '删除轨迹失败，请稍后重试。'
export const SPLITS_LOAD_ERROR = '加载每公里分段失败。'
export const IMPORT_MANUAL_NOTICE = '已保留来源链接，请手动填写其余成绩信息。'
export const PHOTOS_LOAD_ERROR = '加载赛事照片失败。'
export const PHOTOS_UPLOAD_ERROR = '照片上传失败，请稍后重试。'
export const PHOTOS_DELETE_ERROR = '删除照片失败，请稍后重试。'
export const PHOTOS_REFRESH_ERROR = '照片列表刷新失败，请刷新页面后重试。'
export const CHECKLIST_LOAD_ERROR = '强制装备清单加载失败，请重试。'
export const CHECKLIST_SAVE_ERROR = '保存勾选状态失败，请重试。'
export const PREP_LOAD_ERROR = '加载赛前训练失败。'
export const REVIEW_LOAD_ERROR = '完赛心得加载失败'
export const REVIEW_SAVE_ERROR = '保存失败，请稍后重试。'
export const REVIEW_DELETE_ERROR = '删除失败，请稍后重试。'
export const REMOVE_ENTRY_CONFIRM_TEXT = '已填写的成绩记录、赛事照片与训练记录都会保留，之后仍可重新加入。'

// ---------- 表单校验与载荷（编辑绝不提交 notes） ----------

export function incompleteTimeMessage(label) {
  return `${RESULT_INCOMPLETE_TIME_PREFIX}${label}的小时、分钟和秒。`
}

// 保存前校验：与 PC ResultForm 的 validateFormBeforeSave 一致。
export function validateResultForm(form, isTrail, incompleteTimes = {}) {
  const result = { ok: true, formError: '', timeErrorField: '', sourceUrlError: '', rankError: null }
  if (incompleteTimes?.gunTime || incompleteTimes?.netTime) {
    const field = incompleteTimes.gunTime ? 'gunTime' : 'netTime'
    result.timeErrorField = field
    result.formError = incompleteTimeMessage(field === 'gunTime' ? '枪声成绩' : '净成绩')
    result.ok = false
    return result
  }
  result.sourceUrlError = validateSourceUrl(form?.sourceUrl)
  if (result.sourceUrlError) {
    result.ok = false
    return result
  }
  const rankError = validateRankFields(form, isTrail)
  if (rankError) {
    result.rankError = rankError
    result.ok = false
    return result
  }
  const itra = String(form?.itraScore ?? '').trim()
  if (itra && !/^\d+$/.test(itra)) {
    result.formError = ITRA_INVALID_MESSAGE
    result.ok = false
    return result
  }
  return result
}

// 提交时赛事名称/日期/完赛状态由当前赛事上下文决定。
export function buildResultSubmitForm(form, { raceId, raceName = '', eventDate = '' } = {}) {
  return {
    ...form,
    raceId,
    raceName: raceName || form?.raceName || '',
    eventDate: eventDate || form?.eventDate || '',
    status: 'finished',
  }
}

// 编辑：仅提交改动过的字段（dirtyPayload），并兜底剔除 notes。
export function buildEditPayload(form, dirty, isTrail, raceType, updatedAt) {
  const dirtySet = dirty instanceof Set ? dirty : new Set(dirty || [])
  const payload = dirtyPayload(form, dirtySet, isTrail, raceType, updatedAt)
  delete payload.notes
  return payload
}

// 新建：提交完整表单载荷，但不包含 notes。
export function buildCreatePayload(form, isTrail, raceType) {
  const payload = payloadFromForm(form, isTrail, raceType)
  delete payload.notes
  return payload
}

// 无当前记录时上传 GPX 会先创建成绩：按 creationPayload 过滤非法/空字段并剔除 notes。
export function buildTrackCreatePayload(form, raceType, incomplete = {}) {
  const payload = creationPayload(form, raceType, incomplete)
  delete payload.notes
  return payload
}

// 409 冲突合并：保留用户已改字段，其余取服务端最新值。
export function mergeResultConflict(form, current, dirty, fallback) {
  const dirtySet = dirty instanceof Set ? dirty : new Set(dirty || [])
  const merged = mergeConflict(form, current, dirtySet, fallback)
  delete merged.notes
  return merged
}

export function isUncertainCreateError(error) {
  const status = Number(error?.status)
  return !Number.isFinite(status) || status === 0 || status >= 500
}

export function isDuplicateCreateError(error) {
  return Number(error?.status) === 409 && error?.code !== 'conflict'
}

export function isConflictError(error) {
  return Number(error?.status) === 409 && error?.code === 'conflict'
}

// GPX 选择前校验（与 PC pickTrack 一致）。
export function pickTrackFileError(file) {
  if (!file) return TRACK_PICK_ERROR
  const size = Number(file.size) || 0
  const name = String(file.name || '').toLowerCase()
  const type = String(file.type || '').split(';')[0].trim().toLowerCase()
  if (size > MAX_TRACK_BYTES || !name.endsWith('.gpx') || (type && !TRACK_CONTENT_TYPES.includes(type))) {
    return TRACK_PICK_ERROR
  }
  return ''
}

// ---------- 展示辅助 ----------

export function formatFileSize(bytes) {
  const value = Number(bytes)
  if (!Number.isFinite(value) || value < 0) return '—'
  if (value < 1024) return `${Math.round(value)} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / (1024 * 1024)).toFixed(1)} MB`
}

export function trackTextByteSize(text) {
  const value = typeof text === 'string' ? text : ''
  if (typeof TextEncoder === 'function') return new TextEncoder().encode(value).length
  return value.length
}

// 由 GPX 文本生成内联 SVG 地图模型。
export function trackMapFromXml(xml, { width = 640, height = 260, padding = 24, maxPoints = MAX_TRACK_POINTS } = {}) {
  const parsed = parseGpxPoints(xml, { maxPoints })
  if (!parsed.points.length) return { ...parsed, projected: null }
  return {
    ...parsed,
    projected: projectTrackToSvg(parsed.points, { width, height, padding }),
  }
}

export function recordIsTrail(record, raceIsTrail = false) {
  return Boolean(raceIsTrail) || record?.raceType === 'trail'
}

// 个人最佳（PB）子区：把 summary.groups 归一为可渲染条目。
export function pbEntries(summary, { currentRaceId = '', myRaceIds = [] } = {}) {
  const groups = Array.isArray(summary?.groups) ? summary.groups : []
  const mine = myRaceIds instanceof Set ? myRaceIds : new Set(myRaceIds || [])
  return groups.map((entry) => {
    const best = entry?.best || {}
    const timeRaw = best.netTime || best.gunTime || ''
    const timeKind = best.netTime ? '净成绩' : '枪声成绩'
    const isCurrentRace = Boolean(best.raceId) && best.raceId === currentRaceId
    const inMyRaces = Boolean(best.raceId) && mine.has(best.raceId)
    const meta = [best.eventDate, resultSourceLabel(best.source), best.verified ? '已验证' : '未验证'].filter(Boolean).join(' · ')
    return {
      group: entry.group,
      groupLabel: standardGroupLabel(entry.group),
      raceId: String(best.raceId ?? ''),
      raceName: best.raceName || '未命名赛事',
      meta,
      timeText: formatSummaryTime(timeRaw),
      timeKind,
      verified: Boolean(best.verified),
      verifiedLabel: best.verified ? '已验证' : '未验证',
      isCurrentRace,
      inMyRaces,
    }
  })
}

// 同场成绩分布：样本不足（<5）或聚合缺失时不展示。
export function resultStatsView(data) {
  const stats = normalizeResultStats(data)
  if (!stats.sufficient || !stats.distribution) {
    return { ...stats, visible: false, quartiles: [], buckets: [] }
  }
  const dist = stats.distribution
  const maxCount = Math.max(1, ...dist.buckets.map((bucket) => bucket.count))
  const sampleSize = Math.max(1, stats.sampleSize)
  return {
    ...stats,
    visible: true,
    quartiles: [
      { key: 'p25', label: '前 25% 分位', value: dist.p25 },
      { key: 'p50', label: '中位数', value: dist.p50 },
      { key: 'p75', label: '前 75% 分位', value: dist.p75 },
    ],
    buckets: dist.buckets.map((bucket) => {
      const percent = Math.round((bucket.count / sampleSize) * 100)
      return {
        ...bucket,
        width: Math.round((bucket.count / maxCount) * 100),
        percent,
        countText: `${bucket.count} 人 · ${percent}%`,
      }
    }),
  }
}

export function resultStatsLead(stats, group = '') {
  const name = String(group || '').trim()
  return `基于 ${stats?.sampleSize || 0} 位站内完赛跑者的匿名聚合${name ? `（组别：${name}）` : ''}，不含个人明细。`
}

// 强制装备清单归一化与进度。
export function normalizeChecklist(data) {
  const rawItems = Array.isArray(data?.items) ? data.items : []
  const items = rawItems
    .filter((entry) => entry && typeof entry.item === 'string' && entry.item.trim())
    .map((entry) => ({ item: entry.item, checked: Boolean(entry.checked) }))
  return {
    raceId: typeof data?.raceId === 'string' ? data.raceId : '',
    group: typeof data?.group === 'string' ? data.group : '',
    rawText: typeof data?.rawText === 'string' ? data.rawText : '',
    items,
  }
}

export function checklistProgress(data) {
  const items = Array.isArray(data?.items) ? data.items : []
  const total = items.length
  const ready = items.filter((entry) => entry.checked).length
  return {
    ready,
    total,
    percent: total ? Math.round((ready / total) * 100) : 0,
    text: `已准备 ${ready}/${total}`,
  }
}

// 照片列表归一：列表响应不带 fileUrl，按 id 推导。
export function normalizePhotoList(data) {
  const list = Array.isArray(data) ? data : []
  return list
    .filter((photo) => photo && photo.id !== undefined && photo.id !== null)
    .map((photo) => ({
      ...photo,
      contentType: String(photo.contentType || ''),
      byteSize: Number(photo.byteSize) || 0,
      fileUrl: photoFileUrl(photo),
    }))
}

// 照片批量失败摘要：`${n} 项失败：name：reason；...`。
export function summarizePhotoFailures(failures) {
  const list = Array.isArray(failures) ? failures : []
  if (!list.length) return ''
  return `${list.length} 项失败：${list.map(({ name, reason }) => `${name}：${reason}`).join('；')}`
}

// 完赛心得校验：复用 shared/reviews.js 的 validateReviewInput。
export function validateReviewForm({ rating, content }) {
  const errors = validateReviewInput({ rating, content })
  return { errors, message: errors.rating || errors.content || '' }
}

export function hasFinishedResult(results) {
  return (Array.isArray(results) ? results : []).some((record) => record?.status === 'finished')
}

// 赛前 4 周训练：区间来自 shared/racePrep.js；开赛日期非法时返回 null（不发请求）。
export function prepRangeFromRaceDate(raceDate) {
  return prepWindow(raceDate)
}

export function prepSummaryText(summary) {
  return {
    count: summary?.count || 0,
    distanceText: formatDistance(summary?.distanceKm),
  }
}

// 通用错误文案：优先后端 error.message。
export function errorMessage(error, fallback) {
  if (typeof error?.message === 'string' && error.message.trim()) return error.message.trim()
  return fallback
}
