import { createHash } from 'node:crypto'

export const normalize = value => String(value || '').normalize('NFKC').trim()
  .toLocaleLowerCase('zh-CN').replace(/[\s\p{P}\p{S}]+/gu, '')

export const isLegacyGroupCode = code => /^group-\d+$/i.test(String(code || '').trim())
export const isNumericDistanceCode = code => /^\d+(?:\.\d+)?K(?:-\d+)?$/i.test(String(code || '').trim())

// 马拉松组别直接展示中文简称，名称里的距离不再参与代号提取。
export function marathonCode(name) {
  const text = String(name || '').normalize('NFKC')
  if (/半程马拉松|半程馬拉松|半马|半馬/.test(text)) return '半马'
  if (/全程马拉松|全程馬拉松|全马|全馬|马拉松|馬拉松/.test(text)) return '全马'
  return ''
}

// AI 重抓时替换自动生成的占位/数字距离代号，保留真正的自定义代号。
export function isReplaceableGroupCode(group, code) {
  const text = String(code || '').trim()
  if (!text || isLegacyGroupCode(text)) return true
  return Boolean(marathonCode(group?.name)) && isNumericDistanceCode(text)
}

// 组别代号作为关联键使用：抓取数据没给代号时从名称和距离提取可读简称。
export function generateGroupCode(group, reservedCodes = []) {
  const explicit = typeof group === 'string' || typeof group === 'number' ? group : group?.code
  const code = String(explicit || '').normalize('NFKC').trim().replace(/[\s/]+/g, '-')
  if (code) return code
  const name = typeof group === 'object' ? String(group?.name || '').normalize('NFKC') : ''
  const distance = typeof group === 'object' ? String(group?.distance || '').normalize('NFKC') : ''
  const marathon = marathonCode(name)
  const match = marathon ? null :
    name.match(/(?<!\d)(\d+(?:\.\d+)?)\s*(?:公里|千米|KM|K)(?![\w])/i) ||
    distance.match(/^(?:约\s*)?(\d+(?:\.\d+)?)\s*(?:公里|千米|KM|K)?$/i)
  const km = match?.[1]
  let base = marathon || (km ? `${km}K` : '')
  if (!base) return ''
  const taken = new Set([...reservedCodes].map(c => String(c || '').toLowerCase()))
  if (!taken.has(base.toLowerCase())) return base
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
}

export function planGroupCodes(groups, existing = [], generateCodes = false) {
  const codeFor = (group, blocked) => {
    const base = generateGroupCode(group)
    if (!base) return ''
    for (const candidate of [base, ...Array.from({ length: 99 }, (_, i) => `${base}-${i + 2}`)])
      if (!blocked.has(candidate.toLowerCase())) return candidate
    return ''
  }
  const existingNames = new Set(existing.map(row => normalize(row.name)).filter(Boolean))
  const byName = new Map(existing.map((row, index) => [normalize(row.name), index]).filter(([name]) => name))
  const usedNames = new Set()
  const usedIndexes = new Set()
  // 先确定每组对应的现有行与可沿用的非占位代号，再为需要升级的行生成可读代号。
  const identity = groups.map((group, i) => {
    const name = normalize(group.name)
    let existingIndex = -1
    if (byName.has(name) && !usedNames.has(name)) {
      existingIndex = byName.get(name)
      usedNames.add(name)
      usedIndexes.add(existingIndex)
    } else if (generateCodes && groups.length === existing.length && !existingNames.has(name) &&
               !usedIndexes.has(i)) {
      existingIndex = i
      usedIndexes.add(i)
    } else if (!generateCodes && existing[i]?.code === 'group-' + (i + 1) &&
               !groups.some(x => x.code)) {
      existingIndex = i
      usedIndexes.add(i)
    }
    const carried = existingIndex >= 0 ? existing[existingIndex].code : ''
    const code = group.code || (generateCodes && carried && isReplaceableGroupCode(group, carried) ? '' : carried)
    return { code, existingIndex }
  })
  const remaining = new Set(existing.map(row => String(row.code || '').toLowerCase())
    .filter(code => code && !isLegacyGroupCode(code)))
  for (const { code } of identity) if (code) remaining.delete(code.toLowerCase())
  for (const [i, group] of groups.entries()) {
    if (identity[i].code) continue
    const blocked = new Set([...remaining, ...identity.map(x => x.code.toLowerCase()).filter(Boolean)])
    const code = generateCodes ? codeFor(group, blocked) : ''
    identity[i].code = code
    if (code) remaining.delete(code.toLowerCase())
  }
  const released = new Set(identity.filter(item => item.existingIndex >= 0).map(item => item.existingIndex))
  const retained = new Set(existing.filter((row, index) => !released.has(index))
    .map(row => String(row.code || '').toLowerCase()).filter(Boolean))
  return identity.map(({ code, existingIndex }, i) => {
    if (code) return { code, existingIndex }
    for (let n = i + 1; ; n++) {
      const candidate = 'group-' + n
      if (!identity.some((x, j) => j !== i && x.code === candidate) &&
          !retained.has(candidate) &&
          !groups.some((x, j) => j !== i && (identity[j].code || x.code) === candidate))
        return { code: candidate, existingIndex }
    }
  })
}

