import { createHash } from 'node:crypto'

export const normalize = value => String(value || '').normalize('NFKC').trim()
  .toLocaleLowerCase('zh-CN').replace(/[\s\p{P}\p{S}]+/gu, '')

// 组别代号作为关联键使用：抓取数据没给代号时从名称和距离提取可读简称。
export function generateGroupCode(group, reservedCodes = []) {
  const explicit = typeof group === 'string' || typeof group === 'number' ? group : group?.code
  const code = String(explicit || '').normalize('NFKC').trim().replace(/[\s/]+/g, '-')
  if (code) return code
  const name = typeof group === 'object' ? String(group?.name || '').normalize('NFKC') : ''
  const distance = typeof group === 'object' ? String(group?.distance || '').normalize('NFKC') : ''
  const match = name.match(/(?<!\d)(\d+(?:\.\d+)?)\s*(?:公里|千米|KM|K)(?![\w])/i) ||
    distance.match(/^(?:约\s*)?(\d+(?:\.\d+)?)\s*(?:公里|千米|KM|K)?$/i)
  const km = match?.[1]
  let base = km ? `${km}K`
    : /半程马拉松|半程|半马/.test(name) ? 'HM'
      : /全程马拉松|全程|全马/.test(name) ? 'FM' : ''
  if (!base) return ''
  const taken = new Set([...reservedCodes].map(c => String(c || '').toLowerCase()))
  if (!taken.has(base.toLowerCase())) return base
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
}

export function assignGroupCodes(groups, existing = [], generateCodes = false) {
  const codeFor = (group, blocked) => {
    const base = generateGroupCode(group)
    if (!base) return ''
    for (const candidate of [base, ...Array.from({ length: 99 }, (_, i) => `${base}-${i + 2}`)])
      if (!blocked.has(candidate.toLowerCase())) return candidate
    return ''
  }
  const planned = groups.map((group, i) =>
    group.code || existing.find(row => row.name === group.name)?.code ||
    (!group.code && existing[i]?.code === 'group-' + (i + 1) &&
      !groups.some(x => x.code) ? existing[i].code : ''))
  const remaining = new Set(existing.map(row => String(row.code || '').toLowerCase()).filter(Boolean))
  for (const code of planned) if (code) remaining.delete(code.toLowerCase())
  for (const [i, group] of groups.entries()) {
    if (planned[i]) continue
    const blocked = new Set([...remaining, ...planned.map(c => String(c || '').toLowerCase()).filter(Boolean)])
    const code = generateCodes ? codeFor(group, blocked) : ''
    planned[i] = code
    if (code) remaining.delete(code.toLowerCase())
  }
  return groups.map((group, i) => {
    let code = planned[i]
    if (!code) {
      for (let n = i + 1; !code; n++) {
        const candidate = 'group-' + n
        if (!planned.includes(candidate) &&
            !existing.some(row => row.code === candidate) &&
            !groups.some(x => x.code === candidate)) code = candidate
      }
    }
    return code
  })
}

export function carryGroupCodes(currentGroups = [], incomingGroups = []) {
  const current = Array.isArray(currentGroups) ? currentGroups : []
  const incoming = Array.isArray(incomingGroups) ? incomingGroups : []
  const currentNames = new Set(current.map(group => normalize(group.name)).filter(Boolean))
  const available = new Map(current.map(group => [normalize(group.name), group.code]).filter(([name]) => name))
  const used = new Set()
  const usedCodes = new Set()
  return incoming.map((group, index) => {
    const name = normalize(group.name)
    if (group.code) return group
    const availableCode = available.get(name)
    if (available.has(name) && !used.has(name) &&
        (!availableCode || !usedCodes.has(String(availableCode).toLowerCase()))) {
      used.add(name)
      if (availableCode) usedCodes.add(String(availableCode).toLowerCase())
      return { ...group, code: availableCode || '' }
    }
    const candidate = current[index]?.code
    if (incoming.length === current.length && !currentNames.has(name) && !used.has(index) &&
        (!candidate || !usedCodes.has(String(candidate).toLowerCase()))) {
      used.add(index)
      if (candidate) usedCodes.add(String(candidate).toLowerCase())
      return { ...group, code: candidate || '' }
    }
    return { ...group, code: '' }
  })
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
