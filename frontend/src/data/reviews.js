// D：赛事口碑 / 评分与完赛心得接口；纯规则位于仓库根 shared/reviews.js（PC 与移动端单一来源）。
// 公开只读 + 跑者写改删 + 管理端审核；所有接口返回形状按后端契约，错误保留 HTTP status 便于页面区分 422/429/404。
import { request } from '../apiClient.js'
import {
  adminReviewsPath,
  clampRating,
  normalizeReviewList,
  reviewsPath,
} from '../../../shared/reviews.js'

export * from '../../../shared/reviews.js'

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
