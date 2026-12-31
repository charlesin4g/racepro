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
import { useApp } from '../context/AppContext'
import { request } from '../api'
import { cardLocation } from '../data/raceLocation'

const GROUP_PREVIEW_COUNT = 6

export default function MyRaces() {
  const {
    myRaces, removeMyRace, myRacesLoading, myRacesError, reloadMyRaces, localMyRacesCount,
  } = useApp()
  const [live, setLive] = useState({})
  const [expandedGroups, setExpandedGroups] = useState({})
  const [pendingRemove, setPendingRemove] = useState(null)
  const [removeNotice, setRemoveNotice] = useState('')
  const liveRef = useRef(live)
  const requestSeqRef = useRef({})
  const mountedRef = useRef(true)
  liveRef.current = live
  const { myRacesQuery: query, setMyRacesQuery: setQuery } = useOutletContext()

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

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
          location: race?.location || saved.location || '',
          region: race?.region || saved.region || '',
          status: race?.status || saved.status || '',
          type: race?.type || saved.type || '',
          groups: Array.isArray(saved.selectedGroups) ? saved.selectedGroups : [],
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

  const joinedCount = myRaces.length
  const loadingCount = items.filter((item) => item.loadStatus === 'loading').length
  const errorCount = items.filter((item) => item.loadStatus === 'error').length

  function toggleGroups(raceId) {
    setExpandedGroups((prev) => ({ ...prev, [raceId]: !prev[raceId] }))
  }

  function confirmRemove() {
    const pending = pendingRemove
    setPendingRemove(null)
    if (!pending) return
    removeMyRace(pending.raceId)
    setRemoveNotice(`已从我的赛事移除「${pending.name}」。`)
  }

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
        </div>
      </section>

      {localMyRacesCount > 0 && (
        <section className="panel migration-banner" role="status" aria-label="本地数据迁移提示">
          <p>检测到当前浏览器有 {localMyRacesCount} 条旧记录（未计入账号数据）；将以最新获取到的为准同步，迁移前会备份并展示差异预览。</p>
          <Link className="btn primary" to="/#data-migration">查看并迁移</Link>
        </section>
      )}
      {myRacesLoading && (
        <p className="my-races-sync" role="status" aria-live="polite">正在加载我的赛事…</p>
      )}
      {myRacesError && (
        <div className="my-race-load-error" role="alert">
          <span>{myRacesError}</span>
          <button type="button" className="btn sm" onClick={() => { reloadMyRaces().catch(() => {}) }}>重新加载</button>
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
                    <span className="my-race-joined" title={`加入于 ${item.addedAt}`}>
                      <IconCheck size={11} /> 已加入
                    </span>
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
                    </div>
                    <button
                      type="button"
                      className="btn sm danger my-race-remove-btn"
                      aria-label={`移除「${item.name}」`}
                      onClick={() => setPendingRemove({ raceId: item.raceId, name: item.name })}
                    >
                      移除
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        ) : (
          <div className="empty-list">
            <p>
              {joinedCount
                ? '没有符合搜索条件的赛事。'
                : '还没有加入任何赛事。在赛事广场或赛事详情页点击「加入我的赛事」即可添加。'}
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
      <ConfirmDialog
        open={Boolean(pendingRemove)}
        id="my-race-remove-confirm"
        title="移除我的赛事"
        description={pendingRemove ? `确定从「我的赛事」移除「${pendingRemove.name}」吗？已填写的成绩记录不会被删除。` : ''}
        confirmLabel="确认移除"
        cancelLabel="取消"
        danger
        onCancel={() => setPendingRemove(null)}
        onConfirm={confirmRemove}
      />
    </>
  )
}
