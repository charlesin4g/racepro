// 赛事详情补齐（越野指标 / 适配度 / 跑者评分 / 成绩分布）与列表「按我的水平」的纯逻辑。
// 所有跨端规则来自仓库根 shared/（与 PC 端单一来源），本文件不依赖 React / DOM，可被 node --test 直接 import。
import {
  FIT_DISCLAIMER,
  FIT_REFERENCE_NOTE,
  FIT_TIERS,
  evaluateRaceFit,
  fitAvailability,
  fitSortKey,
  summarizeRaceFit,
} from '../../shared/raceFit.js'
import {
  EMPTY_NOTE,
  buildGroupTrailMetrics,
  buildTrailGroupBars,
  climbDensity,
  estimateCutoffTime,
  groupDistanceKm,
} from '../../shared/trailProfile.js'
import {
  REVIEW_CONTENT_MAX,
  REVIEW_DEFAULT_LIMIT,
  clampRating,
  formatAverage,
  formatReviewDate,
  normalizeReviewList,
  reviewsPath,
  validateReviewInput,
} from '../../shared/reviews.js'
import {
  RESULT_STATS_MIN_SAMPLE,
  normalizeResultStats,
  percentileBasisLabel,
  resultStatsPath,
} from '../../shared/resultStats.js'

export {
  EMPTY_NOTE,
  FIT_DISCLAIMER,
  FIT_REFERENCE_NOTE,
  FIT_TIERS,
  RESULT_STATS_MIN_SAMPLE,
  REVIEW_CONTENT_MAX,
  REVIEW_DEFAULT_LIMIT,
  buildGroupTrailMetrics,
  buildTrailGroupBars,
  climbDensity,
  estimateCutoffTime,
  evaluateRaceFit,
  fitAvailability,
  fitSortKey,
  formatAverage,
  formatReviewDate,
  groupDistanceKm,
  normalizeResultStats,
  normalizeReviewList,
  percentileBasisLabel,
  resultStatsPath,
  reviewsPath,
  summarizeRaceFit,
  validateReviewInput,
}

// ---------- 接口路径（request() 自动加 /api/v1/ 前缀，均使用相对路径） ----------

export const FIT_PROFILE_PATH = 'profile'
export const FIT_RESULTS_PATH = 'results'

export function fitResultsPath(raceId) {
  const id = String(raceId ?? '').trim()
  return id ? `${FIT_RESULTS_PATH}?${new URLSearchParams({ raceId: id })}` : FIT_RESULTS_PATH
}

export function raceReviewSavePath(raceId) {
  return `races/${encodeURIComponent(String(raceId ?? ''))}/review`
}

// ---------- 适配度（详情与列表共用，口径与 PC CapabilityFitPanel / RaceList 一致） ----------

export const FIT_LOGIN_MESSAGE = fitAvailability({ loggedIn: false }).message
export const FIT_LOADING_TEXT = '正在读取你的成绩并计算参考适配…'
export const FIT_SORTED_TEXT = '已按你的水平排序：推荐 → 可挑战 → 进阶。'
export const FIT_DEGRADE_FALLBACK = '成绩记录加载失败，已按现有资料计算。'
export const FIT_CARD_EMPTY_TEXT = '填写 ITRA 或记录完赛成绩后，可查看参考适配。'
export const FIT_NO_TIER_TEXT = '数据不足，暂未给出参考适配'
export const FIT_EMPTY_LINKS = {
  profile: '去个人中心填写 ITRA',
  myRaces: '去我的赛事记录成绩',
}
export const FIT_TOGGLE_LABEL = '按我的水平'
export const FIT_TOGGLE_TITLE = '仅登录跑者可用：用本人资料与成绩在浏览器内估算参考适配'
export const FIT_OFFICIAL_REQUIREMENT_NOTE = '以上为官方原文展示，是否满足报名资格请以主办方公告为准。'
export const FIT_INSUFFICIENT_NOTE = '样本不足，结果仅供参考。'

export function selectFitGroup(race, groupName = '') {
  const name = String(groupName ?? '').trim()
  if (!name) return null
  const groups = Array.isArray(race?.groups) ? race.groups : []
  return groups.find((item) => String(item?.name ?? '').trim() === name) || null
}

