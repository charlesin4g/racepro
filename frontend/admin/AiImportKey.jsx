import { useEffect, useRef, useState } from 'react'
import { request } from '../src/api'

function formatTime(value) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('zh-CN', { hour12: false })
}

export default function AiImportKey() {
  const [keys, setKeys] = useState(null)
  const [listLoading, setListLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [listError, setListError] = useState('')
  const [label, setLabel] = useState('')
  const [labelError, setLabelError] = useState('')
  const [formError, setFormError] = useState('')
  const [created, setCreated] = useState(null)
  const [keyVisible, setKeyVisible] = useState(false)
  const [copied, setCopied] = useState('')
  const [creating, setCreating] = useState(false)
  const [confirmReplace, setConfirmReplace] = useState(false)
  const [revokingId, setRevokingId] = useState(null)
  const [confirmingId, setConfirmingId] = useState(null)
  const [notice, setNotice] = useState('')
  const revokeCancelRef = useRef(null)
  const replaceCancelRef = useRef(null)
  const lastRevokeKeyRef = useRef(null)

  async function load({ initial = false } = {}) {
    if (initial) setListLoading(true)
    else setRefreshing(true)
    setListError('')
    try {
      const list = await request('admin/ai-import-keys')
      setKeys(Array.isArray(list) ? list : [])
      return { ok: true, error: '' }
    } catch (e) {
      const message = e.message || '密钥列表加载失败'
      setListError(message)
      return { ok: false, error: message }
    } finally {
      setListLoading(false)
      setRefreshing(false)
    }
  }

  useEffect(() => {
    let active = true
    setListLoading(true)
    request('admin/ai-import-keys')
      .then((list) => {
        if (!active) return
        setKeys(Array.isArray(list) ? list : [])
        setListError('')
      })
      .catch((e) => {
        if (active) setListError(e.message || '密钥列表加载失败')
      })
      .finally(() => {
        if (active) setListLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (confirmingId) {
      revokeCancelRef.current?.focus()
      return
    }
    if (lastRevokeKeyRef.current) {
      const keyId = lastRevokeKeyRef.current
      lastRevokeKeyRef.current = null
      document.getElementById('ai-key-revoke-' + keyId)?.focus()
    }
  }, [confirmingId])

  useEffect(() => {
    if (confirmReplace) replaceCancelRef.current?.focus()
  }, [confirmReplace])

  async function doCreate(trimmed) {
    setConfirmReplace(false)
    setCreating(true)
    setFormError('')
    setNotice('')
    setCopied('')
    try {
      const result = await request('admin/ai-import-keys', 'POST', { label: trimmed })
      setCreated(result)
      setKeyVisible(false)
      setLabel('')
      setNotice(`密钥「${result.label}」已生成，请立即保存。`)
      const refreshed = await load()
      if (!refreshed.ok) {
        setListError(`密钥「${result.label}」已创建，但列表刷新失败：${refreshed.error}`)
      }
    } catch (e) {
      setFormError(e.message || '密钥生成失败，请重试。')
    } finally {
      setCreating(false)
    }
  }

  function submitCreate(event) {
    event.preventDefault()
    if (creating || revokingId) return
    const trimmed = label.trim()
    if (!trimmed) {
      setLabelError('请填写标签，例如 racepro-bot')
      return
    }
    setLabelError('')
    if (created) {
      setConfirmReplace(true)
      return
    }
    doCreate(trimmed)
  }

  function cancelReplace() {
    setConfirmReplace(false)
    window.requestAnimationFrame(() => {
      document.getElementById('ai-key-create-btn')?.focus()
    })
  }

  function confirmReplaceCreate() {
    const trimmed = label.trim()
    if (!trimmed) {
      setConfirmReplace(false)
      setLabelError('请填写标签，例如 racepro-bot')
      return
    }
    doCreate(trimmed)
  }

  function startRevoke(key) {
    if (creating || revokingId) return
    lastRevokeKeyRef.current = key.id
    setFormError('')
    setNotice('')
    setConfirmingId(key.id)
  }

  function cancelRevoke() {
    setConfirmingId(null)
  }

  async function revokeKey(key) {
    if (revokingId) return
    setRevokingId(key.id)
    setFormError('')
    setNotice('')
    try {
      await request('admin/ai-import-keys/' + key.id, 'DELETE')
      lastRevokeKeyRef.current = null
      setConfirmingId(null)
      setNotice(`密钥「${key.label}」已吊销，立即失效。`)
      await load()
    } catch (e) {
      setFormError(e.message || `吊销密钥「${key.label}」失败，请重试。`)
    } finally {
      setRevokingId(null)
    }
  }

  async function copyKey() {
    if (!created) return
    try {
      await navigator.clipboard.writeText(created.key)
      setCopied('已复制')
    } catch {
      setCopied('复制失败，请点击“显示”后手动选择复制')
    }
  }

  function dismissCreated() {
    setCreated(null)
    setKeyVisible(false)
    setCopied('')
  }

  const loadingList = listLoading || (keys === null && refreshing)
  const busy = creating || Boolean(revokingId)

  return <section className="panel ai-key-panel">
    <h1>AI 导入密钥</h1>
    <p>每把密钥专用于 POST /api/v1/admin/races/ai-import，不能用于其他管理接口。可按调用方或 bot 分别生成、单独吊销；明文仅在生成时显示一次，请立即复制保存。</p>
    <form className="ai-key-form" onSubmit={submitCreate} noValidate>
      <label htmlFor="ai-key-label">标签（必填）</label>
      <input
        id="ai-key-label"
        name="label"
        value={label}
        maxLength={64}
        placeholder="例如 racepro-bot"
        disabled={busy}
        aria-required="true"
        aria-invalid={Boolean(labelError)}
        aria-describedby={labelError ? 'ai-key-label-error' : undefined}
        onChange={e => {
          setLabel(e.target.value)
          setLabelError('')
          setFormError('')
        }}
      />
      <button
        id="ai-key-create-btn"
        type="submit"
        className="btn primary"
        disabled={busy || !label.trim()}
        aria-busy={creating}
      >
        {creating ? '正在生成…' : '生成新密钥'}
      </button>
    </form>
    {labelError && <p id="ai-key-label-error" role="alert">{labelError}</p>}
    {confirmReplace && (
      <div
        className="inline-confirm ai-key-replace-confirm"
        role="group"
        aria-label="确认生成新密钥"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            cancelReplace()
          }
        }}
      >
        <p>
          当前还有尚未保存的一次性密钥「{created?.label}」。重新生成后它将不再显示且无法恢复，确定继续吗？
        </p>
        <div className="inline-confirm-actions">
          <button type="button" className="btn sm" ref={replaceCancelRef} onClick={cancelReplace}>
            取消
          </button>
          <button type="button" className="btn sm primary" onClick={confirmReplaceCreate}>
            确认生成
          </button>
        </div>
      </div>
    )}
    {formError && <p role="alert">{formError}</p>}
    {notice && <p role="status" className="ai-key-notice">{notice}</p>}
    {created && <div className="ai-key-created" role="group" aria-label="新生成的一次性密钥">
      <strong>仅此显示一次（{created.label}）：</strong>
      <p className="ai-key-created-warning">关闭或生成新密钥后将无法再次查看，请立即复制保存。</p>
      <div className="ai-key-created-row">
        <code
          className="ai-key-secret"
          aria-label={keyVisible ? '一次性密钥明文' : '一次性密钥已隐藏'}
        >
          {keyVisible ? created.key : '••••••••••••••••••••••••'}
        </code>
        <div className="ai-key-created-actions">
          <button
            type="button"
            className="btn"
            aria-pressed={keyVisible}
            aria-label={keyVisible ? '隐藏一次性密钥' : '显示一次性密钥'}
            onClick={() => setKeyVisible((value) => !value)}
          >
            {keyVisible ? '隐藏' : '显示'}
          </button>
          <button
            type="button"
            className="btn"
            aria-label="复制一次性密钥"
            onClick={copyKey}
          >
            复制
          </button>
          <button type="button" className="btn" onClick={dismissCreated}>
            我已保存，关闭
          </button>
        </div>
      </div>
      {copied && <span role="status">{copied}</span>}
    </div>}
    {listError && (
      <p role="alert" className="ai-key-list-error">
        {listError}
        <button
          type="button"
          className="btn sm"
          onClick={() => load({ initial: keys === null })}
        >
          {keys === null ? '重新加载' : '重试刷新'}
        </button>
      </p>
    )}
    {refreshing && <p role="status" className="ai-key-refresh">正在刷新密钥列表…</p>}
    <div
      className="table-wrap"
      role="region"
      aria-label="AI 导入密钥表格，可横向滚动"
      tabIndex={0}
    >
      <table aria-busy={loadingList || refreshing}>
        <thead>
          <tr>
            <th>标签</th>
            <th>权限</th>
            <th>创建时间</th>
            <th>最近使用</th>
            <th>状态</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          {loadingList && <tr>
            <td colSpan={6} className="table-empty" role="status">正在读取密钥列表…</td>
          </tr>}
          {!loadingList && keys?.map(key => <tr key={key.id}>
            <td>{key.label}</td>
            <td>{key.scope}</td>
            <td>{formatTime(key.created_at)}</td>
            <td>{formatTime(key.last_used_at)}</td>
            <td>
              <span className={'review-state ' + (key.revoked_at ? 'review-state-needs_review' : 'review-state-reviewed')}>
                {key.revoked_at ? '已吊销' : '有效'}
              </span>
            </td>
            <td>
              {confirmingId === key.id ? (
                <div
                  className="inline-confirm ai-key-revoke-confirm"
                  role="group"
                  aria-label={`确认吊销密钥 ${key.label}`}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape' && revokingId !== key.id) {
                      event.stopPropagation()
                      cancelRevoke()
                    }
                  }}
                >
                  <p>确认吊销密钥「{key.label}」？吊销后该密钥立即失效且不可恢复，使用该密钥的导入调用方会立即失败。</p>
                  <div className="inline-confirm-actions">
                    <button
                      type="button"
                      className="btn sm"
                      ref={revokeCancelRef}
                      disabled={revokingId === key.id}
                      onClick={cancelRevoke}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      className="btn sm danger"
                      disabled={revokingId === key.id || creating}
                      aria-busy={revokingId === key.id}
                      onClick={() => revokeKey(key)}
                    >
                      {revokingId === key.id ? '正在吊销…' : '确认吊销'}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  id={'ai-key-revoke-' + key.id}
                  type="button"
                  className="btn sm danger"
                  disabled={busy || Boolean(key.revoked_at)}
                  onClick={() => startRevoke(key)}
                >
                  {revokingId === key.id ? '吊销中…' : '吊销'}
                </button>
              )}
            </td>
          </tr>)}
          {!loadingList && !listError && keys?.length === 0 && <tr>
            <td colSpan={6} className="table-empty">暂无密钥</td>
          </tr>}
        </tbody>
      </table>
    </div>
  </section>
}
