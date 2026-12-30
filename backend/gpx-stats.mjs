import { SaxesParser } from 'saxes'

const labels = { netDistanceKm: '净距离', elevationGainM: '净爬升', elevationLossM: '净下降' }
const messages = {
  no_track_points: '没有可统计的轨迹段', zero_distance: '轨迹距离为零或不足 0.01 公里',
  missing_elevation: '海拔数据不足', distance_out_of_range: '轨迹距离超出范围', elevation_out_of_range: '海拔变化超出范围',
}
export function roundDistanceKm(meters) { return Math.round(meters / 10) / 100 }
export function roundElevation(meters) { return Math.round(meters) }

// Reject the whole document on any invalid track coordinate; never silently bridge bad points.
export function parseGpx(xml) {
  const parser = new SaxesParser({ xmlns: true })
  const stack = []
  const segments = []
  let segment, point, elevationText, root = false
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
        point = { lat: Number(lat), lon: Number(lon), ele: null }; segment.push(point)
      }
      if (path === 'gpx/trk/trkseg/trkpt/ele') elevationText = ''
    })
    const text = value => { if (elevationText !== undefined && stack.join('/') === 'gpx/trk/trkseg/trkpt/ele') elevationText += value }
    parser.on('text', text); parser.on('cdata', text)
    parser.on('closetag', () => {
      if (stack.join('/') === 'gpx/trk/trkseg/trkpt/ele') {
        const value = elevationText.trim(); point.ele = value && Number.isFinite(Number(value)) ? Number(value) : null; elevationText = undefined
      }
      stack.pop()
    })
    parser.write(Buffer.isBuffer(xml) ? new TextDecoder('utf-8', { fatal: true }).decode(xml) : xml).close()
    if (!root) throw bad()
    return segments
  } catch { throw bad() }
}

// Mean Earth radius (IUGG), metres. The 3 m hysteresis suppresses typical GPS elevation noise.
export function calculateGpxStats(segments) {
  let meters = 0, gain = 0, loss = 0, missing = false, count = 0
  for (const segment of segments) {
    if (segment.length < 2) continue
    count++
    let reference = segment[0].ele
    if (reference === null) missing = true
    for (let i = 1; i < segment.length; i++) {
      const a = segment[i - 1], b = segment[i], radians = Math.PI / 180
      const dlat = (b.lat - a.lat) * radians, dlon = (b.lon - a.lon) * radians
      const h = Math.sin(dlat / 2) ** 2 + Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * Math.sin(dlon / 2) ** 2
      meters += 2 * 6371008.8 * Math.asin(Math.sqrt(Math.min(1, h)))
      if (b.ele === null) { missing = true; continue }
      if (reference === null) continue
      const diff = b.ele - reference
      if (Math.abs(diff) >= 3) { if (diff > 0) gain += diff; else loss -= diff; reference = b.ele }
    }
  }
  const distance = roundDistanceKm(meters)
  const common = !count ? 'no_track_points' : !distance ? 'zero_distance' : null
  const result = {}
  for (const [key, value, reason] of [
    ['netDistanceKm', distance, common || (meters > 1000000 ? 'distance_out_of_range' : null)],
    ['elevationGainM', roundElevation(gain), common || (missing ? 'missing_elevation' : gain > 50000 ? 'elevation_out_of_range' : null)],
    ['elevationLossM', roundElevation(loss), common || (missing ? 'missing_elevation' : loss > 50000 ? 'elevation_out_of_range' : null)],
  ]) result[key] = { value, reason, message: reason ? `${messages[reason]}，未更新${labels[key]}` : null }
  return result
}
export function gpxStats(xml) { return calculateGpxStats(parseGpx(xml)) }
