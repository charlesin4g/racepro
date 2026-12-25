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
      <h1>个人成绩</h1>
      <p>成绩记录与统计功能尚未开放：目前还没有接入可靠的赛事成绩数据来源，为避免展示虚构成绩，这部分功能会在接入真实成绩数据后上线。</p>
      <div className="profile-state-actions">
        <Link className="btn primary" to={ROUTES.MY_RACES}>返回个人赛事</Link>
        <button type="button" className="btn" onClick={openLogin}>登录其他账号</button>
      </div>
    </section>
  )
}
