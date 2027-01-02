import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { request } from '../api.jsx'
import { useApp } from '../context/AppContext'
import { IconAlert, IconCalendar, IconCamera, IconChevronDown, IconChevronRight, IconClock, IconDownload, IconEdit, IconExpand, IconImage, IconMountain, IconPlus, IconRoute, IconTrash, IconTrophy, IconX } from '../components/Icons'
import ResultTimePicker from '../components/ResultTimePicker'
import Dropdown from '../components/Dropdown'
import TrackMap from '../components/TrackMap'
import TrackSplits from '../components/TrackSplits'
import TrailProfileChart from '../components/TrailProfileChart'
import IcsExportDialog from '../components/IcsExportDialog'
import ConfirmDialog from '../components/ConfirmDialog'
import ResultSourceImport from '../components/ResultSourceImport'
import { PersonalPercentile, RaceReviewSection } from '../components/RaceResultStats'
import {
  createResult,
  deleteResult,
  deleteResultTrack,
  emptyResultForm,
  fetchResultTrackSplits,
  fetchResults,
  fetchResultsSummary,
  formatSummaryTime,
  recommendStandardGroup,
  resultSourceLabel,
  resultStatusMeta,
  resultFormFromRecord,
  standardGroupLabel,
  trackFileUrl,
  updateResult,
  uploadResultTrack,
  TRACK_ACCEPT,
  TRACK_CONTENT_TYPES,
} from '../data/results'
import { trackMapUrl } from '../data/gpx'
import { hasResultValue, rankMetrics, ROAD_RANK_GROUPS, TRAIL_RANK_GROUPS, validateRankFields } from '../data/resultPresentation'
import { officialStatsForGroup } from '../data/raceOfficialStats'
import { TRACK_FIELDS, backfillMessage, creationPayload, dirtyPayload, mergeConflict } from '../data/resultDraft'
import { normalizeSourceUrl, resultSourceMeta, validateSourceUrl } from '../data/resultSource'
import { runPhotoBatch } from '../data/photoBatch'
import RacePrep from '../components/RacePrep'
import GearChecklist from '../components/GearChecklist'
import { gearItemsFrom, gearNameForRecord, gearSelectOptions, gearSelectValue, listGear } from '../data/gear'
import {
  MAX_PHOTOS_PER_RACE,
  deletePhoto,
  fetchPhotos,
  uploadPhotoFile,
} from '../data/photos'

export default function MyRaceDetail({ raceId }) {
  const { myRaces, myRacesLoading = false, myRacesError = '', reloadMyRaces, session } = useApp()
  const item = myRaces.find((race) => race.raceId === raceId)
  if (!item) {
    if (session?.loading || myRacesLoading) {
      return (
        <section className="empty-state" role="status" aria-live="polite">
          <h1>正在加载我的赛事…</h1>
          <p>正在从账号读取你加入的赛事。</p>
        </section>
      )
    }
    if (myRacesError) {
      return (
        <section className="empty-state" role="alert">
          <h1>我的赛事加载失败</h1>
          <p>{myRacesError}</p>
          <div className="empty-state-actions">
            <button type="button" className="btn primary" onClick={() => { reloadMyRaces?.() }}>重新加载</button>
            <Link className="btn" to="/#my-races">返回我的赛事</Link>
          </div>
        </section>
      )
    }
    return (
      <section className="empty-state">
        <h1>未找到这场赛事</h1>
        <p>这场赛事还没有加入「我的赛事」。请先在赛事详情页点击「加入我的赛事」。</p>
        <Link className="btn primary" to="/#my-races">返回我的赛事</Link>{' '}
        <Link className="btn" to={`/races/${encodeURIComponent(raceId)}`}>查看公共赛事详情</Link>
      </section>
    )
  }
  return <PersonalRace item={item} key={raceId} />
}

function PersonalRace({ item }) {
  const groups = Array.isArray(item.selectedGroups) ? item.selectedGroups : []
  const [liveRace, setLiveRace] = useState(null)
  const [liveStatus, setLiveStatus] = useState({ loading: true, error: '' })
  const [liveRetry, setLiveRetry] = useState(0)
  const [calendarOpen, setCalendarOpen] = useState(false)
  // 加入日历用赛事对象：优先实时详情（含组别/起跑/关门）；详情未就绪或失败时按本地快照生成全天事件并提示。
  const calendarItem = liveRace
    ? { id: item.raceId, name: liveRace.name || item.name || '赛事', race: liveRace, snapshot: false, selectedGroups: groups }
    : {
        id: item.raceId,
        name: item.name || '赛事',
        snapshot: true,
        selectedGroups: groups,
        race: {
          id: item.raceId,
          raceId: item.raceId,
          name: item.name || '赛事',
          date: item.date || '',
          deadline: item.deadline || '',
          location: item.location || '',
          region: item.region || '',
          type: item.type || '',
          groups: [],
        },
      }

  useEffect(() => {
    let active = true
    setLiveStatus({ loading: true, error: '' })
    request('races/' + encodeURIComponent(item.raceId)).then(
      (race) => {
        if (!active) return
        if (race && typeof race === 'object') {
          setLiveRace(race)
          setLiveStatus({ loading: false, error: '' })
        } else {
          setLiveRace(null)
          setLiveStatus({ loading: false, error: '赛事详情暂时无法显示，请稍后重试。' })
        }
      },
      (error) => {
        if (!active) return
        setLiveRace(null)
        setLiveStatus({ loading: false, error: error?.message || '赛事详情加载失败，请稍后重试。' })
      },
    )
    return () => { active = false }
  }, [item.raceId, liveRetry])

  return (
    <>
      <div className="crumb"><Link to="/#my-races">我的赛事</Link><span>/</span><span className="now" aria-current="page">我的赛事详情</span></div>
      <section className="hero-card personal-race-hero">
        <span className="eyebrow">我的赛事 · 个人记录</span>
        <h1>{liveRace?.name || item.name || '赛事详情暂不可用'}</h1>
        <p>{[liveRace?.date || item.date, liveRace?.location || item.location].filter(Boolean).join(' · ') || '赛事日期和地点待公布'}</p>
        {liveStatus.loading && (
          <p className="personal-race-sync" role="status" aria-live="polite">正在加载赛事最新信息…</p>
        )}
        {!liveStatus.loading && liveStatus.error && (
          <div className="personal-race-sync error" role="alert">
            <span>赛事详情加载失败，显示的是已保存的信息：{liveStatus.error}</span>
            <button type="button" className="btn sm" onClick={() => setLiveRetry((value) => value + 1)}>重试</button>
          </div>
        )}
        <div className="personal-race-links">
          <button type="button" className="btn ghost" onClick={() => setCalendarOpen(true)}>
            <IconCalendar size={14} aria-hidden="true" /> 加入日历
          </button>
          <Link className="btn ghost" to="/#my-races">返回我的赛事</Link>
          <Link className="btn ghost" to={`/races/${encodeURIComponent(item.raceId)}`}>查看公共赛事详情</Link>
        </div>
      </section>
      <IcsExportDialog
        open={calendarOpen}
        items={[calendarItem]}
        onClose={() => setCalendarOpen(false)}
      />
      <RaceResults item={item} liveRace={liveRace} groups={groups} />
      <GearChecklist raceId={item.raceId} groups={groups} />
      <RacePrep item={item} liveRace={liveRace} />
      <RacePhotos raceId={item.raceId} />
    </>
  )
}

function OfficialHint({ id, value, unit, groupName }) {
  if (!value) return null
  const prefix = groupName ? `官方（${groupName}）` : '官方'
  return <p id={id} className="personal-result-official-hint">{prefix}：{value} {unit}</p>
}

