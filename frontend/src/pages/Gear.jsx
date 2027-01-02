import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  IconAlert,
  IconChevronRight,
  IconEdit,
  IconPackage,
  IconPlus,
  IconTrash,
  IconX,
} from '../components/Icons'
import ConfirmDialog from '../components/ConfirmDialog'
import Dropdown from '../components/Dropdown'
import GearDrawer from '../components/GearDrawer'
import {
  GEAR_CATEGORIES,
  createGear,
  deleteGear,
  filterGear,
  formatGearKm,
  formatGearPercent,
  formatUsageKm,
  gearCategoryMeta,
  gearDisplayName,
  gearItemsFrom,
  gearRecordPayload,
  gearStatusMeta,
  getGearUsage,
  listGear,
  sortUsageItems,
  updateGear,
  wearStateLabel,
  wearStateTone,
} from '../data/gear'
import { formatDuration, trainingTypeMeta } from '../data/trainings'
import { resultStatusMeta } from '../data/resultPresentation'

const CATEGORY_OPTIONS = [
  { value: 'all', label: '全部类别' },
  ...GEAR_CATEGORIES.map((item) => ({ value: item.value, label: item.label })),
]
const STATUS_OPTIONS = [
  { value: 'active', label: '在用' },
  { value: 'retired', label: '退役' },
  { value: 'all', label: '全部' },
]

export function parseGearQuery(hash = '') {
  const raw = String(hash || '')
  const query = raw.includes('?') ? raw.slice(raw.indexOf('?') + 1) : ''
  const params = new URLSearchParams(query)
  return {
    detail: (params.get('detail') || '').trim(),
    edit: (params.get('edit') || '').trim(),
  }
}

function clampPercent(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return 0
  return Math.max(0, Math.min(100, Math.round(number * 10) / 10))
}

function formatMoney(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return ''
  return `¥${(Math.round(number * 100) / 100).toFixed(2)}`
}

const GEAR_RING_RADIUS = 25
const GEAR_RING_CIRCUMFERENCE = 2 * Math.PI * GEAR_RING_RADIUS

// 寿命展示口径：lifespanPercent 为空表示未设置寿命阈值，此时不显示百分比与圆环。
function lifespanView({ lifespanPercent, wearState, remainingKm = null }) {
  const percentText = formatGearPercent(lifespanPercent)
  const hasPercent = percentText !== ''
  const wearLabel = wearStateLabel(wearState)
  const wearTone = wearStateTone(wearState)
  const barWidth = hasPercent ? clampPercent(lifespanPercent) : 0
  const rawRemaining = remainingKm === null || remainingKm === undefined ? null : Number(remainingKm)
  const remaining = rawRemaining !== null && Number.isFinite(rawRemaining) ? Math.max(0, rawRemaining) : null
  return { percentText, hasPercent, wearLabel, wearTone, barWidth, remaining }
}

// 装备卡的小寿命圆环：仅在有寿命数据时渲染，挂在「使用次数」行最右侧。
function GearRing({ barWidth, percentText, wearLabel, wearTone }) {
  const offset = GEAR_RING_CIRCUMFERENCE * (1 - barWidth / 100)
  return (
    <span
      className={`gear-ring gear-ring-${wearTone}`}
      role="progressbar"
      aria-label="寿命进度"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={barWidth}
      aria-valuetext={`${percentText}（${wearLabel}）`}
    >
      <svg className="gear-ring-svg" viewBox="0 0 60 60" aria-hidden="true" focusable="false">
        <circle className="gear-ring-track" cx="30" cy="30" r={GEAR_RING_RADIUS} />
        {barWidth > 0 && (
          <circle
            className="gear-ring-fill"
            cx="30"
            cy="30"
            r={GEAR_RING_RADIUS}
            strokeDasharray={GEAR_RING_CIRCUMFERENCE}
            strokeDashoffset={offset}
            transform="rotate(-90 30 30)"
          />
        )}
      </svg>
      <span className="gear-ring-value">{percentText}</span>
    </span>
  )
}

