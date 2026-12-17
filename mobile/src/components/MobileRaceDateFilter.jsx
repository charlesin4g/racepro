import { useState } from 'react'
import { Button, Sheet } from 'glisse'
import { IconCalendar } from './Icons'

export default function MobileRaceDateFilter({ dateFrom, dateTo, onApply }) {
  const [open, setOpen] = useState(false)
  const [draftFrom, setDraftFrom] = useState('')
  const [draftTo, setDraftTo] = useState('')
  const reversed = Boolean(draftFrom && draftTo && draftFrom > draftTo)
  let label = '比赛日期'
  let rangeLabel = '按比赛日期筛选'

  if (dateFrom && dateTo) {
    const sameYear = dateFrom.slice(0, 4) === dateTo.slice(0, 4)
    const start = sameYear ? 5 : 2
    label = dateFrom === dateTo ? dateFrom : `${dateFrom.slice(start)}–${dateTo.slice(start)}`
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
          setOpen(true)
        }}
      >
        <span className="mobile-date-label">{label}</span>
      </Button>
      <Sheet open={open} onOpenChange={setOpen} title="比赛日期" closeButton>
        <form className="mobile-date-form" onSubmit={(event) => {
          event.preventDefault()
          if (!reversed) apply(draftFrom, draftTo)
        }}>
          <div className="mobile-date-fields">
            <label>
              开始日期
              <input type="date" value={draftFrom} onChange={(event) => setDraftFrom(event.target.value)} />
            </label>
            <label>
              结束日期
              <input
                type="date"
                value={draftTo}
                aria-invalid={reversed}
                aria-describedby={reversed ? 'mobile-date-error' : undefined}
                onChange={(event) => setDraftTo(event.target.value)}
              />
            </label>
          </div>
          {reversed && <p id="mobile-date-error" role="status">结束日期不能早于开始日期</p>}
          <div className="mobile-date-actions">
            <Button onClick={() => apply('', '')}>清除日期</Button>
            <Button type="submit" variant="filled" disabled={reversed}>应用筛选</Button>
          </div>
        </form>
      </Sheet>
    </>
  )
}
