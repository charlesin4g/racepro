import { useNavigate, useParams } from 'react-router-dom'
import { Resource } from '../api'
import {
  IconArrowLeft,
  IconCalendar,
  IconExternalLink,
  IconPin,
} from '../components/Icons'

export default function MobileRaceDetail() {
  const { id } = useParams()
  return (
    <Resource path={'races/' + encodeURIComponent(id)}>
      {(race) => <DetailView race={race} />}
    </Resource>
  )
}

function DetailView({ race }) {
  const navigate = useNavigate()
  const groups = race.groups || []
  const officialUrl = race.form?.officialUrl
  const sourceUrl = race.form?.sourceUrl
  const sourceName = (race.source || '').replace(/^AI\s*抓取\s*·\s*/, '') || '赛事信息平台'
  const levelTag = (race.tags || []).find((tag) => tag.startsWith('级别：'))
  const distance = (race.distanceShort || race.distance || '')
    .split(' / ')
    .map((part) => (/^\d+(\.\d+)?$/.test(part.trim()) ? `${part.trim()}km` : part.trim()))
    .filter(Boolean)
    .join(' / ')
  const elevation =
    race.elevation && race.elevation !== '待公布'
      ? race.elevation
      : groups.map((group) => group.elevation).filter(Boolean).join(' / ') || '待公布'
  const detailFacts = [
    ['赛事级别', levelTag ? levelTag.slice(3) : '待公布'],
    ['赛事规模', race.scale || '待公布'],
    ['赛程距离', distance || '待公布'],
    ['累计爬升', elevation],
    ['报名状态', groups[0]?.status || '待公布'],
    ['赛事类别', race.series || '待公布'],
  ]

  return (
    <div className="mobile-detail-page">
      <button
        type="button"
        className="mobile-back-btn"
        onClick={() => navigate('/')}
      >
        <IconArrowLeft size={16} />
        <span>返回赛事列表</span>
      </button>

      <section className="mobile-detail-card">
        <div className="mobile-card-top">
          <h1 className="mobile-detail-title">{race.name}</h1>
          <span
            className={`mobile-type-tag ${race.type === 'trail' ? 'is-trail' : 'is-marathon'}`}
          >
            {race.type === 'trail' ? '越野赛' : '马拉松'}
          </span>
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
        <h2 className="mobile-section-title">赛事详情</h2>
        <div className="mobile-detail-facts">
          {detailFacts.map(([label, value]) => (
            <div className="mobile-fact-item" key={label}>
              <span className="mobile-fact-label">{label}</span>
              <span className="mobile-fact-val">{value}</span>
            </div>
          ))}
        </div>
      </section>

      {race.description && (
        <section className="mobile-detail-card">
          <h2 className="mobile-section-title">赛事说明</h2>
          <div className="mobile-detail-desc mobile-detail-description">
            {race.description}
          </div>
        </section>
      )}

      <section className="mobile-detail-card">
        <h2 className="mobile-section-title">赛事组别（{groups.length}）</h2>
        <div className="mobile-card-groups" style={{ borderTop: 'none', marginTop: 8, paddingTop: 0 }}>
          {groups.map((group, index) => {
            const metaParts = [
              group.distance || '',
              race.type === 'trail' && group.elevation
                ? `爬升 ${group.elevation}`
                : '',
              group.cutoff ? `关门 ${group.cutoff}` : '',
              group.fee ? `费用 ${group.fee}` : '',
            ].filter(Boolean)
            return (
              <div className="mobile-group-row" key={index}>
                <span className="mobile-group-name">
                  {group.name || group.code || `组别 ${index + 1}`}
                </span>
                {metaParts.length > 0 && (
                  <span className="mobile-group-meta">
                    {metaParts.join(' · ')}
                  </span>
                )}
              </div>
            )
          })}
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