export function assignGroupCodes(groups, existing = [], generateCodes = false) {
  return planGroupCodes(groups, existing, generateCodes).map(item => item.code)
}

// 返回每组沿用的现有代号；group-N 占位代号不作为最终代号，交由 planGroupCodes 升级。
export function carryGroupCodes(currentGroups = [], incomingGroups = []) {
  const current = Array.isArray(currentGroups) ? currentGroups : []
  const incoming = Array.isArray(incomingGroups) ? incomingGroups : []
  const currentNames = new Set(current.map(group => normalize(group.name)).filter(Boolean))
  const available = new Map(current.map(group => [normalize(group.name), group.code]).filter(([name]) => name))
  const used = new Set()
  const usedCodes = new Set()
  return incoming.map((group, index) => {
    const name = normalize(group.name)
    if (group.code && !isLegacyGroupCode(group.code)) return group.code
    const availableCode = available.get(name)
    if (available.has(name) && !used.has(name) &&
        (!availableCode || !usedCodes.has(String(availableCode).toLowerCase()))) {
      used.add(name)
      if (availableCode) usedCodes.add(String(availableCode).toLowerCase())
      return isReplaceableGroupCode(group, availableCode) ? '' : availableCode
    }
    const candidate = current[index]?.code
    if (incoming.length === current.length && !currentNames.has(name) && !used.has(index) &&
        (!candidate || !usedCodes.has(String(candidate).toLowerCase()))) {
      used.add(index)
      if (candidate) usedCodes.add(String(candidate).toLowerCase())
      return isReplaceableGroupCode(group, candidate) ? '' : candidate
    }
    return ''
  })
}

// 说明文字中只提取无歧义的统一报名费；「X元起」、多个不同金额均不视为统一费用。
// 只认明确的报名/参赛费标签，避免把押金、摆渡车等其他「费用」当成报名费。
export function uniformFeeFromDescription(description, groupCount = 1) {
  const text = String(description || '').normalize('NFKC')
  if (/元起|起价|不等|另议|详见/.test(text)) return ''
  const amounts = new Set()
  const pattern = /(?:报名费用|报名费|参赛费|报名价|参赛价)[^\d\n]{0,8}(\d+(?:\.\d+)?)\s*元/g
  for (const match of text.matchAll(pattern)) amounts.add(match[1])
  if (amounts.size !== 1) return ''
  const amount = [...amounts][0]
  if (groupCount === 1 || /(?:统一|均为|所有组别|各组(?:别)?|全程)[^。；;\n]{0,8}(?:报名费用|报名费|参赛费|报名价|参赛价)[^\d\n]{0,8}\d+(?:\.\d+)?\s*元/.test(text))
    return amount
  return ''
}

