// Phase 00 role/route/validation contracts, shared by desktop, admin and mobile.

export const USERNAME_PATTERN = /^[A-Za-z0-9_-]{3,64}$/
export const PASSWORD_MIN = 12
export const PASSWORD_MAX = 256
export const NICKNAME_MAX = 32

export const ROLES = {
  ADMIN: 'admin',
  RUNNER: 'runner',
}

// Centralized hash route table (Q9). Path routes remain unchanged so existing
// bookmarks, /profile and /admin/* continue to work.
export const ROUTES = {
  HOME: '/',
  RACE_DETAIL: '/races/:id',
  REGISTER: '/#register',
  MY_RACES: '/#my-races',
  MY_RACE_DETAIL: '/#my-race/:id',
  DATA_MIGRATION: '/#data-migration',
  RESULTS: '/#results',
  RESULTS_NEW: '/#results/new',
  RESULTS_DETAIL: '/#results/:id',
  TRAINING: '/#training',
  PROFILE: '/profile',
  SETTINGS: '/settings',
  ADMIN: '/admin/',
}

// RBAC matrix for phase 00: only routes implemented in this phase are enforced
// here; future stage routes are registered with their guard for the same
// RequireRole component without creating dead navigation entries.
export const ROLE_MATRIX = {
  [ROUTES.REGISTER]: { guest: true },
  [ROUTES.MY_RACES]: { roles: [ROLES.RUNNER, ROLES.ADMIN] },
  [ROUTES.MY_RACE_DETAIL]: { roles: [ROLES.RUNNER, ROLES.ADMIN] },
  [ROUTES.DATA_MIGRATION]: { roles: [ROLES.RUNNER, ROLES.ADMIN] },
  [ROUTES.RESULTS]: { roles: [ROLES.RUNNER, ROLES.ADMIN] },
  [ROUTES.RESULTS_NEW]: { roles: [ROLES.RUNNER, ROLES.ADMIN] },
  [ROUTES.RESULTS_DETAIL]: { roles: [ROLES.RUNNER, ROLES.ADMIN] },
  [ROUTES.TRAINING]: { roles: [ROLES.RUNNER, ROLES.ADMIN] },
  [ROUTES.PROFILE]: { authenticated: true },
  [ROUTES.SETTINGS]: { authenticated: true },
  [ROUTES.ADMIN]: { adminPrefix: true },
}

export function canAccess(route, role) {
  const rule = ROLE_MATRIX[route] || (String(route).startsWith('/admin/') ? { adminPrefix: true } : null)
  if (!rule) return true
  if (rule.guest) return !role
  if (rule.authenticated) return Boolean(role)
  if (rule.adminPrefix) return role === ROLES.ADMIN && String(route).startsWith(ROUTES.ADMIN)
  if (rule.roles) return rule.roles.includes(role)
  if (rule.role === ROLES.ADMIN) return role === ROLES.ADMIN
  return role === ROLES.RUNNER
}

export function resolveHashRoute(hash = '') {
  const normalized = String(hash || '').replace(/^#/, '')
  if (!normalized) return { name: 'home', guard: null, params: {} }
  if (normalized === 'register') return { name: 'register', guard: 'guest', params: {} }
  if (normalized === 'my-races') return { name: 'my-races', guard: [ROLES.RUNNER, ROLES.ADMIN], params: {} }
  if (normalized === 'data-migration') return { name: 'data-migration', guard: [ROLES.RUNNER, ROLES.ADMIN], params: {} }
  if (normalized === 'results') return { name: 'results', guard: [ROLES.RUNNER, ROLES.ADMIN], params: {} }
  if (normalized === 'results/new') return { name: 'results-new', guard: [ROLES.RUNNER, ROLES.ADMIN], params: {} }
  if (normalized === 'training') return { name: 'training', guard: [ROLES.RUNNER, ROLES.ADMIN], params: {} }
  const race = /^my-race\/(.+)$/.exec(normalized)
  if (race) {
    let id = race[1]
    try { id = decodeURIComponent(id) } catch { /* keep raw value */ }
    return { name: 'my-race-detail', guard: [ROLES.RUNNER, ROLES.ADMIN], params: { raceId: id } }
  }
  const result = /^results\/(.+)$/.exec(normalized)
  if (result) return { name: 'results-detail', guard: [ROLES.RUNNER, ROLES.ADMIN], params: { id: result[1] } }
  return { name: 'unknown', guard: null, params: {} }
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