// 与 PC RaceDetail 传参一致：已选组别里第一个仍在赛事官方组别中的名称；否则空串由 shared 选默认组别。
export function selectedOfficialGroupName(race, selectedGroups = []) {
  const names = [...new Set(
    (Array.isArray(race?.groups) ? race.groups : [])
      .map((group) => String(group?.name ?? '').trim())
      .filter(Boolean),
  )]
  const selected = Array.isArray(selectedGroups) ? selectedGroups : []
  return names.find((name) => selected.includes(name)) || ''
}

export function raceFitFor({ race, groupName = '', profile = null, results = [], loggedIn = true } = {}) {
  const group = selectFitGroup(race, groupName)
  return summarizeRaceFit({ race, group, profile, results, loggedIn })
}

export function fitListState({ enabled = false, loading = false, error = '', availability = null } = {}) {
  if (!enabled) return 'off'
  if (loading) return 'loading'
  if (error) return 'error'
  return availability?.state || 'empty'
}

export function fitErrorNotice({ resultsError = '', profileError = '' } = {}) {
  if (resultsError) return `成绩记录加载失败：${resultsError} 已按现有资料计算。`
  if (profileError) return `个人资料加载失败：${profileError} 已按现有资料计算。`
  return FIT_DEGRADE_FALLBACK
}

export function fitStatusMessage(state, { errorNotice = '', availability = null } = {}) {
  if (state === 'loading') return FIT_LOADING_TEXT
  if (state === 'error') return errorNotice || FIT_DEGRADE_FALLBACK
  if (state === 'ready') return `${FIT_SORTED_TEXT}${FIT_DISCLAIMER}${FIT_REFERENCE_NOTE}`
  return availability?.message || ''
}

export function buildFitMap(races, { profile = null, results = [] } = {}) {
  const map = new Map()
  for (const race of Array.isArray(races) ? races : []) {
    map.set(race.id, summarizeRaceFit({ race, profile, results, loggedIn: true }))
  }
  return map
}

// 稳定排序：按 fitSortKey（推荐 → 可挑战 → 进阶 → 无结论），同分保持原顺序。
export function applyFitOrder(races, fitByRace) {
  const list = Array.isArray(races) ? races : []
  if (!fitByRace) return list
  return list
    .map((race, index) => ({ race, index, key: fitSortKey(fitByRace.get(race.id)) }))
    .sort((a, b) => (a.key - b.key) || (a.index - b.index))
    .map((entry) => entry.race)
}

export function fitBadgeLabel(result) {
  if (!result || result.status !== 'ok' || !result.tier || result.tier.key === 'none') return ''
  return `参考适配 · ${result.tier.label}`
}

export function fitTone(result) {
  if (!result || result.status !== 'ok' || !result.tier || result.tier.key === 'none') return 's'
  return result.tier.tone || 's'
}

export function fitReasonList(result) {
  if (!result) return []
  if (Array.isArray(result.shortReasons) && result.shortReasons.length) return result.shortReasons
  return (Array.isArray(result.reasons) ? result.reasons : []).slice(0, 3).map((item) => item.text).filter(Boolean)
}

// ---------- 越野组别指标（shared/trailProfile.js 的展示格式化，与 PC TrailMetrics 一致） ----------

export const TRAIL_EMPTY_NOTE = '起跑时间或关门时长无法解析时不估算，原样显示并标「待公布」。'
export const TRAIL_NO_PROFILE_NOTE = EMPTY_NOTE
export const TRAIL_FOOTNOTE = '关门时刻按 Asia/Shanghai 推算，仅供参考，以主办方最新公告为准。'
export const TRAIL_BARS_TITLE = '多组别横向对比'

export function trailGainLossText(metrics) {
  const parts = []
  if (metrics?.elevationGainM !== null && metrics?.elevationGainM !== undefined) parts.push(`+${metrics.elevationGainM}`)
  if (metrics?.elevationLossM !== null && metrics?.elevationLossM !== undefined) parts.push(`-${metrics.elevationLossM}`)
  return parts.length ? `${parts.join(' / ')} m` : '待公布'
}

export function trailCutoffCellText(metrics) {
  if (metrics?.cutoffAvailable) return metrics.cutoffText
  if (!metrics?.cutoffText || metrics.cutoffText === '待公布') return '待公布'
  return `${metrics.cutoffText}（待公布）`
}

