import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useNavigate, useSearchParams } from 'react-router-dom'
import RaceCard from '../components/RaceCard'
import Dropdown from '../components/Dropdown'
import {
  IconAlert,
  IconChevronDown,
  IconFilter,
  IconPin,
  IconStar,
  IconX,
} from '../components/Icons'
import { request } from '../api'

const PAGE_SIZE = 20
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

function useRaceFeed(today, onSummary) {
  const [feed, setFeed] = useState({ races: [], offset: 0, hasMore: true })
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
        setFeed((previous) => ({
          races: [
            ...previous.races,
            ...page.races.filter((race) => !previous.races.some((r) => r.id === race.id)),
          ],
          offset: pendingOffset + page.races.length,
          hasMore: page.hasMore,
        }))
        if (page.summary) onSummaryRef.current(page.summary)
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

  const retry = () => {
    setError(null)
    setPendingOffset(feed.offset)
    setRetryToken((token) => token + 1)
  }

  return { ...feed, loading, error, sentinelRef, retry }
}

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

const todayString = () => new Date().toLocaleDateString('sv-SE')

export default function RaceList() {
  return <List />
}
const localDay = (d) => new Date(d).toLocaleDateString('sv-SE')
const deadline = (r) =>
  r.deadline.match(/\d{4}-\d{2}-\d{2}/)?.[0] || '9999-12-31'
const statusFilters = [
  ['open', '报名中'],
  ['soon', '即将开放'],
  ['today', '今日新增'],
  ['closed', '已截止'],
]
function List() {
  const today = todayString()
  const [summary, setSummary] = useState(null)
  const feed = useRaceFeed(today, setSummary)
  const races = feed.races
  const isNew = (r) => r.created && localDay(r.created) === today
  const stats = {
    races: [
      { label: '收录赛事', n: summary ? summary.total : races.length, filter: 'all', tone: '' },
      { label: '报名中', n: summary ? summary.open : races.filter((r) => r.status === 'open').length, filter: 'open', tone: 'cta' },
      { label: '今日新增', n: summary ? summary.today : races.filter(isNew).length, filter: 'today', tone: '' },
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

  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const query = searchParams.get('q') || ''
  const [draft, setDraft] = useState(query)
  const composingRef = useRef(false)
  const committedRef = useRef(query)

  useEffect(() => {
    if (composingRef.current) return
    setDraft(query)
    committedRef.current = query
  }, [query])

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

  const [type, setType] = useState('all')
  const [statuses, setStatuses] = useState(['open'])
  const [region, setRegion] = useState('all')
  const [distance, setDistance] = useState('all')
  const [sort, setSort] = useState('deadline')
  const [deadlinesOpen, setDeadlinesOpen] = useState(false)

  const regions = useMemo(
    () => [...new Set(races.map((r) => r.region))],
    [races],
  )

  const matchStatus = (race, status) => {
    if (status === 'open') return race.status === 'open'
    if (status === 'soon') return race.status === 'soon'
    if (status === 'today') return isNew(race)
    if (status === 'closed') return ['closed', 'full'].includes(race.status)
    return true
  }

  const toggleStatus = (value) => {
    const update = () => setStatuses((prev) =>
      prev.includes(value)
        ? prev.filter((s) => s !== value)
        : [...prev, value],
    )
    if (typeof document.startViewTransition === 'function')
      document.startViewTransition(() => flushSync(update))
    else update()
  }

  const activeStat = statuses.length === 1 ? statuses[0] : ''
  const allPressed = statuses.length === 0 || statuses.length === statusFilters.length
  const toggleStat = (filter) => {
    if (filter === 'all') {
      if (type === 'all' && region === 'all' && distance === 'all' && !query && statuses.length === 0)
        return
      setType('all')
      setRegion('all')
      setDistance('all')
      setStatuses([])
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
      setStatuses([filter])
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

  function clearSearch() {
    setDraft('')
    commitSearch('')
  }

  return (
    <>
      <section className="hero">
        <div>
          <span className="eyebrow">
            <IconStar size={12} /> RacePro · 赛事日历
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
        <div className="seg" role="group" aria-label="赛事类型">
          {[
            ['all', '全部'],
            ['trail', '越野'],
            ['marathon', '马拉松'],
          ].map(([value, label]) => (
            <button
              key={value}
              className={type === value ? 'on' : ''}
              onClick={() => setType(value)}
            >
              {label}
            </button>
          ))}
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
            { value: 'short', label: '50 km 以下' },
            { value: 'mid', label: '50 - 100 km' },
            { value: 'long', label: '100 km 以上' },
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
      </section>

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
              赛事广场 <span className="count">· 共 {filtered.length} 场</span>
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
              {filtered.map((race) => (
                <RaceCard race={race} key={race.id} />
              ))}
            </div>
          ) : (
            <div className="empty-list">
              <p>{feed.loading
                ? races.length ? '正在加载更多赛事…' : '正在加载赛事…'
                : feed.error
                  ? feed.error.message || '赛事加载失败'
                  : feed.hasMore
                    ? '正在继续加载赛事…'
                    : races.length
                      ? '没有符合条件的赛事，试试调整筛选条件。'
                      : '暂无已核实的赛事'}</p>
              {feed.error ? (
                <button className="btn primary" onClick={feed.retry}>重新加载</button>
              ) : !feed.loading && !feed.hasMore && (
                <button
                  className="btn primary"
                  onClick={() => {
                    setType('all')
                    setStatuses(['open'])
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
            {feed.error && races.length > 0 && (
              <span role="alert">
                {feed.error.message || '赛事加载失败'}{' '}
                <button className="btn sm" onClick={feed.retry}>重新加载</button>
              </span>
            )}
            {!feed.loading && !feed.error && feed.hasMore && (
              <span ref={feed.sentinelRef} className="feed-sentinel" aria-hidden="true" />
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
                <span className="deadline-count">{upcomingDeadlines.length}</span>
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
                <p>暂无即将截止的赛事</p>
              ) : (
                upcomingDeadlines.map((item) => (
                  <div
                    className="mini"
                    key={item.raceId}
                    onClick={() => navigate(`/races/${item.raceId}`)}
                    role="link"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') navigate(`/races/${item.raceId}`)
                    }}
                  >
                    <div className="mini-day">{item.date}</div>
                    <div className="mini-body">
                      <div className="t">{item.title}</div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </aside>
        </section>
      </div>
    </>
  )
}
