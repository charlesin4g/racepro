import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { request } from './apiClient.js'

export { offline, request } from './apiClient.js'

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
    const message = state.error?.message || '赛事不存在或已下架'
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
