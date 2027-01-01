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
 *
 * 布局分四段（编号小节 + 两列栅格）：
 *   01 基本信息（名称整行；品牌 / 型号；类别 / 状态）
 *   02 购入记录（购入日期 / 价格）
 *   03 寿命阈值（寿命里程 / 寿命爬升 + 说明）
 *   04 备注（整行，带字数计数）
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
  const describedBy = (key, hint = false) => {
    if (errors[key]) return `${idPrefix}-${key}-error`
    return hint ? `${idPrefix}-${key}-hint` : undefined
  }
  const errorList = FIELD_ORDER.filter((key) => errors[key])
  const statusMeta = gearStatusMeta(form.status)
  const retired = form.status === 'retired'

  return createPortal(
    <div
      className="login-overlay gear-modal-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose()
      }}
    >
      <div
        ref={dialogRef}
        className="gear-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${idPrefix}-title`}
        aria-describedby={`${idPrefix}-subtitle`}
        tabIndex={-1}
      >
        <header className="gear-drawer-head">
          <div className="gear-drawer-heading">
            <span className="gear-drawer-eyebrow">装备库</span>
            <h2 id={`${idPrefix}-title`}>{record ? '编辑装备' : '新建装备'}</h2>
            <p id={`${idPrefix}-subtitle`} className="gear-drawer-sub">{record ? '修改信息或寿命阈值；已关联的训练与成绩保持不变。' : '填写名称与类别即可建档；设置寿命阈值后，训练和成绩里的使用量会自动累计并提醒更换。'}</p>
          </div>
          <button type="button" className="btn sm training-drawer-close gear-modal-close" aria-label="关闭" onClick={requestClose} disabled={saving || keyboardDisabled}>
            <IconX size={18} />
          </button>
        </header>

        <form className="training-form gear-form" onSubmit={submit} noValidate aria-busy={saving ? 'true' : undefined}>
          {saving && <p className="visually-hidden" role="status" aria-live="polite">正在保存…</p>}
          <div className="gear-form-body">
          {serverError && (
            <div className="success-banner error gear-error-banner" role="alert">
              {serverError}
            </div>
          )}
          {errorList.length > 0 && (
            <div className="success-banner error gear-error-summary" role="alert">
              请检查以下字段：{errorList.map((key) => errors[key]).join(' ')}
            </div>
          )}

          <section className="gear-section" aria-labelledby={`${idPrefix}-sec-basic`}>
            <h3 id={`${idPrefix}-sec-basic`} className="gear-section-title">基本信息</h3>
            <div className="gear-grid">
              <div className="gear-field gear-field-wide">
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
              </div>

              <div className="gear-field">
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
              </div>

              <div className="gear-field">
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
              </div>

              <div className="gear-field">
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
              </div>

              <div className="gear-field">
                <span className="training-form-label" id={`${idPrefix}-status-label`}>状态</span>
                <div className="training-field gear-status-row" role="group" aria-labelledby={`${idPrefix}-status-label`}>
                  <span className={`pill ${statusMeta.tone}`}>{statusMeta.label}</span>
                  <button
                    type="button"
                    className={retired ? 'btn sm' : 'btn sm training-delete-btn'}
                    onClick={() => update('status', retired ? 'active' : 'retired')}
                    disabled={saving || keyboardDisabled}
                  >
                    {retired ? '恢复为在用' : record ? '退役该装备' : '设为退役'}
                  </button>
                  {fieldError('status')}
                </div>
              </div>
            </div>
          </section>

          <section className="gear-section" aria-labelledby={`${idPrefix}-sec-purchase`}>
            <h3 id={`${idPrefix}-sec-purchase`} className="gear-section-title">购入记录</h3>
            <div className="gear-grid">
              <div className="gear-field">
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
              </div>

              <div className="gear-field">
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
              </div>
            </div>
          </section>

          <section className="gear-section" aria-labelledby={`${idPrefix}-sec-lifespan`}>
            <h3 id={`${idPrefix}-sec-lifespan`} className="gear-section-title">寿命阈值</h3>
            <p className="gear-section-desc">选填。达到阈值会标记为「建议更换」；两项都不填则只累计使用量，不计算磨损。</p>
            <div className="gear-grid">
              <div className="gear-field">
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
              </div>

              <div className="gear-field">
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
              </div>
            </div>
          </section>

          <section className="gear-section" aria-labelledby={`${idPrefix}-sec-notes`}>
            <h3 id={`${idPrefix}-sec-notes`} className="gear-section-title">补充说明</h3>
            <div className="gear-field gear-field-wide">
              <label htmlFor={`${idPrefix}-notes`} className="visually-hidden">备注</label>
              <div className="training-field gear-notes-field">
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
            </div>
          </section>

          </div>
          <div className="gear-drawer-actions">
            <span className="gear-footer-lead" />
            <div className="gear-footer-right">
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
