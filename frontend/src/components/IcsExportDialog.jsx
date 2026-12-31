import { useEffect, useMemo, useRef, useState } from 'react'
import ModalDialog from './ModalDialog'
import {
  DEFAULT_LEAD_DAYS,
  LEAD_DAY_OPTIONS,
  buildCalendar,
  downloadIcsFile,
  normalizeLeadDaysOption,
} from '../data/icsExport.js'

// 一次性导出 .ics：勾选赛事与提醒提前量后生成文件，由用户自己的日历 App 触发 VALARM 提醒。
export default function IcsExportDialog({
  open = false,
  items = [],
  onClose,
  groupPicker = false,
  initialSelectedIds = null,
  initialGroups = null,
  download = downloadIcsFile,
}) {
  const [selected, setSelected] = useState([])
  const [leadDays, setLeadDays] = useState([...DEFAULT_LEAD_DAYS])
  const [groups, setGroups] = useState([])
  const [result, setResult] = useState(null)

  const list = useMemo(() => (Array.isArray(items) ? items.filter(Boolean) : []), [items])
  const singleItem = groupPicker && list.length === 1 ? list[0] : null
  const singleGroups = useMemo(() => {
    if (!singleItem) return []
    const raceGroups = Array.isArray(singleItem.race?.groups) ? singleItem.race.groups : []
    const seen = new Set()
    const names = []
    for (const group of raceGroups) {
      const name = String(group?.name ?? '').trim()
      if (!name || seen.has(name)) continue
      seen.add(name)
      names.push(name)
    }
    return names
  }, [singleItem])

  // 依赖稳定键（id 列表 / 组别列表 / 初始选择），避免父组件重渲染生成新数组时把用户勾选重置。
  const latestRef = useRef({ list, singleItem, singleGroups, initialSelectedIds, initialGroups })
  latestRef.current = { list, singleItem, singleGroups, initialSelectedIds, initialGroups }
  const idsKey = list.map((item) => item.id).join('\u0001')
  const singleGroupsKey = singleGroups.join('\u0001')
  const initialIdsKey = Array.isArray(initialSelectedIds) ? initialSelectedIds.join('\u0001') : ''
  const initialGroupsKey = Array.isArray(initialGroups) ? initialGroups.join('\u0001') : ''

  useEffect(() => {
    if (!open) return
    const { list: items, singleItem: single, singleGroups: groupsAvailable, initialSelectedIds: initialIds, initialGroups: presetGroups } = latestRef.current
    const ids = items.map((item) => item.id)
    const initial = Array.isArray(initialIds) ? ids.filter((id) => initialIds.includes(id)) : ids
    setSelected(initial)
    setLeadDays([...DEFAULT_LEAD_DAYS])
    if (single) {
      const wanted = (Array.isArray(presetGroups) ? presetGroups : [])
        .map((name) => String(name ?? '').trim())
        .filter((name) => groupsAvailable.includes(name))
      setGroups(wanted.length ? wanted : groupsAvailable)
    } else {
      setGroups([])
    }
    setResult(null)
  }, [open, idsKey, singleGroupsKey, initialIdsKey, initialGroupsKey])

  const locked = Boolean(result?.ok)
  const selectedItems = list.filter((item) => selected.includes(item.id))

  function toggleSelected(id) {
    if (locked) return
    setResult(null)
    setSelected((prev) => (prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id]))
  }

  function toggleLead(days) {
    if (locked) return
    setResult(null)
    setLeadDays((prev) => (prev.includes(days) ? prev.filter((value) => value !== days) : [...prev, days]))
  }

  function toggleGroup(name) {
    if (locked) return
    setResult(null)
    setGroups((prev) => (prev.includes(name) ? prev.filter((value) => value !== name) : [...prev, name]))
  }

  function handleGenerate() {
    if (!selectedItems.length) {
      setResult({ ok: false, message: '请先勾选至少一场赛事。' })
      return
    }
    const calendarItems = selectedItems.map((item) => ({
      race: item.race,
      selectedGroups: groupPicker ? groups : (item.selectedGroups || []),
      snapshot: Boolean(item.snapshot),
    }))
    const built = buildCalendar({
      items: calendarItems,
      leadDays: normalizeLeadDaysOption(leadDays),
      now: new Date(),
    })
    if (!built.content || !built.eventCount) {
      setResult({
        ok: false,
        message: '所选赛事缺少可解析的比赛日期与报名截止时间，未生成日历文件。',
        warnings: built.warnings,
      })
      return
    }
    try {
      download(built.filename, built.content)
    } catch (error) {
      setResult({
        ok: false,
        message: error?.message || '下载日历文件失败，请检查浏览器下载设置后重试。',
        warnings: built.warnings,
      })
      return
    }
    setResult({
      ok: true,
      message: `已生成 ${built.filename}，共 ${built.eventCount} 个日程；请导入 Google / Apple / Outlook 日历查看。`,
      warnings: built.warnings,
      filename: built.filename,
      eventCount: built.eventCount,
    })
  }

  return (
    <ModalDialog
      open={open}
      id="ics-export-dialog"
      title="导出日历 (.ics)"
      description="一次性下载到你的日历 App；提醒由日历 App 自带的 VALARM 触发，不做订阅链接或后台提醒。"
      onClose={onClose}
      className="ics-dialog"
    >
      {list.length === 0 ? (
        <p className="decision-empty" role="status">还没有可导出的赛事，请先在赛事广场把赛事加入「我的赛事」。</p>
      ) : (
        <>
          <fieldset className="decision-fieldset">
            <legend>选择要导出的赛事（{selected.length} / {list.length}）</legend>
            <ul className="ics-item-list">
              {list.map((item) => (
                <li key={item.id}>
                  <label className="decision-check">
                    <input
                      type="checkbox"
                      checked={selected.includes(item.id)}
                      disabled={locked}
                      onChange={() => toggleSelected(item.id)}
                    />
                    <span className="decision-check-text">
                      <strong>{item.name || '未命名赛事'}</strong>
                      <span className="decision-check-meta">
                        {item.race?.date || '日期待公布'}
                        {item.snapshot ? ' · 详情暂不可用，按已保存快照生成全天事件' : ''}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>

          {singleItem && singleGroups.length > 0 && (
            <fieldset className="decision-fieldset">
              <legend>选择组别（不勾选则按赛事级导出）</legend>
              <div className="ics-group-list">
                {singleGroups.map((name) => (
                  <label className="decision-check" key={name}>
                    <input
                      type="checkbox"
                      checked={groups.includes(name)}
                      disabled={locked}
                      onChange={() => toggleGroup(name)}
                    />
                    <span className="decision-check-text"><strong>{name}</strong></span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          <fieldset className="decision-fieldset">
            <legend>提醒提前量（截止 / 开赛前，可多选）</legend>
            <div className="ics-lead-list">
              {LEAD_DAY_OPTIONS.map((days) => (
                <label className="decision-check" key={days}>
                  <input
                    type="checkbox"
                    checked={leadDays.includes(days)}
                    disabled={locked}
                    onChange={() => toggleLead(days)}
                  />
                  <span className="decision-check-text"><strong>{days} 天前</strong></span>
                </label>
              ))}
            </div>
            {leadDays.length === 0 && (
              <p className="decision-hint">未选择提醒提前量，生成的日程不会包含 VALARM 提醒。</p>
            )}
          </fieldset>

          {result && (
            <div className={`decision-result${result.ok ? ' is-ok' : ' is-error'}`} role={result.ok ? 'status' : 'alert'}>
              <p>{result.message}</p>
              {result.warnings?.length > 0 && (
                <ul>
                  {result.warnings.map((warning, index) => (
                    <li key={index}>{warning.message}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {!result?.ok && (
            <p className="decision-note">事件备注会写入「非官方日程，以主办方公告为准」；时间缺失或关门时长非数字时会跳过对应字段。</p>
          )}

          <div className="decision-dialog-actions">
            <button type="button" className="btn" onClick={() => onClose?.()}>
              {result?.ok ? '完成' : '取消'}
            </button>
            {!result?.ok && (
              <button
                type="button"
                className="btn primary"
                disabled={selected.length === 0 || locked}
                onClick={handleGenerate}
              >
                生成并下载 .ics
              </button>
            )}
          </div>
        </>
      )}
    </ModalDialog>
  )
}
