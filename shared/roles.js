// 角色与注册/改密校验契约：PC 与移动端单一来源（纯常量与纯校验，无路由表）。
// PC 专用的 hash 路由表与权限矩阵保留在 frontend/src/data/roles.js。

export const USERNAME_PATTERN = /^[A-Za-z0-9_-]{3,64}$/
export const PASSWORD_MIN = 12
export const PASSWORD_MAX = 256
export const NICKNAME_MAX = 32

export const ROLES = {
  ADMIN: 'admin',
  RUNNER: 'runner',
}

export function validateRegistration(values) {
  const errors = {}
  const username = typeof values?.username === 'string' ? values.username.trim() : ''
  const password = typeof values?.password === 'string' ? values.password : ''
  const confirmPassword = typeof values?.confirmPassword === 'string' ? values.confirmPassword : ''
  const nicknameRaw = typeof values?.nickname === 'string' ? values.nickname.trim() : ''

  if (!USERNAME_PATTERN.test(username))
    errors.username = '账号需为 3 至 64 位字母、数字、下划线或短横线。'
  if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX)
    errors.password = `密码需为 ${PASSWORD_MIN} 至 ${PASSWORD_MAX} 个字符。`
  else if (username && password === username)
    errors.password = '密码不能与账号相同。'
  if (confirmPassword !== password)
    errors.confirmPassword = '两次输入的密码不一致。'
  if (nicknameRaw.length > NICKNAME_MAX)
    errors.nickname = `昵称不能超过 ${NICKNAME_MAX} 个字符。`
  if (values?.consent !== true)
    errors.consent = '请先阅读并同意服务与隐私说明。'
  return errors
}

// 跑者端改密表单校验：与后端 PASSWORD_MIN 规则一致，并在本地先给出字段级提示。
export function validatePasswordChange({ currentPassword, newPassword, confirmPassword }) {
  const errors = {}
  const next = String(newPassword ?? '')
  if (!currentPassword) errors.currentPassword = '请输入当前密码。'
  if (next.length < PASSWORD_MIN || next.length > PASSWORD_MAX)
    errors.newPassword = `新密码需为 ${PASSWORD_MIN} 至 ${PASSWORD_MAX} 个字符。`
  else if (next === currentPassword)
    errors.newPassword = '新密码不能与当前密码相同。'
  if (String(confirmPassword ?? '') !== next) errors.confirmPassword = '两次输入的新密码不一致。'
  return errors
}