// 仅在无歧义的统一费用场景下回填空白组别费用，绝不覆盖已填组别。
export function normalizeUniformGroupFees(form) {
  if (!Array.isArray(form?.groups) || form.groups.length === 0) return form
  const groups = form.groups
  const filled = groups.map(group => String(group?.fee || '').trim()).filter(Boolean)
  if (filled.length === groups.length) return form
  // 只把顶层 fee 与说明文字当作统一费用来源；已有组别费用不复制给其他空白组，仅用于冲突检测。
  const candidates = new Set()
  const topFee = String(form.fee || '').trim()
  if (/^\d+(\.\d+)?$/.test(topFee)) candidates.add(topFee)
  const fromDescription = uniformFeeFromDescription(form.description, groups.length)
  if (fromDescription) candidates.add(fromDescription)
  if (candidates.size !== 1) return form
  const [uniform] = candidates
  if (!/^\d+(\.\d+)?$/.test(uniform)) return form
  if (filled.some(fee => fee !== uniform)) return form
  return {
    ...form,
    groups: groups.map(group => String(group?.fee || '').trim()
      ? group
      : { ...group, fee: uniform }),
  }
}

const pad2 = value => String(value).padStart(2, '0')

function uniqueMatch(text, pattern) {
  const values = new Set([...text.matchAll(pattern)].map(match => match[1]))
  return values.size === 1 ? [...values][0] : ''
}

// 说明文字中提取无歧义的统一发枪/起跑时间、关门时长与累计爬升。
export function uniformScheduleFromDescription(description) {
  const text = String(description || '').normalize('NFKC')
  if (/分波次|分批起跑|多个发车|不同时间|待公布|另行通知/.test(text))
    return { startTime: '', cutoff: '', elevation: '' }
  const hour = (value) => /^([01]?\d|2[0-3]):([0-5]\d)$/.test(value) ? value : ''
  // 发枪/起跑时间必须处于起跑语境：「9:00发枪」或「8:00在…起跑」，不接受「9:00在起点集结」。
  const start = uniqueMatch(
    text,
    /(?:\d{1,2}月\d{1,2}日\s*)?(\d{1,2}:\d{2})(?=\s*(?:发枪|起跑|开跑|出发|鸣枪)|\s*在[^，,。；;\n]{0,24}?(?:发枪|起跑|开跑|出发|鸣枪))/g,
  )
  // 关门以明确的「关门…N小时」为准；「15:00关门」若同时写了唯一发枪时间可换算。
  // 括号内的任意时长（如「领物摆渡（2小时）」「颁奖（3小时）」）不视为关门时长。
  const duration = uniqueMatch(text, /关门[^\d\n]{0,8}(\d+(?:\.\d+)?)\s*小时/g)
  const clock = uniqueMatch(text, /(\d{1,2}:\d{2})\s*关门/g)
  const elevation = uniqueMatch(text, /累计爬升\s*(\d+(?:\.\d+)?)\s*米/g)
  let cutoff = duration || ''
  if (!cutoff && clock && start) {
    const toMinutes = value => {
      const [h, m] = value.split(':').map(Number)
      return h * 60 + m
    }
    const minutes = toMinutes(clock) - toMinutes(start)
    if (minutes > 0 && minutes <= 24 * 60) cutoff = String(Number((minutes / 60).toFixed(2)))
  }
  return {
    startTime: hour(start) ? pad2(start.split(':')[0]) + ':' + start.split(':')[1] : '',
    cutoff,
    elevation,
  }
}

