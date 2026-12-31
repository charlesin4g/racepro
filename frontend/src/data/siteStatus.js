// Runtime deployment status served as /status.json ({ version, sha }).
// Footer and the /#releases page share this accessor so a missing or broken
// status file always degrades silently to null instead of throwing.
export function fetchSiteStatus() {
  if (typeof fetch !== 'function') return Promise.resolve(null)
  return fetch('/status.json')
    .then((response) => (response?.ok ? response.json() : null))
    .catch(() => null)
}
