// D：赛事口碑 / 评分与完赛心得。公开只读 + 跑者写改删 + 管理端审核。
// 所有接口返回形状按后端契约；错误保留 HTTP status 便于页面区分 422/429/404。
import { request } from '../apiClient.js'

export const REVIEW_CONTENT_MAX = 1000
export const REVIEW_RATING_MIN = 1
export const REVIEW_RATING_MAX = 5
export const REVIEW_DEFAULT_LIMIT = 10
export const ADMIN_REVIEW_STATUS_OPTIONS = [
  { value: '', label: '全部状态' },
  { value: 'published', label: '已发布' },
  { value: 'hidden', label: '已隐藏' },
]
export const REVIEW_STATUS_LABELS = { published: '已发布', hidden: '已隐藏' }

function blankDistribution() {
  return { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 }
}

export function normalizeReviewList(data) {
  const raw = data && typeof data === 'object' ? data : {}
  const summaryRaw = raw.summary && typeof raw.summary === 'object' ? raw.summary : {}
  const distRaw = summaryRaw.distribution && typeof summaryRaw.distribution === 'object' ? summaryRaw.distribution : {}
  const distribution = blankDistribution()
  for (const key of ['1', '2', '3', '4', '5']) distribution[key] = Number(distRaw[key]) || 0
  const count = Number(summaryRaw.count) || 0
  const averageRaw = summaryRaw.average
  const average = averageRaw === null || averageRaw === undefined || !Number.isFinite(Number(averageRaw))
    ? null
    : Number(averageRaw)
  const reviews = (Array.isArray(raw.reviews) ? raw.reviews : []).map((item) => ({
    id: item?.id,
    rating: clampRating(item?.rating),
    content: String(item?.content ?? ''),
    author: String(item?.author ?? '匿名跑者'),
    createdAt: String(item?.createdAt ?? ''),
    updatedAt: String(item?.updatedAt ?? item?.createdAt ?? ''),
    mine: item?.mine === true,
  }))
  const myRaw = raw.myReview && typeof raw.myReview === 'object' ? raw.myReview : null
  const myReview = myRaw
    ? {
        id: myRaw.id,
        rating: clampRating(myRaw.rating),
        content: String(myRaw.content ?? ''),
        status: myRaw.status === 'hidden' ? 'hidden' : 'published',
        createdAt: String(myRaw.createdAt ?? ''),
        updatedAt: String(myRaw.updatedAt ?? myRaw.createdAt ?? ''),
      }
    : null
  const total = Number(raw.total) || reviews.length
  const limit = Number(raw.limit) || REVIEW_DEFAULT_LIMIT
  const offset = Number(raw.offset) || 0
  const hasMore = raw.hasMore === true || (offset + reviews.length) < total
  return { raceId: String(raw.raceId ?? ''), summary: { average, count, distribution }, reviews, myReview, total, limit, offset, hasMore }
}

function clampRating(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.min(REVIEW_RATING_MAX, Math.max(REVIEW_RATING_MIN, Math.round(n)))
}

export function reviewsPath(raceId, { limit, offset } = {}) {
  const params = new URLSearchParams()
  if (Number.isFinite(Number(limit)) && Number(limit) > 0) params.set('limit', String(limit))
  if (Number.isFinite(Number(offset)) && Number(offset) > 0) params.set('offset', String(offset))
  const query = params.toString()
  return `races/${encodeURIComponent(String(raceId ?? ''))}/reviews${query ? `?${query}` : ''}`
}

export async function fetchRaceReviews(raceId, { limit, offset } = {}, signal) {
  const data = await request(reviewsPath(raceId, { limit, offset }), 'GET', undefined, signal)
  return normalizeReviewList(data)
}

