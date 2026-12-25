import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { request } from '../api.jsx'
import { useApp } from '../context/AppContext'
import { IconAlert, IconCalendar, IconClock, IconEdit, IconPlus, IconTrash } from '../components/Icons'
import {
  createResult,
  deleteResult,
  emptyResultForm,
  fetchResults,
  formatRank,
  resultStatusMeta,
  resultFormFromRecord,
  updateResult,
  RESULT_STATUSES,
} from '../data/results'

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
      <section className="panel personal-panel">
        <h2>我参加的组别</h2>
        {groups.length ? <div className="personal-group-list">{groups.map((group) => <span className="pill b" key={group}>{group}</span>)}</div> : <p>尚未选择实际参加的组别。</p>}
        <Link className="panel-link" to={`/races/${encodeURIComponent(item.raceId)}#participation-groups`}>选择或修改参赛组别 →</Link>
      </section>
      <RaceResults item={item} liveRace={liveRace} groups={groups} />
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
    setSaving(true)
    setFormError('')
    try {
      if (editingId) await updateResult(editingId, form)
      else await createResult(form)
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
                <label htmlFor="result-time">完赛时间（可选）</label>
                <input
                  id="result-time"
                  value={form.finishTime}
                  onChange={(event) => setField('finishTime', event.target.value)}
                  placeholder="例如 04:30:00"
                  maxLength={10}
                />
              </div>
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
                        <span className="personal-result-metric-label"><IconClock size={14} /> 完赛时间</span>
                        <strong className="personal-result-metric-value">{record.finishTime || '—'}</strong>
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