// 说明文字中提取无歧义的统一 ITRA / UTMB 积分；多个不同值或区间一律跳过。
const POINTS_SUFFIX = '(?!\\s*(?:[-–—~～至到]|to)\\s*\\d)'
const POINTS_PATTERNS = {
  itraPoints: new RegExp(`ITRA\\s*(?:积分|表现分|分)?\\s*[:：]?\\s*(?:拟|预估|约|暂定)?\\s*(\\d+(?:\\.\\d+)?)\\s*分${POINTS_SUFFIX}`, 'gi'),
  utmbPoints: new RegExp(`UTMB\\s*(?:积分|表现分|分)?\\s*[:：]?\\s*(?:拟|预估|约|暂定)?\\s*(\\d+(?:\\.\\d+)?)\\s*分${POINTS_SUFFIX}`, 'gi'),
}

const firstUniqueMatch = (text, pattern) => uniqueMatch(String(text || '').normalize('NFKC'), pattern)

export const cleanPoints = (value) =>
  /^\d+(?:\.\d+)?$/.test(String(value || '').trim()) ? String(value).trim() : ''

export function uniformPointsFromDescription(description) {
  return {
    itraPoints: firstUniqueMatch(description, POINTS_PATTERNS.itraPoints),
    utmbPoints: firstUniqueMatch(description, POINTS_PATTERNS.utmbPoints),
  }
}

// 从单个组别的说明或历史 requirements.itra 中读取唯一积分；混合组别各自解析，不互相回填。
export function groupPointsFromDescription(group, field = 'itraPoints') {
  const pattern = POINTS_PATTERNS[field]
  if (!pattern) return ''
  const existing = String(group?.[field] ?? '').trim()
  if (existing) return existing
  const legacy = field === 'itraPoints' ? String(group?.itra ?? '').trim() : ''
  if (legacy) return legacy
  const fromDescription = firstUniqueMatch(group?.description, pattern)
  return fromDescription
}

// 剔除组别说明中与独立字段重复的比赛时间、实际/标称距离、累计爬升和 ITRA/UTMB 积分表述。
const CLEANUP_PATTERNS = [
  /(?:比赛时间|赛事时间|发枪时间|起跑时间|开跑时间|开赛时间)\s*[:：]?\s*\d{4}[-年]\d{1,2}[-月]\d{1,2}日?\s*\d{1,2}:\d{2}\s*[-~至]\s*\d{1,2}:\d{2}\s*(?:[（(]\s*\d+(?:\.\d+)?\s*小时\s*[）)])?/g,
  // 裸「距离」只在明确的字段摘要形式（「距离：30km」）下清理，不删改「距离 30km 处设补给站」等叙述句。
  /(?:(?:实际距离|赛道距离|全程距离)\s*[:：]?\s*|距离\s*[:：]\s*)\d+(?:\.\d+)?\s*(?:km|公里|米|m)(?![a-z])/gi,
  /(?:累计爬升|爬升|累计下降|下降|爬升下降)\s*[:：]?\s*[-+]?\d+(?:\.\d+)?\s*(?:米|m)(?![a-z])/gi,
  /(?:ITRA|UTMB)\s*(?:积分|表现分|分)\s*[:：]?\s*(?:拟|预估|约|暂定)?\s*\d+(?:\.\d+)?\s*分(?:\s*[-–—~～至到]\s*\d+(?:\.\d+)?\s*分)?/gi,
  /关门(?:时间|时长)?\s*[:：]?\s*\d{1,2}:\d{2}\s*[-~至]\s*\d{1,2}:\d{2}\s*(?:[（(]\s*\d+(?:\.\d+)?\s*小时\s*[）)])?/g,
  /关门(?:时间|时长)?\s*[:：]?\s*\d+(?:\.\d+)?\s*小时/g,
]

