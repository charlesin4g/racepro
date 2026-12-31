import { useEffect, useMemo, useState } from 'react'
import { fetchTrainings, formatDistance } from '../data/trainings'
import { prepWindow, summarizePrepWindow } from '../data/racePrep'

// 个人赛事详情「赛前 4 周训练」区块（设计 #prep）：
// 只读汇总开赛日前 4 周内的训练完成次数与累计距离，无数据时显示空态；不做计划或提醒。
export default function RacePrep({ item, liveRace }) {
  const raceDate = liveRace?.date || item?.date || ''
  const range = useMemo(() => prepWindow(raceDate), [raceDate])
  const [state, setState] = useState({ loading: true, items: [], error: '' })
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!range) {
      setState({ loading: false, items: [], error: '' })
      return undefined
    }
    let active = true
    setState((prev) => ({ ...prev, loading: true, error: '' }))
    fetchTrainings(range).then(
      (list) => {
        if (active) setState({ loading: false, items: Array.isArray(list) ? list : [], error: '' })
      },
      (error) => {
        if (active) setState({ loading: false, items: [], error: error?.message || '加载赛前训练失败。' })
      },
    )
    return () => { active = false }
  }, [range?.from, range?.to, retry])

  const summary = useMemo(() => summarizePrepWindow(state.items), [state.items])

  return (
    <section id="prep" className="panel personal-panel race-prep-panel" aria-labelledby="race-prep-heading">
      <div className="panel-h personal-result-head">
        <div className="personal-panel-heading">
          <span className="personal-panel-eyebrow"><span className="personal-panel-eyebrow-idx">02</span> PRE-RACE TRAINING</span>
          <h2 id="race-prep-heading">赛前 4 周训练</h2>
        </div>
      </div>
      {!range ? (
        <p className="race-prep-empty">开赛日期确定后会显示开赛日前 4 周的训练摘要。</p>
      ) : state.loading ? (
        <p className="race-prep-status" role="status" aria-live="polite">正在加载赛前训练…</p>
      ) : state.error ? (
        <div className="race-prep-error" role="alert">
          <span>{state.error}</span>
          <button type="button" className="btn sm" onClick={() => setRetry((value) => value + 1)}>重试</button>
        </div>
      ) : summary.count === 0 ? (
        <p className="race-prep-empty">{range.from} 至 {range.to} 没有训练记录，打卡后这里会显示完成次数与累计距离。</p>
      ) : (
        <>
          <p className="race-prep-range">统计区间：{range.from} 至 {range.to}</p>
          <div className="race-prep-stats">
            <div className="race-prep-stat">
              <strong>{summary.count}</strong>
              <span>训练次数</span>
            </div>
            <div className="race-prep-stat">
              <strong>{formatDistance(summary.distanceKm)}</strong>
              <span>累计距离</span>
            </div>
          </div>
        </>
      )}
    </section>
  )
}
