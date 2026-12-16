import { useEffect, useState } from 'react'

export default function AiImportKey() {
  const [configured, setConfigured] = useState(false)
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  async function call(method) {
    setError('')
    const response = await fetch('/api/v1/admin/ai-import-key', {
      method,
      ...(method === 'POST' ? { headers: { 'Content-Type': 'application/json' }, body: '{}' } : {}),
    })
    const result = await response.json()
    if (!response.ok) throw Error(result.error || '请求失败')
    if (method === 'POST') setKey(result.key)
    setConfigured(method === 'POST')
    if (method === 'DELETE') setKey('')
  }
  useEffect(() => { call('GET').catch(e => setError(e.message)) }, [])
  return <section className="panel">
    <h1>AI 导入 API Key</h1>
    <p>专用于 POST /api/v1/admin/races/ai-import。密钥仅在生成时显示一次；请立即复制到调用方的密钥管理设施。</p>
    <p>{configured ? '当前有一个有效密钥。生成新密钥会立即替换旧密钥。' : '当前没有有效密钥。'}</p>
    <button className="btn primary" onClick={() => call('POST').catch(e => setError(e.message))}>生成 / 轮换密钥</button>{' '}
    <button className="btn danger" disabled={!configured} onClick={() => call('DELETE').catch(e => setError(e.message))}>撤销密钥</button>
    {key && <p><strong>仅此显示一次：</strong><code>{key}</code><button className="btn" onClick={() => navigator.clipboard.writeText(key)}>复制</button></p>}
    {error && <p role="alert">{error}</p>}
  </section>
}
