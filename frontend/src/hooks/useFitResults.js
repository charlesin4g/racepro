import { useCallback, useEffect, useState } from 'react'
import { fetchResults } from '../data/results.js'

// 仅在启用适配度时读取本人成绩（/api/v1/results）；只计 status === 'finished' 的过滤在 raceFit 中完成。
export function useFitResults(enabled) {
  const [state, setState] = useState({ loading: false, results: [], error: '' })
  const [retryToken, setRetryToken] = useState(0)
  useEffect(() => {
    if (!enabled) {
      setState({ loading: false, results: [], error: '' })
      return undefined
    }
    let active = true
    setState((prev) => ({ ...prev, loading: true, error: '' }))
    fetchResults().then(
      (results) => {
        if (active) setState({ loading: false, results: Array.isArray(results) ? results : [], error: '' })
      },
      (error) => {
        if (active) setState({ loading: false, results: [], error: error?.message || '加载成绩记录失败。' })
      },
    )
    return () => { active = false }
  }, [enabled, retryToken])
  const retry = useCallback(() => setRetryToken((token) => token + 1), [])
  return { ...state, retry }
}
