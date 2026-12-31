import { parseGpxPoints } from '../../../shared/gpx.js'

self.onmessage = (event) => {
  const { id, xml, maxPoints } = event.data || {}
  try {
    self.postMessage({ id, result: parseGpxPoints(xml, { maxPoints }) })
  } catch (error) {
    self.postMessage({ id, error: error?.message || '解析 GPX 轨迹失败。' })
  }
}
