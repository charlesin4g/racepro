import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { fetchGpxTrack, parseGpxAsync, projectTrackToSvg } from '../data/gpx.js'
import { readBrowserMapConfig } from '../data/mapAdapter.js'
import { getTrackMapAdapter } from '../data/trackMapAdapters.js'
import { IconRoute, IconX } from './Icons'

// 同一轨迹 URL 只下载与解析一次：行内地图与全屏弹窗共享解析结果，返回页面时也直接复用缓存。
// 轨迹 URL 带上 trackKey/trackName 版本号，替换轨迹后会得到新 URL，不会读到旧缓存。
const trackCache = new Map()
const TRACK_CACHE_LIMIT = 8

function loadTrackData(trackUrl) {
  if (!trackUrl) return Promise.resolve(null)
  if (trackCache.has(trackUrl)) return trackCache.get(trackUrl)
  const promise = fetchGpxTrack(trackUrl)
    .then((xml) => parseGpxAsync(xml))
    .catch((error) => {
      // 失败不缓存，允许用户重新打开或重试时重新请求。
      trackCache.delete(trackUrl)
      throw error
    })
  trackCache.set(trackUrl, promise)
  while (trackCache.size > TRACK_CACHE_LIMIT) trackCache.delete(trackCache.keys().next().value)
  return promise
}

let trackMapInstanceSeq = 0

