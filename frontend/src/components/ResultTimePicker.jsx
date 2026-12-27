import { useState } from 'react'
import { IconClock } from './Icons'
import { RESULT_TIME_PATTERN, parseResultTime, formatResultTime } from '../data/resultTime'

// 完赛时间可能是 30:25:08 这类超过 24 小时的越野成绩，原生 time 输入无法表示，
// 因此用「文本输入 + 时/分/秒选择器」组成时间选择器，统一输出 H:MM:SS / HH:MM:SS。

const HOURS = Array.from({ length: 100 }, (_, index) => index)
const MINUTES = Array.from({ length: 60 }, (_, index) => index)

export default function ResultTimePicker({ id, label, value, onChange, placeholder }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(() => parseResultTime(value))

  function toggle() {
    if (!open) setDraft(parseResultTime(value))
    setOpen((prev) => !prev)
  }

  function apply() {
    onChange(formatResultTime(draft.hours, draft.minutes, draft.seconds))
    setOpen(false)
  }

  function clear() {
    onChange('')
    setOpen(false)
  }

  return (
    <div className="field-block result-time-field">
      <label htmlFor={id}>{label}（可选）</label>
      <div className="result-time-control">
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          pattern={RESULT_TIME_PATTERN}
          title="格式 H:MM:SS 或 HH:MM:SS，例如 04:30:00"
          maxLength={8}
        />
        <button
          type="button"
          className="result-time-toggle"
          onClick={toggle}
          aria-label={`选择${label}`}
          aria-expanded={open}
          title={`选择${label}`}
        >
          <IconClock size={16} />
        </button>
      </div>
      {open && (
        <div className="result-time-popover" role="group" aria-label={`${label}选择器`}>
          <div className="result-time-popover-units">
            <label>
              <span>小时</span>
              <select
                aria-label={`${label}小时`}
                value={draft.hours}
                onChange={(event) => setDraft((prev) => ({ ...prev, hours: Number(event.target.value) }))}
              >
                {HOURS.map((hour) => <option key={hour} value={hour}>{String(hour).padStart(2, '0')}</option>)}
              </select>
            </label>
            <label>
              <span>分钟</span>
              <select
                aria-label={`${label}分钟`}
                value={draft.minutes}
                onChange={(event) => setDraft((prev) => ({ ...prev, minutes: Number(event.target.value) }))}
              >
                {MINUTES.map((minute) => <option key={minute} value={minute}>{String(minute).padStart(2, '0')}</option>)}
              </select>
            </label>
            <label>
              <span>秒</span>
              <select
                aria-label={`${label}秒`}
                value={draft.seconds}
                onChange={(event) => setDraft((prev) => ({ ...prev, seconds: Number(event.target.value) }))}
              >
                {MINUTES.map((second) => <option key={second} value={second}>{String(second).padStart(2, '0')}</option>)}
              </select>
            </label>
          </div>
          <div className="result-time-popover-actions">
            <button type="button" className="btn sm primary" onClick={apply}>确定</button>
            <button type="button" className="btn sm" onClick={clear}>清空</button>
          </div>
        </div>
      )}
    </div>
  )
}
