import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import {
  IconCalendar,
  IconCheck,
  IconMountain,
  IconPin,
  IconRunner,
  IconStar,
  IconX,
} from '../components/Icons'
import ConfirmDialog from '../components/ConfirmDialog'
import IcsExportDialog from '../components/IcsExportDialog'
import RaceCompareBar from '../components/RaceCompareBar'
import RaceCompareDialog from '../components/RaceCompareDialog'
import { useApp } from '../context/AppContext'
import { request } from '../api'
import { cardLocation } from '../data/raceLocation'
import { fetchResultsSummary, summaryHeadline } from '../data/results'
import { countdownLabel } from '../data/raceTime.js'
import { MAX_COMPARE_RACES } from '../data/raceCompare.js'
import { clearCompare, refreshCompareRace, removeCompareRace, toggleCompareRace } from '../data/compareStore.js'
import { useCompareEntries } from '../hooks/useCompare.js'

const GROUP_PREVIEW_COUNT = 6
const MIGRATION_BANNER_DISMISS_KEY = 'racepro-migration-banner-dismissed'

function addedAtLabel(value) {
  const text = String(value || '').trim()
  if (!text) return '已加入'
  const date = /^(\d{4}-\d{2}-\d{2})/.exec(text)
  return `加入于 ${date ? date[1] : text}`
}

function readBannerDismissed() {
  try {
    return typeof window !== 'undefined' && window.sessionStorage.getItem(MIGRATION_BANNER_DISMISS_KEY) === '1'
  } catch {
    return false
  }
}

