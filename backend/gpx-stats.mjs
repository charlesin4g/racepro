import { SaxesParser } from 'saxes'

const labels = { netDistanceKm: '净距离', elevationGainM: '净爬升', elevationLossM: '净下降' }
const messages = {
  no_track_points: '没有可统计的轨迹段', zero_distance: '轨迹距离为零或不足 0.01 公里',
  missing_elevation: '海拔数据不足', distance_out_of_range: '轨迹距离超出范围', elevation_out_of_range: '海拔变化超出范围',
}

// 轨迹统计与每公里分段共用的滤波参数（全部为 O(n) 固定窗口/单遍处理）：
// - positionWindow=3：位置 3 点三角加权移动平均 [1,2,1]/4，仅对完整窗口内的点生效，
//   首尾两点保持原值，避免端点偏移；用于压低横向 GPS 抖动导致的里程虚增，同时保持平滑
//   弯道走向。相比上一版 5 点 [1,2,3,2,1]/9：交替横向抖动仍被完全抵消（相邻异号项加权
//   相加为 0），但只需前后各 1 点，急弯/发夹弯被拉直而少算的里程减半（黄山样例 5 点平滑
//   约压缩 140 m，3 点约 70 m），更适配 1 Hz 高密度采样。
// - elevationWindow=5：海拔先做 5 点中值滤波剔除单点跳变，再做 5 点三角加权移动平均
//   [1,2,3,2,1]/9；同样只作用于完整窗口，线性爬升会被完整保留。连续有效海拔不足 5 点
//   或存在缺失海拔时不做平滑（缺失点保留 null）。
// - elevationHysteresisM=3：平滑后的海拔累计升降沿用既有 3 米迟滞阈值，低于 3 米的
//   净变化不计入爬升/下降，与新平滑一起抑制噪声累计。
// - duplicateGapM=0.25：丢弃与上一保留点距离不足 0.25 米的重复/近似静止点，避免静止漂移。
//   上一版为 1 米；黄山样例为 1 秒采样、平均点距仅约 1.06 米，1 米阈值会把大量正常行进
//   步点当作重复点删除（在 5 点平滑 + 3 米锚点下单独放宽这一项约 +0.06 km，与另两项
//   叠加时才释放被连续截断的弧段），0.25 米只过滤真正重复/极近的采样，原地抖动仍由
//   下面的 minStepM 拒绝。
// - minStepM=1：距离采用锚点累计——只有离上一锚点至少 1 米才累计位移并把该点设为新锚点，
//   过滤静止或极慢速 GPS 漂移（测试中的 40 点 ±0.4 米原地抖动仍为 0 里程）。上一版为 3 米，
//   与 1 米去重、5 点平滑在 1 Hz 采样上相互叠加，使黄山里程系统性偏低约 0.83 km
//   （原始折线 14.43 km→13.60 km）；单独放宽任一项约 +0.06–0.08 km，三项同时调整为
//   13.89 km，其中 1 米门槛与常见 1 Hz 步行采样间距同量级。
// - spikeMinLegM=50 / spikeDetourFactor=3 / spikeDetourSlackM=50：几何离群尖刺判定——
//   当前点相对前后保留点的两条边都超过 50 米，且绕行距离超过前后点直线距离的 3 倍再加
//   50 米（即单个采样点突然飞远再折返），则剔除该点；正常急弯/发夹弯的相邻点间距很小，
//   不会触发。
// - spikeMaxSpeedMps=20：有时间戳时，若前后两段隐含速度都超过 20 m/s（72 km/h，越野跑
//   不可能达到），或首尾端点相邻段速度超过该值且距离超过 50 米，视为离群尖刺剔除。
// - splitIntervalM=1000 / splitTailEpsilonM=0.05：每 1 公里切段；尾段不足 0.05 米视为
//   浮点误差，不生成尾段（总距离恰为整数公里时无尾段）。
// 黄山样例实测（13,585 点、1 Hz、原始折线约 14.43 km）：上一版参数得净距离 13.60 km /
// 净爬升 1584 m / 净下降 270 m；本版参数得 13.89 km / 1591 m / 278 m。Strava 参考为
// 13.95 km / 爬升 1692 m。以上只是基于实测的启发式近似与折中，不宣称与 Strava 官方算法一致。
export const GPX_FILTER = Object.freeze({
  positionWindow: 3,
  elevationWindow: 5,
  elevationHysteresisM: 3,
  duplicateGapM: 0.25,
  minStepM: 1,
  spikeMinLegM: 50,
  spikeDetourFactor: 3,
  spikeDetourSlackM: 50,
  spikeMaxSpeedMps: 20,
  splitIntervalM: 1000,
  splitTailEpsilonM: 0.05,
})

