import { Link } from 'react-router-dom'
import MobileGroupRow from './MobileGroupRow'
import MobileRaceStatus from './MobileRaceStatus'

// 个人赛事详情 Hero：赛事信息、加入/移出、实际参加组别勾选。
// 赛事详情加载失败时降级展示已保存的个人赛事记录与已选组别，仍可移出/取消勾选。
export default function MobileRaceHero({
  raceId,
  race,
  detail,
  record,
  pending = '',
  onRemoveRequest,
  onJoin,
  onToggleGroup,
  onRetryDetail,
}) {
  const selected = record?.selectedGroups || []
  const groups = Array.isArray(race?.groups) ? race.groups : []
  const loadingDetail = !race && (detail?.status === 'loading' || detail?.status === 'idle' || !detail)
  const detailError = detail?.status === 'error'
    ? (detail.message || '赛事信息暂时无法加载，已保留个人赛事记录。')
    : ''
  const title = race?.name || '赛事详情暂不可用'
  const meta = [race?.date, race?.location].filter(Boolean).join(' · ') || '赛事日期和地点待公布'
  const officialNames = new Set(
    groups.map((group) => String(group.name || '').trim()).filter(Boolean),
  )
  const extraSelected = selected.filter((name) => !officialNames.has(name))
  const hasGroupRows = groups.length > 0 || extraSelected.length > 0
  const canToggle = Boolean(record) && typeof onToggleGroup === 'function'
  const selectedText = selected.length > 0
    ? `已选：${selected.join('、')}`
    : '尚未选择实际参加组别'

  let pendingText = ''
  if (pending === 'groups') pendingText = '正在保存组别到账号…'
  else if (pending === 'remove') pendingText = '正在从我的赛事移出…'
  else if (pending === 'add') pendingText = '正在加入我的赛事…'

  return (
    <section className="mobile-detail-card mobile-race-hero">
      <div className="mobile-race-hero-top">
        <div className="mobile-race-hero-text">
          <span className="mobile-race-hero-eyebrow">我的赛事 · 个人记录</span>
          <h1 className="mobile-detail-title">{title}</h1>
          <p className="mobile-race-hero-meta">{meta}</p>
          {race && (
            <div className="mobile-detail-tags">
              <span className={`mobile-type-tag ${race.type === 'trail' ? 'is-trail' : 'is-marathon'}`}>
                {race.type === 'trail' ? '越野赛' : '马拉松'}
              </span>
              <MobileRaceStatus status={race.status} />
            </div>
          )}
          {loadingDetail && (
            <p className="mobile-race-hero-status" role="status" aria-live="polite">
              正在加载赛事最新信息…
            </p>
          )}
        </div>
      </div>

      {!loadingDetail && detailError && (
        <div className="mobile-race-degraded" role="alert">
          <span>赛事详情加载失败，显示的是已保存的信息：{detailError}</span>
          {onRetryDetail && (
            <button type="button" className="mobile-retry-btn" onClick={onRetryDetail}>
              重新加载赛事信息
            </button>
          )}
        </div>
      )}

      <div className="mobile-race-hero-actions">
        {record ? (
          <button
            type="button"
            className="mobile-btn is-danger"
            onClick={onRemoveRequest}
            disabled={Boolean(pending)}
          >
            移出我的赛事
          </button>
        ) : (
          <button
            type="button"
            className="mobile-btn is-primary"
            onClick={onJoin}
            disabled={Boolean(pending)}
          >
            加入我的赛事
          </button>
        )}
        <Link className="mobile-btn" to="/my-races">返回我的赛事</Link>
        <Link className="mobile-btn" to={`/races/${encodeURIComponent(raceId)}`}>
          查看公共赛事详情
        </Link>
      </div>
      {pendingText && (
        <p className="mobile-race-hero-status" role="status" aria-live="polite">{pendingText}</p>
      )}

      <div className="mobile-race-groups">
        <h2 className="mobile-section-title">实际参加组别</h2>
        <p className="mobile-race-selected-groups">{selectedText}</p>
        <p className="mobile-group-hint">
          {record
            ? '勾选你实际参加的组别，改动会自动保存到账号。'
            : '加入「我的赛事」后可勾选实际参加的组别。'}
        </p>
        <div className="mobile-card-groups mobile-race-group-list">
          {hasGroupRows ? (
            <>
              {groups.map((group, index) => {
                const name = String(group.name || '').trim()
                return (
                  <MobileGroupRow
                    key={group.code || index}
                    group={group}
                    index={index}
                    isTrail={race?.type === 'trail'}
                    selected={Boolean(name) && selected.includes(name)}
                    disabled={Boolean(pending)}
                    onToggleGroup={canToggle && name ? onToggleGroup : undefined}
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
                  disabled={Boolean(pending)}
                  onToggleGroup={canToggle ? onToggleGroup : undefined}
                />
              ))}
            </>
          ) : (
            <div className="mobile-group-empty">
              {race ? '该赛事暂无组别信息' : '赛事信息恢复后可勾选实际参加组别。'}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
