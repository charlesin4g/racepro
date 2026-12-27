// GPX 轨迹解析、抽稀与 SVG 投影：供 TrackMap 与 Web Worker 共用，不依赖 DOM。
import { trackFileUrl } from './results.js'

export const MAX_TRACK_POINTS = 4000

// 兼容默认命名空间与带前缀的 trkpt/rtept/wpt，以及自闭合节点。
const POINT_TAG_RE = /<(?:[A-Za-z_][\w.-]*:)?(trkpt|rtept|wpt)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?\1\s*>)/gi
const ELE_RE = /<(?:[A-Za-z_][\w.-]*:)?ele\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?ele\s*>/i

function readAttribute(attributes, name) {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(attributes)
  return match ? (match[1] ?? match[2]) : ''
}

function collectPoints(xml, types) {
  const points = []
  const regex = new RegExp(POINT_TAG_RE.source, 'gi')
  let match
  while ((match = regex.exec(xml)) !== null) {
    if (!types.includes(match[1].toLowerCase())) continue
    const lat = Number(readAttribute(match[2], 'lat'))
    const lon = Number(readAttribute(match[2], 'lon'))
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) continue
    const point = { lat, lon }
    const eleText = match[3]?.match(ELE_RE)?.[1]
    if (eleText !== undefined) {
      const ele = Number(eleText)
      if (Number.isFinite(ele)) point.ele = ele
    }
    points.push(point)
    // 防止超大文件正则长时间占用：达到上限即停止遍历，后续由抽稀保证渲染规模。
    if (points.length >= MAX_TRACK_POINTS * 20) break
  }
  return points
}

function computeBounds(points) {
  if (!points.length) return { minLat: 0, maxLat: 0, minLon: 0, maxLon: 0, hasPoints: false }
  let minLat = Infinity
  let maxLat = -Infinity
  let minLon = Infinity
  let maxLon = -Infinity
  for (const point of points) {
    if (point.lat < minLat) minLat = point.lat
    if (point.lat > maxLat) maxLat = point.lat
    if (point.lon < minLon) minLon = point.lon
    if (point.lon > maxLon) maxLon = point.lon
  }
  return { minLat, maxLat, minLon, maxLon, hasPoints: true }
}

function downsample(points, maxPoints) {
  if (points.length <= maxPoints || maxPoints < 2) return points
  const step = (points.length - 1) / (maxPoints - 1)
  const result = []
  for (let i = 0; i < maxPoints; i += 1) result.push(points[Math.round(i * step)])
  return result
}

export function parseGpxPoints(xml, { maxPoints = MAX_TRACK_POINTS } = {}) {
  if (typeof xml !== 'string' || !/<(?:[A-Za-z_][\w.-]*:)?gpx\b/i.test(xml)) {
    return { points: [], bounds: computeBounds([]), totalPoints: 0, truncated: false }
  }
  const trackPoints = collectPoints(xml, ['trkpt', 'rtept'])
  const allPoints = trackPoints.length ? trackPoints : collectPoints(xml, ['wpt'])
  return {
    points: downsample(allPoints, maxPoints),
    bounds: computeBounds(allPoints),
    totalPoints: allPoints.length,
    truncated: allPoints.length > maxPoints,
  }
}

const round = (value) => Math.round(value * 100) / 100

// 等距圆柱投影（按中点纬度做经度缩放），保持轨迹纵横比并居中，北在上。
export function projectTrackToSvg(points, { width = 640, height = 260, padding = 24 } = {}) {
  if (!Array.isArray(points) || !points.length) {
    return { width, height, path: '', start: null, end: null }
  }
  const bounds = computeBounds(points)
  const midLat = (bounds.minLat + bounds.maxLat) / 2
  const cosLat = Math.max(0.01, Math.cos((midLat * Math.PI) / 180))
  const midLon = (bounds.minLon + bounds.maxLon) / 2
  const spanX = (bounds.maxLon - bounds.minLon) * cosLat
  const spanY = bounds.maxLat - bounds.minLat
  const innerWidth = Math.max(1, width - padding * 2)
  const innerHeight = Math.max(1, height - padding * 2)
  const scale = Math.min(innerWidth / (spanX || Infinity), innerHeight / (spanY || Infinity))
  const usableScale = Number.isFinite(scale) ? scale : 0
  const projected = points.map((point) => ({
    x: round(width / 2 + (point.lon - midLon) * cosLat * usableScale),
    y: round(height / 2 - (point.lat - midLat) * usableScale),
  }))
  return {
    width,
    height,
    path: projected.map((point, index) => `${index ? 'L' : 'M'}${point.x} ${point.y}`).join(' '),
    start: projected[0],
    end: projected[projected.length - 1],
  }
}

export function trackMapUrl(record) {
  const base = trackFileUrl(record)
  if (!base) return ''
  const version = record?.trackKey || record?.trackName || ''
  return version ? `${base}?v=${encodeURIComponent(version)}` : base
}

export async function fetchGpxTrack(url, fetchImpl = globalThis.fetch) {
  if (!url) throw new Error('轨迹地址为空。')
  const response = await fetchImpl(url, { credentials: 'same-origin' })
  if (!response.ok) throw new Error('读取 GPX 轨迹失败。')
  const xml = await response.text()
  if (!/<(?:[A-Za-z_][\w.-]*:)?gpx\b/i.test(xml)) throw new Error('轨迹文件不是有效的 GPX。')
  return xml
}

let workerSequence = 0

// 大 GPX 优先交给 Web Worker 解析，避免阻塞页面；无 Worker 或 Worker 出错时回退主线程。
export async function parseGpxAsync(xml, { maxPoints = MAX_TRACK_POINTS, createWorker } = {}) {
  const factory = createWorker === undefined
    ? (typeof Worker === 'function'
        ? () => new Worker(new URL('./gpxWorker.js', import.meta.url), { type: 'module' })
        : null)
    : createWorker
  const worker = factory ? factory() : null
  if (!worker) return parseGpxPoints(xml, { maxPoints })
  const id = ++workerSequence
  return new Promise((resolve, reject) => {
    let settled = false
    const cleanup = () => {
      worker.removeEventListener?.('message', onMessage)
      worker.removeEventListener?.('error', onError)
      worker.terminate?.()
    }
    const fallback = () => {
      if (settled) return
      settled = true
      cleanup()
      try { resolve(parseGpxPoints(xml, { maxPoints })) } catch (error) { reject(error) }
    }
    const onMessage = (event) => {
      const data = event.data || {}
      if (data.id !== id || settled) return
      settled = true
      cleanup()
      if (data.error) reject(new Error(data.error))
      else resolve(data.result)
    }
    const onError = () => fallback()
    worker.addEventListener?.('message', onMessage)
    worker.addEventListener?.('error', onError)
    try { worker.postMessage({ id, xml, maxPoints }) } catch { fallback() }
  })
}
