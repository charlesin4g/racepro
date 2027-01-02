import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { request, requestMultipart } from '../api'
import { IconCalendar, IconClock } from './Icons'
import MobileConfirmDialog from './MobileConfirmDialog'
import MobileRaceGpxCard from './MobileRaceGpxCard'
import MobileRaceImportPanel from './MobileRaceImportPanel'
import MobileRaceReviewPanel from './MobileRaceReviewPanel'
import MobileResultForm from './MobileResultForm'
import {
  CONFLICT_RELOAD_MESSAGE,
  CONFLICT_RESULT_MESSAGE,
  CREATE_UNCERTAIN_MESSAGE,
  DELETE_RESULT_ERROR,
  DUPLICATE_RESULT_MESSAGE,
  GEAR_LIST_PATH,
  IMPORT_MANUAL_NOTICE,
  RESULTS_PATH,
  RESULTS_SUMMARY_PATH,
  SAVE_RESULT_ERROR,
  SPLITS_LOAD_ERROR,
  TRACK_DELETE_ERROR,
  TRACK_FIELDS,
  TRACK_PICK_ERROR,
  TRACK_UPLOAD_ERROR,
  backfillMessage,
  buildCreatePayload,
  buildEditPayload,
  buildResultSubmitForm,
  buildTrackCreatePayload,
  emptyResultForm,
  errorMessage,
  gearItemsFrom,
  gearNameForRecord,
  hasFinishedResult,
  hasResultValue,
  isConflictError,
  isDuplicateCreateError,
  isUncertainCreateError,
  mergeResultConflict,
  normalizeSourceUrl,
  officialStatsForGroup,
  pbEntries,
  pickTrackFileError,
  rankMetrics,
  recommendStandardGroup,
  recordIsTrail,
  resultFormFromRecord,
  resultItemPath,
  resultSourceMeta,
  resultStatusMeta,
  resultsListPath,
  standardGroupLabel,
  trackDeletePath,
  trackFileUrl,
  trackMapUrl,
  trackSplitsPath,
  trackUploadPath,
  validateRankFields,
  validateSourceUrl,
} from '../raceDetail'

function OfficialHint({ id, value, unit, groupName }) {
  if (!value) return null
  const prefix = groupName ? `官方（${groupName}）` : '官方'
  return <p id={id} className="mobile-result-official-hint">{prefix}：{value} {unit}</p>
}

