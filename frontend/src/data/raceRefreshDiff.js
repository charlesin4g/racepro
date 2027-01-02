// 「用 AI 重新抓取」确认弹层的只读差异比对（纯函数，无 DOM，便于 node --test 单测）。
// 输入当前赛事（详情接口结构：优先 race.form，回退顶层同名字段）与抓取候选（payload.form）。

const TYPE_LABEL = { trail: '越野赛', marathon: '马拉松' }
const GROUP_STATUS_LABEL = {
  open: '报名中',
  soon: '即将开放',
  closed: '已截止',
  full: '名额已满',
}
const EMPTY = '—'

export const DIFF_TOP_FIELDS = [
  { key: 'name', label: '赛事名' },
  { key: 'type', label: '类型', format: 'type' },
  { key: 'date', label: '日期', format: 'date' },
  { key: 'location', label: '地点' },
  { key: 'deadline', label: '报名截止', format: 'dateTime' },
  { key: 'officialUrl', label: '官方报名链接', format: 'url' },
  { key: 'sourceUrl', label: '来源链接', format: 'url' },
  { key: 'description', label: '赛事简介', format: 'text' },
]

export const GROUP_FIELDS = [
  { key: 'distance', label: '距离', format: 'distance' },
  { key: 'elevation', label: '爬升', format: 'elevation' },
  { key: 'fee', label: '报名费', format: 'fee' },
  { key: 'earlyBirdFee', label: '早鸟价', format: 'earlyBird' },
  { key: 'cutoff', label: '关门', format: 'cutoff' },
  { key: 'startTime', label: '起跑', format: 'startTime' },
  { key: 'itraPoints', label: 'ITRA 积分', format: 'points' },
  { key: 'capacity', label: '名额', format: 'capacity' },
  { key: 'status', label: '状态', format: 'groupStatus' },
]

function clean(value) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : ''
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (typeof value === 'string') return value.trim()
  return ''
}

function pick(primary, fallback) {
  const a = clean(primary)
  if (a) return a
  return clean(fallback)
}

// 当前值：优先 race.form 同名字段，回退 race 顶层同名字段（详情接口两处结构一致）。
export function currentField(race, key) {
  const form = race && typeof race.form === 'object' && race.form ? race.form : {}
  return pick(form[key], race?.[key])
}

export function candidateField(candidate, key) {
  return clean(candidate?.[key])
}

function formatDate(value) {
  const text = clean(value)
  if (!text) return ''
  return text.slice(0, 10)
}

function formatDateTime(value) {
  const text = clean(value)
  if (!text) return ''
  return text.replace('T', ' ').slice(0, 16)
}

function formatUrl(value) {
  const text = clean(value)
  if (!text) return ''
  return text
}

function formatDistance(value) {
  const text = clean(value)
  if (!text) return ''
  if (/[^\d.\s]/.test(text)) return text
  return `${text} 公里`
}

function formatElevation(value) {
  const text = clean(value).replace(/^\+/, '')
  if (!text) return ''
  if (/[^\d.\s]/.test(text)) return text
  return `爬升 ${text} 米`
}

function formatFee(value) {
  const text = clean(value)
  if (!text) return ''
  if (/[^\d.\s]/.test(text)) return text
  return `${text} 元`
}

function formatEarlyBird(fee, until) {
  const price = formatFee(fee)
  if (!price) return ''
  const date = formatDate(until)
  return date ? `${price}（${date} 前）` : price
}

function formatCutoff(value) {
  const text = clean(value)
  if (!text) return ''
  if (/^\d+(\.\d+)?$/.test(text)) return `${text} 小时`
  return text
}

function formatStartTime(value, raceDate) {
  const text = clean(value)
  if (!text) return ''
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) return text.replace('T', ' ').slice(0, 16)
  if (/^\d{1,2}:\d{2}$/.test(text) && raceDate) return `${formatDate(raceDate)} ${text}`
  return text
}

function formatPoints(value) {
  const text = clean(value)
  if (!text) return ''
  if (/[^\d.\s]/.test(text)) return text
  return `${text} 分`
}

function formatCapacity(value) {
  const text = clean(value)
  if (!text) return ''
  if (/[^\d.\s]/.test(text)) return text
  return `${text} 人`
}

function formatGroupStatus(value) {
  const text = clean(value)
  if (!text) return ''
  return GROUP_STATUS_LABEL[text] || text
}

function formatType(value) {
  const text = clean(value)
  if (!text) return ''
  return TYPE_LABEL[text] || text
}

const FORMATTERS = {
  type: formatType,
  date: formatDate,
  dateTime: formatDateTime,
  url: formatUrl,
  text: (value) => clean(value),
  distance: formatDistance,
  elevation: formatElevation,
  fee: formatFee,
  cutoff: formatCutoff,
  points: formatPoints,
  capacity: formatCapacity,
  groupStatus: formatGroupStatus,
}

function formatValue(format, value, context) {
  const text = FORMATTERS[format] ? FORMATTERS[format](value, context) : clean(value)
  return text || EMPTY
}

// 判定：当前空且抓取非空 → 新增；不同 → 有变化；相同 → 无变化。
export function classify(current, next) {
  const a = clean(current)
  const b = clean(next)
  if (!a && b) return 'added'
  if (a === b) return 'same'
  return 'changed'
}

