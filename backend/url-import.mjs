// 成绩来源 URL 导入（阶段 04-B）：受控单次抓取 + 通用 HTML 成绩解析。
// 安全边界：仅 http/https、仅 80/443 端口、拒绝私网/环回/链路本地/保留地址、
// 每一跳（含重定向与 robots.txt）都重新校验 DNS 并使用已校验 IP 连接（防 DNS rebinding）；
// 最多跟随 2 跳重定向、响应 ≤1MB、总超时默认 8s、仅接受 HTML；抓取前检查并缓存 robots.txt（24h）。
// 合规边界：不绕过登录/验证码/JS 挑战；不针对特定站点写白名单爬虫；不输出/不记录他人姓名、证件号、手机号。
// 隐私：日志与响应不含页面原文；缓存仅保存解析出的候选（成功与 parse_failed）24h。
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { performance } from 'node:perf_hooks'
import { buildResultInput, sourceHost, shanghaiDate } from './results.mjs'

export const IMPORT_UA = 'RacePro-ResultImport/1.0 (+https://racepro.app; runner result url import)'

export const IMPORT_LIMITS = {
  urlMaxLength: 500,
  raceIdMaxLength: 200,
  responseMaxBytes: 1024 * 1024,
  robotsMaxBytes: 512 * 1024,
  timeoutMs: 8000,
  robotsTimeoutMs: 5000,
  maxRedirects: 2,
  cacheTtlMs: 24 * 60 * 60 * 1000,
  cacheMaxEntries: 500,
  robotsCacheTtlMs: 24 * 60 * 60 * 1000,
  robotsCacheMaxEntries: 500,
  raceLimit: 1,
  raceWindowMs: 10 * 60 * 1000,
  dailyLimit: 10,
}

export const IMPORT_MESSAGES = {
  invalid_url: '该来源链接无效（仅支持 http/https 地址且不超过 500 个字符），请手动填写并附来源链接',
  invalid_request: '该来源请求参数无效，请检查后重试或手动填写并附来源链接',
  blocked_target: '该来源地址不允许自动读取（仅支持公网地址），请手动填写并附来源链接',
  robots_disallowed: '该来源不允许自动读取，请手动填写并附来源链接',
  too_many_redirects: '该来源重定向次数过多，无法自动读取，请手动填写并附来源链接',
  response_too_large: '该来源页面过大，无法自动读取，请手动填写并附来源链接',
  unsupported_content: '该来源页面不是可识别的网页（仅支持 HTML），请手动填写并附来源链接',
  access_blocked: '该来源不允许自动读取（需要登录或访问受限），请手动填写并附来源链接',
  access_challenge: '该来源需要验证或脚本执行，暂不支持自动识别，请手动填写并附来源链接',
  rate_limited: '操作过于频繁，请稍后再试',
  fetch_failed: '该来源无法访问（网络错误或上游异常），请手动填写并附来源链接',
  invalid_redirect: '该来源无法自动读取（重定向地址无效），请手动填写并附来源链接',
  timeout: '该来源响应超时，无法自动读取，请手动填写并附来源链接',
  parse_failed: '该来源暂不支持自动识别，请手动填写并附来源链接',
}

export class UrlImportError extends Error {
  constructor(code, message, { status = 422, retryAfterSeconds } = {}) {
    super(message)
    this.name = 'UrlImportError'
    this.code = code
    this.status = status
    // 仅用于让 server.mjs 的全局错误处理决定是否对外暴露 code / retryAfterSeconds。
    this.exposeCode = true
    if (retryAfterSeconds !== undefined) this.retryAfterSeconds = retryAfterSeconds
  }
}

function invalidUrlError() {
  return new UrlImportError('invalid_url', IMPORT_MESSAGES.invalid_url, { status: 422 })
}
function timeoutError() {
  return new UrlImportError('timeout', IMPORT_MESSAGES.timeout, { status: 504 })
}

// ---------------------------------------------------------------------------
// URL 格式校验与归一化
// ---------------------------------------------------------------------------

// 只允许 http/https、无用户名密码、端口仅 80/443（或省略）、总长 ≤500；
// 归一化时去掉 fragment（缓存键与响应 sourceUrl 均使用归一化后的 URL）。
export function normalizeImportUrl(raw) {
  if (typeof raw !== 'string') throw invalidUrlError()
  const text = raw.trim()
  if (!text || text.length > IMPORT_LIMITS.urlMaxLength) throw invalidUrlError()
  if (!/^https?:\/\//i.test(text)) throw invalidUrlError()
  // WHATWG URL 会把 http:///host 宽松解析为 http://host/，这里显式拒绝缺少 authority 的写法。
  if (/^https?:\/\/[\/?#]/i.test(text)) throw invalidUrlError()
  let url
  try {
    url = new URL(text)
  } catch {
    throw invalidUrlError()
  }
  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    !url.hostname || url.username || url.password
  ) throw invalidUrlError()
  if (url.port && url.port !== '80' && url.port !== '443') throw invalidUrlError()
  url.hash = ''
  if (url.toString().length > IMPORT_LIMITS.urlMaxLength) throw invalidUrlError()
  return url
}

// ---------------------------------------------------------------------------
// SSRF：IP 地址分类（私网 / 环回 / 链路本地 / 保留 / 组播 / IPv4 映射 IPv6）
// ---------------------------------------------------------------------------

const BLOCKED_IPV4_RANGES = [
  ['0.0.0.0', 8], // 本网络
  ['10.0.0.0', 8], // 私网
  ['100.64.0.0', 10], // 运营商级 NAT
  ['127.0.0.0', 8], // 环回
  ['169.254.0.0', 16], // 链路本地
  ['172.16.0.0', 12], // 私网
  ['192.0.0.0', 24], // IETF 协议保留
  ['192.0.2.0', 24], // 文档保留
  ['192.88.99.0', 24], // 6to4 中继任播
  ['192.168.0.0', 16], // 私网
  ['198.18.0.0', 15], // 基准测试
  ['198.51.100.0', 24], // 文档保留
  ['203.0.113.0', 24], // 文档保留
  ['224.0.0.0', 4], // 组播
  ['240.0.0.0', 4], // 保留 + 广播
].map(([base, bits]) => {
  const value = base.split('.').reduce((acc, part) => ((acc << 8) | Number(part)) >>> 0, 0)
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0
  return { base: value & mask, mask }
})

export function isBlockedIpv4(address) {
  const parts = String(address).split('.')
  if (parts.length !== 4) return true
  const octets = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : NaN))
  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true
  const value = ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0
  return BLOCKED_IPV4_RANGES.some(({ base, mask }) => (value & mask) === base)
}

function ipv6Hextets(input) {
  let text = String(input).toLowerCase()
  if (text.startsWith('[') && text.endsWith(']')) text = text.slice(1, -1)
  const zone = text.indexOf('%')
  if (zone >= 0) text = text.slice(0, zone)
  let embedded = null
  if (text.includes('.')) {
    const idx = text.lastIndexOf(':')
    if (idx < 0) return null
    const v4 = text.slice(idx + 1)
    const parts = v4.split('.')
    if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return null
    const n = parts.map(Number)
    embedded = [(n[0] << 8) | n[1], (n[2] << 8) | n[3]]
    text = text.slice(0, idx + 1) + '0:0'
  }
  const parsePart = (part) => {
    if (part === '') return []
    return part.split(':').map((hex) => (/^[0-9a-f]{1,4}$/.test(hex) ? parseInt(hex, 16) : NaN))
  }
  const halves = text.split('::')
  if (halves.length > 2) return null
  let groups
  if (halves.length === 2) {
    const left = parsePart(halves[0])
    const right = parsePart(halves[1])
    if ([...left, ...right].some(Number.isNaN)) return null
    const fill = 8 - left.length - right.length
    if (fill < 0) return null
    groups = [...left, ...Array(fill).fill(0), ...right]
  } else {
    groups = parsePart(halves[0])
    if (groups.length !== 8 || groups.some(Number.isNaN)) return null
  }
  if (groups.length !== 8) return null
  if (embedded) {
    groups[6] = embedded[0]
    groups[7] = embedded[1]
  }
  return groups
}

