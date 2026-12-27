// 轨迹地图配置：不硬编码任何 JS API Key。
// 支持两种配置方式（均可选，未配置时自动使用免 Key 的 SVG 轨迹预览）：
//   1. 构建期 Vite 环境变量：frontend/.env.local
//        VITE_AMAP_JS_KEY=你的高德 JS API Key
//        VITE_AMAP_SECURITY_JS_CODE=你的高德安全密钥（JS API 2.0 推荐配置）
//        VITE_TRACK_MAP_PROVIDER=auto   # auto | amap | svg，默认 auto
//   2. 运行期注入：在页面加载前设置 window.__RACEPRO_MAP_CONFIG__ = {
//        amapKey, amapSecurityCode, provider }
//
// 地图适配层通过 TRACK_MAP_ADAPTERS 注册表扩展，后续接入 OSM/Leaflet 时新增适配器即可。

export const AMAP_SCRIPT_VERSION = '2.0'
export const AMAP_SCRIPT_ORIGIN = 'https://webapi.amap.com/maps'
export const RUNTIME_CONFIG_KEY = '__RACEPRO_MAP_CONFIG__'
export const TRACK_MAP_PROVIDERS = ['amap', 'svg']

export function resolveMapConfig({ env = {}, runtime = {} } = {}) {
  const requested = String(runtime.provider || env.VITE_TRACK_MAP_PROVIDER || 'auto').trim().toLowerCase()
  return {
    provider: ['auto', 'amap', 'svg'].includes(requested) ? requested : 'auto',
    amapKey: String(runtime.amapKey || env.VITE_AMAP_JS_KEY || '').trim(),
    amapSecurityCode: String(runtime.amapSecurityCode || env.VITE_AMAP_SECURITY_JS_CODE || '').trim(),
  }
}

export function selectMapProvider(config = {}) {
  if (config.provider === 'svg') return 'svg'
  // auto / amap：仅在配置了高德 Key 时使用高德，否则降级到免 Key 的 SVG 预览。
  return config.amapKey ? 'amap' : 'svg'
}

export function getAmapScriptUrl(config = {}) {
  const key = String(config.amapKey || '').trim()
  if (!key) return ''
  const params = new URLSearchParams({ v: AMAP_SCRIPT_VERSION, key })
  return `${AMAP_SCRIPT_ORIGIN}?${params.toString()}`
}

export function readBrowserMapConfig(win = typeof window !== 'undefined' ? window : {}) {
  const env = {
    VITE_AMAP_JS_KEY: import.meta.env?.VITE_AMAP_JS_KEY || '',
    VITE_AMAP_SECURITY_JS_CODE: import.meta.env?.VITE_AMAP_SECURITY_JS_CODE || '',
    VITE_TRACK_MAP_PROVIDER: import.meta.env?.VITE_TRACK_MAP_PROVIDER || '',
  }
  const runtime = win?.[RUNTIME_CONFIG_KEY] || {}
  return resolveMapConfig({ env, runtime })
}
