import { useMemo, useState } from 'react'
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
import { Resource } from '../api'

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
  return <Resource path="races">{(rows) => <List races={rows} />}</Resource>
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
function List({ races }) {
  const today = localDay(Date.now())
  const isNew = (r) => r.created && localDay(r.created) === today
  const opened = races.filter((r) => r.status === 'open')
  const stats = {
    races: [
      [races.length, '收录赛事', ''],
      [opened.length, '报名中', 'cta'],
      [races.filter(isNew).length, '今日新增', ''],
    ],
  }
  const upcomingDeadlines = opened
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

  const filtered = useMemo(() => {
    // 未勾选任何状态时视为空结果集
    if (statuses.length === 0) return []
    const allStatuses = statuses.length === statusFilters.length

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
    const next = new URLSearchParams(searchParams)
    next.delete('q')
    setSearchParams(next)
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
          {stats.races.map(([n, label, tone]) => (
            <div className={`stat ${tone}`} key={label}>
              <div className="n">{n}</div>
              <div className="l">{label}</div>
            </div>
          ))}
        </div>
      </section>

      <div className="compact-search">
        <input
          type="search"
          aria-label="搜索赛事或城市"
          placeholder="搜索赛事、城市或来源"
          value={query}
          onChange={(e) => {
            const next = new URLSearchParams(searchParams)
            if (e.target.value) next.set('q', e.target.value)
            else next.delete('q')
            setSearchParams(next, { replace: true })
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
              <p>{races.length ? '没有符合条件的赛事，试试调整筛选条件。' : '暂无已核实的赛事'}</p>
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
            </div>
          )}
        </section>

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
      </div>
    </>
  )
}
