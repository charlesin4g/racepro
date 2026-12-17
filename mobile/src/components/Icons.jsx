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

export function IconMountain({ size = 16, strokeWidth = 2.2 }) {
  return base(
    size,
    strokeWidth,
    <path d="m8 3 4 8 5-5 5 15H2L8 3z" />,
  )
}

export function IconRunner({ size = 16, strokeWidth = 2.2 }) {
  return base(
    size,
    strokeWidth,
    <>
      <circle cx="17" cy="4" r="2" />
      <path d="M15 7l-3 3-3-1-3 4" />
      <path d="M12 10l2 4-3 5" />
      <path d="M14 14l4 1 2 4" />
    </>,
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
