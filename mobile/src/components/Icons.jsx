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

export function IconLogo({ size = 18 }) {
  return base(
    size,
    2,
    <>
      <path d="M4 18l5-10 4 6 3-4 4 8z" />
      <circle cx="17" cy="6" r="1.5" fill="currentColor" stroke="none" />
    </>,
  )
}

export function IconTrail() {
  return base(
    undefined,
    1.9,
    <>
      <path d="M2.5 16.5 9 5l4 7 2.7-4.3 5.8 8.8M6.6 9.3 9 11.5l2.4-2.2" />
      <path d="M14 14.5c-3.4 0-5.5.8-5.5 2s2.1 1.6 4.6 1.6c2.4 0 3.9 1 3.9 2.4H4" />
    </>,
  )
}

export function IconRunningShoe() {
  return base(
    undefined,
    1.9,
    <>
      <path d="M3 8.7 7.1 10l2.2-4.3 5.8 6.6 4.4 1.5a3 3 0 0 1 2 2.8V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
      <path d="M3 16.5h18.5M10 12l2-1.6m.3 3.7 2-1.6" />
    </>,
  )
}

export function IconTraining() {
  return base(
    undefined,
    1.9,
    <>
      <path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11" />
      <path d="M9.5 8.5v7M14.5 8.5v7" />
    </>,
  )
}

export function IconBookmark({ filled = false }) {
  return base(
    undefined,
    1.9,
    <path
      d="M6.5 3.5h11a1 1 0 0 1 1 1v16l-6.5-4-6.5 4v-16a1 1 0 0 1 1-1Z"
      fill={filled ? 'currentColor' : 'none'}
    />,
  )
}

export function IconSearch({ size = 19, strokeWidth = 2.2 }) {
  return base(
    size,
    strokeWidth,
    <>
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </>,
  )
}

export function IconX({ size = 14, strokeWidth = 2.4 }) {
  return base(
    size,
    strokeWidth,
    <>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </>,
  )
}

export function IconCalendar({ size = 13, strokeWidth = 2 }) {
  return base(
    size,
    strokeWidth,
    <>
      <rect width="18" height="18" x="3" y="4" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </>,
  )
}

export function IconPin({ size = 13, strokeWidth = 2 }) {
  return base(
    size,
    strokeWidth,
    <>
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
      <circle cx="12" cy="10" r="3" />
    </>,
  )
}

export function IconAscent({ size = 13 }) {
  return base(size, 2, <path d="m3 18 6-6 4 4 8-9M15 7h6v6" />)
}

export function IconDescent({ size = 13 }) {
  return base(size, 2, <path d="m3 6 6 6 4-4 8 9m-6 0h6v-6" />)
}

export function IconClock({ size = 13 }) {
  return base(
    size,
    2,
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>,
  )
}

export function IconCoin({ size = 13 }) {
  return base(
    size,
    2,
    <>
      <ellipse cx="10" cy="6" rx="7" ry="3" />
      <path d="M3 6v4c0 1.7 3.1 3 7 3s7-1.3 7-3V6M3 10v4c0 1.7 3.1 3 7 3m0-4v4c0 1.7 2.5 3 5.5 3S21 18.7 21 17v-4c0-1.4-1.7-2.5-4-2.9" />
    </>,
  )
}

export function IconArrowLeft({ size = 16, strokeWidth = 2.2 }) {
  return base(
    size,
    strokeWidth,
    <>
      <path d="m15 18-6-6 6-6" />
    </>,
  )
}

export function IconChevronDown({ size = 13, strokeWidth = 2.2 }) {
  return base(
    size,
    strokeWidth,
    <>
      <path d="m6 9 6 6 6-6" />
    </>,
  )
}

export function IconExternalLink({ size = 14, strokeWidth = 2 }) {
  return base(
    size,
    strokeWidth,
    <>
      <path d="M14 4h6v6" />
      <path d="M20 4 10 14" />
      <path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
    </>,
  )
}
