import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { cardLocation as locationText } from '../data/raceLocation'
import { IconArrowRight, IconCalendar, IconMountain } from '../components/Icons'
import { DEFAULT_RANGE, rangeEndDate, todayString, useCalendarRaces, useOpenRaces, useRaceFeed } from '../hooks/useRaceFeed'

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const MS_PER_DAY = 86400000

function dayStart(value) {
  const [y, m, d] = String(value || '').split('-').map(Number)
  return y && m && d ? Date.UTC(y, m - 1, d) : NaN
}

function addDays(ts, days) {
  return new Date(ts + days * MS_PER_DAY).toISOString().slice(0, 10)
}

function dateLabel(date) {
  const ts = dayStart(date)
  if (Number.isNaN(ts)) return '—'
  const d = new Date(ts)
  return `${d.getUTCMonth() + 1} 月 ${d.getUTCDate()} 日 · ${WEEKDAYS[d.getUTCDay()]}`
}

function deadlineDay(race) {
  return String(race.deadline || '').match(/\d{4}-\d{2}-\d{2}/)?.[0] || ''
}

function countBy(races, key) {
  return Object.entries(races.reduce((acc, race) => {
    const value = race[key]
    if (value) acc[value] = (acc[value] || 0) + 1
    return acc
  }, {})).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
}