function TrackMapCanvas({ track, provider, adapter, config, trackName, variant, onFallback }) {
  const containerRef = useRef(null)
  const svgRef = useRef(null)
  const [canvasId] = useState(() => ++trackMapInstanceSeq)
  const [inlineSize, setInlineSize] = useState(null)
  const fallbackRef = useRef(onFallback)
  fallbackRef.current = onFallback

  useEffect(() => {
    if (provider !== 'amap' || !containerRef.current) return undefined
    let active = true
    let cleanup = null
    let observer = null
    const resize = () => {
      if (typeof cleanup?.resize === 'function') cleanup.resize()
    }
    adapter.load(config).then((AMap) => {
      if (!active || !containerRef.current || !AMap) return
      cleanup = adapter.render(containerRef.current, track.points, AMap)
      if (typeof cleanup?.resize === 'function') {
        // 行内/弹窗容器尺寸不同，渲染后立即同步；容器尺寸变化（打开弹窗、窗口缩放）时再次同步。
        cleanup.resize()
        if (typeof ResizeObserver === 'function') {
          observer = new ResizeObserver(resize)
          observer.observe(containerRef.current)
        } else if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          window.addEventListener('resize', resize)
        }
      }
    }, () => {
      // 高德 Key 无效或离线时降级到免 Key 轨迹预览，不影响成绩页面。
      if (active) fallbackRef.current?.()
    })
    return () => {
      active = false
      observer?.disconnect?.()
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('resize', resize)
      }
      cleanup?.()
    }
  }, [track, provider, adapter, config])

  // 行内 SVG 预览按容器实际尺寸重新投影（等高布局、分段异步撑开、窗口缩放），避免固定 viewBox 在容器内留大片空白或裁切。
  useEffect(() => {
    if (provider === 'amap' || variant === 'modal') return undefined
    const node = svgRef.current
    if (!node) return undefined
    const measure = () => {
      const rect = typeof node.getBoundingClientRect === 'function' ? node.getBoundingClientRect() : null
      const width = Math.round(node.clientWidth || rect?.width || 0)
      const height = Math.round(node.clientHeight || rect?.height || 0)
      if (width <= 0 || height <= 0) return
      setInlineSize((prev) => (prev && prev.width === width && prev.height === height ? prev : { width, height }))
    }
    measure()
    let observer = null
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(measure)
      observer.observe(node)
    } else if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', measure)
    }
    return () => {
      observer?.disconnect?.()
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('resize', measure)
      }
    }
  }, [provider, variant])

  if (provider === 'amap') {
    return (
      <div
        ref={containerRef}
        className={`track-map-canvas${variant === 'modal' ? ' is-modal' : ''}`}
        role="img"
        aria-label={`${trackName || 'GPX'} 轨迹地图`}
      />
    )
  }

  const projected = projectTrackToSvg(
    track.points,
    variant === 'modal'
      ? { width: 960, height: 600, padding: 40 }
      : inlineSize
        ? {
            width: inlineSize.width,
            height: inlineSize.height,
            padding: Math.max(16, Math.min(40, Math.round(Math.min(inlineSize.width, inlineSize.height) * 0.1))),
          }
        : undefined,
  )
  if (!projected) return null
  const gridId = `track-map-grid-${canvasId}`
  return (
    <svg
      ref={svgRef}
      className={`track-map-svg${variant === 'modal' ? ' is-modal' : ''}`}
      viewBox={`0 0 ${projected.width} ${projected.height}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={`${trackName || 'GPX'} 轨迹预览`}
    >
      <defs>
        <pattern id={gridId} width="32" height="32" patternUnits="userSpaceOnUse">
          <path d="M 32 0 L 0 0 0 32" fill="none" stroke="var(--border)" strokeWidth="1" />
        </pattern>
      </defs>
      <rect width={projected.width} height={projected.height} fill="var(--bg)" />
      <rect width={projected.width} height={projected.height} fill={`url(#${gridId})`} />
      <path d={projected.path} fill="none" stroke="var(--primary)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      {projected.start && <circle cx={projected.start.x} cy={projected.start.y} r="5" fill="#16a34a" stroke="#fff" strokeWidth="2" />}
      {projected.end && <circle cx={projected.end.x} cy={projected.end.y} r="5" fill="#dc2626" stroke="#fff" strokeWidth="2" />}
    </svg>
  )
}

// 已有/上传后的轨迹地图：只要存在轨迹就直接展示，优先高德地图，缺 Key 或加载失败自动降级为免 Key SVG 预览。
// 展开态由父级卡片控制（expanded/onClose），弹窗内复用已解析的轨迹数据，不重复下载或解析 GPX。
export default function TrackMap({
  trackUrl,
  trackName,
  expanded = false,
  onClose = null,
  onStateChange = null,
  returnFocusRef = null,
}) {
  const [config] = useState(() => readBrowserMapConfig())
  const adapter = useMemo(() => getTrackMapAdapter(config), [config])
  const [state, setState] = useState({ loading: false, error: '', track: null, provider: adapter.id })
  const [instanceId] = useState(() => ++trackMapInstanceSeq)
  const dialogRef = useRef(null)
  const closeRef = useRef(null)
  const onCloseRef = useRef(onClose)
  const onStateChangeRef = useRef(onStateChange)
  onCloseRef.current = onClose
  onStateChangeRef.current = onStateChange

  useEffect(() => {
    if (!trackUrl) {
      setState((prev) => (prev.loading || prev.track || prev.error
        ? { loading: false, error: '', track: null, provider: adapter.id }
        : prev))
      return undefined
    }
    let active = true
    setState({ loading: true, error: '', track: null, provider: adapter.id })
    loadTrackData(trackUrl).then((track) => {
      if (!active) return
      if (!track || !track.points?.length) {
        setState({ loading: false, error: 'GPX 文件中没有可用的轨迹点。', track: null, provider: adapter.id })
        return
      }
      setState({ loading: false, error: '', track, provider: adapter.id })
    }, (error) => {
      if (active) setState({ loading: false, error: error?.message || '轨迹加载失败。', track: null, provider: adapter.id })
    })
    return () => { active = false }
  }, [trackUrl, adapter.id])

  useEffect(() => {
    onStateChangeRef.current?.(state)
  }, [state])

  const provider = state.track ? state.provider : adapter.id
  const fallbackToSvg = () => setState((prev) => ({ ...prev, provider: 'svg' }))
  const fallbackNote = !config.amapKey
    ? '地图服务未配置，已显示轨迹预览'
    : '高德地图暂不可用，已切换为轨迹预览'
  const modalOpen = Boolean(expanded) && Boolean(state.track) && !state.error
  const dialogTitleId = `track-map-dialog-title-${instanceId}`

  useEffect(() => {
    if (!modalOpen || typeof document === 'undefined' || !document.body) return undefined
    const dialog = dialogRef.current
    if (!dialog) return undefined
    const previousFocus = document.activeElement
    const returnTarget = returnFocusRef?.current || previousFocus
    const previousBodyOverflow = document.body.style.overflow
    const previousRootOverflow = document.documentElement ? document.documentElement.style.overflow : ''
    document.body.style.overflow = 'hidden'
    if (document.documentElement) document.documentElement.style.overflow = 'hidden'
    const initial = closeRef.current || dialog
    if (initial && typeof initial.focus === 'function') initial.focus()
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onCloseRef.current?.()
        return
      }
      if (event.key !== 'Tab') return
      const controls = [...dialog.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
        .filter((node) => node.getAttribute('aria-hidden') !== 'true')
      event.stopPropagation()
      if (!controls.length) {
        event.preventDefault()
        dialog.focus()
        return
      }
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.body.style.overflow = previousBodyOverflow
      if (document.documentElement) document.documentElement.style.overflow = previousRootOverflow
      const target = returnFocusRef?.current || returnTarget
      if (target && target.isConnected && !target.disabled && typeof target.focus === 'function') target.focus()
    }
  }, [modalOpen, returnFocusRef])

  function renderBody(modal) {
    return (
      <>
        {state.loading && <p className="track-map-note" role="status" aria-live="polite">正在加载轨迹地图…</p>}
        {state.error && <p className="track-map-note" role="alert">{state.error}</p>}
        {!state.loading && !state.error && state.track && (
          <div className="track-map-viewport">
            <TrackMapCanvas
              track={state.track}
              provider={provider}
              adapter={adapter}
              config={config}
              trackName={trackName}
              variant={modal ? 'modal' : 'inline'}
              onFallback={fallbackToSvg}
            />
          </div>
        )}
        {!state.loading && !state.error && state.track && (
          <p className="track-map-meta">
            {state.track.totalPoints} 个轨迹点{state.track.truncated ? '（已简化显示）' : ''}
            {provider !== 'amap' ? ` · ${fallbackNote}` : ''}
          </p>
        )}
      </>
    )
  }

  return (
    <>
      <div className="track-map-body">
        {!modalOpen && renderBody(false)}
      </div>
      {modalOpen && typeof document !== 'undefined' && document.body && createPortal(
        <div
          className="track-map-dialog-overlay"
          onMouseDown={(event) => {
            if (event.target !== event.currentTarget) return
            // 阻止浏览器把焦点移到被点击的背景：关闭后的 effect 会把焦点归还触发按钮。
            event.preventDefault()
            onCloseRef.current?.()
          }}
        >
          <div
            ref={dialogRef}
            className="track-map-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby={dialogTitleId}
            tabIndex={-1}
          >
            <div className="track-map-dialog-head">
              <h2 id={dialogTitleId} className="track-map-dialog-title">
                <IconRoute size={16} aria-hidden="true" /> 轨迹地图
              </h2>
              <div className="track-map-dialog-head-meta">
                <span className={`track-map-provider${provider === 'amap' ? ' is-amap' : ' is-preview'}`}>
                  {provider === 'amap' ? '高德地图' : '轨迹预览'}
                </span>
                <button
                  ref={closeRef}
                  type="button"
                  className="track-map-dialog-close"
                  aria-label="关闭地图"
                  onClick={() => onCloseRef.current?.()}
                >
                  <IconX size={18} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="track-map-dialog-body">
              {renderBody(true)}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