// 个人赛事详情「我的成绩」面板：成绩列表、新建/编辑、GPX 轨迹、从成绩页导入、个人最佳（PB）与完赛心得入口。
export default function MobileRaceResultsPanel({ raceId, race, selectedGroups = [], myRaceIds = [], onLogin }) {
  const groups = Array.isArray(selectedGroups) ? selectedGroups : []
  const [state, setState] = useState({ loading: true, results: [], error: '' })
  const [pbState, setPbState] = useState({ loading: true, groups: [], error: '' })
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
  const [autoExpandTrackId, setAutoExpandTrackId] = useState('')

  const pbSeq = useRef(0)
  const standardGroupTouched = useRef(false)
  const creationBlocked = useRef(false)
  const createdHere = useRef(false)
  const baseline = useRef(null)
  const dirty = useRef(new Set())
  const busy = useRef(false)
  const generation = useRef(0)
  const activeId = useRef(null)
  const splitsByResultRef = useRef({})
  const splitsTokens = useRef(new Map())
  const splitsEpoch = useRef(0)
  const splitsLoadedRace = useRef('')

  const raceTypeFallback = race?.type || ''
  const isTrail = raceTypeFallback === 'trail' || state.results.some((record) => record.raceType === 'trail')

  useEffect(() => () => { generation.current += 1; pbSeq.current += 1 }, [])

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
      const data = await request(trackSplitsPath(record.id))
      if (epoch !== splitsEpoch.current || splitsTokens.current.get(record.id) !== token) return
      if (data === null || data === undefined) setSplitsEntry(record.id, { status: 'none', trackVersion: version })
      else setSplitsEntry(record.id, { status: 'ready', data, trackVersion: version })
    } catch (error) {
      if (epoch !== splitsEpoch.current || splitsTokens.current.get(record.id) !== token) return
      if (error?.status === 404) setSplitsEntry(record.id, { status: 'none', trackVersion: version })
      else setSplitsEntry(record.id, { status: 'error', message: errorMessage(error, SPLITS_LOAD_ERROR), trackVersion: version })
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

  function loadPb() {
    const seq = ++pbSeq.current
    setPbState((prev) => ({ ...prev, loading: true, error: '' }))
    request(RESULTS_SUMMARY_PATH).then(
      (summary) => {
        if (seq !== pbSeq.current) return
        setPbState({ loading: false, groups: Array.isArray(summary?.groups) ? summary.groups : [], error: '' })
      },
      (error) => {
        if (seq === pbSeq.current) {
          setPbState((prev) => ({ ...prev, loading: false, error: errorMessage(error, '加载个人最佳失败。') }))
        }
      },
    )
  }

  function load() {
    const seq = ++generation.current
    setState((prev) => ({ ...prev, loading: true, error: '' }))
    request(resultsListPath(raceId)).then(
      (results) => {
        if (seq !== generation.current) return
        splitsLoadedRace.current = raceId
        setState({ loading: false, results: Array.isArray(results) ? results : [], error: '' })
      },
      (error) => {
        if (seq === generation.current) {
          setState((prev) => ({ ...prev, loading: false, error: errorMessage(error, '加载成绩记录失败。') }))
        }
      },
    )
    loadPb()
  }

  useEffect(() => {
    load()
    return () => { generation.current += 1 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raceId])

  useEffect(() => {
    let active = true
    setGearLoading(true)
    setGearError('')
    request(GEAR_LIST_PATH).then(
      (data) => {
        if (!active) return
        setGearItems(gearItemsFrom(data))
      },
      (error) => {
        if (!active) return
        setGearItems([])
        setGearError(errorMessage(error, '装备列表加载失败，请稍后重试。'))
      },
    ).finally(() => { if (active) setGearLoading(false) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!formOpen || editingId || standardGroupTouched.current) return
    if (form.standardGroup) return
    const distance = officialStatsForGroup(race, form.groupName).distanceKm || race?.distance || ''
    const recommended = recommendStandardGroup(distance)
    if (!recommended) return
    setForm((prev) => (prev.standardGroup ? prev : { ...prev, standardGroup: recommended }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [race, formOpen, editingId])

  useEffect(() => {
    splitsEpoch.current += 1
    splitsTokens.current = new Map()
    splitsByResultRef.current = {}
    splitsLoadedRace.current = ''
    setSplitsByResult({})
    setImportOpen(false)
    setImportNotice('')
    return () => { splitsEpoch.current += 1 }
  }, [raceId])

  useEffect(() => {
    if (state.loading) return
    if (splitsLoadedRace.current !== raceId) return
    const currentIds = new Set()
    for (const record of state.results) {
      currentIds.add(record.id)
      if (record.raceId && record.raceId !== raceId) continue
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
  }, [state.results, state.loading, raceId])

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
    standardGroupTouched.current = false
    const initialDistance = officialStatsForGroup(race, initialGroup).distanceKm || race?.distance || ''
    setForm({
      ...emptyResultForm(),
      raceId,
      raceName: race?.name || '',
      raceType: raceTypeFallback,
      eventDate: race?.date || '',
      groupName: initialGroup,
      standardGroup: recommendStandardGroup(initialDistance),
    })
    setFormError('')
    setRankError(null)
    setSubmittedTimeError('')
    setErrorFocusNonce(0)
    setActionError('')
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
    standardGroupTouched.current = true
    setForm(resultFormFromRecord(record, { raceId, raceType: raceTypeFallback }))
    setFormError('')
    setRankError(null)
    setSubmittedTimeError('')
    setErrorFocusNonce(0)
    setActionError('')
  }

  function closeForm(refresh = true) {
    if (busy.current && refresh) return
    activeId.current = null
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

  function applyFieldsToForm(patch) {
    const baselineForm = baseline.current
      ? resultFormFromRecord(baseline.current, { raceId, raceType: raceTypeFallback })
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
    if (!activeId.current && !formOpen && !state.results.length && creationBlocked.current) return
    const patch = { ...(fields || {}) }
    const url = normalizeSourceUrl(sourceUrl)
    if (url) patch.sourceUrl = url
    if (!activeId.current && !formOpen) {
      if (state.results.length > 0) openEdit(state.results[0])
      else openCreate()
    }
    applyFieldsToForm(patch)
    setImportOpen(false)
    setImportNotice('')
  }

  function applyManualSource(sourceUrl, message = '') {
    if (busy.current) return
    if (!activeId.current && !formOpen && !state.results.length && creationBlocked.current) return
    const url = normalizeSourceUrl(sourceUrl)
    if (!activeId.current && !formOpen) {
      if (state.results.length > 0) openEdit(state.results[0])
      else openCreate()
    }
    if (url) applyFieldsToForm({ sourceUrl: url })
    setImportOpen(false)
    setImportNotice(message || (url ? IMPORT_MANUAL_NOTICE : ''))
  }

  function setField(field, value) {
    const old = baseline.current
      ? resultFormFromRecord(baseline.current, { raceId, raceType: raceTypeFallback })[field]
      : ''
    if (String(value ?? '') === String(old ?? '')) dirty.current.delete(field)
    else dirty.current.add(field)
    if (field === 'standardGroup') standardGroupTouched.current = true
    if (field === 'groupName' && !standardGroupTouched.current) {
      const distance = officialStatsForGroup(race, value).distanceKm || race?.distance || ''
      const recommended = recommendStandardGroup(distance)
      const baselineGroup = baseline.current
        ? String(resultFormFromRecord(baseline.current, { raceId, raceType: raceTypeFallback }).standardGroup ?? '')
        : ''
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

  // 保存前校验（表单提交与 GPX 自动创建共用），与 PC validateFormBeforeSave 一致。
  function validateFormBeforeSave() {
    if (incompleteTimes.gunTime || incompleteTimes.netTime) {
      setSubmittedTimeError(incompleteTimes.gunTime ? 'gunTime' : 'netTime')
      setFormError(`请完整填写${incompleteTimes.gunTime ? '枪声成绩' : '净成绩'}的小时、分钟和秒。`)
      setErrorFocusNonce((value) => value + 1)
      return false
    }
    setSubmittedTimeError('')
    setFormError('')
    if (validateSourceUrl(form.sourceUrl)) {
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
    const submittedForm = buildResultSubmitForm(form, {
      raceId,
      raceName: race?.name || form.raceName || '',
      eventDate: race?.date || form.eventDate || '',
    })
    busy.current = true
    const seq = ++generation.current
    setSaving(true)
    setFormError('')
    try {
      if (activeId.current) {
        const payload = buildEditPayload(submittedForm, dirty.current, isTrail, raceTypeFallback, baseline.current?.updatedAt)
        await request(resultItemPath(activeId.current), { method: 'PUT', data: payload })
      } else {
        await request(RESULTS_PATH, { method: 'POST', data: buildCreatePayload(submittedForm, isTrail, raceTypeFallback) })
      }
      if (seq !== generation.current) return
      closeForm(false)
      load()
    } catch (error) {
      if (seq !== generation.current) return
      if (isConflictError(error) && error.current) {
        setForm((prev) => mergeResultConflict(prev, error.current, dirty.current, { raceId, raceType: raceTypeFallback }))
        baseline.current = error.current
        setState((prev) => ({
          ...prev,
          results: prev.results.map((entry) => (entry.id === error.current.id ? error.current : entry)),
        }))
        setFormError(CONFLICT_RESULT_MESSAGE)
        setErrorFocusNonce((value) => value + 1)
      } else if (isConflictError(error)) {
        setFormError(errorMessage(error, CONFLICT_RELOAD_MESSAGE))
        setErrorFocusNonce((value) => value + 1)
        load()
      } else if (!activeId.current && isDuplicateCreateError(error)) {
        setFormError(errorMessage(error, DUPLICATE_RESULT_MESSAGE))
        setErrorFocusNonce((value) => value + 1)
        load()
      } else {
        if (!activeId.current && isUncertainCreateError(error)) {
          creationBlocked.current = true
          setCreationUncertain(true)
        }
        setFormError(errorMessage(error, SAVE_RESULT_ERROR))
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
      await request(resultItemPath(record.id), { method: 'DELETE' })
      if (seq !== generation.current) return
      clearSplits(record.id)
      if (activeId.current === record.id) closeForm(false)
      load()
    } catch (error) {
      if (seq === generation.current) setActionError(errorMessage(error, DELETE_RESULT_ERROR))
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  async function pickTrack(file) {
    if (!file || busy.current || (!activeId.current && creationBlocked.current)) return
    const pickError = pickTrackFileError(file)
    if (pickError) {
      setFormError(pickError || TRACK_PICK_ERROR)
      setErrorFocusNonce((value) => value + 1)
      return
    }
    if (!activeId.current && !validateFormBeforeSave()) return
    busy.current = true
    const seq = ++generation.current
    setSaving(true)
    setFormError('')
    setTrackMessage('正在上传轨迹…')
    try {
      let id = activeId.current
      if (!id) {
        const submittedForm = buildResultSubmitForm(form, {
          raceId,
          raceName: race?.name || form.raceName || '',
          eventDate: race?.date || form.eventDate || '',
        })
        const payload = buildTrackCreatePayload(submittedForm, raceTypeFallback, incompleteTimes)
        const record = await request(RESULTS_PATH, { method: 'POST', data: payload })
        if (seq !== generation.current) return
        id = record?.id
        if (!id) throw new Error('成绩已保存，但页面没有拿到这条记录。请刷新后查看。')
        createdHere.current = true
        activeId.current = id
        baseline.current = record
        const savedForm = resultFormFromRecord(record, { raceId, raceType: raceTypeFallback })
        dirty.current = new Set()
        setForm(savedForm)
        setRankError(null)
        setSubmittedTimeError('')
        setState((prev) => ({ ...prev, loading: false, results: [...prev.results, record] }))
        setFormOpen(false)
        setEditingId(id)
        loadPb()
        setAutoExpandTrackId(id)
      }
      const data = await requestMultipart(trackUploadPath(id), { method: 'POST', file, field: 'track' })
      if (seq !== generation.current) return
      if (!data?.result) {
        setTrackMessage('轨迹已上传，但这页没有拿到这条成绩。请取消并刷新查看。')
        return
      }
      const record = data.result
      baseline.current = {
        ...baseline.current,
        trackKey: record.trackKey,
        trackName: record.trackName,
        trackFileUrl: record.trackFileUrl,
        updatedAt: record.updatedAt,
      }
      for (const field of TRACK_FIELDS) {
        if (data.backfill?.fields?.[field]?.updated) {
          baseline.current[field] = record[field]
          dirty.current.delete(field)
        }
      }
      setForm((prev) => {
        const next = { ...prev, trackKey: record.trackKey || '', trackName: record.trackName || '' }
        for (const field of TRACK_FIELDS) {
          if (data.backfill?.fields?.[field]?.updated) next[field] = record[field] ?? ''
        }
        return next
      })
      setState((prev) => ({
        ...prev,
        results: prev.results.map((entry) => (entry.id === id ? record : entry)),
      }))
      applyUploadSplits(record, data.splits !== undefined ? data.splits : data.result?.splits)
      setAutoExpandTrackId(id)
      setTrackMessage(backfillMessage(data.backfill))
    } catch (error) {
      if (seq === generation.current) {
        if (!activeId.current && isDuplicateCreateError(error)) {
          setTrackMessage('')
          setFormError(errorMessage(error, DUPLICATE_RESULT_MESSAGE))
          setErrorFocusNonce((value) => value + 1)
          load()
        } else {
          if (!activeId.current && isUncertainCreateError(error)) {
            creationBlocked.current = true
            setCreationUncertain(true)
          }
          const uncertain = isUncertainCreateError(error)
          setTrackMessage(createdHere.current
            ? (uncertain ? '成绩已创建，轨迹上传结果未知。请取消并刷新确认。' : '成绩已创建，但轨迹未上传；可选择或拖入文件重试，不会重复创建成绩。')
            : '')
          setFormError(errorMessage(error, TRACK_UPLOAD_ERROR))
          setErrorFocusNonce((value) => value + 1)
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
      const data = await request(trackDeletePath(record.id), { method: 'DELETE' })
      if (seq !== generation.current) return
      const updated = data?.result || (data?.id ? data : null)
      clearSplits(record.id)
      if (activeId.current === record.id) {
        // 删除轨迹会刷新服务端 updated_at；同步基线，避免随后保存成绩被误判为并发冲突。
        if (baseline.current) {
          baseline.current = {
            ...baseline.current,
            trackKey: updated?.trackKey || '',
            trackName: updated?.trackName || '',
            trackFileUrl: updated?.trackFileUrl || '',
            updatedAt: updated?.updatedAt || baseline.current.updatedAt,
          }
          dirty.current.delete('trackKey')
          dirty.current.delete('trackName')
        }
        setForm((prev) => ({ ...prev, trackKey: '', trackName: '' }))
      }
      if (updated) {
        setState((prev) => ({
          ...prev,
          results: prev.results.map((entry) => (entry.id === record.id ? updated : entry)),
        }))
      } else {
        load()
      }
    } catch (error) {
      if (seq === generation.current) setActionError(errorMessage(error, TRACK_DELETE_ERROR))
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  const { loading, results, error } = state
  const groupOptions = [...new Set([
    ...(Array.isArray(race?.groups) ? race.groups.map((group) => (typeof group === 'string' ? group : group?.name)) : []),
    ...groups,
    form.groupName,
  ].map((name) => (typeof name === 'string' ? name.trim() : '')).filter(Boolean))]
  const editingRecord = editingId ? results.find((record) => record.id === editingId) : null
  const formProps = {
    form,
    groupOptions,
    isTrail,
    officialStats: officialStatsForGroup(race, form.groupName),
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
  const pbList = pbEntries({ groups: pbState.groups }, { currentRaceId: raceId, myRaceIds })

  return (
    <section className="mobile-detail-card mobile-race-panel" aria-labelledby="personal-results-heading">
      <div className="mobile-race-panel-head">
        <div>
          <span className="mobile-race-panel-eyebrow">01 PERSONAL RESULT</span>
          <h2 id="personal-results-heading" tabIndex={-1} className="mobile-race-panel-title">我的成绩</h2>
        </div>
        {!loading && (
          <div className="mobile-race-panel-actions">
            <button
              type="button"
              className="mobile-btn"
              disabled={saving}
              onClick={() => { if (!busy.current) setImportOpen(true) }}
            >
              从成绩页导入
            </button>
            {results.length > 0 ? (
              <button
                type="button"
                className="mobile-btn is-primary"
                disabled={saving}
                onClick={() => openEdit(results[0])}
              >
                修正成绩
              </button>
            ) : (
              <button
                type="button"
                className="mobile-btn is-primary"
                disabled={saving || creationUncertain}
                onClick={openCreate}
              >
                记录成绩
              </button>
            )}
          </div>
        )}
      </div>

      {importOpen && (
        <MobileRaceImportPanel
          raceId={raceId}
          isTrail={isTrail}
          disabled={saving}
          onApply={applyImport}
          onManual={applyManualSource}
          onCancel={() => setImportOpen(false)}
          onLogin={onLogin}
        />
      )}

      <section className="mobile-pb" aria-labelledby="personal-pb-heading">
        <div>
          <h3 id="personal-pb-heading" className="mobile-pb-title">个人最佳</h3>
          <p className="mobile-pb-desc">
            按标准距离组别取最短完赛用时（净成绩优先，缺失回退枪声成绩）；DNF、DNS、DQ 不参与。
          </p>
        </div>
        {pbState.loading ? (
          <p className="mobile-race-status-text" role="status" aria-live="polite">正在加载个人最佳…</p>
        ) : pbState.error ? (
          <div className="mobile-race-error-row" role="alert">
            <span>个人最佳加载失败：{pbState.error}</span>
            <button type="button" className="mobile-retry-btn" onClick={loadPb}>重试</button>
          </div>
        ) : pbList.length === 0 ? (
          <p className="mobile-pb-empty">暂无完赛成绩，记录一场成绩后这里会显示你的个人最佳。</p>
        ) : (
          <>
            <p className="mobile-pb-note" role="note">当前成绩均为你录入或导入，未经主办方核验；每条的来源与验证状态见下方标签。</p>
            <ul className="mobile-pb-list">
              {pbList.map((entry) => {
                const cardBody = (
                  <>
                    <span className="mobile-pb-group">{entry.groupLabel}</span>
                    <span className="mobile-pb-race">{entry.raceName}</span>
                    <span className="mobile-pb-meta">{entry.meta}</span>
                    <span className="mobile-pb-time">
                      <strong>{entry.timeText}</strong>
                      <span>{entry.timeKind}</span>
                    </span>
                    <span className="mobile-pb-badges">
                      <span className={`mobile-result-pill ${entry.verified ? 'tone-g' : 'tone-s'}`}>
                        {entry.verifiedLabel}
                      </span>
                      {entry.isCurrentRace && <span className="mobile-result-pill tone-g">PB</span>}
                    </span>
                  </>
                )
                return (
                  <li key={entry.group} className="mobile-pb-item">
                    {entry.inMyRaces && entry.raceId ? (
                      <Link
                        className="mobile-pb-card"
                        to={`/my-races/${encodeURIComponent(entry.raceId)}`}
                        aria-label={`查看 ${entry.raceName} 的个人赛事详情${entry.isCurrentRace ? '（本场 PB）' : ''}`}
                      >
                        {cardBody}
                      </Link>
                    ) : (
                      <div className="mobile-pb-card">
                        {cardBody}
                        {entry.raceId && (
                          <Link className="mobile-pb-public-link" to={`/races/${encodeURIComponent(entry.raceId)}`}>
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

      {formOpen && !editingId && <MobileResultForm {...formProps} />}
      {creationUncertain && (
        <p className="mobile-race-error-row" role="alert">{CREATE_UNCERTAIN_MESSAGE}</p>
      )}
      {loading && (
        <p className="mobile-race-status-text" role="status" aria-live="polite">正在加载成绩记录…</p>
      )}
      {!loading && error && (
        <div className="mobile-race-error-row" role="alert">
          <span>{error}</span>
          <button type="button" className="mobile-retry-btn" onClick={load}>重试</button>
        </div>
      )}
      {!loading && !error && results.length === 0 && (
        <p className="mobile-race-empty">暂无成绩记录，可点击上方「记录成绩」录入一条。</p>
      )}
      {!loading && !error && results.length > 0 && (
        <ul className="mobile-result-list">
          {results.map((record) => {
            if (editingId === record.id) {
              return (
                <li key={record.id} className="mobile-result-card is-editing">
                  <MobileResultForm {...formProps} />
                </li>
              )
            }
            const status = resultStatusMeta(record.status)
            const isTrailRecord = recordIsTrail(record, isTrail)
            const hasGroupName = hasResultValue(record.groupName)
            const hasBibNo = hasResultValue(record.bibNo)
            const hasStandardGroup = hasResultValue(record.standardGroup)
            const hasGunTime = hasResultValue(record.gunTime)
            const hasNetTime = hasResultValue(record.netTime || record.finishTime)
            const ranks = rankMetrics(record, isTrailRecord)
            const hasTrailData = hasResultValue(record.netDistanceKm) || hasResultValue(record.elevationGainM)
              || hasResultValue(record.elevationLossM) || hasResultValue(record.itraScore)
            const trackUrl = trackFileUrl(record)
            const viewOfficial = officialStatsForGroup(race, record.groupName, { requireGroup: true })
            const sourceInfo = resultSourceMeta(record)
            const recordGearName = gearNameForRecord(record, gearItems)
            return (
              <li key={record.id} className="mobile-result-card">
                <div className="mobile-result-card-head">
                  <div className="mobile-result-title">
                    <h3>{record.raceName || '未命名赛事'}</h3>
                    <div className="mobile-result-meta">
                      {record.eventDate && (
                        <span className="mobile-result-date">
                          <IconCalendar size={13} />
                          {record.eventDate}
                        </span>
                      )}
                      <span className={`mobile-result-pill tone-${status.tone}`}>{status.label}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="mobile-btn mobile-result-edit-btn"
                    disabled={saving}
                    onClick={() => openEdit(record)}
                  >
                    修正成绩
                  </button>
                </div>

                {recordGearName && (
                  <p className="mobile-result-gear">装备：{recordGearName}</p>
                )}
                {hasResultValue(record.notes) && (
                  <p className="mobile-result-notes">备注：{record.notes}</p>
                )}

                {(hasGroupName || hasBibNo || hasStandardGroup) && (
                  <section className="mobile-result-section" aria-label="完赛信息与参赛组别">
                    <h4 className="mobile-result-section-title">完赛信息与参赛组别</h4>
                    <dl className="mobile-result-fields">
                      {hasGroupName && (
                        <div><dt>参赛组别</dt><dd>{record.groupName}</dd></div>
                      )}
                      {hasBibNo && (
                        <div><dt>参赛号码</dt><dd>{record.bibNo}</dd></div>
                      )}
                      {hasStandardGroup && (
                        <div><dt>标准距离组别</dt><dd>{standardGroupLabel(record.standardGroup)}</dd></div>
                      )}
                    </dl>
                  </section>
                )}

                {(hasGunTime || hasNetTime) && (
                  <section className="mobile-result-section" aria-label="成绩与时间">
                    <h4 className="mobile-result-section-title">成绩与时间</h4>
                    <dl className="mobile-result-fields">
                      {hasGunTime && (
                        <div>
                          <dt><IconClock size={13} /> 枪声成绩</dt>
                          <dd>{record.gunTime}</dd>
                        </div>
                      )}
                      {hasNetTime && (
                        <div>
                          <dt><IconClock size={13} /> 净成绩</dt>
                          <dd>{record.netTime || record.finishTime}</dd>
                        </div>
                      )}
                    </dl>
                  </section>
                )}

                {isTrailRecord && (
                  <section className="mobile-result-section" aria-label="越野数据">
                    <h4 className="mobile-result-section-title">越野数据</h4>
                    {hasTrailData && (
                      <dl className="mobile-result-fields">
                        {hasResultValue(record.netDistanceKm) && (
                          <div>
                            <dt>净距离</dt>
                            <dd>{Number(record.netDistanceKm)} km</dd>
                            <OfficialHint value={viewOfficial.distanceKm} unit="km" groupName={viewOfficial.groupName} />
                          </div>
                        )}
                        {hasResultValue(record.elevationGainM) && (
                          <div>
                            <dt>净爬升</dt>
                            <dd>{Number(record.elevationGainM)} m</dd>
                            <OfficialHint value={viewOfficial.elevationGainM} unit="m" groupName={viewOfficial.groupName} />
                          </div>
                        )}
                        {hasResultValue(record.elevationLossM) && (
                          <div>
                            <dt>净下降</dt>
                            <dd>{Number(record.elevationLossM)} m</dd>
                            <OfficialHint value={viewOfficial.elevationLossM} unit="m" groupName={viewOfficial.groupName} />
                          </div>
                        )}
                        {hasResultValue(record.itraScore) && (
                          <div>
                            <dt>ITRA 表现分</dt>
                            <dd>{Number(record.itraScore)}</dd>
                          </div>
                        )}
                      </dl>
                    )}
                    {trackUrl && (
                      <MobileRaceGpxCard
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
                  <section className="mobile-result-section" aria-label="名次">
                    <h4 className="mobile-result-section-title">名次</h4>
                    <dl className="mobile-result-fields">
                      {ranks.map(({ label, value }) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                )}

                {sourceInfo.visible && (
                  <div className="mobile-result-source" role="group" aria-label="成绩来源">
                    {sourceInfo.url ? (
                      <a
                        className="mobile-result-source-link"
                        href={sourceInfo.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={sourceInfo.url}
                        aria-label={`来源：${sourceInfo.host || sourceInfo.url}（${sourceInfo.url}）`}
                      >
                        <span>来源：</span>{sourceInfo.host || sourceInfo.url}
                      </a>
                    ) : sourceInfo.label ? (
                      <span className="mobile-result-source-text">
                        来源：{sourceInfo.label}{sourceInfo.note ? `（${sourceInfo.note}）` : ''}
                      </span>
                    ) : null}
                    {sourceInfo.url && sourceInfo.label && sourceInfo.source !== 'web_import' && sourceInfo.source !== 'manual' && (
                      <span className="mobile-result-source-note">
                        {sourceInfo.label}{sourceInfo.note ? `（${sourceInfo.note}）` : ''}
                      </span>
                    )}
                    {sourceInfo.pending && <span className="mobile-result-pill tone-a">待验证</span>}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {!loading && !error && (
        <MobileRaceReviewPanel raceId={raceId} hasFinished={hasFinishedResult(results)} />
      )}

      <MobileConfirmDialog
        open={Boolean(deleteConfirm)}
        title={deleteConfirm?.title || '确认删除'}
        description={deleteConfirm?.description || ''}
        confirmLabel={deleteConfirm?.confirmLabel || '确认删除'}
        danger
        onCancel={() => setDeleteConfirm(null)}
        onConfirm={() => {
          const pending = deleteConfirm
          setDeleteConfirm(null)
          if (!pending) return
          if (pending.kind === 'track') deleteTrack(pending.record)
          else deleteRecord(pending.record)
        }}
      />
    </section>
  )
}

