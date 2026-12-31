import { useMemo, useState } from 'react'
import {
  LOAD_BASES,
  LOAD_DISCLAIMER,
  TREND_WEEKS,
  buildWeeklySeries,
  formatLoad,
  formatRatio,
  maxSeriesValue,
  summarizeLoad,
} from '../../../shared/trainingStats.js'
import { formatDistance } from '../../../shared/trainings.js'
import { summarizeTrend } from '../trainingView.js'
import { IconChartView, IconTrendingUp } from './mobile-training-icons.jsx'

// 周跑量趋势（近 12 周 + 4 周滚动均值）与训练负荷估算（急性:慢性比 ACR）。
// 免责声明 LOAD_DISCLAIMER 常驻渲染（含无数据空态）；周柱/数据表可下钻到该周列表。
export default function MobileTrainingStats({ items, onDrillWeek, now }) {
  const [basis, setBasis] = useState('distance')
  const series = useMemo(
    () => buildWeeklySeries(items, { basis, weeks: TREND_WEEKS, ...(now ? { now } : {}) }),
    [items, basis, now],
  )
  const load = useMemo(
    () => summarizeLoad(items, { basis, ...(now ? { now } : {}) }),
    [items, basis, now],
  )
  const trend = useMemo(() => summarizeTrend(series), [series])
  const maxValue = Math.max(maxSeriesValue(series), 1)
  const maxLoad = Math.max(...series.map((row) => row.load), 1)
  const hasTrendData = series.some((row) => row.hasData)

  return (
    <div className="mobile-training-stats">
      <p className="mobile-training-scope" role="note">
        周汇总（周跑量趋势、训练负荷与下方周卡片）统计全部日期的打卡，不受日期范围筛选影响；训练类型筛选已生效。
      </p>

      <section className="mobile-training-trend" aria-labelledby="m-training-trend-heading">
        <div className="mobile-training-block-head">
          <h3 id="m-training-trend-heading"><IconTrendingUp size={15} /> 周跑量趋势与 4 周滚动均值</h3>
          <p className="mobile-training-block-desc">
            仅统计「跑 / 越野」打卡的距离（km）；只显示近 {TREND_WEEKS} 周，含本周。点击柱条可查看该周训练记录。
          </p>
        </div>
        {!hasTrendData ? (
          <p className="mobile-training-block-empty">{trend.text}</p>
        ) : (
          <>
            <p className="mobile-training-trend-summary" role="status">{trend.text}</p>
            <div className="mobile-training-chart-scroll">
              <div
                className="mobile-training-chart"
                role="group"
                aria-label={`近 ${TREND_WEEKS} 周周跑量柱状图与 4 周滚动均值折线`}
              >
                {series.map((row) => (
                  <button
                    key={row.key}
                    type="button"
                    className="mobile-training-chart-col"
                    aria-label={`查看 ${row.start} ~ ${row.end} 周训练：跑量 ${formatDistance(row.distanceKm)}，4 周均值 ${formatDistance(row.rollingAvg4)}`}
                    title={`${row.start} ~ ${row.end}：${formatDistance(row.distanceKm)}，4 周均值 ${formatDistance(row.rollingAvg4)}`}
                    onClick={() => onDrillWeek?.(row.key)}
                  >
                    <span className="mobile-training-chart-bars" aria-hidden="true">
                      <span
                        className="mobile-training-chart-bar"
                        style={{ height: `${Math.max(2, Math.round((row.distanceKm / maxValue) * 100))}%` }}
                      />
                      <span
                        className="mobile-training-chart-avg"
                        style={{ bottom: `${Math.min(100, Math.round((row.rollingAvg4 / maxValue) * 100))}%` }}
                      />
                    </span>
                    <span className="mobile-training-chart-label" aria-hidden="true">
                      {row.start.slice(5)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
            <details className="mobile-training-chart-table">
              <summary>查看周跑量数据表</summary>
              <div className="mobile-training-table-wrap">
                <table className="mobile-training-table">
                  <caption className="mobile-sr-only">近 {TREND_WEEKS} 周周跑量与 4 周滚动均值</caption>
                  <thead>
                    <tr>
                      <th scope="col">周</th>
                      <th scope="col">跑量</th>
                      <th scope="col">4 周均值</th>
                      <th scope="col">负荷（{basis === 'duration' ? '按时长' : '按距离'}）</th>
                      <th scope="col">该周训练</th>
                    </tr>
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
                            className="mobile-training-row-btn"
                            aria-label={`查看 ${row.start} 至 ${row.end} 周的训练记录`}
                            onClick={() => onDrillWeek?.(row.key)}
                          >
                            查看该周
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

      <section className="mobile-training-load" aria-labelledby="m-training-load-heading">
        <div className="mobile-training-block-head">
          <h3 id="m-training-load-heading"><IconChartView size={15} /> 训练负荷估算</h3>
          <div className="mobile-training-seg" role="group" aria-label="负荷口径">
            {LOAD_BASES.map((option) => (
              <button
                key={option.value}
                type="button"
                className={basis === option.value ? 'is-on' : ''}
                aria-pressed={basis === option.value}
                onClick={() => setBasis(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        {/* 免责声明常驻：无论是否有数据都渲染，不能被空态/筛选隐藏 */}
        <p className="mobile-training-load-note" role="note">{LOAD_DISCLAIMER}</p>
        {!load.hasData ? (
          <p className="mobile-training-block-empty">暂无已完成打卡，无法估算负荷。</p>
        ) : (
          <>
            <div className="mobile-training-load-cards">
              <div className="mobile-training-load-card">
                <span className="mobile-training-load-label">本周估算负荷</span>
                <strong className="mobile-training-load-value">{formatLoad(load.current)}</strong>
              </div>
              <div className="mobile-training-load-card">
                <span className="mobile-training-load-label">4 周平均周负荷</span>
                <strong className="mobile-training-load-value">{formatLoad(load.average)}</strong>
              </div>
              <div className="mobile-training-load-card">
                <span className="mobile-training-load-label">急性:慢性比（ACR）</span>
                <strong className="mobile-training-load-value">{formatRatio(load.ratio)}</strong>
                <span className="mobile-training-load-trend">{load.label}</span>
              </div>
            </div>
            <div className="mobile-training-load-bars" role="img" aria-label="近 4 周训练负荷柱状图">
              {load.weeks.map((row) => (
                <div
                  className="mobile-training-load-bar-col"
                  key={row.key}
                  title={`${row.start} ~ ${row.end}：负荷 ${formatLoad(row.load)}`}
                >
                  <span
                    className="mobile-training-load-bar"
                    style={{ height: `${Math.max(3, Math.round((row.load / maxLoad) * 100))}%` }}
                    aria-hidden="true"
                  />
                  <span className="mobile-training-load-bar-label">{row.start.slice(5)}</span>
                </div>
              ))}
            </div>
            {load.missingRpe > 0 && (
              <p className="mobile-training-load-missing">近 4 周有 {load.missingRpe} 次打卡缺 RPE，未计入负荷。</p>
            )}
            <p className="mobile-training-block-desc">
              口径：周负荷 = Σ（单次 {basis === 'duration' ? '时长 min' : '距离 km'} × RPE）；ACR = 最近 1 周负荷 ÷ 近 4 周平均周负荷，近 4 周无负荷时显示「数据不足」。
            </p>
          </>
        )}
      </section>
    </div>
  )
}
