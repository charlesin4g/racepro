import { useEffect, useState } from 'react'
import { request } from '../src/api'

function formatTime(value) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('zh-CN', { hour12: false })
}

export default function AiImportKey() {
  const [keys, setKeys] = useState([])
  const [label, setLabel] = useState('')
  const [created, setCreated] = useState(null)
  const [copied, setCopied] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function load() {
    setKeys(await request('admin/ai-import-keys'))
  }

  useEffect(() => {
    load().catch(e => setError(e.message))
  }, [])

  async function createKey(event) {
    event.preventDefault()
    const trimmed = label.trim()
    if (!trimmed) return setError('请填写标签，例如 racepro-bot')
    setBusy(true)
    setError('')
    setCopied('')
    try {
      const result = await request('admin/ai-import-keys', 'POST', { label: trimmed })
      setCreated(result)
      setLabel('')
      await load()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  async function revokeKey(key) {
    setBusy(true)
    setError('')
    try {
      await request('admin/ai-import-keys/' + key.id, 'DELETE')
      await load()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  async function copyKey() {
    try {
      await navigator.clipboard.writeText(created.key)
      setCopied('已复制')
    } catch {
      setCopied('复制失败，请手动选择复制')
    }
  }

  return <section className="panel ai-key-panel">
    <h1>AI 导入密钥</h1>
    <p>每把密钥专用于 POST /api/v1/admin/races/ai-import，不能用于其他管理接口。可按调用方或 bot 分别生成、单独吊销；明文仅在生成时显示一次，请立即复制保存。</p>
    <form className="ai-key-form" onSubmit={createKey}>
      <label htmlFor="ai-key-label">标签</label>
      <input
        id="ai-key-label"
        name="label"
        value={label}
        maxLength={64}
        placeholder="例如 racepro-bot"
        disabled={busy}
        onChange={e => setLabel(e.target.value)}
      />
      <button className="btn primary" disabled={busy || !label.trim()}>
        生成新密钥
      </button>
    </form>
    {created && <div className="ai-key-created" role="status">
      <strong>仅此显示一次（{created.label}）：</strong>
      <code>{created.key}</code>
      <button className="btn" onClick={copyKey}>复制</button>
      {copied && <span>{copied}</span>}
    </div>}
    {error && <p role="alert">{error}</p>}
    <div className="table-wrap">
      <table>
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
          {keys.map(key => <tr key={key.id}>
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
              <button
                className="btn sm danger"
                disabled={busy || Boolean(key.revoked_at)}
                onClick={() => revokeKey(key)}
              >
                吊销
              </button>
            </td>
          </tr>)}
          {!keys.length && <tr>
            <td colSpan={6} className="table-empty">暂无密钥</td>
          </tr>}
        </tbody>
      </table>
    </div>
  </section>
}
