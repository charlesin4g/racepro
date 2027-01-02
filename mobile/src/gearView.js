// 装备管理页面展示/组合纯逻辑（可被 node --test import）。
// 领域规则（常量、校验、表单载荷、筛选排序、展示格式化）统一来自仓库根 shared/gear.js，
// 此处只做移动端页面层的组合与展示格式化，不复制口径。
import {
  GEAR_CATEGORIES,
  formatGearKm,
  formatGearPercent,
  formatUsageKm,
  gearCategoryMeta,
  gearDisplayName,
  gearStatusMeta,
  wearStateLabel,
  wearStateTone,
} from '../../shared/gear.js'
import { formatDuration, trainingTypeMeta } from '../../shared/trainings.js'
import { resultStatusMeta } from '../../shared/resultPresentation.js'

export const GEAR_CATEGORY_FILTER_OPTIONS = [
  { value: 'all', label: '全部类别' },
  ...GEAR_CATEGORIES.map((item) => ({ value: item.value, label: item.label })),
]

export const GEAR_STATUS_FILTER_OPTIONS = [
  { value: 'active', label: '在用' },
  { value: 'retired', label: '退役' },
  { value: 'all', label: '全部' },
]

// 表单字段顺序（错误汇总与首个错误聚焦用），与 PC GearDrawer 的 FIELD_ORDER 一致。
export const GEAR_FORM_FIELD_ORDER = [
  'name',
  'brand',
  'model',
  'category',
  'purchaseDate',
  'priceCny',
  'lifespanKm',
  'lifespanElevationM',
  'status',
  'notes',
]

export const DELETE_GEAR_CONFIRM_SUFFIX = '训练与成绩记录会保留，只解除装备关联；装备信息与照片删除后不可恢复。'

export function deleteGearConfirmText(gear) {
  return `确定删除「${gearDisplayName(gear)}」吗？${DELETE_GEAR_CONFIRM_SUFFIX}`
}

function hasValue(value) {
  return value !== null && value !== undefined && value !== ''
}

export function clampProgressPercent(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return 0
  return Math.max(0, Math.min(100, Math.round(number * 10) / 10))
}

// 进度条展示口径与 PC GearProgress 一致：无 lifespanPercent 时不渲染进度条，显示「未设置寿命阈值」。
export function gearProgressView(gear = {}) {
  const percentText = formatGearPercent(gear?.lifespanPercent)
  const hasPercent = percentText !== ''
  const wearLabel = wearStateLabel(gear?.wearState)
  const wearTone = wearStateTone(gear?.wearState)
  const barWidth = hasPercent ? clampProgressPercent(gear.lifespanPercent) : 0
  const rawRemaining = gear?.remainingKm === null || gear?.remainingKm === undefined
    ? null : Number(gear.remainingKm)
  const remainingKm = rawRemaining !== null && Number.isFinite(rawRemaining)
    ? Math.max(0, rawRemaining) : null
  return {
    percentText,
    hasPercent,
    wearLabel,
    wearTone,
    barWidth,
    remainingKm,
    remainingText: remainingKm !== null ? `剩余 ≈ ${formatGearKm(remainingKm)} km` : '',
    ariaValueText: hasPercent ? `${percentText}（${wearLabel}）` : '未设置寿命阈值',
  }
}

export function gearCardMeta(gear = {}) {
  const category = gearCategoryMeta(gear?.category)
  const status = gearStatusMeta(gear?.status)
  return {
    name: gearDisplayName(gear),
    categoryLabel: category.label,
    categoryTone: category.tone,
    statusLabel: status.label,
    statusTone: status.tone,
    usageKmText: formatUsageKm(gear?.usageKm),
    useCountText: `${Number(gear?.useCount) || 0} 次`,
  }
}

export function formatPriceCny(value) {
  if (value === null || value === undefined || value === '') return ''
  const number = Number(value)
  if (!Number.isFinite(number)) return ''
  return `¥${(Math.round(number * 100) / 100).toFixed(2)}`
}

export function formatElevationM(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return '0 m'
  return `${Math.round(number)} m`
}

export function lifespanKmText(value) {
  if (value === null || value === undefined || value === '') return ''
  return `${formatGearKm(value)} km`
}

export function lifespanElevationText(value) {
  if (value === null || value === undefined || value === '') return ''
  return `${Number(value)} m`
}