const EARTH_RADIUS_M = 6371008.8
const RADIANS = Math.PI / 180
const MAX_TRACK_DISTANCE_M = 1000000
const MAX_ELEVATION_CHANGE_M = 50000
// 三角权重（奇数宽度）：3 → [1,2,1]，5 → [1,2,3,2,1]；线性序列经加权后保持不变。
function triangularWeights(width) {
  const half = Math.floor(width / 2)
  return Array.from({ length: half * 2 + 1 }, (_, index) => half + 1 - Math.abs(index - half))
}
const WINDOW_WEIGHTS = triangularWeights(5)
const POSITION_WEIGHTS = triangularWeights(GPX_FILTER.positionWindow)

export function roundDistanceKm(meters) { return Math.round(meters / 10) / 100 }
export function roundElevation(meters) { return Math.round(meters) }
function roundOne(value) { return Math.round(value * 10) / 10 }

function distanceMeters(a, b) {
  const dlat = (b.lat - a.lat) * RADIANS
  const dlon = (b.lon - a.lon) * RADIANS
  const h = Math.sin(dlat / 2) ** 2 +
    Math.cos(a.lat * RADIANS) * Math.cos(b.lat * RADIANS) * Math.sin(dlon / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(Math.min(1, h)))
}

const ISO_TIME_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:?\d{2})?$/i

// 读取 GPX <time>：仅接受 ISO 8601 日期时间（无时区按 UTC 处理），无法解析返回 null。
export function parseGpxTime(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  const match = ISO_TIME_RE.exec(text)
  if (!match) return null
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number)
  if (year < 1970 || month < 1 || month > 12 || day < 1 || day > 31 ||
      hour > 23 || minute > 59 || second > 59) return null
  const calendar = new Date(Date.UTC(year, month - 1, day))
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 ||
      calendar.getUTCDate() !== day) return null
  const ms = Date.parse(match[8] ? text : text + 'Z')
  return Number.isFinite(ms) ? ms : null
}

// Reject the whole document on any invalid track coordinate; never silently bridge bad points.
export function parseGpx(xml) {
  const parser = new SaxesParser({ xmlns: true })
  const stack = []
  const segments = []
  let segment, point, elevationText, timeText, root = false
  const bad = () => Object.assign(new Error('轨迹文件内容不是有效的 GPX XML。'), { status: 422 })
  try {
    parser.on('doctype', () => { throw bad() })
    parser.on('opentag', tag => {
      const local = tag.local
      stack.push(local)
      if (stack.length === 1) { if (local !== 'gpx') throw bad(); root = true }
      const path = stack.join('/')
      if (path === 'gpx/trk/trkseg') { segment = []; segments.push(segment) }
      if (path === 'gpx/trk/trkseg/trkpt') {
        const attrs = Object.values(tag.attributes)
        const lat = attrs.find(a => a.name === 'lat')?.value
        const lon = attrs.find(a => a.name === 'lon')?.value
        if (lat == null || lon == null || !lat.trim() || !lon.trim() || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon)) || Number(lat) < -90 || Number(lat) > 90 || Number(lon) < -180 || Number(lon) > 180) throw bad()
        point = { lat: Number(lat), lon: Number(lon), ele: null, time: null }; segment.push(point)
      }
      if (path === 'gpx/trk/trkseg/trkpt/ele') elevationText = ''
      if (path === 'gpx/trk/trkseg/trkpt/time') timeText = ''
    })
    const text = value => {
      const path = stack.join('/')
      if (elevationText !== undefined && path === 'gpx/trk/trkseg/trkpt/ele') elevationText += value
      else if (timeText !== undefined && path === 'gpx/trk/trkseg/trkpt/time') timeText += value
    }
    parser.on('text', text); parser.on('cdata', text)
    parser.on('closetag', () => {
      const path = stack.join('/')
      if (path === 'gpx/trk/trkseg/trkpt/ele') {
        const value = elevationText.trim(); point.ele = value && Number.isFinite(Number(value)) ? Number(value) : null; elevationText = undefined
      }
      if (path === 'gpx/trk/trkseg/trkpt/time') {
        point.time = parseGpxTime(timeText); timeText = undefined
      }
      stack.pop()
    })
    parser.write(Buffer.isBuffer(xml) ? new TextDecoder('utf-8', { fatal: true }).decode(xml) : xml).close()
    if (!root) throw bad()
    return segments
  } catch { throw bad() }
}

