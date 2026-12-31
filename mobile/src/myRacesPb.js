// /my-races PB 概览卡的纯逻辑：汇总响应归一化、7 个标准距离组别展示行与概览标题。
// 规则来自仓库根 shared/results.js 与 raceDetail.js 的 pbEntries（与 PC 端单一来源），不依赖 React / DOM。
import { STANDARD_GROUPS, standardGroupLabel, summaryHeadline } from '../../shared/results.js'
import { RESULTS_SUMMARY_PATH, pbEntries } from './raceDetail.js'

export { RESULTS_SUMMARY_PATH, summaryHeadline }

export const PB_ERROR_TEXT = '个人最佳加载失败。'
export const PB_EMPTY_TEXT = '还没有完赛成绩，记录成绩后这里会汇总个人最佳'
export const PB_SCOPE_NOTE = '按标准距离组别取最短完赛用时（净成绩优先，缺失回退枪声成绩）；DNF、DNS、DQ 不参与。'

// 汇总响应归一化（与 PC frontend/src/data/results.js 的 fetchResultsSummary 同口径）。
export function normalizeResultsSummary(data) {
  const source = data && typeof data === 'object' ? data : {}
  return {
    totals: {
      results: Number(source.totals?.results || 0),
      finished: Number(source.totals?.finished || 0),
    },
    groups: Array.isArray(source.groups) ? source.groups : [],
  }
}

// 按 STANDARD_GROUPS 固定顺序输出 7 个组别行；无成绩的组别 hasBest=false（渲染「暂无成绩」占位）。
export function pbOverviewRows(summary, options = {}) {
  const entries = pbEntries(summary, options)
  const byGroup = new Map(entries.map((entry) => [entry.group, entry]))
  return STANDARD_GROUPS.map((group) => {
    const entry = byGroup.get(group)
    if (!entry || !entry.timeText || entry.timeText === '—') {
      return {
        group,
        groupLabel: standardGroupLabel(group),
        hasBest: false,
        raceId: '',
        raceName: '',
        meta: '',
        sourceMeta: '',
        timeText: '—',
        timeKind: '',
        verified: false,
        verifiedLabel: '',
        isCurrentRace: false,
        inMyRaces: false,
      }
    }
    // pbEntries 的 meta 末尾带「已验证/未验证」，拆出来单独渲染成徽标，避免重复文案。
    const sourceMeta = entry.verifiedLabel
      ? entry.meta.split(' · ').filter((part) => part !== entry.verifiedLabel).join(' · ')
      : entry.meta
    return { ...entry, sourceMeta, hasBest: true }
  })
}