export default function RaceOverview() {
  const today = todayString()
  const [summary, setSummary] = useState(null)
  const [openLimit, setOpenLimit] = useState(6)
  const [calendarVisible, setCalendarVisible] = useState(30)
  const [range, setRange] = useState(DEFAULT_RANGE)
  const feed = useRaceFeed(setSummary)
  const openFeed = useOpenRaces()
  const calendarEnd = rangeEndDate(today, range)
  const calendarFeed = useCalendarRaces(range, today, calendarEnd || '')
  const races = feed.races
  const todayTs = dayStart(today)
  const end30 = addDays(todayTs, 29)
  const dow = new Date(todayTs).getUTCDay()
  const weekendStart = addDays(todayTs, dow === 0 ? -1 : 6 - dow)
  const endWeek = addDays(todayTs, dow === 0 ? 0 : 7 - dow)
  const weekendLabel = `${weekendStart.slice(5).replace('-', '.')} – ${endWeek.slice(5).replace('-', '.')} · 周六与周日`

  // 全部收录赛事的全局统计口径来自 summary，避免首屏 100 条截断。
  const future30 = summary?.dates?.filter((date) => date >= today && date <= end30) || []
  const thisWeekend = summary?.dates?.filter((date) => date >= weekendStart && date <= endWeek) || []
  // 后端 openNow=1 已按上海时区精确截止时间升序过滤并排序，且排除 hidden / 空截止 / 未到报名开始时间。
  const openRaces = openFeed.races
  const focusRaces = summary?.focusRaces || races
    .filter((r) => r.date && r.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 3)
  const months = useMemo(() => {
    if (!summary?.months?.length) return []
    const counts = Object.fromEntries(summary.months)
    const start = summary.months[0][0]
    const end = summary.months.at(-1)[0]
    const [year, month] = start.split('-').map(Number)
    const result = []
    for (let d = new Date(Date.UTC(year, month - 1, 1)); d.toISOString().slice(0, 7) <= end && result.length < 1200; d.setUTCMonth(d.getUTCMonth() + 1)) {
      const key = d.toISOString().slice(0, 7)
      result.push([key, counts[key] || 0])
    }
    return result
  }, [summary])
  const regions = (summary?.regions || []).slice(0, 8)
  const maxMonth = Math.max(1, ...months.map(([, n]) => n))
  const maxRegion = Math.max(1, ...regions.map(([, n]) => n))

  const kpis = [
    {
      idx: '01',
      label: '未来 30 天开赛',
      num: summary ? future30.length : '—',
      sub: `${today.replaceAll('-', '.')} – ${end30.replaceAll('-', '.')} · 全部收录赛事`,
      tone: '',
    },
    {
      idx: '02',
      label: '本周末开赛',
      num: summary ? thisWeekend.length : '—',
      sub: `${weekendLabel} · 全部收录赛事`,
      tone: 'amber',
    },
    {
      idx: '03',
      label: '正在报名',
      num: summary ? summary.open : feed.loading ? '—' : '—',
      sub: summary?.upcoming?.length
        ? `最近截止：${summary.upcoming[0].title}`
        : '全局报名中赛事数',
      tone: 'rust',
    },
    {
      idx: '04',
      label: '赛事总收录',
      num: summary ? summary.total : feed.loading ? '—' : '—',
      sub: `今日新增 ${summary ? summary.today : '—'} 场 · 来源 RacePro 数据`,
      tone: 'slate',
    },
  ]

  const openVisible = openRaces.slice(0, openLimit)
  const insights = [
    <>已加载赛事 <b>{races.length} 场</b>{summary && <> / 全局收录 <b>{summary.total} 场</b></>}</>,
    <>未来 30 天开赛 <b>{future30.length} 场</b></>,
    <>本周末开赛 <b>{thisWeekend.length} 场</b></>,
    regions.length ? <>最热地区 <b>{regions[0][0]} · {regions[0][1]} 场</b></> : null,
  ].filter(Boolean)

  const calendarRanges = [
    ['7', '未来 7 天'],
    ['30', '未来 30 天'],
    ['90', '未来 90 天'],
    ['all', '全部已加载'],
  ]
  const calendarRaces = range === 'all'
    ? races
        .filter((r) => r.date && r.date >= today)
        .sort((a, b) => a.date.localeCompare(b.date))
    : calendarFeed.races
  const calendarHasMore = calendarVisible < calendarRaces.length
    || (range === 'all' ? feed.hasMore : calendarFeed.hasMore)
  const loadCalendarMore = () => {
    setCalendarVisible((n) => n + 30)
    if (calendarVisible + 30 > calendarRaces.length) {
      if (range === 'all') feed.loadMore()
      else calendarFeed.loadMore()
    }
  }
  const calendarRows = calendarRaces.slice(0, calendarVisible)
  const calendarCount = range === 'all' || calendarFeed.total == null
    ? calendarRaces.length
    : calendarFeed.total
  const calendarError = range === 'all' ? feed.error : calendarFeed.error
  const calendarLoading = range === 'all' ? feed.loading : calendarFeed.loading
  const calendarRetry = range === 'all' ? feed.retry : calendarFeed.retry

  const scrollToSection = (id) => {
    const reduceMotion = typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    document.getElementById(id)?.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: 'start',
    })
  }

  return (
    <div className="ov-page">
      <section className="ov-hero" aria-labelledby="ov-hero-title">
        <div className="ov-hero-inner">
          <div className="ov-topline">
            <span className="ov-topline-brand">
              <IconMountain size={18} /> 赛事总览
            </span>
            <nav className="ov-anchor-links" aria-label="总览章节">
              {[
                ['ov-charts', '分布'],
                ['ov-focus', '焦点赛事'],
                ['ov-open', '正在报名'],
                ['ov-calendar', '赛历入口'],
              ].map(([id, label]) => (
                <button key={id} type="button" onClick={() => scrollToSection(id)}>{label}</button>
              ))}
            </nav>
          </div>
          <div className="ov-hero-content">
            <div className="ov-hero-copy">
              <p className="ov-eyebrow">RACEPRO · RACE OVERVIEW</p>
              <h1 id="ov-hero-title">山野赛历<br /><span className="ov-hero-accent">一屏总览</span></h1>
              <p className="ov-lead">
                基于 RacePro 实时赛事数据，快速把握未来 30 天开赛节奏、报名窗口与地区分布。
                {summary ? ` 当前共收录 ${summary.total} 场赛事，其中 ${summary.open} 场报名中。` : feed.error ? ' 赛事数据暂不可用。' : <span role="status" aria-live="polite"> 正在同步赛事数据…</span>}
              </p>
            </div>
            <div className="ov-stamp">
              <span>数据日期</span>
              <strong>{today.replaceAll('-', '.')}</strong>
              <span>来源 · RacePro 真实数据</span>
            </div>
          </div>
          <div className="ov-hero-actions">
            <Link className="btn primary ov-hero-btn" to="/races">
              进入赛事广场 <IconArrowRight size={15} />
            </Link>
            <button type="button" className="btn ov-hero-btn" onClick={() => scrollToSection('ov-open')}>查看报名中赛事</button>
          </div>
        </div>
      </section>

      <section className="ov-kpis" aria-label="关键数字">
        {kpis.map(({ idx, label, num, sub, tone }) => (
          <article className={`ov-kpi ${tone}`} key={idx}>
            <div className="ov-kpi-idx" aria-hidden="true">{idx}</div>
            <div className="ov-kpi-label">{label}</div>
            <div className="ov-kpi-num">{num}<small>场</small></div>
            <div className="ov-kpi-sub">{sub}</div>
          </article>
        ))}
      </section>

      <div className="ov-insights" aria-label="数据洞察">
        {insights.map((item, i) => <span className="ov-insight" key={i}>{item}</span>)}
      </div>

      {feed.error && (
        <section className="ov-error" role="alert">
          <p>{races.length
            ? '赛事加载失败，请重试。'
            : (feed.error.message || '赛事数据暂不可用，请稍后重试。')}</p>
          <button type="button" className="btn primary" onClick={feed.retry}>
            {races.length ? '重试' : '重新加载'}
          </button>
        </section>
      )}

      <section id="ov-charts" className="ov-section" aria-labelledby="ov-charts-title">
        <div className="ov-sec-head">
          <h2 id="ov-charts-title"><span className="ov-idx" aria-hidden="true">01</span>{' '}数据分布</h2>
          <p role="status" aria-live="polite">{summary ? `基于全部 ${summary.total} 场已收录赛事` : feed.error ? '全局统计暂不可用' : '正在加载全局统计…'}</p>
        </div>
        <div className="ov-grid2">
          <article className="ov-card">
            <div className="ov-card-head">
              <h3>按比赛月份</h3>
              <p>全部收录赛事，按比赛月份 · 单位：场</p>
            </div>
            {months.length ? (
              <div className="ov-month-chart" tabIndex={0} aria-label="月份分布，可横向滚动查看全部月份">
                <div className="ov-month-bars" style={{ minWidth: `${months.length * 72}px` }} role="img" aria-label={`全部赛事按月份统计：${months.map(([month, count]) => `${month}：${count} 场`).join('，')}`}>
                  {months.map(([month, count]) => (
                    <div className="ov-m" key={month} title={`${month}：${count} 场`}>
                      <span className="ov-m-val">{count}</span>
                      <span className="ov-m-bar" style={{ height: `${count ? Math.max(6, (count / maxMonth) * 100) : 0}%` }} />
                    </div>
                  ))}
                </div>
                <div className="ov-month-labels" style={{ minWidth: `${months.length * 72}px` }}>
                  {months.map(([month]) => <span key={month}>{month}</span>)}
                </div>
              </div>
            ) : (
              <p className="ov-empty" role="status" aria-live="polite">{feed.loading ? '正在加载赛事…' : '暂无比赛日期数据'}</p>
            )}
            <p className="ov-note">根据全部收录赛事的比赛日期统计；可横向滚动查看月份。{summary?.months?.length && months.at(-1)?.[0] !== summary.months.at(-1)[0] ? ' 日期跨度过长，仅显示前 1200 个月。' : ''}</p>
            {months.length > 0 && <details><summary>查看月份数据表</summary><table><thead><tr><th scope="col">月份</th><th scope="col">赛事场数</th></tr></thead><tbody>{months.map(([month, count]) => <tr key={month}><th scope="row">{month}</th><td>{count}</td></tr>)}</tbody></table></details>}
          </article>
          <article className="ov-card">
            <div className="ov-card-head">
              <h3>地区分布 TOP 8</h3>
              <p>按全部收录赛事举办地区统计 · 单位：场</p>
            </div>
            {regions.length ? (
              <div className="ov-prows">
                {regions.map(([name, count], i) => (
                  <div className="ov-prow" key={name}>
                    <span className="ov-prow-name">{name}</span>
                    <span className="ov-prow-track">
                      <span className={`ov-prow-fill${i === 0 ? ' first' : ''}`} style={{ width: `${Math.max(4, (count / maxRegion) * 100)}%` }} />
                    </span>
                    <span className="ov-prow-n">{count}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="ov-empty" role="status" aria-live="polite">{feed.loading ? '正在加载赛事…' : '暂无地区数据'}</p>
            )}
            <div className="ov-pfoot"><span>共收录 {summary?.total ?? '—'} 场</span><span>前 8 地区合计 {summary ? regions.reduce((n, [, c]) => n + c, 0) : '—'} 场</span></div>
          </article>
        </div>
      </section>

      <section id="ov-focus" className="ov-section" aria-labelledby="ov-focus-title">
        <div className="ov-sec-head">
          <h2 id="ov-focus-title"><span className="ov-idx" aria-hidden="true">02</span>{' '}近期焦点赛事</h2>
          <p>按全部收录赛事的比赛日期排序，点击进入详情</p>
        </div>
        {focusRaces.length ? (
          <div className="ov-focus-grid">
            {focusRaces.map((race, index) => (
              <Link
                className={`ov-fcard${index === 0 ? ' is-next' : ''}`}
                key={race.id}
                to={`/races/${encodeURIComponent(race.id)}`}
              >
                <div className="ov-fcard-top">
                  <time className="ov-fcard-date">{race.date.slice(5).replace('-', '/')}<small>{dateLabel(race.date).split('·')[1]?.trim()}</small></time>
                  <span className="ov-fcard-chip">{index === 0 ? '最近开赛' : race.type === 'trail' ? '越野' : '马拉松'}</span>
                </div>
                <h3>{race.name}</h3>
                <div className="ov-fcard-meta">
                  <span>{locationText(race)}</span>
                  <span className="ov-go">查看详情 →</span>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <p className="ov-empty" role="status" aria-live="polite">{feed.error ? '赛事数据暂不可用' : feed.loading ? '正在加载赛事…' : '已加载赛事中暂无近期比赛'}</p>
        )}
      </section>

      <section id="ov-open" className="ov-section" aria-labelledby="ov-open-title">
        <div className="ov-sec-head">
          <h2 id="ov-open-title"><span className="ov-idx" aria-hidden="true">03</span>{' '}正在报名</h2>
          <p>展示最多 6 场，按报名截止时间排序，请以主办方公告为准</p>
        </div>
        {openVisible.length ? (
          <div className="ov-reg-grid">
            {openVisible.map((race) => {
              const dl = deadlineDay(race)
              const urgent = dl && dl >= today && dl <= end30
              return (
                <article className={`ov-rcard${urgent ? ' is-urgent' : ''}`} key={race.id}>
                  <div className="ov-rcard-top">
                    <span className="ov-rcard-date">{race.date || '日期待公布'}</span>
                    <span className="ov-rcard-badge">{urgent ? '即将截止' : '报名中'}</span>
                  </div>
                  <h3>{race.name}</h3>
                  <p className="ov-rcard-loc">{locationText(race)}{race.distanceShort ? ` · ${race.distanceShort}` : ''}</p>
                  <div className="ov-rcard-foot">
                    <span className="ov-rcard-dl">截止：{race.deadline || '待公布'}</span>
                    <span className="ov-rcard-links">
                      <Link className="ov-link-main" to={`/races/${encodeURIComponent(race.id)}`}>赛事详情</Link>
                      {race.form?.officialUrl && /^https?:\/\//i.test(race.form.officialUrl) && (
                        <a className="ov-link-sub" href={race.form.officialUrl} target="_blank" rel="noopener noreferrer">官方报名 ↗</a>
                      )}
                    </span>
                  </div>
                </article>
              )
            })}
          </div>
        ) : (
          <p className="ov-empty" role="status" aria-live="polite">{openFeed.error ? '赛事数据暂不可用' : openFeed.loading ? '正在加载赛事…' : '暂无正在报名的赛事'}</p>
        )}
        {openFeed.error && (
          <div className="ov-error" role="alert">
            <p>正在报名赛事加载失败，请重试。</p>
            <button type="button" className="btn" onClick={openFeed.retry}>重试</button>
          </div>
        )}
        {!openFeed.error && (openVisible.length < openRaces.length || openFeed.hasMore) && (
          <button
            type="button"
            className="ov-btn-more"
            disabled={openFeed.loading}
            aria-busy={openFeed.loading}
            onClick={() => {
              setOpenLimit((n) => n + 6)
              if (openLimit + 6 > openRaces.length) openFeed.loadMore()
            }}
          >
            {openFeed.loading ? '正在加载更多报名中赛事…' : `显示更多报名中赛事（剩余 ${openFeed.total != null
              ? Math.max(0, openFeed.total - openVisible.length)
              : Math.max(0, openRaces.length - openLimit)} 场）`}
          </button>
        )}
        <Link className="ov-btn-more" to="/races">前往赛事广场查看全部赛事 →</Link>
      </section>

      <section id="ov-calendar" className="ov-section" aria-labelledby="ov-calendar-title">
        <div className="ov-sec-head">
          <h2 id="ov-calendar-title"><span className="ov-idx" aria-hidden="true">04</span>{' '}赛历入口</h2>
          <p>仅显示已加载赛事；前往赛事广场使用完整筛选、搜索与排序</p>
        </div>
        <div className="ov-filters">
          <div className="ov-chips" role="group" aria-label="时间范围">
            {calendarRanges.map(([value, label]) => (
              <button
                type="button"
                key={value}
                className={`ov-chip${range === value ? ' is-active' : ''}`}
                aria-pressed={range === value}
                onClick={() => setRange(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="ov-counter">共 <b>{calendarCount}</b> 场</span>
          <Link className="ov-link-main" to="/races">打开赛事广场 →</Link>
        </div>
        <div className="ov-table-wrap">
          <table>
            <thead>
              <tr><th>比赛日期</th><th>赛事名称</th><th>地点</th><th>状态</th></tr>
            </thead>
            <tbody>
              {calendarRows.length ? calendarRows.map((race) => (
                <tr key={race.id}>
                  <td><span className="ov-datecell"><strong>{race.date.slice(5).replace('-', '/')}</strong><span className="ov-wk">{dateLabel(race.date).split('·')[1]?.trim()}</span></span></td>
                  <td><Link className="ov-ev" to={`/races/${encodeURIComponent(race.id)}`}>{race.name}</Link></td>
                  <td><span className="ov-loc">{locationText(race)}</span></td>
                  <td><span className={`ov-pill ov-pill--${race.status === 'open' ? 'open' : race.status === 'soon' ? 'soon' : 'ended'}`}>{race.status === 'open' ? '报名中' : race.status === 'soon' ? '即将开放' : race.status === 'full' ? '名额已满' : race.status === 'closed' ? '已截止' : '状态待确认'}</span>{race.status !== 'open' && race.groups?.some((g) => g.status === '报名中' || g.status === 'open') && <span> · 有组别报名中</span>}</td>
                </tr>
              )) : (
                <tr><td colSpan={4}><p className="ov-empty" role="status" aria-live="polite">{calendarError ? '赛事数据暂不可用' : calendarLoading ? '正在加载赛事…' : '该时间范围内暂无赛事'}</p></td></tr>
              )}
            </tbody>
          </table>
        </div>
        {calendarError && (
          <div className="ov-error" role="alert">
            <p>赛历加载失败，请重试。</p>
            <button type="button" className="btn" onClick={calendarRetry}>重试</button>
          </div>
        )}
        <p className="ov-hint"><span><IconCalendar size={12} /> 展示当前筛选的前 {calendarRows.length} 条；更多赛事与筛选请使用赛事广场。</span>{calendarHasMore && !calendarError && <button type="button" className="ov-link-main" disabled={calendarLoading} aria-busy={calendarLoading} onClick={loadCalendarMore}>{calendarLoading ? '加载中…' : '加载下一页'}</button>}</p>
      </section>
    </div>
  )
}
