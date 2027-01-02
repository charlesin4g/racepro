import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { IconCalendar, IconCheck, IconClock, IconMountain, IconPin, IconUsers, IconShare, IconRuler, IconTrendingUp, IconWallet, IconPlayCircle, IconHourglass, IconClipboardList, IconPlus, IconRefresh } from '../components/Icons'
import { Resource, Official } from '../api'
import { groupDistance, badgeItraPoints, requirementText } from './race-detail-utils.mjs'
import RecommendationRating from '../components/RecommendationRating'
import ConfirmDialog from '../components/ConfirmDialog'
import { RaceResultStats, RaceReviews } from '../components/RaceResultStats'
import IcsExportDialog from '../components/IcsExportDialog'
import RaceCompareBar from '../components/RaceCompareBar'
import RaceCompareDialog from '../components/RaceCompareDialog'
import RaceRefreshDialog from '../components/RaceRefreshDialog'
import useRaceRefresh from '../hooks/useRaceRefresh.js'
import { TrailGroupBars, TrailRaceMetrics } from '../components/TrailMetrics'
import CapabilityFitPanel from '../components/CapabilityFitPanel'
import { useApp } from '../context/AppContext'
import { toggleCompareRace, removeCompareRace, clearCompare, refreshCompareRace } from '../data/compareStore.js'
import { useCompareEntries } from '../hooks/useCompare.js'
import { useFitResults } from '../hooks/useFitResults.js'
import { compareLimitMessage } from '../data/raceCompare.js'

// 数值缺少单位时补上，已有字母或中文单位的原样保留
const withUnit = (value, unit) => {
  const text = String(value ?? '').trim()
  if (!text) return ''
  return /[^\d.\s]/.test(text) ? text : `${text} ${unit}`
}
const overviewLines = (text) => String(text || '')
  .replace(/([。；;])\s*/g, '$1\n')
  .split('\n')
  .map(line => line.trim().replace(/^[·•]\s*/, '').replace(/[；;]$/, '').trim())
  .filter(Boolean)
const formatStartTime = (value, raceDate) => {
  const text = String(value || '').trim()
  if (!text) return ''
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:T|\s)?(\d{2}):(\d{2})/)
  if (!match) {
    const time = text.match(/^(\d{1,2}):(\d{2})$/)
    if (time && /^\d{4}-\d{2}-\d{2}$/.test(raceDate || ''))
      return `${raceDate} ${time[1].padStart(2, '0')}:${time[2]}`
    return text
  }
  const [, year, month, day, hour, minute] = match
  const weekdays = ['日', '一', '二', '三', '四', '五', '六']
  const weekday = new Date(Date.UTC(+year, +month - 1, +day)).getUTCDay()
  return `${year}年${+month}月${+day}日（星期${weekdays[weekday]}） ${hour}:${minute}`
}
const formatCutoff = (value) => {
  const text = String(value || '').trim()
  if (!text) return ''
  const match = text.match(/^(\d+(?:\.\d+)?)\s*小时$/)
  return match ? `${match[1]}小时` : text
}
const displayedFee = (group) => {
  const now = new Date()
  const today = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')
  return group.earlyBirdFee && /^\d{4}-\d{2}-\d{2}$/.test(group.earlyBirdUntil || '') && today <= group.earlyBirdUntil
    ? group.earlyBirdFee : group.fee
}
const pendingValue = (value) => value ? '' : '待公布'
const safeRequirementText = (group) =>
  requirementText(group).split(' · ').map((value) => String(value).includes('\uFFFD') ? '部分组别信息暂时无法显示' : value).join(' · ')


// 组别状态是中文短句，映射到卡片标签的配色
const groupStatusCls = (text) => {
  const s = String(text || '')
  if (/满/.test(s)) return 'full'
  if (/即将截止|即将结束|即将关闭/.test(s)) return 'soon'
  if (/截止|结束|关闭/.test(s)) return 'closed'
  if (/开放|预告|未开始/.test(s)) return 'soon'
  if (/报名中|进行中|开启/.test(s)) return 'open'
  return 'closed'
}

