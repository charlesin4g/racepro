// 从赛事详情（/api/v1/races/:id）解析官方距离、爬升、下降，供个人成绩编辑表单对比展示。
// 官方口径：赛事级 distance / elevation，以及所选组别的 distance / actualDistance / elevation。
// 例如黄山登山赛：race.elevation = "+1730 / -225"，组别 elevation = "+1457 / -198"。

function normalizeNumber(value) {
  const text = String(value ?? '').trim()
  const match = /^[+-]?(\d+(?:\.\d+)?)$/.exec(text)
  if (!match) return ''
  const number = Number(match[1])
  return Number.isFinite(number) ? String(number) : ''
}

export function parseOfficialDistanceKm(value) {
  const text = String(value ?? '').trim()
  if (!text) return ''
  const numbers = [...text.matchAll(/\d+(?:\.\d+)?/g)].map((match) => normalizeNumber(match[0])).filter(Boolean)
  if (!numbers.length) return ''
  return numbers.join(' / ')
}

export function parseOfficialElevation(value) {
  const text = String(value ?? '').trim()
  if (!text) return { gain: '', loss: '' }
  const gainLabel = /(?:累计)?爬升\s*[:：]?\s*([+-]?\d+(?:\.\d+)?)/.exec(text)
  const lossLabel = /(?:累计)?下降\s*[:：]?\s*([+-]?\d+(?:\.\d+)?)/.exec(text)
  if (gainLabel || lossLabel) {
    return {
      gain: gainLabel ? normalizeNumber(gainLabel[1]) : '',
      loss: lossLabel ? normalizeNumber(lossLabel[1]) : '',
    }
  }
  const pair = /([+-]?\d+(?:\.\d+)?)\s*\/\s*([+-]?\d+(?:\.\d+)?)/.exec(text)
  if (pair) {
    return { gain: normalizeNumber(pair[1]), loss: normalizeNumber(pair[2]) }
  }
  const single = /([+-]?\d+(?:\.\d+)?)/.exec(text)
  return { gain: single ? normalizeNumber(single[1]) : '', loss: '' }
}

// 仅当 groupName 能匹配到 race.groups 中的官方组别时才返回该组别数据。
// 查看态使用 requireGroup: true，无组别或匹配不到时不回退赛事级，返回空值。
export function officialStatsForGroup(race, groupName = '', { requireGroup = false } = {}) {
  const empty = { distanceKm: '', elevationGainM: '', elevationLossM: '', groupName: '' }
  const groups = Array.isArray(race?.groups) ? race.groups : []
  const wanted = String(groupName ?? '').trim().toLowerCase()
  const group = wanted
    ? groups.find((item) => String(item?.name ?? '').trim().toLowerCase() === wanted)
    : null
  if (requireGroup && (!wanted || !group)) return empty
  // 选定组别时只展示该组别的官方数据，避免把赛事级（通常为最长组别）数据张冠李戴。
  if (wanted && groups.length && !group) {
    return empty
  }
  const distanceText = group ? (group.actualDistance || group.distance) : race?.distance
  const elevationText = group ? group.elevation : race?.elevation
  const { gain, loss } = parseOfficialElevation(elevationText)
  return {
    distanceKm: parseOfficialDistanceKm(distanceText),
    elevationGainM: gain,
    elevationLossM: loss,
    groupName: group?.name || '',
  }
}