// 详情页累计统计四格（与 PC GearDetailDrawer 一致）。
export function gearDetailStats(gear = {}) {
  const progress = gearProgressView(gear)
  return [
    { key: 'usageKm', label: '累计里程', value: formatUsageKm(gear?.usageKm) },
    { key: 'usageElevationM', label: '累计爬升', value: formatElevationM(gear?.usageElevationM) },
    { key: 'useCount', label: '使用次数', value: `${Number(gear?.useCount) || 0} 次` },
    {
      key: 'remainingKm',
      label: '剩余寿命',
      value: progress.remainingKm !== null ? `≈ ${formatGearKm(progress.remainingKm)} km` : '未设置寿命里程',
    },
  ]
}

// 详情页寿命说明文案（与 PC 一致）。
export function gearDetailWearNote(gear = {}) {
  const progress = gearProgressView(gear)
  if (!progress.hasPercent) return '设置寿命里程或寿命爬升后，将显示寿命进度与更换提示。'
  return `当前磨损状态：${progress.wearLabel}${progress.remainingKm !== null
    ? `，剩余 ≈ ${formatGearKm(progress.remainingKm)} km` : ''}`
}

// 列表顶部概览：只统计在用装备。
export function summarizeGearList(items) {
  const list = Array.isArray(items) ? items : []
  const active = list.filter((gear) => gear && gear.status !== 'retired')
  const totalKm = active.reduce((sum, gear) => sum + (Number(gear.usageKm) || 0), 0)
  const dueCount = active.filter((gear) => gear.wearState === 'near' || gear.wearState === 'replace').length
  return {
    activeCount: active.length,
    totalKm: Math.round(totalKm * 100) / 100,
    dueCount,
  }
}

// 退役/恢复的下一步状态与文案。
export function nextStatusAction(gear = {}) {
  const retired = gear?.status === 'retired'
  return {
    next: retired ? 'active' : 'retired',
    label: retired ? '恢复为在用' : '设为退役',
    doneNotice: retired ? '装备已恢复为在用。' : '装备已退役。',
  }
}

// 关联明细（kind: training | result）展示视图，字段以 backend/isolated-store.mjs gearUsageItem 为准。
export function usageItemView(entry = {}) {
  const counted = entry?.counted !== false
  if (entry?.kind === 'training') {
    const meta = trainingTypeMeta(entry.type)
    const details = [
      hasValue(entry.distanceKm) ? `${formatGearKm(entry.distanceKm)} km` : '',
      hasValue(entry.durationMin) ? formatDuration(entry.durationMin) : '',
      hasValue(entry.elevationGainM) ? `+${Number(entry.elevationGainM)} m` : '',
    ].filter(Boolean).join(' · ')
    return {
      key: `training-${entry.id}`,
      kind: 'training',
      kindLabel: '训练',
      pillLabel: meta.label,
      pillTone: meta.tone,
      date: entry.date || '日期未知',
      title: '',
      details: details || '无距离/时长数据',
      notes: String(entry.notes ?? '').trim(),
      statusLabel: '',
      statusTone: '',
      counted,
    }
  }
  const status = resultStatusMeta(entry?.status)
  const time = entry?.netTime || entry?.finishTime || ''
  const details = [
    entry?.groupName || '',
    time ? `${entry?.netTime ? '净成绩' : '成绩'} ${time}` : '',
    hasValue(entry?.netDistanceKm) ? `${formatGearKm(entry.netDistanceKm)} km` : '',
    hasValue(entry?.elevationGainM) ? `+${Number(entry.elevationGainM)} m` : '',
  ].filter(Boolean).join(' · ')
  return {
    key: `result-${entry?.id}`,
    kind: 'result',
    kindLabel: '成绩',
    pillLabel: '成绩',
    pillTone: 'a',
    date: entry?.date || '日期未知',
    title: entry?.raceName || '未命名赛事',
    details: details || '仅记录成绩',
    notes: '',
    statusLabel: status.label,
    statusTone: status.tone,
    counted,
  }
}

// 路由参数 /gear/:id 仅接受正整数（后端 :id 路由只匹配数字）。
export function parseGearIdParam(value) {
  const text = String(value ?? '').trim()
  return /^\d{1,18}$/.test(text) && Number(text) > 0 ? text : ''
}

// 详情加载错误分类：404/422（含「装备不存在或不可用。」）提示不存在并引导返回列表，其余可重试。
export function gearDetailErrorInfo(error) {
  const status = Number(error?.status) || 0
  const message = String(error?.message || '').trim()
  if (status === 422 || status === 404) {
    return { notFound: true, message: message || '装备不存在或不可用。' }
  }
  return { notFound: false, message: message || '装备详情加载失败，请稍后重试。' }
}
