import { useEffect, useState } from 'react'

export const offline = location.protocol === 'file:'
export async function request(path, method = 'GET', data, signal) {
  if (offline) throw Error('请通过本地服务查看赛事。')
  // Keep the legacy (path, method, data) signature; new callers pass a signal.
  const response = await fetch('/api/v1/' + path, {
    method,
    signal,
    headers: data ? { 'Content-Type': 'application/json' } : {},
    body: data ? JSON.stringify(data) : undefined,
  })
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw Error('无法连接赛事服务，请检查后端。')
  const value = await response.json()
  if (
    response.status === 401 &&
    (path.startsWith('admin/') || path === 'auth/password')
  )
    window.dispatchEvent(new Event('unauthorized'))
  if (!response.ok) throw Error(value.error || '请求失败')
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
    return <section className="empty-state">正在加载赛事…</section>
  if (state.error || !state.value)
    return (
      <section className="empty-state" role="alert">
        <p>{state.error?.message || '赛事不存在'}</p>
        <button className="btn" onClick={() => location.reload()}>
          重新加载
        </button>
      </section>
    )
  return children(state.value)
}
export function Official({ race }) {
  const url = race.form?.officialUrl
  return url && /^https?:\/\//i.test(url) ? (
    <a href={url} className="btn cta" target="_blank" rel="noopener noreferrer">
      前往官方报名 ↗
    </a>
  ) : (
    <span>暂无官方报名链接</span>
  )
}
