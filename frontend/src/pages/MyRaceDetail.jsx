import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { request } from '../api.jsx'
import { useApp } from '../context/AppContext'
import { IconAlert, IconCamera, IconCalendar, IconClock, IconEdit, IconImage, IconMountain, IconPlus, IconRoute, IconTrash, IconX } from '../components/Icons'
import {
  createResult,
  deleteResult,
  deleteResultTrack,
  emptyResultForm,
  fetchResults,
  formatRank,
  resultStatusMeta,
  resultFormFromRecord,
  trackFileUrl,
  updateResult,
  uploadResultTrack,
  RESULT_STATUSES,
  TRACK_ACCEPT,
} from '../data/results'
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

function RaceResults({ item, liveRace, groups }) {
  const { openLogin, isLoggedIn, session } = useApp()
  const [state, setState] = useState({ loading: true, results: [], error: '' })
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(emptyResultForm)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [actionError, setActionError] = useState('')
  const [uploadingTrackId, setUploadingTrackId] = useState('')
  const isTrail = (liveRace?.type || item.type) === 'trail'

  function load() {
    setState((prev) => ({ ...prev, loading: true, error: '' }))
    fetchResults(item.raceId).then(
      (results) => setState({ loading: false, results, error: '' }),
      (error) => setState({ loading: false, results: [], error: error.message || '加载成绩记录失败。' }),
    )
  }

  useEffect(() => {
    if (session.loading) return
    if (isLoggedIn) load()
    else setState({ loading: false, results: [], error: '' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.loading, isLoggedIn, item.raceId])

  function openCreate() {
    setEditingId(null)
    setForm({
      ...emptyResultForm(),
      raceId: item.raceId,
      raceName: liveRace?.name || item.name || '',
      raceType: liveRace?.type || item.type || '',
      eventDate: liveRace?.date || item.date || '',
      groupName: groups[0] || '',
    })
    setFormError('')
    setFormOpen(true)
  }

  function openEdit(record) {
    setEditingId(record.id)
    setForm(resultFormFromRecord(record))
    setFormError('')
    setFormOpen(true)
  }

  function closeForm() {
    setFormOpen(false)
    setFormError('')
  }

  function setField(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }))
  }

  async function submit(event) {
    event.preventDefault()
    if (saving) return
    const itraScoreText = String(form.itraScore ?? '').trim()
    if (itraScoreText && !/^\d+$/.test(itraScoreText)) {
      setFormError('ITRA 表现分应为非负整数。')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      if (editingId) await updateResult(editingId, form, isTrail)
      else await createResult(form, isTrail)
      setFormOpen(false)
      load()
    } catch (error) {
      setFormError(error.message || '保存成绩失败，请稍后重试。')
    } finally {
      setSaving(false)
    }
  }

  async function remove(record) {
    if (!window.confirm(`确定删除「${record.raceName}」的这条成绩记录吗？`)) return
    setActionError('')
    try {
      await deleteResult(record.id)
      load()
    } catch (error) {
      setActionError(error.message || '删除成绩失败，请稍后重试。')
    }
  }

  async function pickTrack(resultId, event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setUploadingTrackId(resultId)
    setActionError('')
    try {
      await uploadResultTrack(resultId, file)
      load()
    } catch (error) {
      setActionError(error.message || '轨迹上传失败，请稍后重试。')
    } finally {
      setUploadingTrackId('')
    }
  }

  async function removeTrack(record) {
    if (!window.confirm('确定删除这条成绩已上传的 GPX 轨迹吗？')) return
    setActionError('')
    try {
      await deleteResultTrack(record.id)
      load()
    } catch (error) {
      setActionError(error.message || '删除轨迹失败，请稍后重试。')
    }
  }

  const { loading, results, error } = state

  return (
    <section className="panel personal-panel">
      <div className="panel-h personal-result-head">
        <div>
          <h2>我的成绩</h2>
          <p>成绩仅自己可见，由本人手动录入，不会公开展示，也不做姓名或身份证号匹配。</p>
        </div>
        {!session.loading && isLoggedIn && (
          <button type="button" className="btn primary" onClick={openCreate}>
            <IconPlus size={16} /> 添加成绩
          </button>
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
          {formOpen && (
            <form className="personal-result-form" onSubmit={submit}>
              <div className="field-block">
                <label htmlFor="result-race-name">赛事名称 <span className="required">*</span></label>
                <input
                  id="result-race-name"
                  value={form.raceName}
                  onChange={(event) => setField('raceName', event.target.value)}
                  maxLength={100}
                  placeholder="例如 XX 百公里越野赛"
                  required
                />
              </div>
              <div className="field-block">
                <label htmlFor="result-event-date">比赛日期（可选）</label>
                <input
                  id="result-event-date"
                  type="date"
                  value={form.eventDate}
                  onChange={(event) => setField('eventDate', event.target.value)}
                />
              </div>
              <div className="field-block">
                <label htmlFor="result-group">组别（可选）</label>
                <input
                  id="result-group"
                  value={form.groupName}
                  onChange={(event) => setField('groupName', event.target.value)}
                  maxLength={50}
                  placeholder="例如 100KM 组"
                />
              </div>
              <div className="field-block">
                <label htmlFor="result-bib">参赛号码（可选）</label>
                <input
                  id="result-bib"
                  value={form.bibNo}
                  onChange={(event) => setField('bibNo', event.target.value)}
                  maxLength={20}
                />
              </div>
              <div className="field-block">
                <label htmlFor="result-gun-time">枪声成绩（可选）</label>
                <input
                  id="result-gun-time"
                  value={form.gunTime}
                  onChange={(event) => setField('gunTime', event.target.value)}
                  placeholder="例如 04:35:00"
                  maxLength={10}
                />
              </div>
              <div className="field-block">
                <label htmlFor="result-net-time">净成绩（可选）</label>
                <input
                  id="result-net-time"
                  value={form.netTime}
                  onChange={(event) => setField('netTime', event.target.value)}
                  placeholder="例如 04:30:00"
                  maxLength={10}
                />
              </div>
              {isTrail && (
                <>
                  <div className="field-block">
                    <label htmlFor="result-net-distance"><IconRoute size={13} /> 净距离 km（可选）</label>
                    <input
                      id="result-net-distance"
                      type="number"
                      min={0}
                      max={1000}
                      step="0.01"
                      value={form.netDistanceKm}
                      onChange={(event) => setField('netDistanceKm', event.target.value)}
                      placeholder="例如 102.50"
                    />
                  </div>
                  <div className="field-block">
                    <label htmlFor="result-elevation-gain"><IconMountain size={13} /> 净爬升 m（可选）</label>
                    <input
                      id="result-elevation-gain"
                      type="number"
                      min={0}
                      max={50000}
                      step="1"
                      value={form.elevationGainM}
                      onChange={(event) => setField('elevationGainM', event.target.value)}
                      placeholder="例如 5200"
                    />
                  </div>
                  <div className="field-block">
                    <label htmlFor="result-elevation-loss"><IconMountain size={13} /> 净下降 m（可选）</label>
                    <input
                      id="result-elevation-loss"
                      type="number"
                      min={0}
                      max={50000}
                      step="1"
                      value={form.elevationLossM}
                      onChange={(event) => setField('elevationLossM', event.target.value)}
                      placeholder="例如 5180"
                    />
                  </div>
                  <div className="field-block">
                    <label htmlFor="result-itra-score">ITRA 表现分（可选）</label>
                    <input
                      id="result-itra-score"
                      type="number"
                      min={0}
                      step="1"
                      inputMode="numeric"
                      value={form.itraScore}
                      onChange={(event) => setField('itraScore', event.target.value)}
                      placeholder="非负整数"
                    />
                  </div>
                </>
              )}
              <div className="field-block">
                <label htmlFor="result-rank-overall">总名次（可选）</label>
                <input
                  id="result-rank-overall"
                  type="number"
                  min={1}
                  value={form.rankOverall}
                  onChange={(event) => setField('rankOverall', event.target.value)}
                />
              </div>
              <div className="field-block">
                <label htmlFor="result-rank-gender">性别名次（可选）</label>
                <input
                  id="result-rank-gender"
                  type="number"
                  min={1}
                  value={form.rankGender}
                  onChange={(event) => setField('rankGender', event.target.value)}
                />
              </div>
              <div className="field-block">
                <label htmlFor="result-rank-group">组别名次（可选）</label>
                <input
                  id="result-rank-group"
                  type="number"
                  min={1}
                  value={form.rankGroup}
                  onChange={(event) => setField('rankGroup', event.target.value)}
                />
              </div>
              <div className="field-block">
                <label htmlFor="result-status">完赛状态</label>
                <select
                  id="result-status"
                  value={form.status}
                  onChange={(event) => setField('status', event.target.value)}
                >
                  {RESULT_STATUSES.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}
                </select>
              </div>
              <div className="field-block personal-result-notes">
                <label htmlFor="result-notes">备注（可选）</label>
                <textarea
                  id="result-notes"
                  value={form.notes}
                  onChange={(event) => setField('notes', event.target.value)}
                  rows={3}
                  maxLength={1000}
                />
              </div>
              {formError && <p className="field-error" role="alert">{formError}</p>}
              <div className="personal-result-actions">
                <button type="submit" className="btn primary" disabled={saving}>{saving ? '保存中…' : '保存成绩'}</button>
                <button type="button" className="btn" onClick={closeForm} disabled={saving}>取消</button>
              </div>
            </form>
          )}

          {actionError && <p className="field-error" role="alert">{actionError}</p>}
          {loading && <p>正在加载成绩记录…</p>}
          {!loading && error && <p role="alert">{error}</p>}
          {!loading && !error && !results.length && (
            <p>暂无成绩记录，可点击上方「添加成绩」录入一条。</p>
          )}
          {!loading && !error && results.length > 0 && (
            <ul className="personal-result-list">
              {results.map((record) => {
                const status = resultStatusMeta(record.status)
                return (
                  <li key={record.id} className="personal-result-card">
                    <div className="personal-result-card-head">
                      <div className="personal-result-title">
                        <h3>{record.raceName || '未命名赛事'}</h3>
                        <div className="personal-result-meta">
                          {record.eventDate && <span><IconCalendar size={14} /> {record.eventDate}</span>}
                          {record.bibNo && <span>号码 {record.bibNo}</span>}
                        </div>
                      </div>
                      <span className={`pill ${status.tone}`}>{status.label}</span>
                    </div>
                    <div className="personal-result-group">
                      <span className="personal-result-group-label">参赛组别</span>
                      <span className="personal-result-group-name">{record.groupName || '未填写'}</span>
                    </div>
                    <div className="personal-result-metrics">
                      <div className="personal-result-metric personal-result-metric-time">
                        <span className="personal-result-metric-label"><IconClock size={14} /> 枪声成绩</span>
                        <strong className="personal-result-metric-value">{record.gunTime || '—'}</strong>
                      </div>
                      <div className="personal-result-metric personal-result-metric-time">
                        <span className="personal-result-metric-label"><IconClock size={14} /> 净成绩</span>
                        <strong className="personal-result-metric-value">{record.netTime || record.finishTime || '—'}</strong>
                      </div>
                      <div className="personal-result-metric">
                        <span className="personal-result-metric-label">总名次</span>
                        <strong className="personal-result-metric-value">{formatRank(record.rankOverall)}</strong>
                      </div>
                      <div className="personal-result-metric">
                        <span className="personal-result-metric-label">性别名次</span>
                        <strong className="personal-result-metric-value">{formatRank(record.rankGender)}</strong>
                      </div>
                      <div className="personal-result-metric">
                        <span className="personal-result-metric-label">组别名次</span>
                        <strong className="personal-result-metric-value">{formatRank(record.rankGroup)}</strong>
                      </div>
                    </div>
                    {(isTrail || record.raceType === 'trail') && (
                      <div className={`personal-result-metrics personal-result-trail-metrics${record.itraScore !== null && record.itraScore !== undefined && record.itraScore !== '' ? ' personal-result-trail-metrics-five' : ''}`}>
                        <div className="personal-result-metric">
                          <span className="personal-result-metric-label"><IconRoute size={14} /> 净距离</span>
                          <strong className="personal-result-metric-value">
                            {record.netDistanceKm ? `${Number(record.netDistanceKm)} km` : '—'}
                          </strong>
                        </div>
                        <div className="personal-result-metric">
                          <span className="personal-result-metric-label"><IconMountain size={14} /> 净爬升</span>
                          <strong className="personal-result-metric-value">
                            {record.elevationGainM ? `${Number(record.elevationGainM)} m` : '—'}
                          </strong>
                        </div>
                        <div className="personal-result-metric">
                          <span className="personal-result-metric-label"><IconMountain size={14} /> 净下降</span>
                          <strong className="personal-result-metric-value">
                            {record.elevationLossM ? `${Number(record.elevationLossM)} m` : '—'}
                          </strong>
                        </div>
                        {record.itraScore !== null && record.itraScore !== undefined && record.itraScore !== '' && (
                          <div className="personal-result-metric">
                            <span className="personal-result-metric-label">ITRA 表现分</span>
                            <strong className="personal-result-metric-value">{Number(record.itraScore)}</strong>
                          </div>
                        )}
                        <div className="personal-result-metric">
                          <span className="personal-result-metric-label"><IconRoute size={14} /> GPX 轨迹</span>
                          {trackFileUrl(record) ? (
                            <div className="personal-result-track-actions">
                              <a className="btn" href={trackFileUrl(record)} download={record.trackName || 'track.gpx'}>
                                <IconRoute size={14} /> {record.trackName || '下载轨迹'}
                              </a>
                              <button
                                type="button"
                                className="btn danger"
                                onClick={() => removeTrack(record)}
                                disabled={uploadingTrackId === record.id}
                                aria-label="删除轨迹文件"
                              >
                                <IconTrash size={14} />
                              </button>
                            </div>
                          ) : (
                            <strong className="personal-result-metric-value">未上传</strong>
                          )}
                        </div>
                      </div>
                    )}
                    {(isTrail || record.raceType === 'trail') && (
                      <div className="personal-result-track-upload">
                        <label className="btn personal-result-upload-btn">
                          <IconCamera size={14} /> {uploadingTrackId === record.id ? '上传中…' : '上传 / 替换 GPX 轨迹'}
                          <input
                            type="file"
                            accept={TRACK_ACCEPT}
                            className="visually-hidden-input"
                            disabled={uploadingTrackId === record.id}
                            onChange={(event) => pickTrack(record.id, event)}
                          />
                        </label>
                      </div>
                    )}
                    {record.notes && <p className="personal-result-notes-text">备注：{record.notes}</p>}
                    <div className="personal-result-item-actions">
                      <button type="button" className="btn" onClick={() => openEdit(record)}>
                        <IconEdit size={16} /> 编辑
                      </button>
                      <button type="button" className="btn danger" onClick={() => remove(record)}>
                        <IconTrash size={16} /> 删除
                      </button>
                    </div>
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
  const [actionError, setActionError] = useState('')
  const [preview, setPreview] = useState(null)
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
    if (!preview) return
    const onKey = (event) => { if (event.key === 'Escape') setPreview(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [preview])

  async function pickAndUpload(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setUploading(true)
    setActionError('')
    try {
      await uploadPhotoFile(raceId, file)
      load()
    } catch (error) {
      setActionError(error.message || '照片上传失败，请稍后重试。')
    } finally {
      setUploading(false)
    }
  }

  async function remove(photo) {
    if (!window.confirm('确定删除这张照片吗？删除后不可恢复。')) return
    setActionError('')
    try {
      await deletePhoto(photo.id)
      setPreview((prev) => (prev?.id === photo.id ? null : prev))
      load()
    } catch (error) {
      setActionError(error.message || '删除照片失败，请稍后重试。')
    }
  }

  const { loading, photos, error } = state
  const full = photos.length >= MAX_PHOTOS_PER_RACE

  return (
    <section className="panel personal-panel">
      <div className="panel-h personal-result-head">
        <div>
          <h2><IconImage size={16} /> 赛事照片</h2>
          <p>照片仅自己可见，可上传 PNG、JPG、WebP 或 GIF，单张不超过 8 MB，每场赛事最多 {MAX_PHOTOS_PER_RACE} 张。</p>
        </div>
        {!session.loading && isLoggedIn && (
          <span className="btn primary personal-photo-upload-btn">
            <IconCamera size={16} /> {uploading ? '上传中…' : full ? '照片已满' : '上传照片'}
            <input
              id={inputId}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="visually-hidden-input"
              disabled={uploading || full}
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
                    onClick={() => setPreview(photo)}
                    aria-label={`查看第 ${photos.indexOf(photo) + 1} 张照片`}
                  >
                    <img src={photo.fileUrl} alt="赛事照片" loading="lazy" />
                  </button>
                  <button
                    type="button"
                    className="personal-photo-delete"
                    onClick={() => remove(photo)}
                    aria-label="删除这张照片"
                    disabled={uploading}
                  >
                    <IconTrash size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {preview && (
        <div className="personal-photo-lightbox" role="dialog" aria-modal="true" aria-label="查看照片" onClick={() => setPreview(null)}>
          <button type="button" className="personal-photo-lightbox-close" aria-label="关闭大图">
            <IconX size={20} />
          </button>
          <img src={preview.fileUrl} alt="赛事照片大图" onClick={(event) => event.stopPropagation()} />
          <div className="personal-photo-lightbox-actions" onClick={(event) => event.stopPropagation()}>
            <button type="button" className="btn danger" onClick={() => remove(preview)}>
              <IconTrash size={16} /> 删除这张照片
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
