import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Combobox, SearchField, Spinner } from 'glisse'
import '../mobile-race-fit.css'
import MobileRaceCard from '../components/MobileRaceCard'
import MobileBottomBar from '../components/MobileBottomBar'
import MobileRaceDateFilter from '../components/MobileRaceDateFilter'
import { request } from '../api'
import { useMobileAuth } from '../auth'
import {
  FIT_DISCLAIMER,
  FIT_EMPTY_LINKS,
  FIT_LOADING_TEXT,
  FIT_REFERENCE_NOTE,
  FIT_SORTED_TEXT,
  FIT_TOGGLE_LABEL,
  FIT_TOGGLE_TITLE,
  applyFitOrder,
  buildFitMap,
  fitAvailability,
  fitErrorNotice,
  fitListState,
} from '../raceFitUi'
import useFitInputs from '../useFitInputs'
import { useDocumentTitle } from '../useDocumentTitle'

const PAGE_SIZE = 20
const SEARCH_DEBOUNCE_MS = 280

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
  useDocumentTitle('赛事广场')
  const query = searchParams.get('q') || ''
  const activeType = searchParams.get('type') === 'marathon' ? 'marathon' : 'trail'
  const status = searchParams.get('status')
  const activeStatus = Object.hasOwn(STATUS_LABELS, status) ? status : 'open'
  const dateFrom = searchParams.get('dateFrom') || ''
  const dateTo = searchParams.get('dateTo') || ''

  const [draftQuery, setDraftQuery] = useState(query)
  const searchParamsRef = useRef(searchParams)
  searchParamsRef.current = searchParams
  const debounceRef = useRef(0)
  const composingRef = useRef(false)

  // 适配度「按我的水平」：仅登录跑者可用；开启时才请求 GET profile 与 GET results 各一次。
  const { isLoggedIn, role } = useMobileAuth()
  const canUseFit = isLoggedIn && role === 'runner'
  const [fitMode, setFitMode] = useState(false)
  const fitEnabled = fitMode && canUseFit
  const fitInputs = useFitInputs(fitEnabled)
  const fitAvailabilityInfo = useMemo(
    () => fitAvailability({ loggedIn: canUseFit, profile: fitInputs.profile, results: fitInputs.results }),
    [canUseFit, fitInputs.profile, fitInputs.results],
  )
  const fitState = fitListState({
    enabled: fitEnabled,
    loading: fitInputs.loading,
    error: fitInputs.error,
    availability: fitAvailabilityInfo,
  })
  const fitErrorText = fitInputs.error
    ? fitErrorNotice({ resultsError: fitInputs.resultsError, profileError: fitInputs.profileError })
    : ''
  const fitStatusText = fitState === 'loading'
    ? FIT_LOADING_TEXT
    : fitState === 'error'
      ? fitErrorText
      : `${FIT_SORTED_TEXT}${FIT_DISCLAIMER}${FIT_REFERENCE_NOTE}`

  useEffect(() => {
    setDraftQuery(query)
    window.clearTimeout(debounceRef.current)
  }, [query])

  useEffect(() => () => window.clearTimeout(debounceRef.current), [])

  function applySearchParams(mutate) {
    const next = new URLSearchParams(searchParamsRef.current)
    mutate(next)
    searchParamsRef.current = next
    setSearchParams(next, { replace: true })
  }

  function setFilter(key, value, defaultValue) {
    applySearchParams((next) => {
      if (value && value !== defaultValue) next.set(key, value)
      else next.delete(key)
    })
  }

  function setDateRange(from, to) {
    applySearchParams((next) => {
      for (const [key, value] of [['dateFrom', from], ['dateTo', to]]) {
        if (value) next.set(key, value)
        else next.delete(key)
      }
    })
  }

  function commitSearch(value) {
    const next = value.trim()
    setFilter('q', next)
  }

  function scheduleSearchCommit(value) {
    window.clearTimeout(debounceRef.current)
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = 0
      commitSearch(value)
    }, SEARCH_DEBOUNCE_MS)
  }

  function handleSearchChange(value) {
    setDraftQuery(value)
    if (composingRef.current) return
    if (!value) {
      window.clearTimeout(debounceRef.current)
      commitSearch('')
      return
    }
    scheduleSearchCommit(value)
  }

  function handleCompositionStart() {
    composingRef.current = true
    window.clearTimeout(debounceRef.current)
  }

  function handleCompositionEnd(event) {
    composingRef.current = false
    const value = event.currentTarget.value
    setDraftQuery(value)
    if (!value) {
      commitSearch('')
      return
    }
    scheduleSearchCommit(value)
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
    if (requested.filterQuery !== visible.filterQuery) {
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
    setVisible(requested)
  }

  function handleTab(value) {
    if (value === 'saved') navigate('/my-races')
    else if (value === 'training') navigate('/training')
    else setFilter('type', value, 'trail')
  }

  return (
    <div className="mobile-list-page">
      <h1 className="mobile-sr-only">赛事广场</h1>
      <div className="mobile-search-row">
        <SearchField
          className="mobile-top-search"
          aria-label="搜索赛事关键词"
          placeholder="搜索赛事名称、城市或组别…"
          value={draftQuery}
          onValueChange={handleSearchChange}
          onCompositionStart={handleCompositionStart}
          onCompositionEnd={handleCompositionEnd}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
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

      {canUseFit && (
        <div className="mobile-fit-control">
          <button
            type="button"
            className={`mobile-fit-toggle${fitMode ? ' is-on' : ''}`}
            aria-pressed={fitMode}
            title={FIT_TOGGLE_TITLE}
            onClick={() => setFitMode((value) => !value)}
          >
            {FIT_TOGGLE_LABEL}
          </button>
        </div>
      )}

      {canUseFit && fitMode && (
        fitState === 'empty' || fitState === 'limited' ? (
          <div className="mobile-fit-mode-bar is-empty" role="note">
            <p>{fitAvailabilityInfo.message}</p>
            <div className="mobile-fit-links">
              {fitAvailabilityInfo.showProfileLink && (
                <Link className="mobile-btn" to="/profile">{FIT_EMPTY_LINKS.profile}</Link>
              )}
              {fitAvailabilityInfo.showMyRacesLink && (
                <Link className="mobile-btn" to="/my-races">{FIT_EMPTY_LINKS.myRaces}</Link>
              )}
            </div>
          </div>
        ) : (
          <div
            className="mobile-fit-mode-bar"
            role={fitState === 'error' ? 'alert' : 'status'}
            aria-live="polite"
          >
            <p>{fitStatusText}</p>
          </div>
        )
      )}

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
              fitEnabled={fitEnabled}
              fitState={fitState}
              fitProfile={fitInputs.profile}
              fitResults={fitInputs.results}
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

function RaceFeed({
  snapshotRef,
  filter,
  visible,
  onReady,
  onClearSearch,
  fitEnabled = false,
  fitState = 'off',
  fitProfile = null,
  fitResults = [],
}) {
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

  // 「按我的水平」只对当前已加载集合做稳定排序（分页追加后新卡片同样参与）；
  // 关闭开关或非 ready 状态时保持原顺序。
  const fitByRace = useMemo(() => {
    if (!fitEnabled || fitState !== 'ready') return null
    return buildFitMap(races, { profile: fitProfile, results: fitResults })
  }, [fitEnabled, fitState, races, fitProfile, fitResults])
  const visibleRaces = useMemo(
    () => (fitByRace ? applyFitOrder(races, fitByRace) : races),
    [fitByRace, races],
  )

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
    navigate(`/races/${encodeURIComponent(id)}`, { state: { fromRaceList: true } })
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
          {visibleRaces.map((race) => (
            <MobileRaceCard
              key={race.id}
              race={race}
              expanded={expandedId === race.id}
              onToggle={(id) => setExpandedId((previous) => previous === id ? null : id)}
              onOpenDetail={openDetail}
              fit={fitByRace ? fitByRace.get(race.id) : null}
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
        <div className="mobile-empty-state" role="status">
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
