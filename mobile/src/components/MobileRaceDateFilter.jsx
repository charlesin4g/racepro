import { useState } from 'react'
import { Button, SegmentedControl, Sheet } from 'glisse'
import { IconCalendar } from './Icons'

function toDateValue(date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getThisWeekend(today = new Date()) {
  const saturday = new Date(today)
  const day = today.getDay()
  saturday.setDate(today.getDate() - (day === 0 ? 1 : day === 6 ? 0 : day - 6))
  const sunday = new Date(saturday)
  sunday.setDate(saturday.getDate() + 1)
  return [toDateValue(saturday), toDateValue(sunday)]
}

function getThisMonth(today = new Date()) {
  const from = new Date(today.getFullYear(), today.getMonth(), 1)
  const to = new Date(today.getFullYear(), today.getMonth() + 1, 0)
  return [toDateValue(from), toDateValue(to)]
}

export { getThisMonth, getThisWeekend, toDateValue }

export default function MobileRaceDateFilter({ dateFrom, dateTo, onApply }) {
  const [open, setOpen] = useState(false)
  const [draftFrom, setDraftFrom] = useState('')
  const [draftTo, setDraftTo] = useState('')
  const [draftShortcut, setDraftShortcut] = useState('')
  const reversed = Boolean(draftFrom && draftTo && draftFrom > draftTo)
  let label = '比赛日期'
  let rangeLabel = '按比赛日期筛选'

  if (dateFrom && dateTo) {
    const sameYear = dateFrom.slice(0, 4) === dateTo.slice(0, 4)
    const start = sameYear ? 5 : 2
    label = dateFrom === dateTo ? dateFrom : `${dateFrom.slice(start)} 至 ${dateTo.slice(start)}`
    rangeLabel += `，${dateFrom} 至 ${dateTo}`
  } else if (dateFrom || dateTo) {
    const date = dateFrom || dateTo
    label = dateFrom ? `${date} 起` : `截至 ${date}`
    rangeLabel += `，${label}`
  }

  function apply(from, to) {
    onApply(from, to)
    setOpen(false)
  }

  return (
    <>
      <Button
        className="mobile-date-trigger"
        size="sm"
        icon={<IconCalendar />}
        aria-label={rangeLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => {
          setDraftFrom(dateFrom)
          setDraftTo(dateTo)
          setDraftShortcut('')
          setOpen(true)
        }}
      >
        <span className="mobile-date-label">{label}</span>
      </Button>
      <Sheet className="mobile-date-sheet" open={open} onOpenChange={setOpen} title="比赛日期" closeButton>
        <form className="mobile-date-form" onSubmit={(event) => {
          event.preventDefault()
          if (!reversed) apply(draftFrom, draftTo)
        }}>
          <SegmentedControl
            className="mobile-date-shortcuts"
            aria-label="日期快捷筛选"
            size="sm"
            value={draftShortcut}
            onValueChange={(shortcut) => {
              setDraftShortcut(shortcut)
              const range = shortcut === 'weekend' ? getThisWeekend() : getThisMonth()
              apply(range[0], range[1])
            }}
            items={[
              { value: 'weekend', label: '本周末' },
              { value: 'month', label: '本月' },
            ]}
          />
          <div className="mobile-date-fields">
            <label>
              开始日期
              <input
                type="date"
                value={draftFrom}
                aria-invalid={reversed}
                aria-describedby={reversed ? 'mobile-date-error' : undefined}
                onChange={(event) => {
                  setDraftShortcut('')
                  setDraftFrom(event.target.value)
                }}
              />
            </label>
            <label>
              结束日期
              <input
                type="date"
                value={draftTo}
                aria-invalid={reversed}
                aria-describedby={reversed ? 'mobile-date-error' : undefined}
                onChange={(event) => {
                  setDraftShortcut('')
                  setDraftTo(event.target.value)
                }}
              />
            </label>
          </div>
          {reversed && <p id="mobile-date-error" role="alert">结束日期不能早于开始日期</p>}
          <div className="mobile-date-actions">
            <Button onClick={() => apply('', '')}>清除日期</Button>
            <Button type="submit" variant="filled" disabled={reversed}>应用筛选</Button>
          </div>
        </form>
      </Sheet>
    </>
  )
}