export function trailCutoffMomentText(metrics) {
  if (metrics?.cutoffEstimate) {
    const days = metrics.cutoffEstimate.daysLater
    const suffix = days > 1 ? `（+${days} 天）` : metrics.cutoffCrossDay ? '（次日）' : ''
    return `${metrics.cutoffEstimateText}${suffix}`
  }
  if (!metrics?.cutoffAvailable) return '关门时长待公布'
  return metrics?.startParsed ? '待公布' : '起跑时间待公布'
}

export function trailEstimateNote(metrics) {
  if (metrics?.cutoffEstimate) {
    return `按起跑 ${metrics.startText} + 关门 ${metrics.cutoffText} 推算（Asia/Shanghai）。`
  }
  return TRAIL_EMPTY_NOTE
}

export function trailGroupRows(race) {
  const groups = Array.isArray(race?.groups) ? race.groups : []
  return groups.map((group, index) => {
    const metrics = buildGroupTrailMetrics(race, group)
    return {
      key: String(group?.code || group?.name || index),
      name: metrics.groupName || String(group?.name || '').trim() || '未命名组别',
      metrics,
      gainLossText: trailGainLossText(metrics),
      densityText: metrics.climbDensity === null ? '待公布' : `${metrics.climbDensity} m/km`,
      cutoffText: trailCutoffCellText(metrics),
      cutoffMomentText: trailCutoffMomentText(metrics),
      note: trailEstimateNote(metrics),
    }
  })
}

export function trailBarRows(race) {
  return buildTrailGroupBars(race)
    .filter((row) => row.groupName)
    .map((row) => ({
      ...row,
      gainLossText: trailGainLossText(row),
      densityText: row.climbDensity === null ? '待公布' : `${row.climbDensity} m/km`,
      cutoffText: trailCutoffCellText(row),
      cutoffMomentText: trailCutoffMomentText(row),
    }))
}

// ---------- 跑者评分（shared/reviews.js 的展示与校验） ----------

export const REVIEWS_LEAD = '站内跑者完赛后提交的评分与心得（先发后审），与「推荐星级」（编辑推荐）无关。'
export const REVIEWS_LOADING_TEXT = '正在加载跑者评分…'
export const REVIEWS_LOAD_ERROR = '跑者评分加载失败'
export const REVIEWS_EMPTY_TEXT = '暂无跑者评分'
export const REVIEWS_MORE_ERROR = '加载更多评价失败，请稍后重试。'
export const REVIEWS_MORE_LABEL = '加载更多评价'
export const REVIEWS_HAS_FINISHED_HINT = '在该赛事有完赛成绩后可评价。'
export const REVIEWS_CHECKING_FINISHED_TEXT = '正在检查完赛记录…'
export const REVIEW_SAVE_ERROR = '保存失败，请稍后重试。'
export const REVIEW_DELETE_ERROR = '删除失败，请稍后重试。'
export const REVIEW_SAVED_NOTICE = '完赛心得已保存。'
export const REVIEW_DELETED_NOTICE = '完赛心得已删除。'
export const REVIEW_DELETE_TITLE = '删除这条完赛心得？'
export const REVIEW_DELETE_DESC = '删除后你在该赛事的跑者评分与心得将不再公开，需要时可以重新发布。'
export const REVIEW_PLACEHOLDER = '写下这场的感受：赛道、补给、氛围……（最多 1000 字）'
export const REVIEW_HIDDEN_LABEL = '已隐藏，仅本人可见'
export const REVIEWS_PAGE_SIZE = 10

export function hasFinishedForRace(results) {
  return (Array.isArray(results) ? results : []).some((record) => record?.status === 'finished')
}

export function reviewMoreOffset(data) {
  const offset = Number(data?.offset) || 0
  const count = Array.isArray(data?.reviews) ? data.reviews.length : 0
  return offset + count
}

export function reviewFormError({ rating, content }) {
  const errors = validateReviewInput({ rating, content })
  return { errors, message: errors.rating || errors.content || '' }
}

export function reviewStarsText(rating) {
  const value = clampRating(rating)
  return '★'.repeat(value) + '☆'.repeat(5 - value)
}

export function reviewDistributionRows(distribution = {}) {
  const keys = ['5', '4', '3', '2', '1']
  const max = Math.max(1, ...keys.map((key) => Number(distribution?.[key]) || 0))
  return keys.map((key) => {
    const count = Number(distribution?.[key]) || 0
    return { key, count, width: Math.round((count / max) * 100) }
  })
}

export function errorText(error, fallback) {
  if (typeof error?.message === 'string' && error.message.trim()) return error.message.trim()
  return fallback
}
