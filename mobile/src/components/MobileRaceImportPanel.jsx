import { useEffect, useRef, useState } from 'react'
import { request } from '../api'
import {
  RESULT_IMPORT_PATH,
  describeImportError,
  describeImportResult,
  fieldsFromCandidateItems,
  normalizeSourceUrl,
  validateSourceUrl,
} from '../raceDetail'

// 个人赛事详情「我的成绩」面板内联的「从成绩页导入」面板。
// 入口只放在「我的成绩」面板内；只负责读取与确认候选，写入表单与保存仍由成绩面板处理。
export default function MobileRaceImportPanel({
  raceId,
  isTrail = false,
  disabled = false,
  onApply,
  onManual,
  onCancel,
  onLogin,
}) {
  const [url, setUrl] = useState('')
  const [urlError, setUrlError] = useState('')
  const [status, setStatus] = useState('idle')
  const [message, setMessage] = useState('')
  const [loginRequired, setLoginRequired] = useState(false)
  const [sourceUrl, setSourceUrl] = useState('')
  const [items, setItems] = useState([])
  const [ignored, setIgnored] = useState([])
  const [selected, setSelected] = useState(() => new Set())
  const inputRef = useRef(null)
  const tokenRef = useRef(0)
  const loading = status === 'loading'

  useEffect(() => () => { tokenRef.current += 1 }, [])

  function resetResult() {
    setMessage('')
    setLoginRequired(false)
    setItems([])
    setIgnored([])
    setSelected(new Set())
  }

  function handleUrlChange(event) {
    if (loading) return
    setUrl(event.target.value)
    if (urlError) setUrlError('')
    if (status !== 'idle') {
      resetResult()
      setStatus('idle')
    }
  }

  async function handleRead(event) {
    if (event) event.preventDefault()
    if (loading || disabled) return
    const trimmed = normalizeSourceUrl(url)
    const validation = validateSourceUrl(trimmed, { required: true })
    if (validation) {
      setUrlError(validation)
      resetResult()
      setStatus('idle')
      if (inputRef.current?.focus) inputRef.current.focus()
      return
    }
    const token = tokenRef.current + 1
    tokenRef.current = token
    setUrlError('')
    resetResult()
    setStatus('loading')
    try {
      const value = await request(RESULT_IMPORT_PATH, {
        method: 'POST',
        data: { url: trimmed, raceId },
      })
      if (tokenRef.current !== token) return
      const result = describeImportResult(value, { fallbackSourceUrl: trimmed, isTrail })
      setSourceUrl(result.sourceUrl || trimmed)
      if (result.status === 'ok') {
        setItems(result.items)
        setIgnored(result.ignored)
        setSelected(new Set(result.items.map((item) => item.key)))
        setMessage('')
        setStatus('ok')
      } else {
        setItems([])
        setIgnored(result.ignored)
        setSelected(new Set())
        setMessage(result.message)
        setStatus('parse_failed')
      }
    } catch (error) {
      if (tokenRef.current !== token) return
      const info = describeImportError(error)
      setItems([])
      setIgnored([])
      setSelected(new Set())
      setMessage(info.message)
      setLoginRequired(info.loginRequired)
      setStatus('error')
    }
  }

  function toggleItem(key) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function handleApply() {
    if (disabled || loading) return
    const fields = fieldsFromCandidateItems(items, selected)
    if (!Object.keys(fields).length) return
    onApply({ sourceUrl: sourceUrl || normalizeSourceUrl(url), fields })
  }

  function handleManual() {
    if (disabled) return
    const trimmed = normalizeSourceUrl(url)
    const validation = validateSourceUrl(trimmed, { required: true })
    if (validation) {
      setUrlError(validation)
      if (inputRef.current?.focus) inputRef.current.focus()
      return
    }
    onManual(trimmed, status === 'parse_failed' ? message : '')
  }

  const urlValid = Boolean(normalizeSourceUrl(url)) && !validateSourceUrl(url)
  const canManual = urlValid && (status === 'parse_failed' || (status === 'error' && !loginRequired))

  return (
    <section
      className="mobile-import-panel"
      role="region"
      aria-label="从成绩页导入"
      aria-busy={loading ? 'true' : undefined}
    >
      <h3 className="mobile-import-title">从成绩页导入</h3>
      <p className="mobile-import-desc">粘贴公开的成绩页链接，自动读取后可逐项确认。需要登录或验证码的页面请手动填写。</p>
      <form className="mobile-import-form" onSubmit={handleRead} noValidate>
        <div className="mobile-field">
          <label htmlFor="mobile-result-import-url">成绩页链接</label>
          <input
            ref={inputRef}
            id="mobile-result-import-url"
            type="url"
            inputMode="url"
            value={url}
            onChange={handleUrlChange}
            placeholder="https://…/results"
            autoComplete="off"
            spellCheck={false}
            disabled={loading || disabled}
            aria-invalid={urlError ? 'true' : undefined}
            aria-describedby={urlError ? 'mobile-result-import-url-error' : undefined}
          />
          {urlError && <p id="mobile-result-import-url-error" className="mobile-field-error" role="alert">{urlError}</p>}
        </div>
        <div className="mobile-import-actions">
          <button type="submit" className="mobile-btn is-primary" disabled={loading || disabled} aria-busy={loading ? 'true' : undefined}>
            {loading ? '正在读取成绩页…' : '读取'}
          </button>
          <button type="button" className="mobile-btn" onClick={onCancel} disabled={disabled}>取消</button>
        </div>
      </form>
      {loading && <p className="mobile-import-status" role="status" aria-live="polite">正在读取成绩页…</p>}
      {status === 'parse_failed' && (
        <>
          <p className="mobile-field-error" role="alert">{message}</p>
          {canManual && (
            <div className="mobile-import-actions">
              <button type="button" className="mobile-btn is-primary" onClick={handleManual} disabled={disabled}>改为手动填写</button>
            </div>
          )}
        </>
      )}
      {status === 'error' && (
        <>
          <p className="mobile-field-error" role="alert">{message}</p>
          <div className="mobile-import-actions">
            {loginRequired && onLogin && (
              <button type="button" className="mobile-btn is-primary" onClick={onLogin}>重新登录</button>
            )}
            {canManual && (
              <button type="button" className="mobile-btn" onClick={handleManual} disabled={disabled}>改为手动填写</button>
            )}
          </div>
        </>
      )}
      {status === 'ok' && (
        <>
          <p className="mobile-import-status" role="status" aria-live="polite">
            已读取到 {items.length} 项可填入的成绩，请确认后填入表单。
          </p>
          <ul className="mobile-import-candidates">
            {items.map((item) => (
              <li key={item.key}>
                <label className="mobile-import-candidate">
                  <input
                    type="checkbox"
                    checked={selected.has(item.key)}
                    onChange={() => toggleItem(item.key)}
                    disabled={disabled}
                    aria-label={`${item.label}：${item.value}`}
                  />
                  <span className="mobile-import-candidate-label">{item.label}</span>
                  <span className="mobile-import-candidate-value">{item.value}</span>
                </label>
              </li>
            ))}
          </ul>
          {ignored.length > 0 && (
            <div className="mobile-import-ignored">
              <p className="mobile-import-ignored-title">以下候选不会写入表单：</p>
              <ul className="mobile-import-ignored-list">
                {ignored.map((entry, index) => (
                  <li key={`${entry.field}-${index}`}>{entry.label}：{entry.value}（{entry.reason}）</li>
                ))}
              </ul>
            </div>
          )}
          <div className="mobile-import-actions">
            <button
              type="button"
              className="mobile-btn is-primary"
              onClick={handleApply}
              disabled={disabled || loading || selected.size === 0}
            >
              填入表单
            </button>
          </div>
        </>
      )}
    </section>
  )
}
