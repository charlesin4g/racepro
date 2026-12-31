import { Link } from 'react-router-dom'
import { statusMap } from '../data/status'
import { groupCode } from '../data/groupCode'
import { cardLocation } from '../data/raceLocation'
import { IconCalendar, IconMountain, IconPin, IconRunner } from './Icons'
import RecommendationRating from './RecommendationRating'
import { FitSummary } from './CapabilityFitPanel.jsx'

export default function RaceCard({ race, compareSelected = false, compareDisabled = false, compareMode = false, onToggleCompare = null, fit = null }) {
  const status = statusMap[race.status] || statusMap.closed
  const isTrail = race.type === 'trail'
  const eventText = [race.name, ...(race.groups || []).map((group) => group.name)]
    .join(' ')
  const specialLabels = [
    { label: '亲子跑', pattern: /亲子|家庭跑|亲子组/ },
    { label: '欢乐跑', pattern: /欢乐跑|趣味跑/ },
    { label: '迎新跑', pattern: /迎新跑|迎新长跑/ },
  ].filter(({ pattern }) => pattern.test(eventText))

  return (
    <article className="card" style={{ viewTransitionName: `race-${race.id}` }}>
      <div className="card-top">
        <span className={`badge ${isTrail ? 'trail' : 'marathon'}`}>
          {isTrail ? (
            <IconMountain size={11} />
          ) : (
            <IconRunner size={11} />
          )}
          {isTrail ? '越野' : '马拉松'}
        </span>
        {specialLabels.map(({ label }) => (
          <span className="badge special-race" key={label}>{label}</span>
        ))}
        <RecommendationRating value={race.recommendationStars} stamp />
        <span className={`status ${status.cls}`}>
          {race.status === 'open' && <span className="pulse" />}
          {status.label}
        </span>
        {compareMode && onToggleCompare && (
          <label
            className={`race-compare-check${compareSelected ? ' is-on' : ''}${(!compareSelected && compareDisabled) ? ' is-disabled' : ''}`}
            title={!compareSelected && compareDisabled ? '最多同时对比 4 场赛事，请先取消一场再添加' : '加入多赛事对比'}
          >
            <input
              type="checkbox"
              checked={compareSelected}
              disabled={!compareSelected && compareDisabled}
              onChange={() => onToggleCompare(race)}
              aria-label={`对比「${race.name}」`}
            />
            <span>对比</span>
          </label>
        )}
      </div>

      <h3>
        <Link className="card-link" to={`/races/${race.id}`}>
          {race.name}
        </Link>
      </h3>

      <div className="card-subline">
        <span className="card-tags">
          {race.groups.slice(0, 6).map((group, index) => (
            <span className={isTrail ? 'pill a' : 'pill b'} key={index}>
              {groupCode(group) || group.name}
            </span>
          ))}
          {race.groups.length > 6 && (
            <span className="pill s">+{race.groups.length - 6}</span>
          )}
        </span>
        <div className="meta">
          <span>
            <IconPin size={13} />
            {cardLocation(race)}
          </span>
        </div>
      </div>
      {fit && (
        <div className="race-card-fit">
          <FitSummary result={fit} compact />
        </div>
      )}

      <div className="card-foot">
        <div className="foot-meta">
          <span className="event-date">
            <IconCalendar size={13} />
            <b>{race.date}</b>
          </span>
        </div>
      </div>
    </article>
  )
}
