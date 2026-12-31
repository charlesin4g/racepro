import { gearProgressView, gearDetailWearNote } from '../gearView.js'

// 装备寿命进度：有 lifespanPercent 时渲染 role="progressbar"，无阈值时显示「未设置寿命阈值」。
// variant='card' 用于列表卡片，'detail' 用于详情页（附磨损状态说明）。
export default function MobileGearProgress({ gear, variant = 'card' }) {
  const view = gearProgressView(gear)
  const progress = view.hasPercent ? (
    <div
      className={`mobile-gear-progress is-${view.wearTone}`}
      role="progressbar"
      aria-label="寿命进度"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={view.barWidth}
      aria-valuetext={view.ariaValueText}
    >
      <span className="mobile-gear-progress-fill" style={{ width: `${view.barWidth}%` }} />
    </div>
  ) : null
  const head = (
    <div className="mobile-gear-progress-head">
      <span>寿命进度</span>
      <span className={`mobile-gear-progress-value${view.hasPercent ? '' : ' is-none'}`}>
        {view.hasPercent ? view.percentText : '未设置寿命阈值'}
      </span>
    </div>
  )
  if (variant === 'detail') {
    return (
      <div className="mobile-gear-detail-progress">
        {head}
        {progress}
        <p className="mobile-gear-wear-note">{gearDetailWearNote(gear)}</p>
      </div>
    )
  }
  return (
    <div className="mobile-gear-progress-block">
      {head}
      {progress}
      <div className="mobile-gear-card-wear">
        <span className={`mobile-gear-pill is-${view.wearTone}`}>{view.wearLabel}</span>
        {view.remainingText && (
          <span className="mobile-gear-card-remaining">{view.remainingText}</span>
        )}
      </div>
    </div>
  )
}