function positiveDeltaSec(a, b) {
  if (!Number.isFinite(a.time) || !Number.isFinite(b.time)) return null
  const delta = (b.time - a.time) / 1000
  return delta > 0 ? delta : null
}

function isInteriorSpike(prev, point, next) {
  const dPrev = distanceMeters(prev, point)
  const dNext = distanceMeters(point, next)
  const dtPrev = positiveDeltaSec(prev, point)
  const dtNext = positiveDeltaSec(point, next)
  if (dtPrev !== null && dtNext !== null &&
      dPrev > GPX_FILTER.spikeMaxSpeedMps * dtPrev &&
      dNext > GPX_FILTER.spikeMaxSpeedMps * dtNext) return true
  const chord = distanceMeters(prev, next)
  return dPrev > GPX_FILTER.spikeMinLegM && dNext > GPX_FILTER.spikeMinLegM &&
    dPrev + dNext > GPX_FILTER.spikeDetourFactor * chord + GPX_FILTER.spikeDetourSlackM
}

function isEndpointSpeedSpike(a, b) {
  const dt = positiveDeltaSec(a, b)
  if (dt === null) return false
  const distance = distanceMeters(a, b)
  return distance > GPX_FILTER.spikeMinLegM && distance > GPX_FILTER.spikeMaxSpeedMps * dt
}

// 去重 + 离群尖刺剔除。保留顺序，不连接不同 trkseg。
function cleanSegment(points) {
  const deduped = []
  for (const point of points) {
    const last = deduped.at(-1)
    if (last && distanceMeters(last, point) < GPX_FILTER.duplicateGapM) continue
    deduped.push(point)
  }
  if (deduped.length < 3) return deduped
  let start = 0
  let end = deduped.length
  if (isEndpointSpeedSpike(deduped[0], deduped[1]) && !isEndpointSpeedSpike(deduped[1], deduped[2])) start = 1
  if (isEndpointSpeedSpike(deduped[end - 2], deduped[end - 1]) &&
      !isEndpointSpeedSpike(deduped[end - 3], deduped[end - 2])) end -= 1
  if (start >= end) return []
  const out = [deduped[start]]
  for (let i = start + 1; i < end - 1; i++) {
    const prev = out[out.length - 1]
    const point = deduped[i]
    const next = deduped[i + 1]
    if (isInteriorSpike(prev, point, next)) continue
    out.push(point)
  }
  out.push(deduped[end - 1])
  return out
}

function smoothPositions(points) {
  const count = points.length
  const smoothed = points.map(point => ({ lat: point.lat, lon: point.lon }))
  const half = Math.floor(POSITION_WEIGHTS.length / 2)
  if (half === 0 || count < POSITION_WEIGHTS.length) return smoothed
  let weightSum = 0
  for (const weight of POSITION_WEIGHTS) weightSum += weight
  for (let i = half; i < count - half; i++) {
    let lat = 0
    let lon = 0
    for (let offset = -half; offset <= half; offset++) {
      const weight = POSITION_WEIGHTS[offset + half]
      lat += points[i + offset].lat * weight
      lon += points[i + offset].lon * weight
    }
    smoothed[i] = { lat: lat / weightSum, lon: lon / weightSum }
  }
  return smoothed
}

function medianOfFive(values) {
  const sorted = values.slice().sort((a, b) => a - b)
  return sorted[2]
}

function filterElevationRun(values) {
  if (values.length < GPX_FILTER.elevationWindow) return values.slice()
  const median = values.slice()
  for (let i = 2; i < values.length - 2; i++) {
    median[i] = medianOfFive(values.slice(i - 2, i + 3))
  }
  const averaged = median.slice()
  for (let i = 2; i < median.length - 2; i++) {
    let sum = 0
    for (let offset = -2; offset <= 2; offset++) sum += median[i + offset] * WINDOW_WEIGHTS[offset + 2]
    averaged[i] = sum / 9
  }
  return averaged
}

