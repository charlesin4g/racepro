import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { IconArrowRight, IconClock, IconList } from '../components/Icons'
import { loadReleases, parseBaseVersion } from '../data/releases'
import { fetchSiteStatus } from '../data/siteStatus'

const GROUP_ORDER = ['feat', 'fix', 'other']
const GROUP_LABELS = { feat: '新功能', fix: '修复', other: '其他更新' }

export function groupReleaseItems(items = []) {
  const typeOf = (item) => (item?.type === 'feat' || item?.type === 'fix' ? item.type : 'other')
  return GROUP_ORDER
    .map((type) => ({
      type,
      label: GROUP_LABELS[type],
      items: (Array.isArray(items) ? items : []).filter((item) => typeOf(item) === type && item?.text),
    }))
    .filter((group) => group.items.length > 0)
}

export function ReleaseTimeline({ releases = [], currentVersion = '' }) {
  const currentBase = parseBaseVersion(currentVersion)
  if (!releases.length) {
    return (
      <section className="empty-state releases-empty">
        <IconList size={28} />
        <h2>暂无版本说明</h2>
        <p>还没有可展示的版本记录，稍后再来看看。</p>
        <Link to="/" className="btn primary">返回首页 <IconArrowRight size={14} /></Link>
      </section>
    )
  }
  return (
    // role="list" keeps list semantics in Safari/VoiceOver, which drops them
    // when list-style: none removes the marker.
    <ol className="release-timeline" role="list" aria-label="版本时间线">
      {releases.map((release) => {
        const isCurrent = Boolean(currentBase && release.version === currentBase)
        const groups = groupReleaseItems(release.items)
        const titleId = `release-version-${String(release.version).replace(/\./g, '-')}`
        return (
          <li key={release.version} className={`release-entry${isCurrent ? ' is-current' : ''}`}>
            <article className="release-card" aria-labelledby={titleId} aria-current={isCurrent ? 'true' : undefined}>
              <div className="release-head">
                <h2 id={titleId} className="release-version">v{release.version}</h2>
                {isCurrent && <span className="release-current-badge">当前版本</span>}
                <time className="release-date" dateTime={release.date}>{release.date}</time>
              </div>
              {groups.length ? (
                <div className="release-groups">
                  {groups.map((group) => (
                    <section key={group.type} className={`release-group release-group-${group.type}`}>
                      <h3 className="release-group-title">{group.label}</h3>
                      <ul className="release-items" role="list">
                        {group.items.map((item, index) => (
                          <li key={`${group.type}-${index}`} className="release-item">{item.text}</li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              ) : (
                <p className="release-empty-items">常规更新</p>
              )}
            </article>
          </li>
        )
      })}
    </ol>
  )
}

export default function Releases() {
  const releases = useMemo(() => loadReleases(), [])
  const [currentVersion, setCurrentVersion] = useState('')

  useEffect(() => {
    let cancelled = false
    fetchSiteStatus()
      .then((data) => { if (!cancelled && data?.version) setCurrentVersion(String(data.version)) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  return (
    <div className="releases-page">
      {/* 这里不能用 header 元素：全局 header 样式是 sticky 导航栏，会让长页面滚动时遮挡内容。 */}
      <section className="hero releases-hero">
        <div>
          <span className="eyebrow"><IconClock size={12} /> 更新日志</span>
          <h1>版本说明</h1>
          <p>按基础版本从新到旧，记录每次发布的新功能与修复。</p>
        </div>
      </section>
      <ReleaseTimeline releases={releases} currentVersion={currentVersion} />
    </div>
  )
}
