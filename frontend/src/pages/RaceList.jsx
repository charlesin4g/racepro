import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import RaceCard from '../components/RaceCard'
import Dropdown from '../components/Dropdown'
import {
  IconAlert,
  IconChevronDown,
  IconFilter,
  IconGrid,
  IconPin,
  IconX,
} from '../components/Icons'
import {
  DEFAULT_STATUSES,
  STATUS_FILTERS,
  resolveStatuses,
  statusSearchParam,
  useOpenNowFeed,
} from '../data/raceStatusFilter'
import { todayString, useRaceFeed, useRaceSummary } from '../hooks/useRaceFeed'
import { useLiquidSeg } from '../hooks/useLiquidSeg'
import { useApp } from '../context/AppContext'
import { useCompareEntries } from '../hooks/useCompare.js'
import { useFitResults } from '../hooks/useFitResults.js'
import { clearCompare, removeCompareRace, toggleCompareRace } from '../data/compareStore.js'
import { compareLimitMessage, MAX_COMPARE_RACES } from '../data/raceCompare.js'
import { FIT_DISCLAIMER, FIT_REFERENCE_NOTE, fitAvailability, fitSortKey, summarizeRaceFit } from '../data/raceFit.js'
import RaceCompareBar from '../components/RaceCompareBar'
import RaceCompareDialog from '../components/RaceCompareDialog'
import CompareModeToggle from '../components/CompareModeToggle'

const localDay = (d) => new Date(d).toLocaleDateString('sv-SE')
const deadline = (r) =>
  r.deadline.match(/\d{4}-\d{2}-\d{2}/)?.[0] || '9999-12-31'
const statusFilters = STATUS_FILTERS

function distanceInKm(text) {
  text = (text || '').trim()
  const value = parseFloat(text)
  if (Number.isNaN(value)) return 0
  return text.includes('英里')
    ? value * 1.609
    : /(?:米|[0-9 ]m)$/i.test(text)
      ? value / 1000
      : value
}

