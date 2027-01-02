// 赛事短码（纯 ESM，前后端通用）：不含 Node 内置模块或浏览器 DOM 依赖。
// 字符集去掉易混字符 0/o/1/l/i，小写字母数字，共 32 个字符。
export const RACE_SHORT_ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
export const RACE_SHORT_ID_LENGTH = 8

const LEGACY_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// 生成 8 位赛事短码：使用 Web Crypto（Node 22+ 与浏览器均提供 globalThis.crypto），
// 以拒绝采样保证字符在字母表中均匀分布（不直接对字节取模造成偏差）。
export function generateRaceShortId() {
  const cryptoApi = globalThis.crypto
  if (!cryptoApi || typeof cryptoApi.getRandomValues !== 'function') {
    throw new Error('当前环境不支持安全随机数生成')
  }
  const alphabetLength = RACE_SHORT_ID_ALPHABET.length
  const maxUnbiased = 256 - (256 % alphabetLength)
  const bytes = new Uint8Array(16)
  let id = ''
  while (id.length < RACE_SHORT_ID_LENGTH) {
    cryptoApi.getRandomValues(bytes)
    for (const byte of bytes) {
      if (byte >= maxUnbiased) continue
      id += RACE_SHORT_ID_ALPHABET[byte % alphabetLength]
      if (id.length === RACE_SHORT_ID_LENGTH) break
    }
  }
  return id
}

// 仅匹配小写标准 UUID（旧赛事 id 形态）；非字符串一律返回 false。
export function isLegacyUuidId(id) {
  return typeof id === 'string' && LEGACY_UUID_PATTERN.test(id)
}
