// 受保护资源读取（GPX 轨迹文件、赛事照片文件）：
// - Web：同源 fetch / <img> 自动携带 Cookie；路径加 VITE_API_BASE 前缀。
// - 原生（Capacitor）：CapacitorHttp 显式携带 X-RacePro-Client: native；GPX 读文本，
//   照片以 responseType:'blob' 取回 base64 后转为 data URL 供 <img> 使用（真机待验证）。
import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { NATIVE_CLIENT_HEADER, NATIVE_CLIENT_VALUE } from './apiHelpers'

export const API_BASE = import.meta.env.VITE_API_BASE || ''

export function assetUrl(path) {
  const text = String(path ?? '')
  if (!text) return ''
  if (/^(?:https?:|data:|blob:)/i.test(text)) return text
  return API_BASE + text
}

export function headerValue(headers, name) {
  if (!headers || typeof headers !== 'object') return ''
  const key = Object.keys(headers).find((entry) => entry.toLowerCase() === String(name).toLowerCase())
  return key ? String(headers[key] ?? '') : ''
}

export async function fetchProtectedText(path, { signal } = {}) {
  const url = assetUrl(path)
  if (!url) throw new Error('读取 GPX 轨迹失败。')
  if (Capacitor.isNativePlatform()) {
    const response = await CapacitorHttp.request({
      url,
      method: 'GET',
      headers: {
        Accept: 'application/gpx+xml,application/xml,text/xml,*/*',
        [NATIVE_CLIENT_HEADER]: NATIVE_CLIENT_VALUE,
      },
      responseType: 'text',
    })
    if (response.status < 200 || response.status >= 300) throw new Error('读取 GPX 轨迹失败。')
    const data = typeof response.data === 'string' ? response.data : ''
    if (!/<gpx/i.test(data)) throw new Error('轨迹文件不是有效的 GPX。')
    return data
  }
  let response
  try {
    response = await fetch(url, { credentials: 'same-origin', signal })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    throw new Error('读取 GPX 轨迹失败。')
  }
  if (!response.ok) throw new Error('读取 GPX 轨迹失败。')
  const text = await response.text()
  if (!/<gpx/i.test(text)) throw new Error('轨迹文件不是有效的 GPX。')
  return text
}

export async function fetchProtectedImage(path) {
  const url = assetUrl(path)
  if (!url) throw new Error('图片加载失败。')
  const response = await CapacitorHttp.request({
    url,
    method: 'GET',
    headers: {
      Accept: 'image/*',
      [NATIVE_CLIENT_HEADER]: NATIVE_CLIENT_VALUE,
    },
    responseType: 'blob',
  })
  if (response.status < 200 || response.status >= 300) throw new Error('图片加载失败。')
  const data = typeof response.data === 'string' ? response.data : ''
  if (!data) throw new Error('图片加载失败。')
  const contentType = headerValue(response.headers, 'content-type').split(';')[0].trim() || 'image/jpeg'
  return `data:${contentType};base64,${data}`
}