function GearProgress({ lifespanPercent, wearState, remainingKm = null, variant = 'card', onSetThreshold = null }) {
  const { percentText, hasPercent, wearLabel, wearTone, barWidth, remaining } = lifespanView({
    lifespanPercent,
    wearState,
    remainingKm,
  })
  const progress = hasPercent ? (
    <div
      className={`gear-progress gear-progress-${wearTone}`}
      role="progressbar"
      aria-label="寿命进度"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={barWidth}
      aria-valuetext={`${percentText}（${wearLabel}）`}
    >
      <span className="gear-progress-fill" style={{ width: `${barWidth}%` }} />
    </div>
  ) : null
  const head = (
    <div className="gear-progress-head">
      <span>寿命进度</span>
      <span className={`gear-progress-value${hasPercent ? '' : ' gear-progress-none'}`}>
        {hasPercent ? percentText : '未设置寿命阈值'}
      </span>
    </div>
  )
  if (variant === 'detail') {
    return (
      <div className="gear-detail-progress">
        {head}
        {progress}
        <p className="gear-detail-wear-note">
          {hasPercent
            ? `当前磨损状态：${wearLabel}${remaining !== null ? `，剩余 ≈ ${formatGearKm(remaining)} km` : ''}`
            : '设置寿命里程或寿命爬升后，将显示寿命进度与更换提示。'}
        </p>
      </div>
    )
  }
  return (
    <div className="gear-progress-block">
      <div className="gear-progress-info">
        <div className="gear-progress-head">
          <span>寿命进度</span>
        </div>
        {hasPercent ? (
          <div className="gear-card-wear">
            <span className={`pill ${wearTone}`}>{wearLabel}</span>
            {remaining !== null && (
              <span className="gear-card-remaining">剩余 ≈ {formatGearKm(remaining)} km</span>
            )}
          </div>
        ) : (
          <div className="gear-card-wear">
            <span className="gear-progress-unset">未设置寿命阈值</span>
            {onSetThreshold && (
              <button type="button" className="btn sm gear-progress-action" onClick={onSetThreshold}>
                设置阈值
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function GearCard({ gear, onOpen, onSetThreshold }) {
  const category = gearCategoryMeta(gear.category)
  const status = gearStatusMeta(gear.status)
  const displayName = gearDisplayName(gear)
  const photoUrl = gear.photoUrl || ''
  const lifespan = lifespanView(gear)
  return (
    <article className="gear-card">
      <div className="gear-card-main">
        <button type="button" className="gear-card-btn" onClick={() => onOpen(gear)}>
          <span className="gear-card-head">
            <span className="gear-card-identity">
              {photoUrl && (
                <img
                  className="gear-card-photo"
                  src={photoUrl}
                  alt={`${displayName} 照片`}
                  width={48}
                  height={48}
                  loading="lazy"
                  decoding="async"
                />
              )}
              <span className="gear-card-name">{displayName}</span>
            </span>
            <span className="gear-card-tags">
              <span className={`pill ${category.tone}`}>{category.label}</span>
              <span className={`pill ${status.tone}`}>{status.label}</span>
            </span>
          </span>
          <span className="gear-card-metrics">
            <span className="gear-metric">
              <span className="gear-metric-label">累计里程</span>
              <span className="gear-metric-value">{formatUsageKm(gear.usageKm)}</span>
            </span>
            <span className="gear-metric">
              <span className="gear-metric-label">使用次数</span>
              <span className="gear-metric-value">{Number(gear.useCount) || 0} 次</span>
            </span>
          </span>
        </button>
        {lifespan.hasPercent && (
          <GearRing
            barWidth={lifespan.barWidth}
            percentText={lifespan.percentText}
            wearLabel={lifespan.wearLabel}
            wearTone={lifespan.wearTone}
          />
        )}
      </div>
      <GearProgress
        lifespanPercent={gear.lifespanPercent}
        wearState={gear.wearState}
        remainingKm={gear.remainingKm}
        onSetThreshold={onSetThreshold ? () => onSetThreshold(gear) : null}
      />
    </article>
  )
}

function UsageItem({ entry }) {
  const counted = entry?.counted !== false
  if (entry?.kind === 'training') {
    const meta = trainingTypeMeta(entry.type)
    const details = [
      entry.distanceKm !== null && entry.distanceKm !== undefined && entry.distanceKm !== ''
        ? `${formatGearKm(entry.distanceKm)} km` : '',
      entry.durationMin !== null && entry.durationMin !== undefined && entry.durationMin !== ''
        ? formatDuration(entry.durationMin) : '',
      entry.elevationGainM !== null && entry.elevationGainM !== undefined && entry.elevationGainM !== ''
        ? `+${Number(entry.elevationGainM)} m` : '',
    ].filter(Boolean).join(' · ')
    return (
      <li className="gear-usage-item">
        <div className="gear-usage-main">
          <div className="gear-usage-line">
            <span className={`pill ${meta.tone}`}>{meta.label}</span>
            <span className="gear-usage-date">{entry.date || '日期未知'}</span>
            <span className="gear-usage-kind">训练</span>
          </div>
          <p className="gear-usage-detail">{details || '无距离/时长数据'}</p>
          {entry.notes ? <p className="gear-usage-notes">{entry.notes}</p> : null}
        </div>
        {!counted && <span className="pill s gear-usage-uncounted">不计入累计</span>}
      </li>
    )
  }
  const status = resultStatusMeta(entry?.status)
  const time = entry?.netTime || entry?.finishTime || ''
  const details = [
    entry?.groupName || '',
    time ? `${entry?.netTime ? '净成绩' : '成绩'} ${time}` : '',
    entry?.netDistanceKm !== null && entry?.netDistanceKm !== undefined && entry?.netDistanceKm !== ''
      ? `${formatGearKm(entry.netDistanceKm)} km` : '',
    entry?.elevationGainM !== null && entry?.elevationGainM !== undefined && entry?.elevationGainM !== ''
      ? `+${Number(entry.elevationGainM)} m` : '',
  ].filter(Boolean).join(' · ')
  return (
    <li className="gear-usage-item">
      <div className="gear-usage-main">
        <div className="gear-usage-line">
          <span className="pill a">成绩</span>
          <span className="gear-usage-date">{entry?.date || '日期未知'}</span>
          <span className="gear-usage-title">{entry?.raceName || '未命名赛事'}</span>
          <span className={`pill ${status.tone}`}>{status.label}</span>
        </div>
        <p className="gear-usage-detail">{details || '仅记录成绩'}</p>
      </div>
      {!counted && <span className="pill s gear-usage-uncounted">不计入累计</span>}
    </li>
  )
}

function GearDetailDrawer({
  gear,
  actionError,
  statusBusy,
  keyboardDisabled,
  onClose,
  onEdit,
  onToggleStatus,
  onDelete,
}) {
  const idPrefix = useId()
  const dialogRef = useRef(null)
  const [usage, setUsage] = useState([])
  const [usageLoading, setUsageLoading] = useState(true)
  const [usageError, setUsageError] = useState('')
  const [usageReloadKey, setUsageReloadKey] = useState(0)
  const seqRef = useRef(0)
  const gearId = String(gear.id)
  const keyboardDisabledRef = useRef(keyboardDisabled)
  const onCloseRef = useRef(onClose)
  keyboardDisabledRef.current = keyboardDisabled
  onCloseRef.current = onClose

  useEffect(() => {
    let active = true
    const seq = seqRef.current + 1
    seqRef.current = seq
    setUsageLoading(true)
    setUsageError('')
    getGearUsage(gearId).then((data) => {
      if (!active || seqRef.current !== seq) return
      setUsage(sortUsageItems(data?.items))
    }, (err) => {
      if (!active || seqRef.current !== seq) return
      setUsage([])
      setUsageError(err?.message || '关联记录加载失败，请稍后重试。')
    }).finally(() => {
      if (active && seqRef.current === seq) setUsageLoading(false)
    })
    return () => { active = false }
  }, [gearId, usageReloadKey])

  useEffect(() => {
    const dialog = dialogRef.current
    const previousFocus = document.activeElement
    const previousBody = document.body.style.overflow
    const previousRoot = document.documentElement.style.overflow
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    dialog?.focus?.()
    function onKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        if (keyboardDisabledRef.current) return
        onCloseRef.current?.()
        return
      }
      if (event.key !== 'Tab' || !dialog) return
      const controls = [...dialog.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
        .filter((element) => element.getAttribute('aria-hidden') !== 'true')
      if (!controls.length) {
        event.preventDefault()
        dialog.focus()
        return
      }
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      document.body.style.overflow = previousBody
      document.documentElement.style.overflow = previousRoot
      if (previousFocus?.isConnected && typeof previousFocus.focus === 'function') previousFocus.focus()
    }
  }, [])

  const category = gearCategoryMeta(gear.category)
  const status = gearStatusMeta(gear.status)
  const wearLabel = wearStateLabel(gear.wearState)
  const wearTone = wearStateTone(gear.wearState)
  const rawRemaining = gear.remainingKm === null || gear.remainingKm === undefined ? null : Number(gear.remainingKm)
  const remaining = rawRemaining !== null && Number.isFinite(rawRemaining) ? Math.max(0, rawRemaining) : null
  const priceText = gear.priceCny === null || gear.priceCny === undefined || gear.priceCny === ''
    ? '' : formatMoney(gear.priceCny)
  const lifespanKmText = gear.lifespanKm === null || gear.lifespanKm === undefined || gear.lifespanKm === ''
    ? '' : `${formatGearKm(gear.lifespanKm)} km`
  const lifespanElevationText = gear.lifespanElevationM === null || gear.lifespanElevationM === undefined || gear.lifespanElevationM === ''
    ? '' : `${Number(gear.lifespanElevationM)} m`
  const noteText = String(gear.notes ?? '').trim()
  const photoUrl = gear.photoUrl || ''

  return createPortal(
    <div
      className="login-overlay training-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !keyboardDisabled && !statusBusy) onClose?.()
      }}
    >
      <div
        ref={dialogRef}
        className="training-drawer gear-detail-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${idPrefix}-title`}
        tabIndex={-1}
      >
        <div className="training-drawer-head">
          <div className="gear-detail-title-wrap">
            <h2 id={`${idPrefix}-title`}>{gearDisplayName(gear)}</h2>
            <div className="gear-detail-tags">
              <span className={`pill ${category.tone}`}>{category.label}</span>
              <span className={`pill ${status.tone}`}>{status.label}</span>
              <span className={`pill ${wearTone}`}>{wearLabel}</span>
            </div>
          </div>
          <button type="button" className="btn sm training-drawer-close" aria-label="关闭" onClick={onClose} disabled={statusBusy}>
            <IconX size={15} />
          </button>
        </div>

        <div className="gear-detail-body">
          {actionError && (
            <div className="success-banner error gear-detail-error" role="alert">
              <span>{actionError.message}</span>
              {actionError.action === 'status' ? (
                <button type="button" className="btn sm" onClick={() => onToggleStatus(gear)} disabled={statusBusy}>重试</button>
              ) : (
                <button type="button" className="btn sm" onClick={() => onDelete(gear)} disabled={statusBusy}>重试删除</button>
              )}
            </div>
          )}

          {photoUrl && (
            <img
              className="gear-detail-photo"
              src={photoUrl}
              alt={`${gearDisplayName(gear)} 照片`}
              decoding="async"
            />
          )}

          <dl className="gear-detail-stats">
            <div className="gear-detail-stat">
              <dt>累计里程</dt>
              <dd>{formatUsageKm(gear.usageKm)}</dd>
            </div>
            <div className="gear-detail-stat">
              <dt>累计爬升</dt>
              <dd>{Math.round(Number(gear.usageElevationM) || 0)} m</dd>
            </div>
            <div className="gear-detail-stat">
              <dt>使用次数</dt>
              <dd>{Number(gear.useCount) || 0} 次</dd>
            </div>
            <div className="gear-detail-stat">
              <dt>剩余寿命</dt>
              <dd>{remaining !== null ? `≈ ${formatGearKm(remaining)} km` : '未设置寿命里程'}</dd>
            </div>
          </dl>

          <GearProgress
            variant="detail"
            lifespanPercent={gear.lifespanPercent}
            wearState={gear.wearState}
            remainingKm={gear.remainingKm}
          />

          <dl className="gear-detail-meta">
            <div><dt>购入日期</dt><dd>{gear.purchaseDate || '未填写'}</dd></div>
            <div><dt>价格</dt><dd>{priceText || '未填写'}</dd></div>
            <div><dt>寿命里程阈值</dt><dd>{lifespanKmText || '未设置'}</dd></div>
            <div><dt>寿命爬升阈值</dt><dd>{lifespanElevationText || '未设置'}</dd></div>
          </dl>

          {noteText && (
            <div className="gear-detail-notes">
              <h3>备注</h3>
              <p>{noteText}</p>
            </div>
          )}

          <section className="gear-usage" aria-labelledby={`${idPrefix}-usage-title`}>
            <h3 id={`${idPrefix}-usage-title`}>关联训练与成绩</h3>
            {usageLoading ? (
              <p className="gear-usage-loading" role="status" aria-live="polite">正在加载关联记录…</p>
            ) : usageError ? (
              <div className="gear-usage-error" role="alert">
                <span>{usageError}</span>
                <button type="button" className="btn sm" onClick={() => setUsageReloadKey((value) => value + 1)}>重试</button>
              </div>
            ) : usage.length === 0 ? (
              <p className="gear-usage-empty">暂无关联的训练或成绩记录。</p>
            ) : (
              <ul className="gear-usage-list" role="list">
                {usage.map((entry) => <UsageItem key={`${entry.kind}-${entry.id}`} entry={entry} />)}
              </ul>
            )}
          </section>
        </div>

        <div className="training-drawer-actions gear-detail-actions">
          <button
            type="button"
            className="btn sm training-delete-btn"
            onClick={() => onDelete(gear)}
            disabled={statusBusy}
          >
            <IconTrash size={15} /> 删除装备
          </button>
          <div className="training-drawer-actions-right">
            <button type="button" className="btn" onClick={() => onEdit(gear)} disabled={statusBusy}>
              <IconEdit size={15} /> 编辑
            </button>
            <button
              type="button"
              className={gear.status === 'retired' ? 'btn primary' : 'btn'}
              onClick={() => onToggleStatus(gear)}
              disabled={statusBusy}
            >
              {statusBusy ? '处理中…' : gear.status === 'retired' ? '恢复为在用' : '设为退役'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export default function Gear() {
  const location = useLocation()
  const navigate = useNavigate()
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [category, setCategory] = useState('all')
  const [status, setStatus] = useState('active')
  const [retiredOpen, setRetiredOpen] = useState(false)
  const [detailId, setDetailId] = useState('')
  const [drawer, setDrawer] = useState(null)
  const [saving, setSaving] = useState(false)
  const [drawerError, setDrawerError] = useState('')
  const [pendingDiscard, setPendingDiscard] = useState(false)
  const [pendingDelete, setPendingDelete] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [statusBusy, setStatusBusy] = useState(false)
  const [actionError, setActionError] = useState(null)
  const [notice, setNotice] = useState('')
  const closingEditRef = useRef('')
  const closingDetailRef = useRef('')
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  // 列表一次拉全量，类别 / 状态筛选与「退役装备」折叠在本地完成，筛选为空时可明确提示并一键清除。
  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    listGear().then((data) => {
      if (!active) return
      setItems(gearItemsFrom(data))
    }, (err) => {
      if (!active) return
      setError(err?.message || '装备列表加载失败，请稍后重试。')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [reloadKey])

  useEffect(() => {
    if (!notice) return undefined
    const timer = setTimeout(() => setNotice(''), 3000)
    return () => clearTimeout(timer)
  }, [notice])

  const refresh = useCallback(async () => {
    try {
      const data = await listGear()
      if (mounted.current) setItems(gearItemsFrom(data))
      return true
    } catch (err) {
      if (mounted.current) {
        setError(err?.message || '装备列表加载失败，请稍后重试。')
        setReloadKey((value) => value + 1)
      }
      return false
    }
  }, [])

  // URL 约定：/#gear?detail=<id> 打开详情抽屉，/#gear?edit=<id> 打开编辑抽屉；刷新后可恢复。
  useEffect(() => {
    if (loading || error) return
    const { detail, edit } = parseGearQuery(location.hash)
    if (!detail && !edit) {
      closingEditRef.current = ''
      closingDetailRef.current = ''
      setDetailId('')
      return
    }
    if (detail) {
      if (closingDetailRef.current === detail) {
        closingDetailRef.current = ''
        return
      }
      const found = items.find((gear) => String(gear.id) === detail)
      if (found) {
        setDetailId(String(found.id))
        if (drawer) setDrawer(null)
        return
      }
      setDetailId('')
      setDrawer(null)
      setActionError(null)
      setNotice('未找到该装备，已返回装备列表。')
      navigate('/#gear', { replace: true })
      return
    }
    closingDetailRef.current = ''
    if (closingEditRef.current === edit) {
      closingEditRef.current = ''
      return
    }
    const found = items.find((gear) => String(gear.id) === edit)
    if (found) {
      setDetailId('')
      setDrawer((prev) => (prev?.record && String(prev.record.id) === String(found.id) ? prev : { record: found, openLifespan: false }))
      return
    }
    setDetailId('')
    setDrawer(null)
    setActionError(null)
    setNotice('未找到该装备，已返回装备列表。')
    navigate('/#gear', { replace: true })
  }, [location.hash, items, loading, error, drawer, navigate])

  const detailGear = useMemo(
    () => items.find((gear) => String(gear.id) === detailId) || null,
    [items, detailId],
  )
  const { primary, retired } = useMemo(
    () => filterGear(items, { category, status }),
    [items, category, status],
  )
  const hasVisibleResults = primary.length > 0 || retired.length > 0
  const activeItems = useMemo(() => items.filter((gear) => gear.status !== 'retired'), [items])
  const activeCount = activeItems.length
  const totalKm = activeItems.reduce((sum, gear) => sum + (Number(gear.usageKm) || 0), 0)
  const dueCount = activeItems.filter((gear) => gear.wearState === 'near' || gear.wearState === 'replace').length

  function openDetail(gear) {
    closingDetailRef.current = ''
    setActionError(null)
    setDetailId(String(gear.id))
    navigate(`/#gear?detail=${encodeURIComponent(String(gear.id))}`, { replace: true })
  }

  function closeDetail() {
    const current = parseGearQuery(location.hash)
    if (current.detail) {
      closingDetailRef.current = current.detail
      navigate('/#gear', { replace: true })
    }
    closingEditRef.current = ''
    setDetailId('')
    setActionError(null)
  }

  function openCreate() {
    closingEditRef.current = ''
    setDrawerError('')
    setDrawer({ record: null, openLifespan: false })
  }

  function openEdit(gear, options = {}) {
    const current = parseGearQuery(location.hash)
    if (current.detail) closingDetailRef.current = current.detail
    closingEditRef.current = ''
    setDrawerError('')
    setActionError(null)
    setDetailId('')
    setDrawer({ record: gear, openLifespan: Boolean(options?.openLifespan) })
    navigate(`/#gear?edit=${encodeURIComponent(String(gear.id))}`, { replace: true })
  }

  function closeDrawer() {
    const current = parseGearQuery(location.hash)
    if (current.edit) {
      closingEditRef.current = current.edit
      navigate('/#gear', { replace: true })
    }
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
      if (!mounted.current) return
      setNotice('装备已保存。')
      closeDrawer()
      await refresh()
    } catch (err) {
      if (mounted.current) setDrawerError(err?.message || '保存失败，请稍后重试。')
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  async function toggleStatus(gear) {
    if (!gear || statusBusy) return
    const next = gear.status === 'retired' ? 'active' : 'retired'
    setStatusBusy(true)
    setActionError(null)
    try {
      await updateGear(gear.id, gearRecordPayload(gear, { status: next }))
      if (!mounted.current) return
      setNotice(next === 'retired' ? '装备已退役。' : '装备已恢复为在用。')
      await refresh()
    } catch (err) {
      if (mounted.current) {
        setActionError({ action: 'status', message: err?.message || '状态更新失败，请稍后重试。' })
      }
    } finally {
      if (mounted.current) setStatusBusy(false)
    }
  }

  async function confirmDelete() {
    const target = pendingDelete
    if (!target) return
    setDeleting(true)
    setActionError(null)
    try {
      await deleteGear(target.id)
      if (!mounted.current) return
      setPendingDelete(null)
      if (String(detailId) === String(target.id)) {
        closingDetailRef.current = String(target.id)
        setDetailId('')
        navigate('/#gear', { replace: true })
      }
      setNotice('装备已删除。')
      await refresh()
    } catch (err) {
      if (mounted.current) {
        setPendingDelete(null)
        setActionError({ action: 'delete', message: err?.message || '删除失败，请稍后重试。' })
      }
    } finally {
      if (mounted.current) setDeleting(false)
    }
  }

  return (
    <>
      <section className="hero gear-hero">
        <div>
          <span className="eyebrow"><IconPackage size={12} /> RacePro · 装备管理</span>
          <h1>装备管理</h1>
          <p>记录跑鞋、背包、头灯等装备的里程与寿命，训练和成绩都能关联到具体装备。</p>
        </div>
        <div className="gear-hero-side">
          <div className="stats">
            <div className="stat"><div className="n">{activeCount}</div><div className="l">在用装备</div></div>
            <div className="stat"><div className="n">{formatUsageKm(totalKm)}</div><div className="l">累计里程</div></div>
            <div className="stat"><div className="n">{dueCount}</div><div className="l">接近/建议更换</div></div>
          </div>
          <button type="button" className="btn primary gear-add-btn" onClick={openCreate}>
            <IconPlus size={16} /> 新建装备
          </button>
        </div>
      </section>

      {!error && !loading && items.length > 0 && (
        <div className="gear-toolbar training-toolbar">
          <Dropdown
            id="gear-filter-category"
            value={category}
            options={CATEGORY_OPTIONS}
            onChange={setCategory}
            label="类别"
            ariaLabel="装备类别筛选"
          />
          <Dropdown
            id="gear-filter-status"
            value={status}
            options={STATUS_OPTIONS}
            onChange={(value) => { setStatus(value); setRetiredOpen(false) }}
            label="状态"
            ariaLabel="装备状态筛选"
          />
        </div>
      )}

      {notice && <p className="training-notice" role="status" aria-live="polite">{notice}</p>}

      {error ? (
        <section className="empty-list" role="alert">
          <p><IconAlert size={16} /> {error}</p>
          <button type="button" className="btn primary" onClick={() => setReloadKey((value) => value + 1)}>重试</button>
        </section>
      ) : loading ? (
        <section className="empty-state" role="status" aria-live="polite">正在加载装备…</section>
      ) : items.length === 0 ? (
        <section className="empty-list gear-empty">
          <p>还没有装备，先把常用的跑鞋、背包或头灯加进来吧。</p>
          <button type="button" className="btn primary" onClick={openCreate}>
            <IconPlus size={15} /> 新建装备
          </button>
        </section>
      ) : !hasVisibleResults ? (
        <section className="empty-list gear-empty">
          <p>没有符合当前筛选条件的装备。</p>
          <button type="button" className="btn primary" onClick={clearFilters}>清除筛选</button>
        </section>
      ) : (
        <>
          {primary.length > 0 && (
            <div className="gear-grid">
              {primary.map((gear) => (
                <GearCard
                  key={gear.id}
                  gear={gear}
                  onOpen={openDetail}
                  onSetThreshold={(item) => openEdit(item, { openLifespan: true })}
                />
              ))}
            </div>
          )}
          {retired.length > 0 && (
            <section className="gear-retired-group" aria-label="退役装备">
              <button
                type="button"
                className="btn sm gear-retired-toggle"
                aria-expanded={retiredOpen}
                aria-controls="gear-retired-list"
                onClick={() => setRetiredOpen((value) => !value)}
              >
                <IconChevronRight size={14} className="gear-retired-chevron" />
                退役装备（{retired.length}）
              </button>
              {retiredOpen && (
                <div id="gear-retired-list" className="gear-grid gear-grid-retired">
                  {retired.map((gear) => (
                    <GearCard
                      key={gear.id}
                      gear={gear}
                      onOpen={openDetail}
                      onSetThreshold={(item) => openEdit(item, { openLifespan: true })}
                    />
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}

      {detailGear && (
        <GearDetailDrawer
          gear={detailGear}
          actionError={actionError}
          statusBusy={statusBusy}
          keyboardDisabled={Boolean(pendingDelete)}
          onClose={closeDetail}
          onEdit={openEdit}
          onToggleStatus={toggleStatus}
          onDelete={(gear) => setPendingDelete(gear)}
        />
      )}

      <GearDrawer
        open={Boolean(drawer)}
        record={drawer?.record || null}
        openLifespan={Boolean(drawer?.openLifespan)}
        saving={saving}
        serverError={drawerError}
        keyboardDisabled={pendingDiscard}
        onClose={closeDrawer}
        onSave={save}
        onRequestDiscard={() => setPendingDiscard(true)}
      />

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        id="gear-delete-confirm"
        title="删除装备"
        description={pendingDelete
          ? `确定删除「${gearDisplayName(pendingDelete)}」吗？训练与成绩记录会保留，只解除装备关联；装备信息与照片删除后不可恢复。`
          : ''}
        confirmLabel={deleting ? '删除中…' : '确认删除'}
        cancelLabel="取消"
        busy={deleting}
        danger
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
      />

      <ConfirmDialog
        open={pendingDiscard}
        id="gear-discard-confirm"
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