export function cleanGroupDescription(description, group = {}) {
  const source = String(description || '')
  if (!source.trim()) return ''
  const trimmed = source.trim()
  const title = trimmed.match(/^([^：:]{1,40})\s*[:：]\s*([\s\S]*)$/)
  // 整段是「组别名：比赛时间…实际距离…累计爬升…ITRA积分…」摘要时，整段丢弃。
  if (title && /(?:比赛时间|实际距离|累计爬升|ITRA|UTMB)/i.test(title[2])) {
    const cleanedRest = title[2].replace(/[·•；;，,、。\s]+$/g, '')
    if (!CLEANUP_PATTERNS.reduce((value, pattern) => value.replace(pattern, ''), cleanedRest)
      .replace(/[（(]\s*[）)]/g, '').replace(/[:：]/g, '').replace(/[·•；;，,、\s。]+/g, ''))
      return ''
  }
  return source
    .split(/\r?\n/)
    .map(line => {
      const prefix = line.match(/^([^：:]{1,40})\s*[:：]\s*/)?.[0] || ''
      const body = prefix ? line.slice(prefix.length) : line
      // 摘要与真实要求混排在一行时，去掉前置结构化摘要，只保留其后的真实要求。
      const summary = body.match(/^([\s\S]*?(?:ITRA|UTMB)\s*(?:积分|表现分|分)\s*[:：]?\s*(?:拟|预估|约|暂定)?\s*\d+(?:\.\d+)?\s*分)\s*[；;。]?\s*([\s\S]*)$/i)
      const keep = summary && /(?:比赛时间|实际距离|累计爬升)/.test(summary[1]) ? summary[2] : body
      return keep
    })
    .map(line => line
      .replace(/^[·•]\s*/, '')
      .replace(/^[^：:]{1,40}[：:]\s*(?=[^：:]{0,40}(?:比赛时间|实际距离|累计爬升|ITRA|UTMB))/i, '')
      .replace(/[·•；;，,、]/g, '；')
      .split('；')
      .map(part => CLEANUP_PATTERNS.reduce((value, pattern) => value.replace(pattern, ''), part)
        .replace(/[（(]\s*[）)]/g, '')
        .replace(/^[\s·•；;，,、。]+|[\s·•；;，,、。]+$/g, ''))
      .filter(Boolean)
      .join('；'))
    .filter(Boolean)
    .join('\n')
}

// 仅在说明给出无歧义的统一信息时回填空白组别字段，绝不覆盖已有值。
export function normalizeUniformGroupSchedule(form) {
  if (!Array.isArray(form?.groups) || form.groups.length === 0) return form
  const groups = form.groups
  const fields = ['startTime', 'cutoff', 'elevation', 'itraPoints', 'utmbPoints']
  if (fields.every(field => groups.every(group => String(group?.[field] || '').trim()))) return form
  const fromDescription = uniformScheduleFromDescription(form.description)
  const points = uniformPointsFromDescription(form.description)
  for (const field of fields) {
    const source = field === 'itraPoints' || field === 'utmbPoints' ? points[field] : fromDescription[field]
    const filled = new Set(groups.map(group => String(group?.[field] || '').trim()).filter(Boolean))
    if (filled.size > 0 || !source) continue
    const value = field === 'cutoff' && /^\d+(\.\d+)?$/.test(source)
      ? `${source} 小时`
      : source
    for (const group of groups) group[field] = value
  }
  // 混合组别的不同积分和旧 requirements.itra 只回填对应组，不触发统一积分逻辑。
  for (const group of groups) {
    for (const field of ['itraPoints', 'utmbPoints']) {
      if (!String(group?.[field] ?? '').trim()) {
        const points = groupPointsFromDescription(group, field)
        if (points) group[field] = points
      }
    }
  }
  return form
}