export default function RaceList() {
  const today = todayString()
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const searchInputRef = useRef(null)
  const query = searchParams.get('q') || ''
  const statuses = useMemo(() => resolveStatuses(searchParams), [searchParams])
  const openNow = useOpenNowFeed(statuses)
  const { summary } = useRaceSummary()
  const feed = useRaceFeed(undefined, { openNow })
  const races = feed.races
  const isNew = (r) => r.created && localDay(r.created) === today
  const stats = {
    races: [
      { label: '收录赛事', n: summary ? summary.total : '—', filter: 'all', tone: '' },
      { label: '报名中', n: summary ? summary.open : '—', filter: 'open', tone: 'cta' },
      { label: '今日新增', n: summary ? summary.today : '—', filter: 'today', tone: '' },
    ],
  }
  const upcomingDeadlines = summary
    ? summary.upcoming.map((item) => ({
        date: item.date.replace('-', '/'),
        raceId: item.id,
        title: item.title,
      }))
    : races
        .filter((r) => r.status === 'open')
        .filter((r) => deadline(r) >= today && deadline(r) !== '9999-12-31')
        .sort((a, b) => deadline(a).localeCompare(deadline(b)))
        .slice(0, 4)
        .map((r) => ({
          date: deadline(r).slice(5, 7) + '/' + deadline(r).slice(-2),
          raceId: r.id,
          title: r.name,
        }))

  const [draft, setDraft] = useState(query)
  const composingRef = useRef(false)
  const committedRef = useRef(query)

  useEffect(() => {
    if (composingRef.current) return
    setDraft(query)
    committedRef.current = query
  }, [query])

  useEffect(() => {
    if (!location.state?.focusSearch) return
    searchInputRef.current?.focus()
    searchInputRef.current?.scrollIntoView({ block: 'center' })
  }, [location.key, location.state])

  function commitSearch(value) {
    if (value === committedRef.current) return
    committedRef.current = value
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      if (value) next.set('q', value)
      else next.delete('q')
      return next
    }, { replace: true })
  }

  function commitStatuses(nextStatuses) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      const value = statusSearchParam(nextStatuses)
      if (value === null) next.delete('status')
      else next.set('status', value)
      return next
    })
  }

  const [type, setType] = useState('all')
  const segRef = useLiquidSeg(type)
  const [region, setRegion] = useState('all')
  const [distance, setDistance] = useState('all')
  const [sort, setSort] = useState('deadline')
  const [deadlinesOpen, setDeadlinesOpen] = useState(false)
  const { isLoggedIn, role, profile } = useApp()
  const canUseFit = isLoggedIn && role === 'runner'
  const [fitMode, setFitMode] = useState(false)
  const fitEnabled = fitMode && canUseFit
  const fitResults = useFitResults(fitEnabled)
  const compareEntries = useCompareEntries()
  const compareIds = useMemo(() => compareEntries.map((entry) => entry.raceId), [compareEntries])
  const [compareOpen, setCompareOpen] = useState(false)
  const [compareNotice, setCompareNotice] = useState('')
  // 对比模式：默认关闭，卡片上的对比勾选框只在进入模式后出现；退出模式保留已选。
  const [compareMode, setCompareMode] = useState(false)

  function handleCompareToggle(race) {
    setCompareNotice('')
    const result = toggleCompareRace(race)
    if (result?.ok === false) setCompareNotice(result.message || compareLimitMessage(MAX_COMPARE_RACES))
  }


  const regions = useMemo(
    () => [...new Set([...races, ...(summary?.focusRaces || [])].map((r) => r.region))],
    [races, summary],
  )

  const matchStatus = (race, status) => {
    if (status === 'open') return race.status === 'open'
    if (status === 'soon') return race.status === 'soon'
    if (status === 'today') return isNew(race)
    if (status === 'closed') return ['closed', 'full'].includes(race.status)
    return true
  }

  const toggleStatus = (value) => {
    commitStatuses(statuses.includes(value)
      ? statuses.filter((s) => s !== value)
      : [...statuses, value])
  }

  const activeStat = statuses.length === 1 ? statuses[0] : ''
  const allPressed = statuses.length === 0 || statuses.length === statusFilters.length
  const toggleStat = (filter) => {
    if (filter === 'all') {
      if (type === 'all' && region === 'all' && distance === 'all' && !query && allPressed)
        return
      setType('all')
      setRegion('all')
      setDistance('all')
      commitStatuses([])
      clearSearch()
      return
    }
    if (activeStat === filter) {
      toggleStatus(filter)
      return
    }
    const update = () => {
      setType('all')
      setRegion('all')
      setDistance('all')
      commitStatuses([filter])
      clearSearch()
    }
    if (typeof document.startViewTransition === 'function')
      document.startViewTransition(() => flushSync(update))
    else update()
  }

  const filtered = useMemo(() => {
    const allStatuses = statuses.length === 0 || statuses.length === statusFilters.length

    const keyword = query.trim().toLowerCase()
    const result = races.filter((race) => {
      if (type !== 'all' && race.type !== type) return false
      // 全选状态时不限制状态，未全选时按勾选项过滤
      if (!allStatuses && !statuses.some((s) => matchStatus(race, s)))
        return false
      if (region !== 'all' && race.region !== region) return false
      if (
        distance !== 'all' &&
        !race.groups.some((g) => {
          const km = distanceInKm(g.distance || race.distanceShort)
          return (
            km > 0 &&
            (distance === 'short'
              ? km <= 50
              : distance === 'mid'
                ? km > 50 && km <= 100
                : km > 100)
          )
        })
      )
        return false
      if (keyword) {
        const haystack =
          `${race.name} ${race.location} ${race.region} ${race.source} ${race.type === 'trail' ? '越野' : '马拉松'}`.toLowerCase()
        if (!haystack.includes(keyword)) return false
      }
      return true
    })
    if (sort === 'date') result.sort((a, b) => a.date.localeCompare(b.date))
    else if (sort === 'name')
      result.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
    else result.sort((a, b) => deadline(a).localeCompare(deadline(b)))
    return result
  }, [type, statuses, region, distance, query, sort, races, today])

  const fitByRace = useMemo(() => {
    if (!fitEnabled) return null
    const map = new Map()
    for (const race of filtered) {
      map.set(race.id, summarizeRaceFit({ race, profile, results: fitResults.results, loggedIn: true }))
    }
    return map
  }, [fitEnabled, filtered, profile, fitResults.results])

  const fitAvailabilityInfo = useMemo(
    () => fitAvailability({ loggedIn: canUseFit, profile, results: fitResults.results }),
    [canUseFit, profile, fitResults.results],
  )
  const fitState = !fitEnabled
    ? 'off'
    : fitResults.loading
      ? 'loading'
      : fitResults.error
        ? 'error'
        : fitAvailabilityInfo.state

  const visibleRaces = useMemo(() => {
    if (!fitEnabled || !fitByRace || fitState !== 'ready') return filtered
    // 按「推荐 → 可挑战 → 进阶」，同档按综合分排序；无结论排最后，同分保持原顺序。
    return [...filtered].sort((a, b) => fitSortKey(fitByRace.get(a.id)) - fitSortKey(fitByRace.get(b.id)))
  }, [fitEnabled, fitByRace, fitState, filtered])

  // Keep searching successive pages when the current filters have no matches.
  // Stop on errors so retry remains explicit and a failing request is not repeated.
  useEffect(() => {
    if (!filtered.length && !feed.loading && !feed.error && feed.hasMore) feed.loadMore()
  }, [filtered.length, feed.loading, feed.error, feed.hasMore, feed.offset])

  function clearSearch() {
    setDraft('')
    commitSearch('')
  }

  return (
    <>
      <section className="hero home-hero">
        <div>
          <span className="eyebrow">
            <IconGrid size={12} /> RacePro · 赛事广场
          </span>
          <h1>发现你的下一场赛事</h1>
          <p>越野与马拉松报名信息一站聚合，截止前不错过任何一场。</p>
        </div>
        <div className="stats">
          {stats.races.map(({ n, label, filter, tone }) => {
            const pressed = filter === 'all'
              ? allPressed && type === 'all' && region === 'all' && distance === 'all' && !query
              : activeStat === filter
            return (
              <button
                type="button"
                className={`stat ${tone}${pressed ? ' selected' : ''}`}
                key={label}
                aria-pressed={pressed}
                aria-label={`${label}：${n} 场，点击${pressed ? '取消筛选' : '筛选'}`}
                onClick={() => toggleStat(filter)}
              >
                <div className="n">{n}</div>
                <div className="l">{label}</div>
              </button>
            )
          })}
        </div>
      </section>

      <div className="compact-search">
        <input
          ref={searchInputRef}
          type="search"
          aria-label="搜索赛事或城市"
          placeholder="搜索赛事、城市或来源"
          value={draft}
          onChange={(e) => {
            const value = e.target.value
            setDraft(value)
            if (e.nativeEvent.isComposing || composingRef.current) return
            commitSearch(value)
          }}
          onCompositionStart={() => { composingRef.current = true }}
          onCompositionUpdate={() => { composingRef.current = true }}
          onCompositionEnd={(e) => {
            composingRef.current = false
            const value = e.currentTarget.value
            setDraft(value)
            commitSearch(value)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || composingRef.current) return
            if (e.key === 'Enter') commitSearch(e.currentTarget.value)
          }}
        />
      </div>
      <section className="filters">
        <div className="seg seg-liquid" role="group" aria-label="赛事类型" ref={segRef}>
          {[
            ['all', '全部'],
            ['trail', '越野'],
            ['marathon', '马拉松'],
          ].map(([value, label]) => (
            <button
              type="button"
              key={value}
              className={type === value ? 'on' : ''}
              aria-pressed={type === value}
              onClick={() => setType(value)}
            >
              {label}
            </button>
          ))}
          <span className="nav-glide" aria-hidden="true" />
          <span className="nav-indicator" aria-hidden="true" />
          <span className="nav-rubber-ink" aria-hidden="true" />
        </div>
        <div className="fdiv" />
        <Dropdown
          value={region}
          onChange={setRegion}
          icon={IconPin}
          ariaLabel="选择地区"
          options={[
            { value: 'all', label: '全部地区' },
            ...regions.map((r) => ({ value: r, label: r })),
          ]}
        />
        <Dropdown
          value={distance}
          onChange={setDistance}
          icon={IconFilter}
          ariaLabel="选择距离"
          options={[
            { value: 'all', label: '全部距离' },
            { value: 'short', label: '不超过 50 km' },
            { value: 'mid', label: '超过 50、不超过 100 km' },
            { value: 'long', label: '超过 100 km' },
          ]}
        />
        <div className="fdiv" />
        <div className="seg seg-check" role="group" aria-label="赛事状态">
          {statusFilters.map(([value, label]) => (
            <label key={value} className={statuses.includes(value) ? 'on' : ''}>
              <input
                type="checkbox"
                checked={statuses.includes(value)}
                onChange={() => toggleStatus(value)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
        {canUseFit && (
          <label className={`fit-toggle${fitMode ? ' on' : ''}`} title="仅跑者账号可用：用本人资料与成绩在浏览器内估算参考适配">
            <input
              type="checkbox"
              checked={fitMode}
              onChange={() => setFitMode((value) => !value)}
            />
            <span>按我的水平</span>
          </label>
        )}
        <div className="fdiv" />
        <CompareModeToggle
          compareMode={compareMode}
          onToggle={() => setCompareMode((value) => !value)}
        />
      </section>

      {canUseFit && fitMode && (
        fitState === 'empty' || fitState === 'limited' ? (
          <div className="fit-mode-bar fit-mode-empty" role="note">
            <p>{fitAvailabilityInfo.message}</p>
            <p className="fit-empty-links">
              {fitAvailabilityInfo.showProfileLink && <Link className="btn sm" to="/profile">去个人中心填写 ITRA</Link>}
              {fitAvailabilityInfo.showMyRacesLink && <Link className="btn sm" to="/#my-races">去我的赛事记录成绩</Link>}
            </p>
          </div>
        ) : (
          <div className="fit-mode-bar" role="status" aria-live="polite">
            {fitState === 'loading'
              ? '正在读取你的成绩并计算参考适配…'
              : fitState === 'error'
                ? `成绩记录加载失败：${fitResults.error} 已按现有资料计算。`
                : `已按你的水平排序：推荐 → 可挑战 → 进阶。${FIT_DISCLAIMER}${FIT_REFERENCE_NOTE}`}
          </div>
        )
      )}

      {query && (
        <div className="search-note">
          <IconFilter size={13} />
          搜索关键词：<b>{query}</b>
          <button onClick={clearSearch}>
            <IconX size={12} /> 清除
          </button>
        </div>
      )}

      <div className="cols">
        <section id="race-results">
          <div className="sec-head">
            <h2>
              <span className="bar" />
              赛事广场 <span className="count">· {feed.error && !races.length ? '数据暂不可用' : `已加载匹配 ${filtered.length} 场${feed.hasMore ? ' · 排序基于已加载赛事' : ''}`}</span>
            </h2>
            <Dropdown
              className="sort-dropdown"
              align="right"
              value={sort}
              onChange={setSort}
              ariaLabel="排序方式"
              options={[
                { value: 'deadline', label: '按截止时间排序' },
                { value: 'date', label: '按比赛日期排序' },
                { value: 'name', label: '按赛事名称排序' },
              ]}
            />
          </div>
          {filtered.length > 0 ? (
            <div className="grid">
              {visibleRaces.map((race) => (
                <RaceCard
                  race={race}
                  key={race.id}
                  compareSelected={compareIds.includes(race.id)}
                  compareDisabled={compareIds.length >= MAX_COMPARE_RACES && !compareIds.includes(race.id)}
                  compareMode={compareMode}
                  onToggleCompare={handleCompareToggle}
                  fit={fitEnabled && fitState === 'ready' && fitByRace ? fitByRace.get(race.id) : null}
                />
              ))}
            </div>
          ) : (
            <div className="empty-list">
              <p>{feed.loading
                ? races.length ? '正在加载更多赛事…' : '正在加载赛事…'
                : feed.error
                  ? feed.error.message || '赛事加载失败'
                  : feed.hasMore
                    ? '正在查找更多赛事…'
                    : races.length
                      ? '没有符合条件的赛事，试试调整筛选条件。'
                      : '暂无已收录的赛事'}</p>
              {feed.error ? (
                <button className="btn primary" onClick={feed.retry}>重新加载</button>
              ) : !feed.loading && !feed.hasMore && (
                <button
                  className="btn primary"
                  onClick={() => {
                    setType('all')
                    commitStatuses(DEFAULT_STATUSES)
                    setRegion('all')
                    setDistance('all')
                    setSort('deadline')
                    clearSearch()
                  }}
                >
                  重置筛选
                </button>
              )}
            </div>
          )}
          <div className="feed-status" aria-live="polite" aria-busy={feed.loading}>
            {feed.loading && races.length > 0 && <span role="status">正在加载更多赛事…</span>}
            {feed.error && filtered.length > 0 && (
              <span role="alert">
                {feed.error.message || '赛事加载失败'}{' '}
                <button className="btn sm" onClick={feed.retry}>重新加载</button>
              </span>
            )}
            {!feed.loading && !feed.error && feed.hasMore && (
              filtered.length > 0 && <span ref={feed.sentinelRef} className="feed-sentinel" aria-hidden="true" />
            )}
            {!feed.loading && !feed.error && !feed.hasMore && races.length > 0 && (
              <span role="status">已加载全部赛事</span>
            )}
          </div>
          <aside>
            <button
              className="deadline-toggle"
              type="button"
              aria-expanded={deadlinesOpen}
              aria-controls="upcoming-deadlines"
              onClick={() => setDeadlinesOpen((open) => !open)}
            >
              <span className="deadline-toggle-label">
                <IconAlert size={18} />
                <span>报名即将截止</span>
              </span>
              <span className="deadline-toggle-trailing">
                <span className="deadline-count">{summary || races.length ? upcomingDeadlines.length : '—'}</span>
                <IconChevronDown
                  className={deadlinesOpen ? 'expanded' : ''}
                  size={16}
                />
              </span>
            </button>
            <div
              className="panel deadline-panel"
              id="upcoming-deadlines"
              hidden={!deadlinesOpen}
            >
              {!upcomingDeadlines.length ? (
                <p>{feed.error && !races.length ? '赛事数据暂不可用' : feed.loading && !races.length ? '正在加载赛事…' : '暂无即将截止的赛事'}</p>
              ) : (
                upcomingDeadlines.map((item) => (
                  <Link className="mini" key={item.raceId} to={`/races/${item.raceId}`}>
                    <div className="mini-day">{item.date}</div>
                    <div className="mini-body">
                      <div className="t">{item.title}</div>
                    </div>
                  </Link>
                ))
              )}
            </div>
          </aside>
        </section>
      </div>
      {compareNotice && (
        <p className="compare-notice" role="alert">{compareNotice}</p>
      )}
      <RaceCompareBar
        onStart={() => setCompareOpen(true)}
        onClear={(raceId) => { setCompareNotice(''); return raceId ? removeCompareRace(raceId) : clearCompare() }}
      />
      <RaceCompareDialog
        open={compareOpen}
        entries={compareEntries}
        onClose={() => setCompareOpen(false)}
        onRemove={(raceId) => removeCompareRace(raceId)}
        onClear={() => { clearCompare(); setCompareOpen(false) }}
      />
    </>
  )
}
