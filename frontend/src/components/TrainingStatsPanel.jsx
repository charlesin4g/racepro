import { useMemo, useState } from 'react'
import { IconChart, IconTrendingUp } from './Icons'
import {
  LOAD_BASES,
  LOAD_DISCLAIMER,
  buildWeeklySeries,
  formatLoad,
  formatRatio,
  maxSeriesValue,
  summarizeLoad,
} from '../data/trainingStats'
import { formatDistance, formatDuration, trainingTypeMeta } from '../data/trainings'
import { weekInfo } from '../data/trainingCalendar'

// 阶段 04-A（Q7）：周跑量趋势（含 4 周滚动均值）与训练负荷估算（急性:慢性比）。
// 仅作为「周汇总」视图内的数据区块，不设独立入口；图表不单独依靠颜色编码，并附文字表。
export default function TrainingStatsPanel({ items, now }) {
  const [basis, setBasis] = useState('distance')
  // 周柱状图下钻：点击某周柱条打开该周训练列表（再点收起）；数据表每行也提供可访问的等价入口。
  const [drillKey, setDrillKey] = useState('')
  const series = useMemo(() => buildWeeklySeries(items, { basis, ...(now ? { now } : {}) }), [items, basis, now])
  const load = useMemo(() => summarizeLoad(items, { basis, ...(now ? { now } : {}) }), [items, basis, now])
  const maxValue = Math.max(maxSeriesValue(series), 1)
  const maxLoad = Math.max(...series.map((row) => row.load), 1)
  const hasTrendData = series.some((row) => row.hasData)
  const drillRow = drillKey ? series.find((row) => row.key === drillKey) : null
  const drillItems = useMemo(() => {
    if (!drillKey) return []
    return (items || [])
      .filter((item) => weekInfo(item.date)?.key === drillKey)
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || Number(b.id || 0) - Number(a.id || 0))
  }, [items, drillKey])
  const toggleDrill = (key) => setDrillKey((current) => (current === key ? '' : key))

  return (
    <div className="training-stats">
      <p className="training-stats-scope" role="note">
        周汇总（周跑量趋势、训练负荷与下方周卡片）统计全部日期的打卡，不受日期范围筛选影响；训练类型筛选已生效。
      </p>
      <section className="training-trend" aria-labelledby="training-trend-heading">
        <div className="training-block-head">
          <h3 id="training-trend-heading"><IconTrendingUp size={15} /> 周跑量趋势与 4 周滚动均值</h3>
          <p className="training-block-desc">仅统计「跑 / 越野」打卡的距离（km）；只显示近 12 周，含本周。点击柱条可查看该周训练记录。</p>
        </div>
        {!hasTrendData ? (
          <p className="training-block-empty">暂无足够数据生成周跑量趋势。</p>
        ) : (
          <>
            <div className="training-chart" role="img" aria-label="近 12 周周跑量柱状图与 4 周滚动均值折线">
              {series.map((row) => (
                <button
                  type="button"
                  className={`training-chart-col${drillKey === row.key ? ' on' : ''}`}
                  key={row.key}
                  aria-pressed={drillKey === row.key}
                  aria-label={`查看 ${row.start} ~ ${row.end} 周训练：跑量 ${formatDistance(row.distanceKm)}，4 周均值 ${formatDistance(row.rollingAvg4)}`}
                  title={`${row.start} ~ ${row.end}：${formatDistance(row.distanceKm)}，4 周均值 ${formatDistance(row.rollingAvg4)}`}
                  onClick={() => toggleDrill(row.key)}
                >
                  <span className="training-chart-bars">
                    <span
                      className="training-chart-bar"
                      style={{ height: `${Math.max(2, Math.round((row.distanceKm / maxValue) * 100))}%` }}
                      aria-hidden="true"
                    />
                    <span
                      className="training-chart-avg"
                      style={{ bottom: `${Math.min(100, Math.round((row.rollingAvg4 / maxValue) * 100))}%` }}
                      aria-hidden="true"
                    />
                  </span>
                  <span className="training-chart-label" aria-hidden="true">{row.start.slice(5)}</span>
                </button>
              ))}
            </div>
            {drillRow && (
              <div className="training-week-drill" role="region" aria-label={`${drillRow.start} ~ ${drillRow.end} 周训练记录`}>
                <div className="training-week-drill-head">
                  <h4>{drillRow.start} ~ {drillRow.end} 周训练（{drillItems.length} 次）</h4>
                  <button type="button" className="btn sm" onClick={() => setDrillKey('')}>收起该周</button>
                </div>
                {drillItems.length ? (
                  <ul className="training-week-drill-list" role="list">
                    {drillItems.map((item) => {
                      const meta = trainingTypeMeta(item.type)
                      const details = [
                        item.distanceKm !== null && item.distanceKm !== undefined && item.distanceKm !== ''
                          ? formatDistance(item.distanceKm) : '',
                        item.durationMin !== null && item.durationMin !== undefined && item.durationMin !== ''
                          ? formatDuration(item.durationMin) : '',
                        item.rpe !== null && item.rpe !== undefined && item.rpe !== '' ? `RPE ${item.rpe}` : '',
                      ].filter(Boolean).join(' · ')
                      return (
                        <li key={item.id ?? `${item.date}-${item.type}`} className="training-week-drill-item">
                          <span className="training-week-drill-date">{item.date}</span>
                          <span className={`pill ${meta.tone}`}>{meta.label}</span>
                          <span className="training-week-drill-details">{details || '无距离/时长数据'}</span>
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className="training-block-empty">该周没有训练记录。</p>
                )}
              </div>
            )}
            <details className="training-chart-table">
              <summary>查看周跑量数据表</summary>
              <div className="training-table-wrap">
                <table className="training-table">
                  <caption className="visually-hidden">近 12 周周跑量与 4 周滚动均值</caption>
                  <thead>
                    <tr><th scope="col">周</th><th scope="col">跑量</th><th scope="col">4 周均值</th><th scope="col">负荷（{basis === 'duration' ? '按时长' : '按距离'}）</th><th scope="col">该周训练</th></tr>
                  </thead>
                  <tbody>
                    {series.map((row) => (
                      <tr key={row.key}>
                        <th scope="row">{row.start.slice(5)} ~ {row.end.slice(5)}</th>
                        <td>{formatDistance(row.distanceKm)}</td>
                        <td>{formatDistance(row.rollingAvg4)}</td>
                        <td>{formatLoad(row.load)}</td>
                        <td>
                          <button
                            type="button"
                            className="btn sm training-week-drill-btn"
                            aria-label={`查看 ${row.start} 至 ${row.end} 周的训练记录`}
                            aria-pressed={drillKey === row.key}
                            onClick={() => toggleDrill(row.key)}
                          >
                            {drillKey === row.key ? '收起' : '查看该周'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}
      </section>

      <section className="training-load" aria-labelledby="training-load-heading">
        <div className="training-block-head">
          <h3 id="training-load-heading"><IconChart size={15} /> 训练负荷估算</h3>
          <div className="seg" role="group" aria-label="负荷口径">
            {LOAD_BASES.map((option) => (
              <button
                key={option.value}
                type="button"
                className={basis === option.value ? 'on' : ''}
                aria-pressed={basis === option.value}
                onClick={() => setBasis(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        <p className="training-load-note" role="note">{LOAD_DISCLAIMER}</p>
        {!load.hasData ? (
          <p className="training-block-empty">暂无已完成打卡，无法估算负荷。</p>
        ) : (
          <>
            <div className="training-load-cards">
              <div className="training-load-card">
                <span className="training-load-label">本周估算负荷</span>
                <strong className="training-load-value">{formatLoad(load.current)}</strong>
              </div>
              <div className="training-load-card">
                <span className="training-load-label">4 周平均周负荷</span>
                <strong className="training-load-value">{formatLoad(load.average)}</strong>
              </div>
              <div className="training-load-card">
                <span className="training-load-label">急性:慢性比（ACR）</span>
                <strong className="training-load-value">{formatRatio(load.ratio)}</strong>
                <span className="training-load-trend">{load.label}</span>
              </div>
            </div>
            <div className="training-load-bars" role="img" aria-label="近 4 周训练负荷柱状图">
              {load.weeks.map((row) => (
                <div className="training-load-bar-col" key={row.key} title={`${row.start} ~ ${row.end}：负荷 ${formatLoad(row.load)}`}>
                  <span
                    className="training-load-bar"
                    style={{ height: `${Math.max(3, Math.round((row.load / maxLoad) * 100))}%` }}
                    aria-hidden="true"
                  />
                  <span className="training-load-bar-label">{row.start.slice(5)}</span>
                </div>
              ))}
            </div>
            {load.missingRpe > 0 && (
              <p className="training-load-missing">近 4 周有 {load.missingRpe} 次打卡缺 RPE，未计入负荷。</p>
            )}
            <p className="training-block-desc">
              口径：周负荷 = Σ（单次 {basis === 'duration' ? '时长 min' : '距离 km'} × RPE）；ACR = 最近 1 周负荷 ÷ 近 4 周平均周负荷，近 4 周无负荷时显示「数据不足」。
            </p>
          </>
        )}
      </section>
    </div>
  )
}
