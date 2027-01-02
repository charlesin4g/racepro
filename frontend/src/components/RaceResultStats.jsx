import { useEffect, useRef, useState } from 'react'
import { getResultStats, percentileBasisLabel } from '../data/resultStats'
import { fetchRaceReviews, saveMyReview, deleteMyReview, formatReviewDate } from '../data/reviews'
import ConfirmDialog from './ConfirmDialog'

/**
 * MyRaceDetail 成绩卡内的「同场百分位」。
 * 仅在本人有查看态成绩、样本达标（sufficient）且 me 存在时显示；
 * 样本不足 / 无本人成绩 / 请求失败一律静默不显示，绝不打断成绩卡。
 */
export function PersonalPercentile({ raceId, group = '', active = true }) {
  const [stats, setStats] = useState(null)
  useEffect(() => {
    if (!active || !raceId) return undefined
    let live = true
    const controller = new AbortController()
    getResultStats(raceId, group, controller.signal).then(
      (data) => { if (live) setStats(data) },
      () => { if (live) setStats(null) },
    )
    return () => {
      live = false
      controller.abort()
    }
  }, [raceId, group, active])
  if (!stats?.sufficient || !stats.me) return null
  const me = stats.me
  return (
    <p className="result-percentile" role="status">
      <span className="result-percentile-label">同场百分位</span>
      <strong className="result-percentile-value">{me.label}</strong>
      <span className="result-percentile-basis">{percentileBasisLabel(me)}</span>
      {me.netTime && <span className="result-percentile-time">净成绩 {me.netTime}</span>}
    </p>
  )
}

/**
 * RaceDetail 赛事概况下方的「同场成绩分布」匿名概览。
 * 仅登录且样本达标时展示；未登录 / 样本不足 / 请求失败都不渲染任何内容。
 * 只消费聚合字段（sampleSize / p25-p75 / buckets），不含任何人物或逐条成绩。
 */
