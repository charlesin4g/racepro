import { useEffect, useId, useRef, useState } from 'react'
import { assetUrl, fetchProtectedText } from '../protectedAssets'
import {
  TRACK_ACCEPT,
  formatFileSize,
  formatSplitDuration,
  formatSplitElevation,
  formatSplitLabel,
  formatSplitMeters,
  formatSplitPace,
  normalizeSplits,
  splitsUnavailableMessage,
  trackMapFromXml,
  trackTextByteSize,
} from '../raceDetail'

function SplitTable({ state, onRetry }) {
  if (!state) return null
  if (state.status === 'none') return null
  if (state.status === 'loading') {
    return (
      <section className="mobile-splits" aria-label="每公里分段">
        <p className="mobile-race-status-text" role="status">正在加载每公里分段…</p>
      </section>
    )
  }
  if (state.status === 'error') {
    return (
      <section className="mobile-splits" aria-label="每公里分段">
        <div className="mobile-race-error-row" role="status">
          <span>{state.message || '加载每公里分段失败。'}</span>
          {onRetry && <button type="button" className="mobile-retry-btn" onClick={onRetry}>重试</button>}
        </div>
      </section>
    )
  }
  const splits = normalizeSplits(state.data)
  if (!splits) return null
  if (!splits.available || !splits.items.length) {
    return (
      <section className="mobile-splits" aria-label="每公里分段">
        <h4 className="mobile-splits-title">每公里分段</h4>
        <p className="mobile-splits-unavailable" role="status">{splitsUnavailableMessage(splits.reason)}</p>
      </section>
    )
  }
  return (
    <section className="mobile-splits" aria-label="每公里分段">
      <h4 className="mobile-splits-title">每公里分段</h4>
      <div className="mobile-splits-wrap">
        <table className="mobile-splits-table">
          <caption className="mobile-sr-only">每公里分段</caption>
          <thead>
            <tr>
              <th scope="col">分段</th>
              <th scope="col">用时</th>
              <th scope="col">配速</th>
              <th scope="col">累计爬升</th>
              <th scope="col">海拔</th>
            </tr>
          </thead>
          <tbody>
            {splits.items.map((split, index) => (
              <tr key={`${split.index ?? index + 1}-${split.isTail ? 'tail' : 'km'}`}>
                <th scope="row">{formatSplitLabel(split, index + 1)}</th>
                <td>{formatSplitDuration(split.durationSec)}</td>
                <td>{formatSplitPace(split.paceSecPerKm)}</td>
                <td>{formatSplitMeters(split.cumulativeElevationGainM)}</td>
                <td>{formatSplitElevation(split.elevationM)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

// GPX 轨迹卡片：默认收起，展开后读取受保护的 GPX 文件并解析为内联 SVG 预览与每公里分段。
// 编辑态可点击上传/替换（或删除）；查看态提供下载轨迹链接。
export default function MobileRaceGpxCard({
  mode = 'view',
  trackUrl = '',
  trackName = '',
  hasTrack = false,
  saving = false,
  onTrackFile = null,
  onDeleteTrack = null,
  trackMessage = '',
  splits = null,
  onSplitsRetry = null,
  downloadUrl = '',
  downloadName = '',
  autoExpand = false,
}) {
  const edit = mode === 'edit'
  const [open, setOpen] = useState(false)
  const [state, setState] = useState({ loading: Boolean(trackUrl), error: '', map: null, size: 0 })
  const fileInputRef = useRef(null)
  const previousTrackUrl = useRef(trackUrl)
  const contentId = useId()

  useEffect(() => {
    const previous = previousTrackUrl.current
    previousTrackUrl.current = trackUrl
    if (trackUrl && trackUrl !== previous) setOpen(true)
  }, [trackUrl])

  useEffect(() => {
    if (autoExpand) setOpen(true)
  }, [autoExpand])

  useEffect(() => {
    if (!open || !trackUrl) {
      setState({ loading: false, error: '', map: null, size: 0 })
      return undefined
    }
    let active = true
    const controller = new AbortController()
    setState({ loading: true, error: '', map: null, size: 0 })
    fetchProtectedText(trackUrl, { signal: controller.signal }).then(
      (xml) => {
        if (!active) return
        const map = trackMapFromXml(xml)
        const size = trackTextByteSize(xml)
        if (!map.points.length) {
          setState({ loading: false, error: 'GPX 文件中没有可用的轨迹点。', map: null, size })
          return
        }
        setState({ loading: false, error: '', map, size })
      },
      (error) => {
        if (!active || error?.name === 'AbortError') return
        setState({ loading: false, error: error?.message || '轨迹加载失败。', map: null, size: 0 })
      },
    )
    return () => {
      active = false
      controller.abort()
    }
  }, [open, trackUrl])

  function openFilePicker() {
    if (saving) return
    fileInputRef.current?.click()
  }

  const map = state.map
  const projected = map?.projected

  return (
    <div className="mobile-gpx-card" data-uploaded={hasTrack ? 'true' : undefined}>
      <div className="mobile-gpx-head">
        <span className="mobile-gpx-title">GPX 轨迹</span>
        <div className="mobile-gpx-actions">
          {edit && hasTrack && onDeleteTrack && (
            <button
              type="button"
              className="mobile-btn is-danger"
              onClick={onDeleteTrack}
              disabled={saving}
              aria-label="删除轨迹文件"
            >
              删除轨迹
            </button>
          )}
          <button
            type="button"
            className="mobile-btn"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-controls={contentId}
          >
            {open ? '收起' : '展开'}
          </button>
        </div>
      </div>
      <div id={contentId} hidden={!open}>
        {open && (
          <div className="mobile-gpx-body">
            {trackMessage && <p role="status" className="mobile-gpx-message">{trackMessage}</p>}
            {edit && (
              <div>
                <button
                  type="button"
                  className="mobile-gpx-upload"
                  onClick={openFilePicker}
                  disabled={saving}
                >
                  <span className="mobile-gpx-file-state">
                    {hasTrack ? (trackName ? `已上传：${trackName}` : '已上传轨迹') : '尚未上传轨迹'}
                  </span>
                  <span className="mobile-gpx-drop-hint">
                    {saving ? '处理中…' : hasTrack ? '点击上传 GPX 文件替换' : '点击上传 GPX 文件'}
                  </span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={TRACK_ACCEPT}
                  className="mobile-sr-only"
                  tabIndex={-1}
                  disabled={saving}
                  aria-label="选择 GPX 轨迹文件"
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    event.target.value = ''
                    onTrackFile?.(file)
                  }}
                />
              </div>
            )}
            {trackUrl && (
              <>
                <div className="mobile-gpx-map">
                  {state.loading && (
                    <p className="mobile-gpx-status" role="status" aria-live="polite">正在加载轨迹地图…</p>
                  )}
                  {!state.loading && state.error && (
                    <p className="mobile-gpx-status" role="alert">{state.error}</p>
                  )}
                  {!state.loading && !state.error && projected && (
                    <svg
                      className="mobile-gpx-svg"
                      viewBox={`0 0 ${projected.width} ${projected.height}`}
                      preserveAspectRatio="xMidYMid meet"
                      role="img"
                      aria-label={`${trackName || 'GPX'} 轨迹预览`}
                    >
                      <rect width={projected.width} height={projected.height} fill="var(--bg)" />
                      <path
                        d={projected.path}
                        fill="none"
                        stroke="var(--track-line, #2563EB)"
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      {projected.start && (
                        <circle
                          cx={projected.start.x}
                          cy={projected.start.y}
                          r="5"
                          fill="var(--track-start, #15803D)"
                          stroke="#ffffff"
                          strokeWidth="2"
                        />
                      )}
                      {projected.end && (
                        <circle
                          cx={projected.end.x}
                          cy={projected.end.y}
                          r="5"
                          fill="var(--track-end, #B91C1C)"
                          stroke="#ffffff"
                          strokeWidth="2"
                        />
                      )}
                    </svg>
                  )}
                </div>
                {!state.loading && !state.error && map && (
                  <p className="mobile-gpx-meta">
                    {map.totalPoints} 个轨迹点{map.truncated ? '（已简化显示）' : ''}
                    {' · '}文件大小 {formatFileSize(state.size)}
                  </p>
                )}
                {!edit && downloadUrl && (
                  <a
                    className="mobile-btn mobile-gpx-download"
                    href={assetUrl(downloadUrl)}
                    download={downloadName || 'track.gpx'}
                    aria-label="下载轨迹"
                  >
                    下载轨迹
                  </a>
                )}
                <SplitTable state={splits} onRetry={onSplitsRetry} />
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
