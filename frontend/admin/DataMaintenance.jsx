import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Resource, offline, request } from '../src/api'
import { statusMap } from '../src/data/status'
import { reviewStatusLabels } from '../src/data/review'
import Dropdown from '../src/components/Dropdown'
import { IconPlus, IconSearch, IconCalendar } from '../src/components/Icons'
import RecommendationRating from '../src/components/RecommendationRating'

export default function DataMaintenance() {
  return (
    <Resource path="admin/races">
      {(rows) => <Records initial={rows} />}
    </Resource>
  )
}
function Records({ initial }) {
  const saved = useLocation().state?.saved
  const [rows, setRows] = useState(initial)
  const [q, search] = useState('')
  const [type, setType] = useState('')
  const [status, setStatus] = useState('')
  const [selected, setSelected] = useState(() => new Set())
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [bulkProgress, setBulkProgress] = useState(null)
  function changeFilter(setFilter, value) {
    setFilter(value)
    setSelected(new Set())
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
      if (allVisibleSelected) filtered.forEach((r) => next.delete(r.id))
      else filtered.forEach((r) => next.add(r.id))
      return next
    })
  }
  async function toggle(r) {
    setBusy(true)
    setError('')
    try {
      const updated = await request('admin/races/' + r.id, 'PATCH', {
        hidden: !r.hidden,
        version: r.version,
      })
      setRows((list) => list.map((row) => (row.id === r.id ? updated : row)))
      setSelected((current) => {
        const next = new Set(current)
        next.delete(r.id)
        return next
      })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  async function bulkSetHidden(hiddenValue) {
    const targets = filtered.filter(
      (r) => selected.has(r.id) && r.hidden !== hiddenValue,
    )
    if (!targets.length) return
    const pending = new Set(targets.map((r) => r.id))
    setBusy(true)
    setBulkProgress({ done: 0, total: targets.length })
    setError('')
    for (let index = 0; index < targets.length; index++) {
      const r = targets[index]
      try {
        const updated = await request('admin/races/' + r.id, 'PATCH', {
          hidden: hiddenValue,
          version: r.version,
        })
        setRows((list) => list.map((row) => (row.id === r.id ? updated : row)))
        pending.delete(r.id)
        setBulkProgress({ done: index + 1, total: targets.length })
      } catch (e) {
        setSelected(pending)
        setError(
          `${index ? `已完成 ${index} 项；` : ''}批量操作已暂停，剩余赛事仍保持选中。${e.message}`,
        )
        setBulkProgress(null)
        setBusy(false)
        return
      }
    }
    setSelected((current) => {
      const next = new Set(current)
      filtered.forEach((r) => next.delete(r.id))
      return next
    })
    setBulkProgress(null)
    setBusy(false)
  }
  const filtered = rows.filter(
    (r) =>
      (!type || type === r.type) &&
      (!status || status === r.status) &&
      [r.name, r.location, r.source]
        .join(' ')
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  )
  const hidden = rows.filter((r) => r.hidden).length
  const selectedRows = filtered.filter((r) => selected.has(r.id))
  const selectedHidden = selectedRows.filter((r) => r.hidden).length
  const selectedPublished = selectedRows.length - selectedHidden
  const allVisibleSelected =
    filtered.length > 0 && selectedRows.length === filtered.length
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
            [rows.length, '赛事总数'],
            [rows.length - hidden, '已上架'],
            [hidden, '已下架'],
          ].map(([n, label]) => (
            <div className="stat" key={label}>
              <div className="n">{n}</div>
              <div className="l">{label}</div>
            </div>
          ))}
        </div>
      </section>
      <section className="panel">
        <div className="panel-h">
          <h2>
            <IconCalendar />
            赛事记录 · {filtered.length}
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
        {error && <p role="alert">{error}</p>}
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th className="selection-cell">
                  <label className="selection-control">
                    <input
                      type="checkbox"
                      aria-label={`选择当前筛选的全部赛事（${filtered.length} 场）`}
                      aria-checked={someVisibleSelected ? 'mixed' : allVisibleSelected}
                      checked={allVisibleSelected}
                      disabled={busy || offline || filtered.length === 0}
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
              {filtered.map((r) => (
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
                  <td>{statusMap[r.status].label}</td>
                  <td>
                    <span className={`review-state review-state-${r.reviewStatus}`}>
                      {reviewStatusLabels[r.reviewStatus] || '未审核'}
                    </span>
                    <EvidenceTip raceId={r.id} onResolved={(updated) => setRows(list => list.map(row => row.id === r.id ? updated : row))} />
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
          {!filtered.length && (
            <div className="table-empty">没有符合条件的赛事记录</div>
          )}
        </div>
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
