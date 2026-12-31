// 地图适配层：高德地图 JS API 优先，免 Key SVG 预览兜底；可扩展 OSM/Leaflet 等实现。
import { getAmapScriptUrl, selectMapProvider } from './mapAdapter.js'

const amapLoads = new Map()

export function loadAmapApi(config, { win = typeof window !== 'undefined' ? window : {}, doc = typeof document !== 'undefined' ? document : {} } = {}) {
  const url = getAmapScriptUrl(config)
  if (!url) return Promise.reject(new Error('未配置高德地图 JS API Key。'))
  if (win.AMap?.Map) return Promise.resolve(win.AMap)
  if (amapLoads.has(url)) return amapLoads.get(url)
  const promise = new Promise((resolve, reject) => {
    if (config.amapSecurityCode) {
      win._AMapSecurityConfig = { ...(win._AMapSecurityConfig || {}), securityJsCode: config.amapSecurityCode }
    }
    const script = doc.createElement?.('script')
    if (!script || !doc.head?.appendChild) {
      amapLoads.delete(url)
      reject(new Error('当前环境无法加载高德地图。'))
      return
    }
    script.async = true
    script.src = url
    script.onload = () => {
      if (win.AMap?.Map) resolve(win.AMap)
      else {
        amapLoads.delete(url)
        reject(new Error('高德地图脚本未就绪。'))
      }
    }
    script.onerror = () => {
      amapLoads.delete(url)
      reject(new Error('高德地图脚本加载失败。'))
    }
    doc.head.appendChild(script)
  })
  amapLoads.set(url, promise)
  return promise
}

// 轨迹配色令牌（定义见 styles.css :root 与 theme.css 山野主题）；高德样式从计算样式读取。
export const TRACK_COLOR_TOKENS = {
  line: '--track-line',
  start: '--track-start',
  end: '--track-end',
  markerStroke: '--track-marker-stroke',
}
// 无 DOM / 未加载样式表时的安全回退，与 styles.css 的 :root 默认值保持一致。
export const TRACK_COLOR_FALLBACKS = {
  line: '#2563EB',
  start: '#16A34A',
  end: '#DC2626',
  markerStroke: '#FFFFFF',
}

export function readTrackColors(doc = typeof document !== 'undefined' ? document : null) {
  let styles = null
  try {
    const view = doc?.defaultView || (typeof window !== 'undefined' ? window : null)
    if (doc?.documentElement && view?.getComputedStyle) styles = view.getComputedStyle(doc.documentElement)
  } catch {
    styles = null
  }
  const read = (token, fallback) => String(styles?.getPropertyValue(token) || '').trim() || fallback
  return {
    line: read(TRACK_COLOR_TOKENS.line, TRACK_COLOR_FALLBACKS.line),
    start: read(TRACK_COLOR_TOKENS.start, TRACK_COLOR_FALLBACKS.start),
    end: read(TRACK_COLOR_TOKENS.end, TRACK_COLOR_FALLBACKS.end),
    markerStroke: read(TRACK_COLOR_TOKENS.markerStroke, TRACK_COLOR_FALLBACKS.markerStroke),
  }
}

export function renderAmapTrack(container, points, AMap, colors = readTrackColors()) {
  const path = points.map(({ lat, lon }) => [lon, lat])
  const map = new AMap.Map(container, { viewMode: '2D', zoom: 12, center: path[0] })
  const polyline = new AMap.Polyline({
    path,
    strokeColor: colors.line,
    strokeWeight: 4,
    strokeOpacity: 0.9,
    lineJoin: 'round',
    lineCap: 'round',
  })
  map.add(polyline)
  if (AMap.CircleMarker) {
    [path[0], path[path.length - 1]].forEach((center, index) => {
      map.add(new AMap.CircleMarker({
        center,
        radius: 5,
        fillColor: index === 0 ? colors.start : colors.end,
        strokeColor: colors.markerStroke,
        strokeWeight: 2,
        fillOpacity: 1,
      }))
    })
  }
  if (typeof map.setFitView === 'function') map.setFitView([polyline], false, [32, 32, 32, 32])
  const cleanup = () => { try { map.destroy?.() } catch { /* ignore */ } }
  cleanup.resize = () => { try { map.resize?.() } catch { /* ignore */ } }
  return cleanup
}

export const TRACK_MAP_ADAPTERS = {
  amap: {
    id: 'amap',
    label: '高德地图',
    requiresKey: true,
    load: (config, environment) => loadAmapApi(config, environment),
    render: (container, points, AMap) => renderAmapTrack(container, points, AMap),
  },
  svg: {
    id: 'svg',
    label: '免 Key 轨迹预览',
    requiresKey: false,
    load: () => Promise.resolve(null),
    render: () => () => {},
  },
}

export function getTrackMapAdapter(config) {
  return TRACK_MAP_ADAPTERS[selectMapProvider(config)] || TRACK_MAP_ADAPTERS.svg
}
