import { cloneElement, isValidElement, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import Dropdown from '../src/components/Dropdown'
import ConfirmDialog from '../src/components/ConfirmDialog'
import {
  IconAlert,
  IconArrowRight,
  IconCalendar,
  IconCheck,
  IconEye,
  IconInfo,
  IconMountain,
  IconPlus,
  IconSave,
  IconShield,
  IconStar,
  IconTrash,
  IconUsers,
} from '../src/components/Icons'
import { Resource, request, offline } from '../src/api'
import { statusMap } from '../src/data/status'
import { reviewStatusOptions } from '../src/data/review'
import { groupCode, storedGroupCode } from '../src/data/groupCode'

const organizations = {
  certifier: '国际认证单位',
  guidance: '指导单位',
  host: '承办单位',
  operator: '运营单位',
  coOrganizer: '协办单位',
  titleSponsor: '赛事冠名',
  partners: '合作伙伴',
  expoVenue: 'EXPO场地',
}
const DRAFT_KEY = 'race-assistant-race-draft'

const TYPE_OPTIONS = [
  { value: 'trail', label: '越野' },
  { value: 'marathon', label: '马拉松' },
]
const STATUS_OPTIONS = [
  { value: 'open', label: '报名中' },
  { value: 'soon', label: '即将开放' },
  { value: 'full', label: '名额已满' },
  { value: 'closed', label: '已截止' },
]
const SOURCE_OPTIONS = [
  'AI 抓取',
  '赛事官网',
  '官方 API',
  '报名平台',
  '第三方聚合',
  '人工录入',
]

let groupSeq = 0
const emptyGroup = () => ({
  key: `g${++groupSeq}`,
  name: '',
  code: '',
  descent: '',
  description: '',
  earlyBirdUntil: '',
  earlyBirdFee: '',
  teamFee: '',
  specialFee: '',
  itraPoints: '',
  utmbPoints: '',
  extraPoints: [],
  distance: '',
  actualDistance: '',
  elevation: '',
  cutoff: '',
  startTime: '',
  fee: '',
  capacity: '',
  status: 'open',
  qualifying: '',
  experience: '',
  other: '',
})
const emptyForm = {
  name: '',
  type: 'trail',
  category: '',
  distance: '',
  elevation: '',
  date: '',
  location: '',
  organizer: '',
  ...Object.fromEntries(Object.keys(organizations).map((k) => [k, ''])),
  status: 'open',
  registerStart: '',
  deadline: '',
  fee: '',
  capacity: '',
  method: '',
  officialUrl: '',
  sourceType: '人工录入',
  reviewStatus: 'unreviewed',
  recommendationStars: 0,
  sourceUrl: '',
  note: '',
  description: '',
  groups: [emptyGroup()],
}
const splitElevation = (value = '') => {
  const parts = value.match(/[+-]?\d+(?:\.\d+)?/g) || []
  return { elevation: (parts[0] || '').replace(/^\+/, ''), descent: (parts[1] || '').replace(/^-/, '') }
}
const GROUP_CONTENT_FIELDS = [
  'name',
  'code',
  'descent',
  'description',
  'earlyBirdUntil',
  'earlyBirdFee',
  'teamFee',
  'specialFee',
  'itraPoints',
  'utmbPoints',
  'distance',
  'actualDistance',
  'elevation',
  'cutoff',
  'startTime',
  'fee',
  'capacity',
  'qualifying',
  'experience',
  'other',
]
function groupHasContent(group) {
  if (!group) return false
  if (GROUP_CONTENT_FIELDS.some((field) => String(group[field] ?? '').trim() !== '')) return true
  if (Array.isArray(group.extraPoints) && group.extraPoints.length > 0) return true
  return Boolean(group.status && group.status !== 'open')
}
const formatElevationPair = (up = '', down = '') => {
  const climb = up.trim().replace(/^[+-]/, '')
  const descent = down.trim().replace(/^[+-]/, '')
  return [climb && `+${climb}`, descent && `-${descent}`].filter(Boolean).join(' / ')
}

function loadDraft() {
  try {
    const raw = window.sessionStorage.getItem(DRAFT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object'
      ? { ...emptyForm, ...parsed, groups: (parsed.groups || []).map(g => {
          const defaults = emptyGroup()
          return { ...defaults, ...g, key: defaults.key }
        }) }
      : null
  } catch {
    return null
  }
}

function prefillFromRace(race) {
  const f = {
    ...emptyForm,
    ...race.form,
    reviewStatus: race.reviewStatus ?? race.form.reviewStatus ?? 'unreviewed',
    recommendationStars:
      race.recommendationStars ?? race.form.recommendationStars ?? 0,
  }
  const groups = f.groups.length
    ? f.groups
    : [{ name: f.category || '主组别', status: f.status }]
  return {
    ...f,
    registerStart: localTime(f.registerStart, '00:00'),
    deadline: localTime(f.deadline, '23:59'),
    groups: groups.map((g, i) => {
      const initial = emptyGroup()
      const group = { ...initial, ...g, key: initial.key }
      if (!group.descent) Object.assign(group, splitElevation(group.elevation || ''))
      for (const k of ['distance', 'elevation', 'fee', 'capacity']) {
        if (
          !i &&
          !groups.some((x) => x[k] || (k === 'fee' && x.earlyBirdFee)) &&
          /^\+?\d+(?:\.\d+)?(?: ?(?:km|m|米|公里|英里))?$/i.test(f[k])
        )
          group[k] = f[k]
      }
      group.distance = group.distance.replace(/\s*(km|公里)$/i, '')
      group.cutoff = group.cutoff.replace(/\s*(小时|h)$/i, '')
      group.elevation = group.elevation.replace(/^\+/, '')
      const start = group.startTime
      if (/^\d\d:\d\d$/.test(start)) group.startTime = f.date + 'T' + start
      else if (/^\d\d-\d\d /.test(start))
        group.startTime = f.date.slice(0, 5) + start.replace(' ', 'T')
      else if (/^\d{4}-\d\d-\d\d/.test(start)) group.startTime = localTime(start, '00:00').slice(0,16)
      return group
    }),
  }
}
function localTime(value, time) {
  return value.length === 10 && /^\d{4}-/.test(value)
    ? value + 'T' + time
    : value.replace(' ', 'T')
}
function withUnit(value, unit) {
  return /^\d+(\.\d+)?$/.test(value) ? value + ' ' + unit : value
}
function summarize(groups) {
  const prices = groups.flatMap((g) => [g.fee, g.earlyBirdFee]).filter(Boolean)
  const capacity = groups.map((g) => g.capacity).filter(Boolean)
  return {
    category: groups
      .map((g) => g.name.trim())
      .filter(Boolean)
      .join(' / '),
    distance: groups
      .map((g) => withUnit(g.distance, 'km'))
      .filter(Boolean)
      .join(' / '),
    elevation: groups[0]?.elevation || '',
    fee: prices.length ? String(Math.min(...prices)) : '',
    capacity: capacity.length
      ? String(capacity.reduce((n, v) => n + Number(v), 0))
      : '',
  }
}
function validate(form) {
  const errors = {}
  if (!form.name.trim()) errors.name = '请填写赛事名称'
  if (!form.type) errors.type = '请选择赛事类型'
  if (!form.date.trim()) errors.date = '请填写赛事日期'
  else if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date.trim()))
    errors.date = '日期格式应为 YYYY-MM-DD'
  if (!form.location.trim()) errors.location = '请填写赛事地点'
  if (!form.status) errors.status = '请选择报名状态'
  if (!reviewStatusOptions.some((option) => option.value === form.reviewStatus))
    errors.reviewStatus = '请选择审核状态'
  if (!Number.isInteger(form.recommendationStars) || form.recommendationStars < 0 || form.recommendationStars > 5)
    errors.recommendationStars = '推荐星级应为 1 至 5 星，或选择不推荐'
  if (!form.deadline.trim()) errors.deadline = '请填写报名截止时间'
  else if (form.deadline.slice(0, 10) > form.date)
    errors.deadline = '截止日期不能晚于比赛日期'
  if (form.registerStart > form.deadline)
    errors.registerStart = '开放时间不能晚于截止时间'
  const urlFields = [
    ['officialUrl', '官方报名链接'],
    ['sourceUrl', '来源 URL'],
  ]
  urlFields.forEach(([key, label]) => {
    const value = form[key].trim()
    if (value && !/^https?:\/\/\S+$/i.test(value))
      errors[key] = `${label}格式无效`
  })
  const groups = Array.isArray(form.groups) ? form.groups : []
  if (groups.length === 0) errors['groups.0.name'] = '至少填写一个组别'
  const names = new Set()
  groups.forEach((group, index) => {
    const prefix = `groups.${index}`
    const name = (group.name || '').trim()
    if (!name) errors[`${prefix}.name`] = '请填写组别名称'
    else if (names.has(name.toLowerCase()))
      errors[`${prefix}.name`] = '组别名称不能重复'
    else names.add(name.toLowerCase())
    if (
      group.distance &&
      !/^\d+(\.\d+)?\s*(km|公里|英里|m|米)?$/i.test(group.distance.trim())
    )
      errors[`${prefix}.distance`] = '距离格式如 100 km'
    const validNumber = v => /^\d+(\.\d+)?$/.test(v.trim()) && Number.isFinite(Number(v))
    if (group.actualDistance && (!validNumber(group.actualDistance) || Number(group.actualDistance) <= 0))
      errors[`${prefix}.actualDistance`] = '请输入大于零的公里数'
    for (const key of ['teamFee', 'specialFee', 'itraPoints', 'utmbPoints']) {
      if (group[key] && !validNumber(group[key])) errors[prefix + '.' + key] = '请填写非负数字'
    }
    group.extraPoints.forEach(({ name, value }, i) => {
      const key = prefix + '.extraPoints.' + i
      if (!name.trim()) errors[key + '.name'] = '请填写积分名称'
      if (!validNumber(value)) errors[key + '.value'] = '请填写非负数字'
    })
    if (group.earlyBirdFee && !/^\d+(\.\d+)?$/.test(group.earlyBirdFee))
      errors[prefix + '.earlyBirdFee'] = '早鸟价应为非负数字'
    if (group.earlyBirdFee && !group.earlyBirdUntil)
      errors[prefix + '.earlyBirdUntil'] = '请填写早鸟价截止日期'
    if (group.earlyBirdUntil && !/^\d{4}-\d{2}-\d{2}$/.test(group.earlyBirdUntil))
      errors[prefix + '.earlyBirdUntil'] = '请选择有效截止日期'
    if (group.fee && !/^\d+(\.\d+)?$/.test(group.fee.trim()))
      errors[`${prefix}.fee`] = '报名费应为数字'
    if (group.capacity && !/^\d+$/.test(group.capacity.trim()))
      errors[`${prefix}.capacity`] = '名额应为整数'
  })
  return errors
}

