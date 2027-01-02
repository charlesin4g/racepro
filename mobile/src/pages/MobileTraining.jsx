import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import MobileBottomBar from '../components/MobileBottomBar.jsx'
import MobileConfirmDialog from '../components/MobileConfirmDialog.jsx'
import MobileTrainingCalendar from '../components/mobile-training-calendar.jsx'
import MobileTrainingForm from '../components/mobile-training-form.jsx'
import MobileTrainingList from '../components/mobile-training-list.jsx'
import MobileTrainingWeeks from '../components/mobile-training-weeks.jsx'
import {
  IconAlert,
  IconCalendarView,
  IconChartView,
  IconListView,
  IconPlus,
  IconTrainingBadge,
} from '../components/mobile-training-icons.jsx'
import { useMobileAuth } from '../auth'
import { useDocumentTitle } from '../useDocumentTitle'
import {
  formatAverageRpe,
  formatDistance,
  formatDuration,
  summarizeTrainings,
  todayISO,
  trainingTypeMeta,
} from '../../../shared/trainings.js'
import { weekInfo, weekLabel } from '../../../shared/trainingCalendar.js'
import { gearItemsFrom } from '../../../shared/gear.js'
import {
  TRAINING_RANGES,
  TRAINING_TYPE_FILTER_OPTIONS,
  TRAINING_VIEWS,
  applySavedTraining,
  buildTrainingQuery,
  filterTrainingsByType,
  parseTrainingQuery,
  removeSavedTraining,
  visibleTrainings,
} from '../trainingView.js'
import {
  createTraining,
  deleteTraining,
  fetchGearItems,
  fetchTrainings,
  updateTraining,
} from '../trainingApi.js'
import '../mobile-training.css'

const VIEW_ICONS = {
  calendar: IconCalendarView,
  list: IconListView,
  summary: IconChartView,
}