export function isBlockedIpv6(address) {
  const groups = ipv6Hextets(address)
  if (!groups) return true
  // ::ffff:a.b.c.d（IPv4 映射）与 ::ffff:0:a.b.c.d（IPv4 转换）按 IPv4 规则判断
  if (groups[0] === 0 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0 &&
      ((groups[4] === 0xffff && groups[5] === 0) || (groups[4] === 0 && groups[5] === 0xffff))) {
    return isBlockedIpv4(`${groups[6] >> 8}.${groups[6] & 255}.${groups[7] >> 8}.${groups[7] & 255}`)
  }
  // ::/96：未指定地址、环回 ::1、IPv4 兼容地址等
  if (groups.slice(0, 6).every((part) => part === 0)) return true
  // 2002::/16 6to4：按内嵌 IPv4 判断
  if (groups[0] === 0x2002) {
    return isBlockedIpv4(`${groups[1] >> 8}.${groups[1] & 255}.${groups[2] >> 8}.${groups[2] & 255}`)
  }
  // fc00::/7 唯一本地
  if ((groups[0] & 0xfe00) === 0xfc00) return true
  // fe80::/10 链路本地
  if ((groups[0] & 0xffc0) === 0xfe80) return true
  // fec0::/10 已废弃的 site-local，遗留内网可能仍在使用
  if ((groups[0] & 0xffc0) === 0xfec0) return true
  // 100::/64 discard-only
  if (groups[0] === 0x0100 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0) return true
  // ff00::/8 组播
  if ((groups[0] & 0xff00) === 0xff00) return true
  // 2001:db8::/32 文档保留
  if (groups[0] === 0x2001 && groups[1] === 0x0db8) return true
  // 2001:10::/28 与 2001:20::/28（ORCHID / ORCHIDv2 保留段）
  if (groups[0] === 0x2001 && ((groups[1] & 0xfff0) === 0x0010 || (groups[1] & 0xfff0) === 0x0020)) return true
  // 64:ff9b::/96 NAT64：按内嵌 IPv4 判断
  if (groups[0] === 0x0064 && groups[1] === 0xff9b && groups[2] === 0 && groups[3] === 0 && groups[4] === 0 && groups[5] === 0) {
    return isBlockedIpv4(`${groups[6] >> 8}.${groups[6] & 255}.${groups[7] >> 8}.${groups[7] & 255}`)
  }
  // 64:ff9b:1::/48 本地 NAT64
  if (groups[0] === 0x0064 && groups[1] === 0xff9b && groups[2] === 0x0001) return true
  return false
}

export function isBlockedAddress(address) {
  let value = String(address ?? '').trim()
  if (value.startsWith('[') && value.endsWith(']')) value = value.slice(1, -1)
  const bare = value.split('%')[0]
  const family = isIP(bare)
  if (family === 4) return isBlockedIpv4(bare)
  if (family === 6) return isBlockedIpv6(bare)
  return true // 无法解析的地址一律按不安全处理
}

// ---------------------------------------------------------------------------
// robots.txt（RFC 9309 风格：按 User-agent 组、最长前缀匹配、Allow 平局优先）
// ---------------------------------------------------------------------------

export function parseRobotsGroups(text) {
  const groups = []
  let current = null
  let lastWasAgent = false
  for (const rawLine of String(text ?? '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim()
    if (!line) {
      current = null
      lastWasAgent = false
      continue
    }
    const match = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line)
    if (!match) continue
    const directive = match[1].toLowerCase()
    const value = match[2].trim()
    if (directive === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] }
        groups.push(current)
      }
      if (value) current.agents.push(value.toLowerCase())
      lastWasAgent = true
    } else {
      lastWasAgent = false
      if (!current) continue
      if (directive === 'allow' || directive === 'disallow') {
        current.rules.push({ allow: directive === 'allow', pattern: value })
      }
    }
  }
  return groups
}

const ROBOTS_MAX_PATTERN_LENGTH = 512
const ROBOTS_MAX_WILDCARDS = 16

// 把 robots 模式拆成按 * 分隔的字面段；合并连续 * 并限制长度与通配符数量。
// 超过上限的模式返回 null，由调用方按保守拒绝（fail closed）处理。
function parseRobotsPattern(pattern) {
  if (pattern.length > ROBOTS_MAX_PATTERN_LENGTH) return null
  const anchoredEnd = pattern.endsWith('$')
  const body = pattern.slice(0, anchoredEnd ? -1 : undefined).replace(/\*+/g, '*')
  let wildcards = 0
  for (const ch of body) {
    if (ch === '*') wildcards += 1
  }
  if (wildcards > ROBOTS_MAX_WILDCARDS) return null
  return { anchoredEnd, parts: body.split('*') }
}

// 线性通配匹配（不使用回溯正则）：各字面段必须按顺序出现；
// 模式不以 * 开头时首段锚定路径起点，以 $ 结尾时末段锚定路径终点，否则按前缀匹配。
function robotsPatternMatches({ anchoredEnd, parts }, path) {
  let pos = 0
  let index = 0
  if (parts[0] !== '') {
    if (!path.startsWith(parts[0])) return false
    pos = parts[0].length
    index = 1
  } else {
    index = 1
  }
  const lastIndex = parts.length - 1
  for (; index < lastIndex; index += 1) {
    const part = parts[index]
    if (!part) continue
    const found = path.indexOf(part, pos)
    if (found < 0) return false
    pos = found + part.length
  }
  if (lastIndex === 0) return anchoredEnd ? path.length === pos : true
  const last = parts[lastIndex]
  if (anchoredEnd) {
    if (!path.endsWith(last)) return false
    return path.length - last.length >= pos
  }
  if (!last) return true
  return path.indexOf(last, pos) >= 0
}

// 选择适用的 User-agent 组：优先更具体的产品标识（RacePro-ResultImport 胜过 RacePro），
// 没有匹配的具体组时退回 `*` 组；同组内最长模式匹配优先，平局 Allow 优先。
export function isPathAllowedByRobots(robotsText, path, { userAgent = IMPORT_UA } = {}) {
  return isPathAllowedByGroups(parseRobotsGroups(robotsText), path, userAgent)
}

function isPathAllowedByGroups(groups, path, userAgent = IMPORT_UA) {
  const fullUa = String(userAgent).toLowerCase()
  const product = 'racepro-resultimport'
  let bestTokenLength = 0
  let chosen = []
  for (const group of groups) {
    let tokenLength = 0
    for (const agent of group.agents) {
      if (agent === '*') continue
      if (product.startsWith(agent) || fullUa.startsWith(agent)) tokenLength = Math.max(tokenLength, agent.length)
    }
    if (tokenLength > bestTokenLength) {
      bestTokenLength = tokenLength
      chosen = [group]
    } else if (tokenLength > 0 && tokenLength === bestTokenLength) {
      chosen.push(group)
    }
  }
  if (bestTokenLength === 0) chosen = groups.filter((group) => group.agents.includes('*'))
  const rules = chosen.flatMap((group) => group.rules)
  const requestPath = path || '/'
  let matched = null
  for (const rule of rules) {
    if (!rule.pattern) continue // 空 Disallow 视为不限制；空 Allow 无实际路径
    const parsed = parseRobotsPattern(rule.pattern)
    if (!parsed) {
      // 规则超过长度/通配符上限时无法安全评估，保守按禁止访问处理（fail closed）。
      return false
    }
    if (!robotsPatternMatches(parsed, requestPath)) continue
    const length = rule.pattern.length
    if (!matched || length > matched.length || (length === matched.length && rule.allow && !matched.allow)) {
      matched = { length, allow: rule.allow }
    }
  }
  return matched ? matched.allow : true
}

// ---------------------------------------------------------------------------
// HTML 解析（纯函数，不联网、不返回姓名/证件号/手机号/号码布列表）
// ---------------------------------------------------------------------------

export const CANDIDATE_LABELS = {
  raceName: '赛事名称',
  eventDate: '比赛日期',
  groupName: '组别',
  bibNo: '参赛号码',
  gunTime: '枪声成绩',
  netTime: '净成绩',
  rankOverall: '总名次',
  rankGender: '性别名次',
  rankGroup: '组别名次',
  rankOverallNet: '总净名次',
  rankGenderNet: '性别净名次',
  totalOverall: '总人数',
  totalGender: '性别人数',
  totalGroup: '组别人数',
}
const CANDIDATE_ORDER = Object.keys(CANDIDATE_LABELS)

const TIME_PATTERN = /(?<!\d)(\d{1,2}):([0-5]\d):([0-5]\d)(?!\d)/
const TIME_SOURCE = '(?<!\\d)(\\d{1,2}):([0-5]\\d):([0-5]\\d)(?!\\d)'

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·',
  mdash: '—', ndash: '–', hellip: '…', copy: '©', reg: '®', times: '×',
  ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', colon: ':', tab: ' ',
}

function collapse(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim()
}

function normalizePunctuation(text) {
  return String(text ?? '').replace(/[：]/g, ':').replace(/\u00a0/g, ' ')
}

function decodeEntities(text) {
  return String(text ?? '').replace(/&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]+);/g, (match, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
      if (Number.isInteger(code) && code > 0 && code <= 0x10ffff) {
        try { return String.fromCodePoint(code) } catch { return match }
      }
      return match
    }
    const named = NAMED_ENTITIES[body.toLowerCase()]
    return named !== undefined ? named : match
  })
}

// 线性去除完整标签：等价于 /<[^>]*>/g 的替换，但在大量未闭合的 `<` 上不会二次回扫。
function removeTags(text) {
  const source = String(text ?? '')
  let out = ''
  let pos = 0
  let lt = source.indexOf('<', pos)
  while (lt >= 0) {
    const gt = source.indexOf('>', lt + 1)
    if (gt < 0) break
    out += source.slice(pos, lt) + ' '
    pos = gt + 1
    lt = source.indexOf('<', pos)
  }
  return out + source.slice(pos)
}

// 候选文本净化：去掉控制字符与残留尖括号/标签（实体解码后可能出现 <script> 之类文本）。
function sanitizeText(text) {
  return collapse(
    removeTags(String(text ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' '))
      .replace(/[<>]/g, ' '),
  )
}

function stripTags(html) {
  return sanitizeText(decodeEntities(removeTags(html)))
}

function isTagNameBoundary(ch) {
  return ch === undefined || !/[a-z0-9_]/.test(ch)
}

