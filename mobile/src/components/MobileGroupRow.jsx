import { IconAscent, IconClock, IconCoin, IconDescent } from './Icons'

function withUnit(value, unit, unitPattern = unit) {
  const text = String(value ?? '').trim()
  const match = text.match(new RegExp(`^(\\d+(?:\\.\\d+)?)(?:\\s*(?:${unitPattern}))?$`, 'i'))
  return match ? `${match[1]}\u202f${unit}` : text
}

function groupMetrics(group, isTrail) {
  const registration = [
    ['关门时长', withUnit(group.cutoff, 'h', '小时|h'), IconClock],
    ['报名费', String(group.fee ?? '').trim(), IconCoin],
  ]
  if (!isTrail) return registration

  // The admin editor stores the two elevation values as "+climb / -descent".
  const [first = '', second = ''] = (group.elevation || '').split('/').map((value) => value.trim())
  const climb = first.startsWith('-') ? '' : first.replace(/^\+\s*/, '')
  const descent = (first.startsWith('-') ? first : second).replace(/^-\s*/, '')
  const actualDistance = group.actualDistance?.trim()
  return [
    [actualDistance ? '实际距离' : '官方距离', withUnit(actualDistance || group.distance, 'km', '公里|km')],
    ['累计爬升', withUnit(climb, 'm'), IconAscent],
    ['累计下降', withUnit(descent, 'm'), IconDescent],
    ...registration,
  ]
}

export default function MobileGroupRow({
  group,
  index,
  isTrail,
  selected = false,
  disabled = false,
  onToggleGroup,
}) {
  const metrics = groupMetrics(group, isTrail).filter(([, value]) => value)
  const name = group.name || group.code || `组别 ${index + 1}`
  const groupName = String(group.name || '').trim()
  const canSelect = typeof onToggleGroup === 'function' && Boolean(groupName)

  const metricsNode = metrics.length > 0 && (
    <dl className="mobile-group-metrics">
      {metrics.map(([label, value, Icon], metricIndex) => (
        <div key={label} title={label}>
          <dt>
            {metricIndex > 0 && <span aria-hidden="true">·</span>}
            <span className="mobile-group-metric-label">{label}</span>
            {Icon && <Icon />}
          </dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )

  if (canSelect) {
    return (
      <div className={`mobile-group-row is-selectable${selected ? ' is-selected' : ''}`}>
        <label className="mobile-group-check-wrap">
          <input
            type="checkbox"
            className="mobile-group-check"
            checked={selected}
            disabled={disabled}
            aria-label={`实际参加：${groupName}`}
            onChange={(event) => onToggleGroup(groupName, event.target.checked)}
          />
          <span className="mobile-group-name">{name}</span>
        </label>
        {metricsNode}
      </div>
    )
  }

  return (
    <div className="mobile-group-row">
      <span className="mobile-group-name">{name}</span>
      {metricsNode}
    </div>
  )
}
