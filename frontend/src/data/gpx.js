// GPX 轨迹接口辅助；解析、抽稀与 SVG 投影纯函数位于仓库根 shared/gpx.js（PC 与移动端单一来源）。
export * from '../../../shared/gpx.js'

export async function fetchGpxTrack(url, fetchImpl = globalThis.fetch) {
  if (!url) throw new Error('轨迹地址为空。')
  const response = await fetchImpl(url, { credentials: 'same-origin' })
  if (!response.ok) throw new Error('读取 GPX 轨迹失败。')
  const xml = await response.text()
  if (!/<(?:[A-Za-z_][\w.-]*:)?gpx\b/i.test(xml)) throw new Error('轨迹文件不是有效的 GPX。')
  return xml
}