export default function MobileTraining() {
  const { session, isLoggedIn } = useMobileAuth()
  const navigate = useNavigate()
  useDocumentTitle('训练管理')
  const [searchParams, setSearchParams] = useSearchParams()
  const { view, range, type, week } = parseTrainingQuery(searchParams)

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
  const deletingRef = useRef(false)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  // 一次拉取全部记录，日期范围/类型/周下钻都在前端筛选：筛选无结果时能明确提示「清除筛选」，
  // 日历与周汇总也不会因服务端裁剪而丢失可回看的历史周（与 PC 一致）。
  const loadItems = useCallback(async () => {
    const list = await fetchTrainings()
    return Array.isArray(list) ? list : []
  }, [])

  useEffect(() => {
    if (!isLoggedIn) return undefined
    let active = true
    setLoading(true)
    setError('')
    loadItems().then(
      (list) => { if (active) setItems(list) },
      (err) => { if (active) setError(err?.message || '训练记录加载失败，请稍后重试。') },
    ).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [isLoggedIn, reloadKey, loadItems])

  // 装备下拉：整页加载一次；失败不阻塞训练记录与保存，仅在抽屉内给出轻提示。
  const loadGear = useCallback(async () => {
    setGearLoading(true)
    setGearError('')
    try {
      const data = await fetchGearItems()
      if (mounted.current) setGearItems(gearItemsFrom(data))
    } catch (err) {
      if (mounted.current) setGearError(err?.message || '装备列表加载失败，请稍后重试。')
    } finally {
      if (mounted.current) setGearLoading(false)
    }
  }, [])

  useEffect(() => {
    if (isLoggedIn) loadGear()
  }, [isLoggedIn, loadGear])

  useEffect(() => {
    if (!notice) return undefined
    const timer = setTimeout(() => setNotice(''), 3000)
    return () => clearTimeout(timer)
  }, [notice])

  const filtered = useMemo(
    () => visibleTrainings(items, { view, range, type, week }),
    [items, view, range, type, week],
  )
  // 周汇总统计全部日期的打卡（只受类型筛选影响），不因日期范围筛选结果为空而整体隐藏。
  const summaryItems = useMemo(() => filterTrainingsByType(items, type), [items, type])
  const thisWeek = useMemo(() => {
    const info = weekInfo(todayISO())
    return summarizeTrainings(items.filter((item) => item.date >= info.start && item.date <= info.end))
  }, [items])
  const weekDrillInfo = view === 'list' && week ? weekInfo(week) : null
  const filteredIdle = view !== 'summary' && !loading && !error &&
    filtered.length === 0 && items.length > 0 && !weekDrillInfo

  function setQuery(patch) {
    const query = buildTrainingQuery({ view, range, type, week, ...patch })
    setSearchParams(query ? new URLSearchParams(query) : new URLSearchParams(), { replace: true })
  }

  function drillWeek(weekKey) {
    // 周柱下钻：切到列表视图并按该自然周筛选（清掉日期范围，保留类型筛选）。
    setQuery({ view: 'list', week: weekKey, range: 'all' })
  }

  function handleTab(value) {
    if (value === 'training') return
    if (value === 'trail') navigate('/')
    else if (value === 'marathon') navigate('/?type=marathon')
    else if (value === 'saved') navigate('/my-races')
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
      setItems((previous) => applySavedTraining(previous, saved, editingId))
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
    if (!target || deletingRef.current) return
    deletingRef.current = true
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
      deletingRef.current = false
      if (mounted.current) setDeleting(false)
    }
    if (!deleted) return
    if (mounted.current) {
      setItems((previous) => removeSavedTraining(previous, target.id))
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

  if (session.loading) {
    return (
      <section className="mobile-empty-state" role="status">
        <h1 className="mobile-sr-only">训练管理</h1>
        正在检查登录状态…
      </section>
    )
  }

  if (!isLoggedIn) return <Navigate to="/login" replace />

  return (
    <div className="mobile-list-page mobile-training-page">
      <section className="mobile-training-hero" aria-labelledby="m-training-title">
        <div className="mobile-training-hero-text">
          <p className="mobile-training-eyebrow">
            <IconTrainingBadge size={13} /> RacePro · 训练管理
          </p>
          <h1 id="m-training-title" className="mobile-training-title">训练管理</h1>
          <p className="mobile-training-sub">手动记录每一次训练，日历、列表与周汇总一屏回看。</p>
        </div>
        <dl className="mobile-training-hero-stats" aria-label="本周训练概览">
          <div className="mobile-training-stat">
            <dt>本周次数</dt>
            <dd>{thisWeek.count}</dd>
          </div>
          <div className="mobile-training-stat">
            <dt>本周距离</dt>
            <dd>{formatDistance(thisWeek.distanceKm)}</dd>
          </div>
          <div className="mobile-training-stat">
            <dt>本周时长</dt>
            <dd>{formatDuration(thisWeek.durationMin)}</dd>
          </div>
          <div className="mobile-training-stat">
            <dt>平均 RPE</dt>
            <dd>{formatAverageRpe(thisWeek.averageRpe)}</dd>
          </div>
        </dl>
        <button
          type="button"
          className="mobile-btn is-primary mobile-training-add-btn"
          onClick={() => openCreate(todayISO())}
        >
          <IconPlus size={16} /> 手动打卡
        </button>
      </section>

      <div className="mobile-training-toolbar">
        <div className="mobile-training-seg mobile-training-view-seg" role="group" aria-label="视图切换">
          {TRAINING_VIEWS.map((item) => {
            const Icon = VIEW_ICONS[item.key]
            return (
              <button
                key={item.key}
                type="button"
                className={view === item.key ? 'is-on' : ''}
                aria-pressed={view === item.key}
                onClick={() => setQuery({ view: item.key, week: item.key === 'list' ? week : '' })}
              >
                <Icon size={14} /> {item.label}
              </button>
            )
          })}
        </div>
        <div className="mobile-training-filter-row">
          <div className="mobile-training-seg" role="group" aria-label="日期范围">
            {TRAINING_RANGES.map((item) => (
              <button
                key={item.key}
                type="button"
                className={range === item.key ? 'is-on' : ''}
                aria-pressed={range === item.key}
                onClick={() => setQuery({ range: item.key, week: '' })}
              >
                {item.label}
              </button>
            ))}
          </div>
          <label className="mobile-training-type-filter">
            <span className="mobile-sr-only">训练类型筛选</span>
            <select value={type} onChange={(event) => setQuery({ type: event.target.value })}>
              {TRAINING_TYPE_FILTER_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {notice && (
        <p className="mobile-training-notice" role="status" aria-live="polite">{notice}</p>
      )}

      {error ? (
        <section className="mobile-empty-state" role="alert">
          <p><IconAlert size={16} /> {error}</p>
          <button
            type="button"
            className="mobile-btn is-primary"
            onClick={() => setReloadKey((value) => value + 1)}
          >
            重新加载
          </button>
        </section>
      ) : loading ? (
        <section className="mobile-empty-state" role="status" aria-live="polite">
          正在加载训练…
        </section>
      ) : filteredIdle ? (
        <section className="mobile-empty-state">
          <p>没有符合筛选条件的训练记录。</p>
          <button
            type="button"
            className="mobile-btn is-primary"
            onClick={() => setQuery({ range: 'all', type: 'all', week: '' })}
          >
            清除筛选
          </button>
        </section>
      ) : view === 'calendar' ? (
        <MobileTrainingCalendar
          items={filtered}
          month={month}
          onMonthChange={setMonth}
          onEdit={openEdit}
          onAddDate={openCreate}
        />
      ) : view === 'list' ? (
        <>
          {weekDrillInfo && (
            <div className="mobile-training-week-drill" role="status">
              <span>当前筛选：{weekLabel(weekDrillInfo)}</span>
              <button
                type="button"
                className="mobile-training-row-btn"
                onClick={() => setQuery({ week: '' })}
              >
                清除周筛选
              </button>
            </div>
          )}
          <MobileTrainingList
            items={filtered}
            loading={loading}
            onEdit={openEdit}
            onDelete={setPendingDelete}
            emptyText={weekDrillInfo ? '该周没有训练记录。' : undefined}
          />
        </>
      ) : (
        <MobileTrainingWeeks items={summaryItems} loading={loading} onDrillWeek={drillWeek} />
      )}

      <MobileTrainingForm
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

      <MobileConfirmDialog
        open={Boolean(pendingDelete)}
        title="删除训练记录"
        description={pendingDelete
          ? `确定删除 ${pendingDelete.date} 的${trainingTypeMeta(pendingDelete.type).sentenceLabel}打卡吗？删除后不可恢复。`
          : ''}
        confirmLabel={deleting ? '删除中…' : '确认删除'}
        cancelLabel="取消"
        danger
        onCancel={() => { if (!deleting) setPendingDelete(null) }}
        onConfirm={confirmDelete}
      />

      <MobileConfirmDialog
        open={pendingDiscard}
        title="放弃未保存的改动？"
        description="关闭后本次填写的内容不会保存。"
        confirmLabel="放弃改动"
        cancelLabel="继续编辑"
        danger
        onCancel={() => setPendingDiscard(false)}
        onConfirm={() => { setPendingDiscard(false); closeDrawer() }}
      />

      <MobileBottomBar
        value="training"
        onValueChange={handleTab}
        onSearchSubmit={(value) =>
          navigate(value.trim() ? `/?q=${encodeURIComponent(value.trim())}` : '/')
        }
      />
    </div>
  )
}
