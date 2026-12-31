// 移动端角色与注册/改密校验：实现位于仓库根 shared/roles.js（PC 与移动端单一来源）。
// 移动端使用 path 路由，页面守卫在各页面按实际角色判断；不再维护已过期的 hash 路由表与权限矩阵。

export {
  USERNAME_PATTERN,
  PASSWORD_MIN,
  PASSWORD_MAX,
  NICKNAME_MAX,
  ROLES,
  validateRegistration,
  validatePasswordChange,
} from '../../shared/roles.js'
