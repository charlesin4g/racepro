import { useNavigate } from 'react-router-dom'
import { groupCode } from '../data/groupCode'
import { IconCalendar, IconPin } from './Icons'

export default function MobileRaceCard({
  race,
  expanded,
  onToggle,
  detailPath,
}) {
  const navigate = useNavigate()
  const groups = race.groups || []

  function handleDetailClick(event) {
    event.stopPropagation()
    navigate(detailPath || `/m/races/${race.id}`)
  }

  return (
    <article
      className={`mobile-race-card${expanded ? ' is-expanded' : ''}`}
      onClick={() => onToggle(race.id)}
      role="button"
      tabIndex={0}
      aria-expanded={expanded}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onToggle(race.id)
        }
      }}
    >
      <div className="mobile-card-top">
        <h3 className="mobile-card-title">{race.name}</h3>
      </div>

      <div className="mobile-card-meta">
        <span>
          <IconCalendar size={13} />
          {race.date}
        </span>
        <span>
          <IconPin size={13} />
          {race.location}
        </span>
      </div>

      {expanded && (
        <div className="mobile-card-groups">
          {groups.length > 0 ? (
            groups.map((group, index) => {
              const code = groupCode(group)
              const metaParts = [
                group.distance && !code ? group.distance : '',
                race.type === 'trail' && group.elevation
                  ? `爬升 ${group.elevation}`
                  : '',
                group.cutoff ? group.cutoff : '',
              ].filter(Boolean)
              return (
                <div className="mobile-group-row" key={index}>
                  <span className="mobile-group-name">
                    {group.name || code || `组别 ${index + 1}`}
                  </span>
                  {metaParts.length > 0 && (
                    <span className="mobile-group-meta">
                      {metaParts.join(' · ')}
                    </span>
                  )}
                </div>
              )
            })
          ) : (
            <div className="mobile-group-empty">暂无组别详情</div>
          )}
        </div>
      )}

      <div className="mobile-card-foot">
        <span className="mobile-expand-hint">
          {expanded ? '▲ 收起组别' : `▼ 查看 ${groups.length} 个组别`}
        </span>

        <button
          type="button"
          className="mobile-detail-btn"
          onClick={handleDetailClick}
        >
          查看详情
        </button>
      </div>
    </article>
  )
}
