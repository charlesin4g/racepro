import { Link } from 'react-router-dom'
import {
  PB_EMPTY_TEXT,
  PB_ERROR_TEXT,
  PB_SCOPE_NOTE,
  pbOverviewRows,
  summaryHeadline,
} from '../myRacesPb'

// 我的赛事（/my-races）顶部 PB 概览卡：按 7 个标准距离组别展示个人最佳。
// 请求失败只在本卡内提示并可重试，不阻塞下方赛事列表。
export default function MobileMyRacesPbCard({
  loading,
  summary,
  error,
  myRaceIds = [],
  onRetry,
}) {
  const rows = pbOverviewRows(summary, { myRaceIds })
  const hasBest = rows.some((row) => row.hasBest)
  const headline = summaryHeadline(summary)
  const firstRaceId = myRaceIds.find(Boolean) || ''

  return (
    <section className="mobile-pb-overview" aria-labelledby="mobile-pb-overview-title">
      <div className="mobile-pb-overview-head">
        <div>
          <p className="mobile-pb-overview-eyebrow">PERSONAL BEST</p>
          <h2 id="mobile-pb-overview-title" className="mobile-pb-overview-title">个人最佳</h2>
        </div>
        {headline && !loading && !error && (
          <p
            className="mobile-pb-overview-headline"
            aria-label={`个人最佳概览：${headline.label} ${headline.time}，已覆盖 ${headline.covered} 个组别`}
          >
            <strong>{headline.time}</strong>
            <span>{headline.label} · 已覆盖 {headline.covered} 个组别</span>
          </p>
        )}
      </div>

      {loading ? (
        <p className="mobile-pb-overview-status" role="status" aria-live="polite">正在加载个人最佳…</p>
      ) : error ? (
        <div className="mobile-pb-overview-error" role="alert">
          <span>
            {PB_ERROR_TEXT}
            {error !== PB_ERROR_TEXT ? `（${error}）` : ''}
          </span>
          <button type="button" className="mobile-retry-btn" onClick={onRetry}>重试</button>
        </div>
      ) : !hasBest ? (
        <div className="mobile-pb-overview-empty">
          <p>{PB_EMPTY_TEXT}。</p>
          {firstRaceId ? (
            <Link to={`/my-races/${encodeURIComponent(firstRaceId)}`} className="mobile-btn is-primary">
              去记录成绩
            </Link>
          ) : (
            <Link to="/" className="mobile-btn is-primary">去发现赛事</Link>
          )}
        </div>
      ) : (
        <>
          <ul className="mobile-pb-overview-grid" role="list">
            {rows.map((row) => {
              const body = (
                <>
                  <span className="mobile-pb-overview-group">{row.groupLabel}</span>
                  {row.hasBest ? (
                    <>
                      <span className="mobile-pb-overview-time">{row.timeText}</span>
                      <span className="mobile-pb-overview-race">{row.raceName}</span>
                      {row.sourceMeta && (
                        <span className="mobile-pb-overview-meta">{row.sourceMeta}</span>
                      )}
                      <span className="mobile-pb-overview-badges">
                        <span
                          className={`mobile-pb-overview-badge ${row.verified ? 'is-verified' : 'is-unverified'}`}
                        >
                          {row.verifiedLabel}
                        </span>
                        {row.timeKind && (
                          <span className="mobile-pb-overview-badge is-kind">{row.timeKind}</span>
                        )}
                      </span>
                    </>
                  ) : (
                    <span className="mobile-pb-overview-none">暂无成绩</span>
                  )}
                </>
              )
              const label = row.hasBest
                ? `${row.groupLabel} 个人最佳 ${row.timeText}：${row.raceName}`
                : `${row.groupLabel} 暂无成绩`
              let href = ''
              if (row.hasBest && row.raceId) {
                href = row.inMyRaces
                  ? `/my-races/${encodeURIComponent(row.raceId)}`
                  : `/races/${encodeURIComponent(row.raceId)}`
              }
              return (
                <li key={row.group} className="mobile-pb-overview-item">
                  {href ? (
                    <Link className="mobile-pb-overview-card" to={href} aria-label={label}>
                      {body}
                    </Link>
                  ) : (
                    <div
                      className={`mobile-pb-overview-card${row.hasBest ? '' : ' is-empty'}`}
                      aria-label={label}
                    >
                      {body}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
          <p className="mobile-pb-overview-note">{PB_SCOPE_NOTE}</p>
        </>
      )}
    </section>
  )
}