// 连续有效海拔分别平滑；null 原样保留并截断平滑窗口，避免跨缺失点插值。
function smoothElevations(points) {
  const elevations = points.map(point => (Number.isFinite(point.ele) ? point.ele : null))
  let i = 0
  while (i < elevations.length) {
    if (elevations[i] === null) { i++; continue }
    let end = i
    while (end < elevations.length && elevations[end] !== null) end++
    const filtered = filterElevationRun(elevations.slice(i, end))
    for (let k = 0; k < filtered.length; k++) elevations[i + k] = filtered[k]
    i = end
  }
  return elevations
}

// 单遍生成平滑后的锚点轨迹，同时累计总距离、爬升/下降与每个锚点的累计爬升。
// 每个 trkseg 独立处理（坐标/海拔平滑和海拔迟滞参考都在段内重置，不跨段连接），
// 累计距离与累计爬升则沿整条轨迹顺序延续，供分段计算使用。
function buildTrack(segments) {
  let totalMeters = 0
  let gain = 0
  let loss = 0
  let missingElevation = false
  let timestampsValid = true
  let lastRawTime = null
  let segmentCount = 0
  const nodes = []
  for (const rawSegment of segments) {
    if (rawSegment.length < 2) continue
    segmentCount++
    for (const point of rawSegment) {
      if (!Number.isFinite(point.ele)) missingElevation = true
      if (!Number.isFinite(point.time)) timestampsValid = false
      else {
        if (lastRawTime !== null && point.time < lastRawTime) timestampsValid = false
        lastRawTime = point.time
      }
    }
    const clean = cleanSegment(rawSegment)
    if (clean.length < 2) continue
    const positions = smoothPositions(clean)
    const elevations = smoothElevations(clean)
    const segmentNodes = [{
      lat: positions[0].lat,
      lon: positions[0].lon,
      time: Number.isFinite(clean[0].time) ? clean[0].time : null,
      ele: elevations[0],
      localDistance: 0,
    }]
    let anchorIndex = 0
    let segmentMeters = 0
    for (let i = 1; i < clean.length; i++) {
      const step = distanceMeters(positions[anchorIndex], positions[i])
      if (step < GPX_FILTER.minStepM) continue
      segmentMeters += step
      segmentNodes.push({
        lat: positions[i].lat,
        lon: positions[i].lon,
        time: Number.isFinite(clean[i].time) ? clean[i].time : null,
        ele: elevations[i],
        localDistance: segmentMeters,
      })
      anchorIndex = i
    }
    if (segmentNodes.length < 2) continue
    const offset = totalMeters
    let reference = null
    for (const node of segmentNodes) {
      if (node.ele !== null) {
        if (reference === null) reference = node.ele
        else {
          const diff = node.ele - reference
          if (Math.abs(diff) >= GPX_FILTER.elevationHysteresisM) {
            if (diff > 0) gain += diff
            else loss -= diff
            reference = node.ele
          }
        }
      }
      nodes.push({
        distanceM: offset + node.localDistance,
        time: node.time,
        ele: node.ele,
        cumulativeGainM: gain,
      })
    }
    totalMeters = offset + segmentMeters
  }
  return { nodes, totalMeters, gain, loss, missingElevation, timestampsValid, segmentCount }
}

function unavailableSplits(reason, totalMeters) {
  return {
    available: false,
    reason,
    items: [],
    totalDistanceM: totalMeters > 0 ? roundOne(totalMeters) : 0,
    elapsedSec: null,
  }
}

// 在累计距离 target 处插值取得时间、海拔与累计爬升。
function interpolateNode(nodes, target) {
  let low = 0
  let high = nodes.length - 1
  while (low < high) {
    const mid = (low + high) >> 1
    if (nodes[mid].distanceM < target) low = mid + 1
    else high = mid
  }
  let index = low
  if (nodes[index].distanceM === target) {
    // 同一累计距离可能同时是上一段终点和下一段起点（trkseg 断点不累计距离）：
    // 分段边界恰好落在断点时取前一段终点，随后内插点使用下一段的时间戳。
    while (index > 0 && nodes[index - 1].distanceM === target) index--
    const node = nodes[index]
    return { time: node.time, ele: node.ele, gain: node.cumulativeGainM }
  }
  const a = nodes[index - 1]
  const b = nodes[index]
  const span = b.distanceM - a.distanceM
  const fraction = span > 0 ? (target - a.distanceM) / span : 0
  let ele = null
  if (fraction <= 0) ele = a.ele
  else if (fraction >= 1) ele = b.ele
  else if (a.ele !== null && b.ele !== null) ele = a.ele + fraction * (b.ele - a.ele)
  return {
    time: a.time + fraction * (b.time - a.time),
    ele,
    gain: a.cumulativeGainM + fraction * (b.cumulativeGainM - a.cumulativeGainM),
  }
}

