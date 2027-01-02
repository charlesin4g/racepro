import { formatDateLabel, groupByDate } from '../../../shared/trainingCalendar.js'
import { sortedByDateDesc, trainingTypeMeta } from '../../../shared/trainings.js'
import { trainingListDetails } from '../trainingView.js'
import { IconEdit, IconTrash } from './mobile-training-icons.jsx'

// 训练列表视图：按日期倒序分组（同日多条），可点开编辑/删除。
export default function MobileTrainingList({ items, loading, onEdit, onDelete, emptyText }) {
  const groups = groupByDate(sortedByDateDesc(items))
  if (!groups.length) {
    return (
      <section className="mobile-training-panel" aria-label="训练记录列表">
        <div className="mobile-empty-state mobile-training-empty">
          <p>{loading ? '正在加载训练…' : (emptyText || '还没有训练记录，先手动打卡一次吧。')}</p>
        </div>
      </section>
    )
  }
  return (
    <section className="mobile-training-panel" aria-label="训练记录列表">
      {groups.map((group) => (
        <div key={group.date} className="mobile-training-list-group">
          <h3 className="mobile-training-list-date">{formatDateLabel(group.date)}</h3>
          <ul className="mobile-training-list" role="list">
            {group.entries.map((item) => {
              const meta = trainingTypeMeta(item.type)
              const gearName = String(item.gearName ?? '').trim()
              const details = trainingListDetails(item)
              return (
                <li key={item.id} className="mobile-training-list-item">
                  <div className="mobile-training-list-main">
                    <div className="mobile-training-list-summary">
                      <span className={`mobile-training-pill is-${meta.tone}`}>{meta.label}</span>
                      <span className="mobile-training-list-details">{details || '无距离/时长数据'}</span>
                    </div>
                    {item.notes && <p className="mobile-training-list-notes">{item.notes}</p>}
                    {gearName && <p className="mobile-training-list-gear">装备：{gearName}</p>}
                  </div>
                  <div className="mobile-training-list-actions">
                    <button
                      type="button"
                      className="mobile-training-row-btn"
                      onClick={() => onEdit(item)}
                      aria-label={`编辑 ${item.date} 的${meta.sentenceLabel}打卡`}
                    >
                      <IconEdit size={14} /> 编辑
                    </button>
                    <button
                      type="button"
                      className="mobile-training-row-btn is-danger"
                      onClick={() => onDelete(item)}
                      aria-label={`删除 ${item.date} 的${meta.sentenceLabel}打卡`}
                    >
                      <IconTrash size={14} /> 删除
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </section>
  )
}
