import { useEffect } from 'react'

export const SITE_TITLE = 'RacePro · 移动端赛事广场'

export function formatDocumentTitle(page) {
  const text = typeof page === 'string' ? page.trim() : ''
  return text ? `${text} · RacePro` : SITE_TITLE
}

export function useDocumentTitle(page) {
  useEffect(() => {
    document.title = formatDocumentTitle(page)
  }, [page])
}
