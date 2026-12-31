import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import MobileConfirmDialog from '../components/MobileConfirmDialog.jsx'
import MobileGearForm from '../components/mobile-gear-form.jsx'
import MobileGearProgress from '../components/mobile-gear-progress.jsx'
import {
  IconGearAlert,
  IconGearArrowLeft,
  IconGearBadge,
  IconGearEdit,
  IconGearTrash,
} from '../components/mobile-gear-icons.jsx'
import { useMobileAuth } from '../auth'
import { useDocumentTitle } from '../useDocumentTitle'
import {
  gearRecordPayload,
  sortUsageItems,
} from '../../../shared/gear.js'
import {
  deleteGearConfirmText,
  formatElevationM,
  formatPriceCny,
  gearCardMeta,
  gearDetailErrorInfo,
  gearDetailStats,
  gearProgressView,
  lifespanElevationText,
  lifespanKmText,
  nextStatusAction,
  parseGearIdParam,
  usageItemView,
} from '../gearView.js'
import { deleteGear, fetchGearUsage, updateGear } from '../gearApi.js'
import '../mobile-gear.css'

function UsageItem({ entry }) {
  const view = usageItemView(entry)
  return (
    <li className="mobile-gear-usage-item">
      <div className="mobile-gear-usage-main">
        <div className="mobile-gear-usage-line">
          <span className={`mobile-gear-pill is-${view.pillTone}`}>{view.pillLabel}</span>
          <span className="mobile-gear-usage-date">{view.date}</span>
          {view.title && <span className="mobile-gear-usage-title">{view.title}</span>}
          {view.statusLabel && (
            <span className={`mobile-gear-pill is-${view.statusTone}`}>{view.statusLabel}</span>
          )}
        </div>
        <p className="mobile-gear-usage-detail">
          {view.kindLabel} · {view.details}
        </p>
        {view.notes && <p className="mobile-gear-usage-notes">{view.notes}</p>}
      </div>
      {!view.counted && (
        <span className="mobile-gear-pill is-s mobile-gear-usage-uncounted">不计入累计</span>
      )}
    </li>
  )
}

