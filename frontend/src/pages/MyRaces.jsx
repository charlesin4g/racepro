import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  IconCalendar,
  IconCheck,
  IconMountain,
  IconPin,
  IconRunner,
  IconStar,
  IconX,
} from '../components/Icons'
import { useApp } from '../context/AppContext'
import { request } from '../api'

export default function MyRaces() {
  const { myRaces } = useApp()
  const [live, setLive] = useState({})
  const [query, setQuery] = useState('')

  useEffect(() => {
    let active = true
    const missing = myRaces.filter((item) => !live[item.raceId])
    if (!missing.length) return
    Promise.all(
      missing.map((item) =>
        request('races/' + encodeURIComponent(item.raceId)).then(
          (race) => [item.raceId, race],
          () => [item.raceId, null],
        ),
      ),
    ).then((entries) => {
      if (!active) return
      setLive((prev) => ({ ...prev, ...Object.fromEntries(entries) }))
    })
    return () => { active = false }
  }, [myRaces.map((item) => item.raceId).join(',')])

  const items = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return myRaces
      .map((saved) => {
        const race = live[saved.raceId]
        return {
          ...saved,
          name: race?.name || saved.name || '赛事详情暂不可用',
          date: race?.date || saved.date || '',
          location: race?.location || saved.location || '',
          region: race?.region || saved.region || '',
          status: race?.status || saved.status || '',
          type: race?.type || saved.type || '',
          groups: Array.isArray(saved.selectedGroups) ? saved.selectedGroups : [],
          available: race !== null,
          missing: race === null,
        }
      })
      .filter((item) =>
        !keyword ||
        `${item.name} ${item.location} ${item.region}`.toLowerCase().includes(keyword),
      )
      .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'))
  }, [myRaces, live, query])

  const joinedCount = myRaces.length

  return (
    <>
      <section className="hero">
        <div>
          <span className="eyebrow">
            <IconStar size={12} /> RacePro · 我的赛事
          </span>
          <h1>我的赛事</h1>
          <p>记录你参与过的每一场越野与马拉松，随时回看赛程与组别。</p>
        </div>
        <div className="stats">
          <div className="stat">
            <div className="n">{joinedCount}</div>
            <div className="l">已记录赛事</div>
          </div>
        </div>
      </section>

      {joinedCount > 0 && (
        <section className="filters">
          <input
            type="search"
            aria-label="搜索我的赛事"
            placeholder="搜索已记录的赛事或城市…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="my-races-search"
          />
        </section>
      )}

      <section id="race-results">
        {items.length > 0 ? (
          <div className="grid">
            {items.map((item) => {
              return (
                <article className="card my-race-card" key={item.raceId}>
                  <div className="card-top">
                    <span className={`badge ${item.type === 'trail' ? 'trail' : 'marathon'}`}>
                      {item.type === 'trail' ? (
                        <IconMountain size={11} strokeWidth={2.5} />
                      ) : (
                        <IconRunner size={11} strokeWidth={2.5} />
                      )}
                      {item.type === 'trail' ? '越野' : '马拉松'}
                    </span>
                    <span className="my-race-joined" title={`记录于 ${item.addedAt}`}>
                      <IconCheck size={11} /> 已参加
                    </span>
                  </div>
                  <h3>
                    <Link to={`/races/${item.raceId}`}>{item.name}</Link>
                  </h3>
                  <div className="card-subline">
                    <span className="card-tags">
                      {!item.groups.length && (item.missing ? <span>组别未选择，赛事详情暂不可用</span> : <Link to={`/races/${item.raceId}#participation-groups`}>请选择实际参加的组别</Link>)}
                      {item.groups.slice(0, 6).map((code, index) => (
                        <span
                          className={item.type === 'trail' ? 'pill a' : 'pill b'}
                          key={index}
                        >
                          {code}
                        </span>
                      ))}
                      {(item.groups || []).length > 6 && (
                        <span className="pill s">+{item.groups.length - 6}</span>
                      )}
                    </span>
                    <div className="meta">
                      <span>
                        <IconPin size={13} />
                        {item.location || '地点待公布'}
                      </span>
                    </div>
                  </div>
                  <div className="card-foot">
                    <div className="foot-meta">
                      <span className="event-date">
                        <IconCalendar size={13} />
                        <b>{item.date || '日期待公布'}</b>
                      </span>
                    </div>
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
                : '还没有记录任何赛事。在赛事广场或赛事详情页点击「加入我的赛事」即可添加。'}
            </p>
            {joinedCount ? (
              <button className="btn primary" onClick={() => setQuery('')}>
                <IconX size={12} /> 清除搜索
              </button>
            ) : (
              <Link to="/" className="btn primary">去赛事广场看看</Link>
            )}
          </div>
        )}
      </section>
    </>
  )
}
