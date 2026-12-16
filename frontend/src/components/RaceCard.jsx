import { Link, useNavigate } from 'react-router-dom'
import { statusMap } from '../data/status'
import { groupCode } from '../data/groupCode'
import { IconCalendar, IconMountain, IconPin, IconRunner } from './Icons'
import RecommendationRating from './RecommendationRating'

export default function RaceCard({ race }) {
  const navigate = useNavigate()
  const status = statusMap[race.status] || statusMap.closed
  const isTrail = race.type === 'trail'
  const canRegister = race.status === 'open'
  const eventText = [race.name, ...(race.groups || []).map((group) => group.name)]
    .join(' ')
  const specialLabels = [
    { label: '亲子跑', pattern: /亲子|家庭跑|亲子组/ },
    { label: '欢乐跑', pattern: /欢乐跑|趣味跑/ },
    { label: '迎新跑', pattern: /迎新跑|迎新长跑/ },
  ].filter(({ pattern }) => pattern.test(eventText))

  const goDetail = () => navigate(`/races/${race.id}`)

  return (
    <article
      className="card"
      style={{ viewTransitionName: `race-${race.id}` }}
      onClick={goDetail}
      role="link"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          goDetail()
        }
      }}
    >
      <div className="card-top">
        <span className={`badge ${isTrail ? 'trail' : 'marathon'}`}>
          {isTrail ? (
            <IconMountain size={11} strokeWidth={2.5} />
          ) : (
            <IconRunner size={11} strokeWidth={2.5} />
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
      </div>

      <h3>
        <Link
          to={`/races/${race.id}`}
          onClick={(event) => event.stopPropagation()}
        >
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
            {race.location}
          </span>
        </div>
      </div>
      <div className="card-foot">
        <div className="foot-meta">
          <span className="event-date">
            <IconCalendar size={13} />
            <b>{race.date}</b>
          </span>
        </div>
        <div className="acts">
          {canRegister ? (
            <Link
              to={`/races/${race.id}?tab=register`}
              className="btn primary"
              onClick={(event) => event.stopPropagation()}
            >
              报名信息
            </Link>
          ) : (
            <Link
              to={`/races/${race.id}`}
              className="btn"
              onClick={(event) => event.stopPropagation()}
            >
              查看详情
            </Link>
          )}
        </div>
      </div>
    </article>
  )
}