function buildSplits(track) {
  const { nodes, totalMeters, timestampsValid } = track
  if (!(totalMeters > 0)) return unavailableSplits('no_distance', totalMeters)
  if (totalMeters > MAX_TRACK_DISTANCE_M) return unavailableSplits('distance_out_of_range', totalMeters)
  if (!timestampsValid || nodes.length < 2) return unavailableSplits('no_time', totalMeters)
  const firstTime = nodes[0].time
  const lastTime = nodes[nodes.length - 1].time
  if (!Number.isFinite(firstTime) || !Number.isFinite(lastTime) || lastTime <= firstTime)
    return unavailableSplits('no_time', totalMeters)
  const total = nodes[nodes.length - 1].distanceM
  const interval = GPX_FILTER.splitIntervalM
  let fullCount = Math.floor(total / interval)
  let remainder = total - fullCount * interval
  if (remainder < GPX_FILTER.splitTailEpsilonM) remainder = 0
  else if (interval - remainder < GPX_FILTER.splitTailEpsilonM) { fullCount += 1; remainder = 0 }
  const items = []
  let previousDistance = 0
  let previousTime = firstTime
  for (let i = 1; i <= fullCount; i++) {
    const endDistance = Math.min(i * interval, total)
    const at = interpolateNode(nodes, endDistance)
    const actualDistance = endDistance - previousDistance
    const duration = (at.time - previousTime) / 1000
    items.push({
      index: i,
      isTail: false,
      distanceM: interval,
      durationSec: roundOne(duration),
      paceSecPerKm: roundOne(duration / (actualDistance / 1000)),
      cumulativeElevationGainM: roundElevation(at.gain),
      elevationM: at.ele === null ? null : roundOne(at.ele),
    })
    previousDistance = endDistance
    previousTime = at.time
  }
  if (remainder > 0) {
    const at = interpolateNode(nodes, total)
    const tailDistance = total - previousDistance
    const duration = (at.time - previousTime) / 1000
    items.push({
      index: fullCount + 1,
      isTail: true,
      distanceM: roundOne(tailDistance),
      durationSec: roundOne(duration),
      paceSecPerKm: roundOne(duration / (tailDistance / 1000)),
      cumulativeElevationGainM: roundElevation(at.gain),
      elevationM: at.ele === null ? null : roundOne(at.ele),
    })
  }
  return {
    available: true,
    reason: null,
    items,
    totalDistanceM: roundOne(totalMeters),
    elapsedSec: roundOne((lastTime - firstTime) / 1000),
  }
}

function statsFromTrack(track) {
  const { totalMeters, gain, loss, missingElevation, segmentCount } = track
  const distance = roundDistanceKm(totalMeters)
  const common = !segmentCount ? 'no_track_points' : !distance ? 'zero_distance' : null
  const result = {}
  for (const [key, value, reason] of [
    ['netDistanceKm', distance, common || (totalMeters > MAX_TRACK_DISTANCE_M ? 'distance_out_of_range' : null)],
    ['elevationGainM', roundElevation(gain), common || (missingElevation ? 'missing_elevation' : gain > MAX_ELEVATION_CHANGE_M ? 'elevation_out_of_range' : null)],
    ['elevationLossM', roundElevation(loss), common || (missingElevation ? 'missing_elevation' : loss > MAX_ELEVATION_CHANGE_M ? 'elevation_out_of_range' : null)],
  ]) result[key] = { value, reason, message: reason ? `${messages[reason]}，未更新${labels[key]}` : null }
  return result
}

// 一次解析/平滑同时得到总统计与每公里分段（服务器上传与读取接口共用）。
export function analyzeGpx(segments) {
  const track = buildTrack(segments)
  return { stats: statsFromTrack(track), splits: buildSplits(track) }
}

export function calculateGpxStats(segments) { return analyzeGpx(segments).stats }
export function calculateGpxSplits(segments) { return analyzeGpx(segments).splits }
export function gpxStats(xml) { return analyzeGpx(parseGpx(xml)).stats }
export function gpxSplits(xml) { return analyzeGpx(parseGpx(xml)).splits }
