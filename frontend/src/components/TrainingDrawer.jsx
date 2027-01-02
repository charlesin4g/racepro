import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  IconCheck,
  IconMountain,
  IconRunner,
  IconSave,
  IconTrash,
  IconX,
} from './Icons'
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
import {
  RPE_BANDS,
  RPE_OPTIONS,
  formatRpeDisplay,
  rpeValue,
  shiftISODate,
  trainingClimbRatioText,
  trainingFormForType,
  trainingPaceText,
  trainingSummary,
  trainingTypeCardMeta,
  visibleTrainingFields,
} from '../data/trainingForm'

const FIELD_ORDER = ['date', 'type', 'distanceKm', 'durationMin', 'elevationGainM', 'rpe', 'gearId', 'notes']
const FIELD_LABELS = {
  date: '日期',
  type: '类型',
  distanceKm: '距离',
  durationMin: '时长',
  elevationGainM: '爬升',
  rpe: 'RPE',
  gearId: '装备',
  notes: '备注',
}

function StrengthGlyph({ size = 18 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11" />
    </svg>
  )
}

function RestGlyph({ size = 18 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 14.5A8.2 8.2 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
    </svg>
  )
}

const TYPE_ICONS = {
  runner: IconRunner,
  mountain: IconMountain,
  strength: StrengthGlyph,
  rest: RestGlyph,
}

