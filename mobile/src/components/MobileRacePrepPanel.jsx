import { useEffect, useMemo, useState } from 'react'
import { request } from '../api'
import {
  PREP_LOAD_ERROR,
  errorMessage,
  prepRangeFromRaceDate,
  prepSummaryText,
  summarizePrepWindow,
  trainingsRangePath,
} from '../raceDetail'

// 赛前 4 周训练摘要：只读汇总开赛日前 4 周内的训练完成次数与累计距离；日期非法时不发请求。
export default function MobileRacePrepPanel({ raceDate = '' }) {
  const range = useMemo(() => prepRangeFromRaceDate(raceDate), [raceDate])
  const [state, setState] = useState({ loading: true, items: [], error: '' })
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!range) {
      setState({ loading: false, items: [], error: '' })
      return undefined
    }
    let active = true
    setState((prev) => ({ ...prev, loading: true, error: '' }))
    request(trainingsRangePath(range)).then(
      (list) => {
        if (active) setState({ loading: false, items: Array.isArray(list) ? list : [], error: '' })
      },
      (error) => {
        if (active) setState({ loading: false, items: [], error: errorMessage(error, PREP_LOAD_ERROR) })
      },
    )
    return () => { active = false }
  }, [range?.from, range?.to, retry])

  const summary = useMemo(() => summarizePrepWindow(state.items), [state.items])
  const text = prepSummaryText(summary)

  return (
    <section className="mobile-detail-card mobile-race-panel" aria-labelledby="mobile-race-prep-heading">
      <div className="mobile-race-panel-head">
        <div>
          <span className="mobile-race-panel-eyebrow">02 PRE-RACE TRAINING</span>
          <h2 id="mobile-race-prep-heading" className="mobile-race-panel-title">赛前 4 周训练</h2>
        </div>
      </div>
      {!range ? (
        <p className="mobile-race-empty">开赛日期确定后会显示开赛日前 4 周的训练摘要。</p>
      ) : state.loading ? (
        <p className="mobile-race-status-text" role="status" aria-live="polite">正在加载赛前训练…</p>
      ) : state.error ? (
        <div className="mobile-race-error-row" role="alert">
          <span>{state.error}</span>
          <button type="button" className="mobile-retry-btn" onClick={() => setRetry((value) => value + 1)}>
            重试
          </button>
        </div>
      ) : summary.count === 0 ? (
        <p className="mobile-race-empty">
          {range.from} 至 {range.to} 没有训练记录，打卡后这里会显示完成次数与累计距离。
        </p>
      ) : (
        <>
          <p className="mobile-prep-range">统计区间：{range.from} 至 {range.to}</p>
          <div className="mobile-prep-stats">
            <div className="mobile-prep-stat">
              <strong>{text.count}</strong>
              <span>训练次数</span>
            </div>
            <div className="mobile-prep-stat">
              <strong>{text.distanceText}</strong>
              <span>累计距离</span>
            </div>
          </div>
        </>
      )}
    </section>
  )
}
