import { Link } from 'react-router-dom'
import { IconAlert, IconArrowRight, IconShield } from './Icons'
import { useApp } from '../context/AppContext'
import { ROLES, ROUTES } from '../data/roles'

/**
 * Role guard for hash routes. Shows a clear message instead of silently
 * redirecting when the current role cannot access the requested page.
 */
export default function RequireRole({ role, children }) {
  const { session, isLoggedIn, role: currentRole, openLogin } = useApp()
  const allowedRoles = Array.isArray(role) ? role : [role]
  if (session.loading) {
    return <section className="empty-state" role="status">正在检查登录状态…</section>
  }
  if (!isLoggedIn || (currentRole && !allowedRoles.includes(currentRole))) {
    const isAdmin = currentRole === ROLES.ADMIN
    const onlyRunner = allowedRoles.length === 1 && allowedRoles[0] === ROLES.RUNNER
    const onlyAdmin = allowedRoles.length === 1 && allowedRoles[0] === ROLES.ADMIN
    return (
      <section className="empty-state" role="alert">
        <IconAlert size={28} />
        <h1>{isLoggedIn ? '角色不符' : '请先登录'}</h1>
        <p>
          {isAdmin && onlyRunner
            ? '当前账号为管理员，个人赛事、成绩与训练仅跑者可用。'
            : onlyRunner || onlyAdmin
              ? `此页面仅${onlyRunner ? '跑者' : '管理员'}角色可用。`
              : '此页面需要登录后查看。'}
        </p>
        <div className="profile-state-actions">
          {!isLoggedIn && (
            <>
              <button type="button" className="btn primary" onClick={openLogin}>登录</button>
              <Link className="btn" to={ROUTES.REGISTER}>注册跑者账号</Link>
            </>
          )}
          <Link className="btn" to={ROUTES.HOME}>返回首页</Link>
        </div>
      </section>
    )
  }
  return children
}

export function GuestOnly({ children }) {
  const { session, isLoggedIn, role, registerTransition } = useApp()
  if (session.loading) {
    return <section className="empty-state" role="status">正在检查登录状态…</section>
  }
  if (isLoggedIn && !registerTransition) {
    const isAdmin = role === ROLES.ADMIN
    return (
      <section className="empty-state" role="status">
        <IconShield size={28} />
        <h1>已登录，无需注册</h1>
        <p>
          {isAdmin
            ? '当前为管理员账号，注册仅面向跑者。'
            : '当前已登录跑者账号，可直接前往我的赛事。'}
        </p>
        <div className="profile-state-actions">
          <Link className="btn primary" to={isAdmin ? ROUTES.ADMIN : ROUTES.MY_RACES}>
            {isAdmin ? '前往赛事管理后台' : '前往我的赛事'} <IconArrowRight size={14} />
          </Link>
          <Link className="btn" to={ROUTES.HOME}>返回首页</Link>
        </div>
      </section>
    )
  }
  return children
}
