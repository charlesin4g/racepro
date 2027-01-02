import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import MobileConfirmDialog from '../components/MobileConfirmDialog.jsx'
import MobileGearCard from '../components/mobile-gear-card.jsx'
import MobileGearForm from '../components/mobile-gear-form.jsx'
import {
  IconGearAlert,
  IconGearBadge,
  IconGearChevronRight,
  IconGearPlus,
} from '../components/mobile-gear-icons.jsx'
import { useMobileAuth } from '../auth'
import { useDocumentTitle } from '../useDocumentTitle'
import { filterGear, formatUsageKm, gearItemsFrom } from '../../../shared/gear.js'
import {
  GEAR_CATEGORY_FILTER_OPTIONS,
  GEAR_STATUS_FILTER_OPTIONS,
  summarizeGearList,
} from '../gearView.js'
import { createGear, fetchGearList, updateGear } from '../gearApi.js'
import '../mobile-gear.css'

// 装备管理列表（/gear）：一次拉全量，类别/状态筛选与「退役装备」折叠在本地用 shared/gear.js
// 的 filterGear 完成（默认只看在用）；点卡片进入 /gear/:id 详情；新建/编辑走全屏底部抽屉。
export default function MobileGear() {
  const { session, isLoggedIn } = useMobileAuth()
  const navigate = useNavigate()
  useDocumentTitle('装备管理')

  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [category, setCategory] = useState('all')
  const [status, setStatus] = useState('active')
  const [retiredOpen, setRetiredOpen] = useState(false)
  const [drawer, setDrawer] = useState(null)
  const [saving, setSaving] = useState(false)
  const [drawerError, setDrawerError] = useState('')
  const [pendingDiscard, setPendingDiscard] = useState(false)
  const [notice, setNotice] = useState('')
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [])

  useEffect(() => {
    if (!isLoggedIn) return undefined
    let active = true
    setLoading(true)
    setError('')
    fetchGearList().then((data) => {
      if (active) setItems(gearItemsFrom(data))
    }, (err) => {
      if (active) setError(err?.message || '装备列表加载失败，请稍后重试。')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [isLoggedIn, reloadKey])

  useEffect(() => {
    if (!notice) return undefined
    const timer = setTimeout(() => setNotice(''), 3000)
    return () => clearTimeout(timer)
  }, [notice])

  const refresh = useCallback(async () => {
    const data = await fetchGearList()
    if (mounted.current) setItems(gearItemsFrom(data))
  }, [])

  const { primary, retired } = useMemo(
    () => filterGear(items, { category, status }),
    [items, category, status],
  )
  const hasVisibleResults = primary.length > 0 || retired.length > 0
  const summary = useMemo(() => summarizeGearList(items), [items])

  function openDetail(gear) {
    navigate(`/gear/${encodeURIComponent(String(gear.id))}`)
  }

  function openCreate() {
    setDrawerError('')
    setDrawer({ record: null })
  }

  function closeDrawer() {
    setDrawer(null)
    setPendingDiscard(false)
    setDrawerError('')
  }

  function clearFilters() {
    setCategory('all')
    setStatus('active')
    setRetiredOpen(false)
  }

  async function save(payload) {
    if (!drawer) return
    setSaving(true)
    setDrawerError('')
    try {
      if (drawer.record) await updateGear(drawer.record.id, payload)
      else await createGear(payload)
    } catch (err) {
      if (mounted.current) {
        setDrawerError(err?.message || '保存失败，请稍后重试。')
        setSaving(false)
      }
      return
    }
    if (mounted.current) {
      closeDrawer()
      setNotice('装备已保存。')
      setSaving(false)
    }
    try {
      await refresh()
    } catch {
      if (mounted.current) setNotice('装备已保存，但列表刷新失败，请稍后重新加载。')
    }
  }

  if (session.loading) {
    return (
      <section className="mobile-empty-state" role="status" aria-label="装备管理">
        <h1 className="mobile-sr-only">装备管理</h1>
        正在检查登录状态…
      </section>
    )
  }

  if (!isLoggedIn) return <Navigate to="/login" replace />

  return (
    <div className="mobile-list-page mobile-gear-page" role="region" aria-label="装备管理">
      <section className="mobile-gear-hero" aria-labelledby="m-gear-title">
        <div className="mobile-gear-hero-text">
          <p className="mobile-gear-eyebrow">
            <IconGearBadge size={13} /> RacePro · 装备管理
          </p>
          <h1 id="m-gear-title" className="mobile-gear-title">装备管理</h1>
          <p className="mobile-gear-sub">
            记录跑鞋、背包、头灯等装备的里程与寿命，训练和成绩都能关联到具体装备。
          </p>
        </div>
        <dl className="mobile-gear-hero-stats" aria-label="装备概览">
          <div className="mobile-gear-stat">
            <dt>在用装备</dt>
            <dd>{summary.activeCount}</dd>
          </div>
          <div className="mobile-gear-stat">
            <dt>累计里程</dt>
            <dd>{formatUsageKm(summary.totalKm)}</dd>
          </div>
          <div className="mobile-gear-stat">
            <dt>接近/建议更换</dt>
            <dd>{summary.dueCount}</dd>
          </div>
        </dl>
        <button
          type="button"
          className="mobile-btn is-primary mobile-gear-add-btn"
          onClick={openCreate}
        >
          <IconGearPlus size={16} /> 新建装备
        </button>
      </section>

      {!error && !loading && items.length > 0 && (
        <div className="mobile-gear-toolbar">
          <label className="mobile-gear-filter">
            <span className="mobile-sr-only">装备类别筛选</span>
            <select
              value={category}
              aria-label="装备类别筛选"
              onChange={(event) => setCategory(event.target.value)}
            >
              {GEAR_CATEGORY_FILTER_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <label className="mobile-gear-filter">
            <span className="mobile-sr-only">装备状态筛选</span>
            <select
              value={status}
              aria-label="装备状态筛选"
              onChange={(event) => {
                setStatus(event.target.value)
                setRetiredOpen(false)
              }}
            >
              {GEAR_STATUS_FILTER_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
        </div>
      )}

      {notice && (
        <p className="mobile-gear-notice" role="status" aria-live="polite">{notice}</p>
      )}

      {error ? (
        <section className="mobile-empty-state" role="alert">
          <p><IconGearAlert size={16} /> {error}</p>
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
          正在加载装备…
        </section>
      ) : items.length === 0 ? (
        <section className="mobile-empty-state mobile-gear-empty">
          <p>还没有装备，先把常用的跑鞋、背包或头灯加进来吧。</p>
          <button type="button" className="mobile-btn is-primary" onClick={openCreate}>
            <IconGearPlus size={15} /> 新建装备
          </button>
        </section>
      ) : !hasVisibleResults ? (
        <section className="mobile-empty-state">
          <p>没有符合当前筛选条件的装备。</p>
          <button type="button" className="mobile-btn is-primary" onClick={clearFilters}>
            清除筛选
          </button>
        </section>
      ) : (
        <>
          {primary.length > 0 && (
            <div className="mobile-gear-grid">
              {primary.map((gear) => (
                <MobileGearCard key={gear.id} gear={gear} onOpen={openDetail} />
              ))}
            </div>
          )}
          {retired.length > 0 && (
            <section className="mobile-gear-retired" aria-label="退役装备">
              <button
                type="button"
                className="mobile-gear-retired-toggle"
                aria-expanded={retiredOpen}
                aria-controls="mobile-gear-retired-list"
                onClick={() => setRetiredOpen((value) => !value)}
              >
                <IconGearChevronRight size={14} />
                退役装备（{retired.length}）
              </button>
              {retiredOpen && (
                <div id="mobile-gear-retired-list" className="mobile-gear-grid mobile-gear-grid-retired">
                  {retired.map((gear) => (
                    <MobileGearCard key={gear.id} gear={gear} onOpen={openDetail} />
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}

      <MobileGearForm
        open={Boolean(drawer)}
        record={drawer?.record || null}
        saving={saving}
        serverError={drawerError}
        keyboardDisabled={pendingDiscard}
        onClose={closeDrawer}
        onSave={save}
        onRequestDiscard={() => setPendingDiscard(true)}
      />

      <MobileConfirmDialog
        open={pendingDiscard}
        title="放弃未保存的改动？"
        description="关闭后本次填写的内容不会保存。"
        confirmLabel="放弃改动"
        cancelLabel="继续编辑"
        danger
        onCancel={() => setPendingDiscard(false)}
        onConfirm={() => {
          setPendingDiscard(false)
          closeDrawer()
        }}
      />
    </div>
  )
}
