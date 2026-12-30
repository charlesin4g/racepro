import {
  formatSplitDuration,
  formatSplitElevation,
  formatSplitLabel,
  formatSplitMeters,
  formatSplitPace,
  normalizeSplits,
  splitsUnavailableMessage,
} from '../data/resultSplits.js'

// 轨迹地图下方的每公里分段列表；数据来自后端计算，不含任何前端推算。
export default function TrackSplits({ state, onRetry }) {
  if (!state) return null
  if (state.status === 'none') return null
  if (state.status === 'loading') {
    return (
      <section className="personal-result-splits" aria-label="每公里分段">
        <p className="personal-result-splits-status" role="status">正在加载每公里分段…</p>
      </section>
    )
  }
  if (state.status === 'error') {
    return (
      <section className="personal-result-splits" aria-label="每公里分段">
        <div className="personal-result-splits-error" role="status">
          <span>{state.message || '加载每公里分段失败。'}</span>
          {onRetry && <button type="button" className="btn sm" onClick={onRetry}>重试</button>}
        </div>
      </section>
    )
  }
  const splits = normalizeSplits(state.data)
  if (!splits) return null
  if (!splits.available || !splits.items.length) {
    return (
      <section className="personal-result-splits" aria-label="每公里分段">
        <h4 className="personal-result-splits-title">每公里分段</h4>
        <p className="personal-result-splits-unavailable" role="status">
          {splitsUnavailableMessage(splits.reason)}
        </p>
      </section>
    )
  }
  return (
    <section className="personal-result-splits" aria-label="每公里分段">
      <h4 className="personal-result-splits-title">每公里分段</h4>
      <div
        className="personal-result-splits-scroll"
        tabIndex={0}
        role="region"
        aria-label="每公里分段表格（可横向滚动）"
      >
        <table className="personal-result-splits-table">
          <caption className="visually-hidden">每公里分段</caption>
          <thead>
            <tr>
              <th scope="col">分段</th>
              <th scope="col">用时</th>
              <th scope="col">配速</th>
              <th scope="col">累计爬升</th>
              <th scope="col">海拔</th>
            </tr>
          </thead>
          <tbody>
            {splits.items.map((split, index) => (
              <tr key={`${split.index ?? index + 1}-${split.isTail ? 'tail' : 'km'}`}>
                <th scope="row">{formatSplitLabel(split, index + 1)}</th>
                <td>{formatSplitDuration(split.durationSec)}</td>
                <td>{formatSplitPace(split.paceSecPerKm)}</td>
                <td>{formatSplitMeters(split.cumulativeElevationGainM)}</td>
                <td>{formatSplitElevation(split.elevationM)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
