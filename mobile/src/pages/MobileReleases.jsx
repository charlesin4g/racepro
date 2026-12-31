import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import '../mobile-releases.css'
import { IconArrowLeft, IconClock } from '../components/Icons'
import { loadReleases } from '../../../shared/releasesData.js'
import {
  RELEASE_EMPTY_TEXT,
  SITE_STATUS_TIMEOUT_MS,
  currentVersionFromStatus,
  groupReleaseItems,
  parseBaseVersion,
} from '../../../shared/releases.js'
import { useDocumentTitle } from '../useDocumentTitle'

// 版本说明（/releases）：按基础版本倒序的时间线，条目按 新功能/修复/其他更新 分组。
// 数据来源单一：纯逻辑在 shared/releases.js，数据加载在 shared/releasesData.js（打包 shared/releases.json）；
// 当前版本尝试读取部署生成的 /status.json，失败/不存在/超时都静默降级（不显示当前版本徽标）。
export default function MobileReleases() {
  useDocumentTitle('版本说明')
  const releases = useMemo(() => loadReleases(), [])
  const [currentVersion, setCurrentVersion] = useState('')

  useEffect(() => {
    if (typeof fetch !== 'function') return undefined
    let active = true
    const controller = typeof AbortController === 'function' ? new AbortController() : null
    const timer = controller ? setTimeout(() => controller.abort(), SITE_STATUS_TIMEOUT_MS) : null
    fetch('/status.json', controller ? { signal: controller.signal } : undefined)
      .then((response) => (response?.ok ? response.json() : null))
      .then((data) => {
        if (active) setCurrentVersion(currentVersionFromStatus(data))
      })
      .catch(() => {})
      .finally(() => {
        if (timer !== null) clearTimeout(timer)
      })
    return () => {
      active = false
      if (timer !== null) clearTimeout(timer)
      controller?.abort?.()
    }
  }, [])

  const currentBase = parseBaseVersion(currentVersion)

  return (
    <div className="mobile-releases-page" role="region" aria-label="版本说明">
      <section className="mobile-releases-head">
        <p className="mobile-releases-eyebrow">
          <IconClock size={12} /> 更新日志
        </p>
        <h1>版本说明</h1>
        <p className="mobile-releases-sub">按基础版本从新到旧，记录每次发布的新功能与修复。</p>
      </section>

      {releases.length === 0 ? (
        <section className="mobile-releases-empty" role="status">
          <h2>{RELEASE_EMPTY_TEXT}</h2>
          <p>还没有可展示的版本记录，稍后再来看看。</p>
          <Link to="/" className="mobile-btn is-primary">返回首页</Link>
        </section>
      ) : (
        <ol className="mobile-release-timeline" role="list" aria-label="版本时间线">
          {releases.map((release) => {
            const isCurrent = Boolean(currentBase && release.version === currentBase)
            const groups = groupReleaseItems(release.items)
            const titleId = `mobile-release-${String(release.version).replace(/\./g, '-')}`
            return (
              <li key={release.version} className={`mobile-release-entry${isCurrent ? ' is-current' : ''}`}>
                <article
                  className="mobile-release-card"
                  aria-labelledby={titleId}
                  aria-current={isCurrent ? 'true' : undefined}
                >
                  <div className="mobile-release-head">
                    <h2 id={titleId} className="mobile-release-version">v{release.version}</h2>
                    {isCurrent && <span className="mobile-release-current">当前版本</span>}
                    <time className="mobile-release-date" dateTime={release.date}>{release.date}</time>
                  </div>
                  {groups.length > 0 ? (
                    <div className="mobile-release-groups">
                      {groups.map((group) => (
                        <section key={group.type} className={`mobile-release-group is-${group.type}`}>
                          <h3 className="mobile-release-group-title">{group.label}</h3>
                          <ul className="mobile-release-items" role="list">
                            {group.items.map((item, index) => (
                              <li key={`${group.type}-${index}`} className="mobile-release-item">{item.text}</li>
                            ))}
                          </ul>
                        </section>
                      ))}
                    </div>
                  ) : (
                    <p className="mobile-release-empty-items">常规更新</p>
                  )}
                </article>
              </li>
            )
          })}
        </ol>
      )}

      <Link to="/" className="mobile-back-btn mobile-releases-back">
        <IconArrowLeft size={14} /> 返回首页
      </Link>
    </div>
  )
}
