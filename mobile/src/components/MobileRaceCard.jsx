import { useState } from 'react'
import { Button } from 'glisse'
import { IconBookmark, IconCalendar, IconChevronDown, IconPin } from './Icons'
import MobileConfirmDialog from './MobileConfirmDialog'
import MobileGroupRow from './MobileGroupRow'
import MobileRaceStatus from './MobileRaceStatus'
import { useMobileAuth } from '../auth'
import { addMyRace, removeMyRace, useMyRacesState } from '../myRacesStore'
import {
  FIT_INSUFFICIENT_NOTE,
  FIT_NO_TIER_TEXT,
  FIT_REFERENCE_NOTE,
  fitBadgeLabel,
  fitReasonList,
  fitTone,
} from '../raceFitUi'
import { toggleSavedRace, useIsRaceSaved } from '../savedRaces'
import { cardLocation } from '../../../frontend/src/data/raceLocation.js'

export default function MobileRaceCard({
  race,
  expanded,
  onToggle,
  onOpenDetail,
  showType = false,
  fit = null,
}) {
  const { isLoggedIn } = useMobileAuth()
  const fitBadge = fit ? fitBadgeLabel(fit) : ''
  const fitReasons = fit ? fitReasonList(fit) : []
  const groups = race.groups || []
  const localSaved = useIsRaceSaved(race.id)
  const myRaces = useMyRacesState()
  const [confirmOpen, setConfirmOpen] = useState(false)

  // 登录后收藏态=服务端个人赛事；未登录保持本地收藏（仅存本机，未同步）。
  const serverSaved = myRaces.items.some((item) => item.raceId === race.id)
  const pending = isLoggedIn && Boolean(myRaces.pending[race.id])
  const saved = isLoggedIn ? serverSaved : localSaved
  const saveLabel = isLoggedIn
    ? saved
      ? `移除我的赛事：${race.name}`
      : `加入我的赛事：${race.name}`
    : saved
      ? `取消收藏 ${race.name}`
      : `收藏 ${race.name}（仅存本机，未同步）`

  function handleDetailClick(event) {
    event.stopPropagation()
    onOpenDetail(race.id)
  }

  function handleSaveClick(event) {
    event.stopPropagation()
    if (pending) return
    if (!isLoggedIn) {
      toggleSavedRace(race)
      return
    }
    if (serverSaved) setConfirmOpen(true)
    else addMyRace(race)
  }

  function confirmRemove() {
    setConfirmOpen(false)
    removeMyRace(race.id)
  }

  return (
    <article className={`mobile-race-card${expanded ? ' is-expanded' : ''}`}>
      <div className="mobile-card-top">
        <h2 className="mobile-card-title">{race.name}</h2>
        <div className="mobile-card-tags">
          {showType && (
            <span
              className={`mobile-type-tag ${race.type === 'trail' ? 'is-trail' : 'is-marathon'}`}
            >
              {race.type === 'trail' ? '越野赛' : '马拉松'}
            </span>
          )}
          <MobileRaceStatus status={race.status} />
        </div>
      </div>

      <div className="mobile-card-meta">
        <span>
          <IconCalendar size={13} />
          {race.date}
        </span>
        <span>
          <IconPin size={13} />
          {cardLocation(race)}
        </span>
      </div>

      {fit && (
        <div className="mobile-card-fit">
          {fitBadge ? (
            <span className={`mobile-fit-badge tone-${fitTone(fit)}`}>{fitBadge}</span>
          ) : (
            <span className="mobile-fit-badge tone-s">{FIT_NO_TIER_TEXT}</span>
          )}
          {fitReasons.length > 0 && (
            <ul className="mobile-card-fit-reasons">
              {fitReasons.map((text, index) => <li key={index}>{text}</li>)}
            </ul>
          )}
          {fit.insufficient && <p className="mobile-card-fit-note">{FIT_INSUFFICIENT_NOTE}</p>}
          <p className="mobile-card-fit-note">{FIT_REFERENCE_NOTE}</p>
        </div>
      )}

      <button
        type="button"
        className={`mobile-card-expand${expanded ? ' is-expanded' : ''}`}
        aria-expanded={expanded}
        onClick={() => onToggle(race.id)}
      >
        <span className="mobile-expand-hint">
          {expanded ? '收起组别' : `查看 ${groups.length} 个组别`}
        </span>
        <IconChevronDown size={12} />
      </button>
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
            <div className="mobile-group-empty">暂无组别信息</div>
          )}
        </div>
      )}

      <div className="mobile-card-foot">
        <div className="mobile-card-actions">
          <Button
            className="mobile-save-btn"
            size="sm"
            icon={<IconBookmark filled={saved} />}
            aria-label={saveLabel}
            aria-pressed={saved}
            aria-busy={pending || undefined}
            disabled={pending}
            tint={saved ? 'var(--lg-fill)' : undefined}
            onClick={handleSaveClick}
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

      <MobileConfirmDialog
        open={confirmOpen}
        title="移除我的赛事？"
        description={`将移除「${race.name}」。仅移除个人赛事记录，已填写的成绩记录、赛事照片与训练记录都会保留，之后仍可重新加入。`}
        confirmLabel="移除"
        danger
        onCancel={() => setConfirmOpen(false)}
        onConfirm={confirmRemove}
      />
    </article>
  )
}