export default function RaceDetail() {
  const { id } = useParams()
  return (
    <Resource path={'races/' + encodeURIComponent(id)}>
      {(race) => <Detail race={race} />}
    </Resource>
  )
}
function Detail({ race: loadedRace }) {
  // 覆盖成功后用返回的赛事替换展示，页面「数据更新于」与各字段随之更新。
  const [raceOverride, setRaceOverride] = useState(null)
  const race = raceOverride && raceOverride.id === loadedRace.id ? raceOverride : loadedRace
  const [shareStatus, setShareStatus] = useState({ state: 'idle', message: '' })
  const [joinBusy, setJoinBusy] = useState(false)
  const [joinError, setJoinError] = useState('')
  const [groupError, setGroupError] = useState('')
  const [groupRetry, setGroupRetry] = useState(null)
  const [removeConfirmOpen, setRemoveConfirmOpen] = useState(false)
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [compareOpen, setCompareOpen] = useState(false)
  const [compareMessage, setCompareMessage] = useState('')
  const shareTimerRef = useRef(null)
  const shareInputRef = useRef(null)
  const { myRaces, isMyRace, toggleMyRace, setMyRaceGroups, isLoggedIn, openLogin, session, profile } = useApp()
  const isAdmin = session?.role === 'admin'
  const refresh = useRaceRefresh({
    race,
    enabled: isAdmin,
    onRaceUpdated: (updated) => {
      if (updated && updated.id === race.id) setRaceOverride(updated)
    },
  })
  const compareEntries = useCompareEntries()
  const inCompare = compareEntries.some((entry) => entry.raceId === race.id)
  const fitResults = useFitResults(isLoggedIn)
  const joined = isMyRace(race.id)
  const selectedGroups = myRaces.find((item) => item.raceId === race.id)?.selectedGroups || []

  // 详情数据加载后刷新对比条中的同赛事数据，保证对比弹层与详情一致。
  useEffect(() => {
    refreshCompareRace(race)
  }, [race])

  function handleCompareToggle() {
    setCompareMessage('')
    const result = toggleCompareRace(race, { selectedGroups })
    if (result?.ok === false) setCompareMessage(result.message || compareLimitMessage())
  }

  // 已加入时先二次确认（说明成绩/照片/训练不会删除）；未登录时点击引导登录。
  function handleMyRaceButton() {
    if (joined) {
      if (joinBusy) return
      setJoinError('')
      setRemoveConfirmOpen(true)
      return
    }
    handleToggleMyRace()
  }

  function confirmRemoveMyRace() {
    setRemoveConfirmOpen(false)
    handleToggleMyRace()
  }

  async function handleToggleMyRace() {
    if (!isLoggedIn) {
      openLogin()
      return
    }
    if (joinBusy) return
    setJoinBusy(true)
    setJoinError('')
    try {
      const result = await toggleMyRace(race)
      if (result?.ok === false) {
        setJoinError(result.error || (joined ? '移除我的赛事失败，请稍后重试。' : '加入我的赛事失败，请稍后重试。'))
      }
    } catch (error) {
      setJoinError(error?.message || '保存失败，未同步，请稍后重试。')
    } finally {
      setJoinBusy(false)
    }
  }

  async function saveGroups(nextGroups) {
    setGroupError('')
    setGroupRetry(null)
    try {
      const result = await setMyRaceGroups(race.id, nextGroups)
      if (result?.ok === false) {
        setGroupError(result.error || '组别保存失败，请稍后重试。')
        setGroupRetry(nextGroups)
      }
    } catch (error) {
      setGroupError(error?.message || '组别保存失败，请稍后重试。')
      setGroupRetry(nextGroups)
    }
  }

  function handleGroupToggle(name, checked) {
    const nextGroups = checked
      ? [...selectedGroups, name]
      : selectedGroups.filter((group) => group !== name)
    saveGroups(nextGroups)
  }

  function retryGroups() {
    if (!groupRetry) return
    saveGroups(groupRetry)
  }

  useEffect(() => {
    if (race.name) document.title = `${race.name} · RacePro`
  }, [race.name])
  useEffect(() => () => window.clearTimeout(shareTimerRef.current), [])
  const groupNames = [...new Set((race.groups || []).map((group) => group.name?.trim()).filter(Boolean))]
  const descriptionDamaged = String(race.description || '').includes('\uFFFD')
  const overview = descriptionDamaged ? [] : overviewLines(race.description)
  const eventText = [race.name, ...(race.groups || []).map((group) => group.name)].join(' ')
  const specialLabels = [
    { label: '亲子跑', pattern: /亲子|家庭跑|亲子组/ },
    { label: '欢乐跑', pattern: /欢乐跑|趣味跑/ },
    { label: '迎新跑', pattern: /迎新跑|迎新长跑/ },
  ].filter(({ pattern }) => pattern.test(eventText))

  async function handleShare() {
    window.clearTimeout(shareTimerRef.current)
    const url = window.location.href
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(url)
      setShareStatus({ state: 'copied', message: '链接已复制' })
      shareTimerRef.current = window.setTimeout(() => {
        setShareStatus((current) => current.state === 'copied' ? { state: 'idle', message: '' } : current)
      }, 2000)
    } catch {
      setShareStatus({ state: 'error', message: '复制失败，请手动复制下方链接' })
      window.setTimeout(() => {
        shareInputRef.current?.focus()
        shareInputRef.current?.select?.()
      }, 0)
    }
  }

  return (
    <>
      <div className="crumb">
        <Link to="/">首页</Link>
        <span>/</span>
        <Link to="/races">赛事广场</Link>
        <span>/</span>
        <span className="now">{race.name}</span>
      </div>

      <section className="hero-card">
        <div className="hero-top">
          <span className="badge trail">
            <IconMountain size={11} />
            {race.type === 'trail' ? '越野赛' : '马拉松'}
          </span>
          {specialLabels.map(({ label }) => (
            <span className="badge special-race" key={label}>{label}</span>
          ))}
          <RecommendationRating value={race.recommendationStars} stamp />
          <span className="src">
            数据更新于 {race.sourceTime}
          </span>
          {isAdmin && (
            <button
              type="button"
              className="hero-refresh"
              onClick={refresh.startRefresh}
              disabled={refresh.busy}
              aria-busy={refresh.busy || undefined}
              aria-label="用 AI 重新抓取赛事数据"
              title="用 AI 重新抓取赛事数据"
            >
              <IconRefresh size={14} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="hero-share"
            onClick={handleShare}
            title={shareStatus.state === 'copied' ? '链接已复制' : shareStatus.state === 'error' ? '复制失败，请手动复制链接' : '分享'}
            aria-label={shareStatus.message || '分享'}
          >
            <IconShare size={14} />
          </button>
          <span className="hero-share-status" role="status" aria-live="polite">
            {shareStatus.message}
          </span>
        </div>
        {isAdmin && (
          <div className="hero-refresh-area">
            <p className="hero-refresh-status" role="status" aria-live="polite">
              {refresh.statusText}
            </p>
            {refresh.phase === 'failed' && (
              <div className="hero-refresh-error" role="alert">
                <span>{refresh.failure}</span>
                <button type="button" className="btn sm" onClick={refresh.retryRefresh}>重试</button>
              </div>
            )}
            {refresh.notice && (
              <p
                className={`hero-refresh-notice hero-refresh-notice-${refresh.notice.kind}`}
                role={refresh.notice.kind === 'error' ? 'alert' : 'status'}
              >
                <span>{refresh.notice.message}</span>
                {refresh.notice.kind === 'error' && (
                  <button type="button" className="btn sm" onClick={refresh.clearNotice}>知道了</button>
                )}
              </p>
            )}
          </div>
        )}
        {shareStatus.state === 'error' && (
          <div className="hero-share-fallback">
            <input
              ref={shareInputRef}
              readOnly
              value={typeof window !== 'undefined' ? window.location.href : ''}
              aria-label="赛事链接"
              onFocus={(event) => event.currentTarget.select()}
            />
          </div>
        )}
        <h1>
          {race.name}
        </h1>
        <div className="hero-sub">{race.subtitle}</div>
        <div className="hero-facts">
          <div className="fact">
            <div className="ic">
              <IconCalendar size={17} />
            </div>
            <div>
              <div className="k">比赛日期</div>
              <div className="v">
                {race.date}
                {race.dateEnd ? ` 至 ${race.dateEnd.slice(5)}` : ''}
              </div>
            </div>
          </div>
          <div className="fact">
            <div className="ic">
              <IconClock size={17} />
            </div>
            <div>
              <div className="k">报名截止</div>
              <div className="v">{race.deadline?.replace('T', ' ') || '待公布'}</div>
            </div>
          </div>
          <div className="fact">
            <div className="ic">
              <IconPin size={17} />
            </div>
            <div>
              <div className="k">比赛地点</div>
              <div className="v">
                <a
                  className="map-link"
                  href={'https://uri.amap.com/search?keyword=' + encodeURIComponent(race.location) + '&src=racepro&coordinate=gaode&callnative=0'}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="在高德地图查看"
                >
                  {race.location}
                </a>
              </div>
            </div>
          </div>
          <div className="fact">
            <div className="ic">
              <IconUsers size={17} />
            </div>
            <div>
              <div className="k">参赛规模</div>
              <div className="v">{race.scale}</div>
            </div>
          </div>
        </div>
        <div className="hero-actions">
          <button
            type="button"
            className={`btn my-race-btn${joined ? ' joined' : ''}`}
            aria-pressed={joined}
            aria-busy={joinBusy || undefined}
            disabled={joinBusy}
            onClick={handleMyRaceButton}
          >
            {joined ? <><IconCheck size={13} /> 已加入 · 移除我的赛事</> : <><IconPlus size={13} /> 加入我的赛事</>}
          </button>
          <button type="button" className="btn ghost hero-action-btn" onClick={() => setCalendarOpen(true)}>
            <IconCalendar size={13} aria-hidden="true" /> 加入日历
          </button>
          <button
            type="button"
            className={`btn ghost hero-action-btn${inCompare ? ' is-active' : ''}`}
            aria-pressed={inCompare}
            onClick={handleCompareToggle}
          >
            <IconClipboardList size={13} aria-hidden="true" /> {inCompare ? '已加入对比' : '加入对比'}
          </button>
          <Official race={race} />
        </div>
        {compareMessage && (
          <p className="hero-compare-message" role="alert">{compareMessage}</p>
        )}
        {joinError && (
          <div className="field-error my-race-action-error" role="alert">
            <span>{joined ? '移除失败，未同步' : '加入失败，未同步'}：{joinError}</span>
            <button type="button" className="btn sm" onClick={handleToggleMyRace} disabled={joinBusy}>重试</button>
          </div>
        )}
      </section>

      <CapabilityFitPanel
        race={race}
        groupName={groupNames.find((name) => selectedGroups.includes(name)) || ''}
        profile={profile}
        results={fitResults.results}
        loggedIn={isLoggedIn}
        loading={isLoggedIn && fitResults.loading}
        error={fitResults.error}
        onLogin={openLogin}
      />

      {joined && isLoggedIn && (
        <section className="panel" id="participation-groups">
          <h2>我参加的组别</h2>
          <p>请选择你实际参加的组别，勾选后自动保存。</p>
          {groupError && (
            <div className="my-race-load-error" role="alert">
              <span>组别保存失败，未同步，已恢复为上次保存的组别：{groupError}</span>
              {groupRetry && (
                <button type="button" className="btn sm" onClick={retryGroups}>重试保存组别</button>
              )}
            </div>
          )}
          {groupNames.length ? (
            <div className="participation-groups">
              {[...new Set([...groupNames, ...selectedGroups])].map((name) => (
                <label key={name}>
                  <input
                    type="checkbox"
                    checked={selectedGroups.includes(name)}
                    onChange={(event) => handleGroupToggle(name, event.target.checked)}
                  />{' '}{name}{!groupNames.includes(name) && '（赛事当前未列出）'}
                </label>
              ))}
            </div>
          ) : selectedGroups.length ? (
            <div className="participation-groups">
              {selectedGroups.map((name) => <label key={name}><input type="checkbox" checked onChange={() => saveGroups(selectedGroups.filter((group) => group !== name))} /> {name}（赛事当前未列出）</label>)}
            </div>
          ) : <p>赛事暂未公布组别，请稍后回来选择。</p>}
        </section>
      )}

      <div className="cols">
        <section>
          <div className="panel">
            <h2>赛事概况</h2>
            {descriptionDamaged ? (
              <p role="alert">赛事简介暂时无法显示，请稍后再看。</p>
            ) : overview.length ? (
              <>
                <p className="overview-intro">{overview[0]}</p>
                {overview.length > 1 && (
                  <ul className="overview-list">
                    {overview.slice(1).map((line, index) => (
                      <li key={index}>{line}</li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <p>暂无简介</p>
            )}
            <div className="overview-org">
              <span className="k">主办方</span>
              <span>{race.form.organizer || '待公布'}</span>
            </div>
            <div className="overview-source">
              数据来源　{race.form.sourceUrl ? (
                <a href={race.form.sourceUrl} target="_blank" rel="noopener noreferrer">
                  {race.source || race.form.sourceUrl}
                </a>
              ) : (
                race.source || '待补充'
              )}
            </div>
          </div>
          {race.type === 'trail' && <TrailRaceMetrics race={race} />}
          <RaceResultStats raceId={race.id} group={selectedGroups[0] || ''} loggedIn={Boolean(session?.username)} />
          <RaceReviews raceId={race.id} />
          <div className="panel">
            <h2>参赛组别</h2>
            {!race.groups.length && <p>暂无组别信息</p>}
            <div className="race-grid">
              {race.groups.map((g) => (
                <div className="race" key={g.name}>
                  <div className="race-head">
                    <h3>{g.name}</h3>
                    <div className="race-badges">
                      {Number(badgeItraPoints(g)) > 0 && <span className="pill itra">ITRA 积分 {badgeItraPoints(g)} 分</span>}
                      {g.status && <span className={`status ${groupStatusCls(g.status)}`}>{g.status}</span>}
                    </div>
                  </div>
                  <dl className="race-fields">
                    <div className="race-field" title="距离">
                      <dt className="race-field-label">
                        <IconRuler size={15} aria-hidden="true" />
                        <span>距离</span>
                      </dt>
                      <dd className={`race-field-value${pendingValue(withUnit(groupDistance(g, race.distance), '公里')) ? ' pending' : ''}`}>
                        {withUnit(groupDistance(g, race.distance), '公里') || '待公布'}
                      </dd>
                    </div>
                    {race.type === 'trail' && (
                      <div className="race-field" title="爬升">
                        <dt className="race-field-label">
                          <IconTrendingUp size={15} aria-hidden="true" />
                          <span>爬升</span>
                        </dt>
                        <dd className={`race-field-value${pendingValue(withUnit(g.elevation || race.elevation, '米')) ? ' pending' : ''}`}>
                          {withUnit(g.elevation || race.elevation, '米') || '待公布'}
                        </dd>
                      </div>
                    )}
                    <div className="race-field" title="报名费">
                      <dt className="race-field-label">
                        <IconWallet size={15} aria-hidden="true" />
                        <span>报名费</span>
                      </dt>
                      <dd className={`race-field-value${pendingValue(withUnit(displayedFee(g), '元')) ? ' pending' : ''}`}>
                        {withUnit(displayedFee(g), '元') || '待公布'}
                      </dd>
                    </div>
                    <div className="race-field" title="起跑">
                      <dt className="race-field-label">
                        <IconPlayCircle size={15} aria-hidden="true" />
                        <span>起跑</span>
                      </dt>
                      <dd className={`race-field-value${pendingValue(formatStartTime(g.startTime, race.date)) ? ' pending' : ''}`}>
                        {formatStartTime(g.startTime, race.date) || '待公布'}
                      </dd>
                    </div>
                    <div className="race-field" title="关门">
                      <dt className="race-field-label">
                        <IconHourglass size={15} aria-hidden="true" />
                        <span>关门</span>
                      </dt>
                      <dd className={`race-field-value${pendingValue(formatCutoff(g.cutoff)) ? ' pending' : ''}`}>
                        {formatCutoff(g.cutoff) || '待公布'}
                      </dd>
                    </div>
                    <div className={`race-field race-field-wide${race.type === 'trail' ? '' : ' race-field-full'}`} title="参赛要求">
                      <dt className="race-field-label">
                        <IconClipboardList size={15} aria-hidden="true" />
                        <span>参赛要求</span>
                      </dt>
                      <dd className={`race-field-value${pendingValue(safeRequirementText(g)) ? ' pending' : ''}`}>
                        {safeRequirementText(g)}
                      </dd>
                    </div>
                  </dl>
                </div>
              ))}
            </div>
            {race.type === 'trail' && <TrailGroupBars race={race} />}
          </div>
        </section>
      </div>
      <ConfirmDialog
        open={removeConfirmOpen}
        id="race-detail-remove-my-race"
        title="移除我的赛事"
        description={`确定从「我的赛事」移除「${race.name}」吗？仅移除个人赛事记录，已填写的成绩记录不会被删除，赛事照片与训练记录也会保留。`}
        confirmLabel="确认移除"
        cancelLabel="取消"
        danger
        onConfirm={confirmRemoveMyRace}
        onCancel={() => setRemoveConfirmOpen(false)}
      />
      <IcsExportDialog
        open={calendarOpen}
        items={[{ id: race.id, name: race.name, race, selectedGroups }]}
        initialSelectedIds={[race.id]}
        initialGroups={selectedGroups}
        groupPicker
        onClose={() => setCalendarOpen(false)}
      />
      <RaceCompareBar
        onStart={() => setCompareOpen(true)}
        onClear={(raceId) => (raceId ? removeCompareRace(raceId) : clearCompare())}
      />
      <RaceCompareDialog
        open={compareOpen}
        entries={compareEntries}
        onClose={() => setCompareOpen(false)}
        onRemove={(raceId) => removeCompareRace(raceId)}
        onClear={() => { clearCompare(); setCompareOpen(false) }}
      />
      {isAdmin && refresh.dialogOpen && (
        <RaceRefreshDialog
          open
          race={race}
          candidate={refresh.requestInfo?.payload?.form || {}}
          sourceName={refresh.requestInfo?.sourceName}
          sourceUrl={refresh.requestInfo?.sourceUrl}
          updatedAt={refresh.requestInfo?.updatedAt}
          busy={refresh.applyBusy}
          cancelBusy={refresh.dismissBusy}
          error={refresh.dialogError}
          conflict={refresh.conflict}
          onReloadRace={refresh.reloadRace}
          reloadBusy={refresh.reloadBusy}
          onApply={refresh.applyDialog}
          onCancel={refresh.dismissDialog}
        />
      )}
    </>
  )
}
