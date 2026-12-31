import { useEffect, useRef, useState } from 'react'
import { request } from '../apiClient.js'

const PAGE_SIZE = 100
const MS_PER_DAY = 86400000
export const DEFAULT_RANGE = '7'
const inFlight = new Map()

// API 客户端不含 JSX，静态导入后可让本文件在 Node 测试中直接导入。
function apiRequest(path) {
  return request(path)
}

function pageUrl(offset, today, openNow) {
  const params = new URLSearchParams({
    limit: String(PAGE_SIZE),
    offset: String(offset),
    ...(openNow
      ? { openNow: '1' }
      : { summary: offset === 0 ? '1' : '0', today }),
  })
  return 'races?' + params
}

/** 全局统计单独查询，兼容 openNow=1（后端该分支提前返回，不附带 summary）。 */
export function summaryPageUrl(today) {
  return 'races?' + new URLSearchParams({
    limit: '1',
    offset: '0',
    summary: '1',
    today,
  })
}

/** 正在报名的全局分页查询（与后端 summary.open 同一口径，不受首页 feed 首屏 100 条限制）。 */
export function openPageUrl(offset) {
  return 'races?' + new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset), openNow: '1' })
}

/** 「未来 N 天」按含今天的 N 个自然日计算，上界为 today + N - 1。 */
export function rangeEndDate(today, range) {
  if (range === 'all') return null
  const days = Number(range)
  if (!Number.isInteger(days) || days < 1) return null
  const [y, m, d] = String(today || '').split('-').map(Number)
  if (!y || !m || !d) return null
  return new Date(Date.UTC(y, m - 1, d) + (days - 1) * MS_PER_DAY).toISOString().slice(0, 10)
}

/** 按比赛日期范围后端过滤并排序，避免被默认 feed 首屏截断。 */
export function calendarPageUrl(from, to, offset) {
  return 'races?' + new URLSearchParams({
    limit: String(PAGE_SIZE),
    offset: String(offset),
    dateFrom: from,
    dateTo: to,
    sort: 'date',
  })
}

function fetchPage(offset, today, openNow, fetcher = apiRequest) {
  const key = `${openNow ? 'openNow' : 'all'}:${today}:${offset}`
  if (fetcher !== apiRequest) return fetcher(pageUrl(offset, today, openNow))
  if (!inFlight.has(key)) {
    inFlight.set(key, apiRequest(pageUrl(offset, today, openNow)).finally(() => {
      inFlight.delete(key)
    }))
  }
  return inFlight.get(key)
}

export const todayString = () => new Date().toLocaleDateString('sv-SE')

/** Loads real /api/v1/races pages, dedupes in-flight requests and exposes the global summary. */
export function useRaceFeed(onSummary, { openNow = false, fetcher = apiRequest } = {}) {
  const today = todayString()
  const scopeKey = `${today}:${openNow ? 'openNow' : 'all'}`
  const [feed, setFeed] = useState({ races: [], offset: 0, hasMore: true, summary: null })
  const [pendingOffset, setPendingOffset] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [retryToken, setRetryToken] = useState(0)
  const onSummaryRef = useRef(onSummary)
  onSummaryRef.current = onSummary
  const fetcherRef = useRef(fetcher)
  fetcherRef.current = fetcher
  const scopeRef = useRef(scopeKey)

  useEffect(() => {
    let active = true
    const scopeChanged = scopeRef.current !== scopeKey
    if (scopeChanged) {
      scopeRef.current = scopeKey
      setFeed({ races: [], offset: 0, hasMore: true, summary: null })
      setLoading(true)
      setError(null)
      if (pendingOffset !== 0) {
        // 先回到新范围的第一页，避免用旧范围的 offset 继续请求。
        setPendingOffset(0)
        return () => { active = false }
      }
    }
    setLoading(true)
    setError(null)
    fetchPage(pendingOffset, today, openNow, fetcherRef.current).then(
      (page) => {
        if (!active) return
        if (page.hasMore && page.races.length === 0) {
          setError(new Error('赛事分页数据异常，请重试。'))
          setLoading(false)
          return
        }
        setFeed((previous) => ({
          races: [
            ...previous.races,
            ...page.races.filter((race) => !previous.races.some((r) => r.id === race.id)),
          ],
          offset: pendingOffset + page.races.length,
          hasMore: page.hasMore,
          summary: page.summary || previous.summary,
        }))
        if (page.summary) onSummaryRef.current?.(page.summary)
        setLoading(false)
      },
      (error) => {
        if (!active) return
        setError(error)
        setLoading(false)
      },
    )
    return () => { active = false }
  }, [pendingOffset, today, openNow, retryToken])

  const sentinelRef = useRef(null)
  useEffect(() => {
    if (loading || error || !feed.hasMore || !sentinelRef.current) return
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      setPendingOffset(feed.offset)
    }, { rootMargin: '0px' })
    observer.observe(sentinelRef.current)
    return () => observer.disconnect()
  }, [loading, error, feed.hasMore, feed.offset])

  const loadMore = () => {
    if (loading || error || !feed.hasMore) return
    setPendingOffset(feed.offset)
  }

  const retry = () => {
    setError(null)
    setRetryToken((token) => token + 1)
  }

  return { ...feed, loading, error, sentinelRef, loadMore, retry }
}

