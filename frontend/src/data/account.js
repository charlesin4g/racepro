// B：账号体系数据层——管理端跑者列表 / 一次性临时密码重置 / 审计记录，以及跑者改密。
import { request } from '../apiClient.js'
import { PASSWORD_MIN, PASSWORD_MAX } from './roles.js'

export const AUDIT_DEFAULT_LIMIT = 20

export function normalizeAccountList(data) {
  const raw = data && typeof data === 'object' ? data : {}
  return (Array.isArray(raw.accounts) ? raw.accounts : []).map((item) => ({
    id: String(item?.id ?? ''),
    username: String(item?.username ?? ''),
    nickname: String(item?.nickname ?? item?.username ?? ''),
    role: item?.role === 'admin' ? 'admin' : 'runner',
    createdAt: String(item?.createdAt ?? ''),
    mustChangePassword: item?.mustChangePassword === true,
  }))
}

export async function fetchAccounts(signal) {
  return normalizeAccountList(await request('admin/accounts', 'GET', undefined, signal))
}

export function resetPasswordPath(userId) {
  return `admin/accounts/${encodeURIComponent(String(userId ?? ''))}/reset-password`
}

export async function resetAccountPassword(userId) {
  const data = await request(resetPasswordPath(userId), 'POST', {})
  return {
    userId: String(data?.userId ?? userId ?? ''),
    username: String(data?.username ?? ''),
    temporaryPassword: String(data?.temporaryPassword ?? ''),
    mustChangePassword: data?.mustChangePassword !== false,
  }
}

export function auditLogPath({ limit = AUDIT_DEFAULT_LIMIT, offset = 0 } = {}) {
  const params = new URLSearchParams()
  params.set('limit', String(Number(limit) || AUDIT_DEFAULT_LIMIT))
  params.set('offset', String(Math.max(0, Number(offset) || 0)))
  return 'admin/audit-log?' + params
}

export function normalizeAuditLog(data) {
  const raw = data && typeof data === 'object' ? data : {}
  return {
    entries: (Array.isArray(raw.entries) ? raw.entries : []).map((item) => ({
      id: item?.id,
      actor: String(item?.actor ?? ''),
      action: String(item?.action ?? ''),
      targetUserId: item?.targetUserId ? String(item.targetUserId) : '',
      targetUsername: String(item?.targetUsername ?? ''),
      detail: item?.detail && typeof item.detail === 'object' ? item.detail : null,
      createdAt: String(item?.createdAt ?? ''),
    })),
    total: Number(raw.total) || 0,
    limit: Number(raw.limit) || AUDIT_DEFAULT_LIMIT,
    offset: Number(raw.offset) || 0,
  }
}

export async function fetchAuditLog(params = {}, signal) {
  return normalizeAuditLog(await request(auditLogPath(params), 'GET', undefined, signal))
}

// 修改密码（管理员后台 /admin/password 与跑者 /settings、以及强制改密共用）。
// 用户名或昵称脱敏：保留首尾，用于审计记录与列表展示。
export function formatAccountCreated(value) {
  const text = String(value || '')
  if (!text) return '—'
  const date = new Date(text)
  if (Number.isNaN(date.getTime())) return text
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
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

export async function changePassword({ currentPassword, newPassword }) {
  return request('auth/password', 'POST', { currentPassword, newPassword })
}
