import { useEffect, useRef, useState } from 'react'
import { request } from '../api'
import MobileConfirmDialog from './MobileConfirmDialog'
import {
  REVIEWS_PAGE_SIZE,
  REVIEW_CONTENT_MAX,
  REVIEWS_EMPTY_TEXT,
  REVIEWS_HAS_FINISHED_HINT,
  REVIEWS_LEAD,
  REVIEWS_LOADING_TEXT,
  REVIEWS_LOAD_ERROR,
  REVIEWS_MORE_ERROR,
  REVIEWS_MORE_LABEL,
  REVIEW_SAVE_ERROR,
  REVIEW_DELETE_ERROR,
  REVIEW_SAVED_NOTICE,
  REVIEW_DELETED_NOTICE,
  REVIEW_DELETE_TITLE,
  REVIEW_DELETE_DESC,
  REVIEW_PLACEHOLDER,
  REVIEW_HIDDEN_LABEL,
  REVIEWS_CHECKING_FINISHED_TEXT,
  errorText,
  fitResultsPath,
  formatAverage,
  formatReviewDate,
  hasFinishedForRace,
  normalizeReviewList,
  raceReviewSavePath,
  reviewDistributionRows,
  reviewFormError,
  reviewMoreOffset,
  reviewStarsText,
  reviewsPath,
} from '../raceFitUi'

