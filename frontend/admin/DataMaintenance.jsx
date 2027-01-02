import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { offline, request } from '../src/api'
import { statusMap } from '../src/data/status'
import { reviewStatusLabels, reviewStatusOptions } from '../src/data/review'
import { RACE_SOURCE_FILTER_OPTIONS } from '../src/data/raceSources'
import Dropdown from '../src/components/Dropdown'
import QualitySummary from '../src/admin/QualitySummary'
import Pagination from '../src/admin/Pagination'
import { IconPlus, IconSearch, IconCalendar } from '../src/components/Icons'
import RecommendationRating from '../src/components/RecommendationRating'
import {
  RESIZE_DEBOUNCE_MS,
  adminRacesPageUrl,
  clampPage,
  pageSizeForViewport,
  tableAreaMinHeight,
} from '../src/admin/racesPagination'

export default function DataMaintenance() {
  const [limit, setLimit] = useState(() =>
    pageSizeForViewport(typeof window === 'undefined' ? 0 : window.innerHeight),
  )
  const panelRef = useRef(null)

  useEffect(() => {
    let timer
    const measure = () => {
      const top = panelRef.current?.getBoundingClientRect().top ?? 0
      setLimit(pageSizeForViewport(window.innerHeight, Math.max(0, top)))
    }
    const onResize = () => {
      clearTimeout(timer)
      timer = setTimeout(measure, RESIZE_DEBOUNCE_MS)
    }
    measure()
    window.addEventListener('resize', onResize)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('resize', onResize)
    }
  }, [])

  return (
    <Records limit={limit} panelRef={panelRef} />
  )
}

