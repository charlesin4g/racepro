import { useEffect, useRef, useState } from 'react'
import { fetchAccounts, fetchAuditLog, formatAccountCreated, resetAccountPassword, AUDIT_DEFAULT_LIMIT } from '../src/data/account'
import { auditActionLabel } from '../src/data/raceSources'
import ConfirmDialog from '../src/components/ConfirmDialog'
import Pagination from '../src/admin/Pagination'
import { IconRefresh, IconShield, IconUsers, IconEdit } from '../src/components/Icons'

/**
 * /admin/accounts：跑者账号列表 + 一次性临时密码重置 + 审计记录。
 * 临时密码明文只在本次响应后的弹窗中展示一次，关闭后状态彻底清除。
 */
export default function Accounts() {
  const [state, setState] = useState({ loading: true, accounts: [], error: '' })
  const [retryToken, setRetryToken] = useState(0)
  const [pendingReset, setPendingReset] = useState(null)
  const [resetting, setResetting] = useState(false)
  const [resetError, setResetError] = useState('')
  const [issued, setIssued] = useState(null)
  const [copyState, setCopyState] = useState('')
  const issuedRef = useRef(null)

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    setState((prev) => ({ ...prev, loading: true, error: '' }))
    fetchAccounts(controller.signal).then(
      (accounts) => { if (active) setState({ loading: false, accounts, error: '' }) },
      (error) => {
        if (!active || error?.name === 'AbortError') return
        setState({ loading: false, accounts: [], error: error?.message || '账号列表加载失败' })
      },
    )
    return () => {
      active = false
      controller.abort()
    }
  }, [retryToken])

  function reload() {
    setRetryToken((n) => n + 1)
  }

  async function confirmReset() {
    if (!pendingReset || resetting) return
    setResetting(true)
    setResetError('')
    try {
      const result = await resetAccountPassword(pendingReset.id)
      setPendingReset(null)
      setIssued({ ...result, account: pendingReset })
      setCopyState('')
      reload()
    } catch (error) {
      setResetError(error?.message || '重置密码失败，请稍后重试。')
    } finally {
      setResetting(false)
    }
  }

  function closeIssued() {
    // 一次性：关闭后立即丢弃内存中的临时密码明文。
    setIssued(null)
    setCopyState('')
  }

  async function copyPassword() {
    if (!issued?.temporaryPassword) return
    try {
      await navigator.clipboard.writeText(issued.temporaryPassword)
      setCopyState('已复制到剪贴板')
    } catch {
      setCopyState('复制失败，请手动选中复制')
    }
  }

  useEffect(() => {
    if (issued) issuedRef.current?.focus()
  }, [issued])

  const { loading, accounts, error } = state

  return (
    <>
      <section className="hero">
        <div>
          <h1>账号管理</h1>
          <p>查看跑者账号；可为忘记密码的跑者重置为一键生成的临时密码。重置后该跑者全部登录会话立即失效，并在首次登录时被强制修改密码；修改为新密码后，该临时密码立即失效。</p>
        </div>
      </section>

      <section className="panel" aria-labelledby="accounts-title">
        <div className="panel-h">
          <h2 id="accounts-title"><IconUsers size={16} /> 跑者账号{!loading && !error ? ` · ${accounts.length}` : ''}</h2>
          <button type="button" className="btn sm" onClick={reload} disabled={loading}>
            <IconRefresh size={14} /> 刷新
          </button>
        </div>
        {resetError && <p role="alert">{resetError}</p>}
        {loading && <p role="status">正在加载跑者账号…</p>}
        {error && (
          <p role="alert" className="race-records-error">
            {error}
            <button type="button" className="btn sm" onClick={reload}>重试</button>
          </p>
        )}
        {!loading && !error && accounts.length === 0 && (
          <p className="table-empty">暂无跑者账号</p>
        )}
        {!loading && !error && accounts.length > 0 && (
          <div className="table-wrap" role="region" aria-label="跑者账号表格，可横向滚动" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th>用户名</th>
                  <th>昵称</th>
                  <th>角色</th>
                  <th>创建时间</th>
                  <th>改密状态</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((account) => (
                  <tr key={account.id}>
                    <td><b>{account.username}</b></td>
                    <td>{account.nickname || account.username}</td>
                    <td>跑者</td>
                    <td>{formatAccountCreated(account.createdAt)}</td>
                    <td>
                      {account.mustChangePassword
                        ? <span className="pill a">待改密</span>
                        : <span className="pill g">正常</span>}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn sm danger"
                        onClick={() => { setResetError(''); setPendingReset(account) }}
                      >
                        <IconEdit size={13} /> 重置密码
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <AuditLog />

      <ConfirmDialog
        open={Boolean(pendingReset)}
        id="account-reset-confirm"
        title={`重置「${pendingReset?.username || ''}」的密码`}
        description="将生成临时密码并使该跑者所有登录会话立即失效。跑者用临时密码登录后必须先修改密码；修改为新密码后，该临时密码立即失效。"
        confirmLabel={resetting ? '正在重置…' : '确认重置'}
        danger
        busy={resetting}
        onCancel={() => { if (!resetting) setPendingReset(null) }}
        onConfirm={confirmReset}
      />

      {issued && (
        <div
          className="login-overlay"
          onMouseDown={(event) => { if (event.target === event.currentTarget) closeIssued() }}
        >
          <div
            className="login-dialog reset-password-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-password-title"
            aria-describedby="reset-password-desc"
            tabIndex={-1}
            ref={issuedRef}
          >
            <h2 id="reset-password-title">临时密码</h2>
            <p id="reset-password-desc" className="reset-password-hint" role="alert">
              临时密码只显示这一次，关闭后无法再次查看。请立即转交给跑者 {issued.username}，对方登录后必须修改密码。
            </p>
            <code className="reset-password-value" aria-label="临时密码">{issued.temporaryPassword}</code>
            <div className="reset-password-actions">
              <button type="button" className="btn" onClick={copyPassword}>
                复制密码
              </button>
              <button type="button" className="btn primary" onClick={closeIssued}>
                我已记下，关闭
              </button>
            </div>
            {copyState && <p role="status" className="reset-password-copy">{copyState}</p>}
          </div>
        </div>
      )}
    </>
  )
}

function AuditLog() {
  const [state, setState] = useState({ loading: true, entries: [], total: 0, error: '' })
  const [offset, setOffset] = useState(0)
  const [retryToken, setRetryToken] = useState(0)
  const [tableFloor, setTableFloor] = useState(0)
  const tableRef = useRef(null)

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    setState((prev) => ({ ...prev, loading: true, error: '' }))
    fetchAuditLog({ limit: AUDIT_DEFAULT_LIMIT, offset }, controller.signal).then(
      (data) => { if (active) setState({ loading: false, entries: data.entries, total: data.total, error: '' }) },
      (error) => {
        if (!active || error?.name === 'AbortError') return
        setState({ loading: false, entries: [], total: 0, error: error?.message || '审计记录加载失败' })
      },
    )
    return () => {
      active = false
      controller.abort()
    }
  }, [offset, retryToken])

  const { loading, entries, total, error } = state
  const page = Math.floor(offset / AUDIT_DEFAULT_LIMIT) + 1

  useEffect(() => {
    if (loading || error) return
    const height = tableRef.current?.querySelector?.('table')?.getBoundingClientRect?.().height || 0
    if (height > 0) setTableFloor((prev) => (height > prev ? height : prev))
  }, [entries, loading, error])

  return (
    <section className="panel audit-log" aria-labelledby="audit-log-title">
      <div className="panel-h">
        <h2 id="audit-log-title"><IconShield size={16} /> 审计记录{!loading && !error ? ` · ${total}` : ''}</h2>
      </div>
      {loading && entries.length === 0 && <p role="status">正在加载审计记录…</p>}
      {error && (
        <p role="alert" className="race-records-error">
          {error}
          <button type="button" className="btn sm" onClick={() => setRetryToken((n) => n + 1)}>重试</button>
        </p>
      )}
      {!loading && !error && entries.length === 0 && (
        <p className="table-empty">暂无审计记录</p>
      )}
      {entries.length > 0 && (
        <div
          className="table-wrap"
          role="region"
          aria-label="审计记录表格，可横向滚动"
          aria-busy={loading}
          tabIndex={0}
          ref={tableRef}
          style={tableFloor ? { minHeight: tableFloor } : undefined}
        >
          <table aria-busy={loading}>
            <thead>
              <tr>
                <th>时间</th>
                <th>操作人</th>
                <th>动作</th>
                <th>对象</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id}>
                  <td>{formatAccountCreated(entry.createdAt)}</td>
                  <td>{entry.actor}</td>
                  <td>{auditActionLabel(entry.action)}</td>
                  <td>{entry.targetUsername || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {total > AUDIT_DEFAULT_LIMIT && (
        <Pagination
          label="审计记录分页"
          status={
            loading
              ? '正在加载审计记录…'
              : error
                ? '审计记录加载失败'
                : `第 ${page} 页 · 共 ${total} 条`
          }
          loading={loading}
          prevDisabled={offset <= 0}
          nextDisabled={offset + AUDIT_DEFAULT_LIMIT >= total}
          onPrev={() => setOffset((v) => Math.max(0, v - AUDIT_DEFAULT_LIMIT))}
          onNext={() => setOffset((v) => v + AUDIT_DEFAULT_LIMIT)}
          fallbackFocusRef={tableRef}
        />
      )}
    </section>
  )
}
