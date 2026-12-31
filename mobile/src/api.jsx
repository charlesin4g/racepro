import { useEffect, useState } from 'react'
import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { buildRequestHeaders, nonJsonErrorMessage } from './apiHelpers'

const API_BASE = import.meta.env.VITE_API_BASE || ''

function apiError(message, status) {
  const error = Error(message)
  if (status !== undefined) error.status = status
  return error
}

function isRaceListPath(path) {
  return path === 'races' || path.startsWith('races?')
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
      throw apiError(value?.error || '加载失败，请重试。', response.status)
    return value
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
  if (!response.ok) throw apiError(value?.error || '加载失败，请重试。', response.status)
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
