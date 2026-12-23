import { useState } from 'react'

export default function PasswordInput({ label = '密码', ...props }) {
  const [visible, setVisible] = useState(false)
  return (
    <div className="password-input">
      <input {...props} type={visible ? 'text' : 'password'} />
      <button type="button" className="password-visibility" aria-label={`${visible ? '隐藏' : '显示'}${label}`} aria-pressed={visible} onClick={() => setVisible((value) => !value)}>
        {visible ? '隐藏' : '显示'}
      </button>
    </div>
  )
}