/**
 * 手动打卡抽屉（重新设计）：先选日期与类型，再按类型显示相关字段，并给出配速/爬升比与 RPE 即时反馈。
 * - role="dialog" aria-modal，Esc 关闭、Tab 焦点陷阱、关闭后恢复焦点
 * - 未保存改动关闭需二次确认；字段级 .field-error + 顶部 .success-banner.error
 * - 切换类型保留已输入数值，提交前按 shared/trainings.js 的 trainingPayload / validateTrainingForm 净化并校验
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
  const typeRefs = useRef({})
  const rpeRefs = useRef({})
  const [form, setForm] = useState(() => emptyTrainingForm())
  const [initial, setInitial] = useState('')
  const [errors, setErrors] = useState({})
  const [touched, setTouched] = useState({})
  const dirty = JSON.stringify(trainingPayload(trainingFormForType(form))) !== initial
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
    setInitial(JSON.stringify(trainingPayload(trainingFormForType(base))))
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

  function computeErrors(nextForm, active) {
    const found = validateTrainingForm(trainingFormForType(nextForm))
    const visible = new Set(['date', 'type', ...visibleTrainingFields(nextForm.type)])
    const next = {}
    for (const key of FIELD_ORDER) {
      if (!visible.has(key) || !active[key]) continue
      if (found[key]) next[key] = found[key]
    }
    return next
  }

  function update(key, value) {
    const nextForm = { ...form, [key]: value }
    const nextTouched = key === 'type' ? { ...touched, type: true } : touched
    const active = Object.fromEntries(
      FIELD_ORDER.map((field) => [field, Boolean(nextTouched[field] || errors[field])]),
    )
    setForm(nextForm)
    if (nextTouched !== touched) setTouched(nextTouched)
    setErrors(computeErrors(nextForm, active))
  }

  function handleBlur(key) {
    const nextTouched = { ...touched, [key]: true }
    const active = Object.fromEntries(
      FIELD_ORDER.map((field) => [field, Boolean(nextTouched[field] || errors[field])]),
    )
    setTouched(nextTouched)
    setErrors(computeErrors(form, active))
  }

  function requestClose() {
    if (saving || deleting) return
    if (dirty) {
      onRequestDiscard?.()
      return
    }
    onClose?.()
  }

  function submit(event) {
    event.preventDefault()
    if (saving || deleting) return
    const effective = trainingFormForType(form)
    const found = validateTrainingForm(effective)
    setTouched(Object.fromEntries(FIELD_ORDER.map((key) => [key, true])))
    setErrors(found)
    const firstKey = FIELD_ORDER.find((key) => found[key])
    if (firstKey) {
      const element = document.getElementById(`${idPrefix}-${firstKey}`)
      element?.focus?.()
      return
    }
    onSave?.(trainingPayload(effective))
  }

  function handleTypeKeyDown(event, index) {
    let nextIndex = null
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (index + 1) % TRAINING_TYPES.length
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (index - 1 + TRAINING_TYPES.length) % TRAINING_TYPES.length
    else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = TRAINING_TYPES.length - 1
    if (nextIndex === null) return
    event.preventDefault()
    const nextType = TRAINING_TYPES[nextIndex].value
    update('type', nextType)
    typeRefs.current[nextType]?.focus?.()
  }

  function handleRpeKeyDown(event, value) {
    let nextValue = null
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextValue = value >= 10 ? 1 : value + 1
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextValue = value <= 1 ? 10 : value - 1
    else if (event.key === 'Home') nextValue = 1
    else if (event.key === 'End') nextValue = 10
    if (nextValue === null) return
    event.preventDefault()
    update('rpe', String(nextValue))
    rpeRefs.current[nextValue]?.focus?.()
  }

  const today = todayISO()
  const yesterday = shiftISODate(today, -1)
  const visibleFields = visibleTrainingFields(form.type)
  const hasField = (key) => visibleFields.includes(key)
  const isRest = form.type === 'rest'
  const isTrail = form.type === 'trail'
  const isStrength = form.type === 'strength'
  const showDistance = hasField('distanceKm')
  const showDuration = hasField('durationMin')
  const showElevation = hasField('elevationGainM')
  const showRpe = hasField('rpe')
  const showGear = hasField('gearId')
  const rpeNumber = rpeValue(form.rpe)
  const paceText = showDistance && showDuration ? trainingPaceText(form.distanceKm, form.durationMin) : ''
  const climbRatioText = isTrail && showElevation ? trainingClimbRatioText(form.elevationGainM, form.distanceKm) : ''
  const summary = trainingSummary(form, { today })
  const typeCards = TRAINING_TYPES.map((option) => trainingTypeCardMeta(option.value))
  const typeTabbable = TRAINING_TYPES.some((option) => option.value === form.type)
    ? form.type
    : TRAINING_TYPES[0]?.value
  const rpeTabbable = rpeNumber ?? 1
  const notesCount = form.notes.length
  const notesOver = notesCount > TRAINING_LIMITS.notes
  const errorList = FIELD_ORDER.filter((key) => errors[key])
  const gearOptions = gearSelectOptions(gearItems, {
    currentGearId: form.gearId,
    currentGearName: record?.gearName || '',
    loading: gearLoading,
    listLoaded: !gearError,
  })
  const gearDescribedBy = [
    errors.gearId ? `${idPrefix}-gearId-error` : '',
    gearError ? `${idPrefix}-gearId-hint` : '',
  ].filter(Boolean).join(' ') || undefined
  const notesDescribedBy = [
    `${idPrefix}-notes-count`,
    errors.notes ? `${idPrefix}-notes-error` : '',
  ].filter(Boolean).join(' ')

  const fieldError = (key) => (errors[key] ? (
    <p className="field-error" id={`${idPrefix}-${key}-error`} role="alert">{errors[key]}</p>
  ) : null)
  const invalid = (key) => (errors[key] ? true : undefined)
  const describedBy = (key) => (errors[key] ? `${idPrefix}-${key}-error` : undefined)
  const controlsDisabled = saving || deleting

  return createPortal(
    <div
      className="login-overlay training-overlay training-checkin-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving && !deleting && !keyboardDisabled) requestClose()
      }}
    >
      <div
        ref={dialogRef}
        className="training-drawer training-checkin"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${idPrefix}-title`}
        aria-describedby={`${idPrefix}-subtitle`}
        tabIndex={-1}
      >
        <div className="tc-head">
          <div className="tc-head-text">
            <h2 id={`${idPrefix}-title`} className="tc-title">{record ? '编辑训练记录' : '手动打卡'}</h2>
            <p id={`${idPrefix}-subtitle`} className="tc-subtitle">
              {record ? '修改这条记录的内容' : '补记今天的训练，或回填过去的记录'}
            </p>
          </div>
          <button
            type="button"
            className="btn sm training-drawer-close tc-close"
            aria-label="关闭"
            onClick={requestClose}
            disabled={controlsDisabled}
          >
            <IconX size={18} />
          </button>
        </div>

        <form
          className="training-checkin-form"
          onSubmit={submit}
          noValidate
          aria-busy={saving ? 'true' : undefined}
        >
          <div className="tc-body">
            {saving && <p className="visually-hidden" role="status" aria-live="polite">正在保存…</p>}
            {serverError && (
              <div className="success-banner error tc-error-banner" role="alert">
                {serverError}
              </div>
            )}
            {errorList.length > 0 && (
              <div className="success-banner error tc-error-summary" role="alert">
                请检查以下字段：{errorList.map((key) => `${FIELD_LABELS[key]}：${errors[key]}`).join(' ')}
              </div>
            )}

            <section className="tc-card" aria-labelledby={`${idPrefix}-when-title`}>
              <h3 id={`${idPrefix}-when-title`} className="tc-section-title">日期与类型</h3>

              <div className="tc-field">
                <label className="tc-label" htmlFor={`${idPrefix}-date`}>
                  日期 <span className="tc-required" aria-hidden="true">*</span>
                </label>
                <div className="tc-date-row">
                  <div className="tc-date-chips" role="group" aria-label="快捷日期">
                    <button
                      type="button"
                      className="tc-chip"
                      aria-pressed={form.date === today}
                      onClick={() => update('date', today)}
                      disabled={controlsDisabled}
                    >
                      今天
                    </button>
                    <button
                      type="button"
                      className="tc-chip"
                      aria-pressed={form.date === yesterday}
                      onClick={() => update('date', yesterday)}
                      disabled={controlsDisabled}
                    >
                      昨天
                    </button>
                  </div>
                  <div className="tc-input-shell tc-date-shell">
                    <input
                      ref={firstFieldRef}
                      id={`${idPrefix}-date`}
                      type="date"
                      value={form.date}
                      max={maxTrainingDate()}
                      onChange={(event) => update('date', event.target.value)}
                      onBlur={() => handleBlur('date')}
                      aria-required="true"
                      aria-invalid={invalid('date')}
                      aria-describedby={describedBy('date')}
                    />
                  </div>
                </div>
                {fieldError('date')}
              </div>

              <div className="tc-field">
                <span className="tc-label" id={`${idPrefix}-type-label`}>
                  类型 <span className="tc-required" aria-hidden="true">*</span>
                </span>
                <div
                  id={`${idPrefix}-type`}
                  className="tc-type-grid training-type-seg"
                  role="radiogroup"
                  aria-labelledby={`${idPrefix}-type-label`}
                  aria-required="true"
                  aria-invalid={invalid('type')}
                  aria-describedby={describedBy('type')}
                  tabIndex={-1}
                >
                  {typeCards.map((option, index) => {
                    const Icon = TYPE_ICONS[option.icon] || IconRunner
                    const selected = form.type === option.value
                    return (
                      <button
                        key={option.value}
                        ref={(node) => { typeRefs.current[option.value] = node }}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        tabIndex={option.value === typeTabbable ? 0 : -1}
                        className={`tc-type-card tone-${option.tone}${selected ? ' is-selected' : ''}`}
                        data-type={option.value}
                        onClick={() => update('type', option.value)}
                        onKeyDown={(event) => handleTypeKeyDown(event, index)}
                        disabled={controlsDisabled}
                      >
                        <span className={`tc-type-icon tone-${option.tone}`} aria-hidden="true">
                          <Icon size={18} />
                        </span>
                        <span className="tc-type-text">
                          <span className="tc-type-name">{option.label}</span>
                          <span className="tc-type-desc">{option.description}</span>
                        </span>
                        {selected && (
                          <span className="tc-type-check" aria-hidden="true"><IconCheck size={14} /></span>
                        )}
                      </button>
                    )
                  })}
                </div>
                {fieldError('type')}
              </div>
            </section>

            {!isRest && (
              <section className="tc-card" aria-labelledby={`${idPrefix}-data-title`}>
                <h3 id={`${idPrefix}-data-title`} className="tc-section-title">训练数据</h3>
                {isStrength && <p className="tc-inline-note">力量训练不记录距离与爬升；装备与备注可选填。</p>}

                <div className={`tc-field-row${isStrength ? ' is-single' : ''}`}>
                  {showDistance && (
                    <div className="tc-field">
                      <label className="tc-label" htmlFor={`${idPrefix}-distanceKm`}>
                        距离<span className="visually-hidden">，单位公里</span>
                      </label>
                      <div className={`tc-input-shell has-unit${errors.distanceKm ? ' is-invalid' : ''}`}>
                        <input
                          id={`${idPrefix}-distanceKm`}
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          placeholder="如 10.5"
                          value={form.distanceKm}
                          onChange={(event) => update('distanceKm', event.target.value)}
                          onBlur={() => handleBlur('distanceKm')}
                          aria-invalid={invalid('distanceKm')}
                          aria-describedby={describedBy('distanceKm')}
                        />
                        <span className="tc-unit" aria-hidden="true">km</span>
                      </div>
                      {fieldError('distanceKm')}
                    </div>
                  )}
                  {showDuration && (
                    <div className="tc-field">
                      <label className="tc-label" htmlFor={`${idPrefix}-durationMin`}>
                        时长<span className="visually-hidden">，单位分钟</span>
                      </label>
                      <div className={`tc-input-shell has-unit${errors.durationMin ? ' is-invalid' : ''}`}>
                        <input
                          id={`${idPrefix}-durationMin`}
                          type="text"
                          inputMode="numeric"
                          autoComplete="off"
                          placeholder="如 50"
                          value={form.durationMin}
                          onChange={(event) => update('durationMin', event.target.value)}
                          onBlur={() => handleBlur('durationMin')}
                          aria-invalid={invalid('durationMin')}
                          aria-describedby={describedBy('durationMin')}
                        />
                        <span className="tc-unit" aria-hidden="true">min</span>
                      </div>
                      {fieldError('durationMin')}
                    </div>
                  )}
                </div>

                {showElevation && (
                  <div className={`tc-field${isTrail ? ' tc-field-featured' : ''}`}>
                    <label className="tc-label" htmlFor={`${idPrefix}-elevationGainM`}>
                      爬升<span className="visually-hidden">，单位米</span>
                      {!isTrail && <span className="tc-optional">选填</span>}
                    </label>
                    <div className={`tc-input-shell has-unit${errors.elevationGainM ? ' is-invalid' : ''}`}>
                      <input
                        id={`${idPrefix}-elevationGainM`}
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder={isTrail ? '如 320' : '如 120'}
                        value={form.elevationGainM}
                        onChange={(event) => update('elevationGainM', event.target.value)}
                        onBlur={() => handleBlur('elevationGainM')}
                        aria-invalid={invalid('elevationGainM')}
                        aria-describedby={describedBy('elevationGainM')}
                      />
                      <span className="tc-unit" aria-hidden="true">m</span>
                    </div>
                    {fieldError('elevationGainM')}
                  </div>
                )}

                {(paceText || climbRatioText) && (
                  <div className="tc-insight" role="status" aria-live="polite">
                    {paceText && (
                      <span className="tc-insight-item">
                        <span className="tc-insight-label">配速</span>
                        <strong className="tc-insight-value">{paceText}</strong>
                      </span>
                    )}
                    {climbRatioText && (
                      <span className="tc-insight-item">
                        <span className="tc-insight-label">爬升</span>
                        <strong className="tc-insight-value">{climbRatioText}</strong>
                      </span>
                    )}
                  </div>
                )}

                {showRpe && (
                  <div className="tc-rpe-field">
                    <div className="tc-rpe-head">
                      <span className="tc-label" id={`${idPrefix}-rpe-label`}>
                        RPE（1–10）<span className="tc-optional">主观用力程度</span>
                      </span>
                      <span className="tc-rpe-state">
                        <span className={`tc-rpe-current${rpeNumber !== null ? ' is-set' : ''}`} aria-live="polite">
                          {formatRpeDisplay(form.rpe)}
                        </span>
                        {rpeNumber !== null && (
                          <button
                            type="button"
                            className="tc-rpe-clear"
                            onClick={() => update('rpe', '')}
                            disabled={controlsDisabled}
                          >
                            清除
                          </button>
                        )}
                      </span>
                    </div>
                    <div
                      id={`${idPrefix}-rpe`}
                      className="tc-rpe-scale"
                      role="radiogroup"
                      aria-labelledby={`${idPrefix}-rpe-label`}
                      aria-invalid={invalid('rpe')}
                      aria-describedby={describedBy('rpe')}
                      tabIndex={-1}
                    >
                      {RPE_OPTIONS.map((option) => {
                        const selected = rpeNumber === option.value
                        return (
                          <button
                            key={option.value}
                            ref={(node) => { rpeRefs.current[option.value] = node }}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            aria-label={`${option.value} ${option.label}`}
                            tabIndex={option.value === rpeTabbable ? 0 : -1}
                            className={`tc-rpe-option band-${option.band}${selected ? ' is-selected' : ''}`}
                            onClick={() => update('rpe', String(option.value))}
                            onKeyDown={(event) => handleRpeKeyDown(event, option.value)}
                            disabled={controlsDisabled}
                          >
                            <span className="tc-rpe-number">{option.value}</span>
                          </button>
                        )
                      })}
                    </div>
                    <div className="tc-rpe-bands" aria-hidden="true">
                      {RPE_BANDS.map((band) => (
                        <span key={band.id} className={`tc-rpe-band-label band-${band.id}`}>{band.label}</span>
                      ))}
                    </div>
                    {fieldError('rpe')}
                  </div>
                )}
              </section>
            )}

            <section className="tc-card" aria-labelledby={`${idPrefix}-extra-title`}>
              <h3 id={`${idPrefix}-extra-title`} className="tc-section-title">
                {isRest ? '备注' : '装备与备注'}
              </h3>
              {isRest && <p className="tc-inline-note">休息日不需要记录距离与强度。</p>}

              {showGear && (
                <div className="tc-field">
                  <label className="tc-label" htmlFor={`${idPrefix}-gearId`}>
                    装备<span className="tc-optional">选填</span>
                  </label>
                  <div className={`tc-input-shell tc-select-shell${errors.gearId ? ' is-invalid' : ''}`}>
                    <select
                      id={`${idPrefix}-gearId`}
                      value={form.gearId || ''}
                      onChange={(event) => update('gearId', event.target.value)}
                      onBlur={() => handleBlur('gearId')}
                      disabled={saving || gearLoading || deleting}
                      aria-invalid={invalid('gearId')}
                      aria-describedby={gearDescribedBy}
                    >
                      {gearOptions.map((option) => (
                        <option key={option.value} value={option.value} disabled={Boolean(option.disabled)}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  {gearError && (
                    <p className="gear-select-hint" id={`${idPrefix}-gearId-hint`} role="status">
                      装备列表加载失败，不影响保存其他内容，稍后可重试。
                    </p>
                  )}
                  {fieldError('gearId')}
                </div>
              )}

              <div className="tc-field">
                <div className="tc-notes-head">
                  <label className="tc-label" htmlFor={`${idPrefix}-notes`}>
                    备注<span className="tc-optional">选填</span>
                  </label>
                  <span
                    className={`tc-notes-count${notesOver ? ' is-over' : ''}`}
                    id={`${idPrefix}-notes-count`}
                  >
                    {notesCount}/{TRAINING_LIMITS.notes}
                  </span>
                </div>
                <div className={`tc-input-shell tc-textarea-shell${errors.notes ? ' is-invalid' : ''}`}>
                  <textarea
                    id={`${idPrefix}-notes`}
                    rows={3}
                    value={form.notes}
                    placeholder="如 操场节奏跑，状态稳定"
                    onChange={(event) => update('notes', event.target.value)}
                    onBlur={() => handleBlur('notes')}
                    aria-invalid={invalid('notes')}
                    aria-describedby={notesDescribedBy}
                  />
                </div>
                {fieldError('notes')}
              </div>
            </section>
          </div>

          <footer className="tc-footer">
            <div className="tc-footer-lead">
              {record && (
                <button
                  type="button"
                  className="btn sm training-delete-btn tc-delete"
                  onClick={() => onDelete?.(record)}
                  disabled={controlsDisabled}
                >
                  <IconTrash size={15} /> 删除训练
                </button>
              )}
              <p className="tc-summary" role="status" aria-live="polite">{summary}</p>
            </div>
            <div className="tc-footer-right">
              <button type="button" className="btn tc-cancel" onClick={requestClose} disabled={controlsDisabled}>
                取消
              </button>
              <button type="submit" className="btn primary tc-save" disabled={controlsDisabled}>
                <IconSave size={15} /> {saving ? '保存中…' : record ? '保存修改' : '保存打卡'}
              </button>
            </div>
          </footer>
        </form>
      </div>
    </div>,
    document.body,
  )
}
