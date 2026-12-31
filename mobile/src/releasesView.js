// /releases 版本说明时间线的展示分组（纯逻辑，node --test 可直接 import）。
// 实现与常量统一来自仓库根 shared/releases.js（与 PC 同一份），此处仅做移动端兼容 re-export。
export {
  RELEASE_GROUPS,
  RELEASE_GROUP_LABELS,
  RELEASE_EMPTY_TEXT,
  SITE_STATUS_TIMEOUT_MS,
  groupReleaseItems,
  currentVersionFromStatus,
} from '../../shared/releases.js'
