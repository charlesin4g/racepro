import { IconAscent, IconClock, IconCoin, IconDescent } from './Icons'

function withUnit(value, unit) {
  const text = String(value ?? '').trim()
  return /^\d+(\.\d+)?$/.test(text) ? `${text} ${unit}` : text
}

function groupMetrics(group, isTrail, showRoadDistance) {
  const actualDistance = isTrail ? group.actualDistance?.trim() : ''
  const distance = [
    actualDistance ? '实际距离' : '官方距离',
    withUnit(actualDistance || group.distance, 'km'),
  ]
  const registration = [
    ['关门时间', withUnit(group.cutoff, '小时'), IconClock],
    ['报名费', String(group.fee ?? '').trim(), IconCoin],
  ]
  if (!isTrail) return showRoadDistance ? [distance, ...registration] : registration

  // The admin editor stores the two elevation values as "+climb / -descent".
  const [first = '', second = ''] = (group.elevation || '').split('/').map((value) => value.trim())
  const climb = first.startsWith('-') ? '' : first.replace(/^\+\s*/, '')
  const descent = (first.startsWith('-') ? first : second).replace(/^-\s*/, '')
  return [
    distance,
    ['累计爬升', withUnit(climb, 'm'), IconAscent],
    ['累计下降', withUnit(descent, 'm'), IconDescent],
    ...registration,
  ]
}

export default function MobileGroupRow({ group, index, isTrail, showRoadDistance }) {
  const metrics = groupMetrics(group, isTrail, showRoadDistance).filter(([, value]) => value)
  return (
    <div className="mobile-group-row">
      <span className="mobile-group-name">
        {group.name || group.code || `组别 ${index + 1}`}
      </span>
      {metrics.length > 0 && (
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
      )}
    </div>
  )
}
