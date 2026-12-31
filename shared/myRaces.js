// 我的赛事两端一致的纯函数：组别归一化与比较。
// PC（frontend/src/data/myRaces.js）与移动端（mobile/src/myRaces.js）共用同一实现。
// 其余迁移/本地存储/接口逻辑因两端数据形状不同，各自保留在对应包内。

export function normalizeGroups(value) {
  if (!Array.isArray(value)) return []
  const seen = new Set()
  const groups = []
  for (const raw of value) {
    if (typeof raw !== 'string') continue
    const text = raw.trim()
    if (!text || seen.has(text)) continue
    seen.add(text)
    groups.push(text)
  }
  return groups
}

export function sameGroups(a, b) {
  const left = normalizeGroups(a)
  const right = normalizeGroups(b)
  if (left.length !== right.length) return false
  const set = new Set(left)
  return right.every((item) => set.has(item))
}
