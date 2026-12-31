import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { IconAlert, IconCheck, IconDownload, IconRefresh } from '../components/Icons'
import { useApp } from '../context/AppContext'
import {
  applyMyRaceMigration,
  backupFileName,
  buildMyRacesBackup,
  canCleanLocalAfterApply,
  clearLocalLegacyRaces,
  dryRunMyRaceMigration,
  formatChangedFields,
  formatGroupList,
  mergeApplyResult,
  migrationActionDetail,
  migrationActionLabel,
  migrationActionTone,
  normalizeApplyResult,
  normalizeDryRunResult,
  readLocalLegacyRaces,
  toMigrationItems,
} from '../data/myRaces'

const STEPS = [
  { step: 1, label: '备份与检测' },
  { step: 2, label: '差异预览' },
  { step: 3, label: '确认应用与收尾' },
]

function pad2(value) {
  return String(value).padStart(2, '0')
}

function formatDateTime(iso) {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return String(iso)
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
}

function localRaceSnapshots(items) {
  const map = new Map()
  for (const item of items) {
    if (item && typeof item === 'object' && typeof item.raceId === 'string' && item.raceId && !map.has(item.raceId)) {
      map.set(item.raceId, item)
    }
  }
  return map
}

// 阶段 01：本地个人赛事迁移向导（/ #data-migration）。
// 确定性优先级：账号服务端数据 > 浏览器本地旧记录；先备份，再 dry-run 差异预览，最后确认应用（幂等）。
// 默认不清理本地旧数据，仅全部成功（无失败、无跳过）且用户显式勾选时移除 race-assistant-my-races-v1。
export default function DataMigration() {
  const {
    refreshMigrationStatus,
    reloadMyRaces,
    refreshLocalLegacyRaces,
    migrationStatus = null,
  } = useApp() || {}
  const [localItems] = useState(() => (
    typeof window !== 'undefined' ? readLocalLegacyRaces(window.localStorage) : []
  ))
  const migrationItems = useMemo(() => toMigrationItems(localItems), [localItems])
  const snapshots = useMemo(() => localRaceSnapshots(localItems), [localItems])
  const [step, setStep] = useState(1)
  const [backup, setBackup] = useState(null)
  const [backupError, setBackupError] = useState('')
  const [dryRun, setDryRun] = useState({ status: 'idle', data: null, error: '' })
  const [applyResult, setApplyResult] = useState(null)
  const [applyError, setApplyError] = useState('')
  const [applying, setApplying] = useState(false)
  const [cleanLocal, setCleanLocal] = useState(false)
  const [localCleared, setLocalCleared] = useState(false)
  const [statusNote, setStatusNote] = useState('')
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const runDryRun = useCallback(async () => {
    setDryRun({ status: 'loading', data: null, error: '' })
    try {
      const raw = await dryRunMyRaceMigration(migrationItems)
      if (!mountedRef.current) return
      setDryRun({ status: 'ready', data: normalizeDryRunResult(raw), error: '' })
    } catch (error) {
      if (!mountedRef.current) return
      setDryRun({ status: 'error', data: null, error: error?.message || '差异预览失败，请稍后重试。' })
    }
  }, [migrationItems])

  function downloadBackup() {
    try {
      const created = buildMyRacesBackup(localItems)
      const fileName = backupFileName(new Date(created.exportedAt))
      const blob = new Blob([JSON.stringify(created, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = fileName
      link.style.display = 'none'
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => {
        try { URL.revokeObjectURL(url) } catch { /* 忽略释放失败 */ }
      }, 0)
      setBackup({ ...created, fileName })
      setBackupError('')
    } catch (error) {
      const detail = typeof error?.message === 'string' && error.message.trim()
        ? error.message.trim()
        : '请检查浏览器下载权限后重试。'
      setBackupError(detail)
    }
  }

  function goToPreview() {
    if (!backup) return
    setStep(2)
    if (dryRun.status !== 'ready' && dryRun.status !== 'loading') runDryRun()
  }

  async function runApply(itemsToApply, { retry = false } = {}) {
    if (applying || !backup) return
    if (!Array.isArray(itemsToApply) || itemsToApply.length === 0) return
    setApplying(true)
    setApplyError('')
    setStatusNote('')
    try {
      const raw = await applyMyRaceMigration(itemsToApply)
      if (!mountedRef.current) return
      const normalized = normalizeApplyResult(raw)
      const merged = retry && applyResult ? mergeApplyResult(applyResult, normalized) : normalized
      setApplyResult(merged)
      setStep(3)
      if (merged.failed.length === 0) {
        // 后端在全部成功且 items 非空时写入账号维度完成标记；这里同步刷新上下文状态与列表。
        // 收尾刷新失败不影响已应用的迁移结果，只给出重新确认的提示。
        try {
          const refreshed = await refreshMigrationStatus?.()
          await reloadMyRaces?.()
          if (canCleanLocalAfterApply(merged, cleanLocal)) {
            clearLocalLegacyRaces(window.localStorage)
            if (mountedRef.current) setLocalCleared(true)
            refreshLocalLegacyRaces?.()
          }
          if (refreshed && refreshed.migrated === false) {
            if (mountedRef.current) setStatusNote('服务端完成标记尚未更新，请稍后重新打开本页确认。')
          }
        } catch {
          if (mountedRef.current) setStatusNote('迁移已应用，但刷新账号状态失败，请稍后重新打开本页确认。')
        }
      }
    } catch (error) {
      if (!mountedRef.current) return
      setStep(3)
      setApplyError(error?.message || '应用失败，请稍后重试。')
    } finally {
      if (mountedRef.current) setApplying(false)
    }
  }

  function retryFailed() {
    const failed = applyResult?.failed || []
    if (!failed.length || applying) return undefined
    const failedIds = new Set(failed.map((item) => item.raceId))
    const seen = new Set()
    // 只重试失败项；同一 raceId 仅提交一次（服务端幂等）。
    const retryItems = migrationItems.filter((item) => {
      if (!failedIds.has(item.raceId) || seen.has(item.raceId)) return false
      seen.add(item.raceId)
      return true
    })
    if (!retryItems.length) return undefined
    return runApply(retryItems, { retry: true })
  }

  function raceNameFor(raceId) {
    const snapshot = raceId ? snapshots.get(raceId) : null
    const name = typeof snapshot?.name === 'string' ? snapshot.name.trim() : ''
    return name || raceId || '未知赛事'
  }

  if (localItems.length === 0) {
    return (
      <section className="empty-state">
        <h1>当前浏览器没有需要迁移的本地记录</h1>
        <p>当前账号的个人赛事直接保存在服务端，不需要迁移。</p>
        <div className="empty-state-actions">
          <Link className="btn primary" to="/#my-races">查看我的赛事</Link>
        </div>
      </section>
    )
  }

  const dryRunData = dryRun.status === 'ready' ? dryRun.data : null
  const summary = dryRunData?.summary || null
  const actionableCount = dryRunData ? dryRunData.items.length - dryRunData.summary.invalid : 0

  return (
    <div className="data-migration">
      <div className="crumb">
        <Link to="/#my-races">我的赛事</Link>
        <span>/</span>
        <span className="now" aria-current="page">本地数据迁移</span>
      </div>

      <section className="hero migration-hero">
        <div>
          <span className="eyebrow">RacePro · 数据迁移</span>
          <h1>本地数据迁移</h1>
          <p>以最新获取到的为准：账号服务端数据优先于浏览器本地旧记录。迁移前先备份，确认差异后再应用。</p>
        </div>
        <ol className="migration-steps" aria-label="迁移步骤">
          {STEPS.map((item) => (
            <li
              key={item.step}
              className={`migration-step${step === item.step ? ' current' : step > item.step ? ' done' : ''}`}
              aria-current={step === item.step ? 'step' : undefined}
            >
              <span className="migration-step-num" aria-hidden="true">{item.step}</span>
              <span>{item.label}</span>
            </li>
          ))}
        </ol>
      </section>

      {migrationStatus?.migrated === true && (
        <div className="success-banner info" role="status">
          <IconCheck size={16} />
          <span>
            当前账号此前已完成迁移{migrationStatus.migratedAt ? `（${formatDateTime(migrationStatus.migratedAt)}）` : ''}；本次可重复检查差异，重复应用不会产生重复记录。
          </span>
        </div>
      )}

      {step === 1 && (
        <section className="panel migration-panel" aria-labelledby="migration-backup-heading">
          <h2 id="migration-backup-heading"><IconDownload size={15} /> ① 备份与检测</h2>
          <p>
            检测到当前浏览器有 <strong>{localItems.length}</strong> 条本地旧记录（键 <code>race-assistant-my-races-v1</code>）。请先下载 JSON 备份留存；未完成备份前不能进入差异预览与应用。
          </p>
          <div className="migration-actions">
            <button type="button" className="btn primary" onClick={downloadBackup}>
              <IconDownload size={14} /> {backup ? '重新下载本地 JSON 备份' : '下载本地 JSON 备份'}
            </button>
            {backup && (
              <span className="migration-backup-done" role="status">
                <IconCheck size={14} /> 已备份：{backup.fileName}（导出时间 {formatDateTime(backup.exportedAt)}）
              </span>
            )}
          </div>
          {backupError && (
            <p className="field-error" role="alert">下载备份失败：{backupError}；请重试备份后再继续。</p>
          )}
          {!backup && !backupError && (
            <p className="migration-hint">下载备份文件后才会启用「下一步」。</p>
          )}
          <div className="profile-actions migration-actions">
            <Link className="btn" to="/#my-races">稍后处理</Link>
            <button type="button" className="btn primary" onClick={goToPreview} disabled={!backup}>
              下一步：查看差异预览
            </button>
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="panel migration-panel" aria-labelledby="migration-diff-heading">
          <h2 id="migration-diff-heading">② 差异预览（dry-run，只读）</h2>
          {dryRun.status === 'loading' && (
            <p className="my-races-sync" role="status" aria-live="polite">正在比对服务端与本地记录（dry-run）…</p>
          )}
          {dryRun.status === 'error' && (
            <div className="my-race-load-error" role="alert">
              <span>差异预览失败：{dryRun.error}</span>
              <button type="button" className="btn sm" onClick={runDryRun}>
                <IconRefresh size={13} /> 重新加载差异
              </button>
            </div>
          )}
          {dryRunData && summary && (
            <>
              <p className="migration-summary">
                共 {dryRunData.items.length} 条：新增 {summary.insert} 条、一致 {summary.same} 条、以服务端为准覆盖本地 {summary.overwrite} 条、无效跳过 {summary.invalid} 条。
              </p>
              {summary.invalid > 0 && (
                <p className="migration-hint" role="status">
                  有 {summary.invalid} 条无效记录将被跳过，不影响其余条目继续应用。
                </p>
              )}
              <div className="table-wrap">
                <table className="migration-table">
                  <caption className="visually-hidden">本地旧记录与服务端数据的差异（只读）</caption>
                  <thead>
                    <tr>
                      <th scope="col">赛事</th>
                      <th scope="col">判定</th>
                      <th scope="col">变化字段</th>
                      <th scope="col">本地旧值（实际参加组别）</th>
                      <th scope="col">服务端当前值（实际参加组别）</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dryRunData.items.map((row) => {
                      const snapshot = row.raceId ? snapshots.get(row.raceId) : null
                      const name = (typeof snapshot?.name === 'string' && snapshot.name.trim()) || row.raceId || '（无赛事 ID）'
                      const showRaceId = Boolean(row.raceId) && name !== row.raceId
                      return (
                        <tr key={row.key} className={`migration-row migration-row-${row.action}`}>
                          <th scope="row">
                            <span className="migration-race-name">{name}</span>
                            {showRaceId && <span className="migration-race-id">{row.raceId}</span>}
                          </th>
                          <td>
                            <span className={`pill ${migrationActionTone(row.action)}`}>{migrationActionLabel(row.action)}</span>
                            <p className="migration-detail">{migrationActionDetail(row.action)}</p>
                          </td>
                          <td>{formatChangedFields(row.changedFields)}</td>
                          <td>
                            <span className="migration-groups">
                              {row.local ? formatGroupList(row.local.selectedGroups) : '—'}
                            </span>
                          </td>
                          <td>
                            <span className="migration-groups">
                              {row.authority ? formatGroupList(row.authority.selectedGroups) : '—'}
                            </span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              {summary.overwrite > 0 && (
                <p className="migration-note">判定为「以服务端为准覆盖本地」的条目会保留服务端当前组别，不采用本地旧值。</p>
              )}
            </>
          )}
          <div className="profile-actions migration-actions">
            <button type="button" className="btn" onClick={() => setStep(1)} disabled={applying}>上一步：备份与检测</button>
            <button
              type="button"
              className="btn primary"
              onClick={() => setStep(3)}
              disabled={dryRun.status !== 'ready' || !dryRunData || actionableCount <= 0}
            >
              下一步：确认应用
            </button>
          </div>
          {dryRunData && actionableCount <= 0 && (
            <p className="migration-hint">没有可应用的条目（全部为无效记录）。</p>
          )}
        </section>
      )}

      {step === 3 && (
        <section className="panel migration-panel" aria-labelledby="migration-apply-heading">
          <h2 id="migration-apply-heading">③ 确认应用与收尾</h2>
          {!applyResult && (
            <p>
              确认后按差异结果写入当前账号：仅新增服务端缺失的赛事；「一致」与「以服务端为准覆盖本地」的条目不会改写服务端已有组别；无效条目会被跳过。
            </p>
          )}
          {!applyResult && (
            <label className="migration-clean">
              <input
                type="checkbox"
                checked={cleanLocal}
                onChange={(event) => setCleanLocal(event.target.checked)}
                disabled={applying}
              />
              应用成功后清理浏览器本地旧数据（默认不勾选；仅全部成功且无跳过条目时才会清理）
            </label>
          )}
          {!backup && <p className="migration-hint">尚未完成备份，不能应用。</p>}
          {applyError && (
            <div className="success-banner error" role="alert">
              <IconAlert size={16} />
              <span>应用失败：{applyError}（本地旧数据未清理，可重试）</span>
            </div>
          )}
          {applying && (
            <p className="my-races-sync" role="status" aria-live="polite">正在应用迁移，请稍候…</p>
          )}
          {!applyResult && (
            <div className="profile-actions migration-actions">
              <button type="button" className="btn" onClick={() => setStep(2)} disabled={applying}>上一步：差异预览</button>
              <button
                type="button"
                className="btn primary"
                onClick={() => runApply(migrationItems)}
                disabled={applying || !backup || actionableCount <= 0}
              >
                {applying ? '正在应用…' : '确认应用'}
              </button>
            </div>
          )}
          {applyResult && (
            <>
              <div
                className={`success-banner${applyResult.failed.length ? ' error' : ''}`}
                role={applyResult.failed.length ? 'alert' : 'status'}
              >
                {applyResult.failed.length ? <IconAlert size={16} /> : <IconCheck size={16} />}
                <div>
                  <b>{applyResult.failed.length ? '部分条目应用失败' : '迁移已应用'}</b>
                  <p>
                    新增 {applyResult.inserted} 条、一致 {applyResult.same} 条、以服务端为准覆盖 {applyResult.overwritten} 条、跳过 {applyResult.skipped} 条{applyResult.failed.length ? `、失败 ${applyResult.failed.length} 条` : ''}。
                  </p>
                </div>
              </div>
              {applyResult.failed.length > 0 && (
                <div className="migration-failed" role="alert">
                  <p className="field-error">以下条目未能应用，本地旧数据已保留；可只重试失败项：</p>
                  <ul>
                    {applyResult.failed.map((item, index) => (
                      <li key={`${item.raceId}-${index}`}>
                        <strong>{raceNameFor(item.raceId)}</strong>：{item.reason}
                      </li>
                    ))}
                  </ul>
                  <button type="button" className="btn primary" onClick={retryFailed} disabled={applying}>
                    {applying ? '正在重试…' : '重试失败项'}
                  </button>
                </div>
              )}
              {statusNote && <p className="migration-hint" role="status">{statusNote}</p>}
              <p className="migration-clean-result" role="status">
                {localCleared
                  ? '已清理浏览器本地旧数据（race-assistant-my-races-v1）。'
                  : applyResult.failed.length > 0
                    ? '有失败条目，浏览器本地旧数据尚未清理。'
                    : applyResult.skipped > 0
                      ? '存在被跳过的无效记录，浏览器本地旧数据尚未清理，请核对后手动处理。'
                      : '浏览器本地旧数据已保留（未勾选清理）。'}
              </p>
              {applyResult.failed.length === 0 && (
                <div className="profile-actions migration-actions">
                  <Link className="btn primary" to="/#my-races">查看我的赛事</Link>
                  {backup && <span className="migration-hint">备份文件：{backup.fileName}</span>}
                </div>
              )}
            </>
          )}
        </section>
      )}
    </div>
  )
}
