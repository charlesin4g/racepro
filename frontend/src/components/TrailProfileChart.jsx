import { useEffect, useMemo, useState } from 'react'
import { fetchGpxTrack, parseGpxAsync } from '../data/gpx.js'
import { buildElevationProfile } from '../data/trailProfile.js'

// 同一轨迹 URL 只下载并解析一次（与 TrackMap 的缓存各自独立，只取点列与 ele）。
const profileCache = new Map()
const CACHE_LIMIT = 8

function loadTrackPoints(trackUrl) {
  if (!trackUrl) return Promise.resolve(null)
  if (profileCache.has(trackUrl)) return profileCache.get(trackUrl)
  const promise = fetchGpxTrack(trackUrl)
    .then((xml) => parseGpxAsync(xml))
    .then((track) => (track?.points ? track.points : []))
    .catch((error) => {
      profileCache.delete(trackUrl)
      throw error
    })
  profileCache.set(trackUrl, promise)
  while (profileCache.size > CACHE_LIMIT) profileCache.delete(profileCache.keys().next().value)
  return promise
}

const round = (value) => Math.round(value * 10) / 10

function buildChart(profile, width = 720, height = 200, padding = 20) {
  const samples = profile.samples || []
  if (!samples.length || !(profile.totalKm > 0)) return null
  const span = Math.max(1, profile.maxEle - profile.minEle)
  const innerW = Math.max(1, width - padding * 2)
  const innerH = Math.max(1, height - padding * 2)
  const points = samples.map((sample) => ({
    x: round(padding + (sample.km / profile.totalKm) * innerW),
    y: round(padding + (1 - (sample.ele - profile.minEle) / span) * innerH),
  }))
  const line = points.map((point, index) => `${index ? 'L' : 'M'}${point.x} ${point.y}`).join(' ')
  const area = `${line} L${points[points.length - 1].x} ${height - padding} L${points[0].x} ${height - padding} Z`
  return { width, height, padding, line, area, points }
}

// 个人轨迹海拔剖面：复用现有 GPX 解析的点 ele；无 <ele> 或有效海拔点不足时不画曲线。
// 必须提供等价数值表格与 aria-label。
export default function TrailProfileChart({ trackUrl = '', trackName = '' }) {
  const [state, setState] = useState({ loading: Boolean(trackUrl), error: '', points: null })
  useEffect(() => {
    if (!trackUrl) {
      setState({ loading: false, error: '', points: null })
      return undefined
    }
    let active = true
    setState({ loading: true, error: '', points: null })
    loadTrackPoints(trackUrl).then(
      (points) => { if (active) setState({ loading: false, error: '', points }) },
      (error) => { if (active) setState({ loading: false, error: error?.message || '读取 GPX 轨迹失败。', points: null }) },
    )
    return () => { active = false }
  }, [trackUrl])

  const profile = useMemo(() => buildElevationProfile(state.points || []), [state.points])
  const chart = useMemo(() => (profile.available ? buildChart(profile) : null), [profile])
  const titleId = 'personal-trail-profile-title'

  return (
    <section className="trail-profile" aria-labelledby={titleId}>
      <div className="trail-profile-head">
        <h4 id={titleId}><span aria-hidden="true">▲</span> 个人轨迹海拔剖面</h4>
        <span className="trail-profile-tag">个人轨迹，非官方赛道</span>
      </div>
      <p className="trail-profile-note">仅根据你上传的 GPX 海拔点生成，不代表官方赛道剖面或关门点数据。</p>
      {state.loading && <p className="trail-profile-status" role="status" aria-live="polite">正在读取轨迹海拔…</p>}
      {!state.loading && state.error && (
        <p className="trail-profile-status error" role="alert">海拔剖面读取失败：{state.error}</p>
      )}
      {!state.loading && !state.error && !profile.available && (
        <p className="trail-profile-empty" role="status">
          {profile.reason === 'no_elevation'
            ? '这条 GPX 没有海拔（<ele>）数据或有效海拔点不足，暂无海拔剖面。'
            : profile.reason === 'no_distance'
              ? '轨迹点之间没有有效水平距离，暂无海拔剖面。'
              : '轨迹点不足，暂无海拔剖面。'}
        </p>
      )}
      {!state.loading && !state.error && profile.available && chart && (
        <>
          <div className="trail-profile-figure">
            <svg
              className="trail-profile-svg"
              viewBox={`0 0 ${chart.width} ${chart.height}`}
              role="img"
              aria-label={`${trackName || '个人'} 个人轨迹海拔剖面：全程 ${profile.totalKm.toFixed(1)} 公里，海拔 ${Math.round(profile.minEle)} 至 ${Math.round(profile.maxEle)} 米，累计上升约 ${profile.gainM} 米（非官方赛道）`}
              preserveAspectRatio="none"
            >
              <path d={chart.area} className="trail-profile-area" />
              <path d={chart.line} className="trail-profile-line" fill="none" />
            </svg>
            <div className="trail-profile-axis" aria-hidden="true">
              <span>{Math.round(profile.maxEle)} m</span>
              <span>0 km</span>
              <span>{profile.totalKm.toFixed(1)} km</span>
            </div>
          </div>
          <dl className="trail-profile-stats">
            <div><dt>全程</dt><dd>{profile.totalKm.toFixed(1)} km</dd></div>
            <div><dt>最低海拔</dt><dd>{Math.round(profile.minEle)} m</dd></div>
            <div><dt>最高海拔</dt><dd>{Math.round(profile.maxEle)} m</dd></div>
            <div><dt>累计上升</dt><dd>{profile.gainM} m</dd></div>
            <div><dt>累计下降</dt><dd>{profile.lossM} m</dd></div>
          </dl>
          <details className="trail-profile-table" open>
            <summary>海拔剖面数据表</summary>
            <table>
              <caption className="visually-hidden">个人轨迹海拔剖面等价数值表（每点为轨迹位置与海拔）</caption>
              <thead>
                <tr><th scope="col">里程</th><th scope="col">海拔</th></tr>
              </thead>
              <tbody>
                {profile.rows.map((row) => (
                  <tr key={`${row.km}-${row.ele}`}>
                    <td>{row.label}</td>
                    <td>{row.elevationLabel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </section>
  )
}
