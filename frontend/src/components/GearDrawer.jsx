import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { IconCamera, IconChevronDown, IconSave, IconX } from './Icons'
import {
  GEAR_BRANDS,
  GEAR_CATEGORIES,
  GEAR_LIMITS,
  emptyGearForm,
  formatGearKm,
  gearDisplayName,
  gearFormFromRecord,
  gearPayload,
  gearPhotoUrl,
  gearStatusMeta,
  uploadGearPhotoFile,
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
const CUSTOM_BRAND = '__custom__'
const PHOTO_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif'

function hasLifespanValues(form) {
  return Boolean(String(form?.lifespanKm ?? '').trim() || String(form?.lifespanElevationM ?? '').trim())
}

function lifespanSummary(form) {
  const km = String(form?.lifespanKm ?? '').trim()
  const elevation = String(form?.lifespanElevationM ?? '').trim()
  const parts = []
  if (km) parts.push(/^\d+(\.\d{1,2})?$/.test(km) ? `${formatGearKm(Number(km))} km` : km)
  if (elevation) parts.push(/^\d+$/.test(elevation) ? `${Number(elevation)} m` : `${elevation} m`)
  return parts.length ? parts.join(' · ') : '未设置'
}

function draggedFiles(event) {
  const types = event?.dataTransfer?.types
  if (!types) return false
  try {
    return Array.from(types).includes('Files')
  } catch {
    return false
  }
}

/**
 * 装备新建 / 编辑抽屉。交互口径与 TrainingDrawer 一致：
 * role="dialog" aria-modal、Esc 关闭、Tab 焦点陷阱、关闭后恢复焦点、
 * 未保存改动关闭需二次确认；字段级 .field-error + 顶部 .success-banner.error。
 *
 * 布局分四段（编号小节 + 两列栅格）：
 *   01 基本信息（照片；名称整行；品牌 / 型号；类别 / 状态）
 *   02 购入记录（购入日期 / 价格）
 *   03 寿命阈值（可展开/收起；寿命里程 / 寿命爬升 + 说明）
 *   04 备注（整行，带字数计数）
 */
export default function GearDrawer({
  open,
  record = null,
  saving = false,
  serverError = '',
  keyboardDisabled = false,
  openLifespan = false,
  onClose,
  onSave,
  onRequestDiscard,
}) {
  const idPrefix = useId()
  const dialogRef = useRef(null)
  const firstFieldRef = useRef(null)
  const brandCustomInputRef = useRef(null)
  const photoInputRef = useRef(null)
  const focusedCustomBrandRef = useRef(false)
  const pendingFocusRef = useRef('')
  const photoUploadSeqRef = useRef(0)
  const dragDepthRef = useRef(0)
  const [form, setForm] = useState(() => emptyGearForm())
  const [initial, setInitial] = useState('')
  const [errors, setErrors] = useState({})
  const [touched, setTouched] = useState({})
  const [lifespanOpen, setLifespanOpen] = useState(false)
  const [brandCustom, setBrandCustom] = useState(false)
  const [photoUrl, setPhotoUrl] = useState('')
  const [photoUploading, setPhotoUploading] = useState(false)
  const [photoError, setPhotoError] = useState('')
  const [photoDragActive, setPhotoDragActive] = useState(false)
  const dirty = JSON.stringify(form) !== initial
  const dirtyRef = useRef(dirty)
  const savingRef = useRef(saving)
  const keyboardDisabledRef = useRef(keyboardDisabled)
  const photoUploadingRef = useRef(photoUploading)
  const onCloseRef = useRef(onClose)
  const onRequestDiscardRef = useRef(onRequestDiscard)
  dirtyRef.current = dirty
  savingRef.current = saving
  keyboardDisabledRef.current = keyboardDisabled
  photoUploadingRef.current = photoUploading
  onCloseRef.current = onClose
  onRequestDiscardRef.current = onRequestDiscard

  useEffect(() => {
    if (!open) {
      photoUploadSeqRef.current += 1
      setPhotoUploading(false)
      setPhotoDragActive(false)
      return
    }
    photoUploadSeqRef.current += 1
    dragDepthRef.current = 0
    focusedCustomBrandRef.current = false
    pendingFocusRef.current = ''
    const base = record ? gearFormFromRecord(record) : emptyGearForm()
    setForm(base)
    setInitial(JSON.stringify(base))
    setErrors({})
    setTouched({})
    setLifespanOpen(Boolean(openLifespan) || hasLifespanValues(base))
    setBrandCustom(Boolean(base.brand) && !GEAR_BRANDS.includes(base.brand))
    setPhotoUrl(record?.photoUrl || gearPhotoUrl(base.photoKey))
    setPhotoError('')
    setPhotoUploading(false)
    setPhotoDragActive(false)
  }, [open, record, openLifespan])

  useEffect(() => {
    if (!open || !lifespanOpen || !pendingFocusRef.current) return
    const key = pendingFocusRef.current
    pendingFocusRef.current = ''
    document.getElementById(`${idPrefix}-${key}`)?.focus?.()
  }, [open, lifespanOpen, idPrefix])

  useEffect(() => {
    if (!brandCustom || !focusedCustomBrandRef.current) return
    focusedCustomBrandRef.current = false
    brandCustomInputRef.current?.focus?.()
  }, [brandCustom])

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
        if (savingRef.current || keyboardDisabledRef.current || photoUploadingRef.current) return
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
    if (saving || keyboardDisabled || photoUploading) return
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

  function selectBrand(value) {
    if (value === CUSTOM_BRAND) {
      focusedCustomBrandRef.current = true
      setBrandCustom(true)
      update('brand', '')
      return
    }
    setBrandCustom(false)
    update('brand', value)
  }

  async function handlePhotoFile(file) {
    if (!file || saving || keyboardDisabled || photoUploading) return
    const seq = photoUploadSeqRef.current + 1
    photoUploadSeqRef.current = seq
    setPhotoUploading(true)
    setPhotoError('')
    try {
      const uploaded = await uploadGearPhotoFile(file)
      if (photoUploadSeqRef.current !== seq) return
      const key = uploaded?.photoKey || ''
      if (!key) throw new Error('照片上传失败。服务未返回照片地址。请稍后重试。')
      setPhotoUrl(uploaded?.photoUrl || gearPhotoUrl(key))
      update('photoKey', key)
    } catch (error) {
      if (photoUploadSeqRef.current !== seq) return
      setPhotoError(String(error?.message || '照片上传失败。服务暂时不可用。请稍后重试。'))
    } finally {
      if (photoUploadSeqRef.current === seq) setPhotoUploading(false)
    }
  }

  function handlePhotoChange(event) {
    const file = event.target.files && event.target.files[0]
    event.target.value = ''
    if (file) handlePhotoFile(file)
  }

  function handlePhotoRemove() {
    if (saving || keyboardDisabled || photoUploading) return
    setPhotoError('')
    setPhotoUrl('')
    update('photoKey', '')
    if (photoInputRef.current) photoInputRef.current.value = ''
  }

  function handleDragEnter(event) {
    if (!draggedFiles(event)) return
    event.preventDefault()
    if (saving || keyboardDisabled || photoUploading) return
    dragDepthRef.current += 1
    setPhotoDragActive(true)
  }

  function handleDragOver(event) {
    if (!draggedFiles(event)) return
    event.preventDefault()
    if (saving || keyboardDisabled || photoUploading) return
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  }

  function handleDragLeave(event) {
    event.preventDefault()
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) setPhotoDragActive(false)
  }

  function handleDrop(event) {
    if (!draggedFiles(event) && !(event.dataTransfer?.files?.length)) return
    event.preventDefault()
    dragDepthRef.current = 0
    setPhotoDragActive(false)
    if (saving || keyboardDisabled || photoUploading) return
    const file = event.dataTransfer?.files?.[0]
    if (file) handlePhotoFile(file)
  }

  function submit(event) {
    event.preventDefault()
    if (saving || photoUploading) return
    const found = validateGearForm(form)
    setTouched(Object.fromEntries(FIELD_ORDER.map((key) => [key, true])))
    setErrors(found)
    if (Object.keys(found).length) {
      const firstKey = FIELD_ORDER.find((key) => found[key])
      const inLifespan = firstKey === 'lifespanKm' || firstKey === 'lifespanElevationM'
      if ((found.lifespanKm || found.lifespanElevationM) && !lifespanOpen) {
        if (inLifespan) pendingFocusRef.current = firstKey
        setLifespanOpen(true)
        if (inLifespan) return
      }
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
  const busy = saving || keyboardDisabled
  const photoName = gearDisplayName({ name: form.name, brand: form.brand, model: form.model })
  const photoAlt = photoName === '未命名装备' ? '装备照片预览' : `${photoName} 照片预览`
  const brandSelectValue = brandCustom
    ? CUSTOM_BRAND
    : GEAR_BRANDS.includes(form.brand)
      ? form.brand
      : form.brand
        ? CUSTOM_BRAND
        : ''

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
            <p id={`${idPrefix}-subtitle`} className="gear-drawer-sub">{record ? '修改信息或寿命阈值；已关联的训练与成绩保持不变。' : '填写名称与类别即可建档；设置寿命阈值后，训练和成绩里的使用量会自动累计，达到阈值后标记为「建议更换」。'}</p>
          </div>
          <button type="button" className="btn sm training-drawer-close gear-modal-close" aria-label="关闭" onClick={requestClose} disabled={busy || photoUploading}>
            <IconX size={18} />
          </button>
        </header>

        <form className="training-form gear-form" onSubmit={submit} noValidate aria-busy={saving || photoUploading ? 'true' : undefined}>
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
            <div className="gear-photo-field">
              <div className="gear-photo-head">
                <span className="gear-photo-label" id={`${idPrefix}-photo-label`}>装备照片</span>
                <span className="gear-photo-hint" id={`${idPrefix}-photo-hint`}>选填。支持 PNG、JPG、WebP、GIF，单张不超过 8 MB。</span>
              </div>
              <div
                className={`gear-photo-drop${photoDragActive ? ' is-dragging' : ''}${photoUploading ? ' is-uploading' : ''}`}
                role="group"
                aria-labelledby={`${idPrefix}-photo-label`}
                aria-describedby={`${idPrefix}-photo-hint`}
                aria-busy={photoUploading ? 'true' : undefined}
                onDragEnter={handleDragEnter}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
              >
                {photoUrl ? (
                  <img className="gear-photo-preview" src={photoUrl} alt={photoAlt} width={72} height={72} />
                ) : (
                  <span className="gear-photo-placeholder" aria-hidden="true"><IconCamera size={24} /></span>
                )}
                <div className="gear-photo-body">
                  <p className="gear-photo-empty">
                    {photoUrl ? '可更换或移除照片；保存装备后生效。' : '还没有照片，点击「上传照片」选择文件，或把图片拖到这里。'}
                  </p>
                  <div className="gear-photo-actions">
                    <button
                      type="button"
                      className="btn sm gear-photo-btn"
                      onClick={() => photoInputRef.current?.click()}
                      disabled={busy || photoUploading}
                      aria-describedby={`${idPrefix}-photo-hint`}
                    >
                      <IconCamera size={15} aria-hidden="true" /> {photoUrl ? '更换照片' : '上传照片'}
                    </button>
                    {photoUrl && (
                      <button
                        type="button"
                        className="btn sm gear-photo-btn"
                        onClick={handlePhotoRemove}
                        disabled={busy || photoUploading}
                      >
                        <IconX size={15} aria-hidden="true" /> 移除照片
                      </button>
                    )}
                    <input
                      ref={photoInputRef}
                      id={`${idPrefix}-photo`}
                      type="file"
                      accept={PHOTO_ACCEPT}
                      className="visually-hidden"
                      tabIndex={-1}
                      aria-label="选择装备照片文件"
                      onChange={handlePhotoChange}
                      disabled={busy || photoUploading}
                    />
                  </div>
                  {photoUploading && (
                    <p className="gear-photo-status" role="status" aria-live="polite">正在上传照片…</p>
                  )}
                  {photoError && (
                    <p className="field-error gear-photo-error" role="alert">{photoError}</p>
                  )}
                </div>
              </div>
            </div>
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
                  <select
                    id={`${idPrefix}-brand`}
                    value={brandSelectValue}
                    onChange={(event) => selectBrand(event.target.value)}
                    onBlur={() => setTouched((prev) => ({ ...prev, brand: true }))}
                    aria-invalid={invalid('brand')}
                    aria-describedby={describedBy('brand')}
                  >
                    <option value="">未填写</option>
                    {GEAR_BRANDS.map((brand) => (
                      <option key={brand} value={brand}>{brand}</option>
                    ))}
                    <option value={CUSTOM_BRAND}>其他品牌…</option>
                  </select>
                  {brandCustom && (
                    <input
                      ref={brandCustomInputRef}
                      id={`${idPrefix}-brand-custom`}
                      type="text"
                      value={form.brand}
                      maxLength={GEAR_LIMITS.brand}
                      placeholder="输入品牌名称"
                      aria-label="自定义品牌"
                      onChange={(event) => update('brand', event.target.value)}
                      onBlur={() => setTouched((prev) => ({ ...prev, brand: true }))}
                      aria-invalid={invalid('brand')}
                      aria-describedby={describedBy('brand')}
                    />
                  )}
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
                    disabled={busy}
                  >
                    {retired ? '恢复为在用' : '设为退役'}
                  </button>
                </div>
                {fieldError('status')}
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

          <section className={`gear-section gear-lifespan-section${lifespanOpen ? ' is-open' : ''}`} aria-labelledby={`${idPrefix}-sec-lifespan`}>
            <div className="gear-section-head">
              <h3 id={`${idPrefix}-sec-lifespan`} className="gear-section-title">寿命阈值</h3>
              <span className="gear-section-optional">选填</span>
              <span className="gear-lifespan-summary">{lifespanSummary(form)}</span>
              <span className="gear-section-rule" aria-hidden="true" />
              <button
                type="button"
                className="gear-section-toggle"
                aria-expanded={lifespanOpen}
                aria-controls={`${idPrefix}-lifespan-body`}
                aria-label={`${lifespanOpen ? '收起' : '展开'}寿命阈值设置`}
                onClick={() => setLifespanOpen((value) => !value)}
              >
                <IconChevronDown size={16} className="gear-section-chevron" aria-hidden="true" />
                <span>{lifespanOpen ? '收起' : '展开'}</span>
              </button>
            </div>
            <p className="gear-section-desc">选填。达到阈值后会标记为「建议更换」；两项都不填，则只累计使用量，不计算磨损。</p>
            <div id={`${idPrefix}-lifespan-body`} className="gear-lifespan-body" hidden={!lifespanOpen}>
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
              <button type="button" className="btn" onClick={requestClose} disabled={busy || photoUploading}>取消</button>
              <button type="submit" className="btn primary" disabled={busy || photoUploading}>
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
