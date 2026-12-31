export const offline = typeof location !== 'undefined' && location.protocol === 'file:'
export async function request(path, method = 'GET', data, signal) {
  if (offline) throw Error('离线状态下无法加载赛事数据。')
  // Keep the legacy (path, method, data) signature; new callers pass a signal.
  const response = await fetch('/api/v1/' + path, {
    method,
    signal,
    headers: data ? { 'Content-Type': 'application/json' } : {},
    body: data ? JSON.stringify(data) : undefined,
  })
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw Error('无法连接赛事服务，请稍后重试。')
  const value = await response.json()
  if (
    response.status === 401 &&
    (path.startsWith('admin/') || path === 'auth/password')
  )
    window.dispatchEvent(new Event('unauthorized'))
  if (!response.ok) {
    const error = Error(value.error || '请求失败')
    error.status = response.status
    if (value.code !== undefined) error.code = value.code
    if (value.retryAfterSeconds !== undefined) error.retryAfterSeconds = value.retryAfterSeconds
    throw error
  }
  return value
}
