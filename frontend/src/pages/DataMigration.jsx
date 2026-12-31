import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { IconAlert, IconCheck, IconDownload, IconRefresh } from '../components/Icons'
import {
  applyMyRacesMigration,
  backupLocalMyRaces,
  clearLocalMyRaces,
  diffMyRaces,
  fetchMyRaces,
  isMyRacesMigrated,
  markMyRacesMigrated,
  readLocalMyRaces,
  readMyRacesBackup,
} from '../data/myRaces'

// 阶段 01（Q2）：本地个人赛事迁移向导。
// 优先级：已验证/管理员数据（服务端）> 浏览器本地旧记录；迁移前必须下载备份；
// 覆盖前展示 dry-run 差异；默认不清理本地数据，仅在全部成功且用户显式勾选时清理。
export default function DataMigration() {
  const [localItems, setLocalItems] = useState([])
  const [serverItems, setServerItems] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [backup, setBackup] = useState(null)
  const [applying, setApplying] = useState(false)
  const [result, setResult] = useState(null)
  const [applyError, setApplyError] = useState('')
  const [cleanLocal, setCleanLocal] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    setLocalItems(readLocalMyRaces(window.localStorage))
    setBackup(readMyRacesBackup(window.localStorage))
  }, [])

  const loadServer = useCallback(() => {
    setLoading(true)
    setError('')
    fetchMyRaces().then(
      (list) => { if (mounted.current) { setServerItems(Array.isArray(list) ? list : []); setLoading(false) } },
      (err) => { if (mounted.current) { setError(err?.message || '权威数据加载失败，请稍后重试。'); setLoading(false) } },
    )
  }, [])

  useEffect(() => { loadServer() }, [loadServer, reloadKey])

  const diff = serverItems ? diffMyRaces(localItems, serverItems) : null
  const needsBackup = localItems.length > 0 && !backup

  function downloadBackup() {
    const created = backupLocalMyRaces(window.localStorage)
    setBackup(created)
    const blob = new Blob([JSON.stringify(created, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `racepro-my-races-backup-${created.exportedAt.slice(0, 10)}.json`
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }

  async function apply() {
    if (!serverItems || needsBackup || applying) return
    setApplying(true)
    setApplyError('')
    try {
      const applied = await applyMyRacesMigration(localItems, serverItems)
      if (!mounted.current) return
      setResult(applied)
      if (applied.failed > 0) {
        setApplyError('部分条目导入失败，已保留本地旧数据；请稍后重试失败项。')
        return
      }
      markMyRacesMigrated(window.localStorage)
      if (cleanLocal) clearLocalMyRaces(window.localStorage)
      const list = await fetchMyRaces()
      if (mounted.current) setServerItems(Array.isArray(list) ? list : [])
    } catch (err) {
      if (mounted.current) setApplyError(err?.message || '迁移失败，已保留本地旧数据。')
    } finally {
      if (mounted.current) setApplying(false)
    }
  }

  if (loading) {
    return <section className="empty-state" role="status" aria-live="polite">正在比对权威数据与本地记录…</section>
  }

  if (error) {
    return (
      <section className="empty-list" role="alert">
        <p><IconAlert size={16} /> {error}</p>
        <button type="button" className="btn primary" onClick={() => setReloadKey((value) => value + 1)}>
          <IconRefresh size={14} /> 重新加载
        </button>
      </section>
    )
  }

  if (!localItems.length) {
    return (
      <section className="empty-state">
        <h1>当前浏览器没有需要迁移的本地记录</h1>
        <p>你的个人赛事已经保存在账号下，不需要迁移。</p>
        <Link className="btn primary" to="/#my-races">查看我的赛事</Link>
      </section>
    )
  }

  if (!diff) return null

  return (
    <div className="data-migration">
      <div className="crumb">
        <Link to="/#my-races">我的赛事</Link><span>/</span><span className="now" aria-current="page">本地数据迁移</span>
      </div>
      <section className="hero migration-hero">
        <div>
          <span className="eyebrow">RacePro · 数据迁移</span>
          <h1>本地数据迁移</h1>
          <p>以最新获取到的为准：服务端（账号）数据 &gt; 浏览器本地旧记录。</p>
        </div>
      </section>

      <section className="panel migration-panel" aria-labelledby="migration-backup-heading">
        <h2 id="migration-backup-heading">迁移前备份</h2>
        <p>本地共 {localItems.length} 条旧记录{backup ? `，已于 ${backup.exportedAt.slice(0, 19).replace('T', ' ')} 备份` : '，尚未备份'}。</p>
        <button type="button" className="btn" onClick={downloadBackup}>
          <IconDownload size={14} /> {backup ? '重新下载本地 JSON 备份' : '下载本地 JSON 备份'}
        </button>
      </section>

      <section className="panel migration-panel" aria-labelledby="migration-diff-heading">
        <h2 id="migration-diff-heading">差异预览（dry-run）</h2>
        <p>
          共 {diff.rows.length} 条：{diff.counts.add} 条新增导入，{diff.counts.same} 条一致，{diff.counts.keepServer} 条将以最新为准覆盖本地旧值，{diff.counts.serverOnly} 条仅服务端已有。
        </p>
        <div className="table-wrap">
          <table className="migration-table">
            <caption className="visually-hidden">本地记录与服务端权威数据的差异</caption>
            <thead>
              <tr>
                <th scope="col">赛事</th>
                <th scope="col">权威值（服务端）</th>
                <th scope="col">本地旧值</th>
                <th scope="col">判定</th>
              </tr>
            </thead>
            <tbody>
              {diff.rows.map((row) => (
                <tr key={row.raceId} className={`migration-row migration-row-${row.decision}`}>
                  <th scope="row">{row.name}</th>
                  <td>{row.serverGroups ? (row.serverGroups.join('、') || '未选择组别') : '—'}</td>
                  <td>{row.localGroups ? (row.localGroups.join('、') || '未选择组别') : '—'}</td>
                  <td>
                    <span className={`pill ${row.decision === 'add' ? 'a' : row.decision === 'keepServer' ? 'r' : 'b'}`}>{row.decisionLabel}</span>
                    <p className="migration-detail">{row.detail}</p>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {result && (
        <div className="success-banner" role="status">
          <p>
            <IconCheck size={16} /> 迁移完成：新增 {result.added} 条{result.failed ? `，失败 ${result.failed} 条` : '，本地旧数据已保留'}
          </p>
        </div>
      )}
      {applyError && (
        <div className="success-banner error" role="alert">{applyError}</div>
      )}

      <section className="panel migration-panel">
        <label className="migration-clean">
          <input type="checkbox" checked={cleanLocal} onChange={(event) => setCleanLocal(event.target.checked)} disabled={applying} />
          应用后清理浏览器本地旧数据（默认不勾选，清理前请确认已下载备份）
        </label>
        {needsBackup && <p className="migration-hint">请先下载本地 JSON 备份，再进行应用。</p>}
        {isMyRacesMigrated(window.localStorage) && !result && <p className="migration-hint">检测到此前已完成迁移，本次可重复检查差异。</p>}
        <div className="profile-actions">
          <Link className="btn" to="/#my-races">跳过并稍后处理</Link>
          <button type="button" className="btn primary" onClick={apply} disabled={applying || needsBackup}>
            {applying ? '正在应用…' : '确认应用差异'}
          </button>
        </div>
      </section>
    </div>
  )
}
