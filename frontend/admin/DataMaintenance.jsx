import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { offline, request } from '../src/api'
import { statusMap } from '../src/data/status'
import { reviewStatusLabels } from '../src/data/review'
import Dropdown from '../src/components/Dropdown'
import { IconPlus, IconSearch, IconCalendar } from '../src/components/Icons'
import RecommendationRating from '../src/components/RecommendationRating'
import {
  RESIZE_DEBOUNCE_MS,
  adminRacesPageUrl,
  clampPage,
  pageSizeForViewport,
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
  const saved = useLocation().state?.saved
  const [q, search] = useState('')
  const [type, setType] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [retryToken, setRetryToken] = useState(0)
  const [data, setData] = useState(null)
  const [failure, setFailure] = useState(null)
  const [actionError, setActionError] = useState('')
  const [busy, setBusy] = useState(false)
  const [bulkProgress, setBulkProgress] = useState(null)
  const [selected, setSelected] = useState(() => new Set())

  // Defer viewport changes during writes so an in-flight page cannot overwrite a mutation.
  const pageLimit = busy && data ? data.pageLimit : limit
  const url = adminRacesPageUrl({ page, limit: pageLimit, q, type, status })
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

  // Matching the query during render also covers the interval before effect cleanup.
  const currentData = data?.queryKey === queryKey ? data : null
  const error = failure?.queryKey === queryKey ? failure.message : ''
  const loading = !currentData && !error
  const rows = currentData?.races || []
  const total = Number(currentData?.total) || 0
  const totalPages = Math.max(1, Math.ceil(total / pageLimit))
  const safePage = page
  const publishedCount = Number(data?.publishedCount) || 0
  const hiddenCount = Number(data?.hiddenCount) || 0

  function changeFilter(setFilter, value) {
    setFilter(value)
    setPage(1)
    setSelected(new Set())
    setActionError('')
  }
  function toggleSelected(id) {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  function toggleVisible() {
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
  async function bulkSetHidden(hiddenValue) {
    const targets = rows.filter(
      (r) => selected.has(r.id) && r.hidden !== hiddenValue,
    )
    if (!targets.length) return
    const pending = new Set(targets.map((r) => r.id))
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
          <p>
            {offline
              ? '离线预览仅供查看。请启动本地服务后维护赛事。'
              : '保存立即生效。下架赛事将从赛事广场隐藏，可随时恢复。'}
          </p>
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
          <div className="seg">
            {[
              ['', '全部'],
              ['trail', '越野'],
              ['marathon', '马拉松'],
            ].map(([k, v]) => (
              <button
                key={k}
                className={type === k ? 'on' : ''}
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
        </div>
        {selectedRows.length > 0 && (
          <div className="bulk-toolbar" aria-label="批量操作">
            <span aria-live="polite">
              {bulkProgress
                ? `正在更新 ${bulkProgress.done}/${bulkProgress.total} 项…`
                : `已选 ${selectedRows.length} 场`}
            </span>
            <div className="bulk-actions">
              <button
                className="btn success"
                disabled={busy || offline || selectedHidden === 0}
                onClick={() => bulkSetHidden(false)}
              >
                批量上架 ({selectedHidden})
              </button>
              <button
                className="btn danger"
                disabled={busy || offline || selectedPublished === 0}
                onClick={() => bulkSetHidden(true)}
              >
                批量下架 ({selectedPublished})
              </button>
              <button
                className="btn"
                disabled={busy}
                onClick={() => setSelected(new Set())}
              >
                取消选择
              </button>
            </div>
          </div>
        )}
        {actionError && <p role="alert">{actionError}</p>}
        {error && (
          <p role="alert" className="race-records-error">
            {error}
            <button className="btn sm" onClick={() => setRetryToken((n) => n + 1)}>
              重新加载
            </button>
          </p>
        )}
        <div className="table-wrap">
          <table aria-busy={loading}>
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
                  '赛事名称',
                  '类型',
                  '比赛日期',
                  '报名状态',
                  '审核状态',
                  '推荐星级',
                  '展示状态',
                  '操作',
                ].map((t) => (
                  <th key={t}>{t}</th>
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
                  <td>
                    {(r.demo || !r.manual) && '【演示】'}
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
                  <td>{r.type === 'trail' ? '越野' : '马拉松'}</td>
                  <td>{r.date}</td>
                  <td>{statusMap[r.status]?.label || r.status}</td>
                  <td>
                    <span className={`review-state review-state-${r.reviewStatus}`}>
                      {reviewStatusLabels[r.reviewStatus] || '未审核'}
                    </span>
                    <EvidenceTip raceId={r.id} onResolved={replaceRow} />
                  </td>
                  <td>
                    <RecommendationRating value={r.recommendationStars} />
                    {!r.recommendationStars && '—'}
                  </td>
                  <td>{r.hidden ? '已下架' : '已上架'}</td>
                  <td>
                    <div className="ops">
                      <Link className="btn sm primary" to={'/admin/races/new?edit=' + r.id}>
                        编辑
                      </Link>
                      <button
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
          {loading && <div className="table-empty" role="status">正在读取当页赛事…</div>}
        </div>
        <nav className="race-records-pagination" aria-label="赛事记录分页">
          <span aria-live="polite">
            {currentData
              ? `第 ${safePage} / ${totalPages} 页 · 共 ${total} 场 · 每页 ${pageLimit} 行`
              : error ? '赛事加载失败' : '正在读取当页赛事…'}
          </span>
          <div className="pagination-actions">
            <button
              className="btn sm"
              disabled={loading || busy || safePage <= 1}
              onClick={() => { setPage((p) => Math.max(1, p - 1)); setSelected(new Set()) }}
            >
              上一页
            </button>
            <button
              className="btn sm"
              disabled={loading || busy || safePage >= totalPages}
              onClick={() => { setPage((p) => Math.min(totalPages, p + 1)); setSelected(new Set()) }}
            >
              下一页
            </button>
          </div>
        </nav>
      </section>
    </>
  )
}

function EvidenceTip({ raceId, onResolved }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  async function load(event) {
    if (!event.currentTarget.open || rows) return
    try { setRows(await request(`admin/races/${raceId}/import-evidence`)) }
    catch (e) { setError(e.message || '无法读取来源证据') }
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
    <details className="evidence-tip" onToggle={load}>
      <summary aria-describedby={`evidence-help-${raceId}`} data-tooltip="查看字段、来源和值；按 Enter 或空格展开">
        来源 ⓘ
      </summary>
      <span className="sr-only" id={`evidence-help-${raceId}`}>
        查看此赛事各字段的抓取来源与记录值；键盘可展开和收起。
      </span>
      <div className="evidence-popover" role="region" aria-label="赛事来源证据">
        {error && <p role="alert">{error}</p>}
        {!rows && !error && <p aria-live="polite">正在读取来源证据…</p>}
        {rows?.length === 0 && <p>暂无来源证据</p>}
        {rows?.length > 0 && <ul>
          {rows.map((item, index) => (
            <li key={`${item.field_name}-${item.source_name}-${index}`}>
              <b>{item.field_name}</b> · {item.source_name}：{JSON.stringify(item.observed_value)}
              {item.source_url && <> · <a href={item.source_url} target="_blank" rel="noreferrer">来源链接</a></>}
              {item.accepted ? ' · 已采用' : ' · 待审核'}
              {!item.accepted && <button className="evidence-use" onClick={() => resolve(item)}>
                采用此值
              </button>}
            </li>
          ))}
        </ul>}
      </div>
    </details>
  )
}
