const STATUSES = {
  open: '报名中',
  soon: '即将开放',
  closed: '已截止',
  full: '名额已满',
}

export default function MobileRaceStatus({ status }) {
  const known = Object.hasOwn(STATUSES, status)
  return <span className={`mobile-status-tag is-${known ? status : 'closed'}`}>{known ? STATUSES[status] : '待公布'}</span>
}
