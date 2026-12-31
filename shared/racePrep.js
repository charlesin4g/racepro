// 赛前 4 周训练摘要（阶段 04-A 收尾，Q8 暂缓项：只做只读摘要，不做计划/提醒）。
// 口径：开赛日前 4 周（[开赛日 - 28 天, 开赛日 - 1 天]）内手动打卡的完成次数与累计距离。
// 全部按 YYYY-MM-DD 字符串计算，不依赖时区。
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
export const PREP_DAYS = 28

function formatDate(date) {
  return date.toISOString().slice(0, 10)
}

// 返回 { from, to }；开赛日期缺失或非法时返回 null（UI 显示空态）。
export function prepWindow(raceDate) {
  const text = String(raceDate ?? '').trim().slice(0, 10)
  if (!DATE_RE.test(text)) return null
  const [year, month, day] = text.split('-').map(Number)
  const race = new Date(Date.UTC(year, month - 1, day))
  if (Number.isNaN(race.getTime()) || formatDate(race) !== text) return null
  const to = new Date(race.getTime() - 86400000)
  const from = new Date(race.getTime() - PREP_DAYS * 86400000)
  return { from: formatDate(from), to: formatDate(to) }
}

// 统计窗口内的打卡次数与累计距离（km，两位小数）。
export function summarizePrepWindow(items) {
  const list = Array.isArray(items) ? items : []
  let distance = 0
  for (const item of list) {
    const value = Number(item?.distanceKm)
    if (Number.isFinite(value) && value > 0) distance += value
  }
  return { count: list.length, distanceKm: Math.round(distance * 100) / 100 }
}