// 幂等迁移单组的历史字段：requirements.itra → editor_options.itraPoints，并清理说明中的重复结构化数据。
export function planLegacyGroupMigration(group) {
  const options = { ...(group?.options || {}) }
  const requirements = { ...(group?.requirements || {}) }
  const description = String(requirements.description ?? group?.description ?? '')
  const changes = []
  const itra = String(options.itraPoints ?? group?.itraPoints ?? '').trim()
  const legacy = String(requirements.itra ?? group?.itra ?? '').trim()
  const points = itra || legacy || String(groupPointsFromDescription({ description }, 'itraPoints'))
  if (points && !String(options.itraPoints ?? '').trim()) {
    options.itraPoints = points
    if (itra) changes.push('itraPoints→options.itraPoints')
    else changes.push('itra→itraPoints')
  }
  if (Object.hasOwn(requirements, 'itra')) {
    delete requirements.itra
    changes.push('drop requirements.itra')
  }
  const cleanedDescription = cleanGroupDescription(description, group)
  if (cleanedDescription !== description || (description && !Object.hasOwn(requirements, 'description'))) {
    if (cleanedDescription) requirements.description = cleanedDescription
    else delete requirements.description
    if (cleanedDescription !== description) changes.push('clean description')
  }
  return { options, requirements, changes }
}

// 把迁移计划应用到 API 表单数据；幂等，不覆盖已有 itraPoints。
export function applyLegacyGroupMigration(form) {
  if (!Array.isArray(form?.groups)) return form
  const groups = form.groups.map(group => {
    const plan = planLegacyGroupMigration(group)
    const next = { ...group, ...plan.requirements, ...plan.options }
    // 不把旧的 requirements 对象（含已迁移/已清理字段）原样留存。
    if (Object.keys(plan.requirements).length) next.requirements = { ...plan.requirements }
    else delete next.requirements
    delete next.itra
    return next
  })
  return { ...form, groups }
}

export function raceIdentityKey(form) {
  const name = normalize(form?.name)
  const location = normalize(form?.location)
  const date = /^\d{4}-\d{2}-\d{2}$/.test(form?.date || '') ? form.date : ''
  if (!name || !location || !date) return null
  return createHash('sha256').update([name, date, location].join('\u001f')).digest('hex')
}

export function mergeScrapedValue(current, incoming) {
  if (incoming == null || incoming === '') return current
  return incoming
}

export function mergeScrapedForm(current, incoming) {
  const merged = { ...current }
  for (const [key, value] of Object.entries(incoming || {})) {
    if (key === 'groups') {
      if (!Array.isArray(value) || value.length === 0) continue
      const oldByName = new Map((current.groups || []).map(group => [normalize(group.name), group]))
      merged.groups = value.map(group => {
        const previous = oldByName.get(normalize(group.name)) || {}
        return Object.fromEntries([...new Set([...Object.keys(previous), ...Object.keys(group)])]
          .map(field => [field, mergeScrapedValue(previous[field], group[field])]))
      })
    } else {
      merged[key] = mergeScrapedValue(current[key], value)
    }
  }
  return merged
}

export function nonEmptyFields(form) {
  const fields = Object.fromEntries(Object.entries(form || {})
    .filter(([key, value]) => key !== 'groups' && value != null && value !== '')
    .map(([key, value]) => [key, value]))
  for (const [index, group] of (form?.groups || []).entries()) {
    for (const [key, value] of Object.entries(group)) {
      if (value != null && value !== '') fields[`groups.${index}.${key}`] = value
    }
  }
  return fields
}

export function observedFields(form) {
  const fields = Object.fromEntries(Object.entries(form || {})
    .filter(([key]) => key !== 'groups' && key !== 'reviewStatus' && key !== 'recommendationStars')
    .map(([key, value]) => [key, value]))
  for (const [index, group] of (form?.groups || []).entries()) {
    for (const [key, value] of Object.entries(group)) fields[`groups.${index}.${key}`] = value
  }
  return fields
}

export function hasSourceConflict(evidence, field, value, sourceName) {
  if (value == null || value === '') return false
  const rows = evidence.filter(row => row.field_name === field && row.observed_value !== '')
  const chosen = rows.filter(row => row.accepted)
  const candidates = chosen.length ? chosen : [...new Map(rows.slice().reverse().map(row => [row.source_name, row])).values()]
  return candidates.some(row => row.source_name !== sourceName &&
    JSON.stringify(row.observed_value) !== JSON.stringify(value))
}
