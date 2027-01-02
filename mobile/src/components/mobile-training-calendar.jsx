import {
  WEEKDAY_LABELS,
  monthGrid,
  monthItems,
  monthLabel,
} from '../../../shared/trainingCalendar.js'
import { maxTrainingDate, todayISO, trainingTypeMeta } from '../../../shared/trainings.js'
import { trainingChipDetail } from '../trainingView.js'
import { IconChevronLeft, IconChevronRight, IconPlus } from './mobile-training-icons.jsx'

// 训练日历视图：月历网格（周一开头）+ 每日训练摘要 + 点日期加号预填日期新建（不可为未来日期）。
export default function MobileTrainingCalendar({ items, month, onMonthChange, onEdit, onAddDate }) {
  const weeks = monthGrid(month.year, month.month)
  const byDate = monthItems(items)
  const today = todayISO()
  const maxDate = maxTrainingDate()

  function shift(delta) {
    const index = month.year * 12 + (month.month - 1) + delta
    onMonthChange({ year: Math.floor(index / 12), month: (index % 12) + 1 })
  }

  function backToToday() {
    const current = todayISO()
    onMonthChange({ year: Number(current.slice(0, 4)), month: Number(current.slice(5, 7)) })
  }

  return (
    <section className="mobile-training-panel" aria-label="训练日历">
      <div className="mobile-training-calendar-head">
        <button
          type="button"
          className="mobile-training-icon-btn"
          onClick={() => shift(-1)}
          aria-label="上个月"
        >
          <IconChevronLeft />
        </button>
        <h2 className="mobile-training-calendar-title">{monthLabel(month.year, month.month)}</h2>
        <button
          type="button"
          className="mobile-training-icon-btn"
          onClick={() => shift(1)}
          aria-label="下个月"
        >
          <IconChevronRight />
        </button>
        <button type="button" className="mobile-training-month-today" onClick={backToToday}>
          回到本月
        </button>
      </div>

      <div className="mobile-training-calendar" role="grid" aria-label={monthLabel(month.year, month.month)}>
        <div className="mobile-training-calendar-row mobile-training-calendar-weekdays" role="row">
          {WEEKDAY_LABELS.map((label) => (
            <span key={label} className="mobile-training-weekday" role="columnheader">
              {label}
            </span>
          ))}
        </div>
        {weeks.map((week, weekIndex) => (
          <div key={weekIndex} className="mobile-training-calendar-row" role="row">
            {week.map((date, cellIndex) => {
              if (!date) {
                return (
                  <div
                    key={`empty-${weekIndex}-${cellIndex}`}
                    className="mobile-training-day is-empty"
                    role="gridcell"
                    aria-disabled="true"
                  />
                )
              }
              const isFuture = date > maxDate
              const isToday = date === today
              const dayItems = byDate.get(date) || []
              return (
                <div
                  key={date}
                  className={`mobile-training-day${isToday ? ' is-today' : ''}${isFuture ? ' is-future' : ''}`}
                  data-date={date}
                  role="gridcell"
                >
                  <button
                    type="button"
                    className="mobile-training-day-add"
                    onClick={() => onAddDate(date)}
                    disabled={isFuture}
                    aria-label={isFuture ? `${date} 是未来日期，不能打卡` : `在 ${date} 手动打卡`}
                    aria-current={isToday ? 'date' : undefined}
                    title={isFuture ? '不能为未来日期打卡' : `在 ${date} 手动打卡`}
                  >
                    <span className="mobile-training-day-num" aria-hidden="true">
                      {Number(date.slice(8))}
                    </span>
                    {!isFuture && <IconPlus size={12} strokeWidth={2.6} />}
                  </button>
                  <div className="mobile-training-day-items">
                    {dayItems.map((item) => {
                      const meta = trainingTypeMeta(item.type)
                      const gearName = String(item.gearName ?? '').trim()
                      const detail = trainingChipDetail(item)
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className="mobile-training-chip"
                          onClick={() => onEdit(item)}
                          aria-label={`编辑 ${date} 的${meta.sentenceLabel}打卡${detail ? `：${detail}` : ''}${gearName ? `，装备 ${gearName}` : ''}`}
                        >
                          <span className={`mobile-training-dot is-${meta.tone}`} aria-hidden="true" />
                          <span className="mobile-training-chip-type" aria-hidden="true">{meta.label}</span>
                          {detail && (
                            <span className="mobile-training-chip-value" aria-hidden="true">{detail}</span>
                          )}
                          {gearName && (
                            <span className="mobile-training-chip-gear" aria-hidden="true">{gearName}</span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </section>
  )
}
