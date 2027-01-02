import { useEffect, useRef, useState } from 'react'
import { request, requestMultipart } from '../api'
import { runPhotoBatch } from '../photoBatch'
import ProtectedImage from './ProtectedImage'
import MobileConfirmDialog from './MobileConfirmDialog'
import { IconX } from './Icons'
import {
  MAX_PHOTOS_PER_RACE,
  PHOTO_ACCEPT,
  PHOTOS_DELETE_ERROR,
  PHOTOS_LOAD_ERROR,
  PHOTOS_REFRESH_ERROR,
  PHOTOS_UPLOAD_ERROR,
  errorMessage,
  normalizePhotoList,
  photoDeletePath,
  photoListPath,
  photoUploadPath,
  summarizePhotoFailures,
} from '../raceDetail'

const PHOTO_INPUT_ID = 'mobile-race-photo-input'

// 赛事照片：列表（受保护文件）、批量上传（逐张提交，单场上限 20 张）、全屏大图查看与删除本人照片。
// Web 用同源 <img> 读取；原生由 ProtectedImage 经 CapacitorHttp 取 blob 转 data URL（真机待验证）。
export default function MobileRacePhotosPanel({ raceId }) {
  const [state, setState] = useState({ loading: true, photos: [], error: '' })
  const [uploading, setUploading] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [progress, setProgress] = useState(null)
  const [actionError, setActionError] = useState('')
  const [preview, setPreview] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)

  const busy = useRef(false)
  const panelRef = useRef(null)
  const dialogRef = useRef(null)
  const triggerRef = useRef(null)
  const restoreOnClose = useRef(false)
  const mounted = useRef(true)
  const navigatePhotoRef = useRef(null)
  const confirmOpenRef = useRef(false)
  const generation = useRef(0)

  const { loading, photos, error } = state
  const previewIndex = preview === null ? -1 : photos.findIndex((photo) => photo.id === preview)
  const previewPhoto = previewIndex >= 0 ? photos[previewIndex] : null
  const previewOpen = Boolean(previewPhoto)
  const full = photos.length >= MAX_PHOTOS_PER_RACE
  confirmOpenRef.current = Boolean(deleteTarget)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      generation.current += 1
    }
  }, [])

  function load() {
    const seq = ++generation.current
    setState((prev) => ({ ...prev, loading: true, error: '' }))
    return request(photoListPath(raceId)).then(
      (data) => {
        if (!mounted.current || seq !== generation.current) return
        setState({ loading: false, photos: normalizePhotoList(data), error: '' })
      },
      (err) => {
        if (!mounted.current || seq !== generation.current) return
        setState({ loading: false, photos: [], error: errorMessage(err, PHOTOS_LOAD_ERROR) })
      },
    )
  }

  useEffect(() => {
    setPreview(null)
    setDeleteTarget(null)
    setActionError('')
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raceId])

  function closePreview() {
    restoreOnClose.current = true
    setPreview(null)
  }

  useEffect(() => {
    const dialog = dialogRef.current
    if (!previewOpen || !dialog || typeof document === 'undefined') return undefined
    restoreOnClose.current = false
    dialog.querySelector('button:not(:disabled)')?.focus()
    const previousBodyOverflow = document.body.style.overflow
    const previousRootOverflow = document.documentElement ? document.documentElement.style.overflow : ''
    document.body.style.overflow = 'hidden'
    if (document.documentElement) document.documentElement.style.overflow = 'hidden'
    const onKey = (event) => {
      if (confirmOpenRef.current) return
      if (event.key === 'Escape') {
        event.preventDefault()
        closePreview()
      } else if (event.key === 'Tab') {
        const buttons = Array.from(dialog.querySelectorAll('button:not(:disabled)'))
        if (!buttons.length) return
        const index = buttons.indexOf(document.activeElement)
        if (index === -1 || (event.shiftKey && index === 0) || (!event.shiftKey && index === buttons.length - 1)) {
          event.preventDefault()
          buttons[event.shiftKey ? buttons.length - 1 : 0].focus()
        }
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault()
        navigatePhotoRef.current?.(event.key === 'ArrowLeft' ? -1 : 1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousBodyOverflow
      if (document.documentElement) document.documentElement.style.overflow = previousRootOverflow
      const active = document.activeElement
      if (restoreOnClose.current || active === document.body || dialog.contains(active)) {
        const trigger = triggerRef.current
        if (trigger?.isConnected && !trigger.disabled) trigger.focus()
        else panelRef.current?.focus()
      }
      restoreOnClose.current = false
    }
  }, [previewOpen])

  useEffect(() => {
    if (!loading && preview !== null && !photos.some((photo) => photo.id === preview)) {
      setPreview(null)
    }
  }, [loading, photos, preview])

  async function uploadBatch(files) {
    if (!files.length || busy.current || loading || error) return
    busy.current = true
    setUploading(true)
    setActionError('')
    try {
      const { succeeded, failures } = await runPhotoBatch(files, state.photos.length, {
        upload: (file) => requestMultipart(photoUploadPath(raceId), { file, field: 'photo' }),
        onProgress: setProgress,
      })
      if (succeeded) {
        try {
          const data = await request(photoListPath(raceId))
          if (mounted.current) setState({ loading: false, photos: normalizePhotoList(data), error: '' })
        } catch (err) {
          if (mounted.current) setState((prev) => ({ ...prev, error: PHOTOS_REFRESH_ERROR }))
          failures.push({ name: '刷新照片列表', reason: errorMessage(err, '加载失败，请刷新页面。') })
        }
      }
      if (failures.length && mounted.current) setActionError(summarizePhotoFailures(failures))
    } catch (err) {
      if (mounted.current) setActionError(errorMessage(err, PHOTOS_UPLOAD_ERROR))
    } finally {
      busy.current = false
      if (mounted.current) {
        setUploading(false)
        setProgress(null)
      }
    }
  }

  function pickAndUpload(event) {
    const files = Array.from(event.target.files || [])
    event.target.value = ''
    uploadBatch(files)
  }

  async function performRemove(photo) {
    if (busy.current) return
    busy.current = true
    setDeleting(true)
    setActionError('')
    try {
      await request(photoDeletePath(photo.id), { method: 'DELETE' })
      if (!mounted.current) return
      setPreview(null)
      try {
        const data = await request(photoListPath(raceId))
        if (mounted.current) setState({ loading: false, photos: normalizePhotoList(data), error: '' })
      } catch {
        if (mounted.current) setState((prev) => ({ ...prev, error: PHOTOS_REFRESH_ERROR }))
      }
    } catch (err) {
      if (!mounted.current) return
      setActionError(errorMessage(err, PHOTOS_DELETE_ERROR))
      const dialog = dialogRef.current
      if (dialog && !dialog.contains(document.activeElement)) {
        dialog.querySelector('.mobile-photo-lightbox-close')?.focus()
      }
    } finally {
      busy.current = false
      if (mounted.current) setDeleting(false)
    }
  }

  function navigatePhoto(offset) {
    if (busy.current) return
    const next = photos[previewIndex + offset]
    if (previewIndex >= 0 && next) {
      setActionError('')
      setPreview(next.id)
    }
  }
  navigatePhotoRef.current = navigatePhoto

  const uploadDisabled = uploading || deleting || full || loading || Boolean(error)
  const uploadLabel = uploading ? '上传中…' : full ? '本场已达 20 张上限' : '上传照片'

  return (
    <section
      ref={panelRef}
      tabIndex={-1}
      className="mobile-detail-card mobile-race-panel"
      aria-labelledby="mobile-race-photos-heading"
    >
      <div className="mobile-race-panel-head">
        <div>
          <span className="mobile-race-panel-eyebrow">03 RACE ALBUM</span>
          <h2 id="mobile-race-photos-heading" className="mobile-race-panel-title">赛事照片</h2>
        </div>
        <label
          htmlFor={PHOTO_INPUT_ID}
          className={`mobile-btn is-primary mobile-photo-upload-label${uploadDisabled ? ' is-disabled' : ''}`}
        >
          {uploadLabel}
          <input
            id={PHOTO_INPUT_ID}
            type="file"
            multiple
            accept={PHOTO_ACCEPT}
            className="mobile-photo-upload-input"
            aria-label="上传赛事照片"
            disabled={uploadDisabled}
            onChange={pickAndUpload}
          />
        </label>
      </div>

      {uploading && progress && (
        <p className="mobile-race-status-text" role="status" aria-live="polite">
          正在{progress.phase}第 {progress.current} / {progress.total} 张照片…
        </p>
      )}
      {actionError && <p className="mobile-field-error" role="alert">{actionError}</p>}
      {loading && (
        <p className="mobile-race-status-text" role="status" aria-live="polite">正在加载赛事照片…</p>
      )}
      {!loading && error && (
        <div className="mobile-race-error-row" role="alert">
          <span>{error}</span>
          <button type="button" className="mobile-retry-btn" onClick={load}>重新加载</button>
        </div>
      )}
      {!loading && !error && photos.length === 0 && (
        <p className="mobile-race-empty">暂无照片，可点击上方「上传照片」添加一张。</p>
      )}
      {!loading && !error && photos.length > 0 && (
        <ul className="mobile-photo-grid">
          {photos.map((photo, index) => (
            <li key={photo.id} className="mobile-photo-cell">
              <button
                type="button"
                className="mobile-photo-thumb"
                onClick={(event) => {
                  if (busy.current) return
                  triggerRef.current = event.currentTarget
                  setActionError('')
                  setPreview(photo.id)
                }}
                disabled={uploading || deleting}
                aria-label={`查看第 ${index + 1} 张照片`}
              >
                <ProtectedImage
                  fileUrl={photo.fileUrl}
                  alt={`赛事照片 ${index + 1}/${photos.length}`}
                  loading="lazy"
                  decoding="async"
                  width={320}
                  height={320}
                />
              </button>
            </li>
          ))}
        </ul>
      )}

      {previewOpen && previewPhoto && (
        <div
          ref={dialogRef}
          className="mobile-photo-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="查看照片"
          onClick={closePreview}
        >
          <button
            type="button"
            className="mobile-photo-lightbox-close"
            aria-label="关闭大图"
            onClick={(event) => { event.stopPropagation(); closePreview() }}
          >
            <IconX size={20} />
          </button>
          <div onClick={(event) => event.stopPropagation()}>
            <ProtectedImage
              fileUrl={previewPhoto.fileUrl}
              alt={`赛事照片 ${previewIndex + 1}/${photos.length} 大图`}
              className="mobile-photo-lightbox-image"
              decoding="async"
            />
          </div>
          <div className="mobile-photo-lightbox-actions" onClick={(event) => event.stopPropagation()}>
            <div className="mobile-photo-lightbox-nav">
              <button
                type="button"
                className="mobile-btn"
                disabled={uploading || deleting || previewIndex <= 0}
                onClick={() => navigatePhoto(-1)}
              >
                上一张
              </button>
              <span aria-live="polite">{previewIndex + 1} / {photos.length}</span>
              <button
                type="button"
                className="mobile-btn"
                disabled={uploading || deleting || previewIndex >= photos.length - 1}
                onClick={() => navigatePhoto(1)}
              >
                下一张
              </button>
            </div>
            <button
              type="button"
              className="mobile-btn is-danger"
              disabled={uploading || deleting}
              onClick={() => { if (!busy.current) setDeleteTarget(previewPhoto) }}
            >
              删除这张照片
            </button>
            {actionError && <p className="mobile-photo-lightbox-error" role="alert">{actionError}</p>}
          </div>
        </div>
      )}

      <MobileConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除这张照片"
        description="确定删除这张照片吗？删除后不可恢复。"
        confirmLabel="确认删除照片"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          const photo = deleteTarget
          setDeleteTarget(null)
          if (photo) performRemove(photo)
        }}
      />
    </section>
  )
}