// 公开赛事详情的「跑者评分」：均分、总数、分布、列表与加载更多（公开可看）；
// 登录且有该赛事 finished 成绩时可写/改（myReview 回填）/删（二次确认）。
// 口径与 PC RaceResultStats.jsx 的 RaceReviews / RaceReviewSection 一致（shared/reviews.js）。
export default function MobileRaceReviewsSection({ raceId, loggedIn = false }) {
  const [list, setList] = useState({ loading: true, data: null, error: '' })
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreError, setMoreError] = useState('')
  const [finished, setFinished] = useState({ loading: false, value: null, error: '' })
  const [finishedToken, setFinishedToken] = useState(0)
  const [rating, setRating] = useState(0)
  const [content, setContent] = useState('')
  const [editing, setEditing] = useState(false)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  const raceIdRef = useRef(raceId)
  const loadMoreRef = useRef(null)
  const mountedRef = useRef(true)
  const busyRef = useRef(false)
  const loadSeq = useRef(0)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  async function loadFirst(targetRaceId) {
    const seq = ++loadSeq.current
    setList((prev) => ({ ...prev, loading: true, error: '' }))
    setMoreError('')
    try {
      const data = await request(reviewsPath(targetRaceId, { limit: REVIEWS_PAGE_SIZE, offset: 0 }))
      if (!mountedRef.current || seq !== loadSeq.current || targetRaceId !== raceIdRef.current) return
      setList({ loading: false, data: normalizeReviewList(data), error: '' })
    } catch (error) {
      if (!mountedRef.current || seq !== loadSeq.current || targetRaceId !== raceIdRef.current) return
      setList({ loading: false, data: null, error: errorText(error, REVIEWS_LOAD_ERROR) })
    }
  }

  useEffect(() => {
    raceIdRef.current = raceId
    loadMoreRef.current?.abort?.()
    loadMoreRef.current = null
    setLoadingMore(false)
    setMoreError('')
    setRating(0)
    setContent('')
    setEditing(false)
    setFormError('')
    setNotice('')
    setActionError('')
    setConfirmDelete(false)
    setList({ loading: true, data: null, error: '' })
    loadFirst(raceId)
    return () => {
      loadSeq.current += 1
      loadMoreRef.current?.abort?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raceId])

  useEffect(() => {
    if (!loggedIn) {
      setFinished({ loading: false, value: null, error: '' })
      return undefined
    }
    let active = true
    setFinished({ loading: true, value: null, error: '' })
    request(fitResultsPath(raceId)).then(
      (results) => {
        if (active) setFinished({ loading: false, value: hasFinishedForRace(results), error: '' })
      },
      (error) => {
        if (active) setFinished({ loading: false, value: null, error: errorText(error, '完赛记录检查失败。') })
      },
    )
    return () => { active = false }
  }, [raceId, loggedIn, finishedToken])

  async function loadMore() {
    if (!list.data || loadingMore) return
    const requestRaceId = raceId
    const controller = new AbortController()
    loadMoreRef.current?.abort?.()
    loadMoreRef.current = controller
    setLoadingMore(true)
    setMoreError('')
    try {
      const next = await request(
        reviewsPath(requestRaceId, {
          limit: list.data.limit || REVIEWS_PAGE_SIZE,
          offset: reviewMoreOffset(list.data),
        }),
        { signal: controller.signal },
      )
      if (controller.signal.aborted || requestRaceId !== raceIdRef.current || !mountedRef.current) return
      const normalized = normalizeReviewList(next)
      setList((prev) => {
        if (!prev.data) return prev
        const known = new Set(prev.data.reviews.map((item) => item.id))
        return {
          ...prev,
          data: {
            ...normalized,
            offset: prev.data.offset,
            reviews: [
              ...prev.data.reviews,
              ...normalized.reviews.filter((item) => !known.has(item.id)),
            ],
          },
        }
      })
    } catch (error) {
      if (
        controller.signal.aborted ||
        error?.name === 'AbortError' ||
        requestRaceId !== raceIdRef.current ||
        !mountedRef.current
      ) return
      setMoreError(errorText(error, REVIEWS_MORE_ERROR))
    } finally {
      if (requestRaceId === raceIdRef.current && mountedRef.current) {
        if (loadMoreRef.current === controller) loadMoreRef.current = null
        setLoadingMore(false)
      }
    }
  }

  const myReview = list.data?.myReview || null

  function beginEdit() {
    setRating(myReview?.rating || 0)
    setContent(myReview?.content || '')
    setEditing(true)
    setFormError('')
    setActionError('')
    setNotice('')
  }

  async function submit(event) {
    event.preventDefault()
    if (busyRef.current) return
    const validation = reviewFormError({ rating, content })
    if (validation.message) {
      setFormError(validation.message)
      return
    }
    busyRef.current = true
    setSaving(true)
    setFormError('')
    setActionError('')
    setNotice('')
    try {
      await request(raceReviewSavePath(raceId), {
        method: 'PUT',
        data: { rating: Number(rating), content: String(content ?? '') },
      })
      if (!mountedRef.current) return
      setEditing(false)
      setNotice(REVIEW_SAVED_NOTICE)
      await loadFirst(raceId)
    } catch (error) {
      if (mountedRef.current) setFormError(errorText(error, REVIEW_SAVE_ERROR))
    } finally {
      busyRef.current = false
      if (mountedRef.current) setSaving(false)
    }
  }

  async function removeReview() {
    if (busyRef.current) return
    busyRef.current = true
    setSaving(true)
    setFormError('')
    setActionError('')
    try {
      await request(raceReviewSavePath(raceId), { method: 'DELETE' })
      if (!mountedRef.current) return
      setConfirmDelete(false)
      setEditing(false)
      setRating(0)
      setContent('')
      setNotice(REVIEW_DELETED_NOTICE)
      await loadFirst(raceId)
    } catch (error) {
      if (!mountedRef.current) return
      setConfirmDelete(false)
      setActionError(errorText(error, REVIEW_DELETE_ERROR))
    } finally {
      busyRef.current = false
      if (mountedRef.current) setSaving(false)
    }
  }

  const data = list.data
  const average = data?.summary?.average ?? null
  const count = data?.summary?.count ?? 0
  const distributionRows = reviewDistributionRows(data?.summary?.distribution || {})
  const canWrite = loggedIn && finished.value === true

  return (
    <section
      className="mobile-detail-card mobile-rpub-panel"
      aria-labelledby="mobile-rpub-title"
      data-panel="runner-reviews"
    >
      <h2 id="mobile-rpub-title" className="mobile-section-title">跑者评分</h2>
      <p className="mobile-rpub-lead">{REVIEWS_LEAD}</p>

      {list.loading && (
        <p className="mobile-rpub-status" role="status" aria-live="polite">{REVIEWS_LOADING_TEXT}</p>
      )}
      {!list.loading && list.error && (
        <div className="mobile-rpub-error-row" role="alert">
          <span>{list.error}</span>
          <button type="button" className="mobile-retry-btn" onClick={() => loadFirst(raceId)}>
            重试
          </button>
        </div>
      )}

      {!list.loading && !list.error && data && (
        <>
          {count === 0 ? (
            <p className="mobile-rpub-empty">{REVIEWS_EMPTY_TEXT}</p>
          ) : (
            <>
              <div className="mobile-rpub-summary">
                <div
                  className="mobile-rpub-average"
                  aria-label={`平均评分 ${formatAverage(average)} 星，共 ${count} 条评价`}
                >
                  <strong className="mobile-rpub-average-value">{formatAverage(average)}</strong>
                  <span className="mobile-rpub-stars" aria-hidden="true">
                    {reviewStarsText(Math.round(Number(average) || 0))}
                  </span>
                  <span className="mobile-rpub-count">共 {count} 条评价</span>
                </div>
                <ul className="mobile-rpub-dist" aria-label="评分分布">
                  {distributionRows.map((row) => (
                    <li key={row.key} className="mobile-rpub-dist-row">
                      <span className="mobile-rpub-dist-star">{row.key} 星</span>
                      <span className="mobile-rpub-dist-bar" aria-hidden="true">
                        <span style={{ width: `${row.width}%` }} />
                      </span>
                      <span className="mobile-rpub-dist-count">{row.count} 条</span>
                    </li>
                  ))}
                </ul>
              </div>
              <ul className="mobile-rpub-list">
                {data.reviews.map((review) => (
                  <li key={review.id} className="mobile-rpub-item">
                    <div className="mobile-rpub-item-head">
                      <strong className="mobile-rpub-author">{review.author}</strong>
                      {review.mine && <span className="mobile-rpub-mine">我的评价</span>}
                      <span className="mobile-rpub-item-stars" aria-label={`${review.rating} 星`}>
                        {reviewStarsText(review.rating)}
                      </span>
                      <span className="mobile-rpub-date">
                        {formatReviewDate(review.updatedAt || review.createdAt)}
                      </span>
                    </div>
                    {review.content && <p className="mobile-rpub-content">{review.content}</p>}
                  </li>
                ))}
              </ul>
              {moreError && <p className="mobile-rpub-error" role="alert">{moreError}</p>}
              {data.hasMore && (
                <div className="mobile-rpub-more">
                  <button type="button" className="mobile-btn" disabled={loadingMore} onClick={loadMore}>
                    {loadingMore ? '正在加载…' : REVIEWS_MORE_LABEL}
                  </button>
                </div>
              )}
            </>
          )}

          {loggedIn && (
            <div className="mobile-rpub-write">
              <h3 className="mobile-rpub-subtitle">我的评价</h3>
              {finished.loading ? (
                <p className="mobile-rpub-status" role="status" aria-live="polite">
                  {REVIEWS_CHECKING_FINISHED_TEXT}
                </p>
              ) : finished.error ? (
                <div className="mobile-rpub-error-row" role="alert">
                  <span>{finished.error}</span>
                  <button
                    type="button"
                    className="mobile-retry-btn"
                    onClick={() => setFinishedToken((token) => token + 1)}
                  >
                    重试
                  </button>
                </div>
              ) : !canWrite ? (
                <p className="mobile-rpub-hint">{REVIEWS_HAS_FINISHED_HINT}</p>
              ) : (
                <>
                  {notice && <p className="mobile-rpub-notice" role="status">{notice}</p>}
                  {formError && (
                    <p id="mobile-rpub-form-error" className="mobile-rpub-error" role="alert">{formError}</p>
                  )}
                  {actionError && <p className="mobile-rpub-error" role="alert">{actionError}</p>}
                  {myReview && !editing ? (
                    <div className="mobile-rpub-current">
                      <p className="mobile-rpub-stars" aria-label={`我的评分 ${myReview.rating} 星`}>
                        {reviewStarsText(myReview.rating)}
                      </p>
                      {myReview.status === 'hidden' && (
                        <p className="mobile-rpub-hidden">
                          <span className="mobile-rpub-mine">{REVIEW_HIDDEN_LABEL}</span>
                        </p>
                      )}
                      {myReview.content && <p className="mobile-rpub-content">{myReview.content}</p>}
                      <div className="mobile-rpub-actions">
                        <button
                          type="button"
                          className="mobile-btn is-primary"
                          disabled={saving}
                          onClick={beginEdit}
                        >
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
                    <form className="mobile-rpub-form" onSubmit={submit} noValidate>
                      <fieldset className="mobile-rpub-rating" disabled={saving}>
                        <legend>评分</legend>
                        <div className="mobile-rpub-rating-group" role="radiogroup" aria-label="评分">
                          {[1, 2, 3, 4, 5].map((value) => (
                            <button
                              key={value}
                              type="button"
                              role="radio"
                              aria-checked={rating === value}
                              aria-label={`评分 ${value} 星`}
                              className={`mobile-rpub-star${rating >= value ? ' is-on' : ''}`}
                              disabled={saving}
                              onClick={() => { setRating(value); setFormError('') }}
                            >
                              ★
                            </button>
                          ))}
                          <span className="mobile-rpub-rating-text">
                            {rating ? `${rating} 星` : '请选择 1 至 5 星'}
                          </span>
                        </div>
                      </fieldset>
                      <label htmlFor="mobile-rpub-content">心得内容</label>
                      <textarea
                        id="mobile-rpub-content"
                        className="mobile-rpub-textarea"
                        maxLength={REVIEW_CONTENT_MAX}
                        rows={4}
                        value={content}
                        disabled={saving}
                        placeholder={REVIEW_PLACEHOLDER}
                        aria-invalid={formError ? 'true' : undefined}
                        aria-describedby={formError ? 'mobile-rpub-form-error' : undefined}
                        onChange={(event) => { setContent(event.target.value); setFormError('') }}
                      />
                      <div className="mobile-rpub-meta">
                        <span className="mobile-rpub-count-text" aria-live="polite">
                          {content.length} / {REVIEW_CONTENT_MAX}
                        </span>
                      </div>
                      <div className="mobile-rpub-actions">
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
            </div>
          )}
        </>
      )}

      <MobileConfirmDialog
        open={confirmDelete}
        title={REVIEW_DELETE_TITLE}
        description={REVIEW_DELETE_DESC}
        confirmLabel="确认删除"
        danger
        onCancel={() => { if (!busyRef.current) setConfirmDelete(false) }}
        onConfirm={removeReview}
      />
    </section>
  )
}
