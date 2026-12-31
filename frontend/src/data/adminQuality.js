// A：管理后台运营看板（GET admin/quality-summary）数据层与筛选映射。
// 每个指标卡都对应 GET admin/races 的一个显式筛选参数，保证「计数与列表结果一致」。
import { request } from '../apiClient.js'
import { reviewStatusLabels } from './review.js'

// reviewStatus 四组计数固定顺序（缺省 0）。
export const QUALITY_REVIEW_STATUS_KEYS = ['needs_review', 'unreviewed', 'auto_fetched', 'reviewed']

export const QUALITY_METRICS = [
  { key: 'noGroups', quality: 'no_groups', label: '无组别赛事' },
  { key: 'expiredUnhidden', quality: 'expired_unhidden', label: '已过期未下架' },
  { key: 'missingDeadline', quality: 'missing_deadline', label: '缺报名截止' },
  { key: 'missingUrl', quality: 'missing_url', label: '缺官网/来源链接' },
  { key: 'emptyDescription', quality: 'empty_description', label: '简介为空' },
  { key: 'pendingEvidence', quality: 'pending_evidence', label: '待审核导入证据' },
]

export const QUALITY_FILTER_LABELS = Object.fromEntries(
  QUALITY_METRICS.map((item) => [item.quality, item.label]),
)

export function reviewStatusLabel(value) {
  return reviewStatusLabels[value] || '未审核'
}

export function normalizeQualitySummary(data) {
  const raw = data && typeof data === 'object' ? data : {}
  const groups = raw.reviewStatus && typeof raw.reviewStatus === 'object' ? raw.reviewStatus : {}
  const reviewStatus = Object.fromEntries(
    QUALITY_REVIEW_STATUS_KEYS.map((key) => [key, Number(groups[key]) || 0]),
  )
  const result = { reviewStatus }
  for (const item of QUALITY_METRICS) result[item.key] = Number(raw[item.key]) || 0
  result.total = Number(raw.total) || 0
  result.today = typeof raw.today === 'string' ? raw.today : ''
  return result
}

export async function fetchQualitySummary(signal) {
  return normalizeQualitySummary(await request('admin/quality-summary', 'GET', undefined, signal))
}