function fieldRow(key, label, currentRaw, nextRaw, format, context) {
  const currentText = formatValue(format, currentRaw, context)
  const nextText = formatValue(format, nextRaw, context)
  const isEmpty = currentText === EMPTY && nextText === EMPTY
  return {
    key,
    label,
    current: currentText,
    next: nextText,
    kind: classify(currentText === EMPTY ? '' : currentText, nextText === EMPTY ? '' : nextText),
    omitted: isEmpty,
  }
}

function normalizeGroups(list) {
  if (!Array.isArray(list)) return []
  return list
    .filter((group) => group && typeof group === 'object')
    .map((group) => ({
      key: clean(group.name).toLowerCase(),
      name: clean(group.name),
      raw: group,
    }))
    .filter((entry) => entry.name)
}

function groupRowValues(group, raceDate) {
  return {
    distance: formatDistance(group?.distance),
    elevation: formatElevation(group?.elevation),
    fee: formatFee(group?.fee),
    earlyBirdFee: clean(group?.earlyBirdFee) ? formatEarlyBird(group.earlyBirdFee, group.earlyBirdUntil) : '',
    cutoff: formatCutoff(group?.cutoff),
    startTime: formatStartTime(group?.startTime, raceDate),
    itraPoints: formatPoints(group?.itraPoints),
    capacity: formatCapacity(group?.capacity),
    status: formatGroupStatus(group?.status),
  }
}

function compareGroup(current, next, raceDate) {
  const currentRaw = current?.raw || {}
  const nextRaw = next?.raw || null
  const a = groupRowValues(currentRaw, raceDate)
  const b = nextRaw ? groupRowValues(nextRaw, raceDate) : {}
  const fields = GROUP_FIELDS.map((field) => {
    const currentText = a[field.key] || EMPTY
    const nextText = b[field.key] || EMPTY
    return {
      key: field.key,
      label: field.label,
      current: currentText,
      next: nextText,
      kind: classify(currentText === EMPTY ? '' : currentText, nextText === EMPTY ? '' : nextText),
      omitted: currentText === EMPTY && nextText === EMPTY,
    }
  })
  const visible = fields.filter((field) => !field.omitted)
  let kind
  if (!nextRaw) kind = 'removed'
  else if (!current) kind = 'added'
  else if (visible.some((field) => field.kind !== 'same')) kind = 'changed'
  else kind = 'same'
  return {
    key: `group:${clean((nextRaw || currentRaw).name).toLowerCase()}`,
    name: clean((nextRaw || currentRaw).name),
    kind,
    current,
    next,
    fields: visible,
  }
}

/**
 * 比对当前赛事与抓取候选，输出差异表数据。
 * @param {{ current?: object, candidate?: object }} input
 * @returns {{ rows: Array, groups: Array, changes: number }}
 */
export function buildRaceRefreshDiff({ current = {}, candidate = {} } = {}) {
  const raceDate = pick(candidateField(candidate, 'date'), currentField(current, 'date'))
  const rows = []
  for (const field of DIFF_TOP_FIELDS) {
    const currentRaw = currentField(current, field.key)
    const nextRaw = candidateField(candidate, field.key)
    const row = fieldRow(
      field.key,
      field.label,
      currentRaw,
      nextRaw,
      field.format,
      { raceDate },
    )
    if (row.omitted) continue
    rows.push(row)
  }

  const currentGroups = normalizeGroups(currentFieldGroups(current))
  const nextGroups = normalizeGroups(candidate?.groups)
  const currentByKey = new Map(currentGroups.map((entry) => [entry.key, entry]))
  const nextKeys = new Set(nextGroups.map((entry) => entry.key))
  const orderedNext = nextGroups.map((entry) => ({ entry, current: currentByKey.get(entry.key) || null }))
  const missing = currentGroups
    .filter((entry) => !nextKeys.has(entry.key))
    .map((entry) => ({ entry, current: entry }))
  const groupRows = []
  for (const { entry, current: matched } of [...orderedNext, ...missing]) {
    const row = compareGroup(
      matched || null,
      nextKeys.has(entry.key) ? entry : null,
      raceDate,
    )
    groupRows.push(row)
  }

  const topChanges = rows.filter((row) => row.kind !== 'same').length
  const groupChanges = groupRows.filter((row) => row.kind !== 'same').length
  return { rows, groups: groupRows, changes: topChanges + groupChanges }
}

function currentFieldGroups(race) {
  const formGroups = race?.form?.groups
  if (Array.isArray(formGroups) && formGroups.length) return formGroups
  return Array.isArray(race?.groups) ? race.groups : []
}

export const DIFF_KIND_LABEL = {
  changed: '有变化',
  same: '无变化',
  added: '新增',
  removed: '缺失',
}

export function kindLabel(kind) {
  return DIFF_KIND_LABEL[kind] || ''
}

// 抓取结果的来源信息展示：仅 http(s) 链接可点。
export function safeHttpUrl(value) {
  const text = clean(value)
  return /^https?:\/\/\S+$/i.test(text) ? text : ''
}

export function formatFetchedAt(value) {
  const text = clean(value)
  if (!text) return ''
  const time = Date.parse(text)
  if (!Number.isFinite(time)) return text
  const date = new Date(time)
  const pad = (number) => String(number).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}
