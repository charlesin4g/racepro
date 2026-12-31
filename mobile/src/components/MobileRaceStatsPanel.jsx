import { useEffect, useState } from 'react'
import { request } from '../api'
import {
  percentileBasisLabel,
  resultStatsLead,
  resultStatsPath,
  resultStatsView,
} from '../raceDetail'

// 同场成绩分布与本人百分位（匿名聚合）：样本不足或请求失败时静默不显示，不打断页面其它区块。
export default function MobileRaceStatsPanel({ raceId, group = '' }) {
  const [stats, setStats] = useState(null)

  useEffect(() => {
    if (!raceId) return undefined
    let active = true
    const controller = new AbortController()
    setStats(null)
    request(resultStatsPath(raceId, group), { signal: controller.signal }).then(
      (data) => { if (active) setStats(resultStatsView(data)) },
      () => { if (active) setStats(null) },
    )
    return () => {
      active = false
      controller.abort()
    }
  }, [raceId, group])

  if (!stats?.visible) return null
  const me = stats.me

  return (
    <section className="mobile-detail-card mobile-race-panel" aria-label="同场成绩分布">
      <div className="mobile-race-panel-head">
        <div>
          <span className="mobile-race-panel-eyebrow">RACE STATS</span>
          <h2 className="mobile-race-panel-title">同场成绩分布</h2>
        </div>
      </div>
      <p className="mobile-stats-lead">{resultStatsLead(stats, group)}</p>
      {me && (
        <div className="mobile-stats-me">
          <span className="mobile-stats-me-label">同场百分位</span>
          <strong className="mobile-stats-me-value">{me.label}</strong>
          <span className="mobile-stats-me-basis">{percentileBasisLabel(me)}</span>
          {me.netTime && <span className="mobile-stats-me-time">净成绩 {me.netTime}</span>}
        </div>
      )}
      <dl className="mobile-stats-quartiles">
        {stats.quartiles.map((item) => (
          <div key={item.key}>
            <dt>{item.label}</dt>
            <dd>{item.value || '—'}</dd>
          </div>
        ))}
      </dl>
      {stats.buckets.length > 0 && (
        <ul className="mobile-stats-buckets" aria-label="成绩分布桶">
          {stats.buckets.map((bucket) => (
            <li key={bucket.key || bucket.label} className="mobile-stats-bucket">
              <span>{bucket.label}</span>
              <span className="mobile-stats-bucket-bar" aria-hidden="true">
                <span style={{ width: `${bucket.width}%` }} />
              </span>
              <span className="mobile-stats-bucket-count">{bucket.countText}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
