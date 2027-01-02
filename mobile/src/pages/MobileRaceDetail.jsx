import { useEffect, useLayoutEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Button } from 'glisse'
import '../mobile-race-fit.css'
import { Resource } from '../api'
import {
  IconArrowLeft,
  IconBookmark,
  IconCalendar,
  IconExternalLink,
  IconPin,
} from '../components/Icons'
import MobileConfirmDialog from '../components/MobileConfirmDialog'
import MobileGroupRow from '../components/MobileGroupRow'
import MobileRaceFitPanel from '../components/MobileRaceFitPanel'
import MobileRaceReviewsSection from '../components/MobileRaceReviewsSection'
import MobileRaceStatsPanel from '../components/MobileRaceStatsPanel'
import MobileRaceStatus from '../components/MobileRaceStatus'
import MobileRaceTrailMetrics from '../components/MobileRaceTrailMetrics'
import { useMobileAuth } from '../auth'
import {
  addMyRace,
  rememberRaceDetail,
  removeMyRace,
  toggleMyRaceGroup,
  useMyRacesState,
} from '../myRacesStore'
import {
  fitBadgeLabel,
  fitErrorNotice,
  fitTone,
  raceFitFor,
  selectedOfficialGroupName,
} from '../raceFitUi'
import { toggleSavedRace, useIsRaceSaved } from '../savedRaces'
import useFitInputs from '../useFitInputs'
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
  const { isLoggedIn } = useMobileAuth()
  const myRaces = useMyRacesState()
  const localSaved = useIsRaceSaved(race.id)
  const [confirmOpen, setConfirmOpen] = useState(false)
  useDocumentTitle(race.name || '赛事详情')

  useEffect(() => {
    if (isLoggedIn) rememberRaceDetail(race)
  }, [isLoggedIn, race])

  const record = myRaces.items.find((item) => item.raceId === race.id)
  const saved = isLoggedIn ? Boolean(record) : localSaved
  const pending = isLoggedIn && Boolean(myRaces.pending[race.id])
  const selectedGroups = record?.selectedGroups || []
  const groups = race.groups || []
  const groupNames = new Set(
    groups.map((group) => String(group.name || '').trim()).filter(Boolean),
  )
  const extraSelected = selectedGroups.filter((name) => !groupNames.has(name))
  const canSelectGroups = isLoggedIn && Boolean(record)
  const officialUrl = race.form?.officialUrl
  const hasOfficialUrl = Boolean(officialUrl && /^https?:\/\//i.test(officialUrl))
  const sourceUrl = race.form?.sourceUrl
  const sourceName = (race.source || '').replace(/^AI\s*抓取\s*·\s*/, '') || '赛事信息平台'

  // 适配度输入只在登录时读取（GET profile + GET results）；未登录不发任何个人域请求。
  const fitInputs = useFitInputs(isLoggedIn)
  const fitGroupName = selectedOfficialGroupName(race, selectedGroups)
  const fitResult = isLoggedIn && !fitInputs.loading
    ? raceFitFor({
        race,
        groupName: fitGroupName,
        profile: fitInputs.profile,
        results: fitInputs.results,
        loggedIn: true,
      })
    : null
  const fitBadge = fitResult ? fitBadgeLabel(fitResult) : ''
  const fitErrorText = fitInputs.error
    ? fitErrorNotice({
        resultsError: fitInputs.resultsError,
        profileError: fitInputs.profileError,
      })
    : ''
  const statsGroup = selectedGroups[0] || ''

  const saveLabel = isLoggedIn
    ? saved
      ? `移除我的赛事：${race.name}`
      : `加入我的赛事：${race.name}`
    : saved
      ? '取消收藏这场赛事'
      : '收藏这场赛事'

  function handleSaveClick() {
    if (pending) return
    if (!isLoggedIn) {
      toggleSavedRace(race)
      return
    }
    if (record) setConfirmOpen(true)
    else addMyRace(race)
  }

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
            aria-label={saveLabel}
            aria-pressed={saved}
            aria-busy={pending || undefined}
            disabled={pending}
            tint={saved ? 'var(--lg-fill)' : undefined}
            onClick={handleSaveClick}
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

        {fitBadge && (
          <div className="mobile-detail-fit-row">
            <span className={`mobile-fit-badge tone-${fitTone(fitResult)}`}>{fitBadge}</span>
          </div>
        )}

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
          {isLoggedIn && (
            <div className="mobile-fact-item">
              <span className="mobile-fact-label">我的赛事</span>
              <span className="mobile-fact-val">
                {saved ? '已加入（可在下方勾选实际参加组别）' : '未加入'}
              </span>
            </div>
          )}
        </div>
      </section>

      <MobileRaceFitPanel
        race={race}
        groupName={fitGroupName}
        profile={fitInputs.profile}
        results={fitInputs.results}
        loggedIn={isLoggedIn}
        loading={isLoggedIn && fitInputs.loading}
        errorNotice={fitErrorText}
      />

      <section className="mobile-detail-card">
        <h2 className="mobile-section-title">赛事组别（{groups.length}）</h2>
        {isLoggedIn && saved && (
          <p className="mobile-group-hint">
            勾选你实际参加的组别，改动会自动保存到账号。
          </p>
        )}
        {isLoggedIn && !saved && (
          <p className="mobile-group-hint">
            加入「我的赛事」后可勾选实际参加的组别。
          </p>
        )}
        {!isLoggedIn && (
          <p className="mobile-group-hint">
            登录并加入「我的赛事」后可勾选实际参加的组别并同步到账号；当前浏览不会记录参加组别。
          </p>
        )}
        <div className="mobile-card-groups" style={{ borderTop: 'none', marginTop: 8, paddingTop: 0 }}>
          {groups.map((group, index) => {
            const name = String(group.name || '').trim()
            return (
              <MobileGroupRow
                key={group.code || index}
                group={group}
                index={index}
                isTrail={race.type === 'trail'}
                selected={canSelectGroups && Boolean(name) && selectedGroups.includes(name)}
                disabled={pending}
                onToggleGroup={
                  canSelectGroups && name
                    ? (groupName, checked) => toggleMyRaceGroup(race.id, groupName, checked)
                    : undefined
                }
              />
            )
          })}
          {canSelectGroups && extraSelected.map((name, index) => (
            <MobileGroupRow
              key={`extra-${name}`}
              group={{ name }}
              index={groups.length + index}
              isTrail={race.type === 'trail'}
              selected
              disabled={pending}
              onToggleGroup={(groupName, checked) => toggleMyRaceGroup(race.id, groupName, checked)}
            />
          ))}
          {groups.length === 0 && extraSelected.length === 0 && (
            <div className="mobile-group-empty">暂无组别信息</div>
          )}
        </div>
        {pending && (
          <p className="mobile-myrace-pending" role="status">正在保存组别到账号…</p>
        )}
      </section>

      <section className="mobile-detail-card">
        <h2 className="mobile-section-title">赛事说明</h2>
        <div
          className={`mobile-detail-desc mobile-detail-description${
            race.description ? '' : ' is-empty'
          }`}
        >
          {race.description || '赛事说明待公布。'}
        </div>
      </section>

      <MobileRaceTrailMetrics race={race} />

      {isLoggedIn && (
        <MobileRaceStatsPanel key={`stats-${race.id}`} raceId={race.id} group={statsGroup} />
      )}

      <MobileRaceReviewsSection key={`reviews-${race.id}`} raceId={race.id} loggedIn={isLoggedIn} />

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

      <MobileConfirmDialog
        open={confirmOpen}
        title="移除我的赛事？"
        description={`将移除「${race.name}」。仅移除个人赛事记录，已填写的成绩记录、赛事照片与训练记录都会保留，之后仍可重新加入。`}
        confirmLabel="移除"
        danger
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false)
          removeMyRace(race.id)
        }}
      />
    </div>
  )
}
