// 适配度匹配（按我的水平）：确定性、可解释、非认证，全部在浏览器内用本人自填资料与本人成绩计算。
// 不给百分比、不写「一定适合」、不做报名资格判断；qualifying/description 只展示原文。
import { parseCutoffHours, parseDateTime } from './raceTime.js'
import { elevationGainLoss, groupDistanceKm } from './trailProfile.js'
import { groupItraPoints } from './raceDetailUtils.js'

export const FIT_DISCLAIMER = '自填 ITRA 与历史成绩仅在浏览器计算，仅供参考，不构成报名资格判断。'
export const FIT_REFERENCE_NOTE = '推算与建议仅供参考，以主办方最新公告为准。'

export const FIT_TIERS = {
  recommended: { key: 'recommended', label: '推荐', tone: 'g', rank: 0 },
  challenge: { key: 'challenge', label: '可挑战', tone: 'a', rank: 1 },
  advanced: { key: 'advanced', label: '进阶', tone: 'r', rank: 2 },
  none: { key: 'none', label: '暂无结论', tone: 's', rank: 3 },
}

// 分档边界（确定性）：score >= 2 → 推荐；score <= -2 → 进阶；其余 → 可挑战。
export const TIER_THRESHOLDS = { recommended: 2, advanced: -2 }
// 维度判定边界（比值 argv = 组别需求 / 个人历史能力）。
export const RATIO_THRESHOLDS = { comfortable: 0.85, near: 1.05 }
// 关门比较：个人同类净成绩 / 组别关门时长。
export const CUTOFF_THRESHOLDS = { comfortable: 0.75, near: 0.95 }
// 自填 ITRA 高/低分段（自报能力修正，仅作小幅加减）。
export const ITRA_THRESHOLDS = { high: 650, low: 400 }

const TYPE_LABELS = { trail: '越野', marathon: '马拉松' }

function num(value) {
  if (value === null || value === undefined) return null
  const text = String(value).trim()
  if (!text) return null
  const parsed = Number(text)
  return Number.isFinite(parsed) ? parsed : null
}

export function parseResultTimeSeconds(value) {
  const match = /^(\d{1,2}):([0-5]\d):([0-5]\d)$/.exec(String(value ?? '').trim())
  if (!match) return null
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3])
}

export function formatSeconds(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return ''
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const secs = Math.floor(seconds % 60)
  const pad = (v) => String(v).padStart(2, '0')
  return `${pad(hours)}:${pad(minutes)}:${pad(secs)}`
}

// 只计入 finished 的成绩；非 finished 返回单独计数用于提示。
export function normalizeHistory(results) {
  const list = Array.isArray(results) ? results : []
  const finished = []
  let ignored = 0
  for (const record of list) {
    if (!record || typeof record !== 'object') continue
    if (record.status !== 'finished') {
      ignored += 1
      continue
    }
    const type = record.raceType === 'trail' || record.raceType === 'marathon' ? record.raceType : ''
    const netSeconds = parseResultTimeSeconds(record.netTime ?? record.finishTime)
    const distanceKm = num(record.netDistanceKm)
    const gainM = num(record.elevationGainM)
    finished.push({
      id: record.id ?? '',
      raceId: record.raceId ?? '',
      raceName: record.raceName ?? '',
      type,
      eventDate: record.eventDate ?? '',
      groupName: record.groupName ?? '',
      netSeconds,
      distanceKm: distanceKm !== null && distanceKm > 0 ? distanceKm : null,
      gainM: gainM !== null && gainM > 0 ? gainM : null,
    })
  }
  return { finished, ignored }
}

export function profileItra(profile) {
  const index = num(profile?.itraIndex)
  const performance = num(profile?.itraPerformanceScore)
  return {
    index: index !== null && index > 0 ? index : null,
    performance: performance !== null && performance > 0 ? performance : null,
    hasAny: (index !== null && index > 0) || (performance !== null && performance > 0),
  }
}

export function hasFitInputs(profile, results) {
  const itra = profileItra(profile)
  const { finished } = normalizeHistory(results)
  return { hasItra: itra.hasAny, hasResults: finished.length > 0, itra, finished }
}

