import { useCallback, useEffect, useRef, useState } from 'react'
import { request } from '../apiClient.js'
import {
  createRefreshRequest,
  fetchRefreshRequest,
  applyRefreshRequest,
  dismissRefreshRequest,
  refreshErrorMessage,
  resolveRaceVersion,
  REFRESH_POLL_INTERVAL_MS,
  REFRESH_POLL_TIMEOUT_MS,
  REFRESH_MAX_FAILURES,
  REFRESH_FALLBACK_ERROR,
  REFRESH_TIMEOUT_MESSAGE,
} from '../data/raceRefresh.js'

function abortable(error) {
  return error?.name === 'AbortError'
}

/**
 * 「用 AI 重新抓取赛事数据」状态机（仅管理员）：
 * create → poll(2s, 最长 3 分钟) → ready 打开只读确认弹层 → apply / dismiss。
 * 轮询用 setTimeout + AbortController；卸载/换赛事/关闭弹层时清理。
 */
export default function useRaceRefresh({ race, enabled = false, onRaceUpdated }) {
  const raceId = race?.id
  const [phase, setPhase] = useState('idle') // idle | creating | polling | failed | timeout
  const [failure, setFailure] = useState('')
  const [notice, setNotice] = useState(null) // { kind: 'status' | 'error', message }
  const [dialogOpen, setDialogOpen] = useState(false)
  const [requestInfo, setRequestInfo] = useState(null)
  const [applyBusy, setApplyBusy] = useState(false)
  const [dismissBusy, setDismissBusy] = useState(false)
  const [reloadBusy, setReloadBusy] = useState(false)
  const [dialogError, setDialogError] = useState('')
  const [conflict, setConflict] = useState(false)

  const epochRef = useRef(0)
  const timerRef = useRef(null)
  const pollControllerRef = useRef(null)
  const requestIdRef = useRef('')
  const runningRef = useRef(false)
  const raceIdRef = useRef(raceId)
  const raceVersionRef = useRef(null)
  const applyControllerRef = useRef(null)
  const dismissControllerRef = useRef(null)
  const reloadControllerRef = useRef(null)
  raceIdRef.current = raceId

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  // 停止轮询：清定时器 + 中止在途请求 + 让旧 epoch 的回调失效。
  const abortPoll = useCallback(() => {
    epochRef.current += 1
    clearTimer()
    if (pollControllerRef.current) {
      pollControllerRef.current.abort()
      pollControllerRef.current = null
    }
    runningRef.current = false
  }, [clearTimer])

  const finishWithError = useCallback((message) => {
    runningRef.current = false
    clearTimer()
    setPhase('failed')
    setFailure(message || REFRESH_FALLBACK_ERROR)
  }, [clearTimer])

  const openDialogWith = useCallback((info) => {
    runningRef.current = false
    clearTimer()
    epochRef.current += 1
    raceVersionRef.current = resolveRaceVersion(info)
    setRequestInfo({
      requestId: info?.requestId || requestIdRef.current,
      payload: info?.payload ?? null,
      sourceName: info?.sourceName || '',
      sourceUrl: info?.sourceUrl || '',
      updatedAt: info?.updatedAt || '',
    })
    setDialogError('')
    setConflict(false)
    setPhase('idle')
    setDialogOpen(true)
  }, [clearTimer])

  const beginPolling = useCallback((epoch, requestId) => {
    const startedAt = Date.now()
    let consecutiveFailures = 0
    const tick = async () => {
      timerRef.current = null
      if (epochRef.current !== epoch) return
      if (Date.now() - startedAt >= REFRESH_POLL_TIMEOUT_MS) {
        runningRef.current = false
        setPhase('timeout')
        return
      }
      const controller = new AbortController()
      pollControllerRef.current = controller
      try {
        const info = await fetchRefreshRequest(raceIdRef.current, requestId, controller.signal)
        if (epochRef.current !== epoch) return
        consecutiveFailures = 0
        const status = info?.status
        if (status === 'ready') {
          openDialogWith({ ...info, requestId: info?.requestId || requestId })
          return
        }
        if (status === 'failed') {
          finishWithError(info?.error || REFRESH_FALLBACK_ERROR)
          return
        }
        if (status === 'pending' || status === 'running') {
          schedule()
          return
        }
        // applied / dismissed 等已结束状态：停止轮询，让管理员重新发起
        runningRef.current = false
        epochRef.current += 1
        setPhase('idle')
        setNotice({ kind: 'status', message: '该刷新请求已结束，请重新点击刷新' })
      } catch (error) {
        if (epochRef.current !== epoch || abortable(error)) return
        consecutiveFailures += 1
        if (consecutiveFailures >= REFRESH_MAX_FAILURES) {
          finishWithError(refreshErrorMessage(error, REFRESH_FALLBACK_ERROR))
          return
        }
        schedule()
      }
    }
    const schedule = () => {
      if (epochRef.current !== epoch) return
      const remaining = REFRESH_POLL_TIMEOUT_MS - (Date.now() - startedAt)
      if (remaining <= 0) {
        runningRef.current = false
        setPhase('timeout')
        return
      }
      timerRef.current = setTimeout(tick, Math.min(REFRESH_POLL_INTERVAL_MS, remaining))
    }
    schedule()
  }, [finishWithError, openDialogWith])

  const startRefresh = useCallback(async () => {
    if (!enabled || !raceId) return
    if (runningRef.current) return
    abortPoll()
    setNotice(null)
    setFailure('')
    setDialogError('')
    setConflict(false)
    setDialogOpen(false)
    setRequestInfo(null)
    raceVersionRef.current = null
    requestIdRef.current = ''
    runningRef.current = true
    const epoch = epochRef.current
    const controller = new AbortController()
    pollControllerRef.current = controller
    setPhase('creating')
    try {
      const created = await createRefreshRequest(raceId, controller.signal)
      if (epochRef.current !== epoch) return
      const requestId = created?.requestId
      if (!requestId) {
        finishWithError('创建刷新请求失败，请重试')
        return
      }
      requestIdRef.current = requestId
      if (created.status === 'ready') {
        // 已存在就绪请求：直接拉一次详情并打开确认弹层，不用等轮询。
        try {
          const info = await fetchRefreshRequest(raceId, requestId, controller.signal)
          if (epochRef.current !== epoch) return
          openDialogWith({ ...info, requestId: info?.requestId || requestId })
        } catch (error) {
          if (epochRef.current !== epoch || abortable(error)) return
          finishWithError(refreshErrorMessage(error, REFRESH_FALLBACK_ERROR))
        }
        return
      }
      if (created.status === 'failed') {
        finishWithError(created?.error || REFRESH_FALLBACK_ERROR)
        return
      }
      setPhase('polling')
      beginPolling(epoch, requestId)
    } catch (error) {
      if (epochRef.current !== epoch || abortable(error)) return
      finishWithError(refreshErrorMessage(error, '创建刷新请求失败，请重试'))
    }
  }, [abortPoll, beginPolling, enabled, finishWithError, openDialogWith, raceId])

  const closeDialog = useCallback(() => {
    setDialogOpen(false)
    setDialogError('')
    setConflict(false)
    setApplyBusy(false)
    setReloadBusy(false)
  }, [])

  const retryRefresh = useCallback(() => {
    runningRef.current = false
    return startRefresh()
  }, [startRefresh])

  const dismissDialog = useCallback(async () => {
    if (applyBusy || dismissBusy || reloadBusy) return
    const requestId = requestIdRef.current || requestInfo?.requestId
    setDismissBusy(true)
    const controller = new AbortController()
    dismissControllerRef.current = controller
    try {
      if (requestId) await dismissRefreshRequest(raceIdRef.current, requestId, controller.signal)
      closeDialog()
      setNotice({ kind: 'status', message: '已取消' })
    } catch (error) {
      // dismiss 失败不阻塞：同样关闭弹层，只提示错误
      closeDialog()
      setNotice({ kind: 'error', message: refreshErrorMessage(error, '取消失败，赛事数据未改动') })
    } finally {
      dismissControllerRef.current = null
      setDismissBusy(false)
    }
  }, [applyBusy, closeDialog, dismissBusy, reloadBusy, requestInfo])

  const applyDialog = useCallback(async () => {
    if (applyBusy || dismissBusy || reloadBusy) return
    const requestId = requestIdRef.current || requestInfo?.requestId
    if (!requestId) return
    setApplyBusy(true)
    setDialogError('')
    setConflict(false)
    const controller = new AbortController()
    applyControllerRef.current = controller
    const version = Number.isInteger(raceVersionRef.current) ? raceVersionRef.current : resolveRaceVersion(race)
    try {
      const updated = await applyRefreshRequest(raceIdRef.current, requestId, version, controller.signal)
      const nextRace = updated && typeof updated === 'object' && updated.id
        ? updated
        : await request('races/' + encodeURIComponent(raceIdRef.current), 'GET', undefined, controller.signal)
      closeDialog()
      if (nextRace && typeof nextRace === 'object') onRaceUpdated?.(nextRace)
      setNotice({ kind: 'status', message: '已用最新抓取结果覆盖' })
    } catch (error) {
      const message = refreshErrorMessage(error, '覆盖失败，请重试')
      setDialogError(message)
      setConflict(error?.status === 409)
    } finally {
      applyControllerRef.current = null
      setApplyBusy(false)
    }
  }, [applyBusy, closeDialog, dismissBusy, onRaceUpdated, race, reloadBusy, requestInfo])

  const reloadRace = useCallback(async () => {
    if (reloadBusy || applyBusy || dismissBusy) return
    setReloadBusy(true)
    setDialogError('')
    const controller = new AbortController()
    reloadControllerRef.current = controller
    try {
      const fresh = await request('admin/races/' + encodeURIComponent(raceIdRef.current), 'GET', undefined, controller.signal)
      if (fresh && typeof fresh === 'object') {
        const freshVersion = resolveRaceVersion(fresh)
        if (Number.isInteger(freshVersion)) raceVersionRef.current = freshVersion
        onRaceUpdated?.(fresh)
      }
      // 同时刷新候选版本，管理员确认后用新版本重试覆盖
      const requestId = requestIdRef.current || requestInfo?.requestId
      if (requestId) {
        try {
          const info = await fetchRefreshRequest(raceIdRef.current, requestId, controller.signal)
          if (info && info.status && info.status !== 'ready') {
            // 抓取结果已被处理（应用/取消/失败）：弹层里的候选已作废，关闭并提示重新发起。
            closeDialog()
            setNotice({ kind: 'status', message: '该抓取请求已结束，请重新点击刷新' })
            return
          }
          if (info) {
            if (Number.isInteger(info.raceVersion)) raceVersionRef.current = info.raceVersion
            setRequestInfo((current) => current ? {
              ...current,
              payload: info.payload ?? current.payload,
              sourceName: info.sourceName ?? current.sourceName,
              sourceUrl: info.sourceUrl ?? current.sourceUrl,
              updatedAt: info.updatedAt ?? current.updatedAt,
            } : current)
          }
        } catch {
          // 重新拉候选失败不阻塞：仅更新了当前赛事，管理员可再次点击重试
        }
      }
      setConflict(false)
      setDialogError('')
    } catch (error) {
      setDialogError(refreshErrorMessage(error, '重新加载赛事失败，请重试'))
    } finally {
      reloadControllerRef.current = null
      setReloadBusy(false)
    }
  }, [applyBusy, closeDialog, dismissBusy, onRaceUpdated, reloadBusy, requestInfo])

  // 换赛事 / 卸载：清定时器、中止在途请求、重置状态。
  useEffect(() => {
    abortPoll()
    applyControllerRef.current?.abort()
    dismissControllerRef.current?.abort()
    reloadControllerRef.current?.abort()
    setPhase('idle')
    setFailure('')
    setNotice(null)
    setDialogOpen(false)
    setRequestInfo(null)
    setApplyBusy(false)
    setDismissBusy(false)
    setReloadBusy(false)
    setDialogError('')
    setConflict(false)
    return () => { abortPoll() }
  }, [raceId, abortPoll])

  const busy = phase === 'creating' || phase === 'polling'
  const statusText = phase === 'creating' || phase === 'polling'
    ? '正在抓取赛事数据…'
    : phase === 'timeout'
      ? REFRESH_TIMEOUT_MESSAGE
      : ''

  return {
    phase,
    busy,
    statusText,
    failure,
    notice,
    dialogOpen,
    requestInfo,
    applyBusy,
    dismissBusy,
    reloadBusy,
    dialogError,
    conflict,
    startRefresh,
    retryRefresh,
    applyDialog,
    dismissDialog,
    reloadRace,
    clearNotice: () => setNotice(null),
  }
}