function Records({ limit, panelRef }) {
  const location = useLocation()
  const navigate = useNavigate()
  const saved = location.state?.saved
  const initialQuery = new URLSearchParams(location.search)
  const [q, search] = useState('')
  const [type, setType] = useState('')
  const [status, setStatus] = useState('')
  // A：运营看板筛选（审核状态 / 质量指标）与来源筛选；初始值可由 URL 查询参数带入。
  const [reviewStatus, setReviewStatus] = useState(() => initialQuery.get('reviewStatus') || '')
  const [quality, setQuality] = useState(() => initialQuery.get('quality') || '')
  const [sourceType, setSourceType] = useState(() => initialQuery.get('sourceType') || '')
  const [page, setPage] = useState(1)
  const [retryToken, setRetryToken] = useState(0)
  const [data, setData] = useState(null)
  const [failure, setFailure] = useState(null)
  const [actionError, setActionError] = useState('')
  const [busy, setBusy] = useState(false)
  const [bulkProgress, setBulkProgress] = useState(null)
  const [selected, setSelected] = useState(() => new Set())
  const [pendingBulk, setPendingBulk] = useState(null)
  const [bulkNotice, setBulkNotice] = useState('')
  const [tableFloor, setTableFloor] = useState(0)
  const bulkCancelRef = useRef(null)
  const tableRef = useRef(null)

  // Defer viewport changes during writes so an in-flight page cannot overwrite a mutation.
  const pageLimit = busy && data ? data.pageLimit : limit
  const url = adminRacesPageUrl({
    page,
    limit: pageLimit,
    q,
    type,
    status,
    reviewStatus,
    sourceType,
    quality,
  })
  // A return to an earlier URL is still a new request, not permission to reuse stale rows.
  const [queryIdentity, setQueryIdentity] = useState({ url, retryToken, revision: 0 })
  let identity = queryIdentity
  if (identity.url !== url || identity.retryToken !== retryToken) {
    identity = { url, retryToken, revision: identity.revision + 1 }
    setQueryIdentity(identity)
  }
  const queryKey = `${url}#${retryToken}:${identity.revision}`
  useEffect(() => {
    let active = true
    const controller = new AbortController()
    setFailure(null)
    request(url, 'GET', undefined, controller.signal).then(
      (value) => {
        if (!active) return
        const validPage = clampPage(page, value.total, pageLimit)
        if (validPage !== page) {
          setPage(validPage)
          return
        }
        setData({ ...value, queryKey, pageLimit })
      },
      (e) => {
        if (!active || e.name === 'AbortError') return
        setFailure({ queryKey, message: e.message || '赛事列表加载失败' })
      },
    )
    return () => {
      active = false
      controller.abort()
    }
  }, [url, page, pageLimit, queryKey])

  useEffect(() => { setSelected(new Set()) }, [pageLimit])
  useEffect(() => { setTableFloor(0) }, [pageLimit])
  useEffect(() => { setPendingBulk(null) }, [selected])
  useEffect(() => {
    if (pendingBulk) bulkCancelRef.current?.focus()
  }, [pendingBulk])

  // Matching the query during render also covers the interval before effect cleanup.
  const currentData = data?.queryKey === queryKey ? data : null
  const error = failure?.queryKey === queryKey ? failure.message : ''
  const loading = !currentData && !error
  const rows = currentData?.races || []
  const total = Number(currentData?.total) || 0
  const paginationTotal = Number(currentData?.total ?? data?.total) || 0
  const totalPages = Math.max(1, Math.ceil(paginationTotal / pageLimit))
  const safePage = page
  const canPage = Boolean(currentData || data) && !busy
  const publishedCount = Number(data?.publishedCount) || 0
  const hiddenCount = Number(data?.hiddenCount) || 0
  // 预留整页行数的空间，加载态与末页行数较少时页面高度不塌缩。
  const reservedRows = paginationTotal > 0
    ? Math.min(pageLimit, paginationTotal)
    : currentData ? 0 : pageLimit
  const tableMinHeight = Math.max(tableFloor, tableAreaMinHeight(reservedRows))

  useEffect(() => {
    if (loading || !currentData) return
    const height = tableRef.current?.querySelector?.('table')?.getBoundingClientRect?.().height || 0
    if (height > 0) setTableFloor((prev) => (height > prev ? height : prev))
  }, [currentData, loading])

  // 把当前筛选写回地址栏（仅替换当前历史项），刷新或分享链接时保持同一筛选。
  function syncQuery(next) {
    const params = new URLSearchParams()
    if (next.reviewStatus) params.set('reviewStatus', next.reviewStatus)
    if (next.sourceType) params.set('sourceType', next.sourceType)
    if (next.quality) params.set('quality', next.quality)
    const query = params.toString()
    navigate('/admin' + (query ? `?${query}` : ''), { replace: true, state: location.state })
  }
  function resetListState() {
    setPage(1)
    setSelected(new Set())
    setActionError('')
    setBulkNotice('')
    setPendingBulk(null)
    setTableFloor(0)
  }
  function changeFilter(setFilter, value) {
    setFilter(value)
    resetListState()
  }
  // 运营看板卡片点击：reviewStatus 与 quality 互斥，选中即筛选、再点取消。
  function applyQualitySelection({ reviewStatus: nextReview = '', quality: nextQuality = '' }) {
    setReviewStatus(nextReview)
    setQuality(nextQuality)
    resetListState()
    syncQuery({ reviewStatus: nextReview, quality: nextQuality, sourceType })
  }
  function clearQualityFilter(key) {
    if (key === 'reviewStatus') applyQualitySelection({ reviewStatus: '', quality })
    else applyQualitySelection({ reviewStatus, quality: '' })
  }
  function toggleSelected(id) {
    setBulkNotice('')
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  function toggleVisible() {
    setBulkNotice('')
    setSelected((current) => {
      const next = new Set(current)
      if (allVisibleSelected) rows.forEach((r) => next.delete(r.id))
      else rows.forEach((r) => next.add(r.id))
      return next
    })
  }
  function replaceRow(updated) {
    setData((current) =>
      current ? { ...current, races: current.races.map((row) => (row.id === updated.id ? updated : row)) } : current,
    )
  }
  async function toggle(r) {
    setBusy(true)
    setActionError('')
    try {
      const updated = await request('admin/races/' + r.id, 'PATCH', {
        hidden: !r.hidden,
        version: r.version,
      })
      replaceRow(updated)
      setData((current) => current ? {
        ...current,
        hiddenCount: current.hiddenCount + (updated.hidden ? 1 : -1),
        publishedCount: current.publishedCount + (updated.hidden ? -1 : 1),
      } : current)
      setSelected((current) => {
        const next = new Set(current)
        next.delete(r.id)
        return next
      })
    } catch (e) {
      setActionError(e.message)
    } finally {
      setBusy(false)
    }
  }
  function requestBulk(hiddenValue) {
    if (busy || offline) return
    const count = hiddenValue ? selectedPublished : selectedHidden
    if (!count) return
    setBulkNotice('')
    setActionError('')
    setPendingBulk({ hidden: hiddenValue, count })
  }
  function cancelBulk() {
    const hidden = pendingBulk?.hidden
    setPendingBulk(null)
    window.requestAnimationFrame(() => {
      document.getElementById(hidden ? 'bulk-hide-btn' : 'bulk-restore-btn')?.focus()
    })
  }
  async function bulkSetHidden(hiddenValue) {
    const targets = rows.filter(
      (r) => selected.has(r.id) && r.hidden !== hiddenValue,
    )
    if (!targets.length) return
    const pending = new Set(targets.map((r) => r.id))
    setPendingBulk(null)
    setBulkNotice('')
    setBusy(true)
    setBulkProgress({ done: 0, total: targets.length })
    setActionError('')
    for (let index = 0; index < targets.length; index++) {
      const r = targets[index]
      try {
        const updated = await request('admin/races/' + r.id, 'PATCH', {
          hidden: hiddenValue,
          version: r.version,
        })
        replaceRow(updated)
        setData((current) => current ? {
          ...current,
          hiddenCount: current.hiddenCount + (updated.hidden ? 1 : -1),
          publishedCount: current.publishedCount + (updated.hidden ? -1 : 1),
        } : current)
        pending.delete(r.id)
        setBulkProgress({ done: index + 1, total: targets.length })
      } catch (e) {
        setSelected(pending)
        setActionError(
          `${index ? `已完成 ${index} 项；` : ''}批量操作已暂停，剩余赛事仍保持选中。${e.message}`,
        )
        setBulkProgress(null)
        setBusy(false)
        return
      }
    }
    setSelected((current) => {
      const next = new Set(current)
      rows.forEach((r) => next.delete(r.id))
      return next
    })
    setBulkProgress(null)
    setBulkNotice(`已完成批量${hiddenValue ? '下架' : '上架'}：${targets.length} 场赛事。`)
    setBusy(false)
  }
  const selectedRows = rows.filter((r) => selected.has(r.id))
  const selectedHidden = selectedRows.filter((r) => r.hidden).length
  const selectedPublished = selectedRows.length - selectedHidden
  const allVisibleSelected =
    rows.length > 0 && selectedRows.length === rows.length
  const someVisibleSelected = selectedRows.length > 0 && !allVisibleSelected
  return (
    <>
      <section className="hero">
        <div>
          <h1>数据维护</h1>
          {saved && <p role="status">已保存「{saved}」</p>}
          {offline && <p>离线预览仅供查看，无法保存修改。</p>}
        </div>
        <div className="stats">
          {[
            [publishedCount + hiddenCount, '赛事总数'],
            [publishedCount, '已上架'],
            [hiddenCount, '已下架'],
          ].map(([n, label]) => (
            <div className="stat" key={label}>
              <div className="n">{n}</div>
              <div className="l">{label}</div>
            </div>
          ))}
        </div>
      </section>
      <QualitySummary
        reviewStatus={reviewStatus}
        quality={quality}
        onSelect={applyQualitySelection}
        onClear={clearQualityFilter}
      />
      <section className="panel" ref={panelRef}>
        <div className="panel-h">
          <h2>
            <IconCalendar />
            赛事记录{currentData ? ` · ${total}` : ''}
          </h2>
          <Link to="/admin/races/new" className="btn primary">
            <IconPlus />
            手动录入赛事
          </Link>
        </div>
        <div className="toolbar race-records-toolbar">
          <div className="search">
            <IconSearch />
            <input
              aria-label="搜索赛事记录"
              placeholder="赛事名称、城市或来源"
              value={q}
              disabled={busy}
              onChange={(e) => changeFilter(search, e.target.value)}
            />
          </div>
          <div className="seg" role="group" aria-label="赛事类型筛选">
            {[
              ['', '全部'],
              ['trail', '越野'],
              ['marathon', '马拉松'],
            ].map(([k, v]) => (
              <button
                key={k}
                type="button"
                className={type === k ? 'on' : ''}
                aria-pressed={type === k}
                disabled={busy}
                onClick={() => changeFilter(setType, k)}
              >
                {v}
              </button>
            ))}
          </div>
          <Dropdown
            value={status}
            onChange={(value) => changeFilter(setStatus, value)}
            ariaLabel="报名状态"
            disabled={busy}
            options={[
              { value: '', label: '全部状态' },
              ...Object.entries(statusMap).map(([value, s]) => ({
                value,
                label: s.label,
              })),
            ]}
          />
          <Dropdown
            className="review-status-filter"
            value={reviewStatus}
            onChange={(value) => { changeFilter(setReviewStatus, value); syncQuery({ reviewStatus: value, quality, sourceType }) }}
            ariaLabel="审核状态"
            disabled={busy}
            options={[
              { value: '', label: '全部审核状态' },
              ...reviewStatusOptions.map(({ value, label }) => ({ value, label: label || reviewStatusLabels[value] })),
            ]}
          />
          <Dropdown
            className="source-type-filter"
            value={sourceType}
            onChange={(value) => { changeFilter(setSourceType, value); syncQuery({ reviewStatus, quality, sourceType: value }) }}
            ariaLabel="来源"
            disabled={busy}
            options={[
              { value: '', label: '全部来源' },
              ...RACE_SOURCE_FILTER_OPTIONS.map((value) => ({ value, label: value })),
            ]}
          />
        </div>
        {selectedRows.length > 0 && (
          <div className="bulk-toolbar" aria-label="批量操作">
            <span aria-live="polite" role="status">
              {bulkProgress
                ? `正在更新 ${bulkProgress.done}/${bulkProgress.total} 项…`
                : `已选 ${selectedRows.length} 场`}
            </span>
            <div className="bulk-actions">
              <button
                id="bulk-restore-btn"
                type="button"
                className="btn success"
                disabled={busy || offline || selectedHidden === 0}
                aria-expanded={pendingBulk?.hidden === false}
                onClick={() => requestBulk(false)}
              >
                批量上架 ({selectedHidden})
              </button>
              <button
                id="bulk-hide-btn"
                type="button"
                className="btn danger"
                disabled={busy || offline || selectedPublished === 0}
                aria-expanded={pendingBulk?.hidden === true}
                onClick={() => requestBulk(true)}
              >
                批量下架 ({selectedPublished})
              </button>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => setSelected(new Set())}
              >
                取消选择
              </button>
            </div>
            {pendingBulk && (
              <div
                className="inline-confirm bulk-confirm"
                role="group"
                aria-label="确认批量操作"
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.stopPropagation()
                    cancelBulk()
                  }
                }}
              >
                <p>
                  确认将选中的 {pendingBulk.count} 场赛事{pendingBulk.hidden ? '下架' : '上架'}？
                  {pendingBulk.hidden
                    ? '下架后将立即从赛事广场隐藏，可稍后恢复上架。'
                    : '上架后将立即在赛事广场显示。'}
                </p>
                <div className="inline-confirm-actions">
                  <button
                    type="button"
                    className="btn sm"
                    ref={bulkCancelRef}
                    disabled={busy}
                    onClick={cancelBulk}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    className={`btn sm ${pendingBulk.hidden ? 'danger' : 'success'}`}
                    disabled={busy || offline}
                    onClick={() => bulkSetHidden(pendingBulk.hidden)}
                  >
                    {busy
                      ? '处理中…'
                      : `确认${pendingBulk.hidden ? '下架' : '上架'} (${pendingBulk.count})`}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        {bulkNotice && <p className="race-records-notice" role="status">{bulkNotice}</p>}
        {actionError && <p role="alert">{actionError}</p>}
        {error && (
          <p role="alert" className="race-records-error">
            {error}
            <button className="btn sm" onClick={() => setRetryToken((n) => n + 1)}>
              重新加载
            </button>
          </p>
        )}
        <div
          className="table-wrap"
          role="region"
          aria-label="赛事记录表格，可横向滚动"
          aria-busy={loading}
          tabIndex={0}
          ref={tableRef}
          style={{ minHeight: tableMinHeight }}
        >
          <table className="race-records-table" aria-busy={loading}>
            <thead>
              <tr>
                <th className="selection-cell">
                  <label className="selection-control">
                    <input
                      type="checkbox"
                      aria-label={`选择当前页的全部赛事（${rows.length} 场）`}
                      aria-checked={someVisibleSelected ? 'mixed' : allVisibleSelected}
                      checked={allVisibleSelected}
                      disabled={busy || offline || rows.length === 0}
                      ref={(input) => {
                        if (input) input.indeterminate = someVisibleSelected
                      }}
                      onChange={toggleVisible}
                    />
                  </label>
                </th>
                {[
                  ['赛事名称', 'race-col-name'],
                  ['类型', 'race-col-type'],
                  ['比赛日期', 'race-col-date'],
                  ['报名状态', 'race-col-registration'],
                  ['审核状态', 'race-col-review'],
                  ['推荐星级', 'race-col-rating'],
                  ['展示状态', 'race-col-visibility'],
                  ['操作', 'race-col-ops'],
                ].map(([t, columnClass]) => (
                  <th key={t} className={columnClass}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={selected.has(r.id) ? 'is-selected' : ''}>
                  <td className="selection-cell">
                    <label className="selection-control">
                      <input
                        type="checkbox"
                        aria-label={`选择赛事：${r.name}`}
                        checked={selected.has(r.id)}
                        disabled={busy || offline}
                        onChange={() => toggleSelected(r.id)}
                      />
                    </label>
                  </td>
                  <td className="race-col-name">
                    {r.hidden ? (
                      r.name
                    ) : (
                      <a
                        className="record-link"
                        target="_blank"
                        rel="noopener"
                        href={'/races/' + r.id}
                      >
                        {r.name}
                      </a>
                    )}
                  </td>
                  <td className="race-col-type">{r.type === 'trail' ? '越野' : '马拉松'}</td>
                  <td className="race-col-date">{r.date}</td>
                  <td className="race-col-registration">{statusMap[r.status]?.label || r.status}</td>
                  <td className="race-col-review">
                    <span className={`review-state review-state-${r.reviewStatus}`}>
                      {reviewStatusLabels[r.reviewStatus] || '未审核'}
                    </span>
                    <EvidenceTip raceId={r.id} onResolved={replaceRow} />
                  </td>
                  <td className="race-col-rating">
                    <RecommendationRating value={r.recommendationStars} />
                    {!r.recommendationStars && '—'}
                  </td>
                  <td className="race-col-visibility">{r.hidden ? '已下架' : '已上架'}</td>
                  <td className="race-col-ops">
                    <div className="ops">
                      <Link className="btn sm primary" to={'/admin/races/new?edit=' + r.id}>
                        编辑
                      </Link>
                      <button
                        type="button"
                        className={`btn sm ${r.hidden ? 'success' : 'danger'}`}
                        disabled={busy || offline}
                        onClick={() => toggle(r)}
                      >
                        {r.hidden ? '恢复上架' : '下架'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && !loading && !error && (
            <div className="table-empty">没有符合条件的赛事记录</div>
          )}
          {loading && <div className="table-empty">正在读取当页赛事…</div>}
        </div>
        <Pagination
          label="赛事记录分页"
          status={
            currentData
              ? `第 ${safePage} / ${totalPages} 页 · 共 ${total} 场 · 每页 ${pageLimit} 行`
              : error ? '赛事加载失败' : '正在读取当页赛事…'
          }
          loading={loading}
          prevDisabled={!canPage || safePage <= 1}
          nextDisabled={!canPage || safePage >= totalPages}
          onPrev={() => { setPage((p) => Math.max(1, p - 1)); setSelected(new Set()) }}
          onNext={() => { setPage((p) => Math.min(totalPages, p + 1)); setSelected(new Set()) }}
          fallbackFocusRef={tableRef}
        />
      </section>
    </>
  )
}

function EvidenceTip({ raceId, onResolved }) {
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const buttonRef = useRef(null)
  const panelId = `evidence-panel-${raceId}`
  const helpId = `evidence-help-${raceId}`
  async function loadRows() {
    setLoading(true)
    setError('')
    try {
      setRows(await request(`admin/races/${raceId}/import-evidence`))
    } catch (e) {
      setError(e.message || '无法读取来源证据')
    } finally {
      setLoading(false)
    }
  }
  function toggle() {
    if (open) {
      setOpen(false)
      return
    }
    setOpen(true)
    if (rows === null && !loading) loadRows()
  }
  async function resolve(item) {
    try {
      const updated = await request(`admin/races/${raceId}/import-evidence`, 'POST', {
        field: item.field_name, source: item.source_name, value: item.observed_value,
      })
      onResolved(updated)
      setRows(await request(`admin/races/${raceId}/import-evidence`))
    } catch (e) { setError(e.message || '无法保存审核结果') }
  }
  return (
    <div
      className="evidence-tip"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation()
          setOpen(false)
          buttonRef.current?.focus()
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className="evidence-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        aria-describedby={helpId}
        title="查看字段、来源和值"
        onClick={toggle}
      >
        来源 <span aria-hidden="true">ⓘ</span>
      </button>
      <span className="sr-only" id={helpId}>
        查看此赛事各字段的抓取来源与记录值；按 Enter 或空格展开。
      </span>
      <div
        id={panelId}
        className="evidence-popover"
        role="region"
        aria-label="赛事来源证据"
        tabIndex={0}
        hidden={!open}
      >
        {error && (
          <p role="alert">
            {error}
            <button type="button" className="btn sm" onClick={loadRows}>
              重新读取
            </button>
          </p>
        )}
        {loading && !error && <p role="status">正在读取来源证据…</p>}
        {!loading && !error && rows?.length === 0 && <p>暂无来源证据</p>}
        {!error && rows?.length > 0 && <ul>
          {rows.map((item, index) => (
            <li key={`${item.field_name}-${item.source_name}-${index}`}>
              <b>{item.field_name}</b> · {item.source_name}：{JSON.stringify(item.observed_value)}
              {item.source_url && <> · <a href={item.source_url} target="_blank" rel="noreferrer">来源链接</a></>}
              {item.accepted ? ' · 已采用' : ' · 待审核'}
              {!item.accepted && <button type="button" className="evidence-use" onClick={() => resolve(item)}>
                采用此值
              </button>}
            </li>
          ))}
        </ul>}
      </div>
    </div>
  )
}