// 空态判定：未登录 / 无 ITRA 且无成绩 / 两者之一可用。
export function fitAvailability({ loggedIn = false, profile = null, results = [] } = {}) {
  if (!loggedIn) {
    return {
      state: 'login',
      message: '登录后可查看按你的水平给出的参考适配。',
      showProfileLink: false,
      showMyRacesLink: false,
    }
  }
  const inputs = hasFitInputs(profile, results)
  if (!inputs.hasItra && !inputs.hasResults) {
    return {
      state: 'empty',
      message: '还没有可用于计算适配度的资料：在我的赛事记录完赛成绩后可查看参考适配；填写 ITRA 指数或 ITRA 历史最高表现分可作补充。',
      showProfileLink: true,
      showMyRacesLink: true,
    }
  }
  // 只有自填 ITRA、没有完赛成绩时无法计算距离/爬升/关门等维度，因此不参与分档排序，
  // 不能标记为 ready（否则页面会宣称已按水平排序，实际所有赛事都无档位）。
  if (!inputs.hasResults) {
    return {
      state: 'limited',
      message: '仅有自填 ITRA 指数/历史最高表现分，缺少完赛成绩，暂无法分档与排序；记录完赛成绩后可查看参考适配。',
      showProfileLink: false,
      showMyRacesLink: true,
    }
  }
  return {
    state: 'ready',
    message: '',
    showProfileLink: false,
    showMyRacesLink: false,
  }
}

// 从已完赛记录汇总个人能力画像（确定性）。
export function buildCapability(profile, results) {
  const itra = profileItra(profile)
  const { finished, ignored } = normalizeHistory(results)
  let maxDistanceKm = null
  let maxGainM = null
  let longestRecord = null
  let highestGainRecord = null
  for (const record of finished) {
    if (record.distanceKm !== null && (maxDistanceKm === null || record.distanceKm > maxDistanceKm)) {
      maxDistanceKm = record.distanceKm
      longestRecord = record
    }
    if (record.gainM !== null && (maxGainM === null || record.gainM > maxGainM)) {
      maxGainM = record.gainM
      highestGainRecord = record
    }
  }
  return {
    itra,
    finished,
    finishedCount: finished.length,
    ignoredNonFinished: ignored,
    maxDistanceKm,
    maxGainM,
    longestRecord,
    highestGainRecord,
  }
}

function ratioBand(ratio, thresholds) {
  if (!Number.isFinite(ratio)) return 'unknown'
  if (ratio <= thresholds.comfortable) return 'comfortable'
  if (ratio <= thresholds.near) return 'near'
  return 'beyond'
}

function sameTypeResults(finished, type) {
  if (!type) return []
  return finished.filter((record) => record.type === type)
}

function findComparableCutoff(finished, type, groupKm) {
  const pool = sameTypeResults(finished, type).filter((record) => record.netSeconds !== null)
  if (!pool.length) return null
  // 只与距离接近的同类成绩比较：成绩自带距离时要求至少达到组别距离的 80%，避免 10km 成绩对比 100km 关门。
  const comparable = pool.filter((record) => {
    if (groupKm === null) return true
    if (record.distanceKm === null) return false
    return record.distanceKm >= groupKm * 0.8
  })
  if (!comparable.length) return null
  return comparable.reduce((best, record) => (record.netSeconds < best.netSeconds ? record : best))
}

function pickEvaluationGroup(race, group) {
  if (group) return group
  const groups = Array.isArray(race?.groups) ? race.groups : []
  if (!groups.length) return null
  // 未指定组别时，取距离最短（门槛最低）的组别作为卡片参考；无法解析距离时取第一组。
  let best = groups[0]
  let bestKm = groupDistanceKm(race, best) ?? Infinity
  for (const item of groups.slice(1)) {
    const km = groupDistanceKm(race, item) ?? Infinity
    if (km < bestKm) {
      best = item
      bestKm = km
    }
  }
  return best
}

function itraModifier(itra) {
  const values = [itra.index, itra.performance].filter((value) => value !== null)
  if (!values.length) return { delta: 0, band: 'unknown', text: '' }
  const top = Math.max(...values)
  const low = Math.min(...values)
  const parts = []
  if (itra.index !== null) parts.push(`ITRA 指数 ${itra.index}`)
  if (itra.performance !== null) parts.push(`ITRA 历史最高表现分 ${itra.performance}`)
  const label = parts.join(' / ')
  if (top >= ITRA_THRESHOLDS.high) return { delta: 1, band: 'high', text: `自填 ${label}，按较高分段作自报能力修正` }
  if (low <= ITRA_THRESHOLDS.low) return { delta: -1, band: 'low', text: `自填 ${label}，按入门分段作自报能力修正` }
  return { delta: 0, band: 'mid', text: `自填 ${label}，按中等分段作自报能力修正` }
}

