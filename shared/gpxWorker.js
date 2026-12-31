// Web Worker 入口：解析逻辑位于 shared/gpx.js，供 PC 与移动端共用。
import { parseGpxPoints } from './gpx.js'

self.onmessage = (event) => {
  const { id, xml, maxPoints } = event.data || {}
  try {
    self.postMessage({ id, result: parseGpxPoints(xml, { maxPoints }) })
  } catch (error) {
    self.postMessage({ id, error: error?.message || '解析 GPX 轨迹失败。' })
  }
}
