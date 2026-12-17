import { useLayoutEffect } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Resource } from '../api'
import {
  IconArrowLeft,
  IconAscent,
  IconCalendar,
  IconClock,
  IconCoin,
  IconDescent,
  IconExternalLink,
  IconPin,
} from '../components/Icons'

function withUnit(value, unit) {
  const text = String(value ?? '').trim()
  return /^\d+(\.\d+)?$/.test(text) ? `${text} ${unit}` : text
}

function groupMetrics(group, isTrail) {
  const registration = [
    ['关门时间', withUnit(group.cutoff, '小时'), IconClock],
    ['报名费', String(group.fee ?? '').trim(), IconCoin],
  ]
  if (!isTrail) return registration.filter(([, value]) => value)

  // The admin editor stores the two elevation values as "+climb / -descent".
  const [first = '', second = ''] = (group.elevation || '').split('/').map((value) => value.trim())
  const climb = first.startsWith('-') ? '' : first.replace(/^\+\s*/, '')
  const descent = (first.startsWith('-') ? first : second).replace(/^-\s*/, '')
  const actualDistance = group.actualDistance?.trim()
  return [
    [actualDistance ? '实际距离' : '官方距离', withUnit(actualDistance || group.distance, 'km')],
    ['累计爬升', withUnit(climb, 'm'), IconAscent],
    ['累计下降', withUnit(descent, 'm'), IconDescent],
    ...registration,
  ]
}

export default function MobileRaceDetail() {
  const { id } = useParams()
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [id])

  return (
    <Resource path={'races/' + encodeURIComponent(id)}>
      {(race) => <DetailView race={race} />}
    </Resource>
  )
}

function DetailView({ race }) {
  const navigate = useNavigate()
  const { state } = useLocation()
  const groups = race.groups || []
  const officialUrl = race.form?.officialUrl
  const sourceUrl = race.form?.sourceUrl
  const sourceName = (race.source || '').replace(/^AI\s*抓取\s*·\s*/, '') || '赛事信息平台'

  return (
    <div className="mobile-detail-page">
      <button
        type="button"
        className="mobile-back-btn"
        onClick={() => state?.fromRaceList ? navigate(-1) : navigate('/', { replace: true })}
      >
        <IconArrowLeft size={16} />
        <span>返回赛事列表</span>
      </button>

      <section className="mobile-detail-card">
        <div className="mobile-card-top">
          <h1 className="mobile-detail-title">{race.name}</h1>
          <div className="mobile-detail-tags">
            <span
              className={`mobile-type-tag ${race.type === 'trail' ? 'is-trail' : 'is-marathon'}`}
            >
              {race.type === 'trail' ? '越野赛' : '马拉松'}
            </span>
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

        <div className="mobile-detail-facts">
          {race.form?.organizer && (
            <div className="mobile-fact-item">
              <span className="mobile-fact-label">主办方</span>
              <span className="mobile-fact-val">{race.form.organizer}</span>
            </div>
          )}
          {race.form?.method && (
            <div className="mobile-fact-item">
              <span className="mobile-fact-label">报名方式</span>
              <span className="mobile-fact-val">{race.form.method}</span>
            </div>
          )}
          {race.deadlineText && (
            <div className="mobile-fact-item">
              <span className="mobile-fact-label">报名截止</span>
              <span className="mobile-fact-val">{race.deadlineText}</span>
            </div>
          )}
        </div>

        {officialUrl && /^https?:\/\//i.test(officialUrl) && (
          <a
            href={officialUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mobile-official-btn"
          >
            前往官方报名 ↗
          </a>
        )}
      </section>

      <section className="mobile-detail-card">
        <h2 className="mobile-section-title">赛事组别（{groups.length}）</h2>
        <div className="mobile-card-groups" style={{ borderTop: 'none', marginTop: 8, paddingTop: 0 }}>
          {groups.map((group, index) => {
            const metrics = groupMetrics(group, race.type === 'trail')
            return (
              <div className="mobile-group-row mobile-detail-group" key={group.code || index}>
                <span className="mobile-group-name">
                  {group.name || group.code || `组别 ${index + 1}`}
                </span>
                {metrics.length > 0 && (
                  <dl className="mobile-group-metrics">
                    {metrics.map(([label, value, Icon], metricIndex) => (
                      <div key={label} title={label}>
                        <dt>
                          {metricIndex > 0 && <span aria-hidden="true">·</span>}
                          <span className="mobile-group-metric-label">{label}</span>
                          {Icon && <Icon />}
                        </dt>
                        <dd>{value || '待公布'}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            )
          })}
        </div>
      </section>

      <section className="mobile-detail-card">
        <h2 className="mobile-section-title">赛事说明</h2>
        <div
          className={`mobile-detail-desc mobile-detail-description${
            race.description ? '' : ' is-empty'
          }`}
        >
          {race.description || '赛事说明待公布，敬请关注赛事组委会公告。'}
        </div>
      </section>

      <section className="mobile-detail-card mobile-source-card">
        <h2 className="mobile-section-title">数据来源</h2>
        <div className="mobile-detail-facts">
          <div className="mobile-fact-item">
            <span className="mobile-fact-label">来源</span>
            <span className="mobile-fact-val">
              {sourceUrl && /^https?:\/\//i.test(sourceUrl) ? (
                <a
                  href={sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mobile-source-name"
                >
                  {sourceName}
                  <IconExternalLink size={12} />
                </a>
              ) : (
                sourceName
              )}
            </span>
          </div>
          {race.sourceTime && (
            <div className="mobile-fact-item">
              <span className="mobile-fact-label">核对日期</span>
              <span className="mobile-fact-val">{race.sourceTime}</span>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