export async function saveMyReview(raceId, { rating, content }) {
  const data = await request(`races/${encodeURIComponent(String(raceId ?? ''))}/review`, 'PUT', {
    rating: Number(rating),
    content: String(content ?? ''),
  })
  const review = data?.review
  return {
    review: review
      ? {
          id: review.id,
          raceId: String(review.raceId ?? raceId ?? ''),
          rating: clampRating(review.rating),
          content: String(review.content ?? ''),
          status: review.status === 'hidden' ? 'hidden' : 'published',
          createdAt: String(review.createdAt ?? ''),
          updatedAt: String(review.updatedAt ?? review.createdAt ?? ''),
        }
      : null,
    created: data?.created === true,
  }
}

export async function deleteMyReview(raceId) {
  const data = await request(`races/${encodeURIComponent(String(raceId ?? ''))}/review`, 'DELETE')
  return data?.deleted === true
}

// ---------- 管理端 ----------

export function adminReviewsPath({ status = '', limit = 20, offset = 0, raceId = '' } = {}) {
  const params = new URLSearchParams()
  if (status) params.set('status', status)
  params.set('limit', String(Number(limit) || 20))
  params.set('offset', String(Math.max(0, Number(offset) || 0)))
  if (raceId) params.set('raceId', String(raceId))
  return 'admin/reviews?' + params
}

export async function fetchAdminReviews(params = {}, signal) {
  const data = await request(adminReviewsPath(params), 'GET', undefined, signal)
  const raw = data && typeof data === 'object' ? data : {}
  return {
    reviews: (Array.isArray(raw.reviews) ? raw.reviews : []).map((item) => ({
      id: item?.id,
      raceId: String(item?.raceId ?? ''),
      raceName: String(item?.raceName ?? ''),
      username: String(item?.username ?? ''),
      author: String(item?.author ?? ''),
      rating: clampRating(item?.rating),
      content: String(item?.content ?? ''),
      status: item?.status === 'hidden' ? 'hidden' : 'published',
      createdAt: String(item?.createdAt ?? ''),
      updatedAt: String(item?.updatedAt ?? item?.createdAt ?? ''),
    })),
    total: Number(raw.total) || 0,
    publishedCount: Number(raw.publishedCount) || 0,
    hiddenCount: Number(raw.hiddenCount) || 0,
    limit: Number(raw.limit) || 20,
    offset: Number(raw.offset) || 0,
  }
}

export async function setReviewHidden(reviewId, hidden) {
  const data = await request(`admin/reviews/${encodeURIComponent(String(reviewId))}/hide`, 'POST', { hidden: !!hidden })
  const review = data?.review
  return review
    ? {
        id: review.id,
        raceId: String(review.raceId ?? ''),
        username: String(review.username ?? ''),
        author: String(review.author ?? ''),
        rating: clampRating(review.rating),
        content: String(review.content ?? ''),
        status: review.status === 'hidden' ? 'hidden' : 'published',
        updatedAt: String(review.updatedAt ?? ''),
      }
    : null
}

// ---------- 纯校验（与后端规则一致，供表单即时反馈） ----------

export function validateReviewInput({ rating, content }) {
  const errors = {}
  const n = Number(rating)
  if (!Number.isInteger(n) || n < REVIEW_RATING_MIN || n > REVIEW_RATING_MAX)
    errors.rating = '请选择 1 至 5 星评分。'
  // 与后端 normalizeReviewInput 一致：先 trim 再按 1000 字符校验。
  const text = String(content ?? '').trim()
  if (text.length > REVIEW_CONTENT_MAX)
    errors.content = `心得内容不能超过 ${REVIEW_CONTENT_MAX} 个字符。`
  return errors
}

export function formatReviewDate(value) {
  const text = String(value || '')
  if (!text) return ''
  const date = new Date(text)
  if (Number.isNaN(date.getTime())) return text.slice(0, 10)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function formatAverage(average) {
  const n = Number(average)
  if (average === null || average === undefined || !Number.isFinite(n)) return '—'
  return n.toFixed(1)
}
