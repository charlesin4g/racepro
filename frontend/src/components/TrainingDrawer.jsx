import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { IconSave, IconTrash, IconX } from './Icons'
import {
  TRAINING_LIMITS,
  TRAINING_TYPES,
  emptyTrainingForm,
  maxTrainingDate,
  todayISO,
  trainingFormFromRecord,
  trainingPayload,
  validateTrainingForm,
} from '../data/trainings'
import { gearSelectOptions } from '../data/gear'

const FIELD_ORDER = ['date', 'type', 'distanceKm', 'durationMin', 'elevationGainM', 'rpe', 'gearId', 'notes']
const GRADE_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]

/**
 * 手动打卡抽屉（阶段 03 首版）：单次录入/编辑表单，无「计划 vs 完成」分区，无设备同步入口。
 * - role="dialog" aria-modal，Esc 关闭、Tab 焦点陷阱、关闭后恢复焦点
 * - 未保存改动关闭需二次确认；字段级 .field-error + 顶部 .success-banner.error
 */
export default function TrainingDrawer({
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
  const [form, setForm] = useState(() => emptyTrainingForm())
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
    const base = record
      ? trainingFormFromRecord(record)
      : { ...emptyTrainingForm(), date: initialDate || todayISO() }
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
      // 上层弹层（如删除/放弃确认框）打开时，键盘只由最上层处理。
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
      const controls = [...dialog.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
        .filter((element) => element.getAttribute('aria-hidden') !== 'true')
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
    <p className="field-error" id={`${idPrefix}-${key}-error`} role="alert">{errors[key]}</p>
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
      className="login-overlay training-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving && !deleting && !keyboardDisabled) requestClose()
      }}
    >
      <div
        ref={dialogRef}
        className="training-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${idPrefix}-title`}
        tabIndex={-1}
      >
        <div className="training-drawer-head">
          <h2 id={`${idPrefix}-title`}>{record ? '编辑打卡' : '手动打卡'}</h2>
          <button type="button" className="btn sm training-drawer-close" aria-label="关闭" onClick={requestClose} disabled={saving || deleting}>
            <IconX size={16} />
          </button>
        </div>
        <form className="training-form" onSubmit={submit} noValidate>
          {serverError && (
            <div className="success-banner error" role="alert">
              {serverError}
            </div>
          )}
          {errorList.length > 0 && (
            <div className="success-banner error" role="alert">
              请检查以下字段：{errorList.map((key) => errors[key]).join(' ')}
            </div>
          )}
          <div className="training-form-grid">
            <label htmlFor={`${idPrefix}-date`}>日期 *</label>
            <div className="training-field">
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

            <span id={`${idPrefix}-type-label`} className="training-form-label">类型 *</span>
            <div className="training-field">
              <div className="seg seg-type training-type-seg" role="group" aria-labelledby={`${idPrefix}-type-label`}>
                {TRAINING_TYPES.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={form.type === option.value ? 'on' : ''}
                    aria-pressed={form.type === option.value}
                    onClick={() => update('type', option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              {fieldError('type')}
            </div>

            <label htmlFor={`${idPrefix}-distanceKm`}>距离 (km)</label>
            <div className="training-field">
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

            <label htmlFor={`${idPrefix}-durationMin`}>时长 (min)</label>
            <div className="training-field">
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

            <label htmlFor={`${idPrefix}-elevationGainM`}>爬升 (m)</label>
            <div className="training-field">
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

            <label htmlFor={`${idPrefix}-rpe`}>RPE (1–10)</label>
            <div className="training-field">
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

            <label htmlFor={`${idPrefix}-gearId`}>装备（选填）</label>
            <div className="training-field">
              <select
                id={`${idPrefix}-gearId`}
                value={form.gearId || ''}
                onChange={(event) => update('gearId', event.target.value)}
                disabled={saving || gearLoading}
                aria-invalid={invalid('gearId')}
                aria-describedby={describedBy('gearId') || (gearError ? `${idPrefix}-gearId-hint` : undefined)}
              >
                {gearOptions.map((option) => (
                  <option key={option.value} value={option.value} disabled={Boolean(option.disabled)}>{option.label}</option>
                ))}
              </select>
              {gearError && (
                <p className="gear-select-hint" id={`${idPrefix}-gearId-hint`} role="status">
                  装备列表加载失败，不影响保存其他内容，稍后可重试。
                </p>
              )}
              {fieldError('gearId')}
            </div>

            <label htmlFor={`${idPrefix}-notes`}>备注</label>
            <div className="training-field">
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
              {fieldError('notes')}
            </div>
          </div>
          <div className="training-drawer-actions">
            {record ? (
              <button
                type="button"
                className="btn sm training-delete-btn"
                onClick={() => onDelete?.(record)}
                disabled={saving || deleting}
              >
                <IconTrash size={15} /> 删除
              </button>
            ) : <span />}
            <div className="training-drawer-actions-right">
              <button type="button" className="btn" onClick={requestClose} disabled={saving || deleting}>取消</button>
              <button type="submit" className="btn primary" disabled={saving || deleting}>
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