export default function MyRaces() {
  const {
    myRaces,
    removeMyRace,
    myRacesLoading = false,
    myRacesError = '',
    reloadMyRaces,
    localLegacyCount = 0,
    migrationStatus = null,
  } = useApp()
  const [live, setLive] = useState({})
  const [expandedGroups, setExpandedGroups] = useState({})
  const [pendingRemove, setPendingRemove] = useState(null)
  const [removeNotice, setRemoveNotice] = useState('')
  const [removeFailure, setRemoveFailure] = useState(null)
  const [bannerDismissed, setBannerDismissed] = useState(readBannerDismissed)
  const [pbSummary, setPbSummary] = useState({ loading: true, summary: null, error: '' })
  const [pbRetry, setPbRetry] = useState(0)
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [compareOpen, setCompareOpen] = useState(false)
  const [compareNotice, setCompareNotice] = useState('')
  const compareEntries = useCompareEntries()
  const compareIds = compareEntries.map((entry) => entry.raceId)
  const liveRef = useRef(live)
  const requestSeqRef = useRef({})
  const mountedRef = useRef(true)
  liveRef.current = live
  const { myRacesQuery: query, setMyRacesQuery: setQuery } = useOutletContext()
  const showMigrationBanner = localLegacyCount > 0 && migrationStatus?.migrated !== true && !bannerDismissed

  function dismissMigrationBanner() {
    setBannerDismissed(true)
    try { window.sessionStorage.setItem(MIGRATION_BANNER_DISMISS_KEY, '1') } catch { /* 忽略存储失败 */ }
  }

  function reloadRaces() {
    if (!reloadMyRaces) return
    Promise.resolve(reloadMyRaces()).catch(() => {})
  }

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  // 顶部 PB 概览卡：我的赛事列表与个人最佳（PB）概览同屏，一次请求；失败不阻塞赛事列表。
  useEffect(() => {
    let active = true
    setPbSummary((prev) => ({ ...prev, loading: true, error: '' }))
    fetchResultsSummary().then(
      (summary) => { if (active) setPbSummary({ loading: false, summary, error: '' }) },
      (err) => { if (active) setPbSummary({ loading: false, summary: null, error: err?.message || '个人最佳加载失败。' }) },
    )
    return () => { active = false }
  }, [pbRetry])

  function loadLiveRace(raceId) {
    if (!raceId) return
    const seq = (requestSeqRef.current[raceId] || 0) + 1
    requestSeqRef.current[raceId] = seq
    setLive((prev) => ({
      ...prev,
      [raceId]: { ...(prev[raceId] || {}), status: 'loading', error: '' },
    }))
    request('races/' + encodeURIComponent(raceId)).then(
      (race) => {
        if (!mountedRef.current || requestSeqRef.current[raceId] !== seq) return
        if (!race || typeof race !== 'object') {
          setLive((prev) => ({
            ...prev,
            [raceId]: { ...(prev[raceId] || {}), status: 'error', error: '赛事详情暂时无法显示。' },
          }))
          return
        }
        setLive((prev) => ({
          ...prev,
          [raceId]: { status: 'ready', race, error: '' },
        }))
      },
      (err) => {
        if (!mountedRef.current || requestSeqRef.current[raceId] !== seq) return
        setLive((prev) => ({
          ...prev,
          [raceId]: {
            ...(prev[raceId] || {}),
            status: 'error',
            error: err?.message || '赛事详情加载失败。',
          },
        }))
      },
    )
  }

  const idsKey = myRaces.map((item) => item.raceId).join(',')

  useEffect(() => {
    myRaces.forEach((item) => {
      if (!liveRef.current[item.raceId]) loadLiveRace(item.raceId)
    })
  }, [idsKey])

  const items = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return myRaces
      .map((saved) => {
        const entry = live[saved.raceId]
        const race = entry?.status === 'ready' ? entry.race : entry?.race
        const loadStatus = entry?.status || 'loading'
        return {
          ...saved,
          name: race?.name || saved.name || '赛事详情暂不可用',
          date: race?.date || saved.date || '',
          deadline: race?.deadline || saved.deadline || '',
          location: race?.location || saved.location || '',
          region: race?.region || saved.region || '',
          status: race?.status || saved.status || '',
          type: race?.type || saved.type || '',
          groups: Array.isArray(saved.selectedGroups) ? saved.selectedGroups : [],
          liveRace: race || null,
          available: Boolean(race),
          missing: loadStatus === 'error' || (loadStatus === 'ready' && !race),
          loadStatus,
          loadError: entry?.status === 'error' ? entry.error : '',
        }
      })
      .filter((item) =>
        !keyword ||
        `${item.name} ${item.location} ${item.region}`.toLowerCase().includes(keyword),
      )
      .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'))
  }, [myRaces, live, query])

  // 详情加载完成后把对比条里的赛事数据刷新为最新（从快照/列表加入的赛事补全组别与时间字段）。
  useEffect(() => {
    for (const item of items) {
      if (item.liveRace) refreshCompareRace(item.liveRace)
    }
  }, [items])

  const joinedCount = myRaces.length
  const loadingCount = items.filter((item) => item.loadStatus === 'loading').length
  const errorCount = items.filter((item) => item.loadStatus === 'error').length
  const pbHeadline = summaryHeadline(pbSummary.summary)

  function toggleGroups(raceId) {
    setExpandedGroups((prev) => ({ ...prev, [raceId]: !prev[raceId] }))
  }

  async function removeWithFeedback(pending) {
    if (!pending) return
    setRemoveNotice('')
    setRemoveFailure(null)
    let result
    try {
      result = await removeMyRace(pending.raceId)
    } catch (error) {
      result = { ok: false, error: error?.message || '移出失败，请稍后重试。' }
    }
    if (result?.ok === false) {
      setRemoveFailure({ raceId: pending.raceId, name: pending.name, error: result.error || '移出失败，请稍后重试。' })
      return
    }
    setRemoveNotice(`已从我的赛事移除「${pending.name}」。`)
  }

  function confirmRemove() {
    const pending = pendingRemove
    setPendingRemove(null)
    return removeWithFeedback(pending)
  }

  function retryRemove() {
    const pending = removeFailure
    if (!pending) return undefined
    return removeWithFeedback(pending)
  }

  function openRemoveConfirm(item) {
    setRemoveFailure(null)
    setPendingRemove({ raceId: item.raceId, name: item.name })
  }

  // 导出用赛事对象：详情已加载时用实时数据（含组别与起跑/关门），否则按本地快照生成全天事件并提示。
  function exportRaceFor(item) {
    if (item.liveRace) return { race: item.liveRace, snapshot: false }
    return {
      race: {
        id: item.raceId,
        raceId: item.raceId,
        name: item.name,
        date: item.date,
        deadline: item.deadline,
        location: item.location,
        region: item.region,
        type: item.type,
        groups: [],
      },
      snapshot: true,
    }
  }

  function handleCompareToggle(item) {
    setCompareNotice('')
    const { race } = exportRaceFor(item)
    const result = toggleCompareRace(race, { selectedGroups: item.groups })
    if (result?.ok === false) setCompareNotice(result.message || '最多同时对比 4 场赛事，请先取消一场再添加。')
  }

  const calendarItems = items.map((item) => {
    const { race, snapshot } = exportRaceFor(item)
    return { id: item.raceId, name: item.name, race, snapshot, selectedGroups: item.groups }
  })

  return (
    <>
      <section className="hero">
        <div>
          <span className="eyebrow">
            <IconStar size={12} /> RacePro · 我的赛事
          </span>
          <h1>我的赛事</h1>
          <p>把想参加的越野与马拉松加入这里，随时回看赛程与组别。</p>
        </div>
        <div className="stats">
          <div className="stat">
            <div className="n">{joinedCount}</div>
            <div className="l">已加入赛事</div>
          </div>
          {pbHeadline ? (
            <div className="stat my-races-pb" aria-label={`个人最佳概览：${pbHeadline.label} ${pbHeadline.time}，已覆盖 ${pbHeadline.covered} 个组别`}>
              <div className="n">{pbHeadline.time}</div>
              <div className="l">{pbHeadline.label} · 已覆盖 {pbHeadline.covered} 个组别</div>
            </div>
          ) : !pbSummary.loading && pbSummary.error ? (
            <div className="stat my-races-pb" role="alert">
              <div className="n">—</div>
              <div className="l">
                个人最佳加载失败
                <button type="button" className="btn sm" onClick={() => setPbRetry((value) => value + 1)}>重试</button>
              </div>
            </div>
          ) : null}
          <div className="my-races-calendar">
            <button
              type="button"
              className="btn primary"
              disabled={!joinedCount}
              onClick={() => setCalendarOpen(true)}
            >
              <IconCalendar size={14} aria-hidden="true" />
              导出日历 (.ics)
            </button>
            {!joinedCount && (
              <Link to="/races" className="btn">去赛事广场添加赛事</Link>
            )}
          </div>
        </div>
      </section>

      {showMigrationBanner && (
        <section className="panel migration-banner" aria-label="本地数据迁移提示">
          <p>
            检测到当前浏览器有 <strong>{localLegacyCount}</strong> 条本地旧记录，尚未迁移到当前账号。迁移前会先下载备份，并以服务端最新数据为准展示差异预览。
          </p>
          <div className="migration-banner-actions">
            <Link className="btn primary" to="/#data-migration">查看并迁移</Link>
            <button type="button" className="btn" onClick={dismissMigrationBanner}>稍后</button>
          </div>
        </section>
      )}

      {myRacesLoading && (
        <p className="my-races-sync" role="status" aria-live="polite">正在加载我的赛事…</p>
      )}

      {myRacesError && (
        <div className="my-race-load-error my-races-load-error" role="alert">
          <span>加载我的赛事失败：{myRacesError}</span>
          <button type="button" className="btn sm" onClick={reloadRaces}>重新加载</button>
        </div>
      )}

      {removeFailure && (
        <div className="my-race-load-error my-races-action-error" role="alert">
          <span>移出失败，未同步：{removeFailure.error}</span>
          <button type="button" className="btn sm" onClick={retryRemove}>重试移除</button>
        </div>
      )}

      <section id="race-results" aria-labelledby="my-races-list-heading">
        <h2 id="my-races-list-heading" className="visually-hidden">赛事列表</h2>
        {loadingCount > 0 && (
          <p className="my-races-sync" role="status" aria-live="polite">
            正在加载赛事最新信息…
          </p>
        )}
        {errorCount > 0 && (
          <p className="my-races-sync error" role="status" aria-live="polite">
            有 {errorCount} 场赛事的详情加载失败，显示的是已保存的信息，可重试加载。
          </p>
        )}
        {removeNotice && (
          <p className="my-races-notice" role="status" aria-live="polite">
            {removeNotice}
          </p>
        )}
        {items.length > 0 ? (
          <div className="grid">
            {items.map((item) => {
              const expanded = Boolean(expandedGroups[item.raceId])
              const visibleGroups = expanded ? item.groups : item.groups.slice(0, GROUP_PREVIEW_COUNT)
              const hiddenGroups = item.groups.slice(GROUP_PREVIEW_COUNT)
              const hiddenGroupText = hiddenGroups.join('、')
              return (
                <article className="card my-race-card" key={item.raceId}>
                  <div className="card-top">
                    <span className={`badge ${item.type === 'trail' ? 'trail' : 'marathon'}`}>
                      {item.type === 'trail' ? (
                        <IconMountain size={11} />
                      ) : (
                        <IconRunner size={11} />
                      )}
                      {item.type === 'trail' ? '越野' : '马拉松'}
                    </span>
                    <span className="my-race-joined" title={addedAtLabel(item.addedAt)}>
                      <IconCheck size={11} /> 已加入
                    </span>
                    <label
                      className={`race-compare-check${compareIds.includes(item.raceId) ? ' is-on' : ''}${(!compareIds.includes(item.raceId) && compareIds.length >= MAX_COMPARE_RACES) ? ' is-disabled' : ''}`}
                      title={!compareIds.includes(item.raceId) && compareIds.length >= MAX_COMPARE_RACES ? '最多同时对比 4 场赛事，请先取消一场再添加' : '加入多赛事对比'}
                    >
                      <input
                        type="checkbox"
                        checked={compareIds.includes(item.raceId)}
                        disabled={!compareIds.includes(item.raceId) && compareIds.length >= MAX_COMPARE_RACES}
                        onChange={() => handleCompareToggle(item)}
                        aria-label={`对比「${item.name}」`}
                      />
                      <span>对比</span>
                    </label>
                  </div>
                  <h3>
                    <Link className="card-link" to={`/#my-race/${encodeURIComponent(item.raceId)}`}>{item.name}</Link>
                  </h3>
                  <div className="card-subline">
                    <span className="card-tags">
                      {!item.groups.length && <span>还没选择参赛组别</span>}
                      {visibleGroups.map((code, index) => (
                        <span
                          className={item.type === 'trail' ? 'pill a' : 'pill b'}
                          key={index}
                        >
                          {code}
                        </span>
                      ))}
                      {hiddenGroups.length > 0 && (
                        <button
                          type="button"
                          className="pill s my-race-groups-toggle"
                          aria-expanded={expanded}
                          aria-label={expanded
                            ? `收起其余 ${hiddenGroups.length} 个组别`
                            : `展开其余 ${hiddenGroups.length} 个组别：${hiddenGroupText}`}
                          title={expanded ? `收起：${hiddenGroupText}` : `其余组别：${hiddenGroupText}`}
                          onClick={() => toggleGroups(item.raceId)}
                        >
                          {expanded ? '收起' : `+${hiddenGroups.length}`}
                        </button>
                      )}
                    </span>
                    <div className="meta">
                      <span>
                        <IconPin size={13} />
                        {cardLocation(item)}
                      </span>
                    </div>
                  </div>
                  {item.loadStatus === 'loading' && (
                    <p className="my-race-sync" role="status" aria-live="polite">
                      正在加载赛事详情…
                    </p>
                  )}
                  {item.loadStatus === 'error' && (
                    <div className="my-race-load-error" role="alert">
                      <span>
                        {item.loadError ? `赛事详情加载失败：${item.loadError}` : '赛事详情加载失败，当前显示已保存的快照。'}
                      </span>
                      <button
                        type="button"
                        className="btn sm"
                        onClick={() => loadLiveRace(item.raceId)}
                      >
                        重试加载赛事详情
                      </button>
                    </div>
                  )}
                  <div className="card-foot">
                    <div className="foot-meta">
                      <span className="event-date">
                        <IconCalendar size={13} />
                        <b>{item.date || '日期待公布'}</b>
                      </span>
                      <span className="race-countdown" aria-label="报名截止倒计时">
                        {countdownLabel('deadline', item.deadline).text}
                      </span>
                      <span className="race-countdown" aria-label="开赛倒计时">
                        {countdownLabel('race', item.date).text}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn sm danger my-race-remove-btn"
                      aria-label={`移除「${item.name}」`}
                      onClick={() => openRemoveConfirm(item)}
                    >
                      移除
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        ) : myRacesLoading || myRacesError ? null : (
          <div className="empty-list">
            <p>
              {joinedCount
                ? '没有符合搜索条件的赛事。'
                : '当前账号下还没有加入任何赛事。在赛事广场或赛事详情页点击「加入我的赛事」即可添加。'}
            </p>
            {joinedCount ? (
              <button className="btn primary" onClick={() => setQuery('')}>
                <IconX size={12} /> 清除搜索
              </button>
            ) : (
              <Link to="/races" className="btn primary">去赛事广场看看</Link>
            )}
          </div>
        )}
      </section>
      {compareNotice && (
        <p className="compare-notice" role="alert">{compareNotice}</p>
      )}
      <IcsExportDialog
        open={calendarOpen}
        items={calendarItems}
        onClose={() => setCalendarOpen(false)}
      />
      <RaceCompareBar
        onStart={() => setCompareOpen(true)}
        onClear={(raceId) => { setCompareNotice(''); return raceId ? removeCompareRace(raceId) : clearCompare() }}
      />
      <RaceCompareDialog
        open={compareOpen}
        entries={compareEntries}
        onClose={() => setCompareOpen(false)}
        onRemove={(raceId) => removeCompareRace(raceId)}
        onClear={() => { clearCompare(); setCompareOpen(false) }}
      />
      <ConfirmDialog
        open={Boolean(pendingRemove)}
        id="my-race-remove-confirm"
        title="移除我的赛事"
        description={pendingRemove ? `确定从「我的赛事」移除「${pendingRemove.name}」吗？仅移除个人赛事记录，已填写的成绩记录不会被删除，赛事照片与训练记录也会保留。` : ''}
        confirmLabel="确认移除"
        cancelLabel="取消"
        danger
        onCancel={() => setPendingRemove(null)}
        onConfirm={confirmRemove}
      />
    </>
  )
}
