import { gearCardMeta } from '../gearView.js'
import MobileGearProgress from './mobile-gear-progress.jsx'

// 装备列表卡片：名称、类别/状态标签、累计里程/次数、寿命进度条与磨损标签；点击进入详情。
export default function MobileGearCard({ gear, onOpen }) {
  const meta = gearCardMeta(gear)
  return (
    <article className="mobile-gear-card">
      <button
        type="button"
        className="mobile-gear-card-btn"
        onClick={() => onOpen?.(gear)}
        aria-label={`查看装备详情：${meta.name}`}
      >
        <span className="mobile-gear-card-head">
          <span className="mobile-gear-card-name">{meta.name}</span>
          <span className="mobile-gear-card-tags">
            <span className={`mobile-gear-pill is-${meta.categoryTone}`}>{meta.categoryLabel}</span>
            <span className={`mobile-gear-pill is-${meta.statusTone}`}>{meta.statusLabel}</span>
          </span>
        </span>
        <span className="mobile-gear-card-metrics">
          <span className="mobile-gear-metric">
            <span className="mobile-gear-metric-label">累计里程</span>
            <span className="mobile-gear-metric-value">{meta.usageKmText}</span>
          </span>
          <span className="mobile-gear-metric">
            <span className="mobile-gear-metric-label">使用次数</span>
            <span className="mobile-gear-metric-value">{meta.useCountText}</span>
          </span>
        </span>
      </button>
      <MobileGearProgress gear={gear} variant="card" />
    </article>
  )
}
