import { IconAscent, IconClock, IconDescent } from './Icons'
import {
  TRAIL_BARS_TITLE,
  TRAIL_FOOTNOTE,
  TRAIL_NO_PROFILE_NOTE,
  trailBarRows,
  trailGroupRows,
} from '../raceFitUi'

// 越野组别指标（仅 race.type === 'trail' 渲染）：每组累计爬升/下降、爬升密度、关门时长与
// 预计关门时刻（Asia/Shanghai），以及多组别横向对比条；无官方剖面时不臆造，按 PC 文案提示。
export default function MobileRaceTrailMetrics({ race }) {
  if (race?.type !== 'trail') return null
  const rows = trailGroupRows(race)
  const bars = trailBarRows(race)

  return (
    <section className="mobile-detail-card mobile-trail-card" aria-labelledby="mobile-trail-title">
      <h2 id="mobile-trail-title" className="mobile-section-title">越野组别指标</h2>
      <p className="mobile-trail-note">{TRAIL_FOOTNOTE}</p>

      {rows.length === 0 ? (
        <p className="mobile-trail-empty">暂无组别信息</p>
      ) : (
        <ul className="mobile-trail-list">
          {rows.map((row) => (
            <li key={row.key} className="mobile-trail-group">
              <h3 className="mobile-trail-group-name">{row.name}</h3>
              <dl className="mobile-trail-metrics">
                <div className="mobile-trail-metric">
                  <dt>
                    <IconAscent size={13} aria-hidden="true" />
                    <IconDescent size={13} aria-hidden="true" />
                    <span>累计爬升/下降</span>
                  </dt>
                  <dd>{row.gainLossText}</dd>
                </div>
                <div className="mobile-trail-metric">
                  <dt><span>爬升密度</span></dt>
                  <dd>{row.densityText}</dd>
                </div>
                <div className="mobile-trail-metric">
                  <dt>
                    <IconClock size={13} aria-hidden="true" />
                    <span>关门时长</span>
                  </dt>
                  <dd>{row.cutoffText}</dd>
                </div>
                <div className="mobile-trail-metric">
                  <dt><span>预计关门时刻</span></dt>
                  <dd>{row.cutoffMomentText}</dd>
                </div>
              </dl>
              <p className="mobile-trail-group-note">{row.note}</p>
            </li>
          ))}
        </ul>
      )}

      <div
        className="mobile-trail-bars"
        role="group"
        aria-label="多组别横向对比：爬升密度与关门时长"
      >
        <h3 className="mobile-trail-bars-title">{TRAIL_BARS_TITLE}</h3>
        <p className="mobile-trail-bars-note">{TRAIL_NO_PROFILE_NOTE}</p>
        {bars.length > 0 && (
          <ul className="mobile-trail-bar-list">
            {bars.map((row) => (
              <li key={row.groupName} className="mobile-trail-bar-row">
                <span className="mobile-trail-bar-name">{row.groupName}</span>
                <div className="mobile-trail-bar-item">
                  <span className="mobile-trail-bar-value">爬升密度 {row.densityText}</span>
                  {row.densityPercent !== null && (
                    <span className="mobile-trail-bar" aria-hidden="true">
                      <span
                        className="mobile-trail-bar-fill"
                        style={{ width: `${Math.max(4, row.densityPercent)}%` }}
                      />
                    </span>
                  )}
                </div>
                <div className="mobile-trail-bar-item">
                  <span className="mobile-trail-bar-value">关门 {row.cutoffText}</span>
                  {row.cutoffPercent !== null && (
                    <span className="mobile-trail-bar" aria-hidden="true">
                      <span
                        className="mobile-trail-bar-fill is-cutoff"
                        style={{ width: `${Math.max(4, row.cutoffPercent)}%` }}
                      />
                    </span>
                  )}
                </div>
                <span className="mobile-trail-bar-moment">预计关门 {row.cutoffMomentText}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
