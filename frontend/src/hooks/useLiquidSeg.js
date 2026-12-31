import { useLayoutEffect, useRef } from 'react'
import {
  LIQUID_DURATION,
  LIQUID_EASING,
  LIQUID_RADIUS,
  clipPathFor,
  round,
  sampleLiquidFrames,
} from '../components/liquidSegMotion'

const HOVER_QUERY = '(hover: hover) and (pointer: fine)'
const REDUCE_MOTION_QUERY = '(prefers-reduced-motion: reduce)'
const FORCED_COLORS_QUERY = '(forced-colors: active)'
const RECT_EPSILON = 0.05

const mediaQuery = (query) => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null
  try {
    return window.matchMedia(query)
  } catch {
    return null
  }
}

const sameRect = (a, b) =>
  a &&
  b &&
  Math.abs(a.left - b.left) < RECT_EPSILON &&
  Math.abs(a.top - b.top) < RECT_EPSILON &&
  Math.abs(a.width - b.width) < RECT_EPSILON &&
  Math.abs(a.height - b.height) < RECT_EPSILON

const px = (value) => `${round(value)}px`

/**
 * Drives the liquid segmented control: hover glide pill, ink capsule indicator
 * and the inverse-text layer clipped to the capsule.
 *
 * DOM contract (inside the element the returned ref is attached to):
 *   - direct children <button> are the real, interactive labels
 *   - direct child .nav-glide      decorative hover pill
 *   - direct child .nav-indicator  decorative opaque capsule
 *   - direct child .nav-rubber-ink decorative inverse-text layer (clones injected here)
 */
