// 赛事口碑纯函数：输入归一化、简易敏感词/广告词过滤、作者名脱敏。
export const REVIEW_MAX_CONTENT = 1000

// 归一化评分与心得：
// - rating 必须为 1..5 的整数（不接受字符串/小数）；
// - content 可为空字符串；字符串 trim 后不超过 1000 个字符。
// 返回 { value: { rating, content } } 或 { error: '...' }。
export function normalizeReviewInput(data) {
  const rating = data?.rating
  if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5)
    return { error: '评分需为 1 至 5 星。' }
  const raw = data?.content === undefined || data?.content === null ? '' : data.content
  if (typeof raw !== 'string') return { error: '心得内容不能超过 1000 个字符。' }
  const content = raw.trim()
  if (content.length > REVIEW_MAX_CONTENT)
    return { error: '心得内容不能超过 1000 个字符。' }
  return { value: { rating, content } }
}

// 简易敏感词/广告引流词表：可整体替换（调用时传 options），默认覆盖辱骂脏话与
// 微信/加微/代跑/刷单/加V/VX/QQ/二维码/外链等常见引流方式。仅做基础内容安全，
// 发布后仍由管理端先发后审隐藏/恢复。
export const BLOCKED_WORDS = [
  // 辱骂/脏话
  '傻逼', '傻比', '煞笔', '沙比', '他妈的', '操你妈', '草泥马', '去死吧', '狗屎', '贱人',
  'fuck', 'shit', 'bitch', 'asshole', 'bastard',
  // 广告/引流
  '微信', '加微', '威信', 'weixin', 'wechat', '代跑', '刷单', '代刷', '刷成绩', '代报名',
  '二维码', '扫码加', '私聊', '加好友', '加群', '公众号', '闲鱼', '淘宝', '微商', '免费领',
  '低价代', '代购',
]

export const BLOCKED_PATTERNS = [
  // 加V / 加v / 加微（避免误伤“参加V”等正常词：加前允许空白，V 后不能紧跟字母）
  /加\s*[vV](?![a-zA-Z])/,
  // VX / WX / QQ 独立缩写（前后不能是拉丁字母）
  /(?:^|[^a-z])vx(?:[^a-z]|$)/i,
  /(?:^|[^a-z])wx(?:[^a-z]|$)/i,
  /(?:^|[^a-z])qq(?:[^a-z]|$)/i,
  // 外链与联系方式
  /(?:https?:\/\/|www\.)/i,
  /(?:^|[^a-z0-9])(?:tg|telegram)(?:[^a-z0-9]|$)/i,
  /(?:^|[^a-z0-9])t\.me\//i,
]

export function containsBlockedContent(text, {
  words = BLOCKED_WORDS,
  patterns = BLOCKED_PATTERNS,
} = {}) {
  const raw = String(text ?? '')
  // 去空白与零宽字符，拦截「微 信」「v x」这类简单拆字规避。
  const compact = raw.replace(/[\s\u200b-\u200d\ufeff]+/g, '')
  const candidates = [raw.toLowerCase(), compact.toLowerCase()]
  for (const word of words) {
    const needle = String(word).toLowerCase()
    if (needle && candidates.some((value) => value.includes(needle))) return true
  }
  for (const pattern of patterns) {
    if (pattern.test(raw) || pattern.test(compact)) return true
  }
  return false
}

// 用户名脱敏（按 Unicode 字符计长）：
// - ≤2 字符：首字符 + '***'
// - 3–4 字符：首字符 + '***' + 末字符
// - ≥5 字符：前 2 字符 + '***' + 后 2 字符
export function maskUsername(name) {
  const chars = [...String(name ?? '')]
  if (chars.length === 0) return '***'
  if (chars.length <= 2) return chars[0] + '***'
  if (chars.length <= 4) return chars[0] + '***' + chars[chars.length - 1]
  return chars.slice(0, 2).join('') + '***' + chars.slice(-2).join('')
}

// 公开作者名：昵称非空用昵称，否则脱敏用户名。
export function publicAuthor(nickname, username) {
  const nick = typeof nickname === 'string' ? nickname.trim() : ''
  return nick || maskUsername(username)
}

// 点评作者展示：注册时未填昵称会让昵称默认等于用户名，此时不能直接展示用户名，
// 视为昵称未设置并回退到脱敏用户名，避免公开接口泄露账号名。
export function reviewAuthor(nickname, username) {
  const nick = typeof nickname === 'string' ? nickname.trim() : ''
  const name = typeof username === 'string' ? username.trim() : ''
  const usable = nick && (!name || nick.toLowerCase() !== name.toLowerCase()) ? nick : ''
  return publicAuthor(usable, name)
}
