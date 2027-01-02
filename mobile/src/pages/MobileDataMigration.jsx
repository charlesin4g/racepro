import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconArrowLeft, IconBookmark } from '../components/Icons'
import { useMobileAuth } from '../auth'
import { ROLES } from '../roles'
import { refreshSavedRaces } from '../savedRaces'
import {
  backupFilename,
  backupLocalMyRaces,
  backupMatchesLocal,
  buildMigrationItems,
  clearLocalMyRaces,
  formatChangedFields,
  formatGroups,
  formatTimestamp,
  hasFailedItems,
  isApplyFullySuccessful,
  localSnapshotNames,
  mergeApplyResults,
  migrationActionLabel,
  migrationActionNote,
  migrationItemLabel,
  normalizeApplyResult,
  normalizeDryRunResult,
  readMyRacesBackup,
  readRawLocalItems,
  retryItemsFor,
  shouldCleanLocal,
  validDryRunCount,
} from '../myRaces'
import {
  reloadMigrationStatus,
  reloadMyRaces,
  runMigrationApply,
  runMigrationDryRun,
  useMyRacesState,
} from '../myRacesStore'
import { useDocumentTitle } from '../useDocumentTitle'

function MigrationRow({ row, names }) {
  const title = migrationItemLabel(row, names)
  const action = row.action
  const isSame = action === 'same'
  const localGroups = row.local ? formatGroups(row.local.selectedGroups) : '—'
  const authorityGroups = row.authority ? formatGroups(row.authority.selectedGroups) : '—'
  const serverAddedAt = row.authority?.addedAt ? formatTimestamp(row.authority.addedAt) : ''
  const localAddedAt = row.local?.addedAt ? formatTimestamp(row.local.addedAt) : ''

  return (
    <li className={`mobile-migration-row is-${action}`}>
      <div className="mobile-migration-row-head">
        <span className="mobile-migration-row-name">{title}</span>
        <span className={`mobile-migration-badge is-${action}`}>{migrationActionLabel(action)}</span>
      </div>
      {title !== row.raceId && row.raceId && (
        <p className="mobile-migration-row-id">赛事 ID：{row.raceId}</p>
      )}
      {!row.raceId && <p className="mobile-migration-row-id">赛事 ID 为空</p>}

      {isSame ? (
        <p className="mobile-migration-row-line">
          组别：{formatGroups(row.local?.selectedGroups ?? row.authority?.selectedGroups)}
        </p>
      ) : (
        <dl className="mobile-migration-values">
          <div>
            <dt>服务端</dt>
            <dd>
              {authorityGroups}
              {serverAddedAt ? ` · 加入于 ${serverAddedAt}` : ''}
            </dd>
          </div>
          <div>
            <dt>本地</dt>
            <dd>
              {localGroups}
              {localAddedAt ? ` · 加入于 ${localAddedAt}` : ''}
            </dd>
          </div>
        </dl>
      )}

      {!isSame && row.changedFields.length > 0 && (
        <p className="mobile-migration-row-line">
          变化字段：{formatChangedFields(row.changedFields)}
        </p>
      )}
      <p className="mobile-migration-row-note">{migrationActionNote(action)}</p>
    </li>
  )
}

