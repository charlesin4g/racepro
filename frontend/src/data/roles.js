// Phase 00 role/route contracts, shared by desktop and admin.
// 纯角色常量与注册校验位于仓库根 shared/roles.js（PC 与移动端单一来源）；此处保留 PC 专用 hash 路由表与权限矩阵。
import { ROLES } from '../../../shared/roles.js'

export {
  USERNAME_PATTERN,
  PASSWORD_MIN,
  PASSWORD_MAX,
  NICKNAME_MAX,
  ROLES,
  validateRegistration,
} from '../../../shared/roles.js'

// Centralized hash route table (Q9). Path routes remain unchanged so existing
// bookmarks, /profile and /admin/* continue to work.
export const ROUTES = {
  HOME: '/',
  RACE_DETAIL: '/races/:id',
  REGISTER: '/#register',
  MY_RACES: '/#my-races',
  MY_RACE_DETAIL: '/#my-race/:id',
  DATA_MIGRATION: '/#data-migration',
  TRAINING: '/#training',
  GEAR: '/#gear',
  RELEASES: '/#releases',
  PROFILE: '/profile',
  SETTINGS: '/settings',
  CHANGE_PASSWORD: '/change-password',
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
  [ROUTES.TRAINING]: { roles: [ROLES.RUNNER, ROLES.ADMIN] },
  [ROUTES.GEAR]: { roles: [ROLES.RUNNER, ROLES.ADMIN] },
  [ROUTES.PROFILE]: { authenticated: true },
  [ROUTES.SETTINGS]: { authenticated: true },
  [ROUTES.CHANGE_PASSWORD]: { authenticated: true },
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
  // 个人页可在 hash 后携带查询参数（如 #training?view=list），解析路由时先剥离查询部分。
  const normalized = String(hash || '').replace(/^#/, '').split('?')[0]
  if (!normalized) return { name: 'home', guard: null, params: {} }
  if (normalized === 'register') return { name: 'register', guard: 'guest', params: {} }
  if (normalized === 'my-races') return { name: 'my-races', guard: [ROLES.RUNNER, ROLES.ADMIN], params: {} }
  if (normalized === 'data-migration') return { name: 'data-migration', guard: [ROLES.RUNNER, ROLES.ADMIN], params: {} }
  if (normalized === 'training') return { name: 'training', guard: [ROLES.RUNNER, ROLES.ADMIN], params: {} }
  if (normalized === 'gear') return { name: 'gear', guard: [ROLES.RUNNER, ROLES.ADMIN], params: {} }
  // Public changelog: no role guard, reachable while logged out.
  if (normalized === 'releases') return { name: 'releases', guard: null, params: {} }
  const race = /^my-race\/(.+)$/.exec(normalized)
  if (race) {
    let id = race[1]
    try { id = decodeURIComponent(id) } catch { /* keep raw value */ }
    return { name: 'my-race-detail', guard: [ROLES.RUNNER, ROLES.ADMIN], params: { raceId: id } }
  }
  return { name: 'unknown', guard: null, params: {} }
}
