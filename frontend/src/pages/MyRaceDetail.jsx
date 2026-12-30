import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { request } from '../api.jsx'
import { useApp } from '../context/AppContext'
import { IconAlert, IconCamera, IconCalendar, IconClock, IconEdit, IconImage, IconMountain, IconPlus, IconRoute, IconTrash, IconX } from '../components/Icons'
import ResultTimePicker from '../components/ResultTimePicker'
import Dropdown from '../components/Dropdown'
import TrackMap from '../components/TrackMap'
import {
  createResult,
  deleteResult,
  deleteResultTrack,
  emptyResultForm,
  fetchResults,
  resultStatusMeta,
  resultFormFromRecord,
  trackFileUrl,
  updateResult,
  uploadResultTrack,
  TRACK_ACCEPT,
  TRACK_CONTENT_TYPES,
} from '../data/results'
import { trackMapUrl } from '../data/gpx'
import { hasResultValue, rankMetrics, ROAD_RANK_GROUPS, TRAIL_RANK_GROUPS, validateRanks } from '../data/resultPresentation'
import { officialStatsForGroup } from '../data/raceOfficialStats'
import { TRACK_FIELDS, backfillMessage, creationPayload, dirtyPayload, mergeConflict } from '../data/resultDraft'
import { runPhotoBatch } from '../data/photoBatch'
import {
  MAX_PHOTOS_PER_RACE,
  deletePhoto,
  fetchPhotos,
  uploadPhotoFile,
} from '../data/photos'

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
  const [liveRace, setLiveRace] = useState(null)

  useEffect(() => {
    let active = true
    request('races/' + encodeURIComponent(item.raceId)).then(
      (race) => { if (active && race && typeof race === 'object') setLiveRace(race) },
      () => {},
    )
    return () => { active = false }
  }, [item.raceId])

  return (
    <>
      <div className="crumb"><Link to="/#my-races">我的赛事</Link><span>/</span><span className="now">个人赛事详情</span></div>
      <section className="hero-card personal-race-hero">
        <span className="eyebrow">我的赛事 · 个人记录</span>
        <h1>{liveRace?.name || item.name || '赛事详情暂不可用'}</h1>
        <p>{[liveRace?.date || item.date, liveRace?.location || item.location].filter(Boolean).join(' · ') || '赛事日期和地点待公布'}</p>
        <div className="personal-race-links">
          <Link className="btn ghost" to="/#my-races">返回我的赛事</Link>
          <Link className="btn ghost" to={`/races/${encodeURIComponent(item.raceId)}`}>查看公共赛事详情</Link>
        </div>
      </section>
      <RaceResults item={item} liveRace={liveRace} groups={groups} />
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
  onTrackFile,
  trackMessage,
}) {
  const stats = officialStats || {}
  return (
    <form className="personal-result-form" onSubmit={onSubmit}>
      <fieldset disabled={saving} className="personal-result-edit-fields">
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
        </div>
      </section>

      <section className="personal-result-section" aria-labelledby="result-section-time">
        <h3 id="result-section-time" className="personal-result-section-title">成绩与时间</h3>
        <div className="personal-result-fields">
          <ResultTimePicker
            id="result-gun-time"
            label="枪声成绩"
            value={form.gunTime}
            onChange={(value) => onFieldChange('gunTime', value)}
            onIncompleteChange={(incomplete) => onTimeIncompleteChange('gunTime', incomplete)}
          />
          <ResultTimePicker
            id="result-net-time"
            label="净成绩"
            value={form.netTime}
            onChange={(value) => onFieldChange('netTime', value)}
            onIncompleteChange={(incomplete) => onTimeIncompleteChange('netTime', incomplete)}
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
                value={form.itraScore}
                onChange={(event) => onFieldChange('itraScore', event.target.value)}
                placeholder="非负整数"
              />
            </div>
            <div className="field-block personal-result-track-status">
              <span className="personal-result-metric-label"><IconRoute size={13} /> GPX 轨迹</span>
              <span className="personal-result-official-hint">
                {form.trackName ? `已上传：${form.trackName}` : '尚未上传轨迹'}
              </span>
              <div className="personal-result-track-upload" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); if (!saving) onTrackFile(event.dataTransfer.files?.[0]) }}>
                <label className="btn personal-result-upload-btn">
                  {saving ? '处理中…' : '选择或拖入 GPX 文件上传 / 替换'}
                  <input type="file" accept={TRACK_ACCEPT} className="visually-hidden-input" disabled={saving} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; onTrackFile(file) }} />
                </label>
              </div>
              <p>上传立即生效，取消不会撤销轨迹和回填。新成绩会自动创建，取消后仍保留。</p>
              {trackMessage && <p role="status">{trackMessage}</p>}
              {form.trackName && trackUrl && <TrackMap trackUrl={trackUrl} trackName={form.trackName} defaultOpen={false} />}
            </div>
          </div>
        </section>
      )}

      <section className="personal-result-section" aria-labelledby="result-section-rank" onInvalid={(event) => { event.preventDefault(); onRankInvalid() }}>
        <h3 id="result-section-rank" className="personal-result-section-title">名次</h3>
        {(isTrail ? TRAIL_RANK_GROUPS : ROAD_RANK_GROUPS).map((group) => (
          <div className="personal-result-rank-group" key={group.label}>
            {!isTrail && <h4 className="personal-result-rank-heading">{group.label}</h4>}
            <div className="personal-result-fields">
              {group.fields.map(([field, label]) => (
                <div className="field-block" key={field}>
                  <label htmlFor={`result-${field}`}>{label}</label>
                  <input id={`result-${field}`} type="number" min={1} step={1} inputMode="numeric"
                    value={form[field]} onChange={(event) => onFieldChange(field, event.target.value)}
                    placeholder={field.startsWith('total') ? '请输入总人数（可空）' : '请输入名次（可空）'} />
                </div>
              ))}
            </div>
          </div>
        ))}
        {rankError && <p className="field-error" role="alert">{rankError}</p>}
      </section>

      <section className="personal-result-section personal-result-section-actions" aria-label="备注与操作">
        <div className="personal-result-fields">
          <div className="field-block personal-result-notes">
            <label htmlFor="result-notes">备注</label>
            <textarea
              id="result-notes"
              value={form.notes}
              onChange={(event) => onFieldChange('notes', event.target.value)}
              rows={3}
              maxLength={1000}
            />
          </div>
          {formError && <p className="field-error" role="alert">{formError}</p>}
          <div className="personal-result-actions">
            <button type="submit" className="btn primary" disabled={saving}>{saving ? '保存中…' : '保存成绩'}</button>
            <button type="button" className="btn" onClick={onCancel} disabled={saving}>取消</button>
          </div>
        </div>
      </section>
      </fieldset>
    </form>
  )
}

