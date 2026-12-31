import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { IconClipboardList, IconPackage } from './Icons'
import { normalizeSelectedGroups } from '../data/myRaces'
import { getGearChecklist, saveGearChecklist } from '../data/gear'

function normalizeChecklist(data) {
  const rawItems = Array.isArray(data?.items) ? data.items : []
  const items = rawItems
    .filter((entry) => entry && typeof entry.item === 'string' && entry.item.trim())
    .map((entry) => ({ item: entry.item, checked: Boolean(entry.checked) }))
  return {
    raceId: typeof data?.raceId === 'string' ? data.raceId : '',
    group: typeof data?.group === 'string' ? data.group : '',
    rawText: typeof data?.rawText === 'string' ? data.rawText : '',
    items,
  }
}

function readyOf(data) {
  return data.items.filter((entry) => entry.checked).length
}

function ChecklistProgress({ data }) {
  const total = data.items.length
  const ready = readyOf(data)
  return (
    <div className="gear-checklist-progress-wrap">
      <p className="gear-checklist-progress" role="status" aria-live="polite">已准备 {ready}/{total}</p>
      <div
        className="gear-checklist-bar"
        role="progressbar"
        aria-label="强制装备准备进度"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={ready}
        aria-valuetext={`已准备 ${ready}/${total}`}
      >
        <span className="gear-checklist-bar-fill" style={{ width: `${total ? Math.round((ready / total) * 100) : 0}%` }} />
      </div>
    </div>
  )
}

/**
 * 强制装备清单（事项 296）：依据赛事已选组别拉取公开详情解析出的条目，勾选仅作赛前提示。
 * - 未选组别：不发请求、不臆造条目
 * - 解析不到条目：只展示公开详情原文（参赛要求）与说明
 * - 勾选乐观更新，失败回滚并可重试；未勾选不影响报名与成绩记录
 */
export default function GearChecklist({ raceId, groups = [] }) {
  const groupList = normalizeSelectedGroups(groups)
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
    return getGearChecklist(raceId, group).then(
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
            error: error?.message || '强制装备清单加载失败，请重试。',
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
        const items = target.data.items.map((entry) => (entry.item === itemText ? { ...entry, checked: value } : entry))
        return { ...prev, [group]: { ...target, data: { ...target.data, items } } }
      })
    }
    applyChecked(nextChecked)
    try {
      const saved = await saveGearChecklist({ raceId, group, item: itemText, checked: nextChecked })
      if (saved && typeof saved.checked === 'boolean') applyChecked(saved.checked)
    } catch (error) {
      if (epochRef.current === epoch) {
        applyChecked(previousChecked)
        setActionErrors((prev) => ({
          ...prev,
          [group]: error?.message || '保存勾选状态失败，请重试。',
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
    <section className="panel gear-checklist" aria-labelledby="gear-checklist-heading">
      <div className="panel-h personal-result-head">
        <div className="personal-panel-heading">
          <h2 id="gear-checklist-heading" tabIndex={-1}>
            <IconClipboardList size={16} aria-hidden="true" /> 强制装备清单
          </h2>
        </div>
        <Link className="btn" to="/#gear">
          <IconPackage size={15} aria-hidden="true" /> 前往装备管理
        </Link>
      </div>

      {!hasGroups ? (
        <p className="gear-checklist-empty">请先在「我的赛事」中选择参赛组别后查看强制装备清单。</p>
      ) : (
        <>
          <div className="gear-checklist-groups">
            {groupList.map((group, index) => {
              const state = byGroup[group] || { loading: true, error: '', data: null }
              const headingId = `gear-checklist-group-${index}`
              const actionError = actionErrors[group] || ''
              const failed = failedActions[group] || null
              const data = state.data
              return (
                <article key={group} className="gear-checklist-group" aria-labelledby={headingId}>
                  <h3 id={headingId} className="gear-checklist-group-title">{group}</h3>
                  {state.loading ? (
                    <p className="gear-checklist-loading" role="status" aria-live="polite">
                      正在加载「{group}」强制装备清单…
                    </p>
                  ) : state.error ? (
                    <div className="gear-checklist-error" role="alert">
                      <span>{state.error}</span>
                      <button type="button" className="btn sm" onClick={() => retryGroup(group)}>重试</button>
                    </div>
                  ) : data && data.items.length > 0 ? (
                    <>
                      <ChecklistProgress data={data} />
                      {actionError && (
                        <div className="gear-checklist-error" role="alert">
                          <span>{actionError}</span>
                          {failed && (
                            <button
                              type="button"
                              className="btn sm"
                              onClick={() => toggleItem(group, failed.item, failed.checked)}
                            >
                              重试
                            </button>
                          )}
                        </div>
                      )}
                      <ul className="gear-checklist-list" role="list">
                        {data.items.map((entry) => {
                          const key = `${group}\u0000${entry.item}`
                          const isPending = Boolean(pending[key])
                          return (
                            <li key={entry.item} className="gear-checklist-item">
                              <label className="gear-checklist-label">
                                <input
                                  type="checkbox"
                                  checked={entry.checked}
                                  disabled={isPending}
                                  onChange={(event) => toggleItem(group, entry.item, event.target.checked)}
                                />
                                <span>{entry.item}</span>
                                {isPending && <span className="gear-checklist-saving">保存中…</span>}
                              </label>
                            </li>
                          )
                        })}
                      </ul>
                    </>
                  ) : (
                    <div className="gear-checklist-raw">
                      <p className="gear-checklist-empty">未从公开详情中识别到强制装备条目{data?.rawText?.trim() ? '，以下为参赛要求原文。' : '。'}</p>
                      {data?.rawText?.trim() ? (
                        <>
                          <h4>参赛要求</h4>
                          <p className="gear-checklist-raw-text">{data.rawText}</p>
                        </>
                      ) : (
                        <p className="gear-checklist-empty">该组别公开详情未提供参赛要求文本。</p>
                      )}
                    </div>
                  )}
                </article>
              )
            })}
          </div>
          <p className="gear-checklist-hint">未勾选不影响报名与成绩记录，仅作赛前提示。</p>
        </>
      )}
    </section>
  )
}
