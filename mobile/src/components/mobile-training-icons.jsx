// 训练管理页专用小图标：只在本模块定义，不改动 M1 维护的 Icons.jsx，避免并行冲突。
const base = (size, strokeWidth, children) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
)

export function IconTrainingBadge({ size = 14, strokeWidth = 2 }) {
  return base(size, strokeWidth, (
    <>
      <path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11" />
      <path d="M9.5 8.5v7M14.5 8.5v7" />
    </>
  ))
}

export function IconPlus({ size = 16, strokeWidth = 2.2 }) {
  return base(size, strokeWidth, <path d="M12 5v14M5 12h14" />)
}

export function IconEdit({ size = 14, strokeWidth = 2 }) {
  return base(size, strokeWidth, (
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </>
  ))
}

export function IconTrash({ size = 14, strokeWidth = 2 }) {
  return base(size, strokeWidth, (
    <>
      <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
      <path d="M10 11v6M14 11v6" />
    </>
  ))
}

export function IconListView({ size = 14, strokeWidth = 2 }) {
  return base(size, strokeWidth, (
    <>
      <path d="M8 6h13M8 12h13M8 18h13" />
      <path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01" />
    </>
  ))
}

export function IconChartView({ size = 14, strokeWidth = 2 }) {
  return base(size, strokeWidth, (
    <>
      <path d="M5 20v-8M12 20V4M19 20V9" />
      <path d="M3 20h18" />
    </>
  ))
}

export function IconCalendarView({ size = 14, strokeWidth = 2 }) {
  return base(size, strokeWidth, (
    <>
      <rect width="18" height="18" x="3" y="4" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </>
  ))
}

export function IconTrendingUp({ size = 15, strokeWidth = 2 }) {
  return base(size, strokeWidth, (
    <>
      <path d="m3 17 6-6 4 4 8-8" />
      <path d="M15 7h6v6" />
    </>
  ))
}

export function IconSave({ size = 15, strokeWidth = 2 }) {
  return base(size, strokeWidth, (
    <>
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z" />
      <path d="M17 21v-8H7v8M7 3v5h8" />
    </>
  ))
}

export function IconAlert({ size = 16, strokeWidth = 2 }) {
  return base(size, strokeWidth, (
    <>
      <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9v4M12 17h.01" />
    </>
  ))
}

export function IconClose({ size = 16, strokeWidth = 2.4 }) {
  return base(size, strokeWidth, <path d="M18 6 6 18M6 6l12 12" />)
}

export function IconChevronLeft({ size = 18, strokeWidth = 2.4 }) {
  return base(size, strokeWidth, <path d="m15 18-6-6 6-6" />)
}

export function IconChevronRight({ size = 18, strokeWidth = 2.4 }) {
  return base(size, strokeWidth, <path d="m9 18 6-6-6-6" />)
}