// 线性扫描：查找下一个 <tag ...> 开始标签（不区分大小写，tag 为小写名称）。
// 返回 { start, tagEnd, contentStart }；没有完整开始标签时返回 null。
function findOpeningTag(lower, tag, from) {
  const needle = '<' + tag
  let index = lower.indexOf(needle, from)
  while (index >= 0) {
    if (isTagNameBoundary(lower[index + needle.length])) {
      const tagEnd = lower.indexOf('>', index + needle.length)
      if (tagEnd < 0) return null
      return { start: index, tagEnd, contentStart: tagEnd + 1 }
    }
    index = lower.indexOf(needle, index + needle.length)
  }
  return null
}

// 查找 from 之后第一个 </tag\s*> 结束标签。
function findClosingTag(lower, tag, from) {
  const needle = '</' + tag
  let index = lower.indexOf(needle, from)
  while (index >= 0) {
    let cursor = index + needle.length
    if (!isTagNameBoundary(lower[cursor])) {
      index = lower.indexOf(needle, cursor)
      continue
    }
    while (cursor < lower.length && /\s/.test(lower[cursor])) cursor += 1
    if (lower[cursor] === '>') return { start: index, end: cursor + 1 }
    index = lower.indexOf(needle, cursor)
  }
  return null
}

function collectClosingTags(lower, tag) {
  const positions = []
  const needle = '</' + tag
  let index = lower.indexOf(needle)
  while (index >= 0) {
    let cursor = index + needle.length
    if (!isTagNameBoundary(lower[cursor])) {
      index = lower.indexOf(needle, cursor)
      continue
    }
    while (cursor < lower.length && /\s/.test(lower[cursor])) cursor += 1
    if (lower[cursor] === '>') positions.push({ start: index, end: cursor + 1 })
    index = lower.indexOf(needle, cursor)
  }
  return positions
}

function firstClosingAtOrAfter(positions, from) {
  let low = 0
  let high = positions.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (positions[mid].start >= from) high = mid
    else low = mid + 1
  }
  return low < positions.length ? positions[low] : null
}

const NON_CONTENT_TAG_START = /<(script|style|noscript|template|svg)(?![a-z0-9_])/y

// 线性移除注释与 script/style/noscript/template/svg 块；未闭合的块按延伸到末尾处理。
function stripNonContent(html) {
  const source = String(html ?? '')
  if (!source.includes('<')) return source
  const lower = source.toLowerCase()
  let out = ''
  let copyFrom = 0
  let cursor = 0
  while (cursor < source.length) {
    const lt = source.indexOf('<', cursor)
    if (lt < 0) break
    if (lower.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4)
      out += source.slice(copyFrom, lt) + ' '
      copyFrom = end < 0 ? source.length : end + 3
      cursor = copyFrom
      continue
    }
    NON_CONTENT_TAG_START.lastIndex = lt
    const match = NON_CONTENT_TAG_START.exec(lower)
    if (!match) {
      cursor = lt + 1
      continue
    }
    const tag = match[1]
    const tagEnd = lower.indexOf('>', lt + 1)
    if (tagEnd < 0) {
      // 后面已没有任何 `>`，不可能再出现完整标签，剩余内容原样保留（保持线性）。
      break
    }
    const close = findClosingTag(lower, tag, tagEnd + 1)
    out += source.slice(copyFrom, lt) + ' '
    copyFrom = close ? close.end : source.length
    cursor = copyFrom
  }
  return out + source.slice(copyFrom)
}

function stripTables(html) {
  const source = String(html ?? '')
  if (!source.includes('<')) return source
  const lower = source.toLowerCase()
  const closes = collectClosingTags(lower, 'table')
  let out = ''
  let copyFrom = 0
  let cursor = 0
  for (;;) {
    const open = findOpeningTag(lower, 'table', cursor)
    if (!open) break
    const close = firstClosingAtOrAfter(closes, open.contentStart)
    if (!close) {
      // 未闭合的 <table> 原样保留（与旧实现一致），只前进到开始标签之后避免回扫。
      cursor = open.contentStart
      continue
    }
    out += source.slice(copyFrom, open.start) + ' '
    copyFrom = close.end
    cursor = close.end
  }
  return out + source.slice(copyFrom)
}

// 保留块级/单元格边界的纯文本：单元格以 \t 分隔、行/块以 \n 分隔，便于按「标签→值」提取。
function htmlToText(html) {
  const withBoundaries = stripNonContent(String(html ?? ''))
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\/\s*(?:td|th)\s*>/gi, '\t')
    .replace(/<\/\s*(?:tr|p|div|li|ul|ol|dl|dt|dd|h[1-6]|table|section|article|header|footer|form|tbody|thead|tfoot)\s*>/gi, '\n')
  const text = decodeEntities(removeTags(withBoundaries))
  return text
    .split(/\r?\n/)
    .map((line) => normalizePunctuation(line).replace(/[ \u00a0]+/g, ' ').replace(/\t+/g, '\t').trim())
    .filter(Boolean)
    .join('\n')
}

function visibleText(html) {
  return htmlToText(html).replace(/\s+/g, ' ').trim()
}

// JS 挑战 / 空壳页判定（只在明显是壳时拦截，避免误伤正常静态成绩页）：
// 1) 原始 HTML <1KB 且出现 challenge/captcha/verify/enable JavaScript 等特征；
// 2) 可见正文 <500 字符且出现明确的挑战/验证特征；
// 3) 可见正文 <16 字符且含 <script>/<noscript>/meta refresh 或验证特征（无正文文本的空壳页）。
const CHALLENGE_STRONG = /captcha|challenge|cf-chl|__cf_chl|just a moment|verify you are human|human verification|enable javascript|javascript is required|请开启\s*javascript|请开启脚本|人机验证|安全验证|滑块验证|访问验证|验证码/i
const CHALLENGE_WEAK = /\bverify\b/i
// 弱特征 verify 仅在正文极短（<16 字符）或与这些词共现时才视为挑战页，避免误伤普通英文成绩页。
const CHALLENGE_WEAK_CONTEXT = /human|browser|javascript|captcha|robot|cloudflare|challenge/i

export function isChallengeShell(html, byteLength = Buffer.byteLength(String(html ?? ''))) {
  const raw = String(html ?? '')
  const lower = raw.toLowerCase()
  const text = visibleText(raw)
  const strong = CHALLENGE_STRONG.test(lower)
  const weakRaw = CHALLENGE_WEAK.test(lower)
  const weak = weakRaw && CHALLENGE_WEAK_CONTEXT.test(lower)
  if (byteLength < 1024 && (strong || weak)) return true
  if (text.length < 500 && strong) return true
  if (text.length < 16 && (
    /<script\b/i.test(raw) || /<noscript\b/i.test(raw) ||
    /http-equiv\s*=\s*["']?refresh/i.test(raw) || strong || weakRaw
  )) return true
  return false
}

function extractTag(html, tag) {
  const source = String(html ?? '')
  const lower = source.toLowerCase()
  const open = findOpeningTag(lower, tag.toLowerCase(), 0)
  if (!open) return ''
  const close = findClosingTag(lower, tag.toLowerCase(), open.contentStart)
  return close ? source.slice(open.contentStart, close.start) : ''
}

function extractMeta(html, property) {
  const source = String(html ?? '')
  const lower = source.toLowerCase()
  const target = property.toLowerCase()
  let cursor = 0
  for (;;) {
    const open = findOpeningTag(lower, 'meta', cursor)
    if (!open) break
    const tag = source.slice(open.start, open.tagEnd + 1)
    cursor = open.contentStart
    const key = /\b(?:property|name)\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1]?.toLowerCase()
    if (key !== target) continue
    const content = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag)
    const value = content ? (content[1] ?? content[2] ?? content[3] ?? '') : ''
    if (value) return stripTags(value)
  }
  return ''
}

function validDateParts(year, month, day) {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function collectDates(text) {
  const found = []
  const patterns = [
    /(?<!\d)(\d{4})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})(?!\d)/g,
    /(?<!\d)(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?/g,
  ]
  for (const pattern of patterns) {
    let match
    while ((match = pattern.exec(text))) {
      const value = validDateParts(Number(match[1]), Number(match[2]), Number(match[3]))
      if (value) found.push({ value, index: match.index, length: match[0].length })
    }
  }
  found.sort((a, b) => a.index - b.index)
  return found
}

function extractDateFromText(text) {
  const dates = collectDates(String(text ?? ''))
  return dates.length ? dates[0].value : null
}

function validateCandidate(field, value) {
  try {
    if (field === 'raceName') return buildResultInput({ raceName: value }).raceName
    const result = buildResultInput({ raceName: '候选校验占位', [field]: value })
    const normalized = result[field]
    if (normalized === null || normalized === undefined || normalized === '') return undefined
    return normalized
  } catch {
    return undefined
  }
}

function scoreRaceSegment(segment) {
  let score = 0
  if (/马拉松|越野|长跑|跑步|半程|全程|超马|race|marathon|trail|ultra|running/i.test(segment)) score += 10
  if (/^(?:成绩查询|成绩公布|成绩|赛事成绩|比赛成绩|查询|结果|results?|官网|赛事官网)$/i.test(segment)) score -= 10
  if (segment.length >= 4) score += 2
  return score
}

const RACE_QUERY_SUFFIX = '(?:个人成绩|成绩查询|成绩公布|成绩排名|成绩表|成绩单|成绩名单|成绩列表|赛事成绩|比赛成绩|成绩|查询|结果查询|比赛结果|赛事结果|results?\\s*list|results?)'

