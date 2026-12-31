// Runtime deployment status served as /status.json ({ version, sha }).
// Footer and the /#releases page share this accessor so a missing or broken
// status file always degrades silently to null instead of throwing.
export const SITE_STATUS_TIMEOUT_MS = 5000

export function fetchSiteStatus({ timeoutMs = SITE_STATUS_TIMEOUT_MS } = {}) {
  if (typeof fetch !== 'function') return Promise.resolve(null)
  let timer = null
  let controller = null
  if (typeof AbortController === 'function' && Number.isFinite(timeoutMs) && timeoutMs > 0) {
    controller = new AbortController()
    timer = setTimeout(() => controller.abort(), timeoutMs)
  }
  const request = controller
    ? fetch('/status.json', { signal: controller.signal })
    : fetch('/status.json')
  return request
    .then((response) => (response?.ok ? response.json() : null))
    .catch(() => null)
    .finally(() => {
      if (timer !== null) clearTimeout(timer)
    })
}
