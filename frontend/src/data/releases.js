// Pure helpers behind the /#releases timeline plus a Vite-optional loader.
// `releases.json` is generated at release time; the build must still succeed
// when it is absent, so the file is pulled in through `import.meta.glob`
// inside a try/catch (Node tests never define `import.meta.glob`).

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const VERSION_PATTERN = /^v?(\d+\.\d+\.\d+)(?:-.*)?$/i
const ITEM_TYPES = new Set(['feat', 'fix'])

/** Extract the base X.Y.Z version from a status or release version string. */
export function parseBaseVersion(value) {
  const match = VERSION_PATTERN.exec(String(value ?? '').trim())
  return match ? match[1] : null
}

/** Compare two base X.Y.Z versions numerically (ascending). */
export function compareBaseVersions(a, b) {
  const left = String(a).split('.').map((part) => Number(part) || 0)
  const right = String(b).split('.').map((part) => Number(part) || 0)
  for (let index = 0; index < 3; index += 1) {
    const diff = (left[index] || 0) - (right[index] || 0)
    if (diff) return diff
  }
  return 0
}

function isValidDate(value) {
  if (!DATE_PATTERN.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

// Mirrors scripts/generate-releases.mjs: duplicate texts within a base version
// are dropped by `text` alone (regardless of type), keeping the first one.
export function normalizeReleaseItems(items) {
  if (!Array.isArray(items)) return []
  const seen = new Set()
  const normalized = []
  for (const item of items) {
    const text = (typeof item === 'string' ? item : item?.text ?? '').trim()
    if (!text) continue
    const rawType = item && typeof item === 'object' ? String(item.type || '').toLowerCase() : ''
    const type = ITEM_TYPES.has(rawType) ? rawType : 'other'
    if (seen.has(text)) continue
    seen.add(text)
    normalized.push({ type, text })
  }
  return normalized
}

/**
 * Sanitize generated release data: keep only base X.Y.Z entries with a valid
 * date, merge duplicate base versions (e.g. daily builds collapsed in the UI
 * as a second line of defense), and sort newest base version first.
 * Like the generator, duplicate base versions are merged in chronological
 * order: the entry keeps the earliest date and duplicate item texts keep the
 * earliest occurrence.
 */
export function normalizeReleases(raw) {
  let data = raw
  if (typeof data === 'string') {
    try { data = JSON.parse(data) } catch { return [] }
  }
  const entries = Array.isArray(data) ? data : Array.isArray(data?.releases) ? data.releases : []
  const byVersion = new Map()
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue
    const version = parseBaseVersion(entry.version)
    const date = typeof entry.date === 'string' ? entry.date.trim() : ''
    if (!version || !isValidDate(date)) continue
    const part = { date, items: normalizeReleaseItems(entry.items) }
    const group = byVersion.get(version)
    if (group) group.push(part)
    else byVersion.set(version, [part])
  }
  const releases = []
  for (const [version, group] of byVersion) {
    group.sort((a, b) => a.date.localeCompare(b.date))
    const merged = { version, date: group[0].date, items: [] }
    const seen = new Set()
    for (const part of group) {
      for (const item of part.items) {
        if (seen.has(item.text)) continue
        seen.add(item.text)
        merged.items.push(item)
      }
    }
    releases.push(merged)
  }
  return releases.sort((a, b) =>
    compareBaseVersions(b.version, a.version) || b.date.localeCompare(a.date))
}

// Vite statically replaces `import.meta.glob(...)` at build time: an object
// keyed by path when releases.json exists, `{}` when it does not. In plain
// Node (tests) the call throws and the catch yields null.
function readBundledReleases() {
  try {
    const modules = import.meta.glob('./releases.json', { eager: true, import: 'default' })
    if (modules && Object.prototype.hasOwnProperty.call(modules, './releases.json')) {
      return modules['./releases.json']
    }
    return modules ? Object.values(modules)[0] ?? null : null
  } catch {
    return null
  }
}

/** Normalized releases bundled into the current build (empty when missing). */
export function loadReleases() {
  return normalizeReleases(readBundledReleases())
}
