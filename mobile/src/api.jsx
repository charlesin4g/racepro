import { useEffect, useState } from 'react'
import { Capacitor, CapacitorHttp } from '@capacitor/core'
import {
  buildMultipartHeaders,
  buildNativeFormData,
  buildRequestHeaders,
  dataUrlToBase64,
  nonJsonErrorMessage,
} from './apiHelpers'

const API_BASE = import.meta.env.VITE_API_BASE || ''

// 移动端 API 请求层：
// - request(path, { method, data, signal })：JSON 请求（/api/v1/<path>）。
// - requestMultipart(path, { method='POST', file, field='file', fields, signal })：
//   multipart/form-data 上传（单文件 + 普通字段）。Web 走 fetch + FormData（浏览器自动生成 boundary）；
//   原生走 CapacitorHttp 的 dataType:'formData'（数组项：字段 {key,type:'string',value}，
//   文件 {key,type:'base64File',value:<base64>,fileName,contentType}）。
//   注意后端 multipart 字段名以 backend/server.mjs 为准：头像 `avatar`、赛事照片 `photo`、GPX `track`。
//   `field` 默认 'file'，调用方需按接口传入正确字段名。
//   成功返回解析后的 JSON；失败抛出带 status（与后端 code，如有）的 Error，非 JSON 响应走 nonJsonErrorMessage。
function apiError(message, status, code, body) {
  const error = Error(message)
  if (status !== undefined) error.status = status
  if (code !== undefined && code !== null) error.code = code
  if (body && typeof body === 'object') {
    if (body.current !== undefined) error.current = body.current
    if (body.retryAfterSeconds !== undefined) error.retryAfterSeconds = body.retryAfterSeconds
  }
  return error
}

function bodyErrorMessage(value, fallback) {
  const raw = value?.error
  if (typeof raw === 'string' && raw.trim()) return raw.trim()
  if (typeof raw?.message === 'string' && raw.message.trim()) return raw.message.trim()
  return fallback
}

function isRaceListPath(path) {
  return path === 'races' || path.startsWith('races?')
}

function parseNativeJsonResponse(response, path) {
  const contentType = Object.entries(response.headers || {}).find(
    ([key]) => key.toLowerCase() === 'content-type'
  )?.[1]
  if (!String(contentType || '').includes('application/json'))
    throw apiError(nonJsonErrorMessage(response.status), response.status)
  let value = response.data
  if (typeof value === 'string') {
    try { value = JSON.parse(value) } catch { /* keep as-is */ }
  }
  // 旧版后端忽略 limit 参数、直接返回赛事数组；兼容成统一的分页结构。
  if (Array.isArray(value) && isRaceListPath(path)) value = { races: value, hasMore: false }
  if (response.status < 200 || response.status >= 300)
    throw apiError(bodyErrorMessage(value, '加载失败，请重试。'), response.status, value?.code, value)
  return value
}

export async function request(path, { method = 'GET', data, signal } = {}) {
  const url = API_BASE + '/api/v1/' + path

  // 原生 WebView 里跨域 fetch 会被 CORS 拦截，改用 CapacitorHttp 的原生请求通道。
  // 原生平台的所有请求都携带 X-RacePro-Client: native（原生 HTTP 栈不附带浏览器 Origin，
  // 后端据此放行写请求）；会话 Cookie 由 CapacitorCookies 在原生 HTTP 与 WebView 间共享并
  // 持久化（mobile/capacitor.config.json 已启用，Android 复用 WebView CookieManager，
  // iOS 写入 HTTPCookieStorage），Web 端仍走同源 fetch 与浏览器 Cookie。
  if (Capacitor.isNativePlatform()) {
    const headers = buildRequestHeaders({ data, native: true })
    const response = await CapacitorHttp.request({
      url, method, headers,
      data: data ? JSON.stringify(data) : undefined,
    })
    return parseNativeJsonResponse(response, path)
  }

  const headers = buildRequestHeaders({ data })
  let response
  try {
    response = await fetch(url, {
      method,
      signal,
      headers,
      body: data ? JSON.stringify(data) : undefined,
    })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    throw apiError('无法连接赛事服务，请稍后重试。')
  }
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw apiError(nonJsonErrorMessage(response.status), response.status)
  const value = await response.json()
  if (!response.ok) throw apiError(bodyErrorMessage(value, '加载失败，请重试。'), response.status, value?.code, value)
  return value
}

async function readBlobAsBase64(blob) {
  if (typeof FileReader !== 'undefined') {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
      reader.onerror = () => reject(apiError('读取文件失败，请重试。'))
      reader.readAsDataURL(blob)
    })
    const base64 = dataUrlToBase64(dataUrl)
    if (base64) return base64
    throw apiError('读取文件失败，请重试。')
  }
  // 没有 FileReader 的环境（测试/极简 WebView）：arrayBuffer + 分块 btoa。
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
  }
  return btoa(binary)
}

export async function requestMultipart(path, { method = 'POST', file, field = 'file', fields, signal } = {}) {
  const url = API_BASE + '/api/v1/' + path

  if (Capacitor.isNativePlatform()) {
    const headers = buildMultipartHeaders({ file, fields, native: true })
    const base64 = file ? await readBlobAsBase64(file) : undefined
    const data = buildNativeFormData({
      fields,
      field,
      file: file
        ? {
            base64,
            fileName: file.name || field,
            contentType: file.type || 'application/octet-stream',
          }
        : null,
    })
    const response = await CapacitorHttp.request({
      url,
      method,
      headers,
      data,
      dataType: 'formData',
    })
    return parseNativeJsonResponse(response, path)
  }

  const body = new FormData()
  if (fields && typeof fields === 'object') {
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined || value === null) continue
      body.append(key, typeof value === 'string' ? value : String(value))
    }
  }
  if (file) {
    if (file.name) body.append(field, file, file.name)
    else body.append(field, file)
  }
  const headers = buildMultipartHeaders({ file, fields, native: false })
  let response
  try {
    response = await fetch(url, { method, signal, headers, body })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    throw apiError('无法连接赛事服务，请稍后重试。')
  }
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw apiError(nonJsonErrorMessage(response.status), response.status)
  const value = await response.json()
  if (!response.ok) throw apiError(bodyErrorMessage(value, '上传失败，请重试。'), response.status, value?.code, value)
  return value
}

export function Resource({ path, children }) {
  const [state, setState] = useState({})
  useEffect(() => {
    let active = true
    request(path).then(
      (value) => {
        if (active) setState({ path, value })
      },
      (error) => {
        if (active) setState({ path, error })
      },
    )
    return () => {
      active = false
    }
  }, [path])

  if (state.path !== path)
    return (
      <>
        <h1 className="mobile-sr-only">赛事详情</h1>
        <section className="mobile-empty-state" role="status">正在加载赛事…</section>
      </>
    )
  if (state.error || !state.value)
    return (
      <>
        <h1 className="mobile-sr-only">赛事详情</h1>
        <section className="mobile-empty-state" role="alert">
          <p>{state.error?.message || '赛事不存在或已下架'}</p>
          <button
            type="button"
            className="mobile-retry-btn"
            onClick={() => location.reload()}
          >
            重新加载
          </button>
        </section>
      </>
    )
  return children(state.value)
}