function pointsSignal(group) {
  const text = String(groupItraPoints(group) ?? '').trim()
  const points = num(text)
  if (points === null || points <= 0) return { points: null, delta: 0 }
  if (points >= 3) return { points, delta: -1 }
  if (points === 2) return { points, delta: 0 }
  return { points, delta: 1 }
}

function tierForScore(score) {
  if (score >= TIER_THRESHOLDS.recommended) return FIT_TIERS.recommended
  if (score <= TIER_THRESHOLDS.advanced) return FIT_TIERS.advanced
  return FIT_TIERS.challenge
}

// 评估单个组别/赛事的适配度。
export function evaluateRaceFit({ race, group = null, profile = null, results = [], loggedIn = true } = {}) {
  const availability = fitAvailability({ loggedIn, profile, results })
  if (availability.state !== 'ready') {
    return {
      status: availability.state,
      message: availability.message,
      tier: FIT_TIERS.none,
      score: 0,
      reasons: [],
      factors: [],
      skipped: [],
      insufficient: false,
      availability,
      disclaimer: FIT_DISCLAIMER,
      referenceNote: FIT_REFERENCE_NOTE,
      requirement: null,
    }
  }
  const capability = buildCapability(profile, results)
  const { finished, itra, maxDistanceKm, maxGainM, finishedCount, ignoredNonFinished } = capability
  const evaluationGroup = pickEvaluationGroup(race, group)
  const groupName = String(evaluationGroup?.name ?? '').trim()
  const raceType = race?.type === 'trail' || race?.type === 'marathon' ? race.type : ''
  const typeLabel = TYPE_LABELS[raceType] || ''
  const groupKm = evaluationGroup ? groupDistanceKm(race, evaluationGroup) : groupDistanceKm(race, null)
  const groupGainM = elevationGainLoss(evaluationGroup?.elevation || race?.elevation || '').gain
  const cutoffHours = parseCutoffHours(evaluationGroup?.cutoff)
  const requ = {
    qualifying: String(evaluationGroup?.qualifying || race?.qualifying || '').trim(),
    description: String(evaluationGroup?.description || race?.description || '').trim(),
  }

  const factors = []
  const skipped = []
  let score = 0
  const reasons = []

  // 1. 类型匹配
  const typeHistory = sameTypeResults(finished, raceType)
  if (!raceType || !finishedCount) {
    skipped.push({ dimension: 'type', label: '类型匹配', reason: !raceType ? '赛事类型未知' : '暂无已完赛记录' })
  } else if (typeHistory.length) {
    score += 1
    reasons.push({ dimension: 'type', tone: 'good', text: `已有${typeLabel}完赛记录，类型匹配` })
    factors.push({ dimension: 'type', state: 'ok', band: 'match', text: `已有 ${typeHistory.length} 条${typeLabel}完赛记录` })
  } else {
    score -= 1
    reasons.push({ dimension: 'type', tone: 'warn', text: `尚无${typeLabel}完赛记录` })
    factors.push({ dimension: 'type', state: 'ok', band: 'new', text: `尚无${typeLabel}完赛记录，其他类型成绩仅作参考` })
  }

  // 2. 距离
  if (groupKm !== null && maxDistanceKm !== null) {
    const ratio = groupKm / maxDistanceKm
    const band = ratioBand(ratio, RATIO_THRESHOLDS)
    if (band === 'comfortable') {
      score += 1
      reasons.push({ dimension: 'distance', tone: 'good', text: `组别距离 ${groupKm} km，低于你已完成最长 ${maxDistanceKm} km` })
    } else if (band === 'near') {
      reasons.push({ dimension: 'distance', tone: 'info', text: `距离接近你已完成最长 ${maxDistanceKm} km` })
    } else {
      score -= 2
      reasons.push({ dimension: 'distance', tone: 'warn', text: `距离 ${groupKm} km，高于你已完成最长 ${maxDistanceKm} km` })
    }
    factors.push({ dimension: 'distance', state: 'ok', band, text: `组别 ${groupKm} km / 历史最长 ${maxDistanceKm} km` })
  } else {
    skipped.push({
      dimension: 'distance',
      label: '距离',
      reason: groupKm === null ? '组别距离无法解析' : '暂无带距离的完赛记录',
    })
    factors.push({ dimension: 'distance', state: 'skipped', band: 'unknown', text: groupKm === null ? '组别距离无法解析，已跳过' : '暂无带距离的完赛记录，已跳过' })
  }

  // 3. 累计爬升
  if (groupGainM !== null && groupGainM > 0 && maxGainM !== null) {
    const ratio = groupGainM / maxGainM
    const band = ratioBand(ratio, RATIO_THRESHOLDS)
    if (band === 'comfortable') {
      score += 1
      reasons.push({ dimension: 'elevation', tone: 'good', text: `组别累计爬升 ${groupGainM} m，低于你历史最高 ${maxGainM} m` })
    } else if (band === 'near') {
      reasons.push({ dimension: 'elevation', tone: 'info', text: `累计爬升接近你历史最高 ${maxGainM} m` })
    } else {
      score -= 2
      reasons.push({ dimension: 'elevation', tone: 'warn', text: `爬升高于你历史最高 ${maxGainM} m` })
    }
    factors.push({ dimension: 'elevation', state: 'ok', band, text: `组别 ${groupGainM} m / 历史最高 ${maxGainM} m` })
  } else {
    skipped.push({
      dimension: 'elevation',
      label: '累计爬升',
      reason: groupGainM === null || groupGainM <= 0 ? '组别爬升无法解析' : '暂无带爬升的完赛记录',
    })
    factors.push({ dimension: 'elevation', state: 'skipped', band: 'unknown', text: groupGainM === null || groupGainM <= 0 ? '组别爬升无法解析，已跳过' : '暂无带爬升的完赛记录，已跳过' })
  }

  // 4. 关门：只与同类且距离接近的完赛净成绩比较
  if (cutoffHours !== null) {
    const comparable = findComparableCutoff(finished, raceType, groupKm)
    if (comparable) {
      const ratio = comparable.netSeconds / 3600 / cutoffHours
      const band = ratioBand(ratio, CUTOFF_THRESHOLDS)
      const timeText = formatSeconds(comparable.netSeconds)
      const cutoffText = String(evaluationGroup?.cutoff || `${cutoffHours} 小时`).trim()
      if (band === 'comfortable') {
        score += 1
        reasons.push({ dimension: 'cutoff', tone: 'good', text: `同类完赛净成绩 ${timeText}，早于关门时长 ${cutoffText}，余量较充足` })
      } else if (band === 'near') {
        reasons.push({ dimension: 'cutoff', tone: 'info', text: `同类完赛净成绩 ${timeText}，接近关门时长 ${cutoffText}` })
      } else if (comparable.netSeconds >= cutoffHours * 3600) {
        score -= 2
        reasons.push({ dimension: 'cutoff', tone: 'warn', text: `同类最快完赛净成绩 ${timeText} 晚于关门时长 ${cutoffText}` })
      } else {
        score -= 1
        reasons.push({ dimension: 'cutoff', tone: 'warn', text: `同类完赛净成绩 ${timeText} 接近关门时长 ${cutoffText}，余量很小` })
      }
      factors.push({ dimension: 'cutoff', state: 'ok', band, text: `同类净成绩 ${timeText} / 关门 ${cutoffText}` })
    } else {
      const reason = raceType && sameTypeResults(finished, raceType).some((record) => record.netSeconds !== null)
        ? '同类成绩距离与组别差距较大，暂不比较关门'
        : '暂无同类完赛净成绩，已跳过关门比较'
      skipped.push({ dimension: 'cutoff', label: '关门', reason })
      factors.push({ dimension: 'cutoff', state: 'skipped', band: 'unknown', text: `${reason}，已跳过` })
    }
  } else {
    skipped.push({ dimension: 'cutoff', label: '关门', reason: '关门时长无法解析' })
    factors.push({ dimension: 'cutoff', state: 'skipped', band: 'unknown', text: '关门时长无法解析，已跳过' })
  }

  // 5. 自填 ITRA 作为自报能力修正
  const itraSignal = itraModifier(itra)
  let dataScore = score
  if (itraSignal.band !== 'unknown') {
    score += itraSignal.delta
    reasons.push({
      dimension: 'itra',
      tone: itraSignal.delta > 0 ? 'good' : itraSignal.delta < 0 ? 'warn' : 'info',
      text: itraSignal.text,
    })
  }
  factors.push({
    dimension: 'itra',
    state: itraSignal.band === 'unknown' ? 'skipped' : 'ok',
    band: itraSignal.band,
    text: itraSignal.band === 'unknown' ? '未填写 ITRA 指数或 ITRA 历史最高表现分' : itraSignal.text,
  })

  // 6. 组别 ITRA 积分：作为难度信号；尚无距离/爬升数据时用于辅助分档，并明确标注。
  const points = pointsSignal(evaluationGroup)
  const hasDemandSignal = factors.some((factor) => (factor.dimension === 'distance' || factor.dimension === 'elevation') && factor.state === 'ok')
  if (points.points !== null) {
    if (!hasDemandSignal) score += points.delta
    factors.push({
      dimension: 'itraPoints',
      state: 'ok',
      band: points.points >= 3 ? 'hard' : points.points === 2 ? 'mid' : 'easy',
      text: `组别 ITRA 积分 ${points.points} 分，作为难度参考`,
    })
    if (!hasDemandSignal) {
      reasons.push({
        dimension: 'itraPoints',
        tone: points.delta > 0 ? 'good' : points.delta < 0 ? 'warn' : 'info',
        text: `组别 ITRA 积分 ${points.points} 分，组别难度参考`,
      })
    }
  } else {
    factors.push({ dimension: 'itraPoints', state: 'skipped', band: 'unknown', text: '组别未公布 ITRA 积分' })
  }

  const evaluatedDemand = factors.filter((factor) => ['distance', 'elevation', 'cutoff', 'type'].includes(factor.dimension) && factor.state === 'ok').length
  // 样本不足：已完赛记录少于 2 条，或缺少可用的能力维度（不足 2 个）。
  const insufficient = finishedCount < 2 || evaluatedDemand < 2

  // 至少需要 2 个可评估的赛事维度（类型/距离/爬升/关门）才给档；否则只展示依据与跳过说明，不伪造结论。
  const availableReasons = reasons.length > 0 && evaluatedDemand >= 2
  const tier = availableReasons ? tierForScore(score) : FIT_TIERS.none

  return {
    status: availableReasons ? 'ok' : 'no-data',
    message: availableReasons ? '' : '可解析的组别与个人数据不足，暂不给出适配结论。',
    tier,
    score,
    dataScore,
    reasons,
    factors,
    skipped,
    insufficient,
    finishedCount,
    ignoredNonFinished,
    groupName,
    groupKm,
    groupGainM,
    cutoffHours,
    availability,
    disclaimer: FIT_DISCLAIMER,
    referenceNote: FIT_REFERENCE_NOTE,
    requirement: requ.qualifying || requ.description ? requ : null,
  }
}

