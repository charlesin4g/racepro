import { IconCalendar, IconChevronDown, IconPin } from './Icons'
import MobileGroupRow from './MobileGroupRow'
import MobileRaceStatus from './MobileRaceStatus'
import { formatTimestamp } from '../myRaces'
import { cardLocation } from '../../../shared/raceLocation.js'
import { countdownLabel } from '../../../shared/raceTime.js'

// 「我的赛事」中的服务端个人赛事卡片：组别逐项勾选实际参加，改动自动保存。
// 赛事详情补全失败时降级为 raceId + 已选组别卡片，仍可移出/取消勾选，不会消失。
export default function MobileMyRaceCard({
  record,
  detail,
  fallbackName,
  expanded,
  pending = false,
  onToggle,
  onOpenDetail,
  onRemoveRequest,
  onToggleGroup,
  onRetryDetail,
}) {
  const race = detail?.status === 'ready' ? detail.race : null
  const loadingDetail = detail?.status === 'loading' || detail?.status === 'idle'
  const detailError = detail?.status === 'error' ? (detail.message || '赛事信息暂时无法加载') : ''
  const degraded = !race
  const title = race?.name || fallbackName || record.raceId
  const groups = race?.groups || []
  const selected = record.selectedGroups || []
  const officialNames = new Set(
    groups.map((group) => String(group.name || '').trim()).filter(Boolean),
  )
  const extraSelected = selected.filter((name) => !officialNames.has(name))
  const hasSelectableGroups = groups.length > 0 || extraSelected.length > 0

  let expandHint = '查看组别'
  if (expanded) expandHint = '收起组别'
  else if (groups.length > 0) expandHint = `选择实际参加组别（${groups.length} 个）`
  else if (extraSelected.length > 0) expandHint = `已选组别（${extraSelected.length}）`

  return (
    <article
      className={`mobile-race-card mobile-myrace-card${expanded ? ' is-expanded' : ''}${degraded ? ' is-degraded' : ''}`}
    >
      <div className="mobile-card-top">
        <div className="mobile-myrace-title-wrap">
          <h2 className="mobile-card-title">
            <button
              type="button"
              className="mobile-card-title-btn"
              onClick={() => onOpenDetail(record.raceId)}
              aria-label={`查看详情：${title}`}
            >
              {title}
            </button>
          </h2>
          {title !== record.raceId && (
            <p className="mobile-myrace-id">赛事 ID：{record.raceId}</p>
          )}
        </div>
        <div className="mobile-card-tags">
          {race && (
            <span
              className={`mobile-type-tag ${race.type === 'trail' ? 'is-trail' : 'is-marathon'}`}
            >
              {race.type === 'trail' ? '越野赛' : '马拉松'}
            </span>
          )}
          {race && <MobileRaceStatus status={race.status} />}
          {degraded && !loadingDetail && (
            <span className="mobile-myrace-degraded-tag">信息待恢复</span>
          )}
        </div>
      </div>

      {race ? (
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
      ) : loadingDetail ? (
        <p className="mobile-myrace-note" role="status">正在加载赛事信息…</p>
      ) : (
        <div className="mobile-myrace-degraded">
          <p className="mobile-myrace-note" role="status">
            赛事信息暂时无法加载，已保留这条个人赛事记录与已选组别。
          </p>
          {detailError && <p className="mobile-myrace-detail-error">{detailError}</p>}
          {onRetryDetail && (
            <button
              type="button"
              className="mobile-retry-btn"
              onClick={() => onRetryDetail(record.raceId)}
            >
              重新加载赛事信息
            </button>
          )}
        </div>
      )}

      {race && (race.deadline || race.date) && (
        <div className="mobile-myrace-countdowns">
          {race.deadline && (
            <span className="mobile-myrace-countdown" aria-label="报名截止倒计时">
              {countdownLabel('deadline', race.deadline).text}
            </span>
          )}
          {race.date && (
            <span className="mobile-myrace-countdown" aria-label="开赛倒计时">
              {countdownLabel('race', race.date).text}
            </span>
          )}
        </div>
      )}

      {record.addedAt && (
        <p className="mobile-myrace-added">加入于 {formatTimestamp(record.addedAt)}</p>
      )}
      <p className="mobile-myrace-selected">
        {selected.length > 0
          ? `实际参加组别：${selected.join('、')}`
          : '尚未选择实际参加组别'}
      </p>

      <button
        type="button"
        className={`mobile-card-expand${expanded ? ' is-expanded' : ''}`}
        aria-expanded={expanded}
        onClick={() => onToggle(record.raceId)}
      >
        <span className="mobile-expand-hint">{expandHint}</span>
        <IconChevronDown size={12} />
      </button>

      {expanded && (
        <div className="mobile-card-groups">
          {hasSelectableGroups ? (
            <>
              <p className="mobile-group-hint">
                {race
                  ? '勾选你实际参加的组别，改动会自动保存到账号。'
                  : '赛事信息暂时不可用，可取消勾选已选组别，改动会自动保存到账号。'}
              </p>
              {groups.map((group, index) => {
                const name = String(group.name || '').trim()
                return (
                  <MobileGroupRow
                    key={group.code || index}
                    group={group}
                    index={index}
                    isTrail={race?.type === 'trail'}
                    selected={Boolean(name) && selected.includes(name)}
                    disabled={pending}
                    onToggleGroup={name ? onToggleGroup : undefined}
                  />
                )
              })}
              {extraSelected.map((name, index) => (
                <MobileGroupRow
                  key={`extra-${name}`}
                  group={{ name }}
                  index={groups.length + index}
                  isTrail={race?.type === 'trail'}
                  selected
                  disabled={pending}
                  onToggleGroup={onToggleGroup}
                />
              ))}
            </>
          ) : (
            <div className="mobile-group-empty">
              {degraded ? '赛事信息恢复后可勾选实际参加组别。' : '该赛事暂无组别信息'}
            </div>
          )}
          {pending && (
            <p className="mobile-myrace-pending" role="status">正在保存组别到账号…</p>
          )}
        </div>
      )}

      <div className="mobile-card-foot mobile-myrace-foot">
        <button
          type="button"
          className="mobile-detail-btn"
          onClick={() => onOpenDetail(record.raceId)}
        >
          查看详情
        </button>
        <button
          type="button"
          className="mobile-btn is-danger mobile-myrace-remove"
          onClick={() => onRemoveRequest(record)}
          disabled={pending}
        >
          移除我的赛事
        </button>
      </div>
    </article>
  )
}