function Field({ label, required, error, hint, children, full = false }) {
  const id = useId()
  const feedbackId = `${id}-feedback`
  const requiredLabel = required ? `${label}（必填）` : label
  const requiredMarker = required ? (
    <>
      <span className="required" aria-hidden="true">*</span>
      <span className="sr-only">（必填）</span>
    </>
  ) : null
  const direct = isValidElement(children) && (children.type === 'input' || children.type === 'textarea')
  const dropdown = isValidElement(children) && children.type === Dropdown
  const control = direct ? cloneElement(children, {
    id,
    required: required || undefined,
    'aria-required': required ? 'true' : undefined,
    'aria-invalid': Boolean(error),
    'aria-describedby': error || hint ? feedbackId : undefined,
  }) : dropdown ? cloneElement(children, {
    ariaLabel: requiredLabel,
    'aria-invalid': Boolean(error),
    'aria-describedby': error || hint ? feedbackId : undefined,
  }) : children
  return (
    <div className={`field-block${full ? ' full' : ''}`}>
      {direct ? <label htmlFor={id}>{label}{requiredMarker}</label> :
        <span className="field-label">{label}{requiredMarker}</span>}
      {control}
      {error ? (
        <div id={feedbackId} className="field-error" role="alert"><IconAlert size={12} />{error}</div>
      ) : hint ? <div id={feedbackId} className="hint-text">{hint}</div> : null}
    </div>
  )
}

