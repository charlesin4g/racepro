import { useCallback, useEffect, useState } from 'react'
import { request } from './api'
import { FIT_PROFILE_PATH, FIT_RESULTS_PATH } from './raceFitUi'

// 适配度输入：仅在启用时并行读取本人资料（GET /api/v1/profile）与本人成绩（GET /api/v1/results）。
// 任一请求失败都保留可用数据并返回错误文案，供页面按「已按现有资料计算」降级。
// 未启用时不发任何请求；首次启用且响应未返回前 loading 即为 true，避免闪现空态。
export default function useFitInputs(enabled) {
  const [state, setState] = useState({
    status: 'idle',
    profile: null,
    results: [],
    resultsError: '',
    profileError: '',
    error: '',
  })
  const [retryToken, setRetryToken] = useState(0)

  useEffect(() => {
    if (!enabled) {
      setState({ status: 'idle', profile: null, results: [], resultsError: '', profileError: '', error: '' })
      return undefined
    }
    let active = true
    setState((prev) => ({ ...prev, status: 'loading', resultsError: '', profileError: '', error: '' }))
    Promise.allSettled([request(FIT_PROFILE_PATH), request(FIT_RESULTS_PATH)]).then(([profileResult, resultsResult]) => {
      if (!active) return
      const profile = profileResult.status === 'fulfilled' ? profileResult.value : null
      const results = resultsResult.status === 'fulfilled' && Array.isArray(resultsResult.value)
        ? resultsResult.value : []
      const resultsError = resultsResult.status === 'rejected'
        ? (resultsResult.reason?.message || '加载成绩记录失败。') : ''
      const profileError = profileResult.status === 'rejected'
        ? (profileResult.reason?.message || '加载个人资料失败。') : ''
      setState({
        status: 'done',
        profile,
        results,
        resultsError,
        profileError,
        error: resultsError || profileError,
      })
    })
    return () => { active = false }
  }, [enabled, retryToken])

  const retry = useCallback(() => setRetryToken((token) => token + 1), [])
  const loading = Boolean(enabled) && state.status !== 'done'
  return {
    loading,
    profile: state.profile,
    results: state.results,
    resultsError: state.resultsError,
    profileError: state.profileError,
    error: state.error,
    retry,
  }
}
