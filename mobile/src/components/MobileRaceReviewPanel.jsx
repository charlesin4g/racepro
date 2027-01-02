import { useEffect, useRef, useState } from 'react'
import { request } from '../api'
import MobileConfirmDialog from './MobileConfirmDialog'
import {
  REVIEW_CONTENT_MAX,
  REVIEW_DELETE_ERROR,
  REVIEW_LOAD_ERROR,
  REVIEW_SAVE_ERROR,
  errorMessage,
  normalizeReviewList,
  reviewListPath,
  reviewSavePath,
  validateReviewForm,
} from '../raceDetail'

// 完赛心得：仅本人可写 / 改 / 删；必须在该赛事有完赛成绩后才能评价。
export default function MobileRaceReviewPanel({ raceId, hasFinished = false }) {
  const [state, setState] = useState({ loading: true, data: null, error: '' })
  const [rating, setRating] = useState(0)
  const [content, setContent] = useState('')
  const [editing, setEditing] = useState(false)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const mounted = useRef(true)
  const busy = useRef(false)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  async function load() {
    if (!raceId) return
    setState((prev) => ({ ...prev, loading: true, error: '' }))
    try {
      const data = await request(reviewListPath(raceId, { limit: 1 }))
      if (!mounted.current) return
      setState({ loading: false, data: normalizeReviewList(data), error: '' })
    } catch (error) {
      if (!mounted.current) return
      setState({ loading: false, data: null, error: errorMessage(error, REVIEW_LOAD_ERROR) })
    }
  }

  useEffect(() => {
    mounted.current = true
    setEditing(false)
    setConfirmDelete(false)
    setFormError('')
    setNotice('')
    setRating(0)
    setContent('')
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raceId])

  const myReview = state.data?.myReview || null

  function beginEdit() {
    setRating(myReview?.rating || 0)
    setContent(myReview?.content || '')
    setEditing(true)
    setFormError('')
    setNotice('')
  }

  async function submit(event) {
    event.preventDefault()
    if (busy.current) return
    const validation = validateReviewForm({ rating, content })
    if (validation.message) {
      setFormError(validation.message)
      return
    }
    busy.current = true
    setSaving(true)
    setFormError('')
    setNotice('')
    try {
      await request(reviewSavePath(raceId), {
        method: 'PUT',
        data: { rating: Number(rating), content: String(content ?? '') },
      })
      if (!mounted.current) return
      setEditing(false)
      setNotice('完赛心得已保存。')
      await load()
    } catch (error) {
      if (mounted.current) setFormError(errorMessage(error, REVIEW_SAVE_ERROR))
    } finally {
      busy.current = false
      if (mounted.current) setSaving(false)
    }
  }

  async function removeReview() {
    if (busy.current) return
    busy.current = true
    setSaving(true)
    setFormError('')
    try {
      await request(reviewSavePath(raceId), { method: 'DELETE' })
      if (!mounted.current) return
      setConfirmDelete(false)
      setEditing(false)
      setRating(0)
      setContent('')
      setNotice('完赛心得已删除。')
      await load()
    } catch (error) {
      if (!mounted.current) return
      setConfirmDelete(false)
      setFormError(errorMessage(error, REVIEW_DELETE_ERROR))
    } finally {
      busy.current = false
      if (mounted.current) setSaving(false)
    }
  }

  return (
    <section className="mobile-review-panel" aria-labelledby="mobile-race-review-title">
      <div className="mobile-race-panel-head">
        <div>
          <span className="mobile-race-panel-eyebrow">02 RACE REVIEW</span>
          <h2 id="mobile-race-review-title" className="mobile-race-panel-title">完赛心得</h2>
        </div>
      </div>
      {state.loading && (
        <p className="mobile-race-status-text" role="status" aria-live="polite">正在加载完赛心得…</p>
      )}
      {!state.loading && state.error && (
        <div className="mobile-race-error-row" role="alert">
          <span>{state.error}</span>
          <button type="button" className="mobile-retry-btn" onClick={load}>重试</button>
        </div>
      )}
      {!state.loading && !state.error && (
        <>
          {notice && <p className="mobile-race-notice" role="status">{notice}</p>}
          {formError && <p className="mobile-field-error" role="alert">{formError}</p>}
          {!hasFinished ? (
            <p className="mobile-review-hint">在该赛事有完赛成绩后可评价。</p>
          ) : myReview && !editing ? (
            <div className="mobile-review-current">
              <p className="mobile-review-stars" aria-label={`我的评分 ${myReview.rating} 星`}>
                {'★'.repeat(myReview.rating)}{'☆'.repeat(5 - myReview.rating)}
              </p>
              {myReview.status === 'hidden' && (
                <p className="mobile-review-hidden-note">
                  <span className="mobile-result-pill tone-r">已隐藏，仅本人可见</span>
                </p>
              )}
              {myReview.content && <p className="mobile-review-content">{myReview.content}</p>}
              <div className="mobile-review-actions">
                <button type="button" className="mobile-btn is-primary" disabled={saving} onClick={beginEdit}>
                  修改
                </button>
                <button
                  type="button"
                  className="mobile-btn is-danger"
                  disabled={saving}
                  onClick={() => setConfirmDelete(true)}
                >
                  删除
                </button>
              </div>
            </div>
          ) : (
            <form className="mobile-review-form" onSubmit={submit} noValidate>
              <fieldset className="mobile-review-rating" disabled={saving}>
                <legend>评分</legend>
                <div className="mobile-review-rating-group" role="radiogroup" aria-label="评分">
                  {[1, 2, 3, 4, 5].map((value) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={rating === value}
                      aria-label={`评分 ${value} 星`}
                      className={`mobile-star${rating >= value ? ' is-on' : ''}`}
                      aria-pressed={rating === value}
                      disabled={saving}
                      onClick={() => { setRating(value); setFormError('') }}
                    >
                      ★
                    </button>
                  ))}
                  <span className="mobile-review-rating-text">
                    {rating ? `${rating} 星` : '请选择 1 至 5 星'}
                  </span>
                </div>
              </fieldset>
              <label htmlFor="mobile-race-review-content">心得内容</label>
              <textarea
                id="mobile-race-review-content"
                className="mobile-review-textarea"
                maxLength={REVIEW_CONTENT_MAX}
                rows={4}
                value={content}
                disabled={saving}
                placeholder="写下这场的感受：赛道、补给、氛围……（最多 1000 字）"
                onChange={(event) => { setContent(event.target.value); setFormError('') }}
              />
              <div className="mobile-review-meta">
                <span className="mobile-review-count" aria-live="polite">
                  {content.length} / {REVIEW_CONTENT_MAX}
                </span>
              </div>
              <div className="mobile-review-actions">
                <button type="submit" className="mobile-btn is-primary" disabled={saving}>
                  {saving ? '正在保存…' : myReview ? '保存修改' : '发布心得'}
                </button>
                {editing && (
                  <button
                    type="button"
                    className="mobile-btn"
                    disabled={saving}
                    onClick={() => { setEditing(false); setFormError('') }}
                  >
                    取消
                  </button>
                )}
              </div>
            </form>
          )}
        </>
      )}
      <MobileConfirmDialog
        open={confirmDelete}
        title="删除这条完赛心得？"
        description="你在该赛事的跑者评分与心得将被删除，且不可恢复；需要时可以重新发布。"
        confirmLabel="确认删除"
        danger
        onCancel={() => { if (!busy.current) setConfirmDelete(false) }}
        onConfirm={removeReview}
      />
    </section>
  )
}