function Section({ step, icon: Icon, title, desc, children }) {
  return (
    <section className="form-panel">
      <h2>
        <span className="step">{step}</span>
        <Icon size={16} />
        {title}
      </h2>
      <p className="form-section-desc">{desc}</p>
      {children}
    </section>
  )
}

export default function NewRace() {
  const [params] = useSearchParams()
  const id = params.get('edit')
  return id ? (
    <Resource path={'admin/races/' + encodeURIComponent(id)}>
      {(race) => <Editor key={id} race={race} />}
    </Resource>
  ) : (
    <Editor />
  )
}
function Editor({ race }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [saving, setSaving] = useState(false)
  const [values, setForm] = useState(() => {
    if (race) return prefillFromRace(race)
    const draft = loadDraft()
    return draft ? prefillFromRace({ form: draft }) : emptyForm
  })
  const form = useMemo(
    () => ({ ...values, ...summarize(values.groups) }),
    [values],
  )
  const [errors, setErrors] = useState({})
  const [collapsedGroups, setCollapsedGroups] = useState(() => new Set())
  const [dirty, setDirty] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const [pendingRemoveKey, setPendingRemoveKey] = useState(null)
  const [historyLeaveOpen, setHistoryLeaveOpen] = useState(false)
  const [savedGroupKeys] = useState(() => new Set(race ? values.groups.map((g) => g.key) : []))
  const removeCancelRef = useRef(null)
  const lastRemoveKeyRef = useRef(null)
  const allowHistoryLeaveRef = useRef(false)

  useEffect(() => {
    if (pendingRemoveKey) {
      removeCancelRef.current?.focus()
      return
    }
    if (lastRemoveKeyRef.current) {
      const key = lastRemoveKeyRef.current
      lastRemoveKeyRef.current = null
      document.getElementById('group-remove-' + key)?.focus()
    }
  }, [pendingRemoveKey])

  const typeLabel =
    TYPE_OPTIONS.find((o) => o.value === form.type)?.label || '越野'
  const status = statusMap[form.status] || statusMap.open
  const preview = useMemo(
    () => ({
      name: form.name || '未命名赛事',
      category:
        form.category || (form.type === 'trail' ? '越野系列' : '城市马拉松'),
      distance: form.distance || '待公布',
      elevation: form.elevation ? `+${form.elevation}` : '待公布',
      date: form.date || '待填写',
      location: form.location || '待填写',
      organizer: form.organizer || '待公布',
      deadline: form.deadline.replace('T', ' ') || '待公布',
      fee: form.fee ? `¥ ${form.fee} 起` : '待公布',
      capacity: form.capacity || '待公布',
      method: form.method || '待公布',
    }),
    [form],
  )

  function clearError(key) {
    setErrors((prev) => {
      if (!prev[key]) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  function update(key, value) {
    setForm((prev) => ({ ...prev, [key]: value }))
    setDirty(true)
    clearError(key)
    setFeedback(null)
  }

  function updateSourceType(value) {
    setForm((prev) => ({
      ...prev,
      sourceType: value,
      ...(!race
        ? {
            reviewStatus:
              value === 'AI 抓取'
                ? 'auto_fetched'
                : prev.sourceType === 'AI 抓取' && prev.reviewStatus === 'auto_fetched'
                  ? 'unreviewed'
                  : prev.reviewStatus,
          }
        : {}),
    }))
    setDirty(true)
    clearError('reviewStatus')
    setFeedback(null)
  }

  function updateGroup(key, field, value) {
    const errorKey = `groups.${form.groups.findIndex((g) => g.key === key)}.${field}`
    setForm((prev) => ({
      ...prev,
      groups: prev.groups.map((group) =>
        group.key === key ? { ...group, [field]: value } : group,
      ),
    }))
    setDirty(true)
    if (field === 'extraPoints') {
      setErrors(prev => Object.fromEntries(
        Object.entries(prev).filter(([k]) => !k.startsWith(errorKey + '.')),
      ))
    } else clearError(errorKey)
    if (field === 'name') {
      setErrors((prev) => {
        const next = { ...prev }
        Object.keys(next).forEach((k) => {
          if (k.startsWith('groups.') && k.endsWith('.name')) delete next[k]
        })
        return next
      })
    }
    setFeedback(null)
  }

  function addGroup() {
    setForm((prev) => ({
      ...prev,
      groups: [...(prev.groups || []), emptyGroup()],
    }))
    setDirty(true)
    setFeedback(null)
  }

  function removeGroup(key) {
    setForm((prev) => {
      const groups = (prev.groups || []).filter((group) => group.key !== key)
      return { ...prev, groups: groups.length ? groups : [emptyGroup()] }
    })
    setDirty(true)
    setErrors({})
    setFeedback(null)
    lastRemoveKeyRef.current = null
    setPendingRemoveKey(null)
  }

  function requestRemoveGroup(group) {
    if ((values.groups || []).length <= 1) return
    if (savedGroupKeys.has(group.key) || groupHasContent(group)) {
      lastRemoveKeyRef.current = group.key
      setPendingRemoveKey(group.key)
      return
    }
    removeGroup(group.key)
  }

  function cancelRemoveGroup() {
    setPendingRemoveKey(null)
  }

  useEffect(() => {
    if (!dirty) return undefined
    function beforeUnload(event) {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [dirty])

  function pushHistoryGuard() {
    if (typeof window === 'undefined' || !window.history?.pushState) return
    const state = window.history.state && typeof window.history.state === 'object' ? window.history.state : {}
    window.history.pushState(
      {
        usr: state.usr ?? null,
        key: `newrace-guard-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        idx: typeof state.idx === 'number' ? state.idx + 1 : 0,
        __newRaceGuard: true,
      },
      '',
      window.location.href,
    )
  }

  // 浏览器后退/前进同样确认，避免非数据路由直接丢弃草稿。
  useEffect(() => {
    if (!dirty || typeof window === 'undefined') return undefined
    if (!window.history.state?.__newRaceGuard) pushHistoryGuard()
    function onPopState() {
      if (allowHistoryLeaveRef.current) {
        allowHistoryLeaveRef.current = false
        return
      }
      if (window.history.state?.__newRaceGuard) return
      if (
        window.location.pathname !== location.pathname ||
        window.location.search !== location.search ||
        window.location.hash !== location.hash
      ) return
      setHistoryLeaveOpen(true)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [dirty, location.pathname, location.search, location.hash])

  function cancelHistoryLeave() {
    setHistoryLeaveOpen(false)
    if (typeof window !== 'undefined' && !window.history.state?.__newRaceGuard) {
      pushHistoryGuard()
    }
  }

  function confirmHistoryLeave() {
    setHistoryLeaveOpen(false)
    if (typeof window === 'undefined') return
    allowHistoryLeaveRef.current = true
    window.history.back()
  }

  useEffect(() => {
    if (!dirty) return undefined
    function intercept(event) {
      const link = event.target.closest?.('a[href]')
      if (!link) return
      const href = link.getAttribute('href') || ''
      if (href.startsWith('#') || href.startsWith('/')) {
        if (!window.confirm('有未保存的修改，确定离开吗？')) {
          event.preventDefault()
          event.stopPropagation()
        }
      }
    }
    document.addEventListener('click', intercept, true)
    return () => document.removeEventListener('click', intercept, true)
  }, [dirty])

  function handleSaveDraft() {
    try {
      window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(form))
    } catch {
      return setFeedback({
        tone: 'error',
        title: '草稿保存失败',
        text: '请检查本地存储权限。',
      })
    }
    setDirty(false)
    setFeedback({
      tone: 'info',
      title: '草稿已保存',
      text: '内容已保存在本地，下次打开本页会自动恢复。',
    })
  }

  async function handleSubmit(event) {
    event.preventDefault()
    const found = validate(form)
    setErrors(found)
    const invalidEntries = Object.entries(found)
    if (invalidEntries.length > 0) {
      const firstKey = invalidEntries[0][0]
      const groupMatch = firstKey.match(/^groups\.(\d+)\.(.+)$/)
      if (groupMatch) {
        const targetGroup = (form.groups || [])[Number(groupMatch[1])]
        if (targetGroup && collapsedGroups.has(targetGroup.key)) {
          setCollapsedGroups((prev) => {
            const next = new Set(prev)
            next.delete(targetGroup.key)
            return next
          })
        }
      }
      setFeedback({
        tone: 'error',
        title: '提交失败',
        text: `有 ${invalidEntries.length} 项内容需要检查，请修正后重新提交。`,
        errors: found,
      })
      const selector = groupMatch
        ? `[name="group-${groupMatch[1]}-${groupMatch[2]}"]`
        : `[name="${firstKey}"]`
      const reduceMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          const field =
            document.querySelector(selector) ||
            document.querySelector('.newrace-cols [aria-invalid="true"]')
          const details = field?.closest('details')
          if (details) details.open = true
          field?.scrollIntoView({
            behavior: reduceMotion ? 'auto' : 'smooth',
            block: 'center',
          })
          field?.focus()
        })
      })
      return
    }
    if (saving) return
    setSaving(true)
    try {
      const saved = await request(
        'admin/races' + (race ? '/' + race.id : ''),
        race ? 'PUT' : 'POST',
        {
          ...form,
          groups: form.groups.map((group) => ({
            ...group,
            code: storedGroupCode(group.code),
            elevation: formatElevationPair(group.elevation, group.descent),
          })),
          aiFetched: !race && form.sourceType === 'AI 抓取',
          version: race?.version,
        },
      )
      setDirty(false)
      if (!race)
        try {
          sessionStorage.removeItem(DRAFT_KEY)
        } catch {}
      navigate('/admin', { replace: true, state: { saved: saved.name } })
    } catch (error) {
      setFeedback({ tone: 'error', title: '保存失败', text: error.message })
      setSaving(false)
      window.scrollTo(0, 0)
    }
  }

  function handleCancel() {
    if (!dirty || window.confirm('有未保存的修改，确定离开吗？')) navigate('/admin')
  }

  const inputProps = (key) => ({
    name: key,
    value: form[key],
    'aria-invalid': Boolean(errors[key]),
    onChange: (e) => update(key, e.target.value),
  })

  return (
    <>
      <section className="newrace-hero">
        <div>
          <span className="eyebrow">
            <IconShield size={12} /> 管理后台 · 人工维护
          </span>
          <h1>{race ? '编辑赛事' : '新增赛事数据'}</h1>
          <p>
            录入赛事基础信息、报名方式与数据来源，右侧卡片会随填写实时更新。
          </p>
        </div>
        <div className="stats">
          <div className="stat">
            <div className="n">4</div>
            <div className="l">信息分区</div>
          </div>
          <div className="stat cta">
            <div className="n">{form.groups.length}</div>
            <div className="l">参赛组别</div>
          </div>
        </div>
      </section>

      <div className="crumb">
        <Link to="/admin">数据维护</Link>
        <span>/</span>
        <span className="now">{race ? '编辑赛事' : '新增赛事数据'}</span>
      </div>

      {feedback && (
        <div
          className={`success-banner${feedback.tone === 'error' ? ' error' : ''}${feedback.tone === 'info' ? ' info' : ''}`}
          role={feedback.tone === 'error' ? 'alert' : 'status'}
        >
          {feedback.tone === 'success' ? (
            <IconCheck size={18} />
          ) : feedback.tone === 'error' ? (
            <IconAlert size={18} />
          ) : (
            <IconInfo size={18} />
          )}
          <div>
            <b>{feedback.title}</b>
            {feedback.text}
            {feedback.errors && (
              <ul className="error-summary-list">
                {Object.entries(feedback.errors).map(([key, message]) => (
                  <li key={key}>{message}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <form className="newrace-cols" onSubmit={handleSubmit} noValidate>
        <div>
          <Section
            step="01"
            icon={IconStar}
            title="基本信息"
            desc="赛事名称、类型、时间、地点与赛事说明，是列表和详情页的核心信息。"
          >
            <div className="form-grid">
              <Field label="赛事名称" required error={errors.name} full>
                <input
                  {...inputProps('name')}
                  placeholder="例如：杭州越野 100 英里 2027"
                />
              </Field>
              <Field label="赛事类型" required error={errors.type}>
                <Dropdown
                  value={form.type}
                  onChange={(v) => update('type', v)}
                  options={TYPE_OPTIONS}
                  ariaLabel="赛事类型"
                />
              </Field>
              <Field label="赛事日期" required error={errors.date}>
                <input type="date" {...inputProps('date')} />
              </Field>
              <Field label="赛事地点" required error={errors.location}>
                <input
                  {...inputProps('location')}
                  placeholder="例如：浙江 · 杭州"
                />
              </Field>
              <Field label="主办单位">
                <input
                  {...inputProps('organizer')}
                  placeholder="例如：杭州市体育局"
                />
              </Field>
              {Object.entries(organizations).map(([key, label]) => (
                <Field key={key} label={label}>
                  <input {...inputProps(key)} />
                </Field>
              ))}
              <Field label="赛事说明" full>
                <textarea {...inputProps('description')} placeholder="介绍赛事路线、背景与参赛体验…" />
              </Field>
            </div>
          </Section>

          <Section
            step="02"
            icon={IconUsers}
            title="组别设置"
            desc="每个组别独立配置距离、爬升、关门时间、费用、名额与参赛要求；至少一个组别。"
          >
            <div className="group-toolbar">
              <span className="group-count">
                <IconStar size={12} />共 {form.groups?.length || 0} 个组别
              </span>
              {(form.groups || []).length <= 1 && (
                <span className="group-min-note" id="group-min-note">
                  至少保留一个组别，最后一组无法删除
                </span>
              )}
              <button type="button" className="btn primary" onClick={addGroup}>
                <IconPlus size={12} />
                添加组别
              </button>
            </div>
            {(form.groups || []).map((group, index) => {
              const prefix = 'groups.' + index + '.'
              const inputPrefix = 'group-' + index + '-'
              const groupName = group.name.trim() || `组别 ${index + 1}`
              const isOnlyGroup = (form.groups || []).length <= 1
              const confirmingRemove = pendingRemoveKey === group.key
              const numeric = (key, label, hint) => (
                <Field label={label} hint={hint} error={errors[prefix + key]}>
                  <input name={inputPrefix + key} inputMode="decimal" value={group[key]}
                    onChange={e => updateGroup(group.key, key, e.target.value)} />
                </Field>
              )
              return (
              <div className="group-card" key={group.key}>
                <div className={`group-card-head${collapsedGroups.has(group.key) ? ' is-collapsed' : ''}`}>
                  <span className="idx">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <b>{group.name.trim() || `组别 ${index + 1}`}</b>
                  <span className="pill b">
                    {
                      STATUS_OPTIONS.find((o) => o.value === group.status)
                        ?.label
                    }
                  </span>
                  <button
                    type="button"
                    className="btn group-collapse"
                    aria-expanded={!collapsedGroups.has(group.key)}
                    onClick={() => setCollapsedGroups((prev) => {
                      const next = new Set(prev)
                      if (next.has(group.key)) next.delete(group.key)
                      else next.add(group.key)
                      return next
                    })}
                  >
                    {collapsedGroups.has(group.key) ? '展开' : '收起'}
                  </button>
                  <button
                    type="button"
                    id={`group-remove-${group.key}`}
                    className="btn danger"
                    disabled={isOnlyGroup || confirmingRemove}
                    onClick={() => requestRemoveGroup(group)}
                    aria-describedby={isOnlyGroup ? 'group-min-note' : undefined}
                    title={
                      isOnlyGroup
                        ? '至少保留一个组别，无法删除最后一组'
                        : `删除组别「${groupName}」`
                    }
                  >
                    <IconTrash size={12} />
                    删除
                  </button>
                </div>
                {confirmingRemove && (
                  <div
                    className="inline-confirm group-remove-confirm"
                    role="group"
                    aria-label={`确认删除组别 ${groupName}`}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') {
                        event.stopPropagation()
                        cancelRemoveGroup()
                      }
                    }}
                  >
                    <p>
                      确认删除组别「{groupName}」？该组已填写的内容将被丢弃且不可恢复。
                    </p>
                    <div className="inline-confirm-actions">
                      <button
                        type="button"
                        className="btn"
                        ref={removeCancelRef}
                        onClick={() => cancelRemoveGroup()}
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        className="btn danger"
                        onClick={() => removeGroup(group.key)}
                      >
                        确认删除
                      </button>
                    </div>
                  </div>
                )}
                {!collapsedGroups.has(group.key) && <div className="group-grid">
                  <Field
                    label="组别名称"
                    required
                    error={errors[`groups.${index}.name`]}
                    full
                  >
                    <input
                      name={`group-${index}-name`}
                      value={group.name}
                      onChange={(e) =>
                        updateGroup(group.key, 'name', e.target.value)
                      }
                      placeholder="例如：UTMB / 100 英里组"
                    />
                  </Field>
                  <Field label="组别代号">
                    <input name={inputPrefix + 'code'} value={groupCode(group)}
                      onChange={e => updateGroup(group.key, 'code', e.target.value)} placeholder="例如：42K" />
                  </Field>
                  {numeric('itraPoints', 'ITRA 积分')}
                  <Field
                    label={form.type === 'trail' ? '官方距离（km）' : '距离（km）'}
                    error={errors[`groups.${index}.distance`]}
                  >
                    <input
                      name={`group-${index}-distance`}
                      value={group.distance}
                      onChange={(e) =>
                        updateGroup(group.key, 'distance', e.target.value)
                      }
                      inputMode="decimal"
                      placeholder="100"
                    />
                  </Field>
                  {form.type === 'trail' && (
                    <Field label="实际距离（km）" error={errors[`groups.${index}.actualDistance`]}>
                      <input
                        name={`group-${index}-actualDistance`}
                        value={group.actualDistance}
                        onChange={(e) => updateGroup(group.key, 'actualDistance', e.target.value)}
                        inputMode="decimal"
                        placeholder="例如：41.8"
                      />
                    </Field>
                  )}
                  <Field label="累计爬升/下降（米）">
                    <div className="field-inline">
                      <input name={`group-${index}-elevation`} type="number" min="0" step="any"
                        aria-label={`组别 ${index + 1} 爬升（米）`} value={group.elevation}
                        onChange={e => updateGroup(group.key, 'elevation', e.target.value)} placeholder="爬升" />
                      <input name={`group-${index}-descent`} type="number" min="0" step="any"
                        aria-label={`组别 ${index + 1} 下降（米）`} value={group.descent}
                        onChange={e => updateGroup(group.key, 'descent', e.target.value)} placeholder="下降" />
                    </div>
                  </Field>
                  <Field label="关门时间（小时）">
                    <input
                      name={`group-${index}-cutoff`}
                      value={group.cutoff}
                      onChange={(e) =>
                        updateGroup(group.key, 'cutoff', e.target.value)
                      }
                      inputMode="decimal"
                      placeholder="30"
                    />
                  </Field>
                  <Field label="起跑时间" hint={group.startTime && !/^\d{4}-\d\d-\d\dT/.test(group.startTime) ? "原值："+group.startTime+"，未选择新时间时保留" : ""}>
                    <input
                      name={`group-${index}-startTime`}
                      value={group.startTime}
                      onChange={(e) =>
                        updateGroup(group.key, 'startTime', e.target.value)
                      }
                      type="datetime-local"
                    />
                  </Field>
                  <Field label="报名状态">
                    <Dropdown
                      value={group.status}
                      onChange={(v) => updateGroup(group.key, 'status', v)}
                      options={STATUS_OPTIONS}
                      ariaLabel={`组别 ${index + 1} 报名状态`}
                    />
                  </Field>
                  <Field
                    label="早鸟价（元）"
                    error={errors['groups.' + index + '.earlyBirdFee']}
                  >
                    <input
                      name={'group-' + index + '-earlyBirdFee'}
                      inputMode="decimal"
                      value={group.earlyBirdFee}
                      onChange={(e) =>
                        updateGroup(group.key, 'earlyBirdFee', e.target.value)
                      }
                    />
                  </Field>
                  <Field label="早鸟价截止日期" error={errors[prefix + 'earlyBirdUntil']}>
                    <input name={inputPrefix + 'earlyBirdUntil'} type="date" value={group.earlyBirdUntil}
                      onChange={e => updateGroup(group.key, 'earlyBirdUntil', e.target.value)} />
                  </Field>
                  <Field
                    label="报名费（元）"
                    error={errors[`groups.${index}.fee`]}
                  >
                    <input
                      name={`group-${index}-fee`}
                      value={group.fee}
                      onChange={(e) =>
                        updateGroup(group.key, 'fee', e.target.value)
                      }
                      placeholder="580"
                    />
                  </Field>
                  <Field
                    label="名额（人）"
                    error={errors[`groups.${index}.capacity`]}
                    hint="非负整数，留空表示未公布"
                  >
                    <input
                      name={inputPrefix + 'capacity'}
                      value={group.capacity}
                      inputMode="numeric"
                      onChange={(e) =>
                        updateGroup(group.key, 'capacity', e.target.value)
                      }
                      placeholder="例如：500"
                    />
                  </Field>
                  <details className="full group-prices">
                    <summary>团报价与特殊价格{(group.teamFee || group.specialFee) && ' · 已填'}</summary>
                    <div className="group-grid">
                      {numeric('teamFee', '团报价', '元')}
                      {numeric('specialFee', '特殊价格', '元')}
                    </div>
                  </details>
                  {numeric('utmbPoints', 'UTMB 积分')}
                  {group.extraPoints.map((point, i) => (
                    <div className="full group-grid" key={i}>
                      {['name', 'value'].map(field => {
                        const key = 'extraPoints.' + i + '.' + field
                        return (
                          <Field key={field} label={field === 'name' ? '积分名称' : '积分值'}
                            error={errors[prefix + key]}>
                            <input name={inputPrefix + key} value={point[field]}
                              inputMode={field === 'value' ? 'decimal' : 'text'}
                              onChange={e => updateGroup(group.key, 'extraPoints',
                                group.extraPoints.map((p, j) => j === i ? { ...p, [field]: e.target.value } : p))} />
                          </Field>
                        )
                      })}
                      <button className="btn" type="button" onClick={() =>
                        updateGroup(group.key, 'extraPoints', group.extraPoints.filter((_, j) => j !== i))}>
                        <IconTrash size={12} />删除此积分
                      </button>
                    </div>
                  ))}
                  <div className="full">
                    <button type="button" className="btn" onClick={() =>
                      updateGroup(group.key, 'extraPoints', [...group.extraPoints, { name: '', value: '' }])}>
                      + 添加其他积分
                    </button>
                  </div>
                  <Field label="组别描述（可选）" full>
                    <textarea name={inputPrefix + 'description'} value={group.description}
                      onChange={e => updateGroup(group.key, 'description', e.target.value)}
                      placeholder="填写该组别的特点或补充说明" />
                  </Field>
                  <Field label="参赛要求" full>
                    <textarea
                      name={`group-${index}-other`}
                      value={group.other}
                      onChange={(e) =>
                        updateGroup(group.key, 'other', e.target.value)
                      }
                      placeholder="例如：满 18 周岁，需提交健康证明"
                    />
                  </Field>
                  </div>}
              </div>
              )
            })}
          </Section>

          <Section
            step="03"
            icon={IconCalendar}
            title="报名信息"
            desc="报名窗口、费用与名额将用于展示报名信息。"
          >
            <div className="form-grid">
              <Field label="报名状态" required error={errors.status}>
                <Dropdown
                  value={form.status}
                  onChange={(v) => update('status', v)}
                  options={STATUS_OPTIONS}
                  ariaLabel="报名状态"
                />
              </Field>
              <Field label="报名方式">
                <Dropdown
                  ariaLabel="报名方式"
                  value={form.method}
                  options={[
                    { value: '', label: '请选择' },
                    ...new Set(
                      ['先到先得', '抽签', form.method].filter(Boolean),
                    ),
                  ]}
                  onChange={(v) => update('method', v)}
                />
              </Field>
              <Field label="报名开始时间" error={errors.registerStart}>
                <input type="datetime-local" {...inputProps('registerStart')} />
              </Field>
              <Field label="报名截止时间" required error={errors.deadline}>
                <input type="datetime-local" {...inputProps('deadline')} />
              </Field>
              <Field label="官方报名链接" error={errors.officialUrl} full>
                <input
                  {...inputProps('officialUrl')}
                  placeholder="https://example.com/register"
                />
              </Field>
            </div>
          </Section>

          <Section
            step="04"
            icon={IconMountain}
            title="数据来源"
            desc="保留来源线索，便于后续交叉校验与人工复核。"
          >
            <div className="form-grid">
              <Field label="来源类型" required>
                <Dropdown
                  value={form.sourceType}
                  onChange={updateSourceType}
                  options={SOURCE_OPTIONS}
                  ariaLabel="来源类型"
                />
              </Field>
              <Field label="来源 URL" error={errors.sourceUrl}>
                <input
                  {...inputProps('sourceUrl')}
                  placeholder="https://example.com/race"
                />
              </Field>
              <Field label="备注" full>
                <input
                  {...inputProps('note')}
                  placeholder="例如：官网公告已核对，等待二次确认"
                />
              </Field>
            </div>
          </Section>

          <Section
            step="05"
            icon={IconShield}
            title="审核与推荐"
            desc="审核状态仅在管理端显示；推荐星级会在用户端显示。"
          >
            <div className="form-grid">
              <Field label="审核状态" required error={errors.reviewStatus} hint="AI 抓取的新赛事会自动标记为「自动抓取」。">
                <Dropdown
                  value={form.reviewStatus}
                  onChange={(value) => update('reviewStatus', value)}
                  options={reviewStatusOptions}
                  ariaLabel="审核状态"
                />
              </Field>
              <Field label="推荐星级" error={errors.recommendationStars} hint="5 星赛事会在用户端自动显示红色「推荐」印章。">
                <Dropdown
                  value={form.recommendationStars}
                  onChange={(value) => update('recommendationStars', value)}
                  options={[
                    { value: 0, label: '不推荐' },
                    ...Array.from({ length: 5 }, (_, index) => ({
                      value: index + 1,
                      label: `${index + 1} 星`,
                    })),
                  ]}
                  ariaLabel="推荐星级"
                />
              </Field>
            </div>
          </Section>

          <div className="form-panel">
            <div className="form-actions">
              <button
                type="submit"
                disabled={saving || offline}
                className="btn cta"
              >
                {saving ? '保存中…' : offline ? '离线预览' : '保存赛事'}{' '}
                <IconArrowRight size={14} />
              </button>
              {!race && (
                <button type="button" className="btn" onClick={handleSaveDraft}>
                  <IconSave size={13} />
                  保存草稿
                </button>
              )}
              <button
                type="button"
                className="btn danger"
                onClick={handleCancel}
              >
                取消
              </button>
              <span className="save-note">
                带 <span aria-hidden="true" style={{ color: 'var(--cta)' }}>*</span>
                <span className="sr-only">（星号）</span> 的字段为必填项；离开未保存页面会提示。
              </span>
            </div>
          </div>
        </div>

        <aside className="preview-sticky">
          <div className="preview-card">
            <h3>
              <IconEye size={15} />
              赛事卡片实时预览
            </h3>
            <div className="preview-hero-card">
              <div className="top">
                <span className="badge">{typeLabel}</span>
                <span className="status">{status.label}</span>
              </div>
              <div className="p-name">{preview.name}</div>
              <div className="p-sub">
                {preview.category} · {preview.organizer}
              </div>
              <div className="preview-facts">
                <div className="preview-fact">
                  <span>比赛日期</span>
                  <b>{preview.date}</b>
                </div>
                <div className="preview-fact">
                  <span>地点</span>
                  <b>{preview.location}</b>
                </div>
                <div className="preview-fact">
                  <span>距离</span>
                  <b>{preview.distance}</b>
                </div>
                <div className="preview-fact">
                  <span>爬升</span>
                  <b>{preview.elevation}</b>
                </div>
              </div>
              <div className="preview-foot">
                <span>
                  报名截止{' '}
                  <b className="preview-deadline">{preview.deadline}</b>
                </span>
                <span className="btn primary" style={{ padding: '5px 9px' }}>
                  去报名
                </span>
              </div>
              <div className="preview-groups">
                <span className="cap">
                  组别 · {(form.groups || []).length} 个
                </span>
                {(form.groups || []).map((group, index) => (
                  <div className="preview-group" key={group.key}>
                    <span>
                      {index + 1}. {group.name.trim() || `组别 ${index + 1}`}
                    </span>
                    <b>{withUnit(group.distance, 'km') || '待公布'}</b>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="preview-card">
            <h3>
              <IconUsers size={15} />
              报名摘要
            </h3>
            <div className="row">
              <span className="l">报名方式</span>
              <span className="r">{preview.method}</span>
            </div>
            <div className="row">
              <span className="l">报名费</span>
              <span className="r mono">{preview.fee}</span>
            </div>
            <div className="row">
              <span className="l">名额</span>
              <span className="r">{preview.capacity}</span>
            </div>
            <div className="row">
              <span className="l">来源</span>
              <span className="r">{form.sourceType}</span>
            </div>
          </div>
          <p className="preview-note">
            预览内容仅来自当前表单，不会自动保存；保存后写入赛事记录。
          </p>
          <div className="tip">
            <div className="row">
              <IconInfo size={16} />
              录入提示
            </div>
            保存后立即更新赛事记录，下架的赛事仍保持下架。
          </div>
        </aside>
      </form>
      <ConfirmDialog
        open={historyLeaveOpen}
        id="newrace-leave-confirm"
        title="离开当前页面？"
        description="当前有未保存的修改，离开后这些修改将丢失。"
        confirmLabel="放弃修改并离开"
        cancelLabel="继续编辑"
        danger
        onCancel={cancelHistoryLeave}
        onConfirm={confirmHistoryLeave}
      />
    </>
  )
}
