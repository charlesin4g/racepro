// /releases 版本说明时间线的展示分组（纯逻辑，node --test 可直接 import）。
// 数据与规范化（loadReleases / normalizeReleases / parseBaseVersion）单一来源在
// frontend/src/data/releases.js，本文件不复制其实现；待协调者把 releases 迁到 shared/releases 后统一改为 shared 引用。
export const RELEASE_GROUPS = ['feat', 'fix', 'other']
export const RELEASE_GROUP_LABELS = { feat: '新功能', fix: '修复', other: '其他更新' }
export const RELEASE_EMPTY_TEXT = '暂无版本说明'
export const SITE_STATUS_TIMEOUT_MS = 5000

// 与 PC Releases.jsx 的 groupReleaseItems 同口径：feat → 新功能、fix → 修复、其余 → 其他更新，空文本丢弃。
export function groupReleaseItems(items = []) {
  const typeOf = (item) => (item?.type === 'feat' || item?.type === 'fix' ? item.type : 'other')
  return RELEASE_GROUPS
    .map((type) => ({
      type,
      label: RELEASE_GROUP_LABELS[type],
      items: (Array.isArray(items) ? items : []).filter((item) => typeOf(item) === type && item?.text),
    }))
    .filter((group) => group.items.length > 0)
}

// /status.json 的 { version } 归一：非字符串/空值一律降级为空串（不显示当前版本徽标）。
export function currentVersionFromStatus(data) {
  const version = data && typeof data === 'object' ? data.version : ''
  return typeof version === 'string' ? version.trim() : ''
}
