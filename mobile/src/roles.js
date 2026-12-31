// 移动端角色与注册校验契约（与 frontend/src/data/roles.js 的常量口径保持一致）。
// 移动端使用 path 路由，页面守卫在各页面按实际角色判断；不再维护已过期的 hash 路由表与权限矩阵。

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
