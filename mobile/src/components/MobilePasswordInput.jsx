import { useState } from 'react'

export default function MobilePasswordInput({ id, disabled, ...props }) {
  const [visible, setVisible] = useState(false)
  return (
    <div className="mobile-password-field">
      <input {...props} id={id} disabled={disabled} type={visible ? 'text' : 'password'} />
      <button
        type="button"
        className="mobile-password-toggle"
        aria-label={visible ? '隐藏密码' : '显示密码'}
        aria-pressed={visible}
        aria-controls={id}
        disabled={disabled}
        onClick={() => setVisible((value) => !value)}
      >
        {visible ? '隐藏' : '显示'}
      </button>
    </div>
  )
}
