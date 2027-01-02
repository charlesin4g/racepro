import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  TRAINING_LIMITS,
  TRAINING_TYPES,
  maxTrainingDate,
  todayISO,
  trainingPayload,
  validateTrainingForm,
} from '../../../shared/trainings.js'
import { gearSelectOptions } from '../../../shared/gear.js'
import { initialTrainingForm } from '../trainingView.js'
import { IconClose, IconSave, IconTrash } from './mobile-training-icons.jsx'

const FIELD_ORDER = ['date', 'type', 'distanceKm', 'durationMin', 'elevationGainM', 'rpe', 'gearId', 'notes']
const GRADE_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]

// 打卡表单（移动端全屏底部抽屉）：新建/编辑/删除。
// - role="dialog" aria-modal，Esc 关闭、Tab 焦点陷阱、关闭后恢复焦点、锁定背景滚动
// - 未保存改动关闭需二次确认（由父级弹出 MobileConfirmDialog，经 onRequestDiscard 触发）
// - 字段级错误 aria-invalid / role="alert"，错误文案与 PC 一致（validateTrainingForm）
export default function MobileTrainingForm({
  open,
  record = null,
  initialDate = '',
  saving = false,
  deleting = false,
  serverError = '',
  gearItems = [],
  gearLoading = false,
  gearError = '',
  onClose,
  onSave,
  onDelete,
  onRequestDiscard,
  keyboardDisabled = false,
}) {
  const idPrefix = useId()
  const dialogRef = useRef(null)
  const firstFieldRef = useRef(null)
  const [form, setForm] = useState(() => initialTrainingForm())
  const [initial, setInitial] = useState('')
  const [errors, setErrors] = useState({})
  const [touched, setTouched] = useState({})
  const dirty = JSON.stringify(form) !== initial
  const dirtyRef = useRef(dirty)
  const savingRef = useRef(saving)
  const deletingRef = useRef(deleting)
  const onCloseRef = useRef(onClose)
  const onRequestDiscardRef = useRef(onRequestDiscard)
  const keyboardDisabledRef = useRef(keyboardDisabled)
  dirtyRef.current = dirty
  savingRef.current = saving
  deletingRef.current = deleting
  onCloseRef.current = onClose
  onRequestDiscardRef.current = onRequestDiscard
  keyboardDisabledRef.current = keyboardDisabled

  useEffect(() => {
    if (!open) return
    const base = initialTrainingForm({ record, initialDate, today: todayISO() })
    setForm(base)
    setInitial(JSON.stringify(base))
    setErrors({})
    setTouched({})
  }, [open, record, initialDate])

  useEffect(() => {
    if (!open) return undefined
    const dialog = dialogRef.current
    const previousFocus = document.activeElement
    const previousBody = document.body.style.overflow
    const previousRoot = document.documentElement.style.overflow
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    const focusTarget = firstFieldRef.current && !firstFieldRef.current.disabled
      ? firstFieldRef.current
      : dialog
    focusTarget?.focus?.()
    function onKeyDown(event) {
      // 上层弹层（删除/放弃确认框）打开时，键盘只由最上层处理。
      if (keyboardDisabledRef.current) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        if (savingRef.current || deletingRef.current) return
        if (dirtyRef.current) onRequestDiscardRef.current?.()
        else onCloseRef.current?.()
        return
      }
      if (event.key !== 'Tab' || !dialog) return
      const controls = [...dialog.querySelectorAll(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )].filter((element) => element.getAttribute('aria-hidden') !== 'true')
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
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      document.body.style.overflow = previousBody
      document.documentElement.style.overflow = previousRoot
      if (previousFocus?.isConnected && typeof previousFocus.focus === 'function') previousFocus.focus()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!open) return null

  function requestClose() {
    if (saving || deleting) return
    if (dirty) {
      onRequestDiscard?.()
      return
    }
    onClose?.()
  }

  function update(key, value) {
    setForm((prev) => ({ ...prev, [key]: value }))
    if (touched[key]) {
      setErrors((prev) => {
        const nextErrors = validateTrainingForm({ ...form, [key]: value })
        const next = { ...prev }
        if (nextErrors[key]) next[key] = nextErrors[key]
        else delete next[key]
        return next
      })
    }
  }

  function submit(event) {
    event.preventDefault()
    if (saving || deleting) return
    const found = validateTrainingForm(form)
    setTouched(Object.fromEntries(FIELD_ORDER.map((key) => [key, true])))
    setErrors(found)
    if (Object.keys(found).length) {
      const firstKey = FIELD_ORDER.find((key) => found[key])
      const element = document.getElementById(`${idPrefix}-${firstKey}`)
      element?.focus?.()
      return
    }
    onSave?.(trainingPayload(form))
  }

  const fieldError = (key) => (errors[key] ? (
    <p className="mobile-training-field-error" id={`${idPrefix}-${key}-error`} role="alert">{errors[key]}</p>
  ) : null)
  const invalid = (key) => (errors[key] ? true : undefined)
  const describedBy = (key) => (errors[key] ? `${idPrefix}-${key}-error` : undefined)
  const errorList = FIELD_ORDER.filter((key) => errors[key])
  const gearOptions = gearSelectOptions(gearItems, {
    currentGearId: form.gearId,
    currentGearName: record?.gearName || '',
    loading: gearLoading,
    listLoaded: !gearError,
  })

  return createPortal(
    <div
      className="mobile-training-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving && !deleting && !keyboardDisabled) requestClose()
      }}
    >
      <div
        ref={dialogRef}
        className="mobile-training-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${idPrefix}-title`}
        tabIndex={-1}
      >
        <div className="mobile-training-sheet-head">
          <h2 id={`${idPrefix}-title`}>{record ? '编辑训练记录' : '手动打卡'}</h2>
          <button
            type="button"
            className="mobile-training-icon-btn"
            aria-label="关闭"
            onClick={requestClose}
            disabled={saving || deleting}
          >
            <IconClose />
          </button>
        </div>
        <form className="mobile-training-form" onSubmit={submit} noValidate>
          {serverError && (
            <div className="mobile-training-banner is-error" role="alert">
              {serverError}
            </div>
          )}
          {errorList.length > 0 && (
            <div className="mobile-training-banner is-error" role="alert">
              请检查以下字段：{errorList.map((key) => errors[key]).join(' ')}
            </div>
          )}

          <div className="mobile-training-field">
            <label htmlFor={`${idPrefix}-date`}>日期 *</label>
            <input
              ref={firstFieldRef}
              id={`${idPrefix}-date`}
              type="date"
              value={form.date}
              max={maxTrainingDate()}
              onChange={(event) => update('date', event.target.value)}
              onBlur={() => setTouched((prev) => ({ ...prev, date: true }))}
              aria-required="true"
              aria-invalid={invalid('date')}
              aria-describedby={describedBy('date')}
            />
            {fieldError('date')}
          </div>

          <div className="mobile-training-field">
            <span id={`${idPrefix}-type-label`} className="mobile-training-label">类型 *</span>
            <div
              className="mobile-training-seg mobile-training-type-seg"
              role="group"
              aria-labelledby={`${idPrefix}-type-label`}
            >
              {TRAINING_TYPES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={form.type === option.value ? 'is-on' : ''}
                  aria-pressed={form.type === option.value}
                  onClick={() => update('type', option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {fieldError('type')}
          </div>

          <div className="mobile-training-field-grid">
            <div className="mobile-training-field">
              <label htmlFor={`${idPrefix}-distanceKm`}>距离 (km)</label>
              <input
                id={`${idPrefix}-distanceKm`}
                type="text"
                inputMode="decimal"
                value={form.distanceKm}
                placeholder="如 10.20"
                onChange={(event) => update('distanceKm', event.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, distanceKm: true }))}
                aria-invalid={invalid('distanceKm')}
                aria-describedby={describedBy('distanceKm')}
              />
              {fieldError('distanceKm')}
            </div>

            <div className="mobile-training-field">
              <label htmlFor={`${idPrefix}-durationMin`}>时长 (min)</label>
              <input
                id={`${idPrefix}-durationMin`}
                type="text"
                inputMode="numeric"
                value={form.durationMin}
                placeholder="如 52"
                onChange={(event) => update('durationMin', event.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, durationMin: true }))}
                aria-invalid={invalid('durationMin')}
                aria-describedby={describedBy('durationMin')}
              />
              {fieldError('durationMin')}
            </div>

            <div className="mobile-training-field">
              <label htmlFor={`${idPrefix}-elevationGainM`}>爬升 (m)</label>
              <input
                id={`${idPrefix}-elevationGainM`}
                type="text"
                inputMode="numeric"
                value={form.elevationGainM}
                placeholder="如 120"
                onChange={(event) => update('elevationGainM', event.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, elevationGainM: true }))}
                aria-invalid={invalid('elevationGainM')}
                aria-describedby={describedBy('elevationGainM')}
              />
              {fieldError('elevationGainM')}
            </div>

            <div className="mobile-training-field">
              <label htmlFor={`${idPrefix}-rpe`}>RPE (1–10)</label>
              <select
                id={`${idPrefix}-rpe`}
                value={form.rpe === '' || form.rpe === null || form.rpe === undefined ? '' : String(form.rpe)}
                onChange={(event) => update('rpe', event.target.value)}
                aria-invalid={invalid('rpe')}
                aria-describedby={describedBy('rpe')}
              >
                <option value="">未填写</option>
                {GRADE_OPTIONS.map((value) => (
                  <option key={value} value={String(value)}>{value}</option>
                ))}
              </select>
              {fieldError('rpe')}
            </div>
          </div>

          <div className="mobile-training-field">
            <label htmlFor={`${idPrefix}-gearId`}>装备（选填）</label>
            <select
              id={`${idPrefix}-gearId`}
              value={form.gearId || ''}
              onChange={(event) => update('gearId', event.target.value)}
              disabled={saving || gearLoading}
              aria-invalid={invalid('gearId')}
              aria-describedby={describedBy('gearId') || (gearError ? `${idPrefix}-gearId-hint` : undefined)}
            >
              {gearOptions.map((option) => (
                <option key={option.value} value={option.value} disabled={Boolean(option.disabled)}>
                  {option.label}
                </option>
              ))}
            </select>
            {gearError && (
              <p className="mobile-training-hint" id={`${idPrefix}-gearId-hint`} role="status">
                装备列表加载失败，不影响保存其他内容，稍后可重试。
              </p>
            )}
            {fieldError('gearId')}
          </div>

          <div className="mobile-training-field">
            <label htmlFor={`${idPrefix}-notes`}>备注</label>
            <textarea
              id={`${idPrefix}-notes`}
              rows={3}
              value={form.notes}
              maxLength={TRAINING_LIMITS.notes}
              placeholder="如 操场节奏跑，状态稳定"
              onChange={(event) => update('notes', event.target.value)}
              onBlur={() => setTouched((prev) => ({ ...prev, notes: true }))}
              aria-invalid={invalid('notes')}
              aria-describedby={describedBy('notes')}
            />
            <span className="mobile-training-notes-count" aria-hidden="true">
              {form.notes.length}/{TRAINING_LIMITS.notes}
            </span>
            {fieldError('notes')}
          </div>

          <div className="mobile-training-sheet-actions">
            {record ? (
              <button
                type="button"
                className="mobile-btn is-danger"
                onClick={() => onDelete?.(record)}
                disabled={saving || deleting}
              >
                <IconTrash size={15} /> 删除
              </button>
            ) : <span />}
            <div className="mobile-training-sheet-actions-right">
              <button type="button" className="mobile-btn" onClick={requestClose} disabled={saving || deleting}>
                取消
              </button>
              <button type="submit" className="mobile-btn is-primary" disabled={saving || deleting}>
                <IconSave size={15} /> {saving ? '保存中…' : '保存打卡'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  )
}
