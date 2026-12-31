import { groupByWeek, weekLabel } from '../../../shared/trainingCalendar.js'
import {
  formatAverageRpe,
  formatDistance,
  formatDuration,
  summarizeTrainings,
} from '../../../shared/trainings.js'
import MobileTrainingStats from './mobile-training-stats.jsx'

// 周汇总视图：周跑量趋势（近 12 周 + 4 周滚动均值）、训练负荷/ACR 与自然周卡片。
// items 为仅受类型筛选影响的全量打卡；周柱/周卡片可下钻到该周的列表。
export default function MobileTrainingWeeks({ items, loading, onDrillWeek }) {
  const weeks = groupByWeek(items)
  const stats = <MobileTrainingStats items={items} onDrillWeek={onDrillWeek} />
  if (!weeks.length) {
    return (
      <section className="mobile-training-panel" aria-label="训练周汇总">
        <div className="mobile-empty-state mobile-training-empty">
          <p>{loading ? '正在加载训练…' : '还没有训练记录，先手动打卡一次吧。'}</p>
        </div>
        {stats}
      </section>
    )
  }
  return (
    <section className="mobile-training-panel" aria-label="训练周汇总">
      {stats}
      <ul className="mobile-training-week-list" role="list">
        {weeks.map(({ info, items: weekItems }) => {
          const summary = summarizeTrainings(weekItems)
          return (
            <li key={info.key} className="mobile-training-week-card">
              <div className="mobile-training-week-head">
                <h3>{weekLabel(info)}</h3>
                <button
                  type="button"
                  className="mobile-training-row-btn"
                  onClick={() => onDrillWeek?.(info.key)}
                  aria-label={`查看 ${weekLabel(info)} 的训练记录`}
                >
                  查看该周
                </button>
              </div>
              <div className="mobile-training-week-stats">
                <span><strong>{summary.count}</strong> 次</span>
                <span><strong>{formatDistance(summary.distanceKm)}</strong></span>
                <span><strong>{formatDuration(summary.durationMin)}</strong></span>
                <span>平均 RPE <strong>{formatAverageRpe(summary.averageRpe)}</strong></span>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