// 装备详情（/gear/:id）：GET gear/:id/usage 返回 { gear, items }；展示累计统计、寿命进度与
// 关联训练/成绩明细（按 sortUsageItems 排序，counted=false 标明不计入）；编辑/退役/恢复/删除。
export default function MobileGearDetail() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { session, isLoggedIn } = useMobileAuth()
  const gearId = parseGearIdParam(id)
  const [gear, setGear] = useState(null)
  const [usage, setUsage] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [drawerError, setDrawerError] = useState('')
  const [pendingDiscard, setPendingDiscard] = useState(false)
  const [pendingDelete, setPendingDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [statusBusy, setStatusBusy] = useState(false)
  const [actionError, setActionError] = useState(null)
  const [notice, setNotice] = useState('')
  const mounted = useRef(true)
  const deletingRef = useRef(false)

  useDocumentTitle(gear ? gearCardMeta(gear).name : '装备详情')

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [id])

  const loadUsage = useCallback(async () => {
    if (!gearId) throw Object.assign(Error('装备不存在或不可用。'), { status: 422 })
    return fetchGearUsage(gearId)
  }, [gearId])

  useEffect(() => {
    if (session.loading || !isLoggedIn) return undefined
    let active = true
    setLoading(true)
    setError(null)
    loadUsage().then((data) => {
      if (!active) return
      setGear(data?.gear || null)
      setUsage(sortUsageItems(data?.items))
    }, (err) => {
      if (!active) return
      setGear(null)
      setUsage([])
      setError(gearDetailErrorInfo(err))
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [session.loading, isLoggedIn, loadUsage, reloadKey])

  useEffect(() => {
    if (!notice) return undefined
    const timer = setTimeout(() => setNotice(''), 3000)
    return () => clearTimeout(timer)
  }, [notice])

  async function refreshUsage() {
    const data = await loadUsage()
    if (!mounted.current) return false
    setGear(data?.gear || null)
    setUsage(sortUsageItems(data?.items))
    return true
  }

  async function save(payload) {
    if (!gear) return
    setSaving(true)
    setDrawerError('')
    try {
      await updateGear(gear.id, payload)
    } catch (err) {
      if (mounted.current) {
        setDrawerError(err?.message || '保存失败，请稍后重试。')
        setSaving(false)
      }
      return
    }
    if (mounted.current) {
      setDrawerOpen(false)
      setPendingDiscard(false)
      setDrawerError('')
      setActionError(null)
      setNotice('装备已保存。')
      setSaving(false)
    }
    try {
      await refreshUsage()
    } catch {
      if (mounted.current) setNotice('装备已保存，但详情刷新失败，请稍后重新加载。')
    }
  }

  async function toggleStatus() {
    if (!gear || statusBusy) return
    const action = nextStatusAction(gear)
    setStatusBusy(true)
    setActionError(null)
    try {
      await updateGear(gear.id, gearRecordPayload(gear, { status: action.next }))
    } catch (err) {
      if (mounted.current) {
        setActionError({ action: 'status', message: err?.message || '状态更新失败，请稍后重试。' })
        setStatusBusy(false)
      }
      return
    }
    if (mounted.current) {
      setNotice(action.doneNotice)
      setStatusBusy(false)
    }
    try {
      await refreshUsage()
    } catch {
      if (mounted.current) setNotice(`${action.doneNotice}但详情刷新失败，请稍后重新加载。`)
    }
  }

  async function confirmDelete() {
    if (!gear || deletingRef.current) return
    deletingRef.current = true
    setDeleting(true)
    setActionError(null)
    try {
      await deleteGear(gear.id)
    } catch (err) {
      deletingRef.current = false
      if (mounted.current) {
        setDeleting(false)
        setPendingDelete(false)
        setActionError({ action: 'delete', message: err?.message || '删除失败，请稍后重试。' })
      }
      return
    }
    deletingRef.current = false
    if (mounted.current) {
      setDeleting(false)
      setPendingDelete(false)
      navigate('/gear', { replace: true })
    }
  }

  if (session.loading) {
    return (
      <section className="mobile-empty-state" role="status" aria-label="装备详情">
        <h1 className="mobile-sr-only">装备详情</h1>
        正在检查登录状态…
      </section>
    )
  }

  if (!isLoggedIn) return <Navigate to="/login" replace />

  if (loading) {
    return (
      <div className="mobile-detail-page mobile-gear-detail-page" role="region" aria-label="装备详情">
        <Link className="mobile-back-btn" to="/gear">
          <IconGearArrowLeft size={16} />
          <span>返回装备列表</span>
        </Link>
        <section className="mobile-empty-state" role="status" aria-live="polite">
          正在加载装备详情…
        </section>
      </div>
    )
  }

  if (error || !gear) {
    const info = error || { notFound: true, message: '装备不存在或不可用。' }
    return (
      <div className="mobile-detail-page mobile-gear-detail-page" role="region" aria-label="装备详情">
        <Link className="mobile-back-btn" to="/gear">
          <IconGearArrowLeft size={16} />
          <span>返回装备列表</span>
        </Link>
        <section className="mobile-empty-state" role={info.notFound ? undefined : 'alert'}>
          <h1>{info.notFound ? '装备不存在或不可用' : '装备详情加载失败'}</h1>
          <p><IconGearAlert size={16} /> {info.message}</p>
          <div className="mobile-auth-foot">
            <Link className="mobile-btn is-primary" to="/gear">返回装备列表</Link>
            {!info.notFound && (
              <button
                type="button"
                className="mobile-btn"
                onClick={() => setReloadKey((value) => value + 1)}
              >
                重新加载
              </button>
            )}
          </div>
        </section>
      </div>
    )
  }

  const meta = gearCardMeta(gear)
  const stats = gearDetailStats(gear)
  const progress = gearProgressView(gear)
  const priceText = formatPriceCny(gear.priceCny)
  const kmText = lifespanKmText(gear.lifespanKm)
  const elevationText = lifespanElevationText(gear.lifespanElevationM)
  const noteText = String(gear.notes ?? '').trim()
  const statusAction = nextStatusAction(gear)
  const deleteDisabled = deleting || statusBusy

  return (
    <div className="mobile-detail-page mobile-gear-detail-page" role="region" aria-label="装备详情">
      <Link className="mobile-back-btn" to="/gear">
        <IconGearArrowLeft size={16} />
        <span>返回装备列表</span>
      </Link>

      <section className="mobile-gear-hero">
        <div className="mobile-gear-hero-text">
          <p className="mobile-gear-eyebrow">
            <IconGearBadge size={13} /> RacePro · 装备详情
          </p>
          <h1 className="mobile-gear-title">{meta.name}</h1>
          <div className="mobile-gear-detail-tags">
            <span className={`mobile-gear-pill is-${meta.categoryTone}`}>{meta.categoryLabel}</span>
            <span className={`mobile-gear-pill is-${meta.statusTone}`}>{meta.statusLabel}</span>
            <span className={`mobile-gear-pill is-${progress.wearTone}`}>{progress.wearLabel}</span>
          </div>
        </div>
      </section>

      {notice && (
        <p className="mobile-gear-notice" role="status" aria-live="polite">{notice}</p>
      )}

      {actionError && (
        <div className="mobile-gear-banner is-error mobile-gear-action-error" role="alert">
          <span>{actionError.message}</span>
          {actionError.action === 'status' ? (
            <button type="button" className="mobile-gear-row-btn" onClick={toggleStatus} disabled={statusBusy}>
              重试
            </button>
          ) : (
            <button
              type="button"
              className="mobile-gear-row-btn"
              onClick={() => setPendingDelete(true)}
              disabled={deleting}
            >
              重试删除
            </button>
          )}
        </div>
      )}

      <section className="mobile-gear-panel" aria-labelledby="m-gear-stats-title">
        <h2 id="m-gear-stats-title" className="mobile-gear-panel-title">累计统计</h2>
        <dl className="mobile-gear-detail-stats">
          {stats.map((stat) => (
            <div key={stat.key} className="mobile-gear-detail-stat">
              <dt>{stat.label}</dt>
              <dd>{stat.value}</dd>
            </div>
          ))}
        </dl>
        <MobileGearProgress gear={gear} variant="detail" />
      </section>

      <section className="mobile-gear-panel" aria-labelledby="m-gear-meta-title">
        <h2 id="m-gear-meta-title" className="mobile-gear-panel-title">装备信息</h2>
        <dl className="mobile-gear-detail-meta">
          <div><dt>品牌</dt><dd>{String(gear.brand ?? '').trim() || '未填写'}</dd></div>
          <div><dt>型号</dt><dd>{String(gear.model ?? '').trim() || '未填写'}</dd></div>
          <div><dt>购入日期</dt><dd>{gear.purchaseDate || '未填写'}</dd></div>
          <div><dt>价格</dt><dd>{priceText || '未填写'}</dd></div>
          <div><dt>寿命里程阈值</dt><dd>{kmText || '未设置'}</dd></div>
          <div><dt>寿命爬升阈值</dt><dd>{elevationText || '未设置'}</dd></div>
          <div><dt>累计爬升</dt><dd>{formatElevationM(gear.usageElevationM)}</dd></div>
        </dl>
        {noteText && (
          <div className="mobile-gear-detail-notes">
            <h3>备注</h3>
            <p>{noteText}</p>
          </div>
        )}
      </section>

      <section className="mobile-gear-panel" aria-labelledby="m-gear-usage-title">
        <h2 id="m-gear-usage-title" className="mobile-gear-panel-title">关联训练与成绩</h2>
        {usage.length === 0 ? (
          <p className="mobile-gear-usage-empty">暂无关联的训练或成绩记录。</p>
        ) : (
          <ul className="mobile-gear-usage-list" role="list">
            {usage.map((entry) => (
              <UsageItem key={`${entry.kind}-${entry.id}`} entry={entry} />
            ))}
          </ul>
        )}
      </section>

      <section className="mobile-gear-actions" aria-label="装备操作">
        <button
          type="button"
          className="mobile-btn is-danger"
          onClick={() => setPendingDelete(true)}
          disabled={deleteDisabled}
        >
          <IconGearTrash size={15} /> 删除装备
        </button>
        <button
          type="button"
          className="mobile-btn"
          onClick={() => {
            setDrawerError('')
            setDrawerOpen(true)
          }}
          disabled={deleteDisabled}
        >
          <IconGearEdit size={15} /> 编辑
        </button>
        <button
          type="button"
          className={`mobile-btn${gear.status === 'retired' ? ' is-primary' : ''}`}
          onClick={toggleStatus}
          disabled={deleteDisabled}
        >
          {statusBusy ? '处理中…' : statusAction.label}
        </button>
      </section>

      <MobileGearForm
        open={drawerOpen}
        record={gear}
        saving={saving}
        serverError={drawerError}
        keyboardDisabled={pendingDiscard || pendingDelete}
        onClose={() => {
          setDrawerOpen(false)
          setPendingDiscard(false)
          setDrawerError('')
        }}
        onSave={save}
        onRequestDiscard={() => setPendingDiscard(true)}
      />

      <MobileConfirmDialog
        open={pendingDelete}
        title="删除装备"
        description={deleteGearConfirmText(gear)}
        confirmLabel={deleting ? '删除中…' : '确认删除'}
        cancelLabel="取消"
        danger
        onCancel={() => { if (!deleting) setPendingDelete(false) }}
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
        onConfirm={() => {
          setPendingDiscard(false)
          setDrawerOpen(false)
          setDrawerError('')
        }}
      />
    </div>
  )
}
