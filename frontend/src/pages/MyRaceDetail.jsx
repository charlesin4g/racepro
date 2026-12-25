import { Link } from 'react-router-dom'
import { useApp } from '../context/AppContext'

export default function MyRaceDetail({ raceId }) {
  const { myRaces } = useApp()
  const item = myRaces.find((race) => race.raceId === raceId)
  if (!item) return (
    <section className="empty-state">
      <h1>未找到这场个人赛事</h1>
      <p>这场赛事不在当前浏览器的「我的赛事」中。</p>
      <Link className="btn primary" to="/#my-races">返回我的赛事</Link>{' '}
      <Link className="btn" to={`/races/${encodeURIComponent(raceId)}`}>查看公共赛事详情</Link>
    </section>
  )
  return <PersonalRace item={item} key={raceId} />
}

function PersonalRace({ item }) {
  const groups = Array.isArray(item.selectedGroups) ? item.selectedGroups : []
  return (
    <>
      <div className="crumb"><Link to="/#my-races">我的赛事</Link><span>/</span><span className="now">个人赛事详情</span></div>
      <section className="hero-card personal-race-hero">
        <span className="eyebrow">我的赛事 · 个人记录</span>
        <h1>{item.name || '赛事详情暂不可用'}</h1>
        <p>{[item.date, item.location].filter(Boolean).join(' · ') || '赛事日期和地点待公布'}</p>
        <div className="personal-race-links">
          <Link className="btn ghost" to="/#my-races">返回我的赛事</Link>
          <Link className="btn ghost" to={`/races/${encodeURIComponent(item.raceId)}`}>查看公共赛事详情</Link>
        </div>
      </section>
      <section className="panel personal-panel">
        <h2>我参加的组别</h2>
        {groups.length ? <div className="personal-group-list">{groups.map((group) => <span className="pill b" key={group}>{group}</span>)}</div> : <p>尚未选择实际参加的组别。</p>}
        <Link className="panel-link" to={`/races/${encodeURIComponent(item.raceId)}#participation-groups`}>选择或修改参赛组别 →</Link>
      </section>
    </>
  )
}
