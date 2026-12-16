import { createHash } from 'node:crypto'

const normalize = value => String(value || '').normalize('NFKC').trim()
  .toLocaleLowerCase('zh-CN').replace(/[\s\p{P}\p{S}]+/gu, '')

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