function RaceResults({ item, liveRace, groups }) {
  const { openLogin, isLoggedIn, session } = useApp()
  const [state, setState] = useState({ loading: true, results: [], error: '' })
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(emptyResultForm)
  const [formError, setFormError] = useState('')
  const [rankError, setRankError] = useState('')
  const [incompleteTimes, setIncompleteTimes] = useState({})
  const [saving, setSaving] = useState(false)
  const [actionError, setActionError] = useState('')
  const [trackMessage, setTrackMessage] = useState('')
  const [creationUncertain, setCreationUncertain] = useState(false)
  const creationBlocked = useRef(false)
  const createdHere = useRef(false)
  const baseline = useRef(null)
  const dirty = useRef(new Set())
  const busy = useRef(false)
  const generation = useRef(0)
  const activeId = useRef(null)
  useEffect(() => () => { generation.current += 1 }, [])
  const raceTypeFallback = liveRace?.type || item.type || ''
  const isTrail = raceTypeFallback === 'trail'

  function load() {
    const seq = ++generation.current
    setState((prev) => ({ ...prev, loading: true, error: '' }))
    fetchResults(item.raceId).then(
      (results) => { if (seq === generation.current) setState({ loading: false, results, error: '' }) },
      (error) => { if (seq === generation.current) setState((prev) => ({ ...prev, loading: false, error: error.message || '加载成绩记录失败。' })) },
    )
  }

  useEffect(() => {
    if (session.loading) return
    if (isLoggedIn) load()
    else { generation.current += 1; setState({ loading: false, results: [], error: '' }) }
    return () => { generation.current += 1 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.loading, isLoggedIn, item.raceId])

  function openCreate() {
    if (busy.current || creationBlocked.current) return
    createdHere.current = false
    activeId.current = null
    baseline.current = null
    dirty.current = new Set(groups[0] ? ['groupName'] : [])
    setTrackMessage('')
    setIncompleteTimes({})
    setEditingId(null)
    setForm({
      ...emptyResultForm(),
      raceId: item.raceId,
      raceName: liveRace?.name || item.name || '',
      raceType: raceTypeFallback,
      eventDate: liveRace?.date || item.date || '',
      groupName: groups[0] || '',
    })
    setFormError('')
    setRankError('')
    setFormOpen(true)
  }

  function openEdit(record) {
    if (busy.current) return
    createdHere.current = false
    activeId.current = record.id
    baseline.current = record
    dirty.current = new Set()
    setTrackMessage('')
    setFormOpen(false)
    setEditingId(record.id)
    setIncompleteTimes({})
    // 历史成绩可能没有 raceType / raceId，用当前赛事详情补齐，避免编辑越野成绩时被误判为路跑。
    setForm(resultFormFromRecord(record, { raceId: item.raceId, raceType: raceTypeFallback }))
    setFormError('')
    setRankError('')
  }

  function closeForm(refresh = true) {
    if (busy.current && refresh) return
    activeId.current = null
    setFormOpen(false)
    setEditingId(null)
    setIncompleteTimes({})
    setFormError('')
    if (refresh) load()
  }

  function setField(field, value) {
    const old = baseline.current ? resultFormFromRecord(baseline.current, { raceId: item.raceId, raceType: raceTypeFallback })[field] : ''
    if (String(value ?? '') === String(old ?? '')) dirty.current.delete(field)
    else dirty.current.add(field)
    setForm((prev) => ({ ...prev, [field]: value }))
    setRankError('')
  }

  async function submit(event) {
    event.preventDefault()
    if (busy.current || (!activeId.current && creationBlocked.current)) return
    if (incompleteTimes.gunTime || incompleteTimes.netTime) {
      setFormError(`请完整填写${incompleteTimes.gunTime ? '枪声成绩' : '净成绩'}的小时、分钟和秒。`)
      return
    }
    const rankValidation = validateRanks(form, isTrail)
    setRankError(rankValidation)
    if (rankValidation) return
    const itraScoreText = String(form.itraScore ?? '').trim()
    if (itraScoreText && !/^\d+$/.test(itraScoreText)) {
      setFormError('ITRA 表现分应为非负整数。')
      return
    }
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
        setFormError('成绩已在其他地方更新，已保留您的修改，请检查后再次保存。')
      } else {
        if (error.uncertain && !activeId.current) { creationBlocked.current = true; setCreationUncertain(true) }
        setFormError(error.message || '保存成绩失败，请稍后重试。')
      }
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  async function remove(record) {
    if (busy.current || !window.confirm(`确定删除「${record.raceName}」的这条成绩记录吗？`)) return
    busy.current = true
    const seq = ++generation.current
    setSaving(true)
    setActionError('')
    try {
      await deleteResult(record.id)
      if (seq !== generation.current) return
      if (activeId.current === record.id) closeForm(false)
      load()
    } catch (error) {
      if (seq === generation.current) setActionError(error.message || '删除成绩失败，请稍后重试。')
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
    busy.current = true
    const seq = ++generation.current
    setSaving(true)
    setFormError('')
    setTrackMessage('正在上传轨迹…')
    let created = false
    try {
      let id = activeId.current
      if (!id) {
        const submittedForm = { ...form, raceId: item.raceId, raceName: liveRace?.name || item.name || form.raceName || '', eventDate: liveRace?.date || item.date || form.eventDate || '', status: 'finished' }
        const payload = creationPayload(submittedForm, raceTypeFallback, incompleteTimes)
        const record = await createResult(submittedForm, true, raceTypeFallback, payload)
        if (seq !== generation.current) return
        id = record.id
        if (!id) throw new Error('创建成绩后未返回记录 ID，请刷新后检查。')
        created = true
        createdHere.current = true
        activeId.current = id
        baseline.current = record
        const savedForm = resultFormFromRecord(record, { raceId: item.raceId, raceType: raceTypeFallback })
        for (const key of dirty.current) {
          if (String(form[key] ?? '') === String(savedForm[key] ?? '')) dirty.current.delete(key)
        }
        setState((prev) => ({ ...prev, loading: false, results: [...prev.results, record] }))
        setFormOpen(false)
        setEditingId(id)
      }
      const data = await uploadResultTrack(id, file)
      if (seq !== generation.current) return
      if (!data.result) {
        setTrackMessage('上传请求已成功，但服务器未返回成绩；请取消并刷新，确认轨迹和数值。')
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
      setTrackMessage(`${created ? '成绩已自动创建，取消后仍保留。' : ''}${backfillMessage(data.backfill)}`)
    } catch (error) {
      if (seq === generation.current) {
        if (error.uncertain && !activeId.current) { creationBlocked.current = true; setCreationUncertain(true) }
        setTrackMessage(createdHere.current ? (error.uncertain ? '成绩已创建，轨迹上传结果未知；取消并刷新确认，不会重复创建成绩。' : '成绩已创建，但轨迹未上传；可选择或拖入文件重试，不会重复创建成绩。') : '')
        setFormError(error.message || '轨迹上传失败，请稍后重试。')
      }
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  async function removeTrack(record) {
    if (busy.current || !window.confirm('确定删除这条成绩已上传的 GPX 轨迹吗？数值将保留。')) return
    busy.current = true
    const seq = ++generation.current
    setSaving(true)
    setActionError('')
    try {
      const data = await deleteResultTrack(record.id)
      if (seq !== generation.current) return
      const updated = data.result || (data.id ? data : null)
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
    onRankInvalid: () => setRankError('名次和人数请输入正整数。'),
    trackUrl: trackMapUrl(editingRecord),
    onTimeIncompleteChange: (field, incomplete) => setIncompleteTimes((prev) => ({ ...prev, [field]: incomplete })),
    onFieldChange: setField,
    onSubmit: submit,
    onCancel: closeForm,
    onTrackFile: pickTrack,
    trackMessage,
  }

  return (
    <section className="panel personal-panel">
      <div className="panel-h personal-result-head">
        <div className="personal-panel-heading">
          <span className="personal-panel-eyebrow"><span className="personal-panel-eyebrow-idx">01</span> PERSONAL RESULT</span>
          <h2>我的成绩</h2>
        </div>
        {!session.loading && isLoggedIn && !loading && (
          results.length > 0 ? (
            <button type="button" className="btn primary" disabled={saving} onClick={() => openEdit(results[0])}>
              <IconEdit size={16} /> 修正成绩
            </button>
          ) : (
            <button type="button" className="btn primary" disabled={saving || creationUncertain} onClick={openCreate}>
              <IconPlus size={16} /> 记录成绩
            </button>
          )
        )}
      </div>
      {!session.loading && !isLoggedIn ? (
        <div className="personal-result-empty">
          <IconAlert size={20} />
          <span>登录后才能查看和记录这场比赛的成绩。</span>
          <button type="button" className="btn" onClick={openLogin}>登录</button>
        </div>
      ) : (
        <>
          {formOpen && !editingId && <ResultForm {...formProps} />}

          {creationUncertain && <p className="field-error" role="alert">创建结果未知，请刷新并检查成绩列表，确认后再操作。</p>}
          {actionError && <p className="field-error" role="alert">{actionError}</p>}
          {loading && <p>正在加载成绩记录…</p>}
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
                return (
                  <li key={record.id} className="personal-result-card">
                    <div className="personal-result-card-head">
                      <div className="personal-result-title">
                        <h3>{record.raceName || '未命名赛事'}</h3>
                        <div className="personal-result-meta">
                          {record.eventDate && <span><IconCalendar size={14} /> {record.eventDate}</span>}
                        </div>
                      </div>
                      <span className={`pill ${status.tone}`}>{status.label}</span>
                    </div>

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
                              </div>
                            )}
                            {hasResultValue(record.elevationGainM) && (
                              <div className="personal-result-metric">
                                <span className="personal-result-metric-label"><IconMountain size={14} /> 净爬升</span>
                                <strong className="personal-result-metric-value">{Number(record.elevationGainM)} m</strong>
                              </div>
                            )}
                            {hasResultValue(record.elevationLossM) && (
                              <div className="personal-result-metric">
                                <span className="personal-result-metric-label"><IconMountain size={14} /> 净下降</span>
                                <strong className="personal-result-metric-value">{Number(record.elevationLossM)} m</strong>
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
                          <div className="personal-result-track-status">
                            <span className="personal-result-metric-label"><IconRoute size={14} /> GPX 轨迹</span>
                            <div className="personal-result-track-actions">
                              <a className="btn" href={trackUrl} download={record.trackName || 'track.gpx'}>
                                <IconRoute size={14} /> {record.trackName || '下载轨迹'}
                              </a>
                              <button
                                type="button"
                                className="btn danger"
                                onClick={() => removeTrack(record)}
                                disabled={saving}
                                aria-label="删除轨迹文件"
                              >
                                <IconTrash size={14} />
                              </button>
                            </div>
                          </div>
                        )}
                        {trackUrl && <TrackMap trackUrl={trackMapUrl(record)} trackName={record.trackName} defaultOpen />}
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

                    <section className="personal-result-section personal-result-section-actions" aria-label="备注与操作">
                      {record.notes && <p className="personal-result-notes-text">备注：{record.notes}</p>}
                      <div className="personal-result-item-actions">
                        <button type="button" className="btn" onClick={() => openEdit(record)}>
                          <IconEdit size={16} /> 编辑
                        </button>
                        <button type="button" className="btn danger" onClick={() => remove(record)}>
                          <IconTrash size={16} /> 删除
                        </button>
                      </div>
                    </section>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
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
  const [actionError, setActionError] = useState('')
  const [preview, setPreview] = useState(null)
  const previewOpen = !session.loading && isLoggedIn && state.photos.some((photo) => photo.id === preview)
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
    if (!previewOpen || !dialog) return
    restoreOnClose.current = false
    dialog.querySelector('button:not(:disabled)')?.focus()
    const onKey = (event) => {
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
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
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

  async function remove(photo) {
    if (busy.current) return
    if (!window.confirm('确定删除这张照片吗？删除后不可恢复。')) return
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

  return (
    <section ref={panelRef} tabIndex={-1} className={`panel personal-panel${dragging ? ' personal-photo-dragging' : ''}`} onDragEnter={handleDrag} onDragOver={handleDrag} onDragLeave={handleDrag} onDrop={handleDrag}>
      <div className="panel-h personal-result-head">
        <div className="personal-panel-heading">
          <span className="personal-panel-eyebrow"><span className="personal-panel-eyebrow-idx">02</span> RACE ALBUM</span>
          <h2><IconImage size={16} /> 赛事照片</h2>
        </div>
        {!session.loading && isLoggedIn && (
          <span className="btn primary personal-photo-upload-btn">
            <IconCamera size={16} /> {uploading ? `${progress?.phase || '处理'}第 ${progress?.current || 1} / ${progress?.total || 1} 张…` : full ? '照片已满' : '上传照片'}
            <input
              id={inputId}
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="visually-hidden-input"
              disabled={uploading || deleting || full || loading || !!error}
              onChange={pickAndUpload}
            />
          </span>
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
          {uploading && progress && <p role="status">正在{progress.phase}第 {progress.current} / {progress.total} 张照片…</p>}
          {dragging && <p>松开以上传照片</p>}
          {actionError && <p className="field-error" role="alert">{actionError}</p>}
          {loading && <p>正在加载赛事照片…</p>}
          {!loading && error && <p role="alert">{error}</p>}
          {!loading && !error && !photos.length && (
            <p>暂无照片，可点击上方「上传照片」添加一张。</p>
          )}
          {!loading && !error && photos.length > 0 && (
            <ul className="personal-photo-grid">
              {photos.map((photo) => (
                <li key={photo.id} className="personal-photo-cell">
                  <button
                    type="button"
                    className="personal-photo-thumb"
                    onClick={(event) => { if (!busy.current) { triggerRef.current = event.currentTarget; setActionError(''); setPreview(photo.id) } }}
                    disabled={uploading || deleting}
                    aria-label={`查看第 ${photos.indexOf(photo) + 1} 张照片`}
                  >
                    <img src={photo.fileUrl} alt="赛事照片" loading="lazy" />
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
          <img src={previewPhoto.fileUrl} alt="赛事照片大图" onClick={(event) => event.stopPropagation()} />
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
    </section>
  )
}
