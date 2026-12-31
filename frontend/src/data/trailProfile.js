// 越野组别数据：累计爬升/下降、爬升密度、关门时长与上海时区预计关门时刻，以及个人 GPX 海拔剖面构造。
// 纯函数，无 DOM 依赖；缺少官方赛道剖面 / 关门点数据时不臆造。
import { parseOfficialElevation, parseOfficialDistanceKm } from './raceOfficialStats.js'
import { groupDistance } from '../pages/race-detail-utils.mjs'
import {
  SHANGHAI_TZID,
  addHours,
  formatShanghaiDateTime,
  parseCutoffHours,
  parseDateTime,
  parseStartTime,
} from './raceTime.js'

export const EMPTY_NOTE = '仅提供累计爬升与关门时长，暂无赛道剖面/关门点数据'

function toNumber(value) {
  const text = String(value ?? '').trim()
  if (!text) return null
  const number = Number(text)
  return Number.isFinite(number) ? number : null
}

export function elevationGainLoss(value) {
  const { gain, loss } = parseOfficialElevation(value)
  return {
    gain: toNumber(gain),
    loss: toNumber(loss),
  }
}

// 距离（公里）：优先实际距离，回退标称距离，再回退赛事级；只取第一个数字，避免把「42 / 33」当成一个数。
export function groupDistanceKm(race, group) {
  const text = groupDistance(group, race?.distance)
  const parsed = parseOfficialDistanceKm(text)
  const first = parsed ? String(parsed).split(' / ')[0] : ''
  const value = toNumber(first)
  return value !== null && value > 0 ? value : null
}

export function climbDensity(gainM, distanceKm) {
  if (gainM === null || gainM === undefined || distanceKm === null || distanceKm === undefined) return null
  const gain = Number(gainM)
  const distance = Number(distanceKm)
  if (!Number.isFinite(gain) || !Number.isFinite(distance) || distance <= 0) return null
  return Math.round((gain / distance) * 10) / 10
}

// 起跑时间：解析多种写法（HH:MM 用赛事日期补齐）；返回展示文案与上海时区毫秒。
export function resolveStart(startTime, raceDate) {
  const parsed = parseStartTime(startTime, raceDate)
  const raw = String(startTime ?? '').trim()
  if (!parsed) {
    return {
      raw,
      text: raw || '待公布',
      date: '',
      time: '',
      ms: null,
      parsed: false,
    }
  }
  return {
    raw,
    text: `${parsed.date} ${parsed.time}`,
    date: parsed.date,
    time: parsed.time,
    ms: parsed.ms,
    parsed: true,
  }
}

export function resolveCutoff(cutoff) {
  const raw = String(cutoff ?? '').trim()
  const hours = parseCutoffHours(raw)
  return {
    raw,
    text: raw || '待公布',
    hours,
    available: hours !== null,
  }
}