export default function MobileDataMigration() {
  const { session, isLoggedIn, role } = useMobileAuth()
  const { migrationStatus } = useMyRacesState()
  const navigate = useNavigate()
  useDocumentTitle('本地数据迁移')

  const [localItems, setLocalItems] = useState(null)
  const [backup, setBackup] = useState(null)
  const [dryRun, setDryRun] = useState(null)
  const [dryRunLoading, setDryRunLoading] = useState(false)
  const [dryRunError, setDryRunError] = useState('')
  const [dryRunKey, setDryRunKey] = useState(0)
  const [applying, setApplying] = useState(false)
  const [applyResult, setApplyResult] = useState(null)
  const [applyError, setApplyError] = useState('')
  const [cleanLocal, setCleanLocal] = useState(false)
  const [cleaned, setCleaned] = useState(false)
  const applyingRef = useRef(false)

  useEffect(() => {
    const raw = readRawLocalItems(window.localStorage)
    setLocalItems(raw)
    const stored = readMyRacesBackup(window.localStorage)
    setBackup(backupMatchesLocal(stored, raw) ? stored : null)
  }, [])

  useEffect(() => {
    if (!isLoggedIn) return
    reloadMigrationStatus()
  }, [isLoggedIn])

  const migrationItems = useMemo(
    () => buildMigrationItems(localItems || []),
    [localItems],
  )
  const names = useMemo(() => localSnapshotNames(localItems || []), [localItems])
  const canUseMigration = isLoggedIn && (role === ROLES.RUNNER || role === ROLES.ADMIN)

  useEffect(() => {
    if (!canUseMigration || !localItems || localItems.length === 0) return undefined
    let active = true
    setDryRunLoading(true)
    setDryRunError('')
    runMigrationDryRun(migrationItems).then(
      (response) => {
        if (!active) return
        setDryRun(normalizeDryRunResult(response))
        setDryRunLoading(false)
      },
      (error) => {
        if (!active) return
        setDryRunError(
          error?.status === 401
            ? '登录已失效，请重新登录后再比对。'
            : (error?.message || '差异比对失败，请稍后重试。'),
        )
        setDryRunLoading(false)
      },
    )
    return () => {
      active = false
    }
  }, [canUseMigration, localItems, migrationItems, dryRunKey])

  if (session.loading) {
    return (
      <section className="mobile-empty-state" role="status">
        <h1 className="mobile-sr-only">本地数据迁移</h1>
        正在检查登录状态…
      </section>
    )
  }

  if (!isLoggedIn) {
    return (
      <div className="mobile-detail-page mobile-migration-page">
        <button type="button" className="mobile-back-btn" onClick={() => navigate('/')}>
          <IconArrowLeft size={16} />
          <span>返回赛事广场</span>
        </button>
        <section className="mobile-empty-state" role="alert">
          <h1>请先登录</h1>
          <p>本地数据迁移会把这台设备上的本地旧记录（未同步的收藏）备份并合并到你的账号，需要先登录。</p>
          <div className="mobile-auth-foot">
            <button type="button" className="mobile-retry-btn" onClick={() => navigate('/login')}>
              登录
            </button>
            <button type="button" className="mobile-retry-btn" onClick={() => navigate('/register')}>
              注册跑者账号
            </button>
          </div>
        </section>
      </div>
    )
  }

  if (role !== ROLES.RUNNER && role !== ROLES.ADMIN) {
    return (
      <div className="mobile-detail-page mobile-migration-page">
        <button type="button" className="mobile-back-btn" onClick={() => navigate('/my-races')}>
          <IconArrowLeft size={16} />
          <span>返回我的赛事</span>
        </button>
        <section className="mobile-empty-state" role="alert">
          <h1>角色不符</h1>
          <p>当前账号角色不能迁移本地个人赛事，请用跑者账号登录。</p>
        </section>
      </div>
    )
  }

  if (localItems === null) {
    return (
      <section className="mobile-empty-state" role="status">
        <h1 className="mobile-sr-only">本地数据迁移</h1>
        正在读取本地旧记录…
      </section>
    )
  }

  const migratedNote = migrationStatus?.migrated
    ? `该账号已完成过本地数据迁移${migrationStatus.migratedAt ? `（${formatTimestamp(migrationStatus.migratedAt)}）` : ''}。`
    : ''

  if (localItems.length === 0) {
    return (
      <div className="mobile-detail-page mobile-migration-page">
        <button type="button" className="mobile-back-btn" onClick={() => navigate('/my-races')}>
          <IconArrowLeft size={16} />
          <span>返回我的赛事</span>
        </button>
        <section className="mobile-empty-state mobile-mine-empty">
          <span className="mobile-mine-empty-icon" aria-hidden="true">
            <IconBookmark />
          </span>
          <h1 className="mobile-mine-empty-title">这台设备上没有需要迁移的本地旧记录</h1>
          <p className="mobile-mine-empty-hint">
            账号下的个人赛事保存在服务端，可在「我的赛事」查看。{migratedNote}
          </p>
          <button
            type="button"
            className="mobile-btn is-primary"
            onClick={() => navigate('/my-races')}
          >
            查看我的赛事
          </button>
        </section>
      </div>
    )
  }

  const summary = dryRun?.summary || null
  const validCount = validDryRunCount(summary)
  const backupReady = Boolean(backup) && backupMatchesLocal(backup, localItems)
  const canApply = Boolean(dryRun) && !dryRunLoading && !dryRunError &&
    validCount > 0 && backupReady && !applying
  const retryItems = applyResult ? retryItemsFor(migrationItems, applyResult) : []

  function handleBackup() {
    const created = backupLocalMyRaces(window.localStorage)
    setBackup(created)
    try {
      const blob = new Blob([JSON.stringify(created, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = backupFilename(created)
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 0)
    } catch {
      // 原生 WebView 不支持 Blob 下载时，备份仍保存在本机 localStorage。
    }
  }

  async function applyItems(itemsToSend, { retry = false } = {}) {
    if (applyingRef.current || !backupReady || !itemsToSend.length) return null
    applyingRef.current = true
    setApplying(true)
    setApplyError('')
    const previous = retry ? applyResult : null
    try {
      const response = await runMigrationApply(itemsToSend)
      const next = normalizeApplyResult(response)
      const merged = retry ? mergeApplyResults(previous, next) : next
      setApplyResult(merged)
      // 部分失败时也可能已写入部分条目，刷新账号列表保持一致。
      reloadMyRaces()
      if (!hasFailedItems(merged)) {
        reloadMigrationStatus()
        if (shouldCleanLocal({ cleanLocal, result: merged }) && !cleaned) {
          clearLocalMyRaces(window.localStorage)
          refreshSavedRaces()
          setCleaned(true)
        }
      }
      return merged
    } catch (error) {
      setApplyError(
        error?.status === 401
          ? '应用失败，本地旧记录未清理：登录已失效，请重新登录。'
          : `应用失败，本地旧记录未清理：${error?.message || '请稍后重试。'}`,
      )
      return null
    } finally {
      applyingRef.current = false
      setApplying(false)
    }
  }

  function handleCleanChange(event) {
    const checked = event.target.checked
    setCleanLocal(checked)
    if (checked && applyResult && isApplyFullySuccessful(applyResult) && !cleaned) {
      clearLocalMyRaces(window.localStorage)
      refreshSavedRaces()
      setCleaned(true)
    }
  }

  return (
    <div className="mobile-detail-page mobile-migration-page">
      <button type="button" className="mobile-back-btn" onClick={() => navigate('/my-races')}>
        <IconArrowLeft size={16} />
        <span>返回我的赛事</span>
      </button>

      <header className="mobile-migration-head">
        <h1 className="mobile-migration-title">本地数据迁移</h1>
        <p className="mobile-migration-sub">
          把这台设备上的本地旧记录（未同步的收藏）合并到账号：先备份，再查看差异，确认后应用。冲突时以服务端（账号）数据为准。
        </p>
        {migratedNote && (
          <p className="mobile-migration-migrated-note" role="status">
            {migratedNote}可安全重复应用。
          </p>
        )}
      </header>

      <section className="mobile-detail-card mobile-migration-step" aria-labelledby="m-mig-step1">
        <h2 id="m-mig-step1" className="mobile-section-title">1. 备份本地旧记录</h2>
        <p className="mobile-migration-text">
          这台设备共有 {localItems.length} 条本地旧记录（未同步的收藏）。备份 JSON 含导出时间与全部本地记录，请先下载留存；未完成备份不能应用。
        </p>
        <div className="mobile-migration-backup-row">
          <button type="button" className="mobile-btn is-primary" onClick={handleBackup}>
            {backup ? '重新生成并下载备份 JSON' : '下载备份 JSON'}
          </button>
          {backupReady ? (
            <span className="mobile-migration-ok" role="status">
              已备份 · {formatTimestamp(backup.exportedAt)}
            </span>
          ) : (
            <span className="mobile-migration-warn">尚未备份</span>
          )}
        </div>
        {backup && !backupReady && (
          <p className="mobile-migration-warn">本地旧记录在此前备份后有变化，请重新生成备份。</p>
        )}
      </section>

      <section className="mobile-detail-card mobile-migration-step" aria-labelledby="m-mig-step2">
        <h2 id="m-mig-step2" className="mobile-section-title">2. 差异预览（只读，不会修改账号数据）</h2>
        {dryRunLoading ? (
          <p className="mobile-migration-status" role="status">正在比对本地旧记录与账号数据…</p>
        ) : dryRunError ? (
          <div className="mobile-migration-error" role="alert">
            <p>{dryRunError}</p>
            <button
              type="button"
              className="mobile-retry-btn"
              onClick={() => setDryRunKey((value) => value + 1)}
            >
              重新比对
            </button>
          </div>
        ) : dryRun && summary ? (
          <>
            <p className="mobile-migration-text">
              共 {dryRun.items.length} 条：新增 {summary.insert} 条，一致 {summary.same} 条，以服务端为准覆盖本地 {summary.overwrite} 条，无效跳过 {summary.invalid} 条。此步骤只读，不会修改任何数据。
            </p>
            {summary.invalid > 0 && (
              <p className="mobile-migration-warn" role="status">
                有 {summary.invalid} 条无效条目将被跳过；不影响其它条目，但存在跳过项时不会清理本地旧记录。
              </p>
            )}
            <ul className="mobile-migration-list">
              {dryRun.items.map((row, index) => (
                <MigrationRow key={`${row.raceId}-${index}`} row={row} names={names} />
              ))}
            </ul>
          </>
        ) : (
          <p className="mobile-migration-status" role="status">等待比对…</p>
        )}
      </section>

      <section className="mobile-detail-card mobile-migration-step" aria-labelledby="m-mig-step3">
        <h2 id="m-mig-step3" className="mobile-section-title">3. 确认应用与收尾</h2>
        {!backupReady && (
          <p className="mobile-migration-warn">请先完成第 1 步备份，才能应用迁移。</p>
        )}
        {summary && validCount === 0 && (
          <p className="mobile-migration-warn">
            没有可应用的条目（全部为无效条目）。请检查本地数据后重试。
          </p>
        )}

        <div className="mobile-migration-apply-row">
          <button
            type="button"
            className="mobile-btn is-primary"
            onClick={() => applyItems(migrationItems)}
            disabled={!canApply}
          >
            {applying ? '正在应用…' : applyResult ? '重新应用（可安全重复）' : '确认应用'}
          </button>
          {applying && (
            <span className="mobile-migration-status" role="status">
              正在把本地旧记录写入账号…
            </span>
          )}
        </div>

        {applyError && (
          <div className="mobile-migration-error" role="alert">
            <p>{applyError}</p>
          </div>
        )}

        {applyResult && (
          <div className="mobile-migration-result" role="status">
            <p className="mobile-migration-result-title">
              {hasFailedItems(applyResult) ? '应用完成，但有失败项' : '应用完成'}
            </p>
            <p className="mobile-migration-result-counts">
              新增 {applyResult.inserted} · 一致 {applyResult.same} · 以服务端为准覆盖 {applyResult.overwritten} · 跳过 {applyResult.skipped} · 失败 {applyResult.failed.length}
            </p>
            {hasFailedItems(applyResult) ? (
              <div className="mobile-migration-failures">
                <ul>
                  {applyResult.failed.map((item, index) => (
                    <li key={`${item.raceId}-${index}`}>
                      <b>{item.raceId || '（空赛事 ID）'}</b>：{item.reason}
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className="mobile-btn"
                  onClick={() => applyItems(retryItems, { retry: true })}
                  disabled={!retryItems.length || applying}
                >
                  {applying ? '正在重试…' : `重试失败项（${retryItems.length}）`}
                </button>
              </div>
            ) : (
              <div className="mobile-migration-success-actions">
                <button
                  type="button"
                  className="mobile-btn is-primary"
                  onClick={() => navigate('/my-races')}
                >
                  查看我的赛事
                </button>
              </div>
            )}
          </div>
        )}

        <label className={`mobile-migration-clean${cleaned ? ' is-cleaned' : ''}`}>
          <input
            type="checkbox"
            checked={cleaned || cleanLocal}
            disabled={applying || cleaned}
            onChange={handleCleanChange}
          />
          <span>应用全部成功后清理这台设备的本地旧记录</span>
        </label>
        <p className="mobile-migration-hint">
          {cleaned
            ? '已清理本地旧记录；账号数据不受影响。'
            : applyResult && !isApplyFullySuccessful(applyResult)
              ? '存在失败或跳过项：本地旧记录已保留，不会清理。'
              : '默认不勾选。仅当你显式勾选且本次应用全部成功时，才会清理本地旧记录。'}
        </p>
      </section>
    </div>
  )
}