/** 加载用于统计卡片与截止提醒的全局 summary，与列表筛选解耦。 */
export function useRaceSummary({ fetcher = apiRequest } = {}) {
  const today = todayString()
  const [summary, setSummary] = useState(null)
  const [retryToken, setRetryToken] = useState(0)
  const fetcherRef = useRef(fetcher)
  fetcherRef.current = fetcher

  useEffect(() => {
    let active = true
    fetcherRef.current(summaryPageUrl(today)).then(
      (page) => { if (active) setSummary(page.summary || null) },
      () => {},
    )
    return () => { active = false }
  }, [today, retryToken])

  return { summary, retry: () => setRetryToken((token) => token + 1) }
}

/** 独立加载后端「正在报名」分页，支持按需翻页且与 summary.open 口径一致。 */
export function useOpenRaces({ fetcher = apiRequest } = {}) {
  const [state, setState] = useState({ races: [], offset: 0, total: null, hasMore: true })
  const [pendingOffset, setPendingOffset] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [retryToken, setRetryToken] = useState(0)
  const fetcherRef = useRef(fetcher)
  fetcherRef.current = fetcher

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)
    fetcherRef.current(openPageUrl(pendingOffset)).then(
      (page) => {
        if (!active) return
        setState((previous) => ({
          races: [
            ...previous.races,
            ...page.races.filter((race) => !previous.races.some((r) => r.id === race.id)),
          ],
          offset: pendingOffset + page.races.length,
          total: page.total ?? null,
          hasMore: page.hasMore,
        }))
        setLoading(false)
      },
      (error) => {
        if (!active) return
        setError(error)
        setLoading(false)
      },
    )
    return () => { active = false }
  }, [pendingOffset, retryToken])

  return {
    ...state,
    loading,
    error,
    loadMore: () => {
      if (!loading && !error && state.hasMore) setPendingOffset(state.offset)
    },
    retry: () => {
      setError(null)
      setRetryToken((token) => token + 1)
    },
  }
}

/** 按日期范围加载赛历；range='all' 时由调用方直接使用首页 feed。 */
export function useCalendarRaces(range, from, to, { fetcher = apiRequest } = {}) {
  const bounded = range !== 'all'
  const key = bounded ? `${range}:${from}:${to}` : 'all'
  const [state, setState] = useState({ key: '', races: [], offset: 0, total: null, hasMore: true })
  const [pending, setPending] = useState({ key, offset: 0 })
  const [loading, setLoading] = useState(bounded)
  const [error, setError] = useState(null)
  const [retryToken, setRetryToken] = useState(0)
  const fetcherRef = useRef(fetcher)
  fetcherRef.current = fetcher
  const keyRef = useRef(key)

  useEffect(() => {
    if (!bounded) {
      keyRef.current = 'all'
      setState({ key: 'all', races: [], offset: 0, total: null, hasMore: true })
      setError(null)
      setLoading(false)
      if (pending.key !== 'all' || pending.offset !== 0) setPending({ key: 'all', offset: 0 })
      return undefined
    }
    let active = true
    const keyChanged = keyRef.current !== key
    keyRef.current = key
    setLoading(true)
    setError(null)
    if (keyChanged) {
      setState({ key, races: [], offset: 0, total: null, hasMore: true })
    }
    if (keyChanged && (pending.key !== key || pending.offset !== 0)) {
      // 切范围后丢弃旧范围遗留的翻页偏移，回到第一页；由下一次 effect 拉取。
      setPending({ key, offset: 0 })
      return () => { active = false }
    }
    const offset = keyChanged || pending.key !== key ? 0 : pending.offset
    fetcherRef.current(calendarPageUrl(from, to, offset)).then(
      (page) => {
        if (!active) return
        setState((previous) => {
          const base = previous.key === key ? previous.races : []
          return {
            key,
            races: [
              ...base,
              ...page.races.filter((race) => !base.some((r) => r.id === race.id)),
            ],
            offset: offset + page.races.length,
            total: page.total ?? null,
            hasMore: page.hasMore,
          }
        })
        setLoading(false)
      },
      (error) => {
        if (!active) return
        setError(error)
        setLoading(false)
      },
    )
    return () => { active = false }
  }, [bounded, key, from, to, pending, retryToken])

  return {
    ...state,
    loading,
    error,
    loadMore: () => {
      if (bounded && !loading && !error && state.key === key && state.hasMore)
        setPending({ key, offset: state.offset })
    },
    retry: () => {
      setError(null)
      setRetryToken((token) => token + 1)
    },
  }
}