// 预计关门时刻 = 起跑时刻 + 关门时长（Asia/Shanghai）。不可解析时不估算。
export function estimateCutoffTime(startAtMs, cutoffMinutesOrHours, unit = 'hours') {
  if (!Number.isFinite(startAtMs) || startAtMs <= 0) return null
  if (!Number.isFinite(cutoffMinutesOrHours) || cutoffMinutesOrHours <= 0) return null
  const hours = unit === 'minutes' ? cutoffMinutesOrHours / 60 : cutoffMinutesOrHours
  const cutoffMs = addHours(startAtMs, hours)
  if (!Number.isFinite(cutoffMs)) return null
  const startText = formatShanghaiDateTime(startAtMs)
  const cutoffText = formatShanghaiDateTime(cutoffMs)
  const startDate = startText.slice(0, 10)
  const cutoffDate = cutoffText.slice(0, 10)
  return {
    startAtMs,
    cutoffAtMs: cutoffMs,
    startText,
    cutoffText,
    text: cutoffText,
    crossDay: cutoffDate !== startDate,
    daysLater: Math.max(0, Math.round((Date.parse(`${cutoffDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86400000)),
  }
}

// 单个组别的越野剖面指标。
export function buildGroupTrailMetrics(race, group) {
  const distanceKm = groupDistanceKm(race, group)
  const elevationText = String(group?.elevation || race?.elevation || '').trim()
  const { gain, loss } = elevationGainLoss(elevationText)
  const density = climbDensity(gain, distanceKm)
  const start = resolveStart(group?.startTime, race?.date)
  const cutoff = resolveCutoff(group?.cutoff)
  const cutoffEstimate = cutoff.available && start.ms !== null
    ? estimateCutoffTime(start.ms, cutoff.hours, 'hours')
    : null
  return {
    groupName: String(group?.name || '').trim(),
    distanceKm,
    elevationText,
    elevationGainM: gain,
    elevationLossM: loss,
    climbDensity: density,
    startText: start.text,
    startParsed: start.parsed,
    cutoffText: cutoff.text,
    cutoffHours: cutoff.hours,
    cutoffAvailable: cutoff.available,
    cutoffEstimate,
    cutoffEstimateText: cutoffEstimate ? cutoffEstimate.text : '',
    cutoffCrossDay: Boolean(cutoffEstimate?.crossDay),
    hasOfficialProfile: false,
    profileNote: EMPTY_NOTE,
  }
}

// 多组别横向对比条：只比较可解析的数值，无法解析的组别标记为空以便界面显示「待公布」。
export function buildTrailGroupBars(race) {
  const groups = Array.isArray(race?.groups) ? race.groups : []
  const rows = groups.map((group) => buildGroupTrailMetrics(race, group))
  const maxDensity = Math.max(0, ...rows.map((row) => (Number.isFinite(row.climbDensity) ? row.climbDensity : 0)))
  const maxCutoff = Math.max(0, ...rows.map((row) => (Number.isFinite(row.cutoffHours) ? row.cutoffHours : 0)))
  return rows.map((row) => ({
    ...row,
    densityPercent: maxDensity > 0 && Number.isFinite(row.climbDensity) ? Math.round((row.climbDensity / maxDensity) * 100) : null,
    cutoffPercent: maxCutoff > 0 && Number.isFinite(row.cutoffHours) ? Math.round((row.cutoffHours / maxCutoff) * 100) : null,
  }))
}

// GPX 点列 → 累计水平距离（公里），供剖面横轴使用。
function haversineKm(a, b) {
  const toRad = (deg) => (deg * Math.PI) / 180
  const R = 6371
  const dLat = toRad(b.lat - a.lat)
  const dLon = toRad(b.lon - a.lon)
  const lat1 = toRad(a.lat)
  const lat2 = toRad(b.lat)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

export const MIN_ELEVATION_POINTS = 2

// 从 GPX 解析出的点构造个人轨迹海拔剖面。
// 没有 <ele> 或有效海拔点不足 MIN_ELEVATION_POINTS 时返回空剖面与原因，不画假曲线。
export function buildElevationProfile(points, { maxPoints = 240, tableRows = 8 } = {}) {
  const list = Array.isArray(points) ? points : []
  const empty = (reason) => ({
    available: false,
    reason,
    samples: [],
    rows: [],
    totalKm: 0,
    minEle: null,
    maxEle: null,
    gainM: null,
    lossM: null,
    totalPoints: list.length,
    elevationPoints: 0,
  })
  if (list.length < MIN_ELEVATION_POINTS) return empty('no_points')
  let cumulative = 0
  const raw = []
  let previous = null
  for (let index = 0; index < list.length; index += 1) {
    const point = list[index]
    if (!point || !Number.isFinite(point.lat) || !Number.isFinite(point.lon)) continue
    if (previous) cumulative += haversineKm(previous, point)
    previous = point
    if (Number.isFinite(point.ele)) raw.push({ km: Math.round(cumulative * 1000) / 1000, ele: point.ele, index })
  }
  if (raw.length < MIN_ELEVATION_POINTS) return empty('no_elevation')
  const totalKm = raw[raw.length - 1].km
  if (!(totalKm > 0)) return empty('no_distance')

  // 抽稀：按固定步长取点并保留末点，保证表格/曲线点数可控。
  const step = Math.max(1, Math.ceil(raw.length / Math.max(2, maxPoints)))
  const samples = []
  for (let index = 0; index < raw.length; index += step) samples.push(raw[index])
  if (samples[samples.length - 1] !== raw[raw.length - 1]) samples.push(raw[raw.length - 1])

  let minEle = Infinity
  let maxEle = -Infinity
  let gainM = 0
  let lossM = 0
  for (let index = 0; index < raw.length; index += 1) {
    const ele = raw[index].ele
    if (ele < minEle) minEle = ele
    if (ele > maxEle) maxEle = ele
    if (index > 0) {
      const delta = ele - raw[index - 1].ele
      if (delta > 0) gainM += delta
      else lossM += -delta
    }
  }

  // 表格抽样：均匀取 tableRows 个点（含起点与终点）。
  const rowCount = Math.max(2, Math.min(tableRows, samples.length))
  const rows = []
  for (let i = 0; i < rowCount; i += 1) {
    const at = rowCount === 1 ? 0 : Math.round((i * (samples.length - 1)) / (rowCount - 1))
    const sample = samples[at]
    if (!sample || rows.some((row) => row.km === sample.km && row.ele === sample.ele)) continue
    rows.push({
      km: sample.km,
      ele: sample.ele,
      label: `${sample.km.toFixed(1)} km`,
      elevationLabel: `${Math.round(sample.ele)} m`,
    })
  }

  return {
    available: true,
    reason: '',
    samples,
    rows,
    totalKm,
    minEle,
    maxEle,
    gainM: Math.round(gainM),
    lossM: Math.round(lossM),
    totalPoints: list.length,
    elevationPoints: raw.length,
  }
}

export default {
  buildGroupTrailMetrics,
  buildTrailGroupBars,
  buildElevationProfile,
  estimateCutoffTime,
  climbDensity,
  elevationGainLoss,
  groupDistanceKm,
  resolveStart,
  resolveCutoff,
  SHANGHAI_TZID,
  EMPTY_NOTE,
}