export function useLiquidSeg(active) {
  const segRef = useRef(null)
  const controllerRef = useRef(null)

  useLayoutEffect(() => {
    const container = segRef.current
    if (!container) return undefined
    const glide = Array.from(container.children).find((el) => el.classList.contains('nav-glide'))
    const indicator = Array.from(container.children).find((el) =>
      el.classList.contains('nav-indicator'),
    )
    const ink = Array.from(container.children).find((el) => el.classList.contains('nav-rubber-ink'))
    if (!indicator || !ink) return undefined

    const hoverMedia = mediaQuery(HOVER_QUERY)
    const reduceMedia = mediaQuery(REDUCE_MOTION_QUERY)
    const forcedMedia = mediaQuery(FORCED_COLORS_QUERY)
    const prefersReducedMotion = () => Boolean(reduceMedia?.matches)
    const canHover = () =>
      Boolean(hoverMedia?.matches) && !prefersReducedMotion() && !forcedMedia?.matches

    let disposed = false
    let generation = 0
    let indicatorAnim = null
    let clipAnim = null
    let settledRect = null
    let hoveredButton = null
    let hoverAttached = false

    const getButtons = () =>
      Array.from(container.children).filter((child) => child.tagName === 'BUTTON')

    const getActiveButton = (buttons) =>
      buttons.find((button) => button.getAttribute('aria-pressed') === 'true') ||
      buttons.find((button) => button.classList.contains('on')) ||
      buttons[0] ||
      null

    // Full layout snapshot relative to the container's padding box (the origin
    // absolute children are positioned from, inside the 1px glass border).
    const measureLayout = () => {
      container.dataset.measuring = ''
      const containerRect = container.getBoundingClientRect()
      const style = window.getComputedStyle(container)
      const borderLeft = parseFloat(style.borderLeftWidth) || 0
      const borderTop = parseFloat(style.borderTopWidth) || 0
      const borderRight = parseFloat(style.borderRightWidth) || 0
      const borderBottom = parseFloat(style.borderBottomWidth) || 0
      const originX = containerRect.left + borderLeft
      const originY = containerRect.top + borderTop
      const boxWidth = Math.max(0, containerRect.width - borderLeft - borderRight)
      const boxHeight = Math.max(0, containerRect.height - borderTop - borderBottom)
      const buttons = getButtons()
      const rects = buttons.map((button) => {
        const rect = button.getBoundingClientRect()
        return {
          left: rect.left - originX,
          top: rect.top - originY,
          width: rect.width,
          height: rect.height,
        }
      })
      const sizes = buttons.map((button) => ({
        width: button.offsetWidth,
        height: button.offsetHeight,
      }))
      const activeButton = getActiveButton(buttons)
      const activeIndex = Math.max(0, buttons.indexOf(activeButton))
      const maxLabelWidth = buttons.reduce((max, button) => Math.max(max, button.offsetWidth), 0)
      delete container.dataset.measuring
      return { boxWidth, boxHeight, originX, originY, buttons, rects, sizes, activeIndex, maxLabelWidth }
    }

    const clipFor = (rect, layout) => clipPathFor(rect, layout.boxWidth, layout.boxHeight, LIQUID_RADIUS)

    const placeStatic = (rect) => {
      indicator.style.width = px(rect.width)
      indicator.style.height = px(rect.height)
      indicator.style.transform = `translate(${px(rect.left)}, ${px(rect.top)})`
      indicator.classList.add('is-ready')
    }

    const setClip = (rect, layout) => {
      ink.style.clipPath = clipFor(rect, layout)
    }

    const isAnimating = () =>
      (indicatorAnim && indicatorAnim.playState !== 'finished' && indicatorAnim.playState !== 'idle') ||
      (clipAnim && clipAnim.playState !== 'finished' && clipAnim.playState !== 'idle')

    const cancelAnims = () => {
      generation += 1
      if (indicatorAnim) {
        try {
          indicatorAnim.cancel()
        } catch {
          /* already gone */
        }
        indicatorAnim = null
      }
      if (clipAnim) {
        try {
          clipAnim.cancel()
        } catch {
          /* already gone */
        }
        clipAnim = null
      }
    }

    const visualRect = (layout) => {
      const rect = indicator.getBoundingClientRect()
      return {
        left: rect.left - layout.originX,
        top: rect.top - layout.originY,
        width: rect.width,
        height: rect.height,
      }
    }

    // Clone every real label into the inverse layer at its exact box, so the
    // glyphs (and the active check icon) line up pixel for pixel with the
    // originals while being clipped to the moving capsule.
    const rebuildInk = (layout) => {
      ink.textContent = ''
      ink.inert = true
      ink.setAttribute('aria-hidden', 'true')
      layout.buttons.forEach((button, index) => {
        const rect = layout.rects[index]
        const clone = button.cloneNode(true)
        clone.setAttribute('aria-hidden', 'true')
        clone.tabIndex = -1
        clone.removeAttribute('aria-pressed')
        clone.style.position = 'absolute'
        clone.style.left = px(rect.left)
        clone.style.top = px(rect.top)
        clone.style.width = px(rect.width)
        clone.style.height = px(rect.height)
        ink.appendChild(clone)
      })
    }

    const syncGlide = (layout) => {
      if (!glide) return
      if (
        !canHover() ||
        !hoveredButton ||
        hoveredButton.parentElement !== container ||
        hoveredButton === getActiveButton(getButtons())
      ) {
        glide.style.opacity = '0'
        return
      }
      const current = layout || measureLayout()
      const index = current.buttons.indexOf(hoveredButton)
      if (index < 0) {
        glide.style.opacity = '0'
        return
      }
      const rect = current.rects[index]
      const size = current.sizes[index]
      glide.style.width = `${size.width}px`
      glide.style.height = `${size.height}px`
      glide.style.transform = `translate(${px(rect.left)}, ${px(rect.top)})`
      glide.style.opacity = '1'
    }

    const onPointerOver = (event) => {
      if (!canHover()) return
      const target = event.target
      const button = target && target.closest ? target.closest('button') : null
      if (!button || button.parentElement !== container) return
      if (button === hoveredButton) return
      hoveredButton = button
      syncGlide()
    }

    const onPointerLeave = () => {
      hoveredButton = null
      if (glide) glide.style.opacity = '0'
    }

    // Only attach hover listeners while hover + fine pointer, no reduced motion
    // and no forced-colors are all satisfied.
    const syncHoverListener = () => {
      const allowed = canHover()
      if (allowed && !hoverAttached) {
        container.addEventListener('pointerover', onPointerOver)
        container.addEventListener('pointerleave', onPointerLeave)
        hoverAttached = true
      } else if (!allowed && hoverAttached) {
        container.removeEventListener('pointerover', onPointerOver)
        container.removeEventListener('pointerleave', onPointerLeave)
        hoverAttached = false
        hoveredButton = null
        if (glide) glide.style.opacity = '0'
      }
    }

    const syncActive = () => {
      if (disposed) return
      const layout = measureLayout()
      const target = layout.rects[layout.activeIndex]
      if (!target) return
      const animating = Boolean(isAnimating())
      let oldRect = settledRect

      if (animating) {
        // Interrupted: restart from the capsule's current visual box.
        oldRect = visualRect(layout)
        cancelAnims()
      }

      rebuildInk(layout)

      const canAnimate =
        Boolean(oldRect) &&
        !sameRect(oldRect, target) &&
        !prefersReducedMotion() &&
        typeof indicator.animate === 'function' &&
        typeof ink.animate === 'function'

      if (!canAnimate) {
        // First placement, repeated active, reduced motion, or no WAAPI.
        // No animation, no flash (the first placement flips opacity in this layout effect).
        placeStatic(target)
        setClip(target, layout)
        settledRect = target
        syncGlide(layout)
        return
      }

      const frames = sampleLiquidFrames({
        oldRect,
        newRect: target,
        maxLabelWidth: layout.maxLabelWidth,
        boxWidth: layout.boxWidth,
        boxHeight: layout.boxHeight,
        radius: LIQUID_RADIUS,
      })
      const options = {
        duration: LIQUID_DURATION,
        easing: LIQUID_EASING,
        iterations: 1,
        fill: 'none',
      }
      // The resting box is the target rect: the animation's last frame equals
      // it, so fill:'none' lands on the label without a flash, and an
      // interruption is covered by the next animation's frame 0.
      placeStatic(target)
      setClip(target, layout)
      settledRect = target

      const startGeneration = ++generation
      try {
        indicatorAnim = indicator.animate(frames.indicator, options)
        clipAnim = ink.animate(frames.clip, options)
      } catch {
        if (indicatorAnim) {
          try {
            indicatorAnim.cancel()
          } catch {
            /* already gone */
          }
        }
        indicatorAnim = null
        clipAnim = null
      }
      if (indicatorAnim) {
        indicatorAnim.finished
          .then(() => {
            if (disposed || generation !== startGeneration) return
            indicatorAnim = null
            clipAnim = null
            placeStatic(target)
            setClip(target, layout)
          })
          .catch(() => {})
      }
      syncGlide(layout)
    }

    // Snap to the active label without animation (resize, font load, media change).
    const realign = () => {
      if (disposed) return
      const layout = measureLayout()
      const target = layout.rects[layout.activeIndex]
      if (!target) return
      if (isAnimating()) cancelAnims()
      rebuildInk(layout)
      placeStatic(target)
      setClip(target, layout)
      settledRect = target
      syncGlide(layout)
    }

    const onMediaChange = () => {
      syncHoverListener()
      if (prefersReducedMotion()) realign()
      else syncGlide()
    }

    const onFontsDone = () => realign()

    let resizeObserver = null
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => realign())
      resizeObserver.observe(container)
      getButtons().forEach((button) => resizeObserver.observe(button))
    }
    window.addEventListener('resize', realign)
    const fonts = document.fonts
    if (fonts?.ready?.then) fonts.ready.then(() => realign()).catch(() => {})
    if (fonts?.addEventListener) fonts.addEventListener('loadingdone', onFontsDone)
    hoverMedia?.addEventListener?.('change', onMediaChange)
    reduceMedia?.addEventListener?.('change', onMediaChange)
    forcedMedia?.addEventListener?.('change', onMediaChange)
    syncHoverListener()

    const controller = { syncActive }
    controllerRef.current = controller

    return () => {
      disposed = true
      cancelAnims()
      if (hoverAttached) {
        container.removeEventListener('pointerover', onPointerOver)
        container.removeEventListener('pointerleave', onPointerLeave)
        hoverAttached = false
      }
      if (resizeObserver) resizeObserver.disconnect()
      window.removeEventListener('resize', realign)
      if (fonts?.removeEventListener) fonts.removeEventListener('loadingdone', onFontsDone)
      hoverMedia?.removeEventListener?.('change', onMediaChange)
      reduceMedia?.removeEventListener?.('change', onMediaChange)
      forcedMedia?.removeEventListener?.('change', onMediaChange)
      if (controllerRef.current === controller) controllerRef.current = null
      ink.textContent = ''
      ink.style.clipPath = ''
      indicator.classList.remove('is-ready')
      indicator.style.width = ''
      indicator.style.height = ''
      indicator.style.transform = ''
      if (glide) {
        glide.style.opacity = '0'
        glide.style.width = ''
        glide.style.height = ''
        glide.style.transform = ''
      }
      delete container.dataset.measuring
    }
  }, [])

  useLayoutEffect(() => {
    controllerRef.current?.syncActive(active)
  }, [active])

  return segRef
}
