// 组别说明只应展示独立字段之外的真实参赛要求，剔除重复的距离、爬升、时间与积分表述。
// 同时兼容历史字段 requirements.itra 实际保存的是积分值的情况。
export const groupItraPoints = (group) => {
  const value = firstNonEmpty(group?.itraPoints, group?.itra)
  return String(value ?? '').trim()
}

// 优先展示实际距离；回退标称距离，避免「41.7km 实际距离」与计划距离混淆。
export const groupDistance = (group, raceDistance) =>
  String(firstNonEmpty(group?.actualDistance, group?.distance, raceDistance) ?? '').trim()

const firstNonEmpty = (...values) => values.find(value => value !== '' && value !== null && value !== undefined)

// 只有在没有结构化积分字段时才从说明文字里推断一次，避免把非积分数字误当积分。
const legacyDescriptionPoints = (group) => {
  if (groupItraPoints(group)) return ''
  const text = String(group?.description || '')
  const matches = [...text.matchAll(/ITRA\s*(?:积分|表现分|分)?\s*[:：]?\s*(?:拟|预估|约|暂定)?\s*(\d+(?:\.\d+)?)\s*分/gi)]
  const unique = new Set(matches.map(match => match[1]))
  return unique.size === 1 ? [...unique][0] : ''
}

export const badgeItraPoints = (group) => groupItraPoints(group) || legacyDescriptionPoints(group)

const FRAGMENT_SPLIT = /[·•；;，,、。]|(?<=[）)])\s*(?=[^（(]{0,40}[：:])/

const DETAIL_FRAGMENT = [
  /^\s*(?:比赛时间|赛事时间|发枪时间|起跑时间|开跑时间|开赛时间)\s*[:：]?/,
  /^\s*(?:实际距离|距离|赛道距离|全程距离)\s*[:：]?/,
  /^\s*(?:累计爬升|爬升|累计下降|下降|爬升下降)\s*[:：]?/,
  /^\s*(?:ITRA\s*(?:积分|表现分|分)|UTMB\s*(?:积分|分)|积分)\s*[:：]?/i,
  /^\s*(?:\d{4}[-年]\d{1,2}[-月]\d{1,2}日?\s*)?\d{1,2}:\d{2}\s*[-~至]\s*\d{1,2}:\d{2}\s*(?:[（(]\s*\d+(?:\.\d+)?\s*小时\s*[）)])?\s*$/,
  /^\s*关门(?:时间|时长)?\s*[:：]?\s*\d+(?:\.\d+)?\s*小时\s*$/,
]

const REPEATED_DETAIL = [
  /(?:比赛时间|赛事时间|发枪时间|起跑时间|开跑时间|开赛时间)\s*[:：]?\s*\d{4}[-年]\d{1,2}[-月]\d{1,2}日?\s*\d{1,2}:\d{2}\s*[-~至]\s*\d{1,2}:\d{2}\s*(?:[（(]\s*\d+(?:\.\d+)?\s*小时\s*[）)])?/g,
  /(?:实际距离|赛道距离|全程距离|距离)\s*[:：]?\s*\d+(?:\.\d+)?\s*(?:km|公里|米|m)(?![a-z])/gi,
  /(?:累计爬升|爬升|累计下降|下降|爬升下降)\s*[:：]?\s*[-+]?\d+(?:\.\d+)?\s*(?:米|m)(?![a-z])/gi,
  /(?:ITRA|UTMB)\s*(?:积分|表现分|分)\s*[:：]?\s*(?:拟|预估|约|暂定)?\s*\d+(?:\.\d+)?\s*分/gi,
  /(?<![^\s·•；;，,、。])\d{4}[-年]\d{1,2}[-月]\d{1,2}日?\s*\d{1,2}:\d{2}\s*[-~至]\s*\d{1,2}:\d{2}\s*(?:[（(]\s*\d+(?:\.\d+)?\s*小时\s*[）)])?/g,
]

const isPureDetail = (text) => {
  const cleaned = text.trim()
  if (!cleaned) return true
  // 只含重复数值的片段可以删除；含其它文字的片段只清理对应重复数值。
  const stripped = REPEATED_DETAIL.reduce((value, pattern) => value.replace(pattern, ''), cleaned)
    .replace(/[（(]\s*[）)]/g, '')
    .replace(/[:：]/g, '')
    .replace(/[·•；;，,、\s。]+/g, '')
  return !stripped
}

export const cleanRequirementText = (text) => {
  const source = String(text || '')
  if (!source.trim()) return ''
  // 整段都是「组别名：比赛时间…实际距离…」这类结构化摘要时直接丢弃，避免残留组别名。
  const titleMatch = source.trim().match(/^([^：:]{1,40})\s*[:：]\s*([\s\S]*)$/)
  if (titleMatch && isPureDetail(titleMatch[2]) &&
      /(?:比赛时间|实际距离|累计爬升|ITRA|UTMB)/i.test(titleMatch[2]))
    return ''
  // 摘要 + 真实要求混排时，移除前置的「组别名：…ITRA积分N分」块，只保留后面的要求。
  const mixed = source.trim().match(/^([^：:]{1,40})\s*[:：]\s*([\s\S]*?(?:ITRA|UTMB)\s*(?:积分|表现分|分)?\s*[:：]?\s*(?:拟|预估|约|暂定)?\s*\d+(?:\.\d+)?\s*分)\s*[；;。]?\s*([\s\S]*)$/i)
  const requirementSource = mixed ? mixed[3] : source
  if (!requirementSource.trim()) return ''
  return requirementSource
    .split(/\r?\n/)
    .flatMap(line => line.split(FRAGMENT_SPLIT))
    .map(fragment => {
      let value = fragment.trim().replace(/^[·•。]\s*/, '')
      for (const pattern of REPEATED_DETAIL) value = value.replace(pattern, '')
      return value
        .replace(/[（(]\s*[）)]/g, '')
        .replace(/^[·•；;，,、。\s]+|[·•；;，,、。\s]+$/g, '')
        .trim()
    })
    .filter(value => value && !isPureDetail(value) && !DETAIL_FRAGMENT.some(pattern => pattern.test(value)))
    .join(' · ')
}

export const requirementText = (group) => {
  const parts = [group?.qualifying, group?.experience, group?.description, group?.other]
    .map(part => cleanRequirementText(part))
    .filter(Boolean)
  return parts.join(' · ') || '详见主办方公告'
}

export default { groupItraPoints, badgeItraPoints, groupDistance, cleanRequirementText, requirementText }
