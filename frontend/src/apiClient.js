export const offline = typeof location !== 'undefined' && location.protocol === 'file:'
export const DEFAULT_TIMEOUT_MS = 15000
// 登录/注册/初始化失败本身返回 401 时不应触发全局「会话失效」清理（否则会关闭正在填写的登录框）。
const UNAUTHORIZED_EXEMPT_PATHS = new Set(['auth/login', 'auth/register', 'auth/setup'])

// 非 JSON 响应（如网关/后端空体拒绝）不能一律提示网络错误：403 来自网关对设备/来源的限制，
// 需要给出可执行的下一步；其它状态码（如网关 502 页面）提示服务暂时不可用。
export function nonJsonErrorMessage(status) {
  if (status === 403) return '当前设备无法访问赛事服务，请确认使用的是官方地址后重试。'
  return '服务暂时不可用，请稍后重试。'
}

// 统一派发会话失效事件：管理端与个人端都监听该事件清理登录态。
export function notifyUnauthorized() {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
  const EventCtor = typeof window.Event === 'function' ? window.Event : Event
  window.dispatchEvent(new EventCtor('unauthorized'))
}

export async function request(path, method = 'GET', data, signal, options = {}) {
  if (offline) throw Error('离线状态下无法加载赛事数据。')
  // Keep the legacy (path, method, data) signature; new callers pass a signal and/or options.
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const controller = new AbortController()
  let timedOut = false
  let timer = null
  const abortFromCaller = () => controller.abort()
  if (signal) {
    if (signal.aborted) controller.abort()
    else signal.addEventListener('abort', abortFromCaller, { once: true })
  }
  if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, timeoutMs)
  }
  try {
    const response = await fetch('/api/v1/' + path, {
      method,
      signal: controller.signal,
      headers: data ? { 'Content-Type': 'application/json' } : {},
      body: data ? JSON.stringify(data) : undefined,
    })
    if (!response.headers.get('content-type')?.includes('application/json'))
      throw Error(nonJsonErrorMessage(response.status))
    const value = await response.json()
    if (response.status === 401 && !UNAUTHORIZED_EXEMPT_PATHS.has(path)) notifyUnauthorized()
    if (!response.ok) {
      const error = Error(value.error || '请求失败，请稍后重试。')
      error.status = response.status
      if (value.code !== undefined) error.code = value.code
      if (value.retryAfterSeconds !== undefined) error.retryAfterSeconds = value.retryAfterSeconds
      throw error
    }
    return value
  } catch (error) {
    if (timedOut) {
      const timeoutError = Error('请求超时，请稍后重试。')
      timeoutError.code = 'timeout'
      throw timeoutError
    }
    throw error
  } finally {
    if (timer !== null) clearTimeout(timer)
    if (signal) signal.removeEventListener('abort', abortFromCaller)
  }
}
