import { useEffect, useRef, useState } from 'react'
import { IconX } from './Icons'
import { useApp } from '../context/AppContext'
import {
  AVATAR_CROP_SIZE,
  avatarInitial,
  avatarSrc,
  cropAvatarToCircle,
  MAX_AVATAR_BYTES,
  readAvatarSource,
  uploadAvatarFile,
  validateNickname,
} from '../data/profile'

const INITIAL_CROP = { scale: 1, offsetX: 0, offsetY: 0, rotation: 0 }

/** 个人信息维护（昵称 + 头像）：头像手工裁剪为圆形透明 PNG 后上传 S3，资料仅保存相对对象 key。 */
export default function ProfileDialog() {
  const { profileOpen, closeProfile, session, profile, updateProfile } = useApp()
  const [nickname, setNickname] = useState('')
  const [avatar, setAvatar] = useState('')
  const [avatarKey, setAvatarKey] = useState('')
  const [crop, setCrop] = useState(null)
  const [transform, setTransform] = useState(INITIAL_CROP)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const nameRef = useRef(null)
  const fileRef = useRef(null)
  const dragRef = useRef(null)
  const username = session.username || ''

  useEffect(() => {
    if (!profileOpen || !username) return undefined
    const onKeyDown = (event) => {
      if (event.key === 'Escape') closeProfile()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [profileOpen, username, closeProfile])

  // 打开弹窗时重置草稿；保存后不因 profile 更新覆盖提示与草稿。
  const openedFor = `${profileOpen}:${username}`
  useEffect(() => {
    if (!profileOpen || !username) return undefined
    setNickname(profile.nickname || username)
    setAvatar(profile.avatar || '')
    setAvatarKey(profile.avatarKey || '')
    setCrop(null)
    setTransform(INITIAL_CROP)
    setError('')
    setMessage('')
    setBusy(false)
    const timer = window.setTimeout(() => nameRef.current?.focus(), 0)
    return () => window.clearTimeout(timer)
  }, [openedFor])

  // 手工调整时刷新圆形预览。
  useEffect(() => {
    if (!crop?.image || crop.blob) return undefined
    let active = true
    cropAvatarToCircle(crop.image, AVATAR_CROP_SIZE, transform).then(
      (blob) => {
        if (!active) return
        if (blob.size > MAX_AVATAR_BYTES) {
          setError('头像图片不能超过 1024 KB，请缩小或旋转后重试。')
          return
        }
        if (crop.previewUrl) URL.revokeObjectURL(crop.previewUrl)
        setCrop((prev) => prev && prev.image === crop.image
          ? { ...prev, previewUrl: URL.createObjectURL(blob), blob }
          : prev)
      },
      (err) => { if (active) setError(err.message || '裁剪预览失败。') },
    )
    return () => { active = false }
  }, [crop?.image, transform])

  // 释放预览对象 URL，避免频繁调整造成内存泄漏。
  useEffect(() => () => {
    if (crop?.previewUrl) URL.revokeObjectURL(crop.previewUrl)
  }, [crop?.previewUrl])

  if (!profileOpen || !username) return null

  async function handleAvatarChange(event) {
    const file = event.target.files?.[0]
    if (!file) return
    setError('')
    setMessage('')
    setBusy(true)
    try {
      const source = await readAvatarSource(file)
      setTransform(INITIAL_CROP)
      setCrop(source)
    } catch (err) {
      setError(err.message || '读取头像失败。')
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  function updateTransform(next) {
    setTransform((prev) => ({ ...prev, ...next }))
    setError('')
    setMessage('')
  }

  function pointerDown(event) {
    if (!crop) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    dragRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
  }

  function pointerMove(event) {
    const drag = dragRef.current
    if (!drag || drag.id !== event.pointerId) return
    const dx = event.clientX - drag.x
    const dy = event.clientY - drag.y
    dragRef.current = { ...drag, x: event.clientX, y: event.clientY }
    setTransform((prev) => ({ ...prev, offsetX: prev.offsetX + dx, offsetY: prev.offsetY + dy }))
    setError('')
    setMessage('')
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

  function resetCrop() {
    setTransform(INITIAL_CROP)
    setError('')
    setMessage('')
  }

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const invalid = validateNickname(nickname)
    if (invalid) {
      setError(invalid)
      setMessage('')
      return
    }
    if (crop) {
      setError('请先确认或取消圆形裁剪。')
      setMessage('')
      return
    }
    setError('')
    setBusy(true)
    try {
      await updateProfile({ nickname: nickname.trim(), avatar, avatarKey })
      setMessage('已保存到账号资料。')
    } catch (err) {
      setMessage('')
      setError(err.message || '保存失败，请重试。')
    } finally {
      setBusy(false)
    }
  }

  async function confirmCrop() {
    if (!crop?.blob || busy) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      if (crop.blob.size > MAX_AVATAR_BYTES) throw new Error('头像图片不能超过 1024 KB。')
      const croppedFile = new File([crop.blob], 'avatar.png', { type: 'image/png' })
      const uploaded = await uploadAvatarFile(croppedFile)
      setAvatar(uploaded.avatar)
      setAvatarKey(uploaded.key)
      setCrop(null)
      setTransform(INITIAL_CROP)
      setMessage('圆形头像已上传，请点击「保存资料」生效。')
    } catch (err) {
      setError(err.message || '头像上传失败，请重试。')
    } finally {
      setBusy(false)
    }
  }

  function cancelCrop() {
    setCrop(null)
    setTransform(INITIAL_CROP)
    setAvatar(avatarSrc(profile.avatar))
    setAvatarKey(profile.avatarKey || '')
    setError('')
    setMessage('')
  }

  return (
    <div
      className="login-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeProfile()
      }}
    >
      <div className="login-dialog profile-dialog" role="dialog" aria-modal="true" aria-labelledby="profile-title">
        <button type="button" className="login-close" onClick={closeProfile} aria-label="关闭个人信息窗口">
          <IconX size={16} />
        </button>
        <div className="login-head">
          <h2 id="profile-title">个人信息维护</h2>
          <p>登录账号：{username}</p>
        </div>

        <form onSubmit={submit}>
          <div className="profile-avatar-row">
            {avatar
              ? <img className="account-avatar-img profile-avatar-preview" src={avatarSrc(avatar)} alt="当前头像" />
              : <span className="account-avatar-default profile-avatar-preview" aria-label="默认头像">{avatarInitial({ nickname }, username)}</span>}
            <div className="profile-avatar-actions">
              <input
                ref={fileRef}
                id="profile-avatar-input"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={handleAvatarChange}
                disabled={busy}
                className="visually-hidden"
              />
              <label htmlFor="profile-avatar-input" className="btn sm profile-upload-label">
                {busy ? '读取中…' : (crop ? '重新选择' : (avatar ? '更换头像' : '上传头像'))}
              </label>
              {avatar && !crop && (
                <button type="button" className="btn sm danger" onClick={() => { setAvatar(''); setAvatarKey(''); setError(''); setMessage('') }}>
                  移除头像
                </button>
              )}
            </div>
          </div>

          {crop && (
            <div className="profile-crop-panel">
              <div
                className="profile-crop-stage"
                role="application"
                aria-label="拖动图片调整圆形头像位置"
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
                  style={{
                    transform: `translate(${transform.offsetX}px, ${transform.offsetY}px) rotate(${transform.rotation}deg) scale(${transform.scale})`,
                  }}
                />
                <span className="profile-crop-ring" aria-hidden="true" />
              </div>
              <div className="profile-crop-actions">
                <p className="hint-text">拖动图片选择区域，滚轮或滑块缩放，旋转后仍保存为透明背景圆形 PNG。</p>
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
                  />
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
                  />
                  <span>{transform.rotation}°</span>
                </label>
                <div className="profile-avatar-actions">
                  <button type="button" className="btn sm primary" onClick={confirmCrop} disabled={busy || !crop.blob}>
                    确认裁剪并上传
                  </button>
                  <button type="button" className="btn sm" onClick={resetCrop} disabled={busy}>重置</button>
                  <button type="button" className="btn sm" onClick={cancelCrop} disabled={busy}>取消</button>
                </div>
              </div>
              {crop.previewUrl && (
                <div className="profile-crop-preview"><img src={crop.previewUrl} alt="圆形裁剪预览" /></div>
              )}
            </div>
          )}
          <p className="hint-text">支持 PNG、JPG、WebP、GIF，最大 1024 KB；选择图片后可自由拖动、缩放与旋转，确认后裁剪为圆形 PNG 并上传，未设置时显示默认头像。</p>

          <div className="field-block">
            <label htmlFor="profile-nickname">昵称</label>
            <input
              id="profile-nickname"
              ref={nameRef}
              value={nickname}
              onChange={(event) => { setNickname(event.target.value); setError(''); setMessage('') }}
              maxLength={32}
              required
              disabled={busy}
            />
          </div>
          {error && <p className="field-error" role="alert">{error}</p>}
          {message && <p className="profile-message" role="status">{message}</p>}
          <p className="login-note">昵称和头像保存在服务端并随登录账号同步；旧版浏览器头像会自动沿用并显示。</p>
          <button type="submit" className="btn primary login-submit" disabled={busy}>保存资料</button>
        </form>
      </div>
    </div>
  )
}