function cleanRaceName(value) {
  let text = normalizePunctuation(sanitizeText(value))
  if (!text) return ''
  const segments = text
    .split(/\s*(?:\||｜|–|—| - |_|·|::)\s*/)
    .map((segment) => segment.trim())
    .filter(Boolean)
  if (segments.length > 1) {
    const scored = segments.map((segment, index) => ({ segment, index, score: scoreRaceSegment(segment) }))
    scored.sort((a, b) => b.score - a.score || a.index - b.index)
    text = scored[0].segment
  }
  const trailingSuffix = new RegExp(`\\s*(?:[-—–|｜·]\\s*)?${RACE_QUERY_SUFFIX}\\s*$`, 'i')
  text = text
    .replace(/^[【\[(（]\s*(?:成绩查询|成绩公布|赛事成绩|比赛成绩|成绩|查询|results?)\s*[】\])）]\s*/i, '')
    .replace(/\s*[（(]\s*(?:成绩查询|成绩公布|成绩|results?)\s*[）)]\s*$/i, '')
    .replace(trailingSuffix, '')
    .replace(trailingSuffix, '')
    .replace(/^[\s\-—–|｜·:,，]+|[\s\-—–|｜·:,，]+$/g, '')
    .trim()
  return text
}

const OTHER_LABEL_ALT = [
  '参赛号码', '参赛号', '号码布号码', '号码布', '号码', 'bib',
  '枪声成绩', '枪声时间', '枪声', '枪响成绩',
  '净成绩', '净计时成绩', '净计时', '芯片成绩', '完赛时间', '完赛成绩', '用时',
  '总名次', '总排名', '全部名次', '全部排名', '性别名次', '性别排名', '组别名次', '组别排名',
  '名次', '排名', '性别', '赛事名称', '比赛名称', '比赛日期', '赛事日期', '日期',
  '姓名', '手机', '证件', '身份证', '手机号', '联系电话', '电子邮箱', '邮箱',
].join('|')

function cleanGroupValue(raw) {
  let value = normalizePunctuation(sanitizeText(raw))
  if (!value) return ''
  const stop = new RegExp(`(?:${OTHER_LABEL_ALT})`, 'i')
  value = value.split(stop)[0]
  value = value
    .replace(/^[\s:：\-—=]+/, '')
    .replace(/[。.,，;；:：]+$/, '')
    .trim()
  if (!value || value.length > 50) return ''
  if (/^(?:全部|所有|不限|请选择|选择|group|category|all|any|无|—|-|--)$/i.test(value)) return ''
  // 导航/筛选提示语（如「请选择组别查询成绩」「项目介绍」）不是组别。
  if (/查询|选择|介绍|规程|公告|首页|登录|注册|导航|搜索|筛选|更多|详情|返回|须知|指南/.test(value)) return ''
  if (/^请(?:选择|输入|填写|先)/.test(value)) return ''
  if (/^\d+$/.test(value)) return ''
  if (/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(value)) return ''
  // 多个候选值并列（如「全马 半马 10K」「男子/女子」「A、B」）时无法确定主体，宁可少给。
  if ((value.match(/\s/g) || []).length >= 2 || /[、/]/.test(value)) return ''
  return value
}

