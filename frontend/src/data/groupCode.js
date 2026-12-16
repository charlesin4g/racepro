// 组别代号在数据库中作为关联键使用，展示时改用更符合中文习惯的简称。
const codeLabels = {
  FM: '全马',
  HM: '半马',
}
const labelCodes = Object.fromEntries(
  Object.entries(codeLabels).map(([code, label]) => [label, code]),
)

export function groupCode(group) {
  const code = (group?.code || '').trim()
  return codeLabels[code] || code
}

// 保存时把展示用的中文简称还原为数据库中的原始代号
export function storedGroupCode(value) {
  const text = (value || '').trim()
  return labelCodes[text] || text
}
