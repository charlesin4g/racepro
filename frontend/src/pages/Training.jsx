import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  IconAlert,
  IconCalendar,
  IconChart,
  IconEdit,
  IconList,
  IconPlus,
  IconRunner,
  IconTrash,
} from '../components/Icons'
import ConfirmDialog from '../components/ConfirmDialog'
import TrainingDrawer from '../components/TrainingDrawer'
import TrainingStatsPanel from '../components/TrainingStatsPanel'
import {
  TRAINING_TYPES,
  createTraining,
  deleteTraining,
  fetchTrainings,
  formatAverageRpe,
  formatDistance,
  formatDuration,
  sortedByDateDesc,
  summarizeTrainings,
  todayISO,
  trainingTypeMeta,
  updateTraining,
} from '../data/trainings'
import { gearItemsFrom, listGear } from '../data/gear'
import {
  WEEKDAY_LABELS,
  filterTrainings,
  formatDateLabel,
  groupByDate,
  groupByWeek,
  monthGrid,
  monthItems,
  monthLabel,
  weekInfo,
  weekLabel,
} from '../data/trainingCalendar'

const VIEWS = [
  { key: 'calendar', label: '日历', icon: IconCalendar },
  { key: 'list', label: '列表', icon: IconList },
  { key: 'summary', label: '周汇总', icon: IconChart },
]
const RANGES = [
  { key: 'week', label: '本周' },
  { key: 'month', label: '本月' },
  { key: 'all', label: '全部' },
]

export function parseTrainingQuery(hash = '') {
  const query = String(hash || '').includes('?') ? String(hash).split('?')[1] : ''
  const params = new URLSearchParams(query)
  const view = VIEWS.some((item) => item.key === params.get('view')) ? params.get('view') : 'calendar'
  const range = RANGES.some((item) => item.key === params.get('range')) ? params.get('range') : 'all'
  const type = TRAINING_TYPES.some((item) => item.value === params.get('type')) ? params.get('type') : 'all'
  return { view, range, type }
}