export function RaceResultStats({ raceId, group = '', loggedIn = false }) {
  const [state, setState] = useState({ ready: false, stats: null })
  const active = loggedIn && Boolean(raceId)
  useEffect(() => {
    if (!active) {
      setState({ ready: false, stats: null })
      return undefined
    }
    let live = true
    const controller = new AbortController()
    getResultStats(raceId, group, controller.signal).then(
      (data) => { if (live) setState({ ready: true, stats: data }) },
      () => { if (live) setState({ ready: false, stats: null }) },
    )
    return () => {
      live = false
      controller.abort()
    }
  }, [raceId, group, active])

  const stats = state.stats
  if (!active || !state.ready || !stats?.sufficient || !stats.distribution) return null
  const dist = stats.distribution
  const maxBucket = Math.max(1, ...dist.buckets.map((bucket) => bucket.count))
  const sampleSize = Math.max(1, stats.sampleSize)
  return (
    <section className="panel race-stats-panel" aria-label="同场成绩分布">
      <h2>同场成绩分布</h2>
      <p className="race-stats-lead">
        基于 {stats.sampleSize} 位站内完赛跑者的匿名聚合{group ? `（组别：${group}）` : ''}，不含个人明细。
      </p>
      <dl className="race-stats-quartiles">
        {[
          ['p25', '前 25% 分位'],
          ['p50', '中位数'],
          ['p75', '前 75% 分位'],
        ].map(([key, label]) => (
          <div className="race-stats-quartile" key={key}>
            <dt>{label}</dt>
            <dd>{dist[key]}</dd>
          </div>
        ))}
      </dl>
      {dist.buckets.length > 0 && (
        <ul className="race-stats-buckets" aria-label="成绩分布桶">
          {dist.buckets.map((bucket) => (
            <li key={bucket.key} className="race-stats-bucket">
              <span className="race-stats-bucket-label">{bucket.label}</span>
              <span className="race-stats-bucket-bar" aria-hidden="true">
                <span style={{ width: `${Math.round((bucket.count / maxBucket) * 100)}%` }} />
              </span>
              <span className="race-stats-bucket-count">
                {bucket.count} 人 · {Math.round((bucket.count / sampleSize) * 100)}%
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** 完赛心得：MyRaceDetail「我的成绩」下方，本人可写 / 改 / 删。 */
export function RaceReviewSection({ raceId, canWrite, hasFinished }) {
  const [state, setState] = useState({ loading: true, data: null, error: '' })
  const [rating, setRating] = useState(0)
  const [content, setContent] = useState('')
  const [editing, setEditing] = useState(false)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const mounted = useRef(true)
  useEffect(() => () => { mounted.current = false }, [])

  async function load() {
    if (!raceId) return
    setState((prev) => ({ ...prev, loading: true, error: '' }))
    try {
      const data = await fetchRaceReviews(raceId, { limit: 1 })
      if (!mounted.current) return
      setState({ loading: false, data, error: '' })
    } catch (error) {
      if (!mounted.current) return
      setState({ loading: false, data: null, error: error?.message || '完赛心得加载失败' })
    }
  }

  useEffect(() => {
    mounted.current = true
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
    if (saving) return
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      setFormError('请选择 1 至 5 星评分。')
      return
    }
    if (content.trim().length > 1000) {
      setFormError('心得内容不能超过 1000 个字符。')
      return
    }
    setSaving(true)
    setFormError('')
    setNotice('')
    try {
      await saveMyReview(raceId, { rating, content })
      setEditing(false)
      setNotice('完赛心得已保存。')
      await load()
    } catch (error) {
      setFormError(error?.message || '保存失败，请稍后重试。')
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  async function removeReview() {
    if (saving) return
    setSaving(true)
    setFormError('')
    try {
      await deleteMyReview(raceId)
      setConfirmDelete(false)
      setEditing(false)
      setRating(0)
      setContent('')
      setNotice('完赛心得已删除。')
      await load()
    } catch (error) {
      setConfirmDelete(false)
      setFormError(error?.message || '删除失败，请稍后重试。')
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  if (!canWrite) return null

  return (
    <section className="panel personal-panel personal-review-panel" aria-labelledby="race-review-title">
      <div className="panel-h personal-result-head">
        <div className="personal-panel-heading">
          <span className="personal-panel-eyebrow"><span className="personal-panel-eyebrow-idx">02</span> RACE REVIEW</span>
          <h2 id="race-review-title">完赛心得</h2>
        </div>
      </div>
      {state.loading && <p role="status" aria-live="polite">正在加载完赛心得…</p>}
      {!state.loading && state.error && <p role="alert">{state.error}</p>}
      {!state.loading && !state.error && (
        <>
          {notice && <p className="race-review-notice" role="status">{notice}</p>}
          {formError && <p className="field-error" role="alert">{formError}</p>}
          {!hasFinished ? (
            <p className="race-review-hint">在该赛事有完赛成绩后可评价。</p>
          ) : myReview && !editing ? (
            <div className="race-review-current">
              <p className="race-review-stars" aria-label={`我的评分 ${myReview.rating} 星`}>{'★'.repeat(myReview.rating)}{'☆'.repeat(5 - myReview.rating)}</p>
              {myReview.status === 'hidden' && (
                <p className="race-review-hidden-note"><span className="pill r">已隐藏，仅本人可见</span></p>
              )}
              {myReview.content && <p className="race-review-content">{myReview.content}</p>}
              <div className="race-review-actions">
                <button type="button" className="btn sm primary" disabled={saving} onClick={beginEdit}>修改</button>
                <button type="button" className="btn sm danger" disabled={saving} onClick={() => setConfirmDelete(true)}>删除</button>
              </div>
            </div>
          ) : (
            <form className="race-review-form" onSubmit={submit} noValidate>
              <fieldset className="race-review-rating">
                <legend>评分</legend>
                <div role="radiogroup" aria-label="评分">
                  {[1, 2, 3, 4, 5].map((value) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={rating === value}
                      aria-label={`评分 ${value} 星`}
                      className={`review-star${rating >= value ? ' on' : ''}`}
                      aria-pressed={rating === value}
                      disabled={saving}
                      onClick={() => { setRating(value); setFormError('') }}
                    >
                      ★
                    </button>
                  ))}
                  <span className="race-review-rating-text">{rating ? `${rating} 星` : '请选择 1 至 5 星'}</span>
                </div>
              </fieldset>
              <label htmlFor="race-review-content">心得内容</label>
              <textarea
                id="race-review-content"
                className="race-review-textarea"
                maxLength={1000}
                rows={4}
                value={content}
                disabled={saving}
                placeholder="写下这场的感受：赛道、补给、氛围……（最多 1000 字）"
                onChange={(event) => { setContent(event.target.value); setFormError('') }}
              />
              <div className="race-review-meta">
                <span className="race-review-count" aria-live="polite">{content.length} / 1000</span>
              </div>
              <div className="race-review-actions">
                <button type="submit" className="btn primary" disabled={saving}>
                  {saving ? '正在保存…' : myReview ? '保存修改' : '发布心得'}
                </button>
                {editing && (
                  <button type="button" className="btn" disabled={saving} onClick={() => { setEditing(false); setFormError('') }}>
                    取消
                  </button>
                )}
              </div>
            </form>
          )}
        </>
      )}
      <ConfirmDialog
        open={confirmDelete}
        id="race-review-delete-confirm"
        title="删除这条完赛心得？"
        description="你在该赛事的跑者评分与心得将被删除，且不可恢复；需要时可以重新发布。"
        confirmLabel={saving ? '正在删除…' : '确认删除'}
        danger
        busy={saving}
        onCancel={() => { if (!saving) setConfirmDelete(false) }}
        onConfirm={removeReview}
      />
    </section>
  )
}

/**
 * RaceDetail 公开的「跑者评分」区：均分、条数、分布、列表（加载更多）。
 * 未登录也可浏览公开评价；与管理员「推荐星级」完全分栏、互不影响。
 */
export function RaceReviews({ raceId }) {
  const [state, setState] = useState({ loading: true, data: null, error: '' })
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreError, setMoreError] = useState('')
  const raceIdRef = useRef(raceId)
  const loadMoreControllerRef = useRef(null)

  useEffect(() => {
    let live = true
    const controller = new AbortController()
    raceIdRef.current = raceId
    // 切换赛事时中止上一次赛事遗留的「加载更多」，避免旧响应追加到新赛事列表。
    loadMoreControllerRef.current?.abort()
    loadMoreControllerRef.current = null
    setLoadingMore(false)
    setState({ loading: true, data: null, error: '' })
    setMoreError('')
    fetchRaceReviews(raceId, { limit: 10, offset: 0 }, controller.signal).then(
      (data) => { if (live) setState({ loading: false, data, error: '' }) },
      (error) => {
        if (!live || error?.name === 'AbortError') return
        setState({ loading: false, data: null, error: error?.message || '跑者评分加载失败' })
      },
    )
    return () => {
      live = false
      controller.abort()
      loadMoreControllerRef.current?.abort()
    }
  }, [raceId])

  async function loadMore() {
    if (!state.data || loadingMore) return
    const requestRaceId = raceId
    const controller = new AbortController()
    loadMoreControllerRef.current?.abort()
    loadMoreControllerRef.current = controller
    setLoadingMore(true)
    setMoreError('')
    try {
      const next = await fetchRaceReviews(
        requestRaceId,
        { limit: state.data.limit || 10, offset: state.data.offset + state.data.reviews.length },
        controller.signal,
      )
      if (controller.signal.aborted || requestRaceId !== raceIdRef.current) return
      setState((prev) => {
        if (!prev.data) return prev
        return {
          ...prev,
          data: {
            ...next,
            reviews: [...prev.data.reviews, ...next.reviews],
          },
        }
      })
    } catch (error) {
      if (controller.signal.aborted || error?.name === 'AbortError' || requestRaceId !== raceIdRef.current) return
      setMoreError(error?.message || '加载更多评价失败，请稍后重试。')
    } finally {
      if (requestRaceId === raceIdRef.current) {
        if (loadMoreControllerRef.current === controller) loadMoreControllerRef.current = null
        setLoadingMore(false)
      }
    }
  }

  const data = state.data
  const average = data?.summary.average ?? null
  const count = data?.summary.count ?? 0
  const distribution = data?.summary.distribution || {}
  const maxDist = Math.max(1, ...['1', '2', '3', '4', '5'].map((key) => distribution[key] || 0))

  return (
    <section className="panel race-reviews-panel" aria-label="跑者评分" data-panel="runner-reviews">
      <h2>跑者评分</h2>
      <p className="race-reviews-lead">站内跑者完赛后提交的评分与心得（先发后审），与「推荐星级」（编辑推荐）无关。</p>
      {state.loading && <p role="status" aria-live="polite">正在加载跑者评分…</p>}
      {!state.loading && state.error && <p role="alert">{state.error}</p>}
      {!state.loading && !state.error && data && (
        <>
          {count === 0 ? (
            <p className="race-reviews-empty">暂无跑者评分</p>
          ) : (
            <>
              <div className="race-reviews-summary">
                <div className="race-reviews-average" aria-label={`平均评分 ${Number(average || 0).toFixed(1)} 星，共 ${count} 条评价`}>
                  <strong className="race-reviews-average-value">{Number(average || 0).toFixed(1)}</strong>
                  <span className="race-reviews-stars-display" aria-hidden="true">
                    {'★'.repeat(Math.round(Number(average || 0)))}{'☆'.repeat(Math.max(0, 5 - Math.round(Number(average || 0))))}
                  </span>
                  <span className="race-reviews-count">共 {count} 条评价</span>
                </div>
                <ul className="race-reviews-distribution" aria-label="评分分布">
                  {['5', '4', '3', '2', '1'].map((key) => {
                    const n = distribution[key] || 0
                    return (
                      <li key={key} className="race-reviews-distribution-row">
                        <span className="race-reviews-distribution-star">{key} 星</span>
                        <span className="race-reviews-distribution-bar" aria-hidden="true">
                          <span style={{ width: `${Math.round((n / maxDist) * 100)}%` }} />
                        </span>
                        <span className="race-reviews-distribution-count">{n} 条</span>
                      </li>
                    )
                  })}
                </ul>
              </div>
              <ul className="race-reviews-list">
                {data.reviews.map((review) => (
                  <li key={review.id} className="race-review-item">
                    <div className="race-review-item-head">
                      <strong className="race-review-author">{review.author}</strong>
                      {review.mine && <span className="pill b">我的评价</span>}
                      <span className="race-review-item-stars" aria-label={`${review.rating} 星`}>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</span>
                      <span className="race-review-item-date">{formatReviewDate(review.updatedAt || review.createdAt)}</span>
                    </div>
                    {review.content && <p className="race-review-item-content">{review.content}</p>}
                  </li>
                ))}
              </ul>
              {moreError && <p className="field-error" role="alert">{moreError}</p>}
              {data.hasMore && (
                <div className="race-reviews-more">
                  <button type="button" className="btn sm" disabled={loadingMore} onClick={loadMore}>
                    {loadingMore ? '正在加载…' : '加载更多评价'}
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  )
}
