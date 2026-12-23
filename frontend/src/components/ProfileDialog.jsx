import { useEffect, useRef, useState } from 'react'
import { IconShield, IconX } from './Icons'
import { useApp } from '../context/AppContext'
import { avatarInitial, avatarSrc, readCroppedAvatarFile, uploadAvatarFile, validateNickname } from '../data/profile'

/** 个人信息维护（昵称 + 头像）：头像上传 S3，昵称与对象 key 保存在服务端并按账号隔离。 */
export default function ProfileDialog() {
  const { profileOpen, closeProfile, session, profile, updateProfile } = useApp()
  const [nickname, setNickname] = useState('')
  const [avatar, setAvatar] = useState('')
  const [avatarKey, setAvatarKey] = useState('')
  const [pendingCrop, setPendingCrop] = useState(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const nameRef = useRef(null)
  const fileRef = useRef(null)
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
    setPendingCrop(null)
    setError('')
    setMessage('')
    setBusy(false)
    const timer = window.setTimeout(() => nameRef.current?.focus(), 0)
    return () => window.clearTimeout(timer)
  }, [openedFor])

  if (!profileOpen || !username) return null

  async function handleAvatarChange(event) {
    const file = event.target.files?.[0]
    if (!file) return
    setError('')
    setMessage('')
    setBusy(true)
    try {
      const cropped = await readCroppedAvatarFile(file)
      setPendingCrop({ ...cropped, previewUrl: cropped.dataUrl })
      setAvatar(cropped.dataUrl)
      setMessage('')
    } catch (err) {
      setAvatar(avatarSrc(profile.avatar))
      setAvatarKey(profile.avatarKey || '')
      setError(err.message || '读取头像失败。')
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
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
    if (pendingCrop) {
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
    if (!pendingCrop || busy) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const croppedFile = new File([pendingCrop.blob], 'avatar.png', { type: 'image/png' })
      const uploaded = await uploadAvatarFile(croppedFile)
      setAvatar(uploaded.avatar)
      setAvatarKey(uploaded.key)
      URL.revokeObjectURL(pendingCrop.previewUrl)
      setPendingCrop(null)
      setMessage('圆形头像已上传，请点击「保存资料」生效。')
    } catch (err) {
      setError(err.message || '头像上传失败，请重试。')
    } finally {
      setBusy(false)
    }
  }

  function cancelCrop() {
    if (pendingCrop) URL.revokeObjectURL(pendingCrop.previewUrl)
    setPendingCrop(null)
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
                {busy ? '读取中…' : (pendingCrop ? '重新选择' : (avatar ? '更换头像' : '上传头像'))}
              </label>
              {avatar && (
                <button type="button" className="btn sm danger" onClick={() => { setAvatar(''); setAvatarKey(''); setError(''); setMessage('') }}>
                  移除头像
                </button>
              )}
            </div>
          </div>
          {pendingCrop && (
            <div className="profile-crop-panel">
              <div className="profile-crop-preview"><img src={pendingCrop.previewUrl} alt="圆形裁剪预览" /></div>
              <div className="profile-crop-actions">
                <p className="hint-text">已居中裁剪为透明背景圆形 PNG，确认后上传 S3。</p>
                <div className="profile-avatar-actions">
                  <button type="button" className="btn sm primary" onClick={confirmCrop} disabled={busy}>确认裁剪并上传</button>
                  <button type="button" className="btn sm" onClick={cancelCrop} disabled={busy}>取消</button>
                </div>
              </div>
            </div>
          )}
          <p className="hint-text">支持 PNG、JPG、WebP、GIF，最大 1024 KB；选择图片后居中裁剪为圆形 PNG 并上传，未设置时显示默认头像。</p>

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
