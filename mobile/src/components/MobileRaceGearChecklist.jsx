import { useEffect, useRef, useState } from 'react'
import { request } from '../api'
import {
  CHECKLIST_LOAD_ERROR,
  CHECKLIST_SAVE_ERROR,
  GEAR_CHECKLIST_PATH,
  checklistProgress,
  errorMessage,
  gearChecklistGetPath,
  normalizeChecklist,
  normalizeGroups,
} from '../raceDetail'

function ChecklistProgress({ data }) {
  const progress = checklistProgress(data)
  return (
    <div className="mobile-checklist-progress">
      <p className="mobile-checklist-progress-text" role="status" aria-live="polite">{progress.text}</p>
      <div
        className="mobile-checklist-bar"
        role="progressbar"
        aria-label="强制装备准备进度"
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-valuenow={progress.ready}
        aria-valuetext={progress.text}
      >
        <span className="mobile-checklist-bar-fill" style={{ width: `${progress.percent}%` }} />
      </div>
    </div>
  )
}

// 强制装备清单：按已选组别逐组拉取公开详情解析出的条目；未选组别不发请求、不臆造条目。
// 勾选乐观更新并保存到服务端，失败回滚可重试；未勾选不影响报名与成绩记录。
export default function MobileRaceGearChecklist({ raceId, groups = [] }) {
  const groupList = normalizeGroups(groups)
  const groupKey = groupList.join('\u0000')
  const [byGroup, setByGroup] = useState({})
  const [pending, setPending] = useState({})
  const [actionErrors, setActionErrors] = useState({})
  const [failedActions, setFailedActions] = useState({})
  const epochRef = useRef(0)
  const tokensRef = useRef(new Map())
  const pendingRef = useRef(new Set())

  function loadOne(group, epoch, { keepData = false } = {}) {
    const token = (tokensRef.current.get(group) || 0) + 1
    tokensRef.current.set(group, token)
    setByGroup((prev) => ({
      ...prev,
      [group]: keepData && prev[group]?.data
        ? { ...prev[group], loading: true, error: '' }
        : { loading: true, error: '', data: null },
    }))
    return request(gearChecklistGetPath(raceId, group)).then(
      (data) => {
        if (epochRef.current !== epoch || tokensRef.current.get(group) !== token) return
        setByGroup((prev) => ({
          ...prev,
          [group]: { loading: false, error: '', data: normalizeChecklist(data) },
        }))
      },
      (error) => {
        if (epochRef.current !== epoch || tokensRef.current.get(group) !== token) return
        setByGroup((prev) => ({
          ...prev,
          [group]: {
            loading: false,
            error: errorMessage(error, CHECKLIST_LOAD_ERROR),
            data: keepData ? (prev[group]?.data || null) : null,
          },
        }))
      },
    )
  }

  useEffect(() => {
    epochRef.current += 1
    const epoch = epochRef.current
    tokensRef.current = new Map()
    pendingRef.current = new Set()
    setPending({})
    setActionErrors({})
    setFailedActions({})
    if (!groupList.length) {
      setByGroup({})
      return undefined
    }
    const initial = {}
    for (const group of groupList) initial[group] = { loading: true, error: '', data: null }
    setByGroup(initial)
    for (const group of groupList) loadOne(group, epoch)
    return () => { epochRef.current += 1 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raceId, groupKey])

  function retryGroup(group) {
    setActionErrors((prev) => {
      if (!prev[group]) return prev
      const next = { ...prev }
      delete next[group]
      return next
    })
    loadOne(group, epochRef.current)
  }

  async function toggleItem(group, itemText, nextChecked) {
    const key = `${group}\u0000${itemText}`
    if (pendingRef.current.has(key)) return
    const snapshot = byGroup[group]?.data
    if (!snapshot) return
    const previousChecked = snapshot.items.some((entry) => entry.item === itemText && entry.checked)
    const epoch = epochRef.current
    pendingRef.current.add(key)
    setPending((prev) => ({ ...prev, [key]: true }))
    setActionErrors((prev) => {
      if (!prev[group]) return prev
      const next = { ...prev }
      delete next[group]
      return next
    })
    setFailedActions((prev) => {
      if (!prev[group]) return prev
      const next = { ...prev }
      delete next[group]
      return next
    })
    const applyChecked = (value) => {
      if (epochRef.current !== epoch) return
      setByGroup((prev) => {
        const target = prev[group]
        if (!target?.data) return prev
        const items = target.data.items.map((entry) => (
          entry.item === itemText ? { ...entry, checked: value } : entry
        ))
        return { ...prev, [group]: { ...target, data: { ...target.data, items } } }
      })
    }
    applyChecked(nextChecked)
    try {
      const saved = await request(GEAR_CHECKLIST_PATH, {
        method: 'PUT',
        data: { raceId, group, item: itemText, checked: nextChecked },
      })
      if (saved && typeof saved.checked === 'boolean') applyChecked(saved.checked)
    } catch (error) {
      if (epochRef.current === epoch) {
        applyChecked(previousChecked)
        setActionErrors((prev) => ({
          ...prev,
          [group]: errorMessage(error, CHECKLIST_SAVE_ERROR),
        }))
        setFailedActions((prev) => ({ ...prev, [group]: { item: itemText, checked: nextChecked } }))
      }
    } finally {
      pendingRef.current.delete(key)
      setPending((prev) => {
        if (!prev[key]) return prev
        const next = { ...prev }
        delete next[key]
        return next
      })
    }
  }

  const hasGroups = groupList.length > 0

  return (
    <section
      className="mobile-detail-card mobile-race-panel"
      aria-labelledby="mobile-gear-checklist-heading"
    >
      <div className="mobile-race-panel-head">
        <div>
          <span className="mobile-race-panel-eyebrow">GEAR CHECKLIST</span>
          <h2 id="mobile-gear-checklist-heading" tabIndex={-1} className="mobile-race-panel-title">
            强制装备清单
          </h2>
        </div>
      </div>

      {!hasGroups ? (
        <p className="mobile-checklist-empty">
          请先在「我的赛事」中选择参赛组别后查看强制装备清单。
        </p>
      ) : (
        <>
          {groupList.map((group, index) => {
            const state = byGroup[group] || { loading: true, error: '', data: null }
            const headingId = `mobile-gear-checklist-group-${index}`
            const actionError = actionErrors[group] || ''
            const failed = failedActions[group] || null
            const data = state.data
            return (
              <article key={group} className="mobile-checklist-group" aria-labelledby={headingId}>
                <h3 id={headingId} className="mobile-checklist-group-title">{group}</h3>
                {state.loading ? (
                  <p className="mobile-checklist-loading" role="status" aria-live="polite">
                    正在加载「{group}」强制装备清单…
                  </p>
                ) : state.error ? (
                  <div className="mobile-race-error-row" role="alert">
                    <span>{state.error}</span>
                    <button type="button" className="mobile-retry-btn" onClick={() => retryGroup(group)}>
                      重试
                    </button>
                  </div>
                ) : data && data.items.length > 0 ? (
                  <>
                    <ChecklistProgress data={data} />
                    {actionError && (
                      <div className="mobile-race-error-row" role="alert">
                        <span>{actionError}</span>
                        {failed && (
                          <button
                            type="button"
                            className="mobile-retry-btn"
                            onClick={() => toggleItem(group, failed.item, failed.checked)}
                          >
                            重试
                          </button>
                        )}
                      </div>
                    )}
                    <ul className="mobile-checklist-list" role="list">
                      {data.items.map((entry) => {
                        const key = `${group}\u0000${entry.item}`
                        const isPending = Boolean(pending[key])
                        return (
                          <li key={entry.item}>
                            <label className="mobile-checklist-label">
                              <input
                                type="checkbox"
                                checked={entry.checked}
                                disabled={isPending}
                                onChange={(event) => toggleItem(group, entry.item, event.target.checked)}
                              />
                              <span>{entry.item}</span>
                              {isPending && <span className="mobile-checklist-saving">保存中…</span>}
                            </label>
                          </li>
                        )
                      })}
                    </ul>
                  </>
                ) : (
                  <div className="mobile-checklist-raw">
                    <p className="mobile-checklist-empty">
                      未从公开详情中识别到强制装备条目{data?.rawText?.trim() ? '，以下为参赛要求原文。' : '。'}
                    </p>
                    {data?.rawText?.trim() ? (
                      <>
                        <h4>参赛要求</h4>
                        <p className="mobile-checklist-raw-text">{data.rawText}</p>
                      </>
                    ) : (
                      <p className="mobile-checklist-empty">该组别公开详情未提供参赛要求文本。</p>
                    )}
                  </div>
                )}
              </article>
            )
          })}
          <p className="mobile-checklist-hint">未勾选不影响报名与成绩记录，仅作赛前提示。</p>
        </>
      )}
    </section>
  )
}
