import { Button } from 'glisse'
import { IconBookmark, IconCalendar, IconPin } from './Icons'
import MobileGroupRow from './MobileGroupRow'
import { toggleSavedRace, useIsRaceSaved } from '../savedRaces'

export default function MobileRaceCard({
  race,
  expanded,
  onToggle,
  onOpenDetail,
  showType = false,
}) {
  const groups = race.groups || []
  const saved = useIsRaceSaved(race.id)

  function handleDetailClick(event) {
    event.stopPropagation()
    onOpenDetail(race.id)
  }

  return (
    <article
      className={`mobile-race-card${expanded ? ' is-expanded' : ''}`}
      onClick={() => onToggle(race.id)}
      role="button"
      tabIndex={0}
      aria-expanded={expanded}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onToggle(race.id)
        }
      }}
    >
      <div className="mobile-card-top">
        <h3 className="mobile-card-title">{race.name}</h3>
        <div className="mobile-card-tags">
          {showType && (
            <span
              className={`mobile-type-tag ${race.type === 'trail' ? 'is-trail' : 'is-marathon'}`}
            >
              {race.type === 'trail' ? '越野赛' : '马拉松'}
            </span>
          )}
          <span className={`mobile-status-tag is-${race.status || 'soon'}`}>
            {groups[0]?.status || '待公布'}
          </span>
        </div>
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
            groups.map((group, index) => (
              <MobileGroupRow
                key={index}
                group={group}
                index={index}
                isTrail={race.type === 'trail'}
              />
            ))
          ) : (
            <div className="mobile-group-empty">暂无组别详情</div>
          )}
        </div>
      )}

      <div className="mobile-card-foot">
        <span className="mobile-expand-hint">
          {expanded ? '▲ 收起组别' : `▼ 查看 ${groups.length} 个组别`}
        </span>

        <div className="mobile-card-actions">
          <Button
            className="mobile-save-btn"
            size="sm"
            icon={<IconBookmark filled={saved} />}
            aria-label={saved ? `取消收藏 ${race.name}` : `收藏 ${race.name}`}
            aria-pressed={saved}
            tint={saved ? 'var(--lg-fill)' : undefined}
            onClick={(event) => {
              event.stopPropagation()
              toggleSavedRace(race)
            }}
            onKeyDown={(event) => event.stopPropagation()}
          />

          <button
            type="button"
            className="mobile-detail-btn"
            onClick={handleDetailClick}
            onKeyDown={(event) => event.stopPropagation()}
          >
            查看详情
          </button>
        </div>
      </div>
    </article>
  )
}
