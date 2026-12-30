import { useLayoutEffect } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Button } from 'glisse'
import { Resource } from '../api'
import {
  IconArrowLeft,
  IconBookmark,
  IconCalendar,
  IconExternalLink,
  IconPin,
} from '../components/Icons'
import MobileGroupRow from '../components/MobileGroupRow'
import MobileRaceStatus from '../components/MobileRaceStatus'
import { toggleSavedRace, useIsRaceSaved } from '../savedRaces'
import { useDocumentTitle } from '../useDocumentTitle'

export default function MobileRaceDetail() {
  const { id } = useParams()
  useDocumentTitle('赛事详情')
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
  const saved = useIsRaceSaved(race.id)
  useDocumentTitle(race.name || '赛事详情')
  const groups = race.groups || []
  const officialUrl = race.form?.officialUrl
  const hasOfficialUrl = Boolean(officialUrl && /^https?:\/\//i.test(officialUrl))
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
            <MobileRaceStatus status={race.status} />
          </div>
          <Button
            className="mobile-detail-save"
            size="sm"
            icon={<IconBookmark filled={saved} />}
            aria-label={saved ? '取消收藏这场赛事' : '收藏这场赛事'}
            aria-pressed={saved}
            tint={saved ? 'var(--lg-fill)' : undefined}
            onClick={() => toggleSavedRace(race)}
          />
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
            <div className="mobile-fact-item mobile-fact-deadline">
              <span className="mobile-fact-label">报名截止</span>
              <span className="mobile-fact-val">{race.deadlineText}</span>
            </div>
          )}
        </div>
      </section>

      <section className="mobile-detail-card">
        <h2 className="mobile-section-title">赛事组别（{groups.length}）</h2>
        <div className="mobile-card-groups" style={{ borderTop: 'none', marginTop: 8, paddingTop: 0 }}>
          {groups.map((group, index) => (
            <MobileGroupRow key={group.code || index} group={group} index={index} isTrail={race.type === 'trail'} />
          ))}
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

      <div className="mobile-registration-bar">
        {hasOfficialUrl ? (
          <a
            href={officialUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mobile-official-btn"
          >
            去报名
          </a>
        ) : (
          <button type="button" className="mobile-official-btn" disabled>
            去报名（链接待公布）
          </button>
        )}
      </div>

      <footer className="mobile-source-footer">
        <span>
          数据来源{' '}
          {sourceUrl && /^https?:\/\//i.test(sourceUrl) ? (
            <a href={sourceUrl} target="_blank" rel="noopener noreferrer" className="mobile-source-name">
              {sourceName}{' '}
              <IconExternalLink size={12} />
            </a>
          ) : (
            sourceName
          )}
        </span>
        {race.sourceTime && (
          <span className="mobile-source-date">
            {' '}<span aria-hidden="true">·</span>{' '}核对日期 {race.sourceTime}
          </span>
        )}
      </footer>
    </div>
  )
}
