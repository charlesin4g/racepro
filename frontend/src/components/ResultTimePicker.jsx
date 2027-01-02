import { useEffect, useRef, useState } from 'react'
import { applyResultTimeInputEdit, formatResultTimeReading, parseResultTimeInput, resultTimeInputState } from '../data/resultTimeInput'

const INPUT_PLACEHOLDER = '3:45:12'
const READING_PLACEHOLDER = '例如 3 小时 45 分 12 秒'

// 单格时间输入：边输边补冒号（或直接粘贴成绩单原文），失焦规范成 H:MM:SS；
// 下方实时显示中文读数，非法/半截时给出具体行内错误，并通知父级阻止提交。
export default function ResultTimePicker({
  id,
  label,
  value,
  onChange,
  onIncompleteChange,
  invalid = false,
  error = '',
  readOnly = false,
  aside = null,
}) {
  const [editState, setEditState] = useState(() => resultTimeInputState(value))
  const [blurred, setBlurred] = useState(false)
  const lastEmitted = useRef(value)
  const pendingCaret = useRef(null)
  const inputRef = useRef(null)
  const errorId = `${id}-error`
  const readingId = `${id}-reading`

  // 外部写入（导入成绩、勾选「与枪声成绩相同」跟随、冲突合并）时同步输入框。
  useEffect(() => {
    if (value === lastEmitted.current) return
    lastEmitted.current = value
    setEditState(resultTimeInputState(value))
    setBlurred(false)
    const parsedValue = parseResultTimeInput(value)
    onIncompleteChange?.(parsedValue.status !== 'empty' && parsedValue.status !== 'valid')
  }, [value, onIncompleteChange])

  // 掩码改写输入内容后恢复光标，避免逐位删除/补冒号时光标跳到末尾或吞位。
  useEffect(() => {
    const caret = pendingCaret.current
    if (caret === null || caret === undefined) return
    pendingCaret.current = null
    const input = inputRef.current
    if (!input || typeof input.setSelectionRange !== 'function') return
    if (typeof document !== 'undefined' && document.activeElement !== input) return
    try {
      input.setSelectionRange(caret, caret)
    } catch {
      // 某些输入类型不支持选区；单格文本输入在现代浏览器均支持。
    }
  })

  const parsed = parseResultTimeInput(editState.text)
  const locallyInvalid = parsed.status === 'invalid' || parsed.status === 'incomplete'
  const rangeError = parsed.status === 'invalid' ? parsed.error : ''
  const incompleteError = !rangeError && !error && blurred && parsed.status === 'incomplete' ? parsed.error : ''
  const message = rangeError || error || incompleteError
  const isInvalid = Boolean(invalid || error || locallyInvalid)
  const reading = parsed.status === 'valid' ? formatResultTimeReading(parsed) : ''

  function emitText(nextText) {
    const parsedNext = parseResultTimeInput(nextText)
    const incomplete = parsedNext.status !== 'empty' && parsedNext.status !== 'valid'
    onIncompleteChange?.(incomplete)
    const nextValue = parsedNext.status === 'valid' ? parsedNext.canonical : ''
    if (nextValue !== lastEmitted.current) {
      lastEmitted.current = nextValue
      onChange?.(nextValue)
    }
  }

  function handleChange(event) {
    const nextText = event.target.value
    const selection = typeof event.target.selectionStart === 'number' ? event.target.selectionStart : nextText.length
    const next = applyResultTimeInputEdit(editState, nextText, selection)
    setBlurred(false)
    setEditState({ text: next.text, mode: next.mode })
    if (typeof next.caret === 'number') pendingCaret.current = next.caret
    emitText(next.text)
  }

  function handleBlur() {
    setBlurred(true)
    const parsedNow = parseResultTimeInput(editState.text)
    if (parsedNow.status !== 'valid') {
      onIncompleteChange?.(parsedNow.status !== 'empty')
      return
    }
    const canonical = parsedNow.canonical
    if (canonical !== editState.text) setEditState({ text: canonical, mode: 'structured' })
    const currentValue = parseResultTimeInput(value)
    const currentCanonical = currentValue.status === 'valid' ? currentValue.canonical : ''
    if (canonical !== currentCanonical) {
      lastEmitted.current = canonical
      onChange?.(canonical)
    }
    onIncompleteChange?.(false)
  }

  return (
    <div
      className={`field-block result-time-field${readOnly ? ' is-readonly' : ''}`}
      data-readonly={readOnly ? 'true' : undefined}
    >
      <label htmlFor={id} className="result-time-label">{label}</label>
      <div className="result-time-control">
        <div className="result-time-input-row">
          <input
            ref={inputRef}
            id={id}
            className="result-time-input"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            placeholder={INPUT_PLACEHOLDER}
            value={editState.text}
            readOnly={readOnly}
            aria-invalid={isInvalid ? 'true' : undefined}
            aria-describedby={message ? errorId : readingId}
            onChange={handleChange}
            onBlur={handleBlur}
          />
          {aside}
        </div>
        {message
          ? <p id={errorId} className="field-error" role="alert">{message}</p>
          : (
            <p id={readingId} className="result-time-reading" data-empty={parsed.status === 'empty' ? 'true' : undefined}>
              {reading || READING_PLACEHOLDER}
            </p>
          )}
      </div>
    </div>
  )
}
