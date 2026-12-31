// 装备管理页专用小图标：只在本模块定义，不改动公共 Icons.jsx，避免并行冲突。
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

export function IconGearBadge({ size = 14, strokeWidth = 2 }) {
  return base(size, strokeWidth, (
    <>
      <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
      <path d="m3.3 7 8.7 5 8.7-5M12 22V12" />
    </>
  ))
}

export function IconGearPlus({ size = 16, strokeWidth = 2.2 }) {
  return base(size, strokeWidth, <path d="M12 5v14M5 12h14" />)
}

export function IconGearEdit({ size = 14, strokeWidth = 2 }) {
  return base(size, strokeWidth, (
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </>
  ))
}

export function IconGearTrash({ size = 14, strokeWidth = 2 }) {
  return base(size, strokeWidth, (
    <>
      <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
      <path d="M10 11v6M14 11v6" />
    </>
  ))
}

export function IconGearAlert({ size = 16, strokeWidth = 2 }) {
  return base(size, strokeWidth, (
    <>
      <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9v4M12 17h.01" />
    </>
  ))
}

export function IconGearClose({ size = 16, strokeWidth = 2.4 }) {
  return base(size, strokeWidth, <path d="M18 6 6 18M6 6l12 12" />)
}

export function IconGearChevronRight({ size = 16, strokeWidth = 2.4 }) {
  return base(size, strokeWidth, <path d="m9 18 6-6-6-6" />)
}

export function IconGearArrowLeft({ size = 16, strokeWidth = 2.2 }) {
  return base(size, strokeWidth, <path d="m15 18-6-6 6-6" />)
}

export function IconGearSave({ size = 15, strokeWidth = 2 }) {
  return base(size, strokeWidth, (
    <>
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z" />
      <path d="M17 21v-8H7v8M7 3v5h8" />
    </>
  ))
}
