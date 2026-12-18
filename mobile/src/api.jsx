import { useEffect, useState } from 'react'

const API_BASE = import.meta.env.VITE_API_BASE || ''

export async function request(path, { signal } = {}) {
  const response = await fetch(API_BASE + '/api/v1/' + path, { signal })
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw Error('无法连接赛事服务，请检查后端。')
  const value = await response.json()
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
    return <section className="mobile-empty-state">正在加载赛事…</section>
  if (state.error || !state.value)
    return (
      <section className="mobile-empty-state" role="alert">
        <p>{state.error?.message || '赛事不存在'}</p>
        <button
          type="button"
          className="mobile-retry-btn"
          onClick={() => location.reload()}
        >
          重新加载
        </button>
      </section>
    )
  return children(state.value)
}
