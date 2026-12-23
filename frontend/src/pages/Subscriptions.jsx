import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import Dropdown from '../components/Dropdown'
import {
  IconArrowRight, IconBell, IconCalendar, IconCheck, IconMountain, IconPin, IconRoute,
  IconRunner, IconSearch, IconStar,
} from '../components/Icons'
import { statusMap } from '../data/status'
import { Resource } from '../api'

const reminderKeys = ['deadline', 'status', 'draw']

function Toggle({ on, onClick, label }) {
  return (
    <button type="button" className={`toggle${on ? ' on' : ''}`} onClick={onClick} aria-pressed={on}>
      <span className="sw" />{label}
    </button>
  )
}

export default function Subscriptions() {
  return <Resource path="races">{races => <SubscriptionList races={races} />}</Resource>
}

function SubscriptionList({ races }) {
  const getRaceById = id => races.find(r => r.id === id)
  const navigate = useNavigate()
  const { subscriptions: saved, removeSubscription, addSubscription, toggleReminder, isSubscribed } = useApp()
  const subscriptions = saved.filter(s => getRaceById(s.raceId))
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [channel, setChannel] = useState({ site: true, email: true, push: false })
  const [lead, setLead] = useState('截止前 3 天')
  const [sort, setSort] = useState('deadline')

  const items = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return subscriptions
      .map((sub) => ({ ...sub, race: getRaceById(sub.raceId) }))
      .filter((entry) => {
        if (!entry.race) return false
        if (filter !== 'all' && entry.race.status !== filter) return false
        if (keyword && !`${entry.race.name} ${entry.race.location}`.toLowerCase().includes(keyword)) return false
        return true
      })
      .sort((a, b) => {
        if (sort === 'status') return a.race.status.localeCompare(b.race.status)
        const day = (entry) => Number(entry.race.deadlineText.match(/\d+/)?.[0] ?? 9999)
        return day(a) - day(b)
      })
  }, [subscriptions, filter, query, sort])

  const filters = [
    ['all', `全部 ${subscriptions.length}`],
    ['open', `报名中 ${subscriptions.filter((s) => getRaceById(s.raceId)?.status === 'open').length}`],
    ['soon', `即将开放 ${subscriptions.filter((s) => getRaceById(s.raceId)?.status === 'soon').length}`],
    ['closed', `已截止 ${subscriptions.filter((s) => ['closed', 'full'].includes(getRaceById(s.raceId)?.status)).length}`],
  ]

  const recommended = races.filter(r => !isSubscribed(r.id)).slice(0, 3)
  const stats = { subscriptions: [[subscriptions.length, '本次会话订阅', '']] }

  return (
    <>
      <section className="hero">
        <div>
          <span className="eyebrow"><IconStar size={12} /> 本次会话</span>
          <h1>我的订阅</h1>
          <p>仅在当前浏览器会话中保存，暂不发送提醒。</p>
        </div>
        <div className="stats">
          {stats.subscriptions.map(([n, label, tone]) => (
            <div className={`stat ${tone}`} key={label}>
              <div className="n">{n}</div>
              <div className="l">{label}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="filters">
        <span className="filter-label">状态</span>
        <div className="seg">
          {filters.map(([value, label]) => (
            <button key={value} className={filter === value ? 'on' : ''} onClick={() => setFilter(value)}>{label}</button>
          ))}
        </div>
        <div className="fdiv" />
        <div className="search">
          <IconSearch size={14} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索已订阅的赛事…" aria-label="搜索已订阅赛事" />
        </div>
        <Dropdown value={sort} onChange={setSort} ariaLabel="排序方式" align="right"
          options={[{ value: 'deadline', label: '按截止时间' }, { value: 'status', label: '按状态' }]} />
      </section>

      <div className="cols cols-with-aside">
        <section>
          <div className="list-head">
            <h2><span className="bar" />订阅列表 <span className="count">· 共 {items.length} 场</span></h2>
            <span className="link" onClick={() => setFilter('all')}>批量管理</span>
          </div>

          {items.length > 0 ? items.map(({ race, subscribedAt, reminders, reminderLabels }) => {
            const status = statusMap[race.status] || statusMap.closed
            const isTrail = race.type === 'trail'
            return (
              <article className="sub" key={race.id}>
                <div className="sub-top" onClick={() => navigate(`/races/${race.id}`)} role="link" tabIndex={0}
                  onKeyDown={(e) => { if (e.key === 'Enter') navigate(`/races/${race.id}`) }}>
                  <div className={`thumb${isTrail ? '' : ' m'}`}>
                    {isTrail ? <IconMountain size={22} /> : <IconRunner size={22} />}
                  </div>
                  <div className="info">
                    <div className="h">
                      <h3>{race.name}</h3>
                      <span className={`badge ${isTrail ? 'trail' : 'marathon'}`}>{isTrail ? '越野' : '马拉松'}</span>
                      <span className={`status ${status.cls}`}>
                        {race.status === 'open' && <span className="pulse" />}{status.label}
                      </span>
                    </div>
                    <div className="meta">
                      <span><IconCalendar size={12} />{race.date}</span>
                      <span><IconPin size={12} />{race.location}</span>
                      <span><IconRoute size={12} />{race.distanceShort}</span>
                    </div>
                  </div>
                  <div className="sub-right">
                    <div className="dd">{race.status === 'soon' ? '预计开放 ' : '报名截止 '}<b>{race.deadlineText}</b></div>
                    <div className="subtime">订阅于 {subscribedAt}</div>
                  </div>
                </div>
                <div className="reminders">
                  <span className="lbl"><IconBell size={12} />提醒设置</span>
                  {reminderKeys.map((key, index) => (
                    <Toggle key={key} label={reminderLabels?.[index] || '提醒'}
                      on={Boolean(reminders?.[key])} onClick={() => toggleReminder(race.id, key)} />
                  ))}
                  <div className="acts">
                    <button className="btn" onClick={() => navigate(`/races/${race.id}`)}>查看详情</button>
                    <button className="btn danger" onClick={() => removeSubscription(race.id)}>取消订阅</button>
                  </div>
                </div>
              </article>
            )
          }) : (
            <div className="empty-list">
              <p>暂无符合条件的订阅赛事。</p>
              <button className="btn primary" onClick={() => { setFilter('all'); setQuery('') }}>查看全部订阅</button>
            </div>
          )}
        </section>

        <aside>
          <div className="panel">
            <h3><IconBell size={15} />即将到来的提醒</h3>
            <p>暂无提醒</p>
          </div>
          <div className="panel">
            <h3><IconBell size={15} />提醒方式</h3>
            <div className="setting"><span>站内通知</span><Toggle on={channel.site} onClick={() => setChannel((c) => ({ ...c, site: !c.site }))} /></div>
            <div className="setting"><span>邮件提醒</span><Toggle on={channel.email} onClick={() => setChannel((c) => ({ ...c, email: !c.email }))} /></div>
            <div className="setting"><span>App 推送</span><Toggle on={channel.push} onClick={() => setChannel((c) => ({ ...c, push: !c.push }))} /></div>
            <div className="setting">
              <span>提前提醒</span>
              <Dropdown value={lead} onChange={setLead} ariaLabel="提前提醒时间" align="right"
                options={['截止前 3 天', '截止前 7 天', '仅当天']} />
            </div>
            <div className="setting-note">提醒设置对所有订阅赛事生效。</div>
          </div>
          <div className="panel">
            <h3><IconStar size={15} />推荐订阅</h3>
            {recommended.map((race) => (
              <div className="rec" key={race.id}>
                <div>
                  <div className="t">{race.name}</div>
                  <div className="s">{race.deadlineText} · {race.distanceShort}</div>
                </div>
                <button onClick={() => addSubscription(race.id)} disabled={isSubscribed(race.id)}>
                  {isSubscribed(race.id) ? <><IconCheck size={12} /> 已订阅</> : '+ 订阅'}
                </button>
              </div>
            ))}
          </div>
          <div className="tip">
            <div className="row"><IconStar size={16} />订阅小贴士</div>
            为每场赛事单独设置提醒类型，只接收你关心的节点，避免信息过载。
          </div>
        </aside>
      </div>
    </>
  )
}
