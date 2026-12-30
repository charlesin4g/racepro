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

export function renderAmapTrack(container, points, AMap) {
  const path = points.map(({ lat, lon }) => [lon, lat])
  const map = new AMap.Map(container, { viewMode: '2D', zoom: 12, center: path[0] })
  const polyline = new AMap.Polyline({
    path,
    strokeColor: '#2563eb',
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
        fillColor: index === 0 ? '#16a34a' : '#dc2626',
        strokeColor: '#ffffff',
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
