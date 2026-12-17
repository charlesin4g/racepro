import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import MobileRaceCard from '../components/MobileRaceCard'
import MobileBottomBar from '../components/MobileBottomBar'
import { Resource } from '../api'

const deadline = (r) =>
  r.deadline?.match(/\d{4}-\d{2}-\d{2}/)?.[0] || '9999-12-31'

const STATUS_LABELS = {
  open: '报名中',
  soon: '即将开放',
  closed: '已截止',
  full: '名额已满',
}

export default function MobileRaceList() {
  const [searchParams, setSearchParams] = useSearchParams()
  const query = searchParams.get('q') || ''

  const [activeType, setActiveType] = useState('trail')
  const [activeStatus, setActiveStatus] = useState('all')
  const [expandedId, setExpandedId] = useState(null)

  function setMobileQuery(value) {
    const next = new URLSearchParams(searchParams)
    if (value) next.set('q', value)
    else next.delete('q')
    setSearchParams(next, { replace: true })
  }

  function clearSearch() {
    const next = new URLSearchParams(searchParams)
    next.delete('q')
    setSearchParams(next)
  }

  return (
    <div className="mobile-list-page">
      <Resource path="races">
        {(rows) => (
          <MobileListContent
            races={rows}
            activeType={activeType}
            activeStatus={activeStatus}
            onStatusChange={setActiveStatus}
            query={query}
            expandedId={expandedId}
            onToggle={(id) =>
              setExpandedId((prev) => (prev === id ? null : id))
            }
            onClearSearch={clearSearch}
          />
        )}
      </Resource>

      <MobileBottomBar
        activeType={activeType}
        onTypeChange={(nextType) => {
          setActiveType(nextType)
          setExpandedId(null)
          window.scrollTo({ top: 0, behavior: 'smooth' })
        }}
        query={query}
        onQueryChange={setMobileQuery}
      />
    </div>
  )
}

function MobileListContent({
  races,
  activeType,
  activeStatus,
  onStatusChange,
  query,
  expandedId,
  onToggle,
  onClearSearch,
}) {
  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    const result = races.filter((race) => {
      if (race.type !== activeType) return false
      if (activeStatus !== 'all' && race.status !== activeStatus) return false
      if (!keyword) return true
      const groupText = (race.groups || [])
        .map((g) => `${g.name || ''} ${g.distance || ''}`)
        .join(' ')
      const haystack =
        `${race.name} ${race.location} ${race.region} ${groupText}`.toLowerCase()
      return haystack.includes(keyword)
    })
    return [...result].sort((a, b) => deadline(a).localeCompare(deadline(b)))
  }, [races, activeType, activeStatus, query])

  const typeLabel = activeType === 'trail' ? '越野赛' : '马拉松'

  return (
    <>
      <div className="mobile-filter-bar">
        <span className="mobile-filter-label">报名状态</span>
        <select
          className="mobile-status-select"
          value={activeStatus}
          onChange={(event) => onStatusChange(event.target.value)}
          aria-label="按报名状态筛选"
        >
          <option value="all">全部状态</option>
          <option value="open">报名中</option>
          <option value="soon">即将开放</option>
          <option value="closed">已截止</option>
          <option value="full">名额已满</option>
        </select>
      </div>

      {query.trim() && (
        <div className="mobile-search-banner">
          <span>
            检索关键词：<b>{query.trim()}</b>
          </span>
          <span>{filtered.length} 条结果</span>
        </div>
      )}

      {filtered.length > 0 ? (
        <div className="mobile-race-feed">
          {filtered.map((race) => (
            <MobileRaceCard
              key={race.id}
              race={race}
              expanded={expandedId === race.id}
              onToggle={onToggle}
            />
          ))}
        </div>
      ) : (
        <div className="mobile-empty-state">
          <p>
            {query.trim()
              ? `未找到与“${query.trim()}”相关的${typeLabel}`
              : activeStatus !== 'all'
                ? `暂无${STATUS_LABELS[activeStatus]}的${typeLabel}`
                : `暂无${typeLabel}数据`}
          </p>
          {query.trim() && (
            <button
              type="button"
              className="mobile-retry-btn"
              onClick={onClearSearch}
            >
              清空搜索
            </button>
          )}
        </div>
      )}
    </>
  )
}
