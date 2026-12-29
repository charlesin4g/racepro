import { useEffect, useMemo, useRef, useState } from 'react'
import { fetchGpxTrack, parseGpxAsync, projectTrackToSvg } from '../data/gpx.js'
import { readBrowserMapConfig } from '../data/mapAdapter.js'
import { getTrackMapAdapter } from '../data/trackMapAdapters.js'
import { IconRoute } from './Icons'

// 已有/上传后的 GPX 轨迹地图：优先高德地图，缺 Key 或加载失败自动降级为免 Key SVG 预览。
export default function TrackMap({ trackUrl, trackName, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen)
  const [config] = useState(() => readBrowserMapConfig())
  const adapter = useMemo(() => getTrackMapAdapter(config), [config])
  const [state, setState] = useState({ loading: false, error: '', track: null, provider: adapter.id })
  const containerRef = useRef(null)

  useEffect(() => {
    if (!open || !trackUrl) return undefined
    let active = true
    setState({ loading: true, error: '', track: null, provider: adapter.id })
    fetchGpxTrack(trackUrl)
      .then((xml) => parseGpxAsync(xml))
      .then((track) => {
        if (!active) return
        if (!track.points.length) {
          setState({ loading: false, error: 'GPX 文件中没有可用的轨迹点。', track: null, provider: adapter.id })
          return
        }
        setState({ loading: false, error: '', track, provider: adapter.id })
      }, (error) => {
        if (active) setState({ loading: false, error: error?.message || '轨迹加载失败。', track: null, provider: adapter.id })
      })
    return () => { active = false }
  }, [open, trackUrl, adapter.id])

  const provider = state.track ? state.provider : adapter.id

  useEffect(() => {
    if (!state.track || provider !== 'amap' || !containerRef.current) return undefined
    let active = true
    let cleanup = null
    adapter.load(config).then((AMap) => {
      if (!active || !containerRef.current || !AMap) return
      cleanup = adapter.render(containerRef.current, state.track.points, AMap)
    }, () => {
      // 高德 Key 无效或离线时降级到免 Key 轨迹预览，不影响成绩页面。
      if (active) setState((prev) => ({ ...prev, provider: 'svg' }))
    })
    return () => {
      active = false
      cleanup?.()
    }
  }, [state.track, provider, adapter, config])

  const projected = state.track?.points?.length ? projectTrackToSvg(state.track.points) : null
  const fallbackNote = !config.amapKey
    ? '未配置高德地图 Key，当前显示免 Key 轨迹预览'
    : '高德地图暂不可用，已切换为免 Key 轨迹预览'

  return (
    <div className="personal-result-track-map">
      <div className="track-map-head">
        <span className="track-map-title"><IconRoute size={14} /> GPX 轨迹地图</span>
        {open && <span className={`track-map-provider${provider === 'amap' ? ' is-amap' : ' is-preview'}`}>{provider === 'amap' ? '高德地图' : '轨迹预览'}</span>}
        <button type="button" className="btn sm" onClick={() => setOpen((prev) => !prev)} aria-expanded={open}>
          <IconRoute size={14} /> {open ? '收起轨迹地图' : '查看轨迹地图'}
        </button>
      </div>
      {open && (
        <div className="track-map-body">
          {state.loading && <p className="track-map-note">正在加载轨迹地图…</p>}
          {state.error && <p className="track-map-note" role="alert">{state.error}</p>}
          {!state.loading && !state.error && state.track && provider === 'amap' && (
            <div
              ref={containerRef}
              className="track-map-canvas"
              role="img"
              aria-label={`${trackName || 'GPX'} 轨迹地图`}
            />
          )}
          {!state.loading && !state.error && state.track && provider !== 'amap' && projected && (
            <svg
              className="track-map-svg"
              viewBox={`0 0 ${projected.width} ${projected.height}`}
              role="img"
              aria-label={`${trackName || 'GPX'} 轨迹预览`}
            >
              <defs>
                <pattern id="track-map-grid" width="32" height="32" patternUnits="userSpaceOnUse">
                  <path d="M 32 0 L 0 0 0 32" fill="none" stroke="var(--border)" strokeWidth="1" />
                </pattern>
              </defs>
              <rect width={projected.width} height={projected.height} fill="var(--bg)" />
              <rect width={projected.width} height={projected.height} fill="url(#track-map-grid)" />
              <path d={projected.path} fill="none" stroke="var(--primary)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              {projected.start && <circle cx={projected.start.x} cy={projected.start.y} r="5" fill="#16a34a" stroke="#fff" strokeWidth="2" />}
              {projected.end && <circle cx={projected.end.x} cy={projected.end.y} r="5" fill="#dc2626" stroke="#fff" strokeWidth="2" />}
            </svg>
          )}
          {!state.loading && !state.error && state.track && (
            <p className="track-map-meta">
              {state.track.totalPoints} 个轨迹点{state.track.truncated ? '（已抽稀显示）' : ''}
              {provider !== 'amap' ? ` · ${fallbackNote}` : ''}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
