import { useEffect, useRef, useState } from 'react'
import {
  formatResultTime,
  padResultTimePart,
  sanitizeResultTimePart,
  splitResultTime,
} from '../raceDetail'

const UNITS = [
  { key: 'hours', label: '小时', max: 99 },
  { key: 'minutes', label: '分钟', max: 59 },
  { key: 'seconds', label: '秒', max: 59 },
]

// 完赛时间三格输入（小时/分钟/秒）：与 PC ResultTimePicker 相同逻辑，移动端只换样式类名。
export default function MobileResultTimePicker({
  id,
  label,
  value,
  onChange,
  onIncompleteChange,
  invalid = false,
  error = '',
}) {
  const [parts, setParts] = useState(() => splitResultTime(value))
  const lastEmitted = useRef(value)
  const errorId = `${id}-error`

  useEffect(() => {
    if (value !== lastEmitted.current) {
      setParts(splitResultTime(value))
      lastEmitted.current = value
      onIncompleteChange(false)
    }
  }, [value, onIncompleteChange])

  function updatePart(key, nextValue, max, pad = false) {
    const part = pad ? padResultTimePart(nextValue, max) : sanitizeResultTimePart(nextValue, max)
    const next = { ...parts, [key]: part }
    setParts(next)
    const filled = UNITS.filter((unit) => next[unit.key] !== '').length
    onIncompleteChange(filled > 0 && filled < UNITS.length)
    const nextValueString = filled === UNITS.length
      ? formatResultTime(next.hours, next.minutes, next.seconds)
      : ''
    lastEmitted.current = nextValueString
    if (nextValueString !== value) onChange(nextValueString)
  }

  return (
    <div className="mobile-field mobile-time-picker">
      <span className="mobile-time-label" id={`${id}-label`}>{label}</span>
      <div className="mobile-time-units" role="group" aria-labelledby={`${id}-label`}>
        {UNITS.map(({ key, label: unitLabel, max }, index) => (
          <label key={key} className="mobile-time-unit">
            <span>{unitLabel}</span>
            <input
              id={index === 0 ? id : `${id}-${key}`}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              aria-label={`${label}${unitLabel}`}
              aria-invalid={invalid ? 'true' : undefined}
              aria-describedby={error ? errorId : undefined}
              placeholder="00"
              maxLength={2}
              value={parts[key]}
              onChange={(event) => updatePart(key, event.target.value, max)}
              onBlur={(event) => updatePart(key, event.target.value, max, true)}
            />
          </label>
        ))}
      </div>
      {error && <p id={errorId} className="mobile-field-error" role="alert">{error}</p>}
    </div>
  )
}
