import { useState } from 'react'
import { buildGroupTrailMetrics, buildTrailGroupBars } from '../data/trailProfile.js'
import { IconChevronDown, IconHourglass, IconMountain, IconPlayCircle, IconTrendingUp } from './Icons'

function gainLossText(metrics) {
  const parts = [
    metrics.elevationGainM !== null ? `+${metrics.elevationGainM}` : '',
    metrics.elevationLossM !== null ? `-${metrics.elevationLossM}` : '',
  ].filter(Boolean)
  return parts.length ? `${parts.join(' / ')} m` : '待公布'
}

function cutoffCellText(metrics) {
  if (metrics.cutoffAvailable) return metrics.cutoffText
  if (!metrics.cutoffText || metrics.cutoffText === '待公布') return '待公布'
  return `${metrics.cutoffText}（待公布）`
}

function cutoffMomentText(metrics) {
  if (metrics.cutoffEstimate) {
    const days = metrics.cutoffEstimate.daysLater
    const suffix = days > 1 ? `（+${days} 天）` : metrics.cutoffCrossDay ? '（次日）' : ''
    return `${metrics.cutoffEstimateText}${suffix}`
  }
  if (!metrics.cutoffAvailable) return '关门时长待公布'
  return metrics.startParsed ? '待公布' : '起跑时间待公布'
}

function TrailMetricList({ metrics }) {
  return (
    <dl className="trail-metrics-list">
      <div className="trail-metric">
        <dt><IconTrendingUp size={14} aria-hidden="true" /> <span>累计爬升/下降</span></dt>
        <dd>{gainLossText(metrics)}</dd>
      </div>
      <div className="trail-metric">
        <dt><IconMountain size={14} aria-hidden="true" /> <span>爬升密度</span></dt>
        <dd>{metrics.climbDensity === null ? '待公布' : `${metrics.climbDensity} m/km`}</dd>
      </div>
      <div className="trail-metric">
        <dt><IconHourglass size={14} aria-hidden="true" /> <span>关门时长</span></dt>
        <dd>{cutoffCellText(metrics)}</dd>
      </div>
      <div className="trail-metric">
        <dt><IconPlayCircle size={14} aria-hidden="true" /> <span>预计关门时刻</span></dt>
        <dd>{cutoffMomentText(metrics)}</dd>
      </div>
    </dl>
  )
}

function TrailMetricNote({ metrics, showEmptyNote = true }) {
  if (metrics.cutoffEstimate) {
    return (
      <p className="trail-metrics-note">
        按起跑 {metrics.startText} + 关门 {metrics.cutoffText} 推算（Asia/Shanghai），仅供参考，以主办方最新公告为准。
      </p>
    )
  }
  if (!showEmptyNote) return null
  return <p className="trail-metrics-note">起跑时间或关门时长无法解析时不估算，原样显示并标「待公布」。</p>
}

// 单个越野组别的附加指标：累计爬升/下降、爬升密度、关门时长与预计关门时刻（Asia/Shanghai）。
export function TrailGroupMetrics({ race, group, showEmptyNote = true }) {
  const metrics = buildGroupTrailMetrics(race, group)
  return (
    <div className="trail-metrics">
      <TrailMetricList metrics={metrics} />
      <TrailMetricNote metrics={metrics} showEmptyNote={showEmptyNote} />
    </div>
  )
}

// 赛事级越野组别指标：各组别指标收拢在一个区块内，避免与横向对比表、组别字段重复堆叠。
export function TrailRaceMetrics({ race }) {
  const groups = Array.isArray(race?.groups) ? race.groups : []
  if (!groups.length) return null
  return (
    <div className="panel trail-metrics-panel">
      <h2>越野组别指标</h2>
      <div className="trail-metrics">
        {groups.map((group, index) => {
          const metrics = buildGroupTrailMetrics(race, group)
          return (
            <div className="trail-metrics-group" key={group.name || index}>
              <h3 className="trail-metrics-group-title">{group.name || `组别 ${index + 1}`}</h3>
              <TrailMetricList metrics={metrics} />
              <TrailMetricNote metrics={metrics} />
            </div>
          )
        })}
      </div>
    </div>
  )
}

// 多组别横向对比条（纯 CSS 语义化表格）。没有官方剖面时明确提示，不臆造；有数据时默认收起。
export function TrailGroupBars({ race }) {
  const [open, setOpen] = useState(false)
  const bars = buildTrailGroupBars(race).filter((row) => row.groupName)
  const note = '仅提供累计爬升与关门时长，暂无赛道剖面/关门点数据'
  if (!bars.length) {
    return (
      <div className="trail-bars trail-bars-empty">
        <p className="trail-metrics-empty"><IconMountain size={13} aria-hidden="true" /> {note}</p>
      </div>
    )
  }
  const contentId = `trail-bars-body-${String(race?.id || 'race').replace(/[^A-Za-z0-9_-]/g, '-')}`
  return (
    <div className="trail-bars" role="group" aria-label="多组别横向对比：爬升密度与关门时长">
      <div className="trail-bars-head">
        <h4 className="trail-bars-title">多组别横向对比</h4>
        <button
          type="button"
          className="trail-bars-toggle"
          aria-expanded={open}
          aria-controls={contentId}
          aria-label={open ? '收起多组别横向对比' : '展开多组别横向对比'}
          onClick={() => setOpen((value) => !value)}
        >
          <IconChevronDown size={15} className="trail-bars-chevron" aria-hidden="true" />
          <span>{open ? '收起' : '展开'}</span>
        </button>
      </div>
      <div className="trail-bars-body" id={contentId} hidden={!open}>
        <p className="trail-bars-note"><IconMountain size={13} aria-hidden="true" /> {note}</p>
        <table className="trail-bars-table">
          <caption className="visually-hidden">各组别累计爬升/下降、爬升密度、关门时长与预计关门时刻</caption>
          <thead>
            <tr>
              <th scope="col">组别</th>
              <th scope="col">爬升 / 下降</th>
              <th scope="col">爬升密度</th>
              <th scope="col">关门时长</th>
              <th scope="col">预计关门时刻</th>
            </tr>
          </thead>
          <tbody>
            {bars.map((row) => (
              <tr key={row.groupName}>
                <th scope="row">{row.groupName}</th>
                <td>{gainLossText(row)}</td>
                <td>
                  <span className="trail-bar-value">{row.climbDensity === null ? '待公布' : `${row.climbDensity} m/km`}</span>
                  {row.densityPercent !== null && (
                    <span className="trail-bar" aria-hidden="true">
                      <span className="trail-bar-fill" style={{ width: `${Math.max(4, row.densityPercent)}%` }} />
                    </span>
                  )}
                </td>
                <td>
                  <span className="trail-bar-value">{cutoffCellText(row)}</span>
                  {row.cutoffPercent !== null && (
                    <span className="trail-bar" aria-hidden="true">
                      <span className="trail-bar-fill trail-bar-fill-cutoff" style={{ width: `${Math.max(4, row.cutoffPercent)}%` }} />
                    </span>
                  )}
                </td>
                <td>{cutoffMomentText(row)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
