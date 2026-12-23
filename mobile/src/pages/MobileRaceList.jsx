import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Combobox, SearchField, Spinner } from 'glisse'
import MobileRaceCard from '../components/MobileRaceCard'
import MobileBottomBar from '../components/MobileBottomBar'
import MobileRaceDateFilter from '../components/MobileRaceDateFilter'
import { request } from '../api'

const PAGE_SIZE = 20

const STATUS_LABELS = {
  all: '全部状态',
  open: '报名中',
  soon: '即将开放',
  closed: '已截止',
  full: '名额已满',
}

const STATUS_OPTIONS = Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))

export default function MobileRaceList({ snapshotRef }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const query = searchParams.get('q') || ''
  const activeType = searchParams.get('type') === 'marathon' ? 'marathon' : 'trail'
  const status = searchParams.get('status')
  const activeStatus = Object.hasOwn(STATUS_LABELS, status) ? status : 'open'
  const dateFrom = searchParams.get('dateFrom') || ''
  const dateTo = searchParams.get('dateTo') || ''

  function setFilter(key, value, defaultValue) {
    const next = new URLSearchParams(searchParams)
    if (value && value !== defaultValue) next.set(key, value)
    else next.delete(key)
    setSearchParams(next, { replace: true })
  }

  function setDateRange(from, to) {
    const next = new URLSearchParams(searchParams)
    for (const [key, value] of [['dateFrom', from], ['dateTo', to]]) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    setSearchParams(next, { replace: true })
  }

  const filters = new URLSearchParams({ type: activeType, limit: PAGE_SIZE })
  if (activeStatus !== 'all') filters.set('status', activeStatus)
  if (query.trim()) filters.set('q', query.trim())
  if (dateFrom) filters.set('dateFrom', dateFrom)
  if (dateTo) filters.set('dateTo', dateTo)
  const requested = {
    filterQuery: filters.toString(),
    type: activeType,
    typeLabel: activeType === 'trail' ? '越野赛' : '马拉松',
    statusLabel: activeStatus === 'all' ? '' : STATUS_LABELS[activeStatus],
    query: query.trim(),
    hasDateRange: Boolean(dateFrom || dateTo),
  }
  const [visible, setVisible] = useState(requested)
  const switching = requested.filterQuery !== visible.filterQuery

  function showRequested() {
    if (requested.type !== visible.type) {
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
    setVisible(requested)
  }

  function handleTab(value) {
    if (value === 'saved') navigate('/my-races')
    else setFilter('type', value, 'trail')
  }

  return (
    <div className="mobile-list-page">
      <div className="mobile-search-row">
        <SearchField
          className="mobile-top-search"
          aria-label="搜索赛事关键词"
          placeholder="搜索赛事名称、城市或组别…"
          value={query}
          onValueChange={(value) => setFilter('q', value)}
        />
      </div>

      <div className="mobile-race-filters">
        <MobileRaceDateFilter dateFrom={dateFrom} dateTo={dateTo} onApply={setDateRange} />
        <Combobox
          className="mobile-status-combobox"
          items={STATUS_OPTIONS}
          value={activeStatus}
          onValueChange={(value) => setFilter('status', value, 'open')}
          aria-label="按报名状态筛选"
          aria-autocomplete="none"
          readOnly
          inputMode="none"
          size="sm"
        />
      </div>

      {/* Keep the current feed mounted while the next filter loads. */}
      {(switching ? [visible, requested] : [visible]).map((filter) => {
        const pending = filter.filterQuery !== visible.filterQuery
        return (
          <div
            key={filter.filterQuery}
            className="mobile-feed-view"
            hidden={pending}
            inert={switching && !pending}
          >
            <RaceFeed
              filter={filter}
              visible={!switching}
              snapshotRef={snapshotRef}
              onReady={pending ? showRequested : undefined}
              onClearSearch={() => setFilter('q', '')}
            />
          </div>
        )
      })}
      <span className="mobile-sr-only" role="status">{switching ? '正在更新赛事…' : ''}</span>

      <MobileBottomBar
        showSearch={false}
        value={activeType}
        onValueChange={handleTab}
        query={query}
        onQueryChange={(value) => setFilter('q', value)}
      />
    </div>
  )
}

function RaceFeed({ snapshotRef, filter, visible, onReady, onClearSearch }) {
  const { filterQuery, typeLabel, statusLabel, query, hasDateRange } = filter
  const { key: locationKey } = useLocation()
  const navigate = useNavigate()
  const sentinel = useRef(null)
  const [snapshot] = useState(() => {
    const saved = snapshotRef.current
    if (saved?.locationKey === locationKey && saved.filterQuery === filterQuery) return saved
    return null
  })
  const [expandedId, setExpandedId] = useState(snapshot?.expandedId ?? null)
  const [batch, setBatch] = useState(snapshot?.batch ?? { offset: 0 })
  const [result, setResult] = useState(snapshot?.result ?? { races: [] })
  const { races, hasMore, error } = result
  const loading = result.batch !== batch

  useLayoutEffect(() => {
    if (snapshot) window.scrollTo({ top: snapshot.scrollY, behavior: 'instant' })
  }, [snapshot])

  useEffect(() => {
    if (!loading) return
    const controller = new AbortController()
    request(`races?${filterQuery}&offset=${batch.offset}`, { signal: controller.signal }).then(
      (page) => {
        if (controller.signal.aborted) return
        setResult((previous) => {
          const knownIds = new Set(previous.races.map((race) => race.id))
          return {
            races: [...previous.races, ...page.races.filter((race) => !knownIds.has(race.id))],
            hasMore: page.hasMore,
            nextOffset: batch.offset + page.races.length,
            batch,
          }
        })
      },
      (error) => {
        if (!controller.signal.aborted)
          setResult((previous) => ({ ...previous, error, batch }))
      },
    )
    return () => controller.abort()
  }, [batch, filterQuery, loading])

  useLayoutEffect(() => {
    if (!loading) onReady?.()
  }, [loading, onReady])

  useEffect(() => {
    if (!visible || loading || error || !hasMore || !sentinel.current) return
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      setBatch({ offset: result.nextOffset })
    }, { rootMargin: '0px 0px -76px 0px' })
    observer.observe(sentinel.current)
    return () => observer.disconnect()
  }, [visible, loading, error, hasMore, result.nextOffset])

  function openDetail(id) {
    snapshotRef.current = { locationKey, filterQuery, scrollY: window.scrollY, expandedId, batch, result }
    navigate(`/races/${id}`, { state: { fromRaceList: true } })
  }

  return (
    <>
      {query && (
        <div className="mobile-search-banner">
          <span>检索关键词：<b>{query}</b></span>
          {!loading && !error && (
            <span>{hasMore ? `已显示 ${races.length} 条` : `${races.length} 条结果`}</span>
          )}
        </div>
      )}

      {races.length > 0 && (
        <div className="mobile-race-feed">
          {races.map((race) => (
            <MobileRaceCard
              key={race.id}
              race={race}
              expanded={expandedId === race.id}
              onToggle={(id) => setExpandedId((previous) => previous === id ? null : id)}
              onOpenDetail={openDetail}
            />
          ))}
        </div>
      )}

      {loading ? (
        races.length ? (
          <div className="mobile-feed-status" role="status">
            <Spinner size="sm" aria-hidden="true" />
            正在获取更多赛事…
          </div>
        ) : (
          <div className="mobile-empty-state" role="status">正在加载赛事…</div>
        )
      ) : error ? (
        <div className="mobile-empty-state" role="alert">
          <p>{error.message}</p>
          <button type="button" className="mobile-retry-btn" onClick={() => setBatch({ offset: batch.offset })}>
            重新加载
          </button>
        </div>
      ) : races.length === 0 ? (
        <div className="mobile-empty-state">
          <p>
            {hasDateRange && '所选日期内'}
            {query
              ? `未找到与“${query}”相关的${typeLabel}`
              : statusLabel
                ? `暂无${statusLabel}的${typeLabel}`
                : `暂无${typeLabel}数据`}
          </p>
          {query && (
            <button type="button" className="mobile-retry-btn" onClick={onClearSearch}>
              清空搜索
            </button>
          )}
        </div>
      ) : hasMore ? (
        <div ref={sentinel} className="mobile-feed-sentinel" aria-hidden="true" />
      ) : (
        <div className="mobile-feed-status" role="status">已加载全部赛事</div>
      )}
    </>
  )
}
