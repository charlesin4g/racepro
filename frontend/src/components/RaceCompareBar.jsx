import { MAX_COMPARE_RACES, MIN_COMPARE_RACES } from '../data/raceCompare.js'
import { useCompareEntries } from '../hooks/useCompare.js'
import { IconCheck, IconX } from './Icons'

// 底部浮条：显示已选对比赛事数量与开始对比入口；最多 4 场，少于 2 场时提示继续选择。
export default function RaceCompareBar({ onStart, onClear, hidden = false }) {
  const entries = useCompareEntries()
  if (hidden || !entries.length) return null
  const count = entries.length
  const canStart = count >= MIN_COMPARE_RACES
  return (
    <div className="compare-bar" role="region" aria-label="多赛事对比已选">
      <div className="compare-bar-info">
        <span className="compare-bar-count" aria-live="polite">已选 {count} 场{count < MAX_COMPARE_RACES ? ` / 最多 ${MAX_COMPARE_RACES} 场` : ' · 已达上限'}</span>
        <ul className="compare-bar-chips">
          {entries.map((entry) => (
            <li className="compare-bar-chip" key={entry.raceId}>
              <span>{entry.race?.name || '赛事'}</span>
              <button
                type="button"
                className="compare-bar-remove"
                aria-label={`从对比中移除「${entry.race?.name || entry.raceId}」`}
                onClick={() => onClear?.(entry.raceId)}
              >
                <IconX size={12} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        {!canStart && <span className="compare-bar-hint">再选 {MIN_COMPARE_RACES - count} 场即可开始对比</span>}
        {count >= MAX_COMPARE_RACES && <span className="compare-bar-hint">已达 {MAX_COMPARE_RACES} 场上限，取消一场后可继续添加</span>}
      </div>
      <div className="compare-bar-actions">
        <button type="button" className="btn" onClick={() => onClear?.()}>清空选择</button>
        <button type="button" className="btn primary" disabled={!canStart} onClick={() => onStart?.()}>
          <IconCheck size={14} aria-hidden="true" />
          查看对比
        </button>
      </div>
    </div>
  )
}
