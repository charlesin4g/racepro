import { useEffect, useRef, useState } from 'react'
import { request } from '../api'

const PAGE_SIZE = 100
const inFlight = new Map()

function pageUrl(offset, today) {
  const params = new URLSearchParams({
    limit: String(PAGE_SIZE),
    offset: String(offset),
    summary: offset === 0 ? '1' : '0',
    today,
  })
  return 'races?' + params
}

function fetchPage(offset, today) {
  const key = `${today}:${offset}`
  if (!inFlight.has(key)) {
    inFlight.set(key, request(pageUrl(offset, today)).finally(() => {
      inFlight.delete(key)
    }))
  }
  return inFlight.get(key)
}

export const todayString = () => new Date().toLocaleDateString('sv-SE')

/** Loads real /api/v1/races pages, dedupes in-flight requests and exposes the global summary. */
export function useRaceFeed(onSummary) {
  const today = todayString()
  const [feed, setFeed] = useState({ races: [], offset: 0, hasMore: true, summary: null })
  const [pendingOffset, setPendingOffset] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [retryToken, setRetryToken] = useState(0)
  const onSummaryRef = useRef(onSummary)
  onSummaryRef.current = onSummary

  useEffect(() => {
    let active = true
    setLoading(true)
    fetchPage(pendingOffset, today).then(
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
  }, [pendingOffset, today, retryToken])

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
    setPendingOffset(feed.offset)
    setRetryToken((token) => token + 1)
  }

  return { ...feed, loading, error, sentinelRef, loadMore, retry }
}
