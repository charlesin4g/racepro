import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { TabBar } from 'glisse'
import { IconBookmark, IconRunningShoe, IconSearch, IconTrail, IconTraining, IconX } from './Icons'

export const ITEMS = [
  { value: 'trail', label: '越野赛', icon: <IconTrail /> },
  { value: 'marathon', label: '马拉松', icon: <IconRunningShoe /> },
  { value: 'training', label: '训练', icon: <IconTraining /> },
  { value: 'saved', label: '我的赛事', icon: <IconBookmark /> },
]

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

export default function MobileBottomBar({
  value,
  onValueChange,
  query = '',
  onQueryChange,
  onSearchSubmit,
  showSearch = true,
}) {
  const dockRef = useRef(null)
  const tabRef = useRef(null)
  const hitRef = useRef(null)
  const coreSlotRef = useRef(null)
  const rimSlotRef = useRef(null)
  const coreGlassRef = useRef(null)
  const rimGlassRef = useRef(null)
  const inputRef = useRef(null)
  const triggerRef = useRef(null)
  const composingRef = useRef(false)

  const [searchOpen, setSearchOpen] = useState(false)
  const [draftQuery, setDraftQuery] = useState(query)

  useEffect(() => {
    setDraftQuery(query)
  }, [query])

  useEffect(() => {
    if (!searchOpen) return undefined
    const timer = window.setTimeout(() => inputRef.current?.focus(), 180)
    return () => window.clearTimeout(timer)
  }, [searchOpen])

  function openSearch() {
    setSearchOpen(true)
  }

  function closeSearch() {
    setSearchOpen(false)
    setDraftQuery('')
    onQueryChange?.('')
    window.requestAnimationFrame(() => triggerRef.current?.focus())
  }

  function changeQuery(next) {
    setDraftQuery(next)
    if (composingRef.current) return
    onQueryChange?.(next)
  }

  function handleSearchKeyDown(event) {
    if (event.key === 'Escape') {
      event.preventDefault()
      closeSearch()
      return
    }
    if (event.key !== 'Enter') return
    if (composingRef.current || event.nativeEvent.isComposing) return
    event.preventDefault()
    onSearchSubmit?.(event.currentTarget.value)
  }

  const selectedIndex = Math.max(
    0,
    ITEMS.findIndex((item) => item.value === value),
  )
  const selectedIndexRef = useRef(selectedIndex)

  const motion = useRef({
    x: 0,
    targetX: 0,
    velocity: 0,
    speed: 0,
    targetSpeed: 0,
    travel: 0,
    dragging: false,
    pointerId: null,
    startX: 0,
    anchorX: 0,
    lastX: 0,
    lastT: 0,
    lastMoveT: 0,
    moved: false,
    phase: 'rest',
    slot: 0,
    barHeight: 0,
    baseW: 0,
    baseH: 0,
    frame: 0,
  })

  const paint = useCallback(() => {
    const s = motion.current
    const core = coreSlotRef.current
    const rim = rimSlotRef.current
    if (!core || !rim) return

    const w = s.baseW + s.speed * 56 + s.travel * 42
    const h = Math.max(24, s.baseH - s.speed * 22)
    const rimW = w + 12
    const rimH = h + 8
    const top = (s.barHeight - h) / 2
    const rimTop = (s.barHeight - rimH) / 2

    core.style.width = `${w}px`
    core.style.height = `${h}px`
    core.style.transform = `translate3d(${s.x - w / 2}px, ${top}px, 0)`
    rim.style.width = `${rimW}px`
    rim.style.height = `${rimH}px`
    rim.style.transform = `translate3d(${s.x - rimW / 2}px, ${rimTop}px, 0)`

    const buttons = tabRef.current?.querySelectorAll('.lg-tab')
    if (buttons) {
      const covered = clamp(Math.round((s.x - s.slot / 2) / s.slot), 0, ITEMS.length - 1)
      const active = s.phase !== 'rest' || s.dragging
      buttons.forEach((button, index) => {
        button.classList.toggle('is-lens-covered', active && index === covered)
      })
    }
  }, [])

  const tick = useCallback(() => {
    const s = motion.current
    let busy = false

    if (s.phase === 'dragging') {
      // When the finger stops, let the lens narrow under it.
      if (performance.now() - s.lastMoveT > 90) s.targetSpeed *= 0.86
      s.x += (s.targetX - s.x) * 0.55
      s.speed += (s.targetSpeed - s.speed) * 0.2
      if (Math.abs(s.targetX - s.x) > 0.15 || Math.abs(s.targetSpeed - s.speed) > 0.002) busy = true
    } else if (s.phase === 'snap' || s.phase === 'tap') {
      // A lightly damped spring carries the lens just past the tab, then back.
      const stiffness = s.phase === 'tap' ? 0.13 : 0.16
      s.velocity += (s.targetX - s.x) * stiffness
      s.velocity *= 0.75
      s.x += s.velocity
      s.speed *= 0.86
      s.travel *= 0.88
      if (Math.abs(s.targetX - s.x) > 0.15 || Math.abs(s.velocity) > 0.15) {
        busy = true
      } else {
        s.x = s.targetX
        s.velocity = 0
        s.speed = 0
        s.travel = 0
        s.phase = 'rest'
      }
    }

    paint()
    s.frame = busy || s.dragging ? requestAnimationFrame(tick) : 0
  }, [paint])

  const ensureFrame = useCallback(() => {
    const s = motion.current
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      if (s.frame) cancelAnimationFrame(s.frame)
      s.frame = 0
      s.x = s.targetX
      s.velocity = 0
      s.speed = 0
      s.travel = 0
      if (!s.dragging) s.phase = 'rest'
      paint()
      return
    }
    if (!s.frame) s.frame = requestAnimationFrame(tick)
  }, [paint, tick])

  const setGlassPressed = useCallback((pressed) => {
    for (const glass of [coreGlassRef.current, rimGlassRef.current]) {
      if (!glass) continue
      if (pressed) glass.setAttribute('data-pressed', '')
      else glass.removeAttribute('data-pressed')
    }
  }, [])

  useLayoutEffect(() => {
    const tab = tabRef.current
    if (!tab) return undefined

    const measure = () => {
      const rect = tab.getBoundingClientRect()
      const s = motion.current
      s.slot = rect.width / ITEMS.length
      s.barHeight = rect.height
      s.baseW = Math.max(42, s.slot - 8)
      s.baseH = Math.max(34, rect.height - 8)
      if (!s.dragging && s.phase === 'rest') {
        s.x = selectedIndexRef.current * s.slot + s.slot / 2
        s.targetX = s.x
      }
      ensureFrame()
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(tab)
    return () => observer.disconnect()
  }, [ensureFrame])

  useEffect(() => {
    selectedIndexRef.current = selectedIndex
    const s = motion.current
    if (!s.slot || s.dragging) return
    s.targetX = selectedIndex * s.slot + s.slot / 2
    // A drag/tap already carries its own spring to the new tab; don't cut it short.
    if (s.phase === 'rest') {
      s.x = s.targetX
      ensureFrame()
    }
  }, [selectedIndex, ensureFrame])

  useEffect(() => {
    tabRef.current?.querySelectorAll('.lg-tab').forEach((button, index) => {
      button.setAttribute('aria-label', ITEMS[index].label)
    })
  }, [])

  useEffect(() => {
    tabRef.current?.querySelectorAll('.lg-tab').forEach((button, index) => {
      if (index === selectedIndex) button.setAttribute('aria-current', 'page')
      else button.removeAttribute('aria-current')
    })
  }, [selectedIndex])

  useEffect(
    () => () => {
      cancelAnimationFrame(motion.current.frame)
      motion.current.frame = 0
    },
    [],
  )

  function handlePointerDown(event) {
    if (!event.isPrimary || event.button !== 0) return
    const s = motion.current
    s.dragging = true
    s.pointerId = event.pointerId
    s.startX = event.clientX
    s.anchorX = s.x
    s.lastX = event.clientX
    s.lastT = performance.now()
    s.moved = false
    s.phase = 'dragging'
    s.velocity = 0
    s.targetSpeed = 0
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Synthetic pointers cannot be captured; dragging still works.
    }
    event.currentTarget.setAttribute('data-pressed', '')
    setGlassPressed(true)
    ensureFrame()
  }

  function handlePointerMove(event) {
    const s = motion.current
    if (!s.dragging || event.pointerId !== s.pointerId) return
    const delta = event.clientX - s.startX
    if (Math.abs(delta) > 6) s.moved = true
    const min = s.slot / 2
    const max = (ITEMS.length - 1) * s.slot + s.slot / 2
    s.targetX = clamp(s.anchorX + delta, min, max)

    const now = performance.now()
    const elapsed = Math.max(8, now - s.lastT)
    const velocity = (event.clientX - s.lastX) / elapsed
    s.targetSpeed = clamp(Math.abs(velocity) / 0.8, 0, 1)
    s.lastX = event.clientX
    s.lastT = now
    s.lastMoveT = now

    const rect = dockRef.current?.getBoundingClientRect()
    if (rect) {
      const percent = clamp(((event.clientX - rect.left) / rect.width) * 100, 0, 100)
      coreGlassRef.current?.style.setProperty('--lg-x', `${percent}%`)
      rimGlassRef.current?.style.setProperty(
        '--lg-x',
        `${clamp(percent + (velocity > 0 ? -14 : 14), 0, 100)}%`,
      )
    }
    ensureFrame()
  }

  function finishPointer(event, cancelled = false) {
    const s = motion.current
    if (!s.dragging || event.pointerId !== s.pointerId) return
    s.dragging = false
    if (hitRef.current?.hasPointerCapture(event.pointerId)) {
      hitRef.current.releasePointerCapture(event.pointerId)
    }
    hitRef.current?.removeAttribute('data-pressed')
    setGlassPressed(false)

    const rect = dockRef.current?.getBoundingClientRect()
    let index
    if (s.moved && !cancelled) {
      index = clamp(Math.round((s.targetX - s.slot / 2) / s.slot), 0, ITEMS.length - 1)
    } else if (rect) {
      index = clamp(Math.floor((event.clientX - rect.left) / s.slot), 0, ITEMS.length - 1)
    } else {
      index = selectedIndexRef.current
    }

    s.targetIndex = index
    s.targetX = index * s.slot + s.slot / 2
    s.phase = cancelled ? 'rest' : s.moved ? 'snap' : 'tap'
    s.travel = cancelled || s.moved ? 0 : clamp(Math.abs(s.targetX - s.x) / s.slot, 0, 1)
    s.speed = 0
    s.targetSpeed = 0

    if (!cancelled) tabRef.current?.querySelectorAll('.lg-tab')[index]?.click()
    ensureFrame()
  }

  return (
    <div className="mobile-bottom-wrap">
      <div
        className={`mobile-bottom-dock${searchOpen ? ' is-searching' : ''}${showSearch ? '' : ' no-search'}`}
        ref={dockRef}
      >
        <nav
          className="mobile-bottom-nav"
          aria-label="底部导航"
          style={{ '--mobile-tab-count': ITEMS.length }}
        >
          <TabBar
            ref={tabRef}
            className="mobile-tab-pill"
            aria-label="页面切换"
            aria-hidden={searchOpen}
            inert={searchOpen}
            value={value}
            onValueChange={onValueChange}
            items={ITEMS}
          />
        </nav>

        <div className="mobile-lens-stage" aria-hidden="true">
          <div className="mobile-lens-slot" ref={rimSlotRef}>
            <span
              ref={rimGlassRef}
              className="mobile-lens-glass mobile-lens-rim"
              style={{ '--lg-x': '20%' }}
            />
          </div>
          <div className="mobile-lens-slot" ref={coreSlotRef}>
            <span
              ref={coreGlassRef}
              className="mobile-lens-glass mobile-lens-core"
              style={{ '--lg-x': '20%' }}
            />
          </div>
        </div>

        <div
          ref={hitRef}
          className="mobile-lens-hit"
          role="presentation"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishPointer}
          onPointerCancel={(event) => finishPointer(event, true)}
        />

        {/* 独立的搜索按钮：固定在右侧，不与「我的赛事」tab 共用命中区域 */}
        {showSearch && <div className="mobile-search-slot" role="search" aria-label="搜索赛事">
          <button
            ref={triggerRef}
            type="button"
            className="mobile-search-trigger"
            onClick={openSearch}
            aria-label="展开搜索框"
            aria-expanded={searchOpen}
          >
            <IconSearch size={19} strokeWidth={2.2} />
          </button>

          <input
            ref={inputRef}
            type="search"
            className="mobile-search-input"
            value={draftQuery}
            onChange={(event) => changeQuery(event.target.value)}
            onKeyDown={handleSearchKeyDown}
            onCompositionStart={() => { composingRef.current = true }}
            onCompositionEnd={(event) => {
              composingRef.current = false
              onQueryChange?.(event.currentTarget.value)
            }}
            placeholder="搜索赛事名称、城市或组别…"
            aria-label="搜索赛事关键词"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            tabIndex={searchOpen ? 0 : -1}
          />

          <button
            type="button"
            className="mobile-search-close"
            onClick={closeSearch}
            aria-label="关闭搜索框"
            tabIndex={searchOpen ? 0 : -1}
          >
            <IconX size={14} strokeWidth={2.4} />
          </button>
        </div>}
      </div>
    </div>
  )
}
