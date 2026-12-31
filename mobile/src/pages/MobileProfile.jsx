import { useEffect, useRef, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { request, requestMultipart } from '../api'
import { useMobileAuth } from '../auth'
import { useDocumentTitle } from '../useDocumentTitle'
import {
  ALLOWED_IMAGE_TYPES,
  GENDER_OPTIONS,
  MAX_AVATAR_BYTES,
  PROFILE_LIMITS,
  avatarInitial,
  avatarKeyValue,
  avatarSrc,
  emptyProfileDetails,
  normalizeProfileDetails,
  validatePersonalInfo,
} from '../../../shared/profile.js'

// 后端 POST /api/v1/profile/avatar 的 multipart 字段名为 avatar（见 backend/server.mjs multipartAvatar）。
const AVATAR_FIELD = 'avatar'

const FIELD_ORDER = [
  'nickname', 'realName', 'gender', 'age', 'height',
  'itraId', 'itraIndex', 'itraPerformanceScore', 'idCard',
  'phone', 'address', 'emergencyContactName', 'emergencyContactPhone',
]

const FIELD_IDS = {
  nickname: 'm-profile-nickname',
  realName: 'm-profile-real-name',
  gender: 'm-profile-gender',
  age: 'm-profile-age',
  height: 'm-profile-height',
  itraId: 'm-profile-itra-id',
  itraIndex: 'm-profile-itra-index',
  itraPerformanceScore: 'm-profile-itra-score',
  idCard: 'm-profile-id-card',
  phone: 'm-profile-phone',
  address: 'm-profile-address',
  emergencyContactName: 'm-profile-emergency-name',
  emergencyContactPhone: 'm-profile-emergency-phone',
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

// 与 PC frontend/src/data/profile.js saveProfileDetails 相同的提交口径。
function buildProfilePayload(form, idCardInput, needsIdCard) {
  const payload = {
    nickname: form.nickname,
    avatar: avatarKeyValue(form.avatarKey !== undefined ? form.avatarKey : (form.avatar || '')),
    realName: form.realName ?? '',
    phone: form.phone ?? '',
    gender: form.gender ?? '',
    age: form.age === '' || form.age === null || form.age === undefined ? null : Number(form.age),
    height: form.height === '' || form.height === null || form.height === undefined ? null : Number(form.height),
    address: form.address ?? '',
    emergencyContactName: form.emergencyContactName ?? '',
    emergencyContactPhone: form.emergencyContactPhone ?? '',
    itraId: form.itraId ? String(form.itraId).trim() : '',
    itraIndex: form.itraIndex === '' || form.itraIndex === null || form.itraIndex === undefined ? null : Number(form.itraIndex),
    itraPerformanceScore: form.itraPerformanceScore === '' || form.itraPerformanceScore === null || form.itraPerformanceScore === undefined
      ? null
      : Number(form.itraPerformanceScore),
  }
  const idCard = needsIdCard ? String(idCardInput || '').trim().toUpperCase() : ''
  if (idCard) payload.idCard = idCard
  return payload
}

function FieldError({ id, children }) {
  if (!children) return null
  return <p className="mobile-field-error" id={id} role="alert">{children}</p>
}

function ProfileField({ id, label, error, hint, children }) {
  return (
    <div className="mobile-field">
      <label htmlFor={id}>{label}</label>
      {children}
      <FieldError id={`${id}-error`}>{error}</FieldError>
      {hint && <p className="mobile-profile-hint">{hint}</p>}
    </div>
  )
}

export default function MobileProfile() {
  const { session, isLoggedIn } = useMobileAuth()
  const username = session.username || ''
  useDocumentTitle('个人资料')

  const [loading, setLoading] = useState(true)
  const [loadKey, setLoadKey] = useState(0)
  const [loadError, setLoadError] = useState('')
  const [details, setDetails] = useState(() => emptyProfileDetails(username))
  const [form, setForm] = useState(() => formFromProfile(emptyProfileDetails(username), username))
  const [initialSnapshot, setInitialSnapshot] = useState(() =>
    JSON.stringify(formFromProfile(emptyProfileDetails(username), username)),
  )
  const [idCardInput, setIdCardInput] = useState('')
  const [editingIdCard, setEditingIdCard] = useState(false)
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [avatarError, setAvatarError] = useState('')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const fileRef = useRef(null)
  const idCardRef = useRef(null)

  const disabled = saving || avatarBusy
  const dirty = !loading && !loadError && (
    JSON.stringify(form) !== initialSnapshot ||
    Boolean(idCardInput) ||
    editingIdCard
  )

  useEffect(() => {
    if (session.loading) return undefined
    if (!isLoggedIn || !username) {
      setLoading(false)
      return undefined
    }
    let active = true
    setLoading(true)
    setLoadError('')
    request('profile').then(
      (remote) => {
        if (!active) return
        const normalized = normalizeProfileDetails(remote, username)
        const nextForm = formFromProfile(normalized, username)
        setDetails(normalized)
        setForm(nextForm)
        setInitialSnapshot(JSON.stringify(nextForm))
        setIdCardInput('')
        setEditingIdCard(false)
        setErrors({})
        setError('')
        setMessage('')
        setAvatarError('')
        setLoading(false)
      },
      (err) => {
        if (!active) return
        setLoadError(err?.message || '加载个人信息失败。')
        setLoading(false)
      },
    )
    return () => { active = false }
  }, [session.loading, isLoggedIn, username, loadKey])

  useEffect(() => {
    if (editingIdCard) idCardRef.current?.focus()
  }, [editingIdCard])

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
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setAvatarError('请选择 PNG、JPG、WebP 或 GIF 图片。')
      if (fileRef.current) fileRef.current.value = ''
      return
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setAvatarError('头像图片不能超过 1024 KB。')
      if (fileRef.current) fileRef.current.value = ''
      return
    }
    setAvatarBusy(true)
    try {
      const data = await requestMultipart('profile/avatar', {
        method: 'POST',
        file,
        field: AVATAR_FIELD,
      })
      const avatar = avatarSrc(data?.avatarUrl)
      const avatarKey = avatarKeyValue(data?.avatar)
      if (!avatar && !avatarKey) throw Error('头像上传失败，请重试。')
      setDetails((prev) => ({ ...prev, avatar, avatarKey }))
      setForm((prev) => ({ ...prev, avatar, avatarKey }))
      setInitialSnapshot((prev) => {
        try {
          const parsed = JSON.parse(prev)
          if (!parsed || typeof parsed !== 'object') return prev
          return JSON.stringify({ ...parsed, avatar, avatarKey })
        } catch {
          return prev
        }
      })
      setMessage('头像已更新。')
    } catch (err) {
      setAvatarError(err?.message || '头像上传失败，请重试。')
    } finally {
      setAvatarBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  function removeAvatar() {
    setForm((prev) => ({ ...prev, avatar: '', avatarKey: '' }))
    setAvatarError('')
    clearFeedback()
  }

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
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors)
      setError('请检查标记的表单项。')
      const firstField = FIELD_ORDER.find((field) => nextErrors[field])
      window.requestAnimationFrame(() => document.getElementById(FIELD_IDS[firstField])?.focus())
      return
    }
    setErrors({})
    setSaving(true)
    try {
      const saved = await request('profile', {
        method: 'PUT',
        data: buildProfilePayload(form, idCardInput, needsIdCard),
      })
      const normalized = normalizeProfileDetails(saved, username)
      const nextForm = formFromProfile(normalized, username)
      setDetails(normalized)
      setForm(nextForm)
      setInitialSnapshot(JSON.stringify(nextForm))
      setIdCardInput('')
      setEditingIdCard(false)
      setMessage('个人信息已保存。')
    } catch (err) {
      setError(err?.message || '保存失败，请重试。')
    } finally {
      setSaving(false)
    }
  }

  if (session.loading) {
    return (
      <section className="mobile-empty-state" role="status">
        <h1 className="mobile-sr-only">个人资料</h1>
        正在检查登录状态…
      </section>
    )
  }

  if (!isLoggedIn) return <Navigate to="/login" replace />

  if (loading) {
    return (
      <section className="mobile-empty-state" role="status">
        <h1 className="mobile-sr-only">个人资料</h1>
        正在加载个人资料…
      </section>
    )
  }

  if (loadError) {
    return (
      <section className="mobile-empty-state" role="alert">
        <h1>个人资料加载失败</h1>
        <p>{loadError}</p>
        <button type="button" className="mobile-retry-btn" onClick={() => setLoadKey((value) => value + 1)}>
          重新加载
        </button>
      </section>
    )
  }

  const needsIdCard = !details.hasIdCard || editingIdCard
  const idCardDescribedBy = [errors.idCard ? 'm-profile-id-card-error' : '', 'm-profile-id-card-hint']
    .filter(Boolean)
    .join(' ')

  return (
    <div className="mobile-profile-page">
      <section className="mobile-profile-head">
        <p className="mobile-profile-eyebrow">个人中心</p>
        <h1>个人资料</h1>
        <p className="mobile-profile-sub">登录账号：{username}</p>
      </section>

      <form className="mobile-profile-form" onSubmit={submit} noValidate>
        <section className="mobile-profile-card" aria-labelledby="m-profile-basic-title">
          <h2 id="m-profile-basic-title">基本资料</h2>

          <div className="mobile-profile-avatar-row">
            {form.avatar ? (
              <img className="mobile-profile-avatar" src={avatarSrc(form.avatar)} alt="当前头像" />
            ) : (
              <span className="mobile-profile-avatar mobile-profile-avatar-default" aria-label="默认头像">
                {avatarInitial({ nickname: form.nickname }, username)}
              </span>
            )}
            <div className="mobile-profile-avatar-meta">
              <div className="mobile-profile-avatar-actions">
                <input
                  ref={fileRef}
                  id="m-profile-avatar-input"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleAvatarChange}
                  disabled={disabled}
                  className="mobile-sr-only"
                  aria-describedby={avatarError ? 'm-profile-avatar-error' : 'm-profile-avatar-hint'}
                />
                <label htmlFor="m-profile-avatar-input" className="mobile-btn">
                  {avatarBusy ? '上传中…' : form.avatar ? '更换头像' : '上传头像'}
                </label>
                {form.avatar && (
                  <button type="button" className="mobile-btn is-danger" onClick={removeAvatar} disabled={disabled}>
                    移除头像
                  </button>
                )}
              </div>
              <p className="mobile-profile-hint" id="m-profile-avatar-hint">
                支持 PNG、JPG、WebP、GIF，最大 1024 KB；头像上传后立即生效，移除随资料保存。
              </p>
            </div>
          </div>
          {avatarError && <p id="m-profile-avatar-error" className="mobile-auth-error" role="alert">{avatarError}</p>}

          <ProfileField id="m-profile-nickname" label="昵称 *" error={errors.nickname}>
            <input
              id="m-profile-nickname"
              value={form.nickname}
              onChange={(event) => updateField('nickname', event.target.value)}
              maxLength={PROFILE_LIMITS.nickname}
              autoComplete="nickname"
              required
              disabled={disabled}
              aria-invalid={Boolean(errors.nickname)}
              aria-describedby={errors.nickname ? 'm-profile-nickname-error' : undefined}
            />
          </ProfileField>

          <ProfileField id="m-profile-real-name" label="姓名 *" error={errors.realName}>
            <input
              id="m-profile-real-name"
              value={form.realName}
              onChange={(event) => updateField('realName', event.target.value)}
              maxLength={PROFILE_LIMITS.realName}
              autoComplete="name"
              placeholder="请填写真实姓名"
              required
              disabled={disabled}
              aria-invalid={Boolean(errors.realName)}
              aria-describedby={errors.realName ? 'm-profile-real-name-error' : undefined}
            />
          </ProfileField>

          <div className="mobile-field">
            <span className="mobile-field-label" id="m-profile-gender-label">性别 *</span>
            <div
              className="mobile-gender-group"
              role="radiogroup"
              aria-labelledby="m-profile-gender-label"
              aria-invalid={Boolean(errors.gender)}
              aria-describedby={errors.gender ? 'm-profile-gender-error' : undefined}
            >
              {GENDER_OPTIONS.map((option, index) => (
                <label
                  key={option.value}
                  className={`mobile-gender-option${form.gender === option.value ? ' is-on' : ''}`}
                >
                  <input
                    id={index === 0 ? 'm-profile-gender' : `m-profile-gender-${option.value}`}
                    type="radio"
                    name="gender"
                    value={option.value}
                    checked={form.gender === option.value}
                    onChange={(event) => updateField('gender', event.target.value)}
                    disabled={disabled}
                  />
                  <span>{option.label}</span>
                </label>
              ))}
            </div>
            <FieldError id="m-profile-gender-error">{errors.gender}</FieldError>
          </div>

          <ProfileField id="m-profile-age" label="年龄（岁）*" error={errors.age}>
            <input
              id="m-profile-age"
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
              aria-describedby={errors.age ? 'm-profile-age-error' : undefined}
            />
          </ProfileField>

          <ProfileField id="m-profile-height" label="身高（cm）*" error={errors.height}>
            <input
              id="m-profile-height"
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
              aria-describedby={errors.height ? 'm-profile-height-error' : undefined}
            />
          </ProfileField>

          <ProfileField id="m-profile-itra-id" label="ITRA 编号" error={errors.itraId}>
            <input
              id="m-profile-itra-id"
              value={form.itraId}
              onChange={(event) => updateField('itraId', event.target.value)}
              maxLength={PROFILE_LIMITS.itraId}
              autoCapitalize="off"
              spellCheck={false}
              placeholder="字母、数字或连字符，最多 50 位"
              disabled={disabled}
              aria-invalid={Boolean(errors.itraId)}
              aria-describedby={errors.itraId ? 'm-profile-itra-id-error' : undefined}
            />
          </ProfileField>

          <ProfileField id="m-profile-itra-index" label="ITRA 分数" error={errors.itraIndex}>
            <input
              id="m-profile-itra-index"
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
              aria-describedby={errors.itraIndex ? 'm-profile-itra-index-error' : undefined}
            />
          </ProfileField>

          <ProfileField id="m-profile-itra-score" label="ITRA 历史最高表现分" error={errors.itraPerformanceScore}>
            <input
              id="m-profile-itra-score"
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
              aria-describedby={errors.itraPerformanceScore ? 'm-profile-itra-score-error' : undefined}
            />
          </ProfileField>
        </section>

        <section className="mobile-profile-card" aria-labelledby="m-profile-id-title">
          <h2 id="m-profile-id-title">身份证件</h2>
          {details.hasIdCard && !editingIdCard ? (
            <div className="mobile-field">
              <span className="mobile-field-label" id="m-profile-id-card-label">身份证号 *</span>
              <div className="mobile-profile-idcard" aria-labelledby="m-profile-id-card-label">
                <span className="mobile-profile-idcard-masked">{details.idCardMasked || '已填写'}</span>
                <button type="button" className="mobile-btn" onClick={startEditIdCard} disabled={disabled}>
                  更换身份证号
                </button>
              </div>
            </div>
          ) : (
            <div className="mobile-field">
              <label htmlFor="m-profile-id-card">身份证号 *</label>
              <input
                id="m-profile-id-card"
                ref={idCardRef}
                value={idCardInput}
                onChange={(event) => handleIdCardChange(event.target.value)}
                maxLength={18}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="请输入 18 位居民身份证号"
                required={needsIdCard}
                disabled={disabled}
                aria-invalid={Boolean(errors.idCard)}
                aria-describedby={idCardDescribedBy}
              />
              <FieldError id="m-profile-id-card-error">{errors.idCard}</FieldError>
              <p className="mobile-profile-hint" id="m-profile-id-card-hint">
                {details.hasIdCard
                  ? `当前已登记：${details.idCardMasked}。输入新号码并保存后将替换原号码。`
                  : '保存后仅返回脱敏结果，页面不会再次展示完整号码。'}
              </p>
              {details.hasIdCard && (
                <button type="button" className="mobile-btn" onClick={cancelEditIdCard} disabled={disabled}>
                  取消更换
                </button>
              )}
            </div>
          )}
        </section>

        <section className="mobile-profile-card" aria-labelledby="m-profile-contact-title">
          <h2 id="m-profile-contact-title">联系方式与地址</h2>
          <ProfileField id="m-profile-phone" label="手机号 *" error={errors.phone}>
            <input
              id="m-profile-phone"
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
              aria-describedby={errors.phone ? 'm-profile-phone-error' : undefined}
            />
          </ProfileField>
          <ProfileField id="m-profile-address" label="地址" error={errors.address}>
            <input
              id="m-profile-address"
              value={form.address}
              onChange={(event) => updateField('address', event.target.value)}
              maxLength={PROFILE_LIMITS.address}
              autoComplete="street-address"
              placeholder="例如：浙江省杭州市西湖区 xx 路 xx 号"
              disabled={disabled}
              aria-invalid={Boolean(errors.address)}
              aria-describedby={errors.address ? 'm-profile-address-error' : undefined}
            />
          </ProfileField>
        </section>

        <section className="mobile-profile-card" aria-labelledby="m-profile-emergency-title">
          <h2 id="m-profile-emergency-title">紧急联系人</h2>
          <ProfileField id="m-profile-emergency-name" label="紧急联系人姓名 *" error={errors.emergencyContactName}>
            <input
              id="m-profile-emergency-name"
              value={form.emergencyContactName}
              onChange={(event) => updateField('emergencyContactName', event.target.value)}
              maxLength={PROFILE_LIMITS.emergencyContactName}
              autoComplete="off"
              placeholder="请填写紧急联系人姓名"
              required
              disabled={disabled}
              aria-invalid={Boolean(errors.emergencyContactName)}
              aria-describedby={errors.emergencyContactName ? 'm-profile-emergency-name-error' : undefined}
            />
          </ProfileField>
          <ProfileField id="m-profile-emergency-phone" label="紧急联系人手机号 *" error={errors.emergencyContactPhone}>
            <input
              id="m-profile-emergency-phone"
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
              aria-describedby={errors.emergencyContactPhone ? 'm-profile-emergency-phone-error' : undefined}
            />
          </ProfileField>
        </section>

        {error && <p className="mobile-auth-error" role="alert">{error}</p>}
        {message && <p className="mobile-auth-success" role="status">{message}</p>}

        <div className="mobile-profile-actions">
          <button type="submit" className="mobile-auth-submit" disabled={disabled} aria-busy={saving}>
            {saving ? '保存中…' : '保存个人信息'}
          </button>
          <button type="button" className="mobile-btn" onClick={resetForm} disabled={disabled || !dirty}>
            重置修改
          </button>
        </div>
        <p className="mobile-profile-save-note" role="status">
          {saving ? '正在保存，请稍候…' : dirty ? '有未保存的修改' : '所有修改已保存'}
        </p>
      </form>
    </div>
  )
}