function TrainingCalendar({ items, month, onMonthChange, onEdit, onAddDate }) {
  const weeks = monthGrid(month.year, month.month)
  const byDate = monthItems(items)
  function shift(delta) {
    const index = month.year * 12 + (month.month - 1) + delta
    onMonthChange({ year: Math.floor(index / 12), month: (index % 12) + 1 })
  }
  function backToToday() {
    const today = todayISO()
    onMonthChange({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) })
  }
  return (
    <section className="panel training-panel" aria-label="训练日历">
      <div className="training-calendar-head">
        <button type="button" className="btn sm" onClick={() => shift(-1)} aria-label="上个月">‹</button>
        <h2>{monthLabel(month.year, month.month)}</h2>
        <button type="button" className="btn sm" onClick={() => shift(1)} aria-label="下个月">›</button>
        <button type="button" className="btn sm" onClick={backToToday}>回到本月</button>
      </div>
      <div className="training-calendar">
        <div className="training-calendar-row training-calendar-weekdays">
          {WEEKDAY_LABELS.map((label) => <span key={label} className="training-calendar-weekday">{label}</span>)}
        </div>
        {weeks.map((week, index) => (
          <div key={index} className="training-calendar-row">
            {week.map((date, cellIndex) => (
              <div key={date || `empty-${cellIndex}`} className={`training-day${date ? '' : ' empty'}`} data-date={date || undefined}>
                {date && (
                  <>
                    <div className="training-day-head">
                      <span className="training-day-num">{Number(date.slice(8))}</span>
                      <button
                        type="button"
                        className="training-day-add"
                        onClick={() => onAddDate(date)}
                        aria-label={`在 ${date} 手动打卡`}
                        title={`在 ${date} 手动打卡`}
                      >
                        <IconPlus size={12} />
                      </button>
                    </div>
                    <div className="training-day-items">
                      {(byDate.get(date) || []).map((item) => {
                        const meta = trainingTypeMeta(item.type)
                        const gearName = String(item.gearName ?? '').trim()
                        const detail = [
                          item.distanceKm !== null && item.distanceKm !== undefined && item.distanceKm !== ''
                            ? `${Number(item.distanceKm).toFixed(2)}k` : '',
                          item.rpe !== null && item.rpe !== undefined && item.rpe !== ''
                            ? `RPE ${item.rpe}` : '',
                        ].filter(Boolean).join(' · ')
                        return (
                          <button
                            key={item.id}
                            type="button"
                            className="training-chip"
                            onClick={() => onEdit(item)}
                            aria-label={`编辑 ${date} 的${meta.sentenceLabel}打卡${detail ? '：' + detail : ''}${gearName ? `，装备 ${gearName}` : ''}`}
                          >
                            <span className={`training-dot training-dot-${meta.tone}`} aria-hidden="true" />
                            <span className="training-chip-type">{meta.label}</span>
                            {detail && <span className="training-chip-value">{detail}</span>}
                            {gearName && <span className="training-chip-gear">{gearName}</span>}
                          </button>
                        )
                      })}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
    </section>
  )
}

function TrainingList({ items, loading, onEdit, onDelete }) {
  const groups = groupByDate(sortedByDateDesc(items))
  if (!groups.length) {
    return (
      <section className="panel training-panel" aria-label="训练记录列表">
        <div className="empty-list">
          <p>{loading ? '正在加载训练…' : '还没有训练记录，先手动打卡一次吧。'}</p>
        </div>
      </section>
    )
  }
  return (
    <section className="panel training-panel" aria-label="训练记录列表">
      {groups.map((group) => (
        <div key={group.date} className="training-list-group">
          <h3>{formatDateLabel(group.date)}</h3>
          <ul className="training-list" role="list">
            {group.entries.map((item) => {
              const meta = trainingTypeMeta(item.type)
              const gearName = String(item.gearName ?? '').trim()
              const details = [
                item.distanceKm !== null && item.distanceKm !== undefined && item.distanceKm !== ''
                  ? `${Number(item.distanceKm).toFixed(2)} km` : '',
                item.durationMin !== null && item.durationMin !== undefined && item.durationMin !== ''
                  ? formatDuration(item.durationMin) : '',
                item.elevationGainM !== null && item.elevationGainM !== undefined && item.elevationGainM !== ''
                  ? `+${item.elevationGainM} m` : '',
                item.rpe !== null && item.rpe !== undefined && item.rpe !== '' ? `RPE ${item.rpe}` : '',
              ].filter(Boolean).join(' · ')
              return (
                <li key={item.id} className="training-list-item">
                  <div className="training-list-main">
                    <div className="training-list-summary">
                      <span className={`pill ${meta.tone}`}>{meta.label}</span>
                      <span className="training-list-details">{details || '无距离/时长数据'}</span>
                    </div>
                    {item.notes && <p className="training-list-notes">{item.notes}</p>}
                    {gearName && <p className="training-list-gear">装备：{gearName}</p>}
                  </div>
                  <div className="training-list-actions">
                    <button type="button" className="btn sm" onClick={() => onEdit(item)}>
                      <IconEdit size={14} /> 编辑
                    </button>
                    <button type="button" className="btn sm training-delete-btn" onClick={() => onDelete(item)}>
                      <IconTrash size={14} /> 删除
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </section>
  )
}

function TrainingWeeks({ items, loading, statsItems }) {
  const weeks = groupByWeek(items)
  const stats = <TrainingStatsPanel items={statsItems ?? items} />
  if (!weeks.length) {
    return (
      <section className="panel training-panel" aria-label="训练周汇总">
        <div className="empty-list">
          <p>{loading ? '正在加载训练…' : '还没有训练记录，先手动打卡一次吧。'}</p>
        </div>
        {stats}
      </section>
    )
  }
  return (
    <section className="panel training-panel" aria-label="训练周汇总">
      {stats}
      <ul className="training-week-list" role="list">
        {weeks.map(({ info, items: weekItems }) => {
          const summary = summarizeTrainings(weekItems)
          return (
            <li key={info.key} className="training-week-card">
              <h3>{weekLabel(info)}</h3>
              <div className="training-week-stats">
                <span><strong>{summary.count}</strong> 次</span>
                <span><strong>{formatDistance(summary.distanceKm)}</strong></span>
                <span><strong>{formatDuration(summary.durationMin)}</strong></span>
                <span>平均 RPE <strong>{formatAverageRpe(summary.averageRpe)}</strong></span>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export default function Training() {
  const location = useLocation()
  const navigate = useNavigate()
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [drawer, setDrawer] = useState(null)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [drawerError, setDrawerError] = useState('')
  const [pendingDelete, setPendingDelete] = useState(null)
  const [pendingDiscard, setPendingDiscard] = useState(false)
  const [notice, setNotice] = useState('')
  const [gearItems, setGearItems] = useState([])
  const [gearLoading, setGearLoading] = useState(false)
  const [gearError, setGearError] = useState('')
  const [month, setMonth] = useState(() => {
    const today = todayISO()
    return { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) }
  })
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const { view, range, type } = parseTrainingQuery(location.hash)

  // 一次拉取全部记录，日期范围与类型筛选在前端完成：这样筛选无结果时能明确提示「清除筛选」，
  // 日历与周汇总也不会因为服务端裁剪而丢失可回看的历史周。
  const loadItems = useCallback(async () => {
    const list = await fetchTrainings()
    return Array.isArray(list) ? list : []
  }, [])

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    loadItems().then(
      (list) => { if (active) setItems(list) },
      (err) => { if (active) setError(err?.message || '训练记录加载失败，请稍后重试。') },
    ).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [reloadKey, loadItems])

  // 装备下拉数据：整页加载一次；失败不阻塞训练记录与保存，仅在抽屉内给出轻提示。
  const loadGear = useCallback(async () => {
    setGearLoading(true)
    setGearError('')
    try {
      const data = await listGear()
      if (mounted.current) setGearItems(gearItemsFrom(data))
    } catch (err) {
      if (mounted.current) setGearError(err?.message || '装备列表加载失败，请稍后重试。')
    } finally {
      if (mounted.current) setGearLoading(false)
    }
  }, [])

  useEffect(() => {
    loadGear()
  }, [loadGear])

  useEffect(() => {
    if (!notice) return undefined
    const timer = setTimeout(() => setNotice(''), 3000)
    return () => clearTimeout(timer)
  }, [notice])

  const filtered = useMemo(() => filterTrainings(items, { range, type }), [items, range, type])
  // 周汇总统计全部日期的打卡（只受类型筛选影响），不因日期范围筛选结果为空而整体隐藏。
  const summaryItems = useMemo(
    () => items.filter((item) => type === 'all' || item.type === type),
    [items, type],
  )
  const filteredIdle = view !== 'summary' && !loading && filtered.length === 0 && items.length > 0
  const thisWeek = useMemo(() => {
    const info = weekInfo(todayISO())
    return summarizeTrainings(items.filter((item) => item.date >= info.start && item.date <= info.end))
  }, [items])

  function setQuery(patch) {
    const params = new URLSearchParams()
    const next = { view, range, type, ...patch }
    if (next.view !== 'calendar') params.set('view', next.view)
    if (next.range !== 'all') params.set('range', next.range)
    if (next.type !== 'all') params.set('type', next.type)
    const query = params.toString()
    navigate(query ? `/#training?${query}` : '/#training', { replace: true })
  }

  function openCreate(date = '') {
    setDrawerError('')
    setDrawer({ record: null, initialDate: date || todayISO() })
  }

  function openEdit(record) {
    setDrawerError('')
    setDrawer({ record, initialDate: record.date || '' })
  }

  function closeDrawer() {
    setDrawer(null)
    setPendingDiscard(false)
    setDrawerError('')
  }

  async function refresh() {
    const list = await loadItems()
    if (mounted.current) setItems(list)
  }

  async function save(payload) {
    if (!drawer) return
    const editingId = drawer.record?.id ?? null
    setSaving(true)
    setDrawerError('')
    let saved
    try {
      saved = editingId ? await updateTraining(editingId, payload) : await createTraining(payload)
    } catch (err) {
      if (mounted.current) {
        setDrawerError(err?.message || '保存失败，请稍后重试。')
        setSaving(false)
      }
      return
    }
    // 写入已成功：先用服务端返回记录同步本地列表并关闭抽屉，刷新失败只做非阻断提示，避免重复提交。
    if (mounted.current) {
      if (saved && typeof saved === 'object') {
        setItems((previous) => {
          if (editingId) {
            return previous.map((item) => (item.id === editingId ? { ...item, ...saved } : item))
          }
          if (saved.id === undefined || saved.id === null) return previous
          return previous.some((item) => item.id === saved.id) ? previous : [...previous, saved]
        })
      }
      closeDrawer()
      setNotice('训练已保存。')
      setSaving(false)
    }
    loadGear()
    try {
      await refresh()
    } catch {
      if (mounted.current) setNotice('训练已保存，但列表刷新失败，请稍后重新加载。')
    }
  }

  async function confirmDelete() {
    const target = pendingDelete
    if (!target) return
    setDeleting(true)
    let deleted = false
    try {
      await deleteTraining(target.id)
      deleted = true
    } catch (err) {
      if (mounted.current) {
        setPendingDelete(null)
        setError(err?.message || '删除失败，请稍后重试。')
      }
    } finally {
      if (mounted.current) setDeleting(false)
    }
    if (!deleted) return
    if (mounted.current) {
      setItems((previous) => previous.filter((item) => item.id !== target.id))
      setPendingDelete(null)
      if (drawer?.record?.id === target.id) closeDrawer()
      setNotice('训练已删除。')
    }
    loadGear()
    try {
      await refresh()
    } catch {
      if (mounted.current) setNotice('训练已删除，但列表刷新失败，请稍后重新加载。')
    }
  }

  return (
    <>
      <section className="hero training-hero">
        <div>
          <span className="eyebrow"><IconRunner size={12} /> RacePro · 训练管理</span>
          <h1>训练管理</h1>
          <p>手动记录每一次训练，日历、列表与周汇总一屏回看。</p>
        </div>
        <div className="stats">
          <div className="stat"><div className="n">{thisWeek.count}</div><div className="l">本周次数</div></div>
          <div className="stat"><div className="n">{formatDistance(thisWeek.distanceKm)}</div><div className="l">本周距离</div></div>
          <div className="stat"><div className="n">{formatDuration(thisWeek.durationMin)}</div><div className="l">本周时长</div></div>
          <div className="stat"><div className="n">{formatAverageRpe(thisWeek.averageRpe)}</div><div className="l">平均 RPE</div></div>
        </div>
        <button type="button" className="btn primary training-add-btn" onClick={() => openCreate(todayISO())}>
          <IconPlus size={16} /> 手动打卡
        </button>
      </section>

      <div className="training-toolbar">
        <div className="seg seg-type" role="group" aria-label="视图切换">
          {VIEWS.map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.key}
                type="button"
                className={view === item.key ? 'on' : ''}
                aria-pressed={view === item.key}
                onClick={() => setQuery({ view: item.key })}
              >
                <Icon size={14} /> {item.label}
              </button>
            )
          })}
        </div>
        <div className="seg" role="group" aria-label="日期范围">
          {RANGES.map((item) => (
            <button
              key={item.key}
              type="button"
              className={range === item.key ? 'on' : ''}
              aria-pressed={range === item.key}
              onClick={() => setQuery({ range: item.key })}
            >
              {item.label}
            </button>
          ))}
        </div>
        <label className="training-type-filter">
          <span className="visually-hidden">训练类型筛选</span>
          <select value={type} onChange={(event) => setQuery({ type: event.target.value })}>
            <option value="all">全部类型</option>
            {TRAINING_TYPES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
      </div>

      {notice && <p className="training-notice" role="status" aria-live="polite">{notice}</p>}

      {error ? (
        <section className="empty-list" role="alert">
          <p><IconAlert size={16} /> {error}</p>
          <button type="button" className="btn primary" onClick={() => setReloadKey((value) => value + 1)}>重新加载</button>
        </section>
      ) : loading ? (
        <section className="empty-state" role="status" aria-live="polite">正在加载训练…</section>
      ) : filteredIdle ? (
        <section className="empty-list">
          <p>没有符合筛选条件的训练记录。</p>
          <button type="button" className="btn primary" onClick={() => setQuery({ range: 'all', type: 'all' })}>清除筛选</button>
        </section>
      ) : view === 'calendar' ? (
        <TrainingCalendar items={filtered} month={month} onMonthChange={setMonth} onEdit={openEdit} onAddDate={openCreate} />
      ) : view === 'list' ? (
        <TrainingList items={filtered} loading={loading} onEdit={openEdit} onDelete={setPendingDelete} />
      ) : (
        <TrainingWeeks items={summaryItems} loading={loading} statsItems={summaryItems} />
      )}

      <TrainingDrawer
        open={Boolean(drawer)}
        record={drawer?.record || null}
        initialDate={drawer?.initialDate || ''}
        saving={saving}
        deleting={deleting}
        serverError={drawerError}
        gearItems={gearItems}
        gearLoading={gearLoading}
        gearError={gearError}
        onClose={closeDrawer}
        onSave={save}
        onDelete={(item) => setPendingDelete(item)}
        onRequestDiscard={() => setPendingDiscard(true)}
        keyboardDisabled={Boolean(pendingDelete) || pendingDiscard}
      />

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        id="training-delete-confirm"
        title="删除训练记录"
        description={pendingDelete ? `确定删除 ${pendingDelete.date} 的${trainingTypeMeta(pendingDelete.type).sentenceLabel}打卡吗？删除后不可恢复。` : ''}
        confirmLabel={deleting ? '删除中…' : '确认删除'}
        cancelLabel="取消"
        busy={deleting}
        danger
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
      />

      <ConfirmDialog
        open={pendingDiscard}
        id="training-discard-confirm"
        title="放弃未保存的改动？"
        description="关闭后本次填写的内容不会保存。"
        confirmLabel="放弃改动"
        cancelLabel="继续编辑"
        danger
        onCancel={() => setPendingDiscard(false)}
        onConfirm={() => { setPendingDiscard(false); closeDrawer() }}
      />
    </>
  )
}
