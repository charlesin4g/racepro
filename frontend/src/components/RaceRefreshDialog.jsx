import { useEffect, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { IconRefresh, IconX, IconAlert } from './Icons'
import { buildRaceRefreshDiff, kindLabel, safeHttpUrl, formatFetchedAt } from '../data/raceRefreshDiff.js'

const KIND_TEXT = {
  changed: '有变化',
  same: '无变化',
  added: '新增',
  removed: '缺失',
}
const GROUP_KIND_TEXT = {
  changed: '有变化',
  same: '无变化',
  added: '新增',
  removed: '已移除',
}

function ClassBadge({ kind, removedLabel }) {
  const text = removedLabel && kind === 'removed' ? removedLabel : (KIND_TEXT[kind] || kindLabel(kind))
  return <span className={`refresh-kind refresh-kind-${kind}`}>{text}</span>
}

function DiffCell({ value, multiline = false }) {
  if (value === '—') {
    return <span className="refresh-cell-empty" aria-label="无内容">—</span>
  }
  return <span className={multiline ? 'refresh-cell-text is-long' : 'refresh-cell-text'}>{value}</span>
}

/**
 * 「用 AI 抓取的最新数据」只读确认弹层：
 * - role="dialog" + aria-modal，Esc/遮罩 = 取消，Tab 圈闭，关闭归还焦点与滚动锁
 * - 抓取结果一律纯文本，弹层内没有任何 input/select/textarea 或可编辑控件
 */
export default function RaceRefreshDialog({
  open = true,
  id = 'race-refresh-dialog',
  race,
  candidate,
  sourceName = '',
  sourceUrl = '',
  updatedAt = '',
  busy = false,
  cancelBusy = false,
  error = '',
  conflict = false,
  onReloadRace,
  reloadBusy = false,
  onApply,
  onCancel,
}) {
  const dialogRef = useRef(null)
  const cancelRef = useRef(null)
  const busyRef = useRef(busy || cancelBusy)
  busyRef.current = busy || cancelBusy

  const diff = useMemo(
    () => buildRaceRefreshDiff({ current: race, candidate }),
    [race, candidate],
  )
  const sourceLink = safeHttpUrl(sourceUrl)
  const fetchedAt = formatFetchedAt(updatedAt)

  useEffect(() => {
    if (!open) return undefined
    const hasDom = typeof document !== 'undefined' && Boolean(document.body)
    const previousFocus = hasDom ? document.activeElement : null
    const dialog = dialogRef.current
    let previousBodyOverflow = ''
    let previousRootOverflow = ''
    if (hasDom) {
      const initial = cancelRef.current && !cancelRef.current.disabled ? cancelRef.current : dialog
      if (initial && typeof initial.focus === 'function') initial.focus()
      previousBodyOverflow = document.body.style.overflow
      previousRootOverflow = document.documentElement ? document.documentElement.style.overflow : ''
      document.body.style.overflow = 'hidden'
      if (document.documentElement) document.documentElement.style.overflow = 'hidden'
    }
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        if (!busyRef.current) onCancel?.()
        return
      }
      if (event.key !== 'Tab') return
      event.stopPropagation()
      if (!dialog) return
      const controls = [...dialog.querySelectorAll('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')]
        .filter((node) => node.getAttribute('aria-hidden') !== 'true')
      if (!controls.length) {
        event.preventDefault()
        dialog.focus()
        return
      }
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        first.focus()
      }
    }
    if (hasDom) document.addEventListener('keydown', onKeyDown, true)
    return () => {
      if (hasDom) {
        document.removeEventListener('keydown', onKeyDown, true)
        document.body.style.overflow = previousBodyOverflow
        if (document.documentElement) document.documentElement.style.overflow = previousRootOverflow
      }
      if (hasDom && previousFocus?.isConnected && !previousFocus.disabled && typeof previousFocus.focus === 'function') {
        previousFocus.focus()
      }
    }
  }, [open])

  if (!open) return null

  const titleId = `${id}-title`
  const descriptionId = `${id}-description`
  const changeCount = diff.changes

  const content = (
    <div
      className="login-overlay decision-overlay refresh-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy && !cancelBusy) onCancel?.()
      }}
    >
      <div
        id={id}
        ref={dialogRef}
        className="login-dialog decision-dialog refresh-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        aria-busy={busy || undefined}
        tabIndex={-1}
      >
        <div className="decision-dialog-head refresh-dialog-head">
          <div>
            <h2 id={titleId}>用 AI 抓取的最新数据</h2>
            <p id={descriptionId} className="decision-dialog-desc">
              抓取结果只读，确认后将覆盖当前赛事数据。
            </p>
          </div>
          <button
            type="button"
            className="decision-dialog-close refresh-dialog-close"
            aria-label="关闭弹层"
            disabled={busy || cancelBusy}
            onClick={() => { if (!busy && !cancelBusy) onCancel?.() }}
          >
            <IconX size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="refresh-source">
          <div className="refresh-source-item">
            <span className="refresh-source-k">来源</span>
            <span className="refresh-source-v">
              {sourceLink ? (
                <a href={sourceLink} target="_blank" rel="noreferrer noopener">{sourceName || sourceLink}</a>
              ) : (sourceName || '来源待补充')}
            </span>
          </div>
          {sourceLink && sourceName && (
            <div className="refresh-source-item">
              <span className="refresh-source-k">链接</span>
              <span className="refresh-source-v">
                <a href={sourceLink} target="_blank" rel="noreferrer noopener">{sourceLink}</a>
              </span>
            </div>
          )}
          <div className="refresh-source-item">
            <span className="refresh-source-k">抓取时间</span>
            <span className="refresh-source-v">{fetchedAt || '—'}</span>
          </div>
        </div>

        <p className="refresh-summary" role="status" aria-live="polite">
          {changeCount > 0 ? `共 ${changeCount} 处与当前数据不同` : '与当前数据一致'}
        </p>

        {error && (
          <div className="decision-result is-error refresh-error" role="alert">
            <p>{error}</p>
            {conflict && onReloadRace && (
              <button
                type="button"
                className="btn sm refresh-reload-btn"
                onClick={onReloadRace}
                disabled={busy || reloadBusy}
                aria-busy={reloadBusy || undefined}
              >
                {reloadBusy ? '正在重新加载…' : '重新加载赛事'}
              </button>
            )}
          </div>
        )}

        <div className="refresh-scroll">
          <table className="refresh-table">
            <caption className="refresh-table-caption">字段差异（只读）</caption>
            <colgroup>
              <col className="refresh-col-field" />
              <col className="refresh-col-value" />
              <col className="refresh-col-value" />
              <col className="refresh-col-kind" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">字段</th>
                <th scope="col">当前值</th>
                <th scope="col">抓取结果</th>
                <th scope="col">对比</th>
              </tr>
            </thead>
            <tbody>
              {diff.rows.map((row) => (
                <tr key={row.key} className={`refresh-row refresh-row-${row.kind}`}>
                  <th scope="row" className="refresh-field">{row.label}</th>
                  <td>{<DiffCell value={row.current} multiline={row.key === 'description'} />}</td>
                  <td>{<DiffCell value={row.next} multiline={row.key === 'description'} />}</td>
                  <td><ClassBadge kind={row.kind} /></td>
                </tr>
              ))}
            </tbody>
          </table>

          <section className="refresh-groups" aria-label="组别差异">
            <h3 className="refresh-groups-title">组别</h3>
            {diff.groups.length === 0 && (
              <p className="refresh-groups-empty">当前与抓取结果都没有组别信息。</p>
            )}
            {diff.groups.map((group) => (
              <div className="refresh-group" key={group.key}>
                <div className="refresh-group-head">
                  <h4>{group.name}</h4>
                  <ClassBadge kind={group.kind} removedLabel="抓取结果中无此组别" />
                </div>
                {group.kind === 'removed' ? (
                  <p className="refresh-group-missing">抓取结果中无此组别，确认覆盖后该组别将被移除。</p>
                ) : (
                  <table className="refresh-group-table">
                    <thead>
                      <tr>
                        <th scope="col">项目</th>
                        <th scope="col">当前值</th>
                        <th scope="col">抓取结果</th>
                        <th scope="col">对比</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.fields.map((field) => (
                        <tr key={field.key} className={`refresh-row refresh-row-${field.kind}`}>
                          <th scope="row" className="refresh-field">{field.label}</th>
                          <td><DiffCell value={field.current} /></td>
                          <td><DiffCell value={field.next} /></td>
                          <td><ClassBadge kind={field.kind} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            ))}
          </section>
        </div>

        <div className="decision-dialog-actions refresh-dialog-actions">
          <button
            type="button"
            className="btn"
            ref={cancelRef}
            onClick={() => { if (!busy && !cancelBusy) onCancel?.() }}
            disabled={busy || cancelBusy}
            aria-busy={cancelBusy || undefined}
          >
            {cancelBusy ? '正在取消…' : '取消'}
          </button>
          <button
            type="button"
            className="btn primary refresh-apply-btn"
            onClick={() => onApply?.()}
            disabled={busy || reloadBusy}
            aria-busy={busy || undefined}
          >
            {busy ? '正在覆盖…' : '确认覆盖'}
          </button>
        </div>
        <p className="refresh-foot-note">
          <IconRefresh size={12} aria-hidden="true" /> 抓取结果不可编辑；覆盖后以本次抓取为准。
        </p>
      </div>
    </div>
  )

  if (typeof document === 'undefined' || !document.body) return content
  return createPortal(content, document.body)
}
