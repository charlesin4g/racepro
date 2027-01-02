import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  IconAlert,
  IconCheck,
  IconEdit,
  IconInfo,
  IconSave,
  IconShield,
  IconX,
} from '../components/Icons'
import ConfirmDialog from '../components/ConfirmDialog'
import { useApp } from '../context/AppContext'
import {
  AVATAR_CROP_SIZE,
  avatarInitial,
  avatarSrc,
  avatarCropPreviewStyle,
  cropAvatarToCircle,
  emptyProfileDetails,
  fetchProfileDetails,
  GENDER_OPTIONS,
  MAX_AVATAR_BYTES,
  normalizeProfileDetails,
  PROFILE_LIMITS,
  readAvatarSource,
  uploadAvatarFile,
  validatePersonalInfo,
} from '../data/profile'

const INITIAL_CROP = { scale: 1, offsetX: 0, offsetY: 0, rotation: 0 }
const CROP_NUDGE_STEP = 8
const CROP_NUDGE_FAST_STEP = 24

export function nudgeCropTransform(transform, key, shiftKey = false) {
  const step = shiftKey ? CROP_NUDGE_FAST_STEP : CROP_NUDGE_STEP
  let dx = 0
  let dy = 0
  if (key === 'ArrowLeft') dx = -step
  else if (key === 'ArrowRight') dx = step
  else if (key === 'ArrowUp') dy = -step
  else if (key === 'ArrowDown') dy = step
  else return transform
  return { ...transform, offsetX: transform.offsetX + dx, offsetY: transform.offsetY + dy }
}
const FIELD_ORDER = [
  'nickname', 'realName', 'gender', 'age', 'height',
  'itraId', 'itraIndex', 'itraPerformanceScore', 'idCard',
  'phone', 'address', 'emergencyContactName', 'emergencyContactPhone',
]
const FIELD_IDS = {
  nickname: 'profile-nickname',
  realName: 'profile-real-name',
  gender: 'profile-gender',
  age: 'profile-age',
  height: 'profile-height',
  itraId: 'profile-itra-id',
  itraIndex: 'profile-itra-index',
  itraPerformanceScore: 'profile-itra-score',
  idCard: 'profile-id-card',
  phone: 'profile-phone',
  address: 'profile-address',
  emergencyContactName: 'profile-emergency-name',
  emergencyContactPhone: 'profile-emergency-phone',
}

function formFromProfile(details, username) {
  const profile = normalizeProfileDetails(details, username)
  return {
    nickname: profile.nickname || username,
    realName: profile.realName,
    phone: profile.phone,
    gender: profile.gender,
    age: profile.age === null ? '' : String(profile.age),
    height: profile.height === null ? '' : String(profile.height),
    address: profile.address,
    emergencyContactName: profile.emergencyContactName,
    emergencyContactPhone: profile.emergencyContactPhone,
    avatar: profile.avatar,
    avatarKey: profile.avatarKey,
    itraId: profile.itraId || '',
    itraIndex: profile.itraIndex === null ? '' : String(profile.itraIndex),
    itraPerformanceScore: profile.itraPerformanceScore === null ? '' : String(profile.itraPerformanceScore),
  }
}

function FieldError({ id, children }) {
  if (!children) return null
  return <p className="field-error" id={id} role="alert">{children}</p>
}

