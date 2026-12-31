import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { IconSave, IconX } from './Icons'
import {
  GEAR_CATEGORIES,
  GEAR_LIMITS,
  emptyGearForm,
  gearFormFromRecord,
  gearPayload,
  gearStatusMeta,
  validateGearForm,
} from '../data/gear'

const FIELD_ORDER = [
  'name',
  'brand',
  'model',
  'category',
  'purchaseDate',
  'priceCny',
  'lifespanKm',
  'lifespanElevationM',
  'status',
  'notes',
]
const FIELD_LABELS = {
  name: '名称',
  brand: '品牌',
  model: '型号',
  category: '类别',
  purchaseDate: '购入日期',
  priceCny: '价格（¥）',
  lifespanKm: '寿命里程 (km)',
  lifespanElevationM: '寿命爬升 (m)',
  status: '状态',
  notes: '备注',
}

/**
 * 装备新建 / 编辑抽屉。交互口径与 TrainingDrawer 一致：
 * role="dialog" aria-modal、Esc 关闭、Tab 焦点陷阱、关闭后恢复焦点、
 * 未保存改动关闭需二次确认；字段级 .field-error + 顶部 .success-banner.error。
 */
export default function GearDrawer({
  open,
  record = null,
  saving = false,
  serverError = '',
  keyboardDisabled = false,
  onClose,
  onSave,
  onRequestDiscard,
}) {
  const idPrefix = useId()
  const dialogRef = useRef(null)
  const firstFieldRef = useRef(null)
  const [form, setForm] = useState(() => emptyGearForm())
  const [initial, setInitial] = useState('')
  const [errors, setErrors] = useState({})
  const [touched, setTouched] = useState({})
  const dirty = JSON.stringify(form) !== initial
  const dirtyRef = useRef(dirty)
  const savingRef = useRef(saving)
  const keyboardDisabledRef = useRef(keyboardDisabled)
  const onCloseRef = useRef(onClose)
  const onRequestDiscardRef = useRef(onRequestDiscard)
  dirtyRef.current = dirty
  savingRef.current = saving
  keyboardDisabledRef.current = keyboardDisabled
  onCloseRef.current = onClose
  onRequestDiscardRef.current = onRequestDiscard

  useEffect(() => {
    if (!open) return
    const base = record ? gearFormFromRecord(record) : emptyGearForm()
    setForm(base)
    setInitial(JSON.stringify(base))
    setErrors({})
    setTouched({})
  }, [open, record])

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
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        if (savingRef.current || keyboardDisabledRef.current) return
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
    if (saving || keyboardDisabled) return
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
        const nextErrors = validateGearForm({ ...form, [key]: value })
        const next = { ...prev }
        if (nextErrors[key]) next[key] = nextErrors[key]
        else delete next[key]
        return next
      })
    }
  }

  function submit(event) {
    event.preventDefault()
    const found = validateGearForm(form)
    setTouched(Object.fromEntries(FIELD_ORDER.map((key) => [key, true])))
    setErrors(found)
    if (Object.keys(found).length) {
      const firstKey = FIELD_ORDER.find((key) => found[key])
      const element = document.getElementById(`${idPrefix}-${firstKey}`)
      element?.focus?.()
      return
    }
    onSave?.(gearPayload(form))
  }

  const fieldError = (key) => (errors[key] ? (
    <p className="field-error" id={`${idPrefix}-${key}-error`} role="alert">{errors[key]}</p>
  ) : null)
  const invalid = (key) => (errors[key] ? true : undefined)
  const describedBy = (key) => (errors[key] ? `${idPrefix}-${key}-error` : undefined)
  const errorList = FIELD_ORDER.filter((key) => errors[key])
  const statusMeta = gearStatusMeta(form.status)
  const retired = form.status === 'retired'

  return createPortal(
    <div
      className="login-overlay training-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose()
      }}
    >
      <div
        ref={dialogRef}
        className="training-drawer gear-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${idPrefix}-title`}
        tabIndex={-1}
      >
        <div className="training-drawer-head">
          <h2 id={`${idPrefix}-title`}>{record ? '编辑装备' : '新建装备'}</h2>
          <button type="button" className="btn sm training-drawer-close" aria-label="关闭" onClick={requestClose} disabled={saving || keyboardDisabled}>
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
            <label htmlFor={`${idPrefix}-name`}>名称 *</label>
            <div className="training-field">
              <input
                ref={firstFieldRef}
                id={`${idPrefix}-name`}
                type="text"
                value={form.name}
                maxLength={GEAR_LIMITS.name}
                placeholder="如 Vaporfly 3"
                onChange={(event) => update('name', event.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, name: true }))}
                aria-required="true"
                aria-invalid={invalid('name')}
                aria-describedby={describedBy('name')}
              />
              {fieldError('name')}
            </div>

            <label htmlFor={`${idPrefix}-brand`}>品牌</label>
            <div className="training-field">
              <input
                id={`${idPrefix}-brand`}
                type="text"
                value={form.brand}
                maxLength={GEAR_LIMITS.brand}
                placeholder="如 Nike"
                onChange={(event) => update('brand', event.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, brand: true }))}
                aria-invalid={invalid('brand')}
                aria-describedby={describedBy('brand')}
              />
              {fieldError('brand')}
            </div>

            <label htmlFor={`${idPrefix}-model`}>型号</label>
            <div className="training-field">
              <input
                id={`${idPrefix}-model`}
                type="text"
                value={form.model}
                maxLength={GEAR_LIMITS.model}
                placeholder="如 Vaporfly 3"
                onChange={(event) => update('model', event.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, model: true }))}
                aria-invalid={invalid('model')}
                aria-describedby={describedBy('model')}
              />
              {fieldError('model')}
            </div>

            <label htmlFor={`${idPrefix}-category`}>类别 *</label>
            <div className="training-field">
              <select
                id={`${idPrefix}-category`}
                value={form.category}
                onChange={(event) => update('category', event.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, category: true }))}
                aria-required="true"
                aria-invalid={invalid('category')}
                aria-describedby={describedBy('category')}
              >
                <option value="">请选择类别</option>
                {GEAR_CATEGORIES.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
              {fieldError('category')}
            </div>

            <label htmlFor={`${idPrefix}-purchaseDate`}>购入日期</label>
            <div className="training-field">
              <input
                id={`${idPrefix}-purchaseDate`}
                type="date"
                value={form.purchaseDate}
                onChange={(event) => update('purchaseDate', event.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, purchaseDate: true }))}
                aria-invalid={invalid('purchaseDate')}
                aria-describedby={describedBy('purchaseDate')}
              />
              {fieldError('purchaseDate')}
            </div>

            <label htmlFor={`${idPrefix}-priceCny`}>价格（¥）</label>
            <div className="training-field">
              <input
                id={`${idPrefix}-priceCny`}
                type="text"
                inputMode="decimal"
                value={form.priceCny}
                placeholder="如 1299"
                onChange={(event) => update('priceCny', event.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, priceCny: true }))}
                aria-invalid={invalid('priceCny')}
                aria-describedby={describedBy('priceCny')}
              />
              {fieldError('priceCny')}
            </div>

            <label htmlFor={`${idPrefix}-lifespanKm`}>寿命里程 (km)</label>
            <div className="training-field">
              <input
                id={`${idPrefix}-lifespanKm`}
                type="text"
                inputMode="decimal"
                value={form.lifespanKm}
                placeholder="如 800"
                onChange={(event) => update('lifespanKm', event.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, lifespanKm: true }))}
                aria-invalid={invalid('lifespanKm')}
                aria-describedby={describedBy('lifespanKm')}
              />
              {fieldError('lifespanKm')}
            </div>

            <label htmlFor={`${idPrefix}-lifespanElevationM`}>寿命爬升 (m)</label>
            <div className="training-field">
              <input
                id={`${idPrefix}-lifespanElevationM`}
                type="text"
                inputMode="numeric"
                value={form.lifespanElevationM}
                placeholder="如 20000"
                onChange={(event) => update('lifespanElevationM', event.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, lifespanElevationM: true }))}
                aria-invalid={invalid('lifespanElevationM')}
                aria-describedby={describedBy('lifespanElevationM')}
              />
              {fieldError('lifespanElevationM')}
            </div>

            <label htmlFor={`${idPrefix}-notes`}>备注</label>
            <div className="training-field">
              <textarea
                id={`${idPrefix}-notes`}
                rows={3}
                value={form.notes}
                maxLength={GEAR_LIMITS.notes}
                placeholder="如 比赛日专用，雨天不穿"
                onChange={(event) => update('notes', event.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, notes: true }))}
                aria-invalid={invalid('notes')}
                aria-describedby={describedBy('notes')}
              />
              <span className="gear-notes-count" aria-hidden="true">{form.notes.length} / {GEAR_LIMITS.notes}</span>
              {fieldError('notes')}
            </div>

            {record && (
              <>
                <span className="training-form-label">状态</span>
                <div className="training-field gear-status-row">
                  <span className={`pill ${statusMeta.tone}`}>{statusMeta.label}</span>
                  <button
                    type="button"
                    className={retired ? 'btn sm' : 'btn sm training-delete-btn'}
                    onClick={() => update('status', retired ? 'active' : 'retired')}
                    disabled={saving || keyboardDisabled}
                  >
                    {retired ? '恢复为在用' : '退役该装备'}
                  </button>
                  {fieldError('status')}
                </div>
              </>
            )}
          </div>
          <div className="training-drawer-actions">
            <span />
            <div className="training-drawer-actions-right">
              <button type="button" className="btn" onClick={requestClose} disabled={saving || keyboardDisabled}>取消</button>
              <button type="submit" className="btn primary" disabled={saving || keyboardDisabled}>
                <IconSave size={15} /> {saving ? '保存中…' : '保存装备'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  )
}