function ResultForm({
  form,
  groupOptions,
  isTrail,
  officialStats,
  saving,
  formError,
  rankError,
  onRankInvalid,
  trackUrl,
  onTimeIncompleteChange,
  onFieldChange,
  onSubmit,
  onCancel,
  onDelete = null,
  onTrackFile,
  onDeleteTrack = null,
  actionError = '',
  trackMessage,
  splits = null,
  onSplitsRetry = null,
  autoExpand = false,
  editing = false,
  timeErrorField = '',
  errorFocusKey = 0,
  sourceNotice = '',
  gearItems = [],
  gearLoading = false,
  gearError = '',
  gearName = '',
}) {
  const stats = officialStats || {}
  const headRef = useRef(null)
  const summaryRef = useRef(null)
  const dragDepth = useRef(0)
  const [dragging, setDragging] = useState(false)
  // 净成绩跟随枪声成绩：勾选时净成绩只读并与枪声同步；默认不勾选，避免编辑已有成绩时改变脏标记语义。
  const [sameAsGun, setSameAsGun] = useState(false)

  useEffect(() => {
    const node = headRef.current
    if (node && typeof node.focus === 'function') node.focus()
  }, [])

  const sourceUrlError = validateSourceUrl(form.sourceUrl)
  const gearValue = gearSelectValue(form)
  const gearOptions = gearSelectOptions(gearItems, {
    currentGearId: gearValue,
    currentGearName: gearName,
    loading: gearLoading,
    listLoaded: !gearError,
  })
  const showGearError = Boolean(gearError) && !gearLoading

  useEffect(() => {
    if (!errorFocusKey) return
    let node = summaryRef.current
    if (sourceUrlError && typeof document !== 'undefined') {
      node = document.getElementById('result-source-url') || node
    }
    if (node && typeof node.focus === 'function') node.focus()
  }, [errorFocusKey])

  const hasFieldTimeError = formError.startsWith('请完整填写')
  const gunTimeError = hasFieldTimeError && (timeErrorField === 'gunTime' || (!timeErrorField && !formError.includes('净成绩')))
    ? formError
    : ''
  const netTimeError = hasFieldTimeError && (timeErrorField === 'netTime' || (!timeErrorField && formError.includes('净成绩')))
    ? formError
    : ''
  const timeTarget = gunTimeError ? 'result-gun-time' : netTimeError ? 'result-net-time' : ''
  const rankErrorField = rankError && typeof rankError === 'object' ? rankError.field : ''
  const rankErrorText = rankError && typeof rankError === 'object' ? rankError.message : (rankError || '')
  const rankGroups = isTrail ? TRAIL_RANK_GROUPS : ROAD_RANK_GROUPS
  const rankFieldOrder = rankGroups.flatMap((group) => group.fields.map(([field]) => field))
  const rankPositionNames = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth']
  const rankTargetId = (field) => {
    const index = rankFieldOrder.indexOf(field)
    if (index < 0) return 'result-rank-first'
    return `result-rank-${rankPositionNames[index] || index + 1}`
  }

  const summaryErrors = []
  if (formError) {
    if (formError.startsWith('请完整填写')) {
      summaryErrors.push({ key: 'time', message: formError, target: timeTarget || (formError.includes('净成绩') ? 'result-net-time' : 'result-gun-time') })
    } else if (formError.startsWith('ITRA')) {
      summaryErrors.push({ key: 'form', message: formError, target: 'result-itra-score' })
    } else {
      summaryErrors.push({ key: 'form', message: formError, target: 'result-form-error' })
    }
  }
  if (rankErrorText && !summaryErrors.some((item) => item.message === rankErrorText)) {
    summaryErrors.push({ key: 'rank', message: rankErrorText, target: rankTargetId(rankErrorField) })
  }
  if (sourceUrlError && errorFocusKey > 0 && !summaryErrors.some((item) => item.message === sourceUrlError)) {
    summaryErrors.push({ key: 'source', message: sourceUrlError, target: 'result-source-url' })
  }
  const hasErrorSummary = summaryErrors.length > 0
  const itraError = formError.startsWith('ITRA')
  const metaParts = [form.raceName, form.eventDate].filter(Boolean)
  const hasTrack = Boolean(form.trackName || trackUrl)

  function focusResultTarget(targetId) {
    if (typeof document === 'undefined') return
    const element = document.getElementById(targetId)
    if (!element) return
    let focusEl = element
    if (typeof element.matches === 'function' && !element.matches('input, textarea, select, button, a, h3, [tabindex]')) {
      focusEl = element.querySelector?.('input, textarea, select, button, a, [tabindex]') || element
    }
    if (typeof focusEl.focus === 'function') focusEl.focus()
    if (typeof focusEl.scrollIntoView === 'function') {
      const reduce = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
      focusEl.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
    }
  }

  function hasDraggedFiles(event) {
    const types = event.dataTransfer?.types
    if (!types) return true
    if (typeof types.includes === 'function') return types.includes('Files')
    for (let index = 0; index < types.length; index += 1) if (types[index] === 'Files') return true
    return false
  }

  function handleTrackDragEnter(event) {
    if (saving || !hasDraggedFiles(event)) return
    dragDepth.current += 1
    setDragging(true)
  }

  function handleTrackDragLeave() {
    if (saving) return
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setDragging(false)
  }

  function handleTrackDragOver(event) {
    if (saving) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  }

  function handleTrackDrop(event) {
    event.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    if (saving) return
    onTrackFile(event.dataTransfer?.files?.[0])
  }

  function handleGunTimeChange(nextValue) {
    onFieldChange('gunTime', nextValue)
    // 勾选「与枪声成绩相同」时净成绩跟随枪声同步（枪声为空时净成绩也保持为空）。
    if (sameAsGun) onFieldChange('netTime', nextValue)
  }

  function handleNetTimeChange(nextValue) {
    // 只读态收到编辑（自动填充/测试注入等）时也自动取消勾选，回到独立输入并保留本次输入。
    if (sameAsGun) setSameAsGun(false)
    onFieldChange('netTime', nextValue)
  }

  function handleSameAsGunChange(checked) {
    setSameAsGun(checked)
    if (!checked) return
    // 取消勾选时保留当前已同步的值；勾选时立即把净成绩对齐枪声，并清掉净成绩的未完成标记。
    onFieldChange('netTime', form.gunTime || '')
    onTimeIncompleteChange('netTime', false)
  }

  return (
    <form
      ref={headRef}
      tabIndex={-1}
      role="form"
      aria-label={editing ? '编辑成绩' : '记录成绩'}
      className="personal-result-form"
      onSubmit={onSubmit}
    >
      <fieldset disabled={saving} className="personal-result-edit-fields">
      {metaParts.length > 0 && (
        <div className="personal-result-form-head">
          <p className="personal-result-form-meta">{metaParts.join(' · ')}</p>
        </div>
      )}
      {hasErrorSummary && (
        <div
          ref={summaryRef}
          tabIndex={-1}
          role="group"
          aria-labelledby="result-error-summary-title"
          className="personal-result-error-summary"
        >
          <p id="result-error-summary-title" className="personal-result-error-summary-title">
            <IconAlert size={16} aria-hidden="true" /> 请先修正以下问题
          </p>
          <ul className="personal-result-error-summary-list">
            {summaryErrors.map((item) => (
              <li key={item.key}>
                <a
                  className="personal-result-error-summary-link"
                  href={`#${item.target}`}
                  onClick={(event) => { event.preventDefault(); focusResultTarget(item.target) }}
                >
                  {item.message}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
      {sourceNotice && <p className="personal-result-source-notice" role="status">{sourceNotice}</p>}
      <section className="personal-result-section" aria-labelledby="result-section-basic">
        <h3 id="result-section-basic" className="personal-result-section-title">完赛信息与参赛组别</h3>
        <div className="personal-result-fields">
          <div className="personal-result-group personal-result-group-field">
            <label htmlFor="result-group" className="personal-result-group-label">参赛组别</label>
            {groupOptions.length ? (
              <Dropdown
                id="result-group"
                className="personal-result-group-name personal-result-group-dropdown"
                value={form.groupName}
                onChange={(value) => onFieldChange('groupName', value)}
                ariaLabel="参赛组别"
                options={[{ value: '', label: '请选择组别' }, ...groupOptions]}
              />
            ) : (
              <input
                id="result-group"
                className="personal-result-group-name personal-result-group-dropdown"
                value={form.groupName}
                onChange={(event) => onFieldChange('groupName', event.target.value)}
                maxLength={50}
                placeholder="例如 100KM 组"
              />
            )}
          </div>
          <div className="field-block">
            <label htmlFor="result-bib">参赛号码</label>
            <input
              id="result-bib"
              value={form.bibNo}
              onChange={(event) => onFieldChange('bibNo', event.target.value)}
              maxLength={20}
            />
          </div>
          <div className="field-block personal-result-source-field">
            <label htmlFor="result-source-url">来源链接</label>
            <input
              id="result-source-url"
              type="url"
              inputMode="url"
              value={form.sourceUrl || ''}
              onChange={(event) => onFieldChange('sourceUrl', event.target.value)}
              placeholder="可选，原成绩页链接"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={sourceUrlError ? true : undefined}
              aria-describedby={sourceUrlError ? 'result-source-url-error' : 'result-source-url-hint'}
            />
            {sourceUrlError
              ? <p id="result-source-url-error" className="field-error" role="alert">{sourceUrlError}</p>
              : <p id="result-source-url-hint" className="personal-result-field-hint">链接会随成绩一起保存，方便日后核对。</p>}
          </div>
          <div className="field-block personal-result-gear-field">
            <label htmlFor="result-gear">装备（选填）</label>
            <select
              id="result-gear"
              value={gearValue}
              onChange={(event) => onFieldChange('gearId', event.target.value)}
              disabled={saving || gearLoading}
              aria-describedby={showGearError ? 'result-gear-hint' : undefined}
            >
              {gearOptions.map((option) => (
                <option key={option.value} value={option.value} disabled={Boolean(option.disabled)}>{option.label}</option>
              ))}
            </select>
            {showGearError && (
              <p id="result-gear-hint" className="gear-select-hint" role="status">
                装备列表加载失败，不影响保存其他内容，稍后可重试。
              </p>
            )}
          </div>
        </div>
      </section>

      <section className="personal-result-section" aria-labelledby="result-section-time">
        <h3 id="result-section-time" className="personal-result-section-title">成绩与时间</h3>
        <div className="personal-result-fields">
          <ResultTimePicker
            id="result-gun-time"
            label="枪声成绩"
            value={form.gunTime}
            invalid={Boolean(gunTimeError)}
            error={gunTimeError}
            onChange={handleGunTimeChange}
            onIncompleteChange={(incomplete) => onTimeIncompleteChange('gunTime', incomplete)}
          />
          <ResultTimePicker
            id="result-net-time"
            label="净成绩"
            value={sameAsGun ? form.gunTime : form.netTime}
            readOnly={sameAsGun}
            invalid={!sameAsGun && Boolean(netTimeError)}
            error={sameAsGun ? '' : netTimeError}
            onChange={handleNetTimeChange}
            onIncompleteChange={(incomplete) => onTimeIncompleteChange('netTime', incomplete)}
            aside={(
              <label className="result-time-same" htmlFor="result-net-same-as-gun">
                <input
                  id="result-net-same-as-gun"
                  type="checkbox"
                  checked={sameAsGun}
                  onChange={(event) => handleSameAsGunChange(event.target.checked)}
                  aria-label="净成绩与枪声成绩相同"
                />
                <span>与枪声成绩相同</span>
              </label>
            )}
          />
        </div>
      </section>

      {isTrail && (
        <section className="personal-result-section" aria-labelledby="result-section-trail">
          <h3 id="result-section-trail" className="personal-result-section-title">越野数据</h3>
          <div className="personal-result-fields">
            <div className="field-block personal-result-official-field">
              <label htmlFor="result-net-distance"><span className="personal-result-label-icon"><IconRoute size={13} /> 净距离 km</span></label>
              <input
                id="result-net-distance"
                type="number"
                min={0}
                max={1000}
                step="0.01"
                inputMode="decimal"
                value={form.netDistanceKm}
                onChange={(event) => onFieldChange('netDistanceKm', event.target.value)}
                placeholder="例如 102.50"
                aria-describedby={stats.distanceKm ? 'result-net-distance-official' : undefined}
              />
              <OfficialHint id="result-net-distance-official" value={stats.distanceKm} unit="km" groupName={stats.groupName} />
            </div>
            <div className="field-block personal-result-official-field">
              <label htmlFor="result-elevation-gain"><span className="personal-result-label-icon"><IconMountain size={13} /> 净爬升 m</span></label>
              <input
                id="result-elevation-gain"
                type="number"
                min={0}
                max={50000}
                step="1"
                inputMode="numeric"
                value={form.elevationGainM}
                onChange={(event) => onFieldChange('elevationGainM', event.target.value)}
                placeholder="例如 5200"
                aria-describedby={stats.elevationGainM ? 'result-elevation-gain-official' : undefined}
              />
              <OfficialHint id="result-elevation-gain-official" value={stats.elevationGainM} unit="m" groupName={stats.groupName} />
            </div>
            <div className="field-block personal-result-official-field">
              <label htmlFor="result-elevation-loss"><span className="personal-result-label-icon"><IconMountain size={13} /> 净下降 m</span></label>
              <input
                id="result-elevation-loss"
                type="number"
                min={0}
                max={50000}
                step="1"
                inputMode="numeric"
                value={form.elevationLossM}
                onChange={(event) => onFieldChange('elevationLossM', event.target.value)}
                placeholder="例如 5180"
                aria-describedby={stats.elevationLossM ? 'result-elevation-loss-official' : undefined}
              />
              <OfficialHint id="result-elevation-loss-official" value={stats.elevationLossM} unit="m" groupName={stats.groupName} />
            </div>
            <div className="field-block">
              <label htmlFor="result-itra-score">ITRA 表现分</label>
              <input
                id="result-itra-score"
                type="number"
                min={0}
                step="1"
                inputMode="numeric"
                aria-invalid={itraError ? true : undefined}
                aria-describedby={itraError ? 'result-form-error' : undefined}
                value={form.itraScore}
                onChange={(event) => onFieldChange('itraScore', event.target.value)}
                placeholder="非负整数"
              />
            </div>
            <TrackCard
              mode="edit"
              trackUrl={trackUrl}
              trackName={form.trackName}
              hasTrack={hasTrack}
              saving={saving}
              dragging={dragging}
              dragProps={{
                onDragEnter: handleTrackDragEnter,
                onDragLeave: handleTrackDragLeave,
                onDragOver: handleTrackDragOver,
                onDrop: handleTrackDrop,
              }}
              onTrackFile={onTrackFile}
              onDeleteTrack={onDeleteTrack}
              trackMessage={trackMessage}
              splits={splits}
              onSplitsRetry={onSplitsRetry}
              autoExpand={autoExpand}
            />
          </div>
        </section>
      )}

      <section className="personal-result-section" aria-labelledby="result-section-rank"
        onInvalid={(event) => {
          event.preventDefault()
          const targetId = event.target?.id || ''
          const field = targetId.startsWith('result-') ? targetId.slice('result-'.length) : ''
          onRankInvalid(field)
        }}
      >
        <h3 id="result-section-rank" className="personal-result-section-title">名次</h3>
        {(isTrail ? TRAIL_RANK_GROUPS : ROAD_RANK_GROUPS).map((group) => (
          <div className="personal-result-rank-group" key={group.label}>
            {!isTrail && <h4 className="personal-result-rank-heading">{group.label}</h4>}
            <div className="personal-result-fields">
              {group.fields.map(([field, label]) => {
                const flatIndex = rankFieldOrder.indexOf(field)
                const blockId = `result-rank-${rankPositionNames[flatIndex] || flatIndex + 1}`
                return (
                  <div className="field-block" key={field} id={blockId}>
                    <label htmlFor={`result-${field}`}>{label}</label>
                    <input id={`result-${field}`} type="number" min={1} step={1} inputMode="numeric"
                      aria-invalid={rankErrorField === field ? true : undefined}
                      aria-describedby={rankErrorField === field ? 'result-rank-error' : undefined}
                      value={form[field]} onChange={(event) => onFieldChange(field, event.target.value)}
                      placeholder={field.startsWith('total') ? '请输入总人数（选填）' : '请输入名次（选填）'} />
                  </div>
                )
              })}
            </div>
          </div>
        ))}
        {rankErrorText && <p id="result-rank-error" className="field-error" role="alert">{rankErrorText}</p>}
      </section>

      {formError && !hasFieldTimeError && <p id="result-form-error" tabIndex={-1} className="field-error" role="alert">{formError}</p>}
      {actionError && actionError !== formError && <p id="result-action-error" className="field-error" role="alert">{actionError}</p>}
      <div className="personal-result-actions">
        <button type="button" className="btn" onClick={onCancel} disabled={saving}>取消</button>
        <button type="submit" className="btn primary" disabled={saving}>{saving ? '保存中…' : '保存成绩'}</button>
        {editing && onDelete && (
          <button
            type="button"
            className="btn personal-result-delete-icon"
            onClick={onDelete}
            disabled={saving}
            aria-label="删除成绩"
            title="删除成绩"
            data-result-delete=""
          >
            <IconTrash size={18} aria-hidden="true" />
          </button>
        )}
      </div>
      </fieldset>
    </form>
  )
}

function TrackCard({
  mode = 'view',
  trackUrl = '',
  trackName = '',
  hasTrack = false,
  saving = false,
  dragging = false,
  dragProps = null,
  onTrackFile = null,
  onDeleteTrack = null,
  trackMessage = '',
  splits = null,
  onSplitsRetry = null,
  downloadUrl = '',
  downloadName = '',
  autoExpand = false,
}) {
  const edit = mode === 'edit'
  // 卡片默认收起，只显示标题行；展开/收起只影响卡片内容，全屏地图弹窗（mapExpanded）相互独立。
  const [open, setOpen] = useState(false)
  const [mapExpanded, setMapExpanded] = useState(false)
  const [mapState, setMapState] = useState({ loading: Boolean(trackUrl), error: '', track: null, provider: '' })
  const expandRef = useRef(null)
  const fileInputRef = useRef(null)
  const previousTrackUrl = useRef(trackUrl)
  const contentId = useId()
  const canExpand = Boolean(mapState.track) && !mapState.error

  useEffect(() => {
    const previous = previousTrackUrl.current
    previousTrackUrl.current = trackUrl
    setMapExpanded(false)
    setMapState({ loading: Boolean(trackUrl), error: '', track: null, provider: '' })
    // 首次挂载保持收起；上传/替换得到新轨迹后自动展开，保留“上传后直接看到地图”的体验。
    if (trackUrl && trackUrl !== previous) setOpen(true)
  }, [trackUrl])

  useEffect(() => {
    if (autoExpand) setOpen(true)
  }, [autoExpand])

  useEffect(() => {
    if (mapExpanded && !canExpand) setMapExpanded(false)
  }, [mapExpanded, canExpand])

  function openFilePicker() {
    if (saving) return
    fileInputRef.current?.click()
  }

  function handleMapPaneClick(event) {
    if (!edit || saving) return
    // 全屏弹窗虽 portal 到 body，React 合成事件仍沿组件树冒泡到卡片；只响应地图容器自身区域的点击，不响应弹窗内点击。
    if (!event.currentTarget?.contains(event.target)) return
    openFilePicker()
  }

  const hasOverlayIcons = canExpand || (!edit && Boolean(downloadUrl))

  return (
    <div
      className={edit ? 'field-block personal-result-track-status' : 'personal-result-track-status'}
      {...(edit && dragProps ? dragProps : {})}
      data-dragging={!saving && dragging ? 'true' : undefined}
      data-uploaded={hasTrack ? 'true' : undefined}
      data-open={open ? 'true' : 'false'}
    >
      <div className="track-card-head">
        <div className="track-card-heading">
          <span className="track-card-title"><IconRoute size={15} aria-hidden="true" /> GPX 轨迹</span>
        </div>
        <div className="track-card-actions">
          {edit && hasTrack && onDeleteTrack && (
            <button
              type="button"
              className="track-card-delete"
              onClick={(event) => { event.stopPropagation(); onDeleteTrack() }}
              disabled={saving}
              aria-label="删除轨迹文件"
            >
              <IconTrash size={14} aria-hidden="true" /> 删除轨迹
            </button>
          )}
          <button
            type="button"
            className="track-card-toggle"
            onClick={(event) => { event.stopPropagation(); setOpen((value) => !value) }}
            aria-expanded={open}
            aria-controls={contentId}
          >
            {open ? <IconChevronDown size={15} aria-hidden="true" /> : <IconChevronRight size={15} aria-hidden="true" />}
            <span>{open ? '收起' : '展开'}</span>
          </button>
        </div>
      </div>
      <div id={contentId} className="track-card-collapsible" hidden={!open}>
        {open && (
          <>
            {trackMessage && <p role="status" className="personal-result-track-message">{trackMessage}</p>}
            {edit && (
              <div className="track-card-upload-row">
                <button
                  type="button"
                  className="track-card-upload-trigger"
                  onClick={openFilePicker}
                  disabled={saving}
                >
                  <span className="track-card-file-state">
                    {hasTrack ? (trackName ? `已上传：${trackName}` : '已上传轨迹') : '尚未上传轨迹'}
                  </span>
                  <span className="track-card-drop-hint">
                    {saving ? '处理中…' : dragging ? '松开以上传 GPX 文件' : hasTrack ? '点击或拖拽 GPX 文件替换' : '点击或拖拽 GPX 文件上传'}
                  </span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={TRACK_ACCEPT}
                  className="track-card-file-input visually-hidden"
                  tabIndex={-1}
                  disabled={saving}
                  aria-label="选择 GPX 轨迹文件"
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    event.target.value = ''
                    onTrackFile?.(file)
                  }}
                />
              </div>
            )}
            {trackUrl && (
              <div className="track-card-body">
                <div
                  className="track-card-map-pane"
                  data-upload-click={edit ? 'true' : undefined}
                  onClick={edit ? handleMapPaneClick : undefined}
                >
                  <TrackMap
                    trackUrl={trackUrl}
                    trackName={trackName}
                    expanded={mapExpanded}
                    onClose={() => setMapExpanded(false)}
                    onStateChange={setMapState}
                    returnFocusRef={expandRef}
                  />
                  {hasOverlayIcons && (
                    <div className="track-card-map-overlay" hidden={mapExpanded}>
                      {!edit && downloadUrl && (
                        <a
                          className="track-card-map-icon track-card-download"
                          href={downloadUrl}
                          download={downloadName || 'track.gpx'}
                          aria-label="下载轨迹"
                          title="下载轨迹"
                          onClick={(event) => event.stopPropagation()}
                        >
                          <IconDownload size={18} aria-hidden="true" />
                        </a>
                      )}
                      {canExpand && (
                        <button
                          ref={expandRef}
                          type="button"
                          className="track-card-map-icon track-card-expand"
                          onClick={(event) => { event.stopPropagation(); setMapExpanded(true) }}
                          aria-label="展开地图"
                          title="展开地图"
                        >
                          <IconExpand size={18} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <TrackSplits state={splits} onRetry={onSplitsRetry} />
              </div>
            )}
            {trackUrl && (
              <TrailProfileChart trackUrl={trackUrl} trackName={trackName} />
            )}
          </>
        )}
      </div>
    </div>
  )
}

function RaceReviewSectionMount({ raceId, results }) {
  const hasFinished = (Array.isArray(results) ? results : []).some((record) => record.status === 'finished')
  return <RaceReviewSection raceId={raceId} canWrite hasFinished={hasFinished} />
}

function RaceResults({ item, liveRace, groups }) {
  const { openLogin, isLoggedIn, session, myRaces = [] } = useApp()
  const [state, setState] = useState({ loading: true, results: [], error: '' })
  const [pbState, setPbState] = useState({ loading: true, groups: [], error: '' })
  const pbSeq = useRef(0)
  // 编辑已有成绩时保留其已保存的标准距离组别，不随参赛组别变化自动覆盖。
  const standardGroupLocked = useRef(false)
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(emptyResultForm)
  const [formError, setFormError] = useState('')
  const [rankError, setRankError] = useState(null)
  const [incompleteTimes, setIncompleteTimes] = useState({})
  const [saving, setSaving] = useState(false)
  const [actionError, setActionError] = useState('')
  const [trackMessage, setTrackMessage] = useState('')
  const [creationUncertain, setCreationUncertain] = useState(false)
  const [submittedTimeError, setSubmittedTimeError] = useState('')
  const [errorFocusNonce, setErrorFocusNonce] = useState(0)
  const [deleteConfirm, setDeleteConfirm] = useState(null)
  const [splitsByResult, setSplitsByResult] = useState({})
  const [importOpen, setImportOpen] = useState(false)
  const [importNotice, setImportNotice] = useState('')
  const [gearItems, setGearItems] = useState([])
  const [gearLoading, setGearLoading] = useState(false)
  const [gearError, setGearError] = useState('')
  // 本次编辑会话中刚上传成功的轨迹所属成绩：卡片挂载/更新后自动展开，显示地图与分段。
  const [autoExpandTrackId, setAutoExpandTrackId] = useState('')
  const creationBlocked = useRef(false)
  const createdHere = useRef(false)
  const baseline = useRef(null)
  const dirty = useRef(new Set())
  const busy = useRef(false)
  const generation = useRef(0)
  const activeId = useRef(null)
  const pendingFocus = useRef(null)
  const returnFocus = useRef(null)
  const splitsByResultRef = useRef({})
  const splitsTokens = useRef(new Map())
  const splitsEpoch = useRef(0)
  const splitsLoadedRace = useRef('')
  useEffect(() => () => { generation.current += 1 }, [])

  function setSplitsEntry(id, entry) {
    const next = { ...splitsByResultRef.current }
    if (entry) next[id] = entry
    else delete next[id]
    splitsByResultRef.current = next
    setSplitsByResult(next)
  }

  function bumpSplitsToken(id) {
    const next = (splitsTokens.current.get(id) || 0) + 1
    splitsTokens.current.set(id, next)
    return next
  }

  function trackSplitVersion(record) {
    return String(record?.trackKey || record?.trackName || record?.trackFileUrl || '')
  }

  function clearSplits(id) {
    if (id === null || id === undefined) return
    bumpSplitsToken(id)
    if (Object.hasOwn(splitsByResultRef.current, id)) setSplitsEntry(id, null)
  }

  async function loadSplits(record, { force = false } = {}) {
    if (!record?.id || !trackFileUrl(record)) return
    const version = trackSplitVersion(record)
    const existing = splitsByResultRef.current[record.id]
    if (!force && existing && existing.trackVersion === version) return
    const token = bumpSplitsToken(record.id)
    const epoch = splitsEpoch.current
    setSplitsEntry(record.id, { status: 'loading', trackVersion: version })
    try {
      const data = await fetchResultTrackSplits(record.id)
      if (epoch !== splitsEpoch.current || splitsTokens.current.get(record.id) !== token) return
      if (data === null || data === undefined) setSplitsEntry(record.id, { status: 'none', trackVersion: version })
      else setSplitsEntry(record.id, { status: 'ready', data, trackVersion: version })
    } catch (error) {
      if (epoch !== splitsEpoch.current || splitsTokens.current.get(record.id) !== token) return
      if (error?.status === 404 || error?.notFound) setSplitsEntry(record.id, { status: 'none', trackVersion: version })
      else setSplitsEntry(record.id, { status: 'error', message: error?.message || '加载每公里分段失败。', trackVersion: version })
    }
  }

  function applyUploadSplits(record, splits) {
    if (!record?.id) return
    const version = trackSplitVersion(record)
    bumpSplitsToken(record.id)
    if (splits === undefined) {
      setSplitsEntry(record.id, null)
      return
    }
    setSplitsEntry(record.id, { status: 'ready', data: splits, trackVersion: version })
  }

  useEffect(() => {
    const pending = pendingFocus.current
    if (!pending || state.loading || typeof document === 'undefined') return
    let target = null
    const topAction = document.querySelector('[data-result-top-edit]')
    const createAction = document.querySelector('[data-result-create-trigger]')
    const heading = document.getElementById('personal-results-heading')
    if (pending.kind === 'edit') {
      target = [...document.querySelectorAll('[data-result-edit-id]')].find((node) => node.getAttribute('data-result-edit-id') === String(pending.id))
        || topAction || createAction || heading
    } else if (pending.kind === 'delete') {
      if (saving) return
      target = document.querySelector('[data-result-delete]') || topAction || createAction || heading
    } else if (pending.kind === 'top') {
      target = topAction || createAction || heading
    } else {
      target = createAction || topAction || heading
    }
    pendingFocus.current = null
    if (target && typeof target.focus === 'function') target.focus()
  }, [state.loading, state.results, formOpen, editingId, saving, actionError])
  const raceTypeFallback = liveRace?.type || item.type || ''
  const isTrail = raceTypeFallback === 'trail'

  // 个人最佳（PB）子区数据：与成绩列表一起加载，保存/删除后随 load() 一起刷新。
  function loadPb() {
    const seq = ++pbSeq.current
    setPbState((prev) => ({ ...prev, loading: true, error: '' }))
    fetchResultsSummary().then(
      (summary) => {
        if (seq !== pbSeq.current) return
        setPbState({ loading: false, groups: Array.isArray(summary?.groups) ? summary.groups : [], error: '' })
      },
      (error) => {
        if (seq === pbSeq.current) setPbState((prev) => ({ ...prev, loading: false, error: error?.message || '加载个人最佳失败。' }))
      },
    )
  }

  function load() {
    const seq = ++generation.current
    setState((prev) => ({ ...prev, loading: true, error: '' }))
    fetchResults(item.raceId).then(
      (results) => {
        if (seq !== generation.current) return
        splitsLoadedRace.current = item.raceId
        setState({ loading: false, results, error: '' })
      },
      (error) => { if (seq === generation.current) setState((prev) => ({ ...prev, loading: false, error: error.message || '加载成绩记录失败。' })) },
    )
    loadPb()
  }

  useEffect(() => {
    if (session.loading) return
    if (isLoggedIn) load()
    else {
      generation.current += 1
      pbSeq.current += 1
      setState({ loading: false, results: [], error: '' })
      setPbState({ loading: false, groups: [], error: '' })
    }
    return () => { generation.current += 1 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.loading, isLoggedIn, item.raceId])

  // 装备下拉数据：登录后加载一次；失败仅给出轻提示，不阻塞成绩保存。
  useEffect(() => {
    if (session.loading || !isLoggedIn) {
      setGearItems([])
      setGearLoading(false)
      setGearError('')
      return undefined
    }
    let active = true
    setGearLoading(true)
    setGearError('')
    listGear().then(
      (data) => {
        if (!active) return
        setGearItems(gearItemsFrom(data))
      },
      (err) => {
        if (!active) return
        setGearItems([])
        setGearError(err?.message || '装备列表加载失败，请稍后重试。')
      },
    ).finally(() => { if (active) setGearLoading(false) })
    return () => { active = false }
  }, [session.loading, isLoggedIn])

  // 新建表单在赛事详情（实时数据）到达后补一次推荐。
  useEffect(() => {
    if (!formOpen || editingId || standardGroupLocked.current) return
    if (form.standardGroup) return
    const distance = officialStatsForGroup(liveRace, form.groupName).distanceKm || liveRace?.distance || ''
    const recommended = recommendStandardGroup(distance)
    if (!recommended) return
    setForm((prev) => (prev.standardGroup ? prev : { ...prev, standardGroup: recommended }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveRace, formOpen, editingId])

  // 切换赛事或登录态变化时清空分段并作废所有在途请求。
  useEffect(() => {
    splitsEpoch.current += 1
    splitsTokens.current = new Map()
    splitsByResultRef.current = {}
    splitsLoadedRace.current = ''
    setSplitsByResult({})
    setImportOpen(false)
    setImportNotice('')
    return () => { splitsEpoch.current += 1 }
  }, [item.raceId, isLoggedIn])

  // 已保存轨迹：有轨迹时拉取分段；无轨迹或记录移除时清空，不阻塞主表单。
  useEffect(() => {
    if (session.loading || !isLoggedIn || state.loading) return
    if (splitsLoadedRace.current !== item.raceId) return
    const currentIds = new Set()
    for (const record of state.results) {
      currentIds.add(record.id)
      if (record.raceId && record.raceId !== item.raceId) continue
      if (!trackFileUrl(record)) {
        clearSplits(record.id)
        continue
      }
      loadSplits(record)
    }
    for (const id of Object.keys(splitsByResultRef.current)) {
      if (!currentIds.has(id)) clearSplits(id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.results, state.loading, session.loading, isLoggedIn, item.raceId])

  function editTriggerDescriptor(recordId) {
    if (typeof document !== 'undefined') {
      const active = document.activeElement
      if (active && typeof active.closest === 'function') {
        if (active.closest('[data-result-top-edit]')) return { kind: 'top' }
        const editTrigger = active.closest('[data-result-edit-id]')
        if (editTrigger) return { kind: 'edit', id: editTrigger.getAttribute('data-result-edit-id') }
      }
    }
    return { kind: 'edit', id: recordId }
  }

  function clearTimeFieldError(field) {
    const label = field === 'gunTime' ? '枪声成绩' : '净成绩'
    setSubmittedTimeError((prev) => (prev === field ? '' : prev))
    setFormError((prev) => (prev.startsWith('请完整填写') && prev.includes(label) ? '' : prev))
  }

  function openCreate() {
    if (busy.current || creationBlocked.current) return
    setImportOpen(false)
    setImportNotice('')
    createdHere.current = false
    activeId.current = null
    baseline.current = null
    dirty.current = new Set(groups[0] ? ['groupName'] : [])
    setAutoExpandTrackId('')
    setTrackMessage('')
    setIncompleteTimes({})
    setEditingId(null)
    const initialGroup = groups[0] || ''
    standardGroupLocked.current = false
    const initialDistance = officialStatsForGroup(liveRace, initialGroup).distanceKm || liveRace?.distance || ''
    setForm({
      ...emptyResultForm(),
      raceId: item.raceId,
      raceName: liveRace?.name || item.name || '',
      raceType: raceTypeFallback,
      eventDate: liveRace?.date || item.date || '',
      groupName: initialGroup,
      standardGroup: recommendStandardGroup(initialDistance),
    })
    setFormError('')
    setRankError(null)
    setSubmittedTimeError('')
    setErrorFocusNonce(0)
    returnFocus.current = { kind: 'create' }
    setFormOpen(true)
  }

  function openEdit(record) {
    if (busy.current) return
    setImportOpen(false)
    setImportNotice('')
    createdHere.current = false
    activeId.current = record.id
    baseline.current = record
    dirty.current = new Set()
    setAutoExpandTrackId('')
    setTrackMessage('')
    setFormOpen(false)
    setEditingId(record.id)
    setIncompleteTimes({})
    standardGroupLocked.current = true
    // 历史成绩可能没有 raceType / raceId，用当前赛事详情补齐，避免编辑越野成绩时被误判为路跑。
    setForm(resultFormFromRecord(record, { raceId: item.raceId, raceType: raceTypeFallback }))
    setFormError('')
    setRankError(null)
    setSubmittedTimeError('')
    setErrorFocusNonce(0)
    returnFocus.current = editTriggerDescriptor(record.id)
  }

  function closeForm(refresh = true) {
    if (busy.current && refresh) return
    const closedId = activeId.current
    activeId.current = null
    pendingFocus.current = returnFocus.current || (closedId ? { kind: 'edit', id: closedId } : { kind: 'create' })
    returnFocus.current = null
    setFormOpen(false)
    setEditingId(null)
    setImportOpen(false)
    setImportNotice('')
    setAutoExpandTrackId('')
    setIncompleteTimes({})
    setFormError('')
    setRankError(null)
    setSubmittedTimeError('')
    setErrorFocusNonce(0)
    if (refresh) load()
  }

  // 把导入候选/来源链接写入当前表单；编辑态按 baseline 维护 dirty，确保提交时带上改动。
  function applyFieldsToForm(patch) {
    const baselineForm = baseline.current
      ? resultFormFromRecord(baseline.current, { raceId: item.raceId, raceType: raceTypeFallback })
      : null
    for (const [field, value] of Object.entries(patch)) {
      if (baselineForm && String(value ?? '') === String(baselineForm[field] ?? '')) dirty.current.delete(field)
      else dirty.current.add(field)
    }
    setForm((prev) => ({ ...prev, ...patch }))
    setFormError('')
    setRankError(null)
    setSubmittedTimeError('')
    setErrorFocusNonce(0)
  }

  function applyImport({ sourceUrl, fields }) {
    if (busy.current) return
    if (!activeId.current && !formOpen && !results.length && creationBlocked.current) return
    const patch = { ...(fields || {}) }
    const url = normalizeSourceUrl(sourceUrl)
    if (url) patch.sourceUrl = url
    if (!activeId.current && !formOpen) {
      if (results.length > 0) openEdit(results[0])
      else openCreate()
    }
    applyFieldsToForm(patch)
    setImportOpen(false)
    setImportNotice('')
  }

  function applyManualSource(sourceUrl, message = '') {
    if (busy.current) return
    if (!activeId.current && !formOpen && !results.length && creationBlocked.current) return
    const url = normalizeSourceUrl(sourceUrl)
    if (!activeId.current && !formOpen) {
      if (results.length > 0) openEdit(results[0])
      else openCreate()
    }
    if (url) applyFieldsToForm({ sourceUrl: url })
    setImportOpen(false)
    setImportNotice(message || (url ? '已保留来源链接，请手动填写其余成绩信息。' : ''))
  }

  function setField(field, value) {
    const old = baseline.current ? resultFormFromRecord(baseline.current, { raceId: item.raceId, raceType: raceTypeFallback })[field] : ''
    if (String(value ?? '') === String(old ?? '')) dirty.current.delete(field)
    else dirty.current.add(field)
    if (field === 'groupName' && !standardGroupLocked.current) {
      // 新建时按所选组别/赛事的距离自动推荐标准距离组别；编辑已有成绩时保留已保存的组别。
      const distance = officialStatsForGroup(liveRace, value).distanceKm || liveRace?.distance || ''
      const recommended = recommendStandardGroup(distance)
      const baselineGroup = baseline.current ? String(resultFormFromRecord(baseline.current, { raceId: item.raceId, raceType: raceTypeFallback }).standardGroup ?? '') : ''
      if (recommended && recommended !== baselineGroup) dirty.current.add('standardGroup')
      else dirty.current.delete('standardGroup')
      setForm((prev) => ({ ...prev, [field]: value, standardGroup: recommended }))
    } else {
      setForm((prev) => ({ ...prev, [field]: value }))
    }
    setRankError(null)
    if (field === 'gunTime' || field === 'netTime') clearTimeFieldError(field)
    if (field === 'itraScore') setFormError((prev) => (prev.startsWith('ITRA') ? '' : prev))
  }

  // 保存前校验（表单提交与 GPX 自动创建共用），避免 creationPayload 静默丢弃未通过校验的字段。
  function validateFormBeforeSave() {
    if (incompleteTimes.gunTime || incompleteTimes.netTime) {
      setSubmittedTimeError(incompleteTimes.gunTime ? 'gunTime' : 'netTime')
      setFormError(`请完整填写${incompleteTimes.gunTime ? '枪声成绩' : '净成绩'}，例如 3:45:12。`)
      setErrorFocusNonce((value) => value + 1)
      return false
    }
    setSubmittedTimeError('')
    setFormError('')
    const sourceUrlValidation = validateSourceUrl(form.sourceUrl)
    if (sourceUrlValidation) {
      setErrorFocusNonce((value) => value + 1)
      return false
    }
    const rankValidation = validateRankFields(form, isTrail)
    setRankError(rankValidation)
    if (rankValidation) {
      setErrorFocusNonce((value) => value + 1)
      return false
    }
    const itraScoreText = String(form.itraScore ?? '').trim()
    if (itraScoreText && !/^\d+$/.test(itraScoreText)) {
      setFormError('ITRA 表现分应为非负整数。')
      setErrorFocusNonce((value) => value + 1)
      return false
    }
    return true
  }

  async function submit(event) {
    event.preventDefault()
    if (busy.current || (!activeId.current && creationBlocked.current)) return
    if (!validateFormBeforeSave()) return
    // 赛事名称、比赛日期与完赛状态均由当前赛事上下文决定，表单不提供编辑入口。
    const submittedForm = {
      ...form,
      raceId: item.raceId,
      raceName: liveRace?.name || item.name || form.raceName || '',
      eventDate: liveRace?.date || item.date || form.eventDate || '',
      status: 'finished',
    }
    busy.current = true
    const seq = ++generation.current
    setSaving(true)
    setFormError('')
    try {
      if (activeId.current) {
        const payload = dirtyPayload(submittedForm, dirty.current, isTrail, raceTypeFallback, baseline.current?.updatedAt)
        await updateResult(activeId.current, submittedForm, isTrail, raceTypeFallback, payload)
      } else await createResult(submittedForm, isTrail, raceTypeFallback)
      if (seq !== generation.current) return
      closeForm(false)
      load()
    } catch (error) {
      if (seq !== generation.current) return
      if (error.code === 'conflict' && error.current) {
        setForm((prev) => mergeConflict(prev, error.current, dirty.current, { raceId: item.raceId, raceType: raceTypeFallback }))
        baseline.current = error.current
        setState((prev) => ({ ...prev, results: prev.results.map((entry) => entry.id === error.current.id ? error.current : entry) }))
        setFormError('这条成绩已在其他窗口被修改。已保留你的内容，核对后请再次保存。')
        setErrorFocusNonce((value) => value + 1)
      } else if (!activeId.current && error.status === 409) {
        // 同一赛事仅允许一条成绩：停顿在表单错误位置提示并保留已填内容，刷新列表让已有成绩可见。
        setFormError(error.message || '该赛事已有成绩记录，请直接修正已有成绩。')
        setErrorFocusNonce((value) => value + 1)
        load()
      } else {
        if (error.uncertain && !activeId.current) { creationBlocked.current = true; setCreationUncertain(true) }
        setFormError(error.message || '保存成绩失败，请稍后重试。')
        setErrorFocusNonce((value) => value + 1)
      }
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  function remove(record) {
    if (busy.current) return
    setDeleteConfirm({
      kind: 'result',
      record,
      title: '删除成绩记录',
      description: `确定删除「${record.raceName}」的这条成绩记录吗？删除后不可恢复。`,
      confirmLabel: '确认删除成绩',
    })
  }

  async function deleteRecord(record) {
    if (busy.current) return
    busy.current = true
    const seq = ++generation.current
    setSaving(true)
    setActionError('')
    try {
      await deleteResult(record.id)
      if (seq !== generation.current) return
      clearSplits(record.id)
      if (activeId.current === record.id) closeForm(false)
      // 删除成功后表单与卡片都已移除：焦点交给顶部主操作按钮（无成绩时为「记录成绩」）或标题。
      pendingFocus.current = { kind: 'top' }
      returnFocus.current = null
      load()
    } catch (error) {
      if (seq === generation.current) {
        setActionError(error.message || '删除成绩失败，请稍后重试。')
        pendingFocus.current = { kind: 'delete' }
      }
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  async function pickTrack(file) {
    if (!file || busy.current || (!activeId.current && creationBlocked.current)) return
    // Validate before creating a record, so an invalid selection has no side effects.
    // 空 MIME / application/octet-stream 的 .gpx 也允许进入后端校验，避免部分浏览器被本地拦截。
    const trackType = String(file.type || '').split(';')[0].trim().toLowerCase()
    if (file.size > 8 * 1024 * 1024 || !String(file.name || '').toLowerCase().endsWith('.gpx') || (trackType && !TRACK_CONTENT_TYPES.includes(trackType))) {
      setFormError('请选择不超过 8 MB 的 GPX 轨迹文件。')
      return
    }
    // 无当前记录时 GPX 上传会先创建成绩：必须先通过与「保存成绩」一致的校验，
    // 避免 creationPayload 静默删除非法/不完整字段后仍创建一条不一致的成绩。
    if (!activeId.current && !validateFormBeforeSave()) return
    busy.current = true
    const seq = ++generation.current
    setSaving(true)
    setFormError('')
    setTrackMessage('正在上传轨迹…')
    try {
      let id = activeId.current
      if (!id) {
        const submittedForm = { ...form, raceId: item.raceId, raceName: liveRace?.name || item.name || form.raceName || '', eventDate: liveRace?.date || item.date || form.eventDate || '', status: 'finished' }
        const payload = creationPayload(submittedForm, raceTypeFallback, incompleteTimes)
        const record = await createResult(submittedForm, true, raceTypeFallback, payload)
        if (seq !== generation.current) return
        id = record.id
        if (!id) throw new Error('成绩已保存，但页面没有拿到这条记录。请刷新后查看。')
        createdHere.current = true
        activeId.current = id
        baseline.current = record
        const savedForm = resultFormFromRecord(record, { raceId: item.raceId, raceType: raceTypeFallback })
        // 创建成功后表单与已保存内容保持一致，并清空脏标记，避免界面残留被丢弃的输入。
        dirty.current = new Set()
        setForm(savedForm)
        setRankError(null)
        setSubmittedTimeError('')
        setState((prev) => ({ ...prev, loading: false, results: [...prev.results, record] }))
        setFormOpen(false)
        setEditingId(id)
        loadPb()
        // 自动创建草稿后卡片保持展开（展示上传进度/失败提示；成功后直接看到地图与分段）。
        setAutoExpandTrackId(id)
        returnFocus.current = { kind: 'edit', id }
      }
      const data = await uploadResultTrack(id, file)
      if (seq !== generation.current) return
      if (!data.result) {
        setTrackMessage('轨迹已上传，但这页没有拿到这条成绩。请取消并刷新查看。')
        return
      }
      const record = data.result
      baseline.current = { ...baseline.current, trackKey: record.trackKey, trackName: record.trackName, trackFileUrl: record.trackFileUrl, updatedAt: record.updatedAt }
      for (const field of TRACK_FIELDS) {
        if (data.backfill?.fields?.[field]?.updated) {
          baseline.current[field] = record[field]
          dirty.current.delete(field)
        }
      }
      setForm((prev) => {
        const next = { ...prev, trackKey: record.trackKey || '', trackName: record.trackName || '' }
        for (const field of TRACK_FIELDS) if (data.backfill?.fields?.[field]?.updated) next[field] = record[field] ?? ''
        return next
      })
      setState((prev) => ({ ...prev, results: prev.results.map((entry) => entry.id === id ? record : entry) }))
      applyUploadSplits(record, data.splits !== undefined ? data.splits : data.result?.splits)
      setAutoExpandTrackId(id)
      setTrackMessage(backfillMessage(data.backfill))
    } catch (error) {
      if (seq === generation.current) {
        if (!activeId.current && error?.status === 409) {
          // 该赛事已有成绩（可能由其他窗口创建）：不新建第二条，也不把已有记录当成本次草稿上传轨迹。
          // 保留用户已填写的表单内容并提示；刷新列表后可点顶部「修正成绩」为已有成绩修改/上传轨迹。
          setTrackMessage('')
          setFormError(error.message || '该赛事已有成绩记录，请直接修正已有成绩。')
          setErrorFocusNonce((value) => value + 1)
          load()
        } else {
          if (error.uncertain && !activeId.current) { creationBlocked.current = true; setCreationUncertain(true) }
          setTrackMessage(createdHere.current ? (error.uncertain ? '成绩已创建，轨迹上传结果未知。请取消并刷新确认。' : '成绩已创建，但轨迹未上传；可选择或拖入文件重试，不会重复创建成绩。') : '')
          setFormError(error.message || '轨迹上传失败，请稍后重试。')
        }
      }
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  function removeTrack(record) {
    if (busy.current) return
    setDeleteConfirm({
      kind: 'track',
      record,
      title: '删除 GPX 轨迹',
      description: '确定删除这条成绩已上传的 GPX 轨迹吗？数值将保留。删除轨迹文件后不可恢复。',
      confirmLabel: '确认删除轨迹',
    })
  }

  async function deleteTrack(record) {
    if (busy.current) return
    busy.current = true
    const seq = ++generation.current
    setSaving(true)
    setActionError('')
    try {
      const data = await deleteResultTrack(record.id)
      if (seq !== generation.current) return
      const updated = data.result || (data.id ? data : null)
      clearSplits(record.id)
      if (activeId.current === record.id) setForm((prev) => ({ ...prev, trackKey: '', trackName: '' }))
      if (updated) setState((prev) => ({ ...prev, results: prev.results.map((entry) => entry.id === record.id ? updated : entry) }))
      else load()
    } catch (error) {
      if (seq === generation.current) setActionError(error.message || '删除轨迹失败，请稍后重试。')
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  const { loading, results, error } = state
  const groupOptions = [...new Set([
    ...(Array.isArray(liveRace?.groups) ? liveRace.groups.map((group) => (typeof group === 'string' ? group : group?.name)) : []),
    ...groups,
    form.groupName,
  ].map((name) => (typeof name === 'string' ? name.trim() : '')).filter(Boolean))]
  const editingRecord = editingId ? results.find((record) => record.id === editingId) : null
  const formProps = {
    form,
    groupOptions,
    isTrail,
    officialStats: officialStatsForGroup(liveRace, form.groupName),
    saving,
    formError,
    rankError,
    onRankInvalid: (field) => {
      const detail = validateRankFields(form, isTrail)
      const next = detail && (!field || detail.field === field)
        ? detail
        : {
            field: field || (isTrail ? 'rankOverall' : 'rankOverallGun'),
            message: '名次和人数请输入正整数。',
          }
      setRankError(next)
      setErrorFocusNonce((value) => value + 1)
    },
    trackUrl: trackMapUrl(editingRecord),
    onTimeIncompleteChange: (field, incomplete) => {
      setIncompleteTimes((prev) => ({ ...prev, [field]: incomplete }))
      clearTimeFieldError(field)
    },
    onFieldChange: setField,
    onSubmit: submit,
    onCancel: closeForm,
    onDelete: () => { if (editingRecord) remove(editingRecord) },
    actionError,
    onTrackFile: pickTrack,
    onDeleteTrack: () => { if (editingRecord) removeTrack(editingRecord) },
    trackMessage,
    splits: editingId ? splitsByResult[editingId] : null,
    onSplitsRetry: () => { if (editingRecord) loadSplits(editingRecord, { force: true }) },
    autoExpand: Boolean(editingId && autoExpandTrackId === editingId),
    editing: Boolean(editingId),
    timeErrorField: submittedTimeError,
    errorFocusKey: errorFocusNonce,
    sourceNotice: importNotice,
    gearItems,
    gearLoading,
    gearError,
    gearName: editingRecord?.gearName || '',
  }

  return (
    <section className="panel personal-panel">
      <div className="panel-h personal-result-head">
        <div className="personal-panel-heading">
          <span className="personal-panel-eyebrow"><span className="personal-panel-eyebrow-idx">01</span> PERSONAL RESULT</span>
          <h2 id="personal-results-heading" tabIndex={-1}>我的成绩</h2>
        </div>
        {!session.loading && isLoggedIn && !loading && (
          <div className="personal-result-head-actions">
            <button
              type="button"
              className="btn"
              disabled={saving}
              onClick={() => { if (!busy.current) setImportOpen(true) }}
              data-result-import-trigger
            >
              <IconDownload size={16} aria-hidden="true" /> 从成绩页导入
            </button>
            {results.length > 0 ? (
              <button type="button" className="btn primary" disabled={saving} onClick={() => openEdit(results[0])} data-result-top-edit>
                <IconEdit size={16} /> 修正成绩
              </button>
            ) : (
              <button type="button" className="btn primary" disabled={saving || creationUncertain} onClick={openCreate} data-result-create-trigger>
                <IconPlus size={16} /> 记录成绩
              </button>
            )}
          </div>
        )}
      </div>
      {importOpen && !session.loading && isLoggedIn && (
        <ResultSourceImport
          raceId={item.raceId}
          isTrail={isTrail}
          disabled={saving}
          onApply={applyImport}
          onManual={applyManualSource}
          onCancel={() => setImportOpen(false)}
          onLogin={openLogin}
        />
      )}
      {!session.loading && isLoggedIn && (
        <section className="personal-pb" aria-labelledby="personal-pb-heading">
          <div className="personal-pb-head">
            <h3 id="personal-pb-heading" className="personal-pb-title"><IconTrophy size={15} aria-hidden="true" /> 个人最佳</h3>
            <p className="personal-pb-desc">按标准距离组别取最短完赛用时（净成绩优先，缺失回退枪声成绩）；DNF、DNS、DQ 不参与。</p>
          </div>
          {pbState.loading ? (
            <div className="personal-pb-skeleton" role="status" aria-live="polite">
              <span className="personal-pb-skeleton-card" aria-hidden="true" />
              <span className="personal-pb-skeleton-card" aria-hidden="true" />
              <span className="personal-pb-skeleton-card" aria-hidden="true" />
              <span className="visually-hidden">正在加载个人最佳…</span>
            </div>
          ) : pbState.error ? (
            <div className="personal-pb-error" role="alert">
              <span>个人最佳加载失败：{pbState.error}</span>
              <button type="button" className="btn sm" onClick={loadPb}>重试</button>
            </div>
          ) : !pbState.groups.length ? (
            <p className="personal-pb-empty">暂无完赛成绩，记录一场成绩后这里会显示你的个人最佳。</p>
          ) : (
            <>
              <p className="personal-pb-note" role="note">当前成绩均为你录入或导入，未经主办方核验；每条的来源与验证状态见下方标签。</p>
              <ul className="personal-pb-list">
                {pbState.groups.map((entry) => {
                  const best = entry.best || {}
                  const timeText = best.netTime || best.gunTime || ''
                  const timeKind = best.netTime ? '净成绩' : '枪声成绩'
                  const isCurrentRace = Boolean(best.raceId) && best.raceId === item.raceId
                  const inMyRaces = Boolean(best.raceId) && myRaces.some((race) => race.raceId === best.raceId)
                  const meta = [best.eventDate, resultSourceLabel(best.source), best.verified ? '已验证' : '未验证'].filter(Boolean).join(' · ')
                  const cardBody = (
                    <>
                      <span className="personal-pb-group">{standardGroupLabel(entry.group)}</span>
                      <span className="personal-pb-race">{best.raceName || '未命名赛事'}</span>
                      <span className="personal-pb-meta">{meta}</span>
                      <span className="personal-pb-time">
                        <strong>{formatSummaryTime(timeText)}</strong>
                        <span>{timeKind}</span>
                      </span>
                      <span className="personal-pb-badges">
                        <span className={`pill ${best.verified ? 'g' : 's'}`}>{best.verified ? '已验证' : '未验证'}</span>
                        {isCurrentRace && <span className="pill g">PB</span>}
                      </span>
                    </>
                  )
                  return (
                    <li key={entry.group} className="personal-pb-item">
                      {inMyRaces ? (
                        <Link
                          className="personal-pb-card"
                          to={`/#my-race/${encodeURIComponent(best.raceId)}`}
                          aria-label={`查看 ${best.raceName || '赛事'} 的个人赛事详情${isCurrentRace ? '（本场 PB）' : ''}`}
                        >
                          {cardBody}
                        </Link>
                      ) : (
                        <div className="personal-pb-card">
                          {cardBody}
                          {best.raceId && (
                            <Link className="personal-pb-public-link" to={`/races/${encodeURIComponent(best.raceId)}`}>
                              查看公共赛事详情
                            </Link>
                          )}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </section>
      )}
      {!session.loading && !isLoggedIn ? (
        <div className="personal-result-empty">
          <IconAlert size={20} />
          <span>登录后才能查看和记录这场比赛的成绩。</span>
          <button type="button" className="btn" onClick={openLogin}>登录</button>
        </div>
      ) : (
        <>
          {formOpen && !editingId && <ResultForm {...formProps} />}

          {creationUncertain && <p className="field-error" role="alert">成绩是否已保存还不确定，请刷新成绩列表确认后再操作。</p>}
          {loading && <p role="status" aria-live="polite">正在加载成绩记录…</p>}
          {!loading && error && <p role="alert">{error}</p>}
          {!loading && !error && !results.length && (
            <p>暂无成绩记录，可点击上方「记录成绩」录入一条。</p>
          )}
          {!loading && !error && results.length > 0 && (
            <ul className="personal-result-list">
              {results.map((record) => {
                if (editingId === record.id) {
                  return (
                    <li key={record.id} className="personal-result-card personal-result-card-editing">
                      <ResultForm {...formProps} />
                    </li>
                  )
                }
                const status = resultStatusMeta(record.status)
                const isTrailRecord = isTrail || record.raceType === 'trail'
                const hasGroupName = hasResultValue(record.groupName)
                const hasBibNo = hasResultValue(record.bibNo)
                const hasGunTime = hasResultValue(record.gunTime)
                const hasNetTime = hasResultValue(record.netTime || record.finishTime)
                const ranks = rankMetrics(record, isTrailRecord)
                const hasTrailData = hasResultValue(record.netDistanceKm) || hasResultValue(record.elevationGainM)
                  || hasResultValue(record.elevationLossM) || hasResultValue(record.itraScore)
                const trackUrl = trackFileUrl(record)
                // 查看态只使用能匹配到赛事官方组别的数据：无组别或匹配不到时不显示，也不回退赛事级。
                const viewOfficial = officialStatsForGroup(liveRace, record.groupName, { requireGroup: true })
                const sourceInfo = resultSourceMeta(record)
                const recordGearId = gearSelectValue(record)
                const recordGearName = gearNameForRecord(record, gearItems)
                return (
                  <li key={record.id} className="personal-result-card">
                    <div className="personal-result-card-head">
                      <div className="personal-result-title">
                        <h3>{record.raceName || '未命名赛事'}</h3>
                        <div className="personal-result-meta">
                          {record.eventDate && (
                            <span className="personal-result-date-tag"><IconCalendar size={14} /> {record.eventDate}</span>
                          )}
                          <span className={`pill ${status.tone}`}>{status.label}</span>
                        </div>
                      </div>
                    </div>

                    {recordGearName && (
                      <div className="personal-result-gear">
                        <span className="personal-result-gear-label">装备：</span>
                        {recordGearId ? (
                          <Link
                            className="personal-result-gear-link"
                            to={`/#gear?detail=${encodeURIComponent(recordGearId)}`}
                          >
                            {recordGearName}
                          </Link>
                        ) : (
                          <span className="personal-result-gear-name">{recordGearName}</span>
                        )}
                      </div>
                    )}

                    {(hasGroupName || hasBibNo) && (
                      <section className="personal-result-section" aria-label="完赛信息与参赛组别">
                        <h4 className="personal-result-section-title">完赛信息与参赛组别</h4>
                        <div className="personal-result-fields">
                          {hasGroupName && (
                            <div className="personal-result-group">
                              <span className="personal-result-group-label">参赛组别</span>
                              <span className="personal-result-group-name">{record.groupName}</span>
                            </div>
                          )}
                          {hasBibNo && (
                            <div className="personal-result-metric">
                              <span className="personal-result-metric-label">参赛号码</span>
                              <strong className="personal-result-metric-value">{record.bibNo}</strong>
                            </div>
                          )}
                        </div>
                      </section>
                    )}

                    {(hasGunTime || hasNetTime) && (
                      <section className="personal-result-section" aria-label="成绩与时间">
                        <h4 className="personal-result-section-title">成绩与时间</h4>
                        <div className="personal-result-metrics">
                          {hasGunTime && (
                            <div className="personal-result-metric personal-result-metric-time">
                              <span className="personal-result-metric-label"><IconClock size={14} /> 枪声成绩</span>
                              <strong className="personal-result-metric-value">{record.gunTime}</strong>
                            </div>
                          )}
                          {hasNetTime && (
                            <div className="personal-result-metric personal-result-metric-time">
                              <span className="personal-result-metric-label"><IconClock size={14} /> 净成绩</span>
                              <strong className="personal-result-metric-value">{record.netTime || record.finishTime}</strong>
                            </div>
                          )}
                        </div>
                      </section>
                    )}

                    {isTrailRecord && (
                      <section className="personal-result-section" aria-label="越野数据">
                        <h4 className="personal-result-section-title">越野数据</h4>
                        {hasTrailData && (
                          <div className="personal-result-metrics personal-result-trail-metrics">
                            {hasResultValue(record.netDistanceKm) && (
                              <div className="personal-result-metric">
                                <span className="personal-result-metric-label"><IconRoute size={14} /> 净距离</span>
                                <strong className="personal-result-metric-value">{Number(record.netDistanceKm)} km</strong>
                                <OfficialHint id={`view-official-distance-${record.id}`} value={viewOfficial.distanceKm} unit="km" groupName={viewOfficial.groupName} />
                              </div>
                            )}
                            {hasResultValue(record.elevationGainM) && (
                              <div className="personal-result-metric">
                                <span className="personal-result-metric-label"><IconMountain size={14} /> 净爬升</span>
                                <strong className="personal-result-metric-value">{Number(record.elevationGainM)} m</strong>
                                <OfficialHint id={`view-official-gain-${record.id}`} value={viewOfficial.elevationGainM} unit="m" groupName={viewOfficial.groupName} />
                              </div>
                            )}
                            {hasResultValue(record.elevationLossM) && (
                              <div className="personal-result-metric">
                                <span className="personal-result-metric-label"><IconMountain size={14} /> 净下降</span>
                                <strong className="personal-result-metric-value">{Number(record.elevationLossM)} m</strong>
                                <OfficialHint id={`view-official-loss-${record.id}`} value={viewOfficial.elevationLossM} unit="m" groupName={viewOfficial.groupName} />
                              </div>
                            )}
                            {hasResultValue(record.itraScore) && (
                              <div className="personal-result-metric">
                                <span className="personal-result-metric-label">ITRA 表现分</span>
                                <strong className="personal-result-metric-value">{Number(record.itraScore)}</strong>
                              </div>
                            )}
                          </div>
                        )}
                        {trackUrl && (
                          <TrackCard
                            mode="view"
                            trackUrl={trackMapUrl(record)}
                            trackName={record.trackName}
                            hasTrack
                            downloadUrl={trackUrl}
                            downloadName={record.trackName || 'track.gpx'}
                            splits={splitsByResult[record.id]}
                            onSplitsRetry={() => loadSplits(record, { force: true })}
                          />
                        )}
                      </section>
                    )}

                    {ranks.length > 0 && (
                      <section className="personal-result-section" aria-label="名次">
                        <h4 className="personal-result-section-title">名次</h4>
                        <div className="personal-result-metrics">
                          {ranks.map(({ label, value }) => (
                            <div className="personal-result-metric" key={label}>
                              <span className="personal-result-metric-label">{label}</span>
                              <strong className="personal-result-metric-value">{value}</strong>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}

                    {sourceInfo.visible && (
                      <div className="personal-result-source" role="group" aria-label="成绩来源">
                        {sourceInfo.url ? (
                          <a
                            className="personal-result-source-link"
                            href={sourceInfo.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={sourceInfo.url}
                            aria-label={`来源：${sourceInfo.host || sourceInfo.url}（${sourceInfo.url}）`}
                          >
                            <span className="personal-result-source-label">来源：</span>{sourceInfo.host || sourceInfo.url}
                          </a>
                        ) : sourceInfo.label ? (
                          <span className="personal-result-source-text">来源：{sourceInfo.label}{sourceInfo.note ? `（${sourceInfo.note}）` : ''}</span>
                        ) : null}
                        {sourceInfo.url && sourceInfo.label && sourceInfo.source !== 'web_import' && sourceInfo.source !== 'manual' && (
                          <span className="personal-result-source-note">{sourceInfo.label}{sourceInfo.note ? `（${sourceInfo.note}）` : ''}</span>
                        )}
                        {sourceInfo.pending && <span className="pill warn">待验证</span>}
                      </div>
                    )}
                    {/* C：本人百分位（样本不足或本人无成绩时不显示，不打断卡片） */}
                    {record.raceId && (
                      <PersonalPercentile raceId={record.raceId} group={record.groupName || ''} />
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
      {/* D：完赛心得写在「我的成绩」下方（仅登录后，本人有完赛成绩才可写） */}
      {!session.loading && isLoggedIn && !loading && !error && (
        <div className="personal-review-mount">
          <RaceReviewSectionMount raceId={item.raceId} results={results} />
        </div>
      )}
      <ConfirmDialog
        open={Boolean(deleteConfirm)}
        id="race-result-confirm"
        title={deleteConfirm?.title || '确认删除'}
        description={deleteConfirm?.description || ''}
        confirmLabel={deleteConfirm?.confirmLabel || '确认删除'}
        danger
        onCancel={() => setDeleteConfirm(null)}
        onConfirm={() => {
          const pending = deleteConfirm
          setDeleteConfirm(null)
          if (!pending) return undefined
          return pending.kind === 'track' ? deleteTrack(pending.record) : deleteRecord(pending.record)
        }}
      />
    </section>
  )
}

function RacePhotos({ raceId }) {
  const { openLogin, isLoggedIn, session } = useApp()
  const [state, setState] = useState({ loading: true, photos: [], error: '' })
  const [uploading, setUploading] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [progress, setProgress] = useState(null)
  const [dragging, setDragging] = useState(false)
  const busy = useRef(false)
  const dragDepth = useRef(0)
  const panelRef = useRef(null)
  const dialogRef = useRef(null)
  const triggerRef = useRef(null)
  const restoreOnClose = useRef(false)
  const navigatePhotoRef = useRef(null)
  const [actionError, setActionError] = useState('')
  const [preview, setPreview] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const confirmOpenRef = useRef(false)
  const previewOpen = !session.loading && isLoggedIn && state.photos.some((photo) => photo.id === preview)
  confirmOpenRef.current = Boolean(deleteTarget)
  const inputId = 'race-photo-input'

  function load() {
    setState((prev) => ({ ...prev, loading: true, error: '' }))
    fetchPhotos(raceId).then(
      (photos) => setState({ loading: false, photos, error: '' }),
      (error) => setState({ loading: false, photos: [], error: error.message || '加载赛事照片失败。' }),
    )
  }

  useEffect(() => {
    if (session.loading) return
    if (isLoggedIn) load()
    else setState({ loading: false, photos: [], error: '' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.loading, isLoggedIn, raceId])

  useEffect(() => {
    setPreview(null)
  }, [raceId, isLoggedIn])

  function closePreview() {
    restoreOnClose.current = true
    setPreview(null)
  }

  useEffect(() => {
    const dialog = dialogRef.current
    if (!previewOpen || !dialog || typeof document === 'undefined') return undefined
    restoreOnClose.current = false
    dialog.querySelector('button:not(:disabled)')?.focus()
    const previousBodyOverflow = document.body.style.overflow
    const previousRootOverflow = document.documentElement ? document.documentElement.style.overflow : ''
    document.body.style.overflow = 'hidden'
    if (document.documentElement) document.documentElement.style.overflow = 'hidden'
    const onKey = (event) => {
      if (confirmOpenRef.current) return
      if (event.key === 'Escape') {
        event.preventDefault()
        closePreview()
      } else if (event.key === 'Tab') {
        const buttons = Array.from(dialog.querySelectorAll('button:not(:disabled)'))
        if (!buttons.length) return
        const index = buttons.indexOf(document.activeElement)
        if (index === -1 || (event.shiftKey && index === 0) || (!event.shiftKey && index === buttons.length - 1)) {
          event.preventDefault()
          buttons[event.shiftKey ? buttons.length - 1 : 0].focus()
        }
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault()
        navigatePhotoRef.current?.(event.key === 'ArrowLeft' ? -1 : 1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousBodyOverflow
      if (document.documentElement) document.documentElement.style.overflow = previousRootOverflow
      const active = document.activeElement
      if (restoreOnClose.current || active === document.body || dialog.contains(active)) {
        const trigger = triggerRef.current
        if (trigger?.isConnected && !trigger.disabled) trigger.focus()
        else panelRef.current?.focus()
      }
      restoreOnClose.current = false
    }
  }, [previewOpen])

  useEffect(() => {
    if (!state.loading && preview !== null && !state.photos.some((photo) => photo.id === preview)) setPreview(null)
  }, [state.loading, state.photos, preview])

  async function uploadBatch(files) {
    if (!files.length || busy.current || session.loading || !isLoggedIn || state.loading || state.error) return
    busy.current = true
    setUploading(true)
    setActionError('')
    try {
      const { succeeded, failures } = await runPhotoBatch(files, state.photos.length, {
        upload: (file) => uploadPhotoFile(raceId, file),
        onProgress: setProgress,
      })
      if (succeeded) {
        try {
          const photos = await fetchPhotos(raceId)
          setState({ loading: false, photos, error: '' })
        } catch (error) {
          setState((prev) => ({ ...prev, error: '照片列表刷新失败，请刷新页面后重试。' }))
          failures.push({ name: '刷新照片列表', reason: error.message || '加载失败，请刷新页面。' })
        }
      }
      if (failures.length) setActionError(`${failures.length} 项失败：${failures.map(({ name, reason }) => `${name}：${reason}`).join('；')}`)
    } catch (error) {
      setActionError(error.message || '照片上传失败，请稍后重试。')
    } finally {
      busy.current = false
      setUploading(false)
      setProgress(null)
    }
  }

  function pickAndUpload(event) {
    const files = Array.from(event.target.files || [])
    event.target.value = ''
    uploadBatch(files)
  }

  function handleDrag(event) {
    event.preventDefault()
    if (event.type === 'drop') {
      dragDepth.current = 0
      setDragging(false)
      if (!busy.current && !full) uploadBatch(Array.from(event.dataTransfer.files || []))
    } else if (event.type === 'dragenter') {
      dragDepth.current += 1
      if (!busy.current && !full && isLoggedIn && !loading && !error) setDragging(true)
    } else if (event.type === 'dragleave') {
      dragDepth.current = Math.max(0, dragDepth.current - 1)
      if (!dragDepth.current) setDragging(false)
    }
  }

  function remove(photo) {
    if (busy.current) return
    setDeleteTarget(photo)
  }

  async function performRemove(photo) {
    if (busy.current) return
    busy.current = true
    setDeleting(true)
    setActionError('')
    try {
      await deletePhoto(photo.id)
      setPreview(null)
      try {
        const photos = await fetchPhotos(raceId)
        setState({ loading: false, photos, error: '' })
      } catch {
        setState((prev) => ({ ...prev, error: '照片列表刷新失败，请刷新页面后重试。' }))
      }
    } catch (error) {
      setActionError(error.message || '删除照片失败，请稍后重试。')
      if (typeof document !== 'undefined') {
        const dialog = dialogRef.current
        if (dialog && !dialog.contains(document.activeElement)) {
          dialog.querySelector('.personal-photo-lightbox-close')?.focus()
        }
      }
    } finally {
      busy.current = false
      setDeleting(false)
    }
  }

  const { loading, photos, error } = state
  const full = photos.length >= MAX_PHOTOS_PER_RACE
  const previewIndex = photos.findIndex((photo) => photo.id === preview)
  const previewPhoto = previewIndex >= 0 ? photos[previewIndex] : null

  function navigatePhoto(offset) {
    if (busy.current) return
    const next = photos[previewIndex + offset]
    if (previewIndex >= 0 && next) {
      setActionError('')
      setPreview(next.id)
    }
  }
  navigatePhotoRef.current = navigatePhoto

  return (
    <section ref={panelRef} tabIndex={-1} className={`panel personal-panel${dragging ? ' personal-photo-dragging' : ''}`} onDragEnter={handleDrag} onDragOver={handleDrag} onDragLeave={handleDrag} onDrop={handleDrag}>
      <div className="panel-h personal-result-head">
        <div className="personal-panel-heading">
          <span className="personal-panel-eyebrow"><span className="personal-panel-eyebrow-idx">03</span> RACE ALBUM</span>
          <h2><IconImage size={16} /> 赛事照片</h2>
        </div>
        {!session.loading && isLoggedIn && (
          <label htmlFor={inputId} className="btn primary personal-photo-upload-btn">
            <IconCamera size={16} aria-hidden="true" /> {uploading ? '上传中…' : full ? '本场已达 20 张上限' : '上传照片'}
            <input
              id={inputId}
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="visually-hidden-input"
              aria-label="上传赛事照片"
              disabled={uploading || deleting || full || loading || !!error}
              onChange={pickAndUpload}
            />
          </label>
        )}
      </div>
      {!session.loading && !isLoggedIn ? (
        <div className="personal-result-empty">
          <IconAlert size={20} />
          <span>登录后才能上传和查看这场比赛的照片。</span>
          <button type="button" className="btn" onClick={openLogin}>登录</button>
        </div>
      ) : (
        <>
          {uploading && progress && <p role="status" aria-live="polite">正在{progress.phase}第 {progress.current} / {progress.total} 张照片…</p>}
          {dragging && <p>松开以上传照片</p>}
          {actionError && <p className="field-error" role="alert">{actionError}</p>}
          {loading && <p role="status" aria-live="polite">正在加载赛事照片…</p>}
          {!loading && error && <p role="alert">{error}</p>}
          {!loading && !error && !photos.length && (
            <p>暂无照片，可点击上方「上传照片」添加一张。</p>
          )}
          {!loading && !error && photos.length > 0 && (
            <ul className="personal-photo-grid">
              {photos.map((photo, index) => (
                <li key={photo.id} className="personal-photo-cell">
                  <button
                    type="button"
                    className="personal-photo-thumb"
                    onClick={(event) => { if (!busy.current) { triggerRef.current = event.currentTarget; setActionError(''); setPreview(photo.id) } }}
                    disabled={uploading || deleting}
                    aria-label={`查看第 ${index + 1} 张照片`}
                  >
                    <img
                      src={photo.fileUrl}
                      alt={`赛事照片 ${index + 1}/${photos.length}`}
                      loading="lazy"
                      decoding="async"
                      width={320}
                      height={320}
                    />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {previewOpen && previewPhoto && (
        <div ref={dialogRef} className="personal-photo-lightbox" role="dialog" aria-modal="true" aria-label="查看照片" onClick={closePreview}>
          <button type="button" className="personal-photo-lightbox-close" aria-label="关闭大图">
            <IconX size={20} />
          </button>
          <img
            src={previewPhoto.fileUrl}
            alt={`赛事照片 ${previewIndex + 1}/${photos.length} 大图`}
            decoding="async"
            onClick={(event) => event.stopPropagation()}
          />
          <div className="personal-photo-lightbox-actions" onClick={(event) => event.stopPropagation()}>
            <div className="personal-photo-lightbox-navigation">
              <button type="button" className="btn" disabled={uploading || deleting || previewIndex <= 0} onClick={() => navigatePhoto(-1)}>上一张</button>
              <span aria-live="polite">{previewIndex + 1} / {photos.length}</span>
              <button type="button" className="btn" disabled={uploading || deleting || previewIndex >= photos.length - 1} onClick={() => navigatePhoto(1)}>下一张</button>
            </div>
            <button type="button" className="btn danger" disabled={uploading || deleting} onClick={() => remove(previewPhoto)}>
              <IconTrash size={16} /> 删除这张照片
            </button>
            {actionError && <p className="personal-photo-lightbox-error" role="alert">{actionError}</p>}
          </div>
        </div>
      )}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        id="race-photo-confirm"
        title="删除这张照片"
        description="确定删除这张照片吗？删除后不可恢复。"
        confirmLabel="确认删除照片"
        danger
        restoreFocusOnConfirm={false}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          const photo = deleteTarget
          setDeleteTarget(null)
          return photo ? performRemove(photo) : undefined
        }}
      />
    </section>
  )
}