export default function Profile() {
  const { isLoggedIn, session, updateProfile, openLogin } = useApp()
  const location = useLocation()
  const navigate = useNavigate()
  const username = session.username || ''
  const from = typeof location.state?.from === 'string' &&
    location.state.from.startsWith('/') && !location.state.from.startsWith('//')
    ? location.state.from
    : ''
  const backTo = from || '/'
  const backLabel = from ? '返回上一页' : '返回首页'

  const [loading, setLoading] = useState(true)
  const [reloadKey, setReloadKey] = useState(0)
  const [loadError, setLoadError] = useState('')
  const [details, setDetails] = useState(() => emptyProfileDetails(username))
  const [form, setForm] = useState(() => formFromProfile(emptyProfileDetails(username), username))
  const [initialSnapshot, setInitialSnapshot] = useState(() => JSON.stringify(formFromProfile(emptyProfileDetails(username), username)))
  const [idCardInput, setIdCardInput] = useState('')
  const [editingIdCard, setEditingIdCard] = useState(false)
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [avatarError, setAvatarError] = useState('')
  const [message, setMessage] = useState('')
  const [leaveDialog, setLeaveDialog] = useState(null)
  const [saving, setSaving] = useState(false)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [crop, setCrop] = useState(null)
  const [transform, setTransform] = useState(INITIAL_CROP)
  const [avatarEditOpen, setAvatarEditOpen] = useState(false)
  const nameRef = useRef(null)
  const fileRef = useRef(null)
  const dragRef = useRef(null)
  const idCardRef = useRef(null)
  const avatarDialogRef = useRef(null)
  const avatarDialogCloseRef = useRef(null)
  const closeAvatarEditRef = useRef(null)
  const pendingLeaveRef = useRef(null)
  const allowHistoryLeaveRef = useRef(false)

  const disabled = saving || avatarBusy
  const dirty = !loading && !loadError && (
    JSON.stringify(form) !== initialSnapshot ||
    Boolean(idCardInput) ||
    editingIdCard ||
    Boolean(crop)
  )

  // 进入页面始终拉取服务端资料，避免使用本地旧缓存。
  useEffect(() => {
    if (!isLoggedIn || !username) {
      setLoading(false)
      return undefined
    }
    let active = true
    setLoading(true)
    setLoadError('')
    fetchProfileDetails(username).then(
      (remote) => {
        if (!active) return
        const nextForm = formFromProfile(remote, username)
        setDetails(remote)
        setForm(nextForm)
        setInitialSnapshot(JSON.stringify(nextForm))
        setIdCardInput('')
        setEditingIdCard(false)
        setErrors({})
        setError('')
        setMessage('')
        setAvatarError('')
        setLeaveDialog(null)
        pendingLeaveRef.current = null
        setCrop(null)
        setTransform(INITIAL_CROP)
        setSaving(false)
        setAvatarBusy(false)
        setLoading(false)
      },
      (err) => {
        if (!active) return
        setLoadError(err.message || '加载个人信息失败。')
        setLoading(false)
      },
    )
    return () => { active = false }
  }, [isLoggedIn, username, reloadKey])

  // 离开页面时提示有未保存的修改（刷新 / 关闭标签页）。
  useEffect(() => {
    if (!dirty) return undefined
    const onBeforeUnload = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  function pushHistoryGuard() {
    if (typeof window === 'undefined' || !window.history?.pushState) return
    const state = window.history.state && typeof window.history.state === 'object' ? window.history.state : {}
    window.history.pushState(
      {
        usr: state.usr ?? null,
        key: `profile-guard-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        idx: typeof state.idx === 'number' ? state.idx + 1 : 0,
        __profileGuard: true,
      },
      '',
      window.location.href,
    )
  }

  // 点击站内链接离开前确认，避免误触导航丢失草稿。
  useEffect(() => {
    if (!dirty) return undefined
    const onClick = (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return
      const anchor = event.target.closest?.('a[href]')
      if (!anchor || anchor.target || anchor.hasAttribute('download')) return
      let url
      try { url = new URL(anchor.href, window.location.href) } catch { return }
      if (url.origin !== window.location.origin) return
      if (
        url.pathname === window.location.pathname &&
        url.search === window.location.search &&
        url.hash === window.location.hash
      ) return
      event.preventDefault()
      event.stopPropagation()
      pendingLeaveRef.current = { kind: 'link', to: `${url.pathname}${url.search}${url.hash}` }
      setLeaveDialog(pendingLeaveRef.current)
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [dirty, location.pathname, location.search, location.hash])

  // 浏览器后退/前进同样确认，避免非数据路由直接丢弃草稿。
  useEffect(() => {
    if (!dirty || typeof window === 'undefined') return undefined
    if (!window.history.state?.__profileGuard) pushHistoryGuard()
    const onPopState = () => {
      if (allowHistoryLeaveRef.current) {
        allowHistoryLeaveRef.current = false
        return
      }
      if (window.history.state?.__profileGuard) return
      if (
        window.location.pathname !== location.pathname ||
        window.location.search !== location.search ||
        window.location.hash !== location.hash
      ) return
      pendingLeaveRef.current = { kind: 'history' }
      setLeaveDialog(pendingLeaveRef.current)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [dirty, location.pathname, location.search, location.hash])

  function cancelLeave() {
    const pending = pendingLeaveRef.current
    pendingLeaveRef.current = null
    setLeaveDialog(null)
    if (pending?.kind === 'history' && typeof window !== 'undefined' && !window.history.state?.__profileGuard) {
      pushHistoryGuard()
    }
  }

  function confirmLeave() {
    const pending = pendingLeaveRef.current
    pendingLeaveRef.current = null
    setLeaveDialog(null)
    if (!pending) return
    if (pending.kind === 'link') {
      navigate(pending.to)
      return
    }
    if (typeof window !== 'undefined') {
      allowHistoryLeaveRef.current = true
      window.history.back()
    }
  }

  // 手工调整裁剪参数时刷新圆形预览。
  useEffect(() => {
    if (!crop?.image) return undefined
    let active = true
    cropAvatarToCircle(crop.image, AVATAR_CROP_SIZE, transform).then(
      (blob) => {
        if (!active) return
        if (blob.size > MAX_AVATAR_BYTES) {
          setAvatarError('头像图片不能超过 1024 KB，请压缩或更换图片后重试。')
          return
        }
        const previewUrl = URL.createObjectURL(blob)
        setCrop((prev) => {
          if (!prev || prev.image !== crop.image) {
            URL.revokeObjectURL(previewUrl)
            return prev
          }
          if (prev.previewUrl) URL.revokeObjectURL(prev.previewUrl)
          return { ...prev, previewUrl, blob, renderedTransform: transform }
        })
      },
      (err) => { if (active) setAvatarError(err.message || '裁剪预览失败。') },
    )
    return () => { active = false }
  }, [crop?.image, transform])

  // 释放裁剪预览对象 URL。
  useEffect(() => () => {
    if (crop?.previewUrl) URL.revokeObjectURL(crop.previewUrl)
  }, [crop?.previewUrl])

  // 头像编辑弹窗：焦点捕获、Esc 关闭、关闭后归还焦点。
  useEffect(() => {
    if (!avatarEditOpen) return undefined
    const previousFocus = document.activeElement
    const previousBodyOverflow = document.body.style.overflow
    const root = document.documentElement
    const previousRootOverflow = root ? root.style.overflow : ''
    document.body.style.overflow = 'hidden'
    if (root) root.style.overflow = 'hidden'
    const timer = window.setTimeout(() => avatarDialogCloseRef.current?.focus(), 0)
    const onKeyDown = (event) => {
      if (event.key === 'Escape') { event.preventDefault(); closeAvatarEditRef.current?.(); return }
      if (event.key !== 'Tab') return
      const controls = [...(avatarDialogRef.current?.querySelectorAll('button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])') || [])].filter((el) => el.getClientRects().length)
      if (!controls.length) { event.preventDefault(); avatarDialogRef.current?.focus(); return }
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (event.shiftKey && (document.activeElement === first || !avatarDialogRef.current.contains(document.activeElement))) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && (document.activeElement === last || !avatarDialogRef.current.contains(document.activeElement))) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousBodyOverflow
      if (root) root.style.overflow = previousRootOverflow
      if (previousFocus?.isConnected) previousFocus.focus()
    }
  }, [avatarEditOpen])

  function clearFeedback() {
    setError('')
    setMessage('')
  }

  function updateField(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }))
    setErrors((prev) => {
      if (!Object.hasOwn(prev, field)) return prev
      const next = { ...prev }
      delete next[field]
      return next
    })
    clearFeedback()
  }

  function handleIdCardChange(value) {
    setIdCardInput(value.replace(/[^\dXx]/g, '').toUpperCase())
    setErrors((prev) => {
      if (!Object.hasOwn(prev, 'idCard')) return prev
      const next = { ...prev }
      delete next.idCard
      return next
    })
    clearFeedback()
  }

  function startEditIdCard() {
    setEditingIdCard(true)
    setIdCardInput('')
    clearFeedback()
    requestAnimationFrame(() => idCardRef.current?.focus())
  }

  function cancelEditIdCard() {
    setEditingIdCard(false)
    setIdCardInput('')
    setErrors((prev) => {
      if (!Object.hasOwn(prev, 'idCard')) return prev
      const next = { ...prev }
      delete next.idCard
      return next
    })
    clearFeedback()
  }

  async function handleAvatarChange(event) {
    const file = event.target.files?.[0]
    if (!file) return
    clearFeedback()
    setAvatarError('')
    setAvatarBusy(true)
    try {
      const source = await readAvatarSource(file)
      setTransform(INITIAL_CROP)
      setCrop(source)
    } catch (err) {
      setAvatarError(err.message || '读取头像失败。')
    } finally {
      setAvatarBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  function updateTransform(next) {
    setTransform((prev) => ({ ...prev, ...next }))
    clearFeedback()
  }

  function pointerDown(event) {
    if (!crop) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    dragRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
  }

  function pointerMove(event) {
    const drag = dragRef.current
    if (!drag || drag.id !== event.pointerId) return
    const bounds = event.currentTarget.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return
    const dx = (event.clientX - drag.x) * AVATAR_CROP_SIZE / bounds.width
    const dy = (event.clientY - drag.y) * AVATAR_CROP_SIZE / bounds.height
    dragRef.current = { ...drag, x: event.clientX, y: event.clientY }
    setTransform((prev) => ({ ...prev, offsetX: prev.offsetX + dx, offsetY: prev.offsetY + dy }))
    clearFeedback()
  }

  function pointerUp(event) {
    if (dragRef.current?.id === event.pointerId) dragRef.current = null
  }

  function wheelZoom(event) {
    if (!crop) return
    event.preventDefault()
    const delta = event.deltaY < 0 ? 0.08 : -0.08
    updateTransform({ scale: Math.min(4, Math.max(0.5, Number((transform.scale + delta).toFixed(2)))) })
  }

  function nudgeCrop(event) {
    if (!crop) return
    const key = event.key
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) return
    event.preventDefault()
    setTransform((prev) => nudgeCropTransform(prev, key, event.shiftKey))
    clearFeedback()
  }

  function resetCrop() {
    setTransform(INITIAL_CROP)
    clearFeedback()
  }

  async function confirmCrop() {
    if (!crop?.blob || crop.renderedTransform !== transform || disabled) return
    setAvatarBusy(true)
    setAvatarError('')
    clearFeedback()
    try {
      if (crop.blob.size > MAX_AVATAR_BYTES) throw new Error('头像图片不能超过 1024 KB。')
      const croppedFile = new File([crop.blob], 'avatar.png', { type: 'image/png' })
      const uploaded = await uploadAvatarFile(croppedFile)
      // 上传接口会立即写入服务端：同步 details 与快照，避免重置/取消用旧 avatarKey 回写覆盖新头像。
      setDetails((prev) => ({ ...prev, avatar: uploaded.avatar, avatarKey: uploaded.key }))
      setForm((prev) => ({ ...prev, avatar: uploaded.avatar, avatarKey: uploaded.key }))
      setInitialSnapshot((prev) => {
        try {
          const parsed = JSON.parse(prev)
          if (!parsed || typeof parsed !== 'object') return prev
          return JSON.stringify({ ...parsed, avatar: uploaded.avatar, avatarKey: uploaded.key })
        } catch {
          return prev
        }
      })
      setCrop(null)
      setTransform(INITIAL_CROP)
      setMessage('头像已更新。')
      setAvatarEditOpen(false)
    } catch (err) {
      setAvatarError(err.message || '头像上传失败，请重试。')
    } finally {
      setAvatarBusy(false)
    }
  }

  function cancelCrop() {
    setCrop(null)
    setTransform(INITIAL_CROP)
    setForm((prev) => ({ ...prev, avatar: details.avatar, avatarKey: details.avatarKey }))
    setAvatarError('')
    clearFeedback()
  }

  function removeAvatar() {
    setForm((prev) => ({ ...prev, avatar: '', avatarKey: '' }))
    setCrop(null)
    setTransform(INITIAL_CROP)
    clearFeedback()
  }

  function openAvatarEdit() {
    clearFeedback()
    setAvatarError('')
    setAvatarEditOpen(true)
  }

  function closeAvatarEdit() {
    if (crop) cancelCrop()
    setAvatarError('')
    setAvatarEditOpen(false)
  }
  closeAvatarEditRef.current = closeAvatarEdit

  function resetForm() {
    const nextForm = formFromProfile(details, username)
    setForm(nextForm)
    setInitialSnapshot(JSON.stringify(nextForm))
    setIdCardInput('')
    setEditingIdCard(false)
    setErrors({})
    setError('')
    setMessage('')
    setAvatarError('')
    setCrop(null)
    setTransform(INITIAL_CROP)
  }

  async function submit(event) {
    event.preventDefault()
    if (disabled) return
    clearFeedback()
    const needsIdCard = !details.hasIdCard || editingIdCard
    const nextErrors = validatePersonalInfo(
      { ...form, idCardInput },
      { hasIdCard: details.hasIdCard, editingIdCard },
    )
    if (crop) {
      setError('请先确认或取消圆形头像裁剪。')
      return
    }
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors)
      setError('请检查标记的表单项。')
      const firstField = FIELD_ORDER.find((field) => nextErrors[field])
      requestAnimationFrame(() => document.getElementById(FIELD_IDS[firstField])?.focus())
      return
    }
    setErrors({})
    setSaving(true)
    try {
      const payload = {
        ...form,
        age: Number(form.age),
        height: Number(form.height),
        itraId: form.itraId.trim(),
        itraIndex: form.itraIndex === '' ? null : Number(form.itraIndex),
        itraPerformanceScore: form.itraPerformanceScore === '' ? null : Number(form.itraPerformanceScore),
      }
      if (needsIdCard) payload.idCard = idCardInput.trim().toUpperCase()
      const saved = await updateProfile(payload)
      if (!saved) throw new Error('登录已失效，请重新登录。')
      const nextForm = formFromProfile(saved, username)
      setDetails(saved)
      setForm(nextForm)
      setInitialSnapshot(JSON.stringify(nextForm))
      setIdCardInput('')
      setEditingIdCard(false)
      setCrop(null)
      setTransform(INITIAL_CROP)
      setMessage('个人信息已保存。')
    } catch (err) {
      setError(err.message || '保存失败，请重试。')
    } finally {
      setSaving(false)
    }
  }

  function renderAvatar(className) {
    if (form.avatar) {
      return <img className={className} src={avatarSrc(form.avatar)} alt="当前头像预览" />
    }
    return <span className={`account-avatar-default ${className}`} aria-label="默认头像">{avatarInitial({ nickname: form.nickname }, username)}</span>
  }

  if (session.loading) {
    return <section className="empty-state">正在检查登录状态…</section>
  }

  if (!isLoggedIn) {
    return (
      <section className="empty-state">
        <IconEdit size={28} />
        <h1>请先登录</h1>
        <p>登录后才能维护个人信息。</p>
        <div className="profile-state-actions">
          <button type="button" className="btn primary" onClick={openLogin}>登录</button>
          <Link className="btn" to="/races">返回赛事广场</Link>
        </div>
      </section>
    )
  }

  if (loading) {
    return (
      <div className="profile-page">
        <div className="crumb"><Link to={backTo}>{backLabel}</Link><span>/</span><span className="now" aria-current="page">个人资料</span></div>
        <section className="empty-state profile-loading" role="status">正在加载个人资料…</section>
      </div>
    )
  }

  if (loadError) {
    return (
      <div className="profile-page">
        <div className="crumb"><Link to={backTo}>{backLabel}</Link><span>/</span><span className="now" aria-current="page">个人资料</span></div>
        <section className="empty-state" role="alert">
          <IconAlert size={28} />
          <h1>个人资料加载失败</h1>
          <p>{loadError}</p>
          <div className="profile-state-actions">
            <button type="button" className="btn primary" onClick={() => setReloadKey((value) => value + 1)}>重新加载</button>
            <Link className="btn" to={backTo}>{backLabel}</Link>
          </div>
        </section>
      </div>
    )
  }

  const needsIdCard = !details.hasIdCard || editingIdCard
  const idCardError = errors.idCard

  return (
    <div className="profile-page">
      <div className="crumb">
        <Link to={backTo}>{backLabel}</Link>
        <span>/</span>
        <span className="now" aria-current="page">个人资料</span>
      </div>

      <section className="hero profile-hero">
        <div>
          <span className="eyebrow"><IconEdit size={12} /> 个人中心 · 个人资料</span>
          <h1>个人资料</h1>
        </div>
      </section>

      <div className="profile-layout">
        <form className="profile-form" onSubmit={submit} noValidate>
          <section className="form-panel profile-section">
            <h2><span className="step">1</span> 基本资料</h2>

            <div className="profile-avatar-row">
              <button
                type="button"
                className="profile-avatar-preview-btn"
                onClick={openAvatarEdit}
                disabled={disabled}
                aria-label={form.avatar ? '更换头像' : '上传头像'}
              >
                {renderAvatar('profile-avatar-preview')}
                <span className="profile-avatar-edit-badge" aria-hidden="true"><IconEdit size={12} /></span>
              </button>
              <div className="profile-avatar-meta">
                <span className="profile-avatar-hint-inline">点击头像更换或移除</span>
                {form.avatar && (
                  <span className="profile-avatar-current">头像上传后立即生效，移除随资料保存</span>
                )}
              </div>
            </div>

            <div className="form-grid profile-form-grid">
              <div className="field-block">
                <label htmlFor="profile-nickname">昵称<span className="required">*</span></label>
                <input
                  id="profile-nickname"
                  name="nickname"
                  ref={nameRef}
                  value={form.nickname}
                  onChange={(event) => updateField('nickname', event.target.value)}
                  maxLength={PROFILE_LIMITS.nickname}
                  required
                  disabled={disabled}
                  aria-invalid={Boolean(errors.nickname)}
                  aria-describedby={errors.nickname ? 'profile-nickname-error' : undefined}
                />
                <FieldError id="profile-nickname-error">{errors.nickname}</FieldError>
              </div>

              <div className="field-block">
                <label htmlFor="profile-real-name">姓名<span className="required">*</span></label>
                <input
                  id="profile-real-name"
                  name="realName"
                  value={form.realName}
                  onChange={(event) => updateField('realName', event.target.value)}
                  maxLength={PROFILE_LIMITS.realName}
                  autoComplete="name"
                  placeholder="请填写真实姓名"
                  required
                  disabled={disabled}
                  aria-invalid={Boolean(errors.realName)}
                  aria-describedby={errors.realName ? 'profile-real-name-error' : undefined}
                />
                <FieldError id="profile-real-name-error">{errors.realName}</FieldError>
              </div>

              <div className="field-block">
                <span className="field-label" id="profile-gender-label">性别<span className="required">*</span></span>
                <div
                  className="profile-radio-group"
                  role="radiogroup"
                  aria-labelledby="profile-gender-label"
                  aria-invalid={Boolean(errors.gender)}
                  aria-describedby={errors.gender ? 'profile-gender-error' : undefined}
                >
                  {GENDER_OPTIONS.map((option, index) => (
                    <label
                      key={option.value}
                      className={`profile-radio-option${form.gender === option.value ? ' on' : ''}${disabled ? ' disabled' : ''}`}
                    >
                      <input
                        id={index === 0 ? 'profile-gender' : `profile-gender-${option.value}`}
                        type="radio"
                        name="gender"
                        value={option.value}
                        checked={form.gender === option.value}
                        onChange={(event) => updateField('gender', event.target.value)}
                        required
                        disabled={disabled}
                      />
                      <span>{option.label}</span>
                    </label>
                  ))}
                </div>
                <FieldError id="profile-gender-error">{errors.gender}</FieldError>
              </div>

              <div className="field-block">
                <label htmlFor="profile-age">年龄（岁）<span className="required">*</span></label>
                <input
                  id="profile-age"
                  name="age"
                  type="number"
                  inputMode="numeric"
                  min={PROFILE_LIMITS.age.min}
                  max={PROFILE_LIMITS.age.max}
                  step="1"
                  value={form.age}
                  onChange={(event) => updateField('age', event.target.value)}
                  placeholder={`${PROFILE_LIMITS.age.min}–${PROFILE_LIMITS.age.max}`}
                  required
                  disabled={disabled}
                  aria-invalid={Boolean(errors.age)}
                  aria-describedby={errors.age ? 'profile-age-error' : undefined}
                />
                <FieldError id="profile-age-error">{errors.age}</FieldError>
              </div>

              <div className="field-block">
                <label htmlFor="profile-height">身高（cm）<span className="required">*</span></label>
                <input
                  id="profile-height"
                  name="height"
                  type="number"
                  inputMode="numeric"
                  min={PROFILE_LIMITS.height.min}
                  max={PROFILE_LIMITS.height.max}
                  step="1"
                  value={form.height}
                  onChange={(event) => updateField('height', event.target.value)}
                  placeholder={`${PROFILE_LIMITS.height.min}–${PROFILE_LIMITS.height.max}`}
                  required
                  disabled={disabled}
                  aria-invalid={Boolean(errors.height)}
                  aria-describedby={errors.height ? 'profile-height-error' : undefined}
                />
                <FieldError id="profile-height-error">{errors.height}</FieldError>
              </div>

              <div className="field-block">
                <label htmlFor="profile-itra-id">ITRA 编号</label>
                <input
                  id="profile-itra-id"
                  name="itraId"
                  value={form.itraId}
                  onChange={(event) => updateField('itraId', event.target.value)}
                  maxLength={PROFILE_LIMITS.itraId}
                  pattern="[A-Za-z0-9-]+"
                  autoCapitalize="off"
                  spellCheck={false}
                  placeholder="字母、数字或连字符，最多 50 位"
                  disabled={disabled}
                  aria-invalid={Boolean(errors.itraId)}
                  aria-describedby={errors.itraId ? 'profile-itra-id-error' : undefined}
                />
                <FieldError id="profile-itra-id-error">{errors.itraId}</FieldError>
              </div>

              <div className="field-block">
                <label htmlFor="profile-itra-index">ITRA 指数</label>
                <input
                  id="profile-itra-index"
                  name="itraIndex"
                  type="number"
                  inputMode="numeric"
                  min={PROFILE_LIMITS.itraIndex.min}
                  max={PROFILE_LIMITS.itraIndex.max}
                  step="1"
                  value={form.itraIndex}
                  onChange={(event) => updateField('itraIndex', event.target.value)}
                  placeholder={`${PROFILE_LIMITS.itraIndex.min}–${PROFILE_LIMITS.itraIndex.max}`}
                  disabled={disabled}
                  aria-invalid={Boolean(errors.itraIndex)}
                  aria-describedby={errors.itraIndex ? 'profile-itra-index-error' : undefined}
                />
                <FieldError id="profile-itra-index-error">{errors.itraIndex}</FieldError>
              </div>

              <div className="field-block">
                <label htmlFor="profile-itra-score">ITRA 历史最高表现分</label>
                <input
                  id="profile-itra-score"
                  name="itraPerformanceScore"
                  type="number"
                  inputMode="decimal"
                  min={PROFILE_LIMITS.itraPerformanceScore.min}
                  max={PROFILE_LIMITS.itraPerformanceScore.max}
                  step="0.01"
                  value={form.itraPerformanceScore}
                  onChange={(event) => updateField('itraPerformanceScore', event.target.value)}
                  placeholder={`${PROFILE_LIMITS.itraPerformanceScore.min}–${PROFILE_LIMITS.itraPerformanceScore.max}`}
                  disabled={disabled}
                  aria-invalid={Boolean(errors.itraPerformanceScore)}
                  aria-describedby={errors.itraPerformanceScore ? 'profile-itra-score-error' : undefined}
                />
                <FieldError id="profile-itra-score-error">{errors.itraPerformanceScore}</FieldError>
              </div>
            </div>
          </section>

          <section className="form-panel profile-section">
            <h2><span className="step">2</span> 身份证件</h2>
            <div className="field-block">
              {details.hasIdCard && !editingIdCard ? (
                <>
                  <span className="field-label" id="profile-id-card-label">身份证号<span className="required">*</span></span>
                  <div className="profile-idcard-masked">
                    <span className="mono" aria-labelledby="profile-id-card-label">{details.idCardMasked || '已填写'}</span>
                    <button type="button" className="btn sm" onClick={startEditIdCard} disabled={disabled}>
                      更换身份证号
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <label htmlFor="profile-id-card" className="field-label">身份证号<span className="required">*</span></label>
                  <input
                    id="profile-id-card"
                    name="idCard"
                    ref={idCardRef}
                    value={idCardInput}
                    onChange={(event) => handleIdCardChange(event.target.value)}
                    maxLength={18}
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    inputMode="text"
                    placeholder="请输入 18 位居民身份证号"
                    required={needsIdCard}
                    disabled={disabled}
                    aria-invalid={Boolean(idCardError)}
                    aria-describedby={[idCardError ? 'profile-id-card-error' : '', 'profile-id-card-hint'].filter(Boolean).join(' ') || undefined}
                  />
                  {idCardError && <FieldError id="profile-id-card-error">{idCardError}</FieldError>}
                  <p className="hint-text" id="profile-id-card-hint">
                    {details.hasIdCard
                      ? `当前已登记：${details.idCardMasked}。输入新号码并保存后将替换原号码。`
                      : '保存后仅返回脱敏结果，页面不会再次展示完整号码。'}
                  </p>
                  {details.hasIdCard && (
                    <div className="profile-idcard-actions">
                      <button type="button" className="btn sm" onClick={cancelEditIdCard} disabled={disabled}>
                        取消更换
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </section>

          <section className="form-panel profile-section">
            <h2><span className="step">3</span> 联系方式与地址</h2>
            <div className="form-grid profile-form-grid">
              <div className="field-block">
                <label htmlFor="profile-phone">手机号<span className="required">*</span></label>
                <input
                  id="profile-phone"
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  value={form.phone}
                  onChange={(event) => updateField('phone', event.target.value.replace(/\D/g, '').slice(0, 11))}
                  maxLength={11}
                  autoComplete="tel"
                  placeholder="请输入 11 位手机号"
                  required
                  disabled={disabled}
                  aria-invalid={Boolean(errors.phone)}
                  aria-describedby={errors.phone ? 'profile-phone-error' : undefined}
                />
                <FieldError id="profile-phone-error">{errors.phone}</FieldError>
              </div>

              <div className="field-block full">
                <label htmlFor="profile-address">地址</label>
                <input
                  id="profile-address"
                  name="address"
                  value={form.address}
                  onChange={(event) => updateField('address', event.target.value)}
                  maxLength={PROFILE_LIMITS.address}
                  autoComplete="street-address"
                  placeholder="例如：浙江省杭州市西湖区 xx 路 xx 号"
                  disabled={disabled}
                  aria-invalid={Boolean(errors.address)}
                  aria-describedby={errors.address ? 'profile-address-error' : undefined}
                />
                <FieldError id="profile-address-error">{errors.address}</FieldError>
              </div>
            </div>
          </section>

          <section className="form-panel profile-section">
            <h2><span className="step">4</span> 紧急联系人</h2>
            <div className="form-grid profile-form-grid">
              <div className="field-block">
                <label htmlFor="profile-emergency-name">紧急联系人姓名<span className="required">*</span></label>
                <input
                  id="profile-emergency-name"
                  name="emergencyContactName"
                  value={form.emergencyContactName}
                  onChange={(event) => updateField('emergencyContactName', event.target.value)}
                  maxLength={PROFILE_LIMITS.emergencyContactName}
                  autoComplete="off"
                  placeholder="请填写紧急联系人姓名"
                  required
                  disabled={disabled}
                  aria-invalid={Boolean(errors.emergencyContactName)}
                  aria-describedby={errors.emergencyContactName ? 'profile-emergency-name-error' : undefined}
                />
                <FieldError id="profile-emergency-name-error">{errors.emergencyContactName}</FieldError>
              </div>

              <div className="field-block">
                <label htmlFor="profile-emergency-phone">紧急联系人手机号<span className="required">*</span></label>
                <input
                  id="profile-emergency-phone"
                  name="emergencyContactPhone"
                  type="tel"
                  inputMode="tel"
                  value={form.emergencyContactPhone}
                  onChange={(event) => updateField('emergencyContactPhone', event.target.value.replace(/\D/g, '').slice(0, 11))}
                  maxLength={11}
                  autoComplete="off"
                  placeholder="请输入 11 位手机号"
                  required
                  disabled={disabled}
                  aria-invalid={Boolean(errors.emergencyContactPhone)}
                  aria-describedby={errors.emergencyContactPhone ? 'profile-emergency-phone-error' : undefined}
                />
                <FieldError id="profile-emergency-phone-error">{errors.emergencyContactPhone}</FieldError>
              </div>
            </div>
          </section>

          {error && (
            <div className="success-banner error" role="alert">
              <IconAlert size={16} />
              <span>{error}</span>
            </div>
          )}
          {message && (
            <div className="success-banner" role="status">
              <IconCheck size={16} />
              <span>{message}</span>
            </div>
          )}

          <div className="profile-actions">
            <button type="submit" className="btn primary" disabled={disabled}>
              <IconSave size={14} /> {saving ? '保存中…' : '保存个人信息'}
            </button>
            <button type="button" className="btn" onClick={resetForm} disabled={disabled || !dirty}>
              重置修改
            </button>
            <span className={`profile-save-note${dirty ? ' dirty' : ''}`} role="status">
              {saving ? '正在保存，请稍候…' : dirty ? '有未保存的修改' : '所有修改已保存'}
            </span>
          </div>
        </form>

        <aside className="profile-side">
          <section className="panel profile-summary">
            <button
              type="button"
              className="profile-summary-avatar profile-summary-avatar-btn"
              onClick={openAvatarEdit}
              aria-label={form.avatar ? '更换头像' : '上传头像'}
            >
              {renderAvatar('profile-summary-avatar-img')}
              <span className="profile-avatar-edit-badge profile-avatar-edit-badge-lg" aria-hidden="true"><IconEdit size={14} /></span>
            </button>
            <h2>{form.nickname || username}</h2>
            <p>登录账号：{username}</p>
            <div className="profile-summary-badges">
              {details.hasIdCard
                ? <span className="badge trail"><IconCheck size={11} /> 已登记身份证</span>
                : <span className="badge special-race"><IconInfo size={11} /> 待完善身份证</span>}
            </div>
          </section>

          <section className="panel profile-privacy">
            <h3><IconShield size={14} /> 隐私与安全</h3>
            <ul>
              <li>身份证号等敏感信息只保存在服务器，页面只显示脱敏号码。</li>
              <li>浏览器本地只保存昵称和头像，不保存身份证号、手机号和地址。</li>
              <li>紧急联系人信息仅用于赛事安全联络，请提前告知联系人。</li>
            </ul>
          </section>

          <section className="panel profile-migration">
            <h3><IconInfo size={14} /> 本地数据迁移</h3>
            <p>查看当前浏览器是否有需要迁移的本地旧记录，先下载备份，再按差异预览迁移到账号。</p>
            <Link className="btn sm" to="/#data-migration">本地数据迁移</Link>
          </section>
        </aside>
      </div>

      {avatarEditOpen && createPortal(
        <div
          className="login-overlay avatar-edit-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeAvatarEdit()
          }}
        >
          <div
            className="login-dialog avatar-edit-dialog profile-dialog"
            ref={avatarDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="avatar-edit-title"
          >
            <button
              type="button"
              className="login-close"
              ref={avatarDialogCloseRef}
              onClick={closeAvatarEdit}
              aria-label="关闭头像编辑窗口"
            >
              <IconX size={16} />
            </button>
            <div className="login-head avatar-edit-head">
              <h2 id="avatar-edit-title">更换头像</h2>
              <p>{crop ? '拖动或用方向键调整位置，滚轮或滑块缩放旋转。' : '支持 PNG、JPG、WebP、GIF，最大 1024 KB。'}</p>
            </div>

            {!crop && (
              <div className="avatar-edit-current">
                {renderAvatar('avatar-edit-preview')}
                <div className="profile-avatar-actions">
                  <input
                    ref={fileRef}
                    id="profile-avatar-input"
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handleAvatarChange}
                    disabled={disabled}
                    className="visually-hidden"
                    aria-describedby={avatarError ? 'avatar-error' : undefined}
                  />
                  <label htmlFor="profile-avatar-input" className="btn sm primary profile-upload-label">
                    {avatarBusy ? '处理中…' : (form.avatar ? '更换头像' : '上传头像')}
                  </label>
                  {form.avatar && (
                    <button type="button" className="btn sm danger" onClick={removeAvatar} disabled={disabled}>
                      移除头像
                    </button>
                  )}
                </div>
                {form.avatar && (
                  <span className="profile-avatar-current">头像上传后立即生效，移除随资料保存</span>
                )}
                {avatarError && <p id="avatar-error" className="field-error profile-avatar-error" role="alert">{avatarError}</p>}
              </div>
            )}

            {crop && (
              <div className="profile-crop-panel avatar-edit-crop-panel">
                <p id="avatar-crop-keyboard-help" className="profile-crop-help">
                  方向键微调位置，按住 Shift 加速；也可拖动图片、滚轮或滑块缩放旋转。
                </p>
                <div
                  className="profile-crop-stage"
                  role="application"
                  tabIndex={0}
                  aria-label="调整头像裁剪位置"
                  aria-describedby="avatar-crop-keyboard-help"
                  aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown"
                  onKeyDown={nudgeCrop}
                  onPointerDown={pointerDown}
                  onPointerMove={pointerMove}
                  onPointerUp={pointerUp}
                  onPointerCancel={pointerUp}
                  onWheel={wheelZoom}
                >
                  <img
                    src={crop.dataUrl}
                    alt="拖动调整头像"
                    draggable="false"
                    style={avatarCropPreviewStyle(crop.image, transform)}
                  />
                  <span className="profile-crop-ring" aria-hidden="true" />
                </div>
                <div className="profile-crop-actions">
                  <label className="profile-crop-slider">
                    缩放
                    <input
                      type="range"
                      min="0.5"
                      max="4"
                      step="0.05"
                      value={transform.scale}
                      onChange={(event) => updateTransform({ scale: Number(event.target.value) })}
                      aria-label="缩放头像"
                      aria-valuetext={`${Math.round(transform.scale * 100)}%`}
                    />
                    <span aria-hidden="true">{Math.round(transform.scale * 100)}%</span>
                  </label>
                  <label className="profile-crop-slider">
                    旋转
                    <input
                      type="range"
                      min="-180"
                      max="180"
                      step="1"
                      value={transform.rotation}
                      onChange={(event) => updateTransform({ rotation: Number(event.target.value) })}
                      aria-label="旋转头像"
                      aria-valuetext={`${transform.rotation} 度`}
                    />
                    <span aria-hidden="true">{transform.rotation}°</span>
                  </label>
                  <div className="profile-avatar-actions">
                    <button type="button" className="btn sm primary" onClick={confirmCrop} disabled={disabled || !crop.blob || crop.renderedTransform !== transform}>
                      确认裁剪并上传
                    </button>
                    <button type="button" className="btn sm" onClick={resetCrop} disabled={disabled}>重置</button>
                    <button type="button" className="btn sm" onClick={cancelCrop} disabled={disabled}>取消</button>
                  </div>
                </div>
                {avatarError && <p id="avatar-error" className="field-error profile-avatar-error" role="alert">{avatarError}</p>}
                {crop.previewUrl && (
                  <div className="profile-crop-preview"><img src={crop.previewUrl} alt="圆形裁剪预览" /></div>
                )}
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}
      <ConfirmDialog
        open={Boolean(leaveDialog)}
        id="profile-leave-confirm"
        title="离开当前页面？"
        description="当前有未保存的修改，离开后这些修改将丢失。"
        confirmLabel="放弃修改并离开"
        cancelLabel="继续编辑"
        danger
        onCancel={cancelLeave}
        onConfirm={confirmLeave}
      />
    </div>
  )
}