function kvField(rawLabel) {
  const label = normalizePunctuation(collapse(rawLabel))
    .replace(/^[\s:：=]+|[\s:：=]+$/g, '')
    .toLowerCase()
  if (!label) return null
  if (/^(?:赛事名称|比赛名称|赛事|比赛|race\s*name|event(?:\s*name)?)$/.test(label)) return 'raceName'
  if (/^(?:比赛日期|赛事日期|日期|比赛时间|赛事时间|开赛日期|date)$/.test(label)) return 'eventDate'
  if (/^(?:参赛组别|竞赛组别|组别名称|组别|参赛项目|比赛项目|项目名称|项目|分组|category|group(?:\s*name)?)$/.test(label)) return 'groupName'
  if (/^(?:参赛号码|参赛号|号码布号码|号码布|比赛号码|选手号码|号码|bib(?:\s*(?:number|no\.?|#))?)$/.test(label)) return 'bibNo'
  if (/^(?:枪声成绩|枪声时间|枪声|枪响成绩|发枪成绩|gun\s*time|gun)$/.test(label)) return 'gunTime'
  if (/^(?:净成绩|净计时成绩|净计时|芯片成绩|芯片计时|chip\s*time|net\s*time|净时间|完赛时间|完赛成绩|成绩|finish\s*time)$/.test(label)) return 'netTime'
  if (/^(?:总名次|总排名|全部名次|全部排名|整体名次|总成绩名次|总成绩排名|overall(?:\s*(?:rank|place))?)$/.test(label)) return 'rankOverall'
  if (/^(?:性别名次|性别排名|性别组名次|性别组排名|gender\s*(?:rank|place)|sex\s*(?:rank|place))$/.test(label)) return 'rankGender'
  if (/^(?:组别名次|组别排名|分组名次|分组排名|组内名次|组内排名|小组名次|小组排名|group\s*(?:rank|place))$/.test(label)) return 'rankGroup'
  if (/^(?:总人数|总参赛人数|总完赛人数|参赛总人数|全部人数|总排名人数|total(?:\s*overall)?)$/.test(label)) return 'totalOverall'
  if (/^(?:性别人数|性别总人数|性别参赛人数|性别排名人数)$/.test(label)) return 'totalGender'
  if (/^(?:组别人数|组别总人数|组别参赛人数|组别排名人数|分组人数|小组人数)$/.test(label)) return 'totalGroup'
  return null
}

function headerField(rawLabel) {
  const label = normalizePunctuation(collapse(rawLabel)).toLowerCase()
  if (!label) return null
  if (/姓名|name|证件|身份证|手机|电话|邮箱|email/.test(label) && !/名次|排名|rank|place/.test(label)) return null
  if (/(?:性别|sex|gender).*(?:名次|排名|rank|place)|(?:名次|排名|rank|place).*(?:性别|sex|gender)/.test(label)) return 'rankGender'
  if (/(?:组别|分组|小组|group|category).*(?:名次|排名|rank|place)|(?:名次|排名|rank|place).*(?:组别|分组|小组|group|category)/.test(label)) return 'rankGroup'
  if (/总名次|总排名|整体名次|全部名次|全部排名|总成绩名次|总成绩排名|overall/.test(label)) return 'rankOverall'
  if (/^(?:名次|排名|rank|place)$/.test(label)) return 'rankOverall'
  if (/枪声|gun/.test(label)) return 'gunTime'
  if (/净成绩|净计时|净时间|芯片|chip|net|完赛|成绩/.test(label)) return 'netTime'
  if (/号码布|参赛号|参赛号码|比赛号码|bib|号码/.test(label)) return 'bibNo'
  if (/组别|项目|group|category/.test(label)) return 'groupName'
  if (/^(?:总人数|total)$/.test(label)) return 'totalOverall'
  if (/^(?:性别人数|gender\s*total)$/.test(label)) return 'totalGender'
  if (/^(?:组别人数|group\s*total)$/.test(label)) return 'totalGroup'
  return null
}

function extractFieldValue(field, raw) {
  const text = normalizePunctuation(collapse(raw))
  if (!text) return null
  switch (field) {
    case 'raceName':
      return cleanRaceName(text) || text
    case 'eventDate':
      return extractDateFromText(text)
    case 'gunTime':
    case 'netTime': {
      const match = TIME_PATTERN.exec(text)
      return match ? match[0] : null
    }
    case 'bibNo': {
      const match = /^([A-Za-z0-9][A-Za-z0-9-]{0,19})$/.exec(text)
      return match ? match[1] : null
    }
    case 'rankOverall':
    case 'rankGender':
    case 'rankGroup':
    case 'totalOverall':
    case 'totalGender':
    case 'totalGroup': {
      const match = /^(?:共\s*)?(?:第\s*)?(\d{1,9})(?:\s*[名人])?(?:\s*\/\s*\d{1,9}(?:\s*人)?)?$/.exec(text)
      return match ? match[1] : null
    }
    case 'groupName': {
      const value = cleanGroupValue(text)
      return value || null
    }
    default:
      return text
  }
}

function extractKvPairs(cells) {
  const pairs = []
  let index = 0
  while (index < cells.length) {
    const cell = normalizePunctuation(collapse(cells[index]))
    if (!cell) {
      index += 1
      continue
    }
    const label = cell.replace(/[\s:：]+$/g, '').trim()
    const field = kvField(label)
    if (field && index + 1 < cells.length) {
      const next = collapse(cells[index + 1])
      const nextLabel = next.replace(/[\s:：]+$/g, '').trim()
      if (next && !kvField(nextLabel)) {
        const value = extractFieldValue(field, next)
        if (value !== null && value !== undefined && value !== '') pairs.push({ field, value })
        index += 2
        continue
      }
    }
    const inline = /^([^:：]{1,14})\s*[:：]\s*(.+)$/.exec(cell)
    if (inline) {
      const inlineField = kvField(inline[1].trim())
      if (inlineField) {
        const value = extractFieldValue(inlineField, inline[2])
        if (value !== null && value !== undefined && value !== '') pairs.push({ field: inlineField, value })
      }
    }
    index += 1
  }
  return pairs
}

function extractCells(content) {
  const lower = content.toLowerCase()
  const closes = { d: collectClosingTags(lower, 'td'), h: collectClosingTags(lower, 'th') }
  const exhausted = { d: false, h: false }
  const cells = []
  let cursor = 0
  for (;;) {
    let next = null
    for (const [letter, tag] of [['d', 'td'], ['h', 'th']]) {
      if (exhausted[letter]) continue
      const open = findOpeningTag(lower, tag, cursor)
      if (open && (!next || open.start < next.open.start)) next = { letter, tag, open }
    }
    if (!next) break
    const close = firstClosingAtOrAfter(closes[next.letter], next.open.contentStart)
    if (!close) {
      // 该标签类型在此后没有任何结束标签，跳过剩余同类型开始标签，保持线性。
      exhausted[next.letter] = true
      cursor = next.open.start + 1
      continue
    }
    cells.push({ tag: next.letter, text: stripTags(content.slice(next.open.contentStart, close.start)) })
    cursor = close.end
  }
  return cells
}

function extractTableRows(content) {
  const lower = content.toLowerCase()
  const closes = collectClosingTags(lower, 'tr')
  const rows = []
  let cursor = 0
  for (;;) {
    const open = findOpeningTag(lower, 'tr', cursor)
    if (!open) break
    const close = firstClosingAtOrAfter(closes, open.contentStart)
    if (!close) break
    const cells = extractCells(content.slice(open.contentStart, close.start))
    if (cells.length) rows.push(cells)
    cursor = close.end
  }
  return rows
}

function extractTables(html) {
  const source = String(html ?? '')
  const lower = source.toLowerCase()
  const closes = collectClosingTags(lower, 'table')
  const tables = []
  let cursor = 0
  for (;;) {
    const open = findOpeningTag(lower, 'table', cursor)
    if (!open) break
    const close = firstClosingAtOrAfter(closes, open.contentStart)
    if (!close) break
    const rows = extractTableRows(source.slice(open.contentStart, close.start))
    if (rows.length) tables.push(rows)
    cursor = close.end
  }
  return tables
}

function hasKvConflict(kvRows) {
  if (kvRows.length < 2) return false
  const values = new Map()
  for (const row of kvRows) {
    for (const pair of row.pairs) {
      if (!values.has(pair.field)) values.set(pair.field, new Set())
      values.get(pair.field).add(String(pair.value))
    }
  }
  return [...values.values()].some((set) => set.size > 1)
}

function buildHeaderMap(cells) {
  const map = new Map()
  const used = new Set()
  cells.forEach((cell, index) => {
    const field = headerField(cell)
    if (field && !used.has(field)) {
      map.set(index, field)
      used.add(field)
    }
  })
  return map
}

function analyzeTables(tables) {
  const kvPairs = []
  const singleRows = []
  let resultRowsCount = 0
  for (const rows of tables) {
    const kvRows = []
    const otherRows = []
    for (const row of rows) {
      const cells = row.map((cell) => normalizePunctuation(collapse(cell.text)))
      if (!cells.some(Boolean)) continue
      const pairs = extractKvPairs(cells)
      if (pairs.length) kvRows.push({ cells, pairs })
      else otherRows.push({ row, cells })
    }
    if (kvRows.length && !hasKvConflict(kvRows)) {
      for (const row of kvRows) kvPairs.push(...row.pairs)
      continue
    }
    if (kvRows.length && hasKvConflict(kvRows)) {
      // 多行成绩表每行自带标签：无法确定主体，按多行列表处理。
      resultRowsCount += kvRows.length
    }
    let headerMap = null
    const dataRows = []
    otherRows.forEach(({ row, cells }, rowIndex) => {
      const hasTh = row.some((cell) => cell.tag === 'h')
      const hasTime = cells.some((cell) => TIME_PATTERN.test(cell))
      const candidateMap = buildHeaderMap(cells)
      const looksHeader = !hasTime && (
        hasTh ||
        (rowIndex === 0 && candidateMap.size >= 2)
      )
      if (looksHeader) {
        if (!headerMap && candidateMap.size) headerMap = candidateMap
        return
      }
      dataRows.push({ cells })
    })
    const timeColumns = headerMap
      ? [...headerMap.entries()].filter(([, field]) => field === 'gunTime' || field === 'netTime').map(([index]) => index)
      : []
    const resultRows = dataRows.filter(({ cells }) =>
      cells.some((cell) => TIME_PATTERN.test(cell)) ||
      timeColumns.some((index) => Boolean(cells[index])))
    resultRowsCount += resultRows.length
    if (resultRows.length === 1) singleRows.push({ headerMap, cells: resultRows[0].cells })
  }
  const singleRow = resultRowsCount === 1 && singleRows.length === 1 ? singleRows[0] : null
  return { kvPairs, singleRow, resultRowsCount, multiRow: resultRowsCount > 1 }
}

function cleanBibNo(value) {
  const match = /^([A-Za-z0-9][A-Za-z0-9-]{0,19})$/.exec(value)
  return match && /\d/.test(match[1]) ? match[1] : null
}

function pushValidValue(target, field, raw) {
  if (raw === null || raw === undefined || raw === '') return
  if (!target.has(field)) target.set(field, new Set())
  target.get(field).add(String(raw))
}

function extractFreeText(tokens, flat, { allowPerson }) {
  const pairs = extractKvPairs(tokens)
  const free = new Map() // field -> Set(raw values)
  const kv = new Map() // field -> Set(raw values)
  for (const pair of pairs) {
    if (!allowPerson && !['raceName', 'eventDate', 'groupName'].includes(pair.field)) continue
    pushValidValue(kv, pair.field, pair.value)
  }
  if (allowPerson) {
    // 枪声成绩：标签邻近 H:MM:SS
    const gunRegex = new RegExp(
      `(?:枪声成绩|枪声时间|枪声|枪响成绩|发枪成绩|\\bgun\\s*time\\b|\\bgun\\b)\\s*(?:为|是)?\\s*[:=]?\\s*[(（]?\\s*${TIME_SOURCE}`,
      'gi',
    )
    let match
    while ((match = gunRegex.exec(flat))) pushValidValue(free, 'gunTime', match[0].match(TIME_PATTERN)?.[0])

    // 净成绩：标签邻近 H:MM:SS（含通用「成绩」标签，排除枪声/净成绩等已匹配前缀）
    const netRegex = new RegExp(
      `(?:净成绩|净计时成绩|净计时|芯片成绩|芯片计时|\\bchip\\s*time\\b|\\bnet\\s*time\\b|净时间|完赛时间|完赛成绩|用时|\\bfinish\\s*time\\b|(?<!枪声)(?<!枪)(?<!净)(?<!芯片)(?<!完赛)(?<!计时)成绩)\\s*(?:为|是)?\\s*[:=]?\\s*[(（]?\\s*${TIME_SOURCE}`,
      'gi',
    )
    while ((match = netRegex.exec(flat))) pushValidValue(free, 'netTime', match[0].match(TIME_PATTERN)?.[0])

    // 号码布：只在标签明确时提取（要求含数字，避免抓取姓名/文字）
    const bibRegex = /(?:号码布号码|号码布|参赛号码|参赛号|比赛号码|选手号码|(?<!手机)(?<!证件)(?<!身份证)(?<!电话)(?<!联系)号码|\bbib\s*(?:number|no\.?|#)?)\s*(?:为|是)?\s*[:=]?\s*([A-Za-z0-9][A-Za-z0-9-]{0,19})/gi
    while ((match = bibRegex.exec(flat))) {
      const value = cleanBibNo(match[1])
      if (!value) continue
      // 列表或连续编号（如「号码布 A001 A002」「A001、A002」）无法确定主体，不猜。
      const after = flat.slice(match.index + match[0].length)
      if (/^[A-Za-z0-9-]/.test(after) || /^\s*(?:[,，、/]\s*|[ \t]+)[A-Za-z0-9]/.test(after)) continue
      pushValidValue(free, 'bibNo', value)
    }

    // 名次：显式标签 + 通用「名次/排名」按上下文归类
    const rankPatterns = [
      ['rankOverall', '(?:总名次|总排名|全部名次|全部排名|整体名次|总成绩名次|总成绩排名|overall\\s*(?:rank|place)?)'],
      ['rankGender', '(?:性别名次|性别排名|性别组名次|性别组排名|(?:gender|sex)\\s*(?:rank|place))'],
      ['rankGroup', '(?:组别名次|组别排名|分组名次|分组排名|组内名次|组内排名|小组名次|小组排名|group\\s*(?:rank|place))'],
    ]
    for (const [field, label] of rankPatterns) {
      const regex = new RegExp(`(?:${label})\\s*(?:为|是)?\\s*[:=]?\\s*(?:第\\s*)?(\\d{1,9})`, 'gi')
      while ((match = regex.exec(flat))) {
        if (Number(match[1]) > 0) pushValidValue(free, field, match[1])
      }
    }
    const genericRank = /(名次|排名|(?<![a-z])rank(?![a-z]))\s*(?:为|是)?\s*[:=]?\s*(?:第\s*)?(\d{1,9})/gi
    while ((match = genericRank.exec(flat))) {
      const raw = match[2]
      if (!(Number(raw) > 0)) continue
      const before = flat.slice(Math.max(0, match.index - 10), match.index)
      if (/性别|gender|sex/i.test(before)) pushValidValue(free, 'rankGender', raw)
      else if (/组别|分组|小组|group|category/i.test(before)) pushValidValue(free, 'rankGroup', raw)
      else pushValidValue(free, 'rankOverall', raw)
    }

    // 人数（可选）
    const totalPatterns = [
      ['totalOverall', /(?:总人数|总参赛人数|总完赛人数|参赛总人数|全部人数|总排名人数|参赛人数)\s*(?:为|是)?\s*[:=]?\s*(?:共\s*)?(\d{1,9})/gi],
      ['totalOverall', /共\s*(\d{1,9})\s*人(?:参赛|参加|完赛|报名)/g],
      ['totalGender', /(?:性别人数|性别总人数|性别参赛人数|性别排名人数)\s*(?:为|是)?\s*[:=]?\s*(\d{1,9})/gi],
      ['totalGroup', /(?:组别人数|组别总人数|组别参赛人数|组别排名人数|分组人数|小组人数)\s*(?:为|是)?\s*[:=]?\s*(\d{1,9})/gi],
    ]
    for (const [field, regex] of totalPatterns) {
      while ((match = regex.exec(flat))) {
        if (Number(match[1]) > 0) pushValidValue(free, field, match[1])
      }
    }
  }

  // 组别（正文标签邻近；多行列表页也允许，用于取页面级组别）。
  // 标签需位于行首/分隔符之后，且必须后跟冒号/等号/为/是或空白，避免把「请选择组别查询成绩」等提示语当成组别；
  // 捕获值再经 cleanGroupValue 过滤导航/UI 词。
  const groupRegex = new RegExp(
    `(?:^|(?<=[\\s\\t\\n|｜,，;；。:：=]))(?:参赛组别|竞赛组别|组别名称|组别|参赛项目|比赛项目|项目名称|项目|\\bcategory\\b|\\bgroup\\b)(?:\\s*[:：=]\\s*|\\s*(?:为|是)\\s*|\\s+)([^\\t\\n|,，;；。<>]{1,40})`,
    'gi',
  )
  let groupMatch
  while ((groupMatch = groupRegex.exec(flat))) {
    const value = cleanGroupValue(groupMatch[1])
    if (value) pushValidValue(free, 'groupName', value)
  }
  // 去掉单值集合之外的噪音：日期正文/组别等由 kv 值优先
  return { kv, free }
}

function mergeCandidates(collected) {
  const final = new Map()
  for (const field of CANDIDATE_ORDER) {
    const entries = collected.get(field)
    if (!entries || !entries.length) continue
    const bestSource = Math.max(...entries.map((entry) => entry.source))
    const top = entries.filter((entry) => entry.source === bestSource)
    const normalized = new Map()
    for (const entry of top) {
      const value = validateCandidate(field, entry.value)
      if (value === undefined || value === null || value === '') continue
      normalized.set(String(value), value)
    }
    if (normalized.size === 1) final.set(field, [...normalized.values()][0])
  }
  return final
}

export function parseResultHtml(html, { url } = {}) {
  const raw = String(html ?? '')
  if (!raw.trim()) return []
  // JS 挑战/空壳页没有可解析的静态成绩内容，按无候选处理（导入入口会给出 access_blocked）。
  if (isChallengeShell(raw, Buffer.byteLength(raw))) return []
  const content = stripNonContent(raw)
  const title = stripTags(extractTag(content, 'title'))
  const ogTitle = extractMeta(content, 'og:title')
  const h1 = stripTags(extractTag(content, 'h1'))

  const tables = extractTables(content)
  const { kvPairs, singleRow, multiRow } = analyzeTables(tables)

  const freeTextHtml = stripTables(content)
  const freeTextRaw = htmlToText(freeTextHtml)
  const tokens = []
  for (const line of freeTextRaw.split('\n')) {
    for (const cell of line.split('\t')) {
      const token = normalizePunctuation(cell).trim()
      if (token) tokens.push(token)
    }
  }
  const flat = tokens.join(' ')

  // 页面级字段（赛事名称/日期/组别）不算个人成绩主体；只有枪声/净成绩/号码/名次/人数等个人字段才说明是个人成绩页。
  const NON_PERSONAL_FIELDS = new Set(['raceName', 'eventDate', 'groupName'])
  const subjectFromKv = kvPairs.some((pair) => pair.field && !NON_PERSONAL_FIELDS.has(pair.field))
  const subjectFromSingle = Boolean(singleRow)
  const listPage = multiRow && !subjectFromKv && !subjectFromSingle
  const allowPerson = !listPage

  // collected: field -> [{ value, source(3 kv / 2 singleRow / 1 freeText) }]
  const collected = new Map()
  const add = (field, value, source) => {
    if (!CANDIDATE_LABELS[field]) return
    if (value === undefined || value === null || value === '') return
    if (!collected.has(field)) collected.set(field, [])
    collected.get(field).push({ value, source })
  }

  // 表格：kv 汇总（source 3）与单行主体（source 2）
  for (const pair of kvPairs) {
    if (pair.field === 'raceName' || pair.field === 'eventDate') continue
    add(pair.field, pair.value, 3)
  }
  if (singleRow) {
    if (singleRow.headerMap && singleRow.headerMap.size) {
      for (const [index, field] of singleRow.headerMap.entries()) {
        const cell = singleRow.cells[index]
        if (!cell) continue
        const value = extractFieldValue(field, cell)
        if (value !== null && value !== undefined && value !== '') add(field, value, 2)
      }
    } else if (allowPerson) {
      const times = singleRow.cells
        .map((cell) => TIME_PATTERN.exec(normalizePunctuation(cell))?.[0])
        .filter(Boolean)
      const distinct = [...new Set(times)]
      if (distinct.length === 1) add('netTime', distinct[0], 2)
    }
  }

  // 自由文本（已剔除表格）：source 1
  const { kv: freeKv, free } = extractFreeText(tokens, flat, { allowPerson })
  for (const field of CANDIDATE_ORDER) {
    if (!allowPerson && !['raceName', 'eventDate', 'groupName'].includes(field)) continue
    for (const set of [freeKv.get(field), free.get(field)]) {
      if (!set) continue
      for (const value of set) add(field, value, 1)
    }
  }

  // 正文只有一个时间且没有任何枪声/净成绩标签时，归入净成绩（不凭空编造枪声成绩）。
  const hasAnyTime = (collected.get('gunTime')?.length || 0) + (collected.get('netTime')?.length || 0) > 0
  if (allowPerson && !hasAnyTime) {
    const times = [...new Set((flat.match(new RegExp(TIME_SOURCE, 'g')) || []))]
    if (times.length === 1) add('netTime', times[0], 1)
  }

  const final = mergeCandidates(collected)

  // 赛事名称：og:title / title / h1 / 显式标签值 中择优
  const raceCandidates = []
  const kvRaceName = kvPairs.find((pair) => pair.field === 'raceName')
  if (kvRaceName) raceCandidates.push({ value: cleanRaceName(kvRaceName.value), base: 4, order: 0 })
  if (ogTitle) raceCandidates.push({ value: cleanRaceName(ogTitle), base: 3, order: 1 })
  if (title) raceCandidates.push({ value: cleanRaceName(title), base: 2, order: 2 })
  if (h1) raceCandidates.push({ value: cleanRaceName(h1), base: 1, order: 3 })
  let bestRace = null
  for (const item of raceCandidates) {
    if (!item.value) continue
    const validated = validateCandidate('raceName', item.value)
    if (!validated) continue
    const score = item.base * 10 + scoreRaceSegment(item.value)
    if (!bestRace || score > bestRace.score) bestRace = { value: validated, score }
  }
  if (bestRace) final.set('raceName', bestRace.value)

  // 比赛日期：显式标签 > 标题/og/h1 > 正文（标签一侧强/弱关键词优先）。
  // 正文用保留换行的文本，便于按行/子句判断标签归属。
  const dateBodyText = tokens.join('\n')
  const dateSources = []
  const kvDate = kvPairs.find((pair) => pair.field === 'eventDate')
  if (kvDate) dateSources.push({ text: kvDate.value, base: 60 })
  if (ogTitle) dateSources.push({ text: ogTitle, base: 45 })
  if (title) dateSources.push({ text: title, base: 42 })
  if (h1) dateSources.push({ text: h1, base: 38 })
  dateSources.push({ text: dateBodyText, base: 10 })
  const DATE_STRONG = /比赛日期|赛事日期|比赛时间|赛事时间|开赛|举办|比赛日|赛事日|举办时间|举办日期/i
  const DATE_WEAK = /日期|date/i
  const DATE_REGISTRATION = /报名|registration|截止|起止|截至/i
  const DATE_CLAUSE_BREAK = /[\n。；;，,]/
  const dateCandidates = []
  let dateOrder = 0
  for (const source of dateSources) {
    const sourceDates = collectDates(source.text)
    for (const item of sourceDates) {
      const before = source.text.slice(Math.max(0, item.index - 12), item.index)
      const after = source.text.slice(item.index + item.length, item.index + item.length + 12)
      if (/出生|birth/i.test(before + after)) continue
      // 子句起点：向前回溯到最近的换行/句读分隔符，用于识别报名起止等非比赛日期语境。
      let clauseStart = 0
      for (let i = item.index - 1; i >= 0; i -= 1) {
        if (DATE_CLAUSE_BREAK.test(source.text[i])) { clauseStart = i + 1; break }
      }
      const clauseBefore = source.text.slice(clauseStart, item.index)
      if (DATE_REGISTRATION.test(clauseBefore) || DATE_REGISTRATION.test(after)) continue
      let score = source.base
      if (DATE_STRONG.test(before)) score += 20
      else if (DATE_WEAK.test(before)) score += 8
      // 「开始/结束」语境下的日期降权（除非没有其他候选日期）。
      if (/(?:开始|结束)/.test(before + ' ' + after) && !DATE_STRONG.test(before)) score -= 15
      const validated = validateCandidate('eventDate', item.value)
      if (!validated) continue
      dateCandidates.push({ value: validated, score, order: dateOrder++ })
    }
  }
  if (dateCandidates.length) {
    dateCandidates.sort((a, b) => b.score - a.score || a.order - b.order)
    final.set('eventDate', dateCandidates[0].value)
  }

  // 一致性兜底：名次不能大于对应人数。
  for (const [rankField, totalField] of [
    ['rankOverall', 'totalOverall'],
    ['rankGender', 'totalGender'],
    ['rankGroup', 'totalGroup'],
  ]) {
    if (final.has(rankField) && final.has(totalField) && final.get(rankField) > final.get(totalField)) {
      final.delete(totalField)
    }
  }

  return CANDIDATE_ORDER.filter((field) => final.has(field)).map((field) => ({
    field,
    label: CANDIDATE_LABELS[field],
    value: final.get(field),
  }))
}

// ---------------------------------------------------------------------------
// 受控抓取、robots、限频与缓存
// ---------------------------------------------------------------------------

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const ACCESS_BLOCKED_STATUSES = new Set([401, 403, 407, 429, 503])
const HTML_CONTENT_TYPES = new Set(['text/html', 'application/xhtml+xml'])

function getHeader(headers, name) {
  if (!headers) return ''
  if (typeof headers.get === 'function') {
    const value = headers.get(name)
    return value === null || value === undefined ? '' : String(value)
  }
  const target = name.toLowerCase()
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() !== target) continue
    const value = headers[key]
    if (Array.isArray(value)) return String(value[0] ?? '')
    return value === undefined || value === null ? '' : String(value)
  }
  return ''
}

function decodeBody(body, contentType = '', fallback = 'utf-8') {
  const buffer = Buffer.isBuffer(body)
    ? body
    : body instanceof Uint8Array
      ? Buffer.from(body)
      : Buffer.from(String(body ?? ''), 'utf8')
  const match = /charset\s*=\s*["']?([^;"'\s]+)/i.exec(String(contentType || ''))
  let charset = match ? match[1].toLowerCase() : null
  if (!charset) {
    // 部分静态成绩页只在 HTML meta 里声明编码（如 gb2312/gbk）。
    const head = buffer.subarray(0, 4096).toString('latin1')
    const meta = /<meta[^>]+charset\s*=\s*["']?\s*([\w-]+)/i.exec(head) ||
      /<meta[^>]+content\s*=\s*["'][^"']*charset=([\w-]+)/i.exec(head)
    charset = meta ? meta[1].toLowerCase() : fallback
  }
  if (charset === 'gb2312' || charset === 'gbk' || charset === 'gb_2312-80') charset = 'gb18030'
  try {
    return new TextDecoder(charset).decode(buffer)
  } catch {
    return new TextDecoder(fallback).decode(buffer)
  }
}

async function defaultLookup(hostname) {
  return dnsLookup(hostname, { all: true, verbatim: true })
}

// 默认单跳 GET：使用已校验 IP 做自定义 lookup（DNS 结果被钉住，防 rebinding），
// 流式读取并按 maxBytes 截断；abort signal 由上层超时控制触发。
function defaultRequest({ url, address, family, headers, maxBytes, signal }) {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === 'https:' ? httpsRequest : httpRequest
    const hostname = url.hostname.replace(/^\[|\]$/g, '')
    const resolvedFamily = family || isIP(address) || 4
    const options = {
      protocol: url.protocol,
      hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: url.pathname + url.search,
      method: 'GET',
      headers: { Host: url.host, ...headers },
      agent: false,
      lookup: (_name, opts, callback) => {
        if (typeof opts === 'function') {
          callback = opts
          opts = {}
        }
        if (opts && opts.all) callback(null, [{ address, family: resolvedFamily }])
        else callback(null, address, resolvedFamily)
      },
    }
    let settled = false
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      if (signal) signal.removeEventListener?.('abort', onAbort)
      fn(value)
    }
    const tooLarge = () => Object.assign(new Error('response_too_large'), { code: 'response_too_large' })
    const req = transport.request(options, (res) => {
      const status = res.statusCode || 0
      const contentLength = Number(res.headers['content-length'])
      if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        res.destroy()
        req.destroy()
        finish(reject, tooLarge())
        return
      }
      const chunks = []
      let size = 0
      res.on('data', (chunk) => {
        size += chunk.length
        if (size > maxBytes) {
          res.destroy()
          req.destroy()
          finish(reject, tooLarge())
          return
        }
        chunks.push(chunk)
      })
      res.on('end', () => finish(resolve, { status, headers: res.headers, body: Buffer.concat(chunks) }))
      res.on('error', (error) => finish(reject, error))
    })
    const onAbort = () => {
      const reason = signal?.reason instanceof Error
        ? signal.reason
        : Object.assign(new Error('aborted'), { code: 'timeout' })
      req.destroy(reason)
      finish(reject, reason)
    }
    req.on('error', (error) => finish(reject, error))
    if (signal) {
      if (signal.aborted) {
        onAbort()
        return
      }
      signal.addEventListener('abort', onAbort, { once: true })
    }
    req.end()
  })
}

function toBuffer(body) {
  if (Buffer.isBuffer(body)) return body
  if (body instanceof Uint8Array) return Buffer.from(body)
  return Buffer.from(String(body ?? ''), 'utf8')
}

function shanghaiDay(nowMs) {
  return shanghaiDate(new Date(nowMs))
}

function secondsUntilShanghaiMidnight(nowMs) {
  const shifted = nowMs + 8 * 60 * 60 * 1000
  const remainder = ((shifted % 86400000) + 86400000) % 86400000
  return Math.max(1, Math.ceil((86400000 - remainder) / 1000))
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value))
}

export function createUrlImporter(options = {}) {
  const lookup = options.lookup || defaultLookup
  const request = options.request || defaultRequest
  const now = options.now || (() => new Date())
  const limits = { ...IMPORT_LIMITS, ...(options.limits || {}) }
  const pageCache = new Map()
  const robotsCache = new Map()
  const userState = new Map()

  function nowMs() {
    return now().getTime()
  }

  function stateFor(userId) {
    const key = String(userId ?? '')
    let state = userState.get(key)
    if (!state) {
      state = { races: new Map(), daily: { day: '', count: 0 } }
      userState.set(key, state)
    }
    return state
  }

  // 限频：单用户单 raceId 每 10 分钟 ≤1 次（滑动窗口）；单用户每自然日（Asia/Shanghai）≤10 次。
  // 返回需要等待的秒数（0 表示未超限）。
  function checkRateLimit(userId, raceId, currentMs) {
    const state = stateFor(userId)
    let retryAfter = 0
    if (raceId) {
      const recent = (state.races.get(raceId) || []).filter((time) => currentMs - time < limits.raceWindowMs)
      if (recent.length) state.races.set(raceId, recent)
      else state.races.delete(raceId)
      if (recent.length >= limits.raceLimit) {
        const oldest = Math.min(...recent)
        const waitMs = oldest + limits.raceWindowMs - currentMs
        retryAfter = Math.max(retryAfter, Math.ceil(waitMs / 1000))
      }
    }
    const day = shanghaiDay(currentMs)
    if (state.daily.day !== day) state.daily = { day, count: 0 }
    if (state.daily.count >= limits.dailyLimit) {
      retryAfter = Math.max(retryAfter, secondsUntilShanghaiMidnight(currentMs))
    }
    return retryAfter > 0 ? Math.max(1, retryAfter) : 0
  }

  function consumeRateLimit(userId, raceId, currentMs) {
    const state = stateFor(userId)
    if (raceId) {
      const recent = (state.races.get(raceId) || []).filter((time) => currentMs - time < limits.raceWindowMs)
      recent.push(currentMs)
      state.races.set(raceId, recent)
    }
    const day = shanghaiDay(currentMs)
    if (state.daily.day !== day) state.daily = { day, count: 0 }
    state.daily.count += 1
  }

  async function requestOnce(urlObj, target, { headers, maxBytes, timeoutMs }) {
    const controller = new AbortController()
    let timer
    const timeout = timeoutError()
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => {
        try { controller.abort(timeout) } catch {}
        reject(timeout)
      }, Math.max(1, timeoutMs))
      timer.unref?.()
    })
    try {
      const response = await Promise.race([
        Promise.resolve().then(() => request({
          url: urlObj,
          address: target.address,
          family: target.family,
          headers,
          maxBytes,
          signal: controller.signal,
        })),
        timeoutPromise,
      ])
      if (!response || typeof response !== 'object') {
        throw new UrlImportError('fetch_failed', IMPORT_MESSAGES.fetch_failed, { status: 502 })
      }
      const body = toBuffer(response.body)
      if (body.length > maxBytes) {
        throw new UrlImportError('response_too_large', IMPORT_MESSAGES.response_too_large, { status: 422 })
      }
      return { status: Number(response.status) || 0, headers: response.headers || {}, body }
    } catch (error) {
      if (error instanceof UrlImportError) throw error
      if (error?.code === 'response_too_large') {
        throw new UrlImportError('response_too_large', IMPORT_MESSAGES.response_too_large, { status: 422 })
      }
      if (error?.code === 'timeout' || error?.name === 'AbortError' || error?.name === 'TimeoutError') {
        throw timeoutError()
      }
      throw new UrlImportError('fetch_failed', IMPORT_MESSAGES.fetch_failed, { status: 502 })
    } finally {
      clearTimeout(timer)
    }
  }

  // 解析域名拿到全部地址；任一地址属于私网/环回/保留段则拒绝，不发起任何连接。
  async function resolveTarget(urlObj, deadline) {
    const hostname = urlObj.hostname.replace(/^\[|\]$/g, '')
    let addresses
    const literalFamily = isIP(hostname)
    if (literalFamily) {
      addresses = [{ address: hostname, family: literalFamily }]
    } else {
      const remaining = deadline - performance.now()
      if (remaining <= 0) throw timeoutError()
      let timer
      try {
        const lookupResult = await Promise.race([
          Promise.resolve().then(() => lookup(hostname, { all: true, verbatim: true })),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(timeoutError()), Math.max(1, remaining))
            timer.unref?.()
          }),
        ])
        addresses = Array.isArray(lookupResult) ? lookupResult : lookupResult ? [lookupResult] : []
      } catch (error) {
        if (error instanceof UrlImportError) throw error
        throw new UrlImportError('fetch_failed', IMPORT_MESSAGES.fetch_failed, { status: 502 })
      } finally {
        clearTimeout(timer)
      }
    }
    const list = (addresses || [])
      .map((entry) => {
        if (typeof entry === 'string') return { address: entry, family: isIP(entry) || 4 }
        const address = String(entry?.address ?? '')
        return { address, family: entry?.family || isIP(address) || 4 }
      })
      .filter((entry) => entry.address)
    if (!list.length) throw new UrlImportError('fetch_failed', IMPORT_MESSAGES.fetch_failed, { status: 502 })
    if (list.some((entry) => isBlockedAddress(entry.address))) {
      throw new UrlImportError('blocked_target', IMPORT_MESSAGES.blocked_target, { status: 422 })
    }
    return list[0]
  }

  // robots.txt 缓存 24h/源：包含解析结果、404/4xx（视为允许）与 5xx/超时/网络错误（保守拒绝）。
  async function loadRobots(urlObj, target, deadline) {
    const expire = () => nowMs() + limits.robotsCacheTtlMs
    const deny = { expiresAt: expire(), kind: 'deny_all' }
    let current
    try {
      current = new URL('/robots.txt', urlObj.origin)
    } catch {
      return deny
    }
    let hopTarget = target
    let redirects = 0
    try {
      for (;;) {
        const remaining = deadline - performance.now()
        if (remaining <= 0) return deny
        const response = await requestOnce(current, hopTarget, {
          headers: { 'User-Agent': IMPORT_UA, Accept: 'text/plain, */*' },
          maxBytes: limits.robotsMaxBytes,
          timeoutMs: Math.min(remaining, limits.robotsTimeoutMs),
        })
        if (REDIRECT_STATUSES.has(response.status)) {
          if (redirects >= limits.maxRedirects) return deny
          const location = getHeader(response.headers, 'location')
          if (!location) return deny
          let next
          try {
            next = normalizeImportUrl(new URL(location, current.toString()).toString())
          } catch {
            return deny
          }
          current = next
          hopTarget = await resolveTarget(current, deadline)
          redirects += 1
          continue
        }
        const status = response.status
        if (status >= 200 && status < 300) {
          const text = decodeBody(response.body, getHeader(response.headers, 'content-type'), 'utf-8')
          const groups = parseRobotsGroups(text)
          return { expiresAt: expire(), kind: 'rules', groups }
        }
        if (status === 404 || status === 410) return { expiresAt: expire(), kind: 'allow_all' }
        if (status === 401 || status === 403 || status === 429 || status >= 500) return deny
        if (status >= 400 && status < 500) return { expiresAt: expire(), kind: 'allow_all' }
        return deny
      }
    } catch {
      // robots 请求超时/网络错误/响应超限：保守拒绝
      return deny
    }
  }

  async function robotsAllows(urlObj, target, deadline) {
    const origin = urlObj.origin
    const currentMs = nowMs()
    let entry = robotsCache.get(origin)
    if (entry && entry.expiresAt <= currentMs) {
      robotsCache.delete(origin)
      entry = null
    }
    if (!entry) {
      entry = await loadRobots(urlObj, target, deadline)
      robotsCache.set(origin, entry)
      if (robotsCache.size > limits.robotsCacheMaxEntries) {
        robotsCache.delete(robotsCache.keys().next().value)
      }
    }
    if (entry.kind === 'allow_all') return true
    if (entry.kind === 'deny_all') return false
    return isPathAllowedByGroups(entry.groups, urlObj.pathname + urlObj.search, IMPORT_UA)
  }

  async function fetchAndParse(startUrl, normalizedUrl, host) {
    const deadline = performance.now() + limits.timeoutMs
    const headers = {
      'User-Agent': IMPORT_UA,
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.5',
    }
    let current = startUrl
    let redirects = 0
    let response
    for (;;) {
      const target = await resolveTarget(current, deadline)
      const allowed = await robotsAllows(current, target, deadline)
      if (!allowed) {
        throw new UrlImportError('robots_disallowed', IMPORT_MESSAGES.robots_disallowed, { status: 422 })
      }
      const remaining = deadline - performance.now()
      if (remaining <= 0) throw timeoutError()
      response = await requestOnce(current, target, {
        headers,
        maxBytes: limits.responseMaxBytes,
        timeoutMs: remaining,
      })
      if (REDIRECT_STATUSES.has(response.status)) {
        if (redirects >= limits.maxRedirects) {
          throw new UrlImportError('too_many_redirects', IMPORT_MESSAGES.too_many_redirects, { status: 422 })
        }
        const location = getHeader(response.headers, 'location')
        if (!location) {
          throw new UrlImportError('fetch_failed', IMPORT_MESSAGES.invalid_redirect, { status: 502 })
        }
        let nextHref
        try {
          nextHref = new URL(location, current.toString()).toString()
        } catch {
          throw new UrlImportError('fetch_failed', IMPORT_MESSAGES.invalid_redirect, { status: 502 })
        }
        current = normalizeImportUrl(nextHref)
        redirects += 1
        continue
      }
      break
    }

    const status = response.status
    if (ACCESS_BLOCKED_STATUSES.has(status)) {
      throw new UrlImportError('access_blocked', IMPORT_MESSAGES.access_blocked, { status: 422 })
    }
    if (status < 200 || status >= 300) {
      throw new UrlImportError('fetch_failed', IMPORT_MESSAGES.fetch_failed, { status: 502 })
    }
    const contentType = getHeader(response.headers, 'content-type')
    const mime = contentType.split(';')[0].trim().toLowerCase()
    if (!mime || !HTML_CONTENT_TYPES.has(mime)) {
      throw new UrlImportError('unsupported_content', IMPORT_MESSAGES.unsupported_content, { status: 422 })
    }
    const html = decodeBody(response.body, contentType, 'utf-8')
    if (isChallengeShell(html, response.body.length)) {
      throw new UrlImportError('access_blocked', IMPORT_MESSAGES.access_challenge, { status: 422 })
    }
    const candidates = parseResultHtml(html, { url: current.toString() })
    if (!candidates.length) {
      return {
        ok: false,
        parsed: false,
        code: 'parse_failed',
        error: IMPORT_MESSAGES.parse_failed,
        sourceUrl: normalizedUrl,
        host,
        candidates: [],
      }
    }
    return { ok: true, parsed: true, sourceUrl: normalizedUrl, host, candidates }
  }

  // 入口：校验 URL → 缓存（24h，命中不消耗频次也不受限频拒绝）→ 限频 →
  // 计入本次抓取额度 → 受控抓取+解析。成功与 parse_failed 缓存；拒绝类错误不缓存。
  async function importUrl({ userId, raceId, url } = {}) {
    const parsedUrl = normalizeImportUrl(url)
    const normalizedUrl = parsedUrl.toString()
    const host = sourceHost(parsedUrl)
    const currentMs = nowMs()

    const cached = pageCache.get(normalizedUrl)
    if (cached) {
      if (cached.expiresAt > currentMs) return cloneJson(cached.response)
      pageCache.delete(normalizedUrl)
    }

    const raceKey = typeof raceId === 'string' ? raceId.trim() : ''
    const retryAfterSeconds = checkRateLimit(userId, raceKey, currentMs)
    if (retryAfterSeconds > 0) {
      throw new UrlImportError('rate_limited', IMPORT_MESSAGES.rate_limited, {
        status: 429,
        retryAfterSeconds,
      })
    }
    consumeRateLimit(userId, raceKey, currentMs)

    const response = await fetchAndParse(parsedUrl, normalizedUrl, host)
    pageCache.set(normalizedUrl, { expiresAt: currentMs + limits.cacheTtlMs, response })
    if (pageCache.size > limits.cacheMaxEntries) {
      pageCache.delete(pageCache.keys().next().value)
    }
    return cloneJson(response)
  }

  return {
    importUrl,
    limits,
    // 仅暴露给测试/诊断的只读快照
    _state: () => ({
      cacheSize: pageCache.size,
      robotsCacheSize: robotsCache.size,
    }),
  }
}
