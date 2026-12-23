import { useState } from 'react'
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
  const { setMyRaceResult } = useApp()
  const [draft, setDraft] = useState(() => ({
    group: item.result?.group || '',
    time: item.result?.time || '',
    rank: item.result?.rank || '',
    notes: item.result?.notes || '',
  }))
  const [message, setMessage] = useState('')
  const groups = Array.isArray(item.selectedGroups) ? item.selectedGroups : []
  const hasResult = Object.values(item.result || {}).some((value) => typeof value === 'string' && value.trim())
  const setField = (field, value) => {
    setDraft((previous) => ({ ...previous, [field]: value }))
    setMessage('')
  }
  const save = (event) => {
    event.preventDefault()
    const result = Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, value.trim()]))
    setMessage(setMyRaceResult(item.raceId, result) ? '成绩已保存在当前浏览器。' : '保存失败，请检查浏览器存储是否可用。')
  }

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
      <section className="panel personal-panel">
        <h2>我的成绩</h2>
        {!hasResult && <p>尚未填写成绩，可在下方记录。</p>}
        <p>成绩保存在当前浏览器；同一浏览器的登录用户可访问，不会自动同步到其他设备。</p>
        <form className="personal-result-form" onSubmit={save}>
          <label>参赛组别（可选）
            <select value={draft.group} onChange={(event) => setField('group', event.target.value)}>
              <option value="">未指定</option>
              {[...new Set([...groups, ...(draft.group ? [draft.group] : [])])].map((group) => <option key={group} value={group}>{group}</option>)}
            </select>
          </label>
          <label>完赛时间（可选）<input value={draft.time} onChange={(event) => setField('time', event.target.value)} placeholder="例如 04:30:00" maxLength={80} /></label>
          <label>排名（可选）<input value={draft.rank} onChange={(event) => setField('rank', event.target.value)} placeholder="例如 总排名 120" maxLength={100} /></label>
          <label className="personal-result-notes">备注（可选）<textarea value={draft.notes} onChange={(event) => setField('notes', event.target.value)} rows={3} maxLength={1000} /></label>
          <div className="personal-result-actions"><button type="submit" className="btn primary">保存成绩</button><span role="status">{message}</span></div>
        </form>
      </section>
    </>
  )
}
