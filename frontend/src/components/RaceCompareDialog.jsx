import { useEffect, useMemo, useRef, useState } from 'react'
import ModalDialog from './ModalDialog'
import {
  MAX_COMPARE_RACES,
  PENDING_TEXT,
  RACE_LEVEL_GROUP,
  buildCompareTable,
  defaultGroupSelection,
} from '../data/raceCompare.js'

// 多赛事同屏对比弹层：按赛场分列、每场可各自选一个组别；空值显示「待公布」，不显示 0 占位。
export default function RaceCompareDialog({ open = false, entries = [], onClose, onRemove = null, onClear = null }) {
  const list = useMemo(() => (Array.isArray(entries) ? entries : []).slice(0, MAX_COMPARE_RACES), [entries])
  const [groupSelections, setGroupSelections] = useState({})

  // 打开或已选赛事变化时，按已选组别/第一组初始化每场组别选择。
  useEffect(() => {
    if (!open) return
    setGroupSelections((prev) => {
      const next = {}
      for (const entry of list) {
        const race = entry.race || {}
        const names = Array.isArray(race.groups) ? race.groups.map((g) => String(g?.name ?? '').trim()).filter(Boolean) : []
        const preserved = prev[entry.raceId]
        if (preserved === RACE_LEVEL_GROUP || (preserved && names.includes(preserved))) next[entry.raceId] = preserved
        else next[entry.raceId] = defaultGroupSelection(race, entry.selectedGroups || [])
      }
      return next
    })
  }, [open, list])

  const table = useMemo(
    () => buildCompareTable(list.map((entry) => ({ race: entry.race })), groupSelections),
    [list, groupSelections],
  )
  // 关闭时重置弹层状态，下次打开以最新选择为准。
  useEffect(() => {
    if (open) return
    setGroupSelections({})
  }, [open])

  function changeGroup(raceId, value) {
    setGroupSelections((prev) => ({ ...prev, [raceId]: value }))
  }

  function renderCells(row) {
    return row.cells.map((cell, index) => (
      <td key={index} className={cell.pending ? 'compare-cell pending' : 'compare-cell'}>
        {cell.list ? (
          <ul className="compare-requirements">
            {cell.list.map((line, lineIndex) => <li key={lineIndex}>{line}</li>)}
          </ul>
        ) : cell.text}
      </td>
    ))
  }

  return (
    <ModalDialog
      open={open}
      id="race-compare-dialog"
      title={`多赛事对比（${table.columns.length} 场）`}
      description="数值来自已加载的赛事数据；缺失字段显示「待公布」，参赛要求原样展示，不做自动资格判断。"
      onClose={onClose}
      className="compare-dialog"
    >
      {!table.columns.length ? (
        <p className="decision-empty" role="status">尚未选择要对比的赛事。</p>
      ) : (
        <>
          <div className="table-wrap compare-scroll">
            <table className="compare-table">
              <caption className="visually-hidden">多赛事对比表</caption>
              <thead>
                <tr>
                  <th scope="col" className="compare-row-label">对比项</th>
                  {table.columns.map((column) => (
                    <th scope="col" key={column.raceId}>
                      <span className="compare-col-name">{column.name}</span>
                      {column.groups.length > 0 ? (
                        <label className="compare-group-pick">
                          <span>组别</span>
                          <select
                            aria-label={`${column.name} 对比组别`}
                            value={groupSelections[column.raceId] || RACE_LEVEL_GROUP}
                            onChange={(event) => changeGroup(column.raceId, event.target.value)}
                          >
                            {column.groups.map((name) => (
                              <option key={name} value={name}>{name}</option>
                            ))}
                            <option value={RACE_LEVEL_GROUP}>赛事级（不选组别）</option>
                          </select>
                        </label>
                      ) : (
                        <span className="compare-group-none">未公布组别</span>
                      )}
                      {onRemove && (
                        <button
                          type="button"
                          className="btn sm compare-remove"
                          aria-label={`从对比中移除「${column.name}」`}
                          onClick={() => onRemove(column.raceId)}
                        >
                          移出对比
                        </button>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="compare-section-row"><th scope="colgroup" colSpan={table.columns.length + 1}>赛事信息</th></tr>
                {table.raceRows.map((row) => (
                  <tr key={row.key}>
                    <th scope="row" className="compare-row-label">{row.label}</th>
                    {renderCells(row)}
                  </tr>
                ))}
                <tr className="compare-section-row"><th scope="colgroup" colSpan={table.columns.length + 1}>组别维度（每场可各选一个组别）</th></tr>
                {table.groupRows.map((row) => (
                  <tr key={row.key}>
                    <th scope="row" className="compare-row-label">{row.label}</th>
                    {renderCells(row)}
                  </tr>
                ))}
                <tr key="requirements">
                  <th scope="row" className="compare-row-label">{'参赛要求（原文）'}</th>
                  {renderCells(table.requirementRow)}
                </tr>
              </tbody>
            </table>
          </div>
          <p className="decision-note">参赛要求仅原样展示最新主办方文本；报名资格请以官方公告为准。文本单位不同时原样展示，未做换算。对比数值仅供参考，以主办方最新公告为准。</p>
          <div className="decision-dialog-actions">
            <button type="button" className="btn" onClick={() => onClear?.()}>清空选择</button>
            <button type="button" className="btn primary" onClick={() => onClose?.()}>关闭</button>
          </div>
        </>
      )}
      {!table.columns.length && (
        <div className="decision-dialog-actions">
          <button type="button" className="btn primary" onClick={() => onClose?.()}>关闭</button>
        </div>
      )}
    </ModalDialog>
  )
}