// 卡片摘要：标签 + 2–3 条依据；空态/无结论返回可展示文案。
export function summarizeRaceFit(options) {
  const result = evaluateRaceFit(options)
  const shortReasons = result.reasons.slice(0, 3).map((item) => item.text)
  return {
    ...result,
    shortReasons,
    hasTier: result.status === 'ok' && result.tier.key !== 'none',
    note: result.insufficient ? '样本不足，结果仅供参考。' : '',
  }
}

// 排序键：有档位按 推荐→可挑战→进阶，其次分数高者在前；无结论排最后。
export function fitSortKey(result) {
  if (!result || result.status !== 'ok' || result.tier.key === 'none') return 1000
  return result.tier.rank * 100 - result.score
}

// 批量评估并排序（用于「按我的水平」开关）。tie-break 保持原顺序（稳定排序）。
export function rankRacesByFit(races, { profile = null, results = [], loggedIn = true } = {}) {
  const list = Array.isArray(races) ? races : []
  const evaluated = list.map((race, index) => ({
    race,
    index,
    fit: summarizeRaceFit({ race, profile, results, loggedIn }),
  }))
  evaluated.sort((a, b) => {
    const diff = fitSortKey(a.fit) - fitSortKey(b.fit)
    return diff !== 0 ? diff : a.index - b.index
  })
  return evaluated
}

// 截止时间是否为可解析值（供展示用）。
export function deadlineParseable(value) {
  return Boolean(parseDateTime(value, ''))
}

export default {
  FIT_DISCLAIMER,
  FIT_REFERENCE_NOTE,
  FIT_TIERS,
  TIER_THRESHOLDS,
  RATIO_THRESHOLDS,
  CUTOFF_THRESHOLDS,
  ITRA_THRESHOLDS,
  fitAvailability,
  normalizeHistory,
  buildCapability,
  evaluateRaceFit,
  summarizeRaceFit,
  fitSortKey,
  rankRacesByFit,
}
