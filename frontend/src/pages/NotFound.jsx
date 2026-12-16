import { Link } from 'react-router-dom'
import { IconArrowRight, IconAlert } from '../components/Icons'

export default function NotFound() {
  return (
    <section className="empty-state">
      <IconAlert size={28} />
      <h1>页面不存在</h1>
      <p>你访问的页面可能已被移动或删除。</p>
      <Link to="/" className="btn primary">
        返回赛事广场 <IconArrowRight size={14} />
      </Link>
    </section>
  )
}
