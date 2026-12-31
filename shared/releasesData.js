// 版本说明数据加载（构建期打包 shared/releases.json）：PC 与移动端构建共用。
// Vite 在构建时静态替换 `import.meta.glob(...)`：文件存在得到模块映射，不存在得到 `{}`；
// 普通 Node（测试/SSR）里没有 import.meta.glob，catch 后降级为 null → 空列表。
// 纯逻辑（解析/排序/分组）位于 shared/releases.js。
import { normalizeReleases } from './releases.js'

function readBundledReleases() {
  try {
    const modules = import.meta.glob('./releases.json', { eager: true, import: 'default' })
    if (modules && Object.prototype.hasOwnProperty.call(modules, './releases.json')) {
      return modules['./releases.json']
    }
    return modules ? Object.values(modules)[0] ?? null : null
  } catch {
    return null
  }
}

/** Normalized releases bundled into the current build (empty when missing). */
export function loadReleases() {
  return normalizeReleases(readBundledReleases())
}
