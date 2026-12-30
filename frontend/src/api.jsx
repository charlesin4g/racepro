import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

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
  if (!response.ok) {
    const error = Error(value.error || '请求失败')
    error.status = response.status
    throw error
  }
  return value
}
export function Resource({ path, children }) {
  const [state, setState] = useState({})
  const [retryToken, setRetryToken] = useState(0)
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
  }, [path, retryToken])
  if (state.path !== path)
    return <section className="empty-state" role="status" aria-live="polite">正在加载赛事…</section>
  if (state.error || !state.value) {
    const message = state.error?.message || '赛事不存在'
    const notFound = state.error?.status === 404 || state.error?.status === 410 || /不存在|未找到/.test(message)
    if (notFound)
      return (
        <section className="empty-state" role="alert">
          <p>{message}</p>
          <div className="empty-state-actions">
            <Link className="btn primary" to="/races">返回赛事广场</Link>
            <Link className="btn" to="/">返回首页</Link>
          </div>
        </section>
      )
    return (
      <section className="empty-state" role="alert">
        <p>{message}</p>
        <button
          className="btn"
          onClick={() => {
            setState({})
            setRetryToken((token) => token + 1)
          }}
        >
          重新加载
        </button>
      </section>
    )
  }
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
