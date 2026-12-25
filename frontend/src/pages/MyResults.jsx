import { IconAlert } from '../components/Icons'
import { useApp } from '../context/AppContext'
import { ROUTES } from '../data/roles'
import { Link } from 'react-router-dom'

/** Personal results are planned in the design spec; no result storage API exists yet. */
export default function MyResults() {
  const { openLogin } = useApp()
  return (
    <section className="empty-state" role="status">
      <IconAlert size={28} />
      <h1>个人成绩管理</h1>
      <p>成绩记录与统计功能尚未开放；当前没有可用的个人成绩数据，不会展示虚构成绩。</p>
      <div className="profile-state-actions">
        <Link className="btn primary" to={ROUTES.MY_RACES}>返回个人赛事</Link>
        <button type="button" className="btn" onClick={openLogin}>登录其他账号</button>
      </div>
    </section>
  )
}
