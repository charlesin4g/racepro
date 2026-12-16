export const reviewStatusOptions = [
  { value: 'needs_review', label: '需要审核' },
  { value: 'auto_fetched', label: '自动抓取' },
  { value: 'reviewed', label: '已审核' },
  { value: 'unreviewed', label: '未审核' },
]

export const reviewStatusLabels = Object.fromEntries(
  reviewStatusOptions.map(({ value, label }) => [value, label]),
)
