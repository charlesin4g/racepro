// Pure math for the liquid segmented-control indicator (.seg-liquid).
// Kept free of DOM APIs so it can be unit-tested in Node.

export const LIQUID_FRAMES = 16
export const LIQUID_DURATION = 200
export const LIQUID_EASING = 'linear'
export const LIQUID_RADIUS = 12
export const LIQUID_WIDTH_HEADROOM = 40
export const LIQUID_LAG_LIMIT = 84
export const GLIDE_DURATION = 100

export const round = (value, digits = 2) => {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

export const lerp = (from, to, t) => from + (to - from) * t

// Fast start, slow settle.
export const leadCurve = (t) => 1 - (1 - t) ** 3

// Slightly lags behind then overshoots (the +0.5·t³·sin(πt) bulge).
export const trailCurve = (t) => t * t * (3 - 2 * t) + 0.5 * t ** 3 * Math.sin(Math.PI * t)

// Signed width lag in px. Negative near t = 1 (trail overshoots) — do not clamp.
export const lagAmount = (dx, t) =>
  Math.min(Math.abs(dx), LIQUID_LAG_LIMIT) * (leadCurve(t) - trailCurve(t))

/**
 * Geometry of the capsule at normalized time t (0..1).
 * Rects use container padding-box coordinates: { left, top, width, height }.
 */
export function sampleGeometry(oldRect, newRect, maxLabelWidth, t) {
  const oldCx = oldRect.left + oldRect.width / 2
  const oldCy = oldRect.top + oldRect.height / 2
  const newCx = newRect.left + newRect.width / 2
  const newCy = newRect.top + newRect.height / 2
  const lead = leadCurve(t)
  const lag = lagAmount(newCx - oldCx, t)
  const cx = lerp(oldCx, newCx, lead)
  const cy = lerp(oldCy, newCy, lead)
  const width = Math.min(
    lerp(oldRect.width, newRect.width, lead) + lag,
    maxLabelWidth + LIQUID_WIDTH_HEADROOM,
  )
  const height = lerp(oldRect.height, newRect.height, lead) - lag * 0.14
  return {
    left: cx - width / 2,
    top: cy - height / 2,
    width,
    height,
    centerX: cx,
    centerY: cy,
    lag,
  }
}

/**
 * clip-path inset that cuts the capsule out of a layer sized boxWidth × boxHeight.
 * The inset is clamped to the layer so the rubber-ink layer never receives
 * negative insets while the capsule temporarily stretches past an edge.
 */
export function clipPathFor(rect, boxWidth, boxHeight, radius = LIQUID_RADIUS) {
  const left = clamp(rect.left, 0, boxWidth)
  const rightEdge = clamp(rect.left + rect.width, 0, boxWidth)
  const top = clamp(rect.top, 0, boxHeight)
  const bottomEdge = clamp(rect.top + rect.height, 0, boxHeight)
  const right = Math.max(0, boxWidth - rightEdge)
  const bottom = Math.max(0, boxHeight - bottomEdge)
  return `inset(${round(top)}px ${round(right)}px ${round(bottom)}px ${round(left)}px round ${radius}px)`
}

/**
 * 16-frame WAAPI keyframes for the indicator box (transform only) and the
 * inverse-text layer (clip-path). The indicator's resting box is the target
 * rect, so the scale is expressed relative to the new rect; frame 0 still
 * renders exactly as oldRect and frame 15 as newRect.
 */
export function sampleLiquidFrames({
  oldRect,
  newRect,
  maxLabelWidth,
  boxWidth,
  boxHeight,
  radius = LIQUID_RADIUS,
}) {
  const baseWidth = newRect.width > 0 ? newRect.width : 1
  const baseHeight = newRect.height > 0 ? newRect.height : 1
  const indicator = []
  const clip = []
  const geometries = []
  for (let i = 0; i < LIQUID_FRAMES; i += 1) {
    const offset = i / (LIQUID_FRAMES - 1)
    const geometry = sampleGeometry(oldRect, newRect, maxLabelWidth, offset)
    geometries.push(geometry)
    const scaleX = geometry.width / baseWidth
    const scaleY = geometry.height / baseHeight
    indicator.push({
      offset,
      transform: `translate(${round(geometry.left)}px, ${round(geometry.top)}px) scale(${round(scaleX, 4)}, ${round(scaleY, 4)})`,
    })
    clip.push({
      offset,
      clipPath: clipPathFor(geometry, boxWidth, boxHeight, radius),
    })
  }
  return { indicator, clip, geometries }
}
