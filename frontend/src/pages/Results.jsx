import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  IconAlert,
  IconCalendar,
  IconEdit,
  IconMountain,
  IconPlus,
  IconRefresh,
  IconTrophy,
} from '../components/Icons'
import { useApp } from '../context/AppContext'
import { fetchResults, formatRank, resultStatusMeta } from '../data/results'
import {
  RESULT_STATUS_FILTERS,
  collectResultYears,
  filterResultRecords,
  parseResultsQuery,
  resultDistanceText,
  resultTimeText,
} from '../data/resultList'

export default function Results() {
  const { myRaces, isRunner, isAdmin, localMyRacesCount } = useApp()
  const location = useLocation()
  const navigate = useNavigate()
  const [records, setRecords] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    setLoading(true)
    setError('')
    fetchResults().then(
      (list) => { if (mounted.current) { setRecords(list); setLoading(false) } },
      (err) => { if (mounted.current) { setError(err?.message || '成绩列表加载失败，请稍后重试。'); setLoading(false) } },
    )
  }, [reloadKey])

  const query = parseResultsQuery(location.hash)
  const years = useMemo(() => collectResultYears(records), [records])
  const filtered = useMemo(() => filterResultRecords(records, query), [records, query.year, query.status, query.type])

  function setQuery(patch) {
    const next = { ...query, ...patch }
    const params = new URLSearchParams()
    if (next.year !== 'all') params.set('year', next.year)
    if (next.status !== 'all') params.set('status', next.status)
    if (next.type !== 'all') params.set('type', next.type)
    const search = params.toString()
    navigate(search ? `/#results?${search}` : '/#results', { replace: true })
  }

  if (!isRunner && !isAdmin) {
    return (
      <section className="empty-state" role="alert">
        <h1>请先登录</h1>
        <p>登录跑者账号后可查看我的成绩。</p>
        <Link className="btn primary" to="/#register">注册跑者账号</Link>
      </section>
    )
  }

  const finishedCount = records.filter((record) => record.status === 'finished').length
  const withTrackCount = records.filter((record) => record.trackKey).length
  const hasFilter = query.year !== 'all' || query.status !== 'all' || query.type !== 'all'
  const hasRacesWithoutResult = myRaces.filter((race) => !records.some((record) => record.raceId === race.raceId))

  return (
    <div className="results-page">
      <div className="crumb">
        <span className="now" aria-current="page">我的成绩</span>
      </div>
      <section className="hero results-hero">
        <div>
          <span className="eyebrow"><IconTrophy size={12} /> RacePro · 我的成绩</span>
          <h1>我的成绩</h1>
          <p>按账号保存的赛事成绩，跨设备可查看与修改。</p>
        </div>
        <div className="stats">
          <div className="stat"><div className="n">{loading ? '—' : records.length}</div><div className="l">成绩总数</div></div>
          <div className="stat"><div className="n">{loading ? '—' : finishedCount}</div><div className="l">完赛场次</div></div>
          <div className="stat"><div className="n">{loading ? '—' : withTrackCount}</div><div className="l">带 GPX 轨迹</div></div>
        </div>
      </section>

      {localMyRacesCount > 0 && (
        <section className="panel migration-banner" role="status" aria-label="本地数据迁移提示">
          <p>检测到当前浏览器有 {localMyRacesCount} 条旧「我的赛事」记录，可前往迁移向导同步。</p>
          <Link className="btn primary" to="/#data-migration">查看并迁移</Link>
        </section>
      )}

      <div className="results-toolbar">
        <label className="results-filter">
          <span className="visually-hidden">按年份筛选</span>
          <select value={query.year} onChange={(event) => setQuery({ year: event.target.value })}>
            <option value="all">全部年份</option>
            {years.map((year) => <option key={year} value={year}>{year}</option>)}
          </select>
        </label>
        <label className="results-filter">
          <span className="visually-hidden">按赛事类型筛选</span>
          <select value={query.type} onChange={(event) => setQuery({ type: event.target.value })}>
            <option value="all">全部类型</option>
            <option value="trail">越野</option>
            <option value="marathon">马拉松</option>
          </select>
        </label>
        <label className="results-filter">
          <span className="visually-hidden">按结果状态筛选</span>
          <select value={query.status} onChange={(event) => setQuery({ status: event.target.value })}>
            {RESULT_STATUS_FILTERS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        {hasFilter && (
          <button type="button" className="btn sm" onClick={() => setQuery({ year: 'all', status: 'all', type: 'all' })}>
            清除筛选
          </button>
        )}
      </div>

      {error ? (
        <section className="empty-list" role="alert">
          <p><IconAlert size={16} /> {error}</p>
          <button type="button" className="btn primary" onClick={() => setReloadKey((value) => value + 1)}>
            <IconRefresh size={14} /> 重新加载
          </button>
        </section>
      ) : loading ? (
        <section className="empty-state" role="status" aria-live="polite">正在加载成绩…</section>
      ) : records.length === 0 ? (
        <section className="empty-list">
          <p>还没有成绩记录。在个人赛事详情页可以为参加过的赛事记录成绩。</p>
          {myRaces.length > 0 ? (
            <Link className="btn primary" to="/#my-races">去我的赛事填写成绩</Link>
          ) : (
            <Link className="btn primary" to="/races">去赛事广场看看</Link>
          )}
        </section>
      ) : filtered.length === 0 ? (
        <section className="empty-list">
          <p>没有符合筛选条件的成绩。</p>
          <button type="button" className="btn primary" onClick={() => setQuery({ year: 'all', status: 'all', type: 'all' })}>清除筛选</button>
        </section>
      ) : (
        <>
          {hasRacesWithoutResult.length > 0 && !hasFilter && (
            <section className="panel results-pending" aria-label="待填写成绩的赛事">
              <h2>待填写成绩的赛事</h2>
              <ul className="results-pending-list" role="list">
                {hasRacesWithoutResult.slice(0, 6).map((race) => (
                  <li key={race.raceId}>
                    <span>{race.name || race.raceId}</span>
                    <Link className="btn sm primary" to={`/#my-race/${encodeURIComponent(race.raceId)}`}>
                      <IconPlus size={13} /> 填写成绩
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <div className="grid results-grid" role="list" aria-label="我的成绩列表">
            {filtered.map((record) => {
              const statusMeta = resultStatusMeta(record.status)
              return (
                <article className="card result-card" key={record.id} role="listitem">
                  <div className="card-top">
                    <span className={`pill ${record.raceType === 'trail' ? 'a' : 'b'}`}>
                      {record.raceType === 'trail' ? <IconMountain size={11} /> : null}
                      {record.raceType === 'trail' ? '越野' : record.raceType === 'marathon' ? '马拉松' : '赛事'}
                    </span>
                    <span className={`pill ${statusMeta.tone}`}>{statusMeta.label}</span>
                  </div>
                  <h3>
                    {record.raceId
                      ? <Link className="card-link" to={`/#my-race/${encodeURIComponent(record.raceId)}`}>{record.raceName || '未命名赛事'}</Link>
                      : <span>{record.raceName || '未命名赛事'}</span>}
                  </h3>
                  <div className="result-meta">
                    <span><IconCalendar size={13} /> {record.eventDate || '日期未填写'}</span>
                    {record.groupName && <span>{record.groupName}</span>}
                    {record.bibNo && <span>号码 {record.bibNo}</span>}
                  </div>
                  <div className="result-metrics">
                    <span><b>{resultTimeText(record)}</b><em>净成绩</em></span>
                    <span><b>{resultDistanceText(record)}</b><em>净距离</em></span>
                    {record.elevationGainM ? <span><b>+{record.elevationGainM} m</b><em>累计爬升</em></span> : null}
                  </div>
                  <div className="card-foot">
                    <span className="result-rank">{formatRank(record.rankOverallNet ?? record.rankOverall) !== '—'
                      ? `总名次 ${formatRank(record.rankOverallNet ?? record.rankOverall)}`
                      : '名次未填写'}</span>
                    {record.raceId && (
                      <Link className="btn sm primary" to={`/#my-race/${encodeURIComponent(record.raceId)}`}>
                        <IconEdit size={13} /> 编辑成绩
                      </Link>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
