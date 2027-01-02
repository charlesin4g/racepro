import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ADMIN_REVIEW_STATUS_OPTIONS,
  REVIEW_STATUS_LABELS,
  fetchAdminReviews,
  setReviewHidden,
} from '../src/data/reviews'
import { formatAccountCreated } from '../src/data/account'
import Dropdown from '../src/components/Dropdown'
import ConfirmDialog from '../src/components/ConfirmDialog'
import Pagination from '../src/admin/Pagination'
import { IconRefresh, IconStar } from '../src/components/Icons'

const PAGE_SIZE = 20
const TRUNCATE_LENGTH = 80

/**
 * /admin/reviews：跑者评价管理。
 * 状态筛选（全部 / 已发布 / 已隐藏）+ 隐藏/恢复（写审计）+ 分页。
 * 注意：这里的「跑者评分」与赛事「推荐星级（recommendation_stars）」完全无关，互不影响。
 */
export default function Reviews() {
  const [status, setStatus] = useState('')
  const [offset, setOffset] = useState(0)
  const [retryToken, setRetryToken] = useState(0)
  const [state, setState] = useState({ loading: true, data: null, error: '' })
  const [expanded, setExpanded] = useState(() => new Set())
  const [pending, setPending] = useState(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [tableFloor, setTableFloor] = useState(0)
  const tableRef = useRef(null)

  const refreshKey = `${status}\u0000${offset}\u0000${retryToken}`
  useEffect(() => {
    let active = true
    const controller = new AbortController()
    setState((prev) => ({ ...prev, loading: true, error: '' }))
    fetchAdminReviews({ status, limit: PAGE_SIZE, offset }, controller.signal).then(
      (data) => { if (active) setState({ loading: false, data, error: '' }) },
      (error) => {
        if (!active || error?.name === 'AbortError') return
        setState({ loading: false, data: null, error: error?.message || '评价列表加载失败' })
      },
    )
    return () => {
      active = false
      controller.abort()
    }
  }, [refreshKey, status, offset])

  function changeStatus(value) {
    setStatus(value)
    setOffset(0)
    setExpanded(new Set())
    setActionError('')
    setNotice('')
    setTableFloor(0)
  }

  function toggleExpanded(id) {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function confirmToggle() {
    if (!pending || busy) return
    const target = pending
    setBusy(true)
    setActionError('')
    setNotice('')
    try {
      await setReviewHidden(target.id, target.hidden)
      setPending(null)
      setNotice(target.hidden ? `已隐藏「${target.author}」的评价` : `已恢复「${target.author}」的评价`)
      setRetryToken((n) => n + 1)
    } catch (error) {
      setPending(null)
      setActionError(error?.message || '操作失败，请稍后重试。')
    } finally {
      setBusy(false)
    }
  }

  const data = state.data
  const rows = data?.reviews || []
  const total = data?.total || 0
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const page = Math.floor(offset / PAGE_SIZE) + 1
  const canPage = Boolean(data) && !busy

  useEffect(() => {
    if (state.loading || !data) return
    const height = tableRef.current?.querySelector?.('table')?.getBoundingClientRect?.().height || 0
    if (height > 0) setTableFloor((prev) => (height > prev ? height : prev))
  }, [data, state.loading])

  return (
    <>
      <section className="hero">
        <div>
          <h1>评价管理</h1>
          <p>管理跑者对赛事提交的「跑者评分」与完赛心得：默认先发后审，可隐藏或恢复。此处不影响赛事列表的「推荐星级」（编辑推荐）。</p>
        </div>
        {data && (
          <div className="stats">
            {[
              [total, '当前筛选'],
              [data.publishedCount, '已发布'],
              [data.hiddenCount, '已隐藏'],
            ].map(([n, label]) => (
              <div className="stat" key={label}>
                <div className="n">{n}</div>
                <div className="l">{label}</div>
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="panel" aria-labelledby="admin-reviews-title">
        <div className="panel-h">
          <h2 id="admin-reviews-title"><IconStar size={16} /> 跑者评价{data ? ` · ${total}` : ''}</h2>
          <div className="review-filters">
            <Dropdown
              value={status}
              onChange={changeStatus}
              ariaLabel="评价状态"
              disabled={busy}
              options={ADMIN_REVIEW_STATUS_OPTIONS}
            />
            <button type="button" className="btn sm" onClick={() => setRetryToken((n) => n + 1)} disabled={state.loading || busy}>
              <IconRefresh size={14} /> 刷新
            </button>
          </div>
        </div>
        {notice && <p className="race-records-notice" role="status">{notice}</p>}
        {actionError && <p role="alert">{actionError}</p>}
        {state.loading && !data && <p role="status">正在加载评价列表…</p>}
        {state.error && (
          <p role="alert" className="race-records-error">
            {state.error}
            <button type="button" className="btn sm" onClick={() => setRetryToken((n) => n + 1)}>重试</button>
          </p>
        )}
        {!state.loading && !state.error && rows.length === 0 && (
          <p className="table-empty">{status ? `暂无${REVIEW_STATUS_LABELS[status] || ''}的评价` : '暂无跑者评价'}</p>
        )}
        {rows.length > 0 && (
          <div
            className="table-wrap"
            role="region"
            aria-label="跑者评价表格，可横向滚动"
            aria-busy={state.loading}
            tabIndex={0}
            ref={tableRef}
            style={tableFloor ? { minHeight: tableFloor } : undefined}
          >
            <table aria-busy={state.loading}>
              <thead>
                <tr>
                  <th>赛事</th>
                  <th>作者</th>
                  <th>评分</th>
                  <th>内容</th>
                  <th>状态</th>
                  <th>更新时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((review) => {
                  const isLong = review.content.length > TRUNCATE_LENGTH
                  const isExpanded = expanded.has(review.id)
                  const shown = isLong && !isExpanded
                    ? `${review.content.slice(0, TRUNCATE_LENGTH)}…`
                    : review.content
                  return (
                    <tr key={review.id}>
                      <td>
                        {review.raceName
                          ? <Link className="record-link" to={'/admin/races/new?edit=' + encodeURIComponent(review.raceId)}>{review.raceName}</Link>
                          : review.raceId}
                      </td>
                      <td>
                        <b>{review.author}</b>
                        {review.username && review.username !== review.author && (
                          <span className="review-username">（{review.username}）</span>
                        )}
                      </td>
                      <td><span className="review-rating" aria-label={`跑者评分 ${review.rating} 星`}>{'★'.repeat(review.rating)}</span></td>
                      <td className="review-content">
                        {shown || <span className="review-content-empty">（无文字内容）</span>}
                        {isLong && (
                          <button
                            type="button"
                            className="btn-link review-expand"
                            aria-expanded={isExpanded}
                            onClick={() => toggleExpanded(review.id)}
                          >
                            {isExpanded ? '收起' : '展开'}
                          </button>
                        )}
                      </td>
                      <td>
                        <span className={`pill ${review.status === 'hidden' ? 'r' : 'g'}`}>
                          {REVIEW_STATUS_LABELS[review.status] || review.status}
                        </span>
                      </td>
                      <td>{formatAccountCreated(review.updatedAt || review.createdAt)}</td>
                      <td>
                        <button
                          type="button"
                          className={`btn sm ${review.status === 'hidden' ? 'success' : 'danger'}`}
                          disabled={busy || state.loading}
                          onClick={() => {
                            setActionError('')
                            setNotice('')
                            setPending({
                              id: review.id,
                              author: review.author,
                              raceName: review.raceName,
                              hidden: review.status !== 'hidden',
                            })
                          }}
                        >
                          {review.status === 'hidden' ? '恢复' : '隐藏'}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pagination
          label="跑者评价分页"
          status={
            state.loading
              ? '正在读取评价…'
              : state.error
                ? '评价加载失败'
                : `第 ${page} / ${totalPages} 页 · 共 ${total} 条 · 已发布 ${data?.publishedCount ?? 0} · 已隐藏 ${data?.hiddenCount ?? 0}`
          }
          loading={state.loading}
          prevDisabled={!canPage || offset <= 0}
          nextDisabled={!canPage || offset + PAGE_SIZE >= total}
          onPrev={() => setOffset((v) => Math.max(0, v - PAGE_SIZE))}
          onNext={() => setOffset((v) => v + PAGE_SIZE)}
          fallbackFocusRef={tableRef}
        />
      </section>
      <ConfirmDialog
        open={Boolean(pending)}
        id="admin-review-hidden-confirm"
        title={pending?.hidden ? '隐藏这条评价？' : '恢复这条评价？'}
        description={pending?.hidden
          ? `隐藏后「${pending?.raceName || '该赛事'}」的公开跑者评分、均分与分布将不再包含 ${pending?.author || '该作者'} 的评价；管理端仍可恢复。`
          : `恢复后「${pending?.author || ''}」的评价会重新出现在公开的跑者评分区并参与均分统计。`}
        confirmLabel={busy ? '处理中…' : pending?.hidden ? '确认隐藏' : '确认恢复'}
        danger={pending?.hidden}
        busy={busy}
        onCancel={() => { if (!busy) setPending(null) }}
        onConfirm={confirmToggle}
      />
    </>
  )
}
