import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
const derive = promisify(scrypt)
const ttl = 8 * 3600
const cookie = 'racepro_session'
export const hash = (password, salt) =>
  derive(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })

export function createAuth(db, fail, body) {
  const sessions = new Map()
  let attempts = []
  function token(req) {
    return req.headers.cookie
      ?.split(/;\s*/)
      .find((s) => s.startsWith(cookie + '='))
      ?.slice(cookie.length + 1)
  }
  function current(req) {
    const now = Date.now()
    for (const [key, s] of sessions) if (s.expires <= now) sessions.delete(key)
    return sessions.get(token(req))
  }
  function valid(req,user) {
    const session = current(req)
    return session && user && session.id === user.id && session.username === user.username &&
      timingSafeEqual(user.digest,session.digest) ? session : null
  }
  function setCookie(res, value, seconds) {
    res.setHeader(
      'Set-Cookie',
      cookie +
        '=' +
        value +
        '; Path=/api/v1; HttpOnly; SameSite=Strict; Max-Age=' +
        seconds,
    )
  }
  return {
    async requireUser(req) {
      const user = await db.account()
      if (!valid(req,user)) fail(401, '登录已失效，请重新登录。')
      return user
    },
    async requireAdmin(req) {
      return (await this.requireUser(req)).username
    },
    async handle(req, res, path) {
      const user = await db.account()
      const active = valid(req,user)
      if (path === 'session' && req.method === 'GET')
        return {
          setup: db.allowSetup && !user,
          needsReset: !db.allowSetup && !user,
          username: active?.username || null,
          expires: active?.expires,
        }
      if (req.method !== 'POST') fail(405, '请使用 POST')
      const data = await body(req)
      if (path === 'logout') {
        sessions.delete(token(req))
        setCookie(res, '', 0)
        return { username: null }
      }
      const changing = path === 'password'
      if (path === 'setup' && !db.allowSetup) fail(403,'禁止在线创建账号。')
      if (changing && !active) fail(401, '登录已失效，请重新登录。')
      if (!changing && !['setup', 'login'].includes(path))
        fail(404, '接口不存在')
      if (path === 'setup' && user) fail(409, '管理员已创建，请登录。')
      if (path === 'login' && !user) fail(403, '请联系本机管理员配置登录凭据。')
      const username = changing
        ? user.username
        : typeof data.username === 'string'
          ? data.username.trim()
          : ''
      const password = changing ? data.currentPassword : data.password
      const next = data.newPassword
      if (changing) {
        if (
          typeof next !== 'string' ||
          next.trim().length < 12 ||
          next.length > 256
        )
          fail(422, '新密码需为 12 至 256 个字符。')
        if (next === password) fail(422, '新密码不能与当前密码相同。')
      }
      if (
        !username ||
        username.length > 64 ||
        typeof password !== 'string' ||
        !password ||
        password.length > 256
      )
        fail(422, '请检查账号和密码格式。')
      if (!user && password.trim().length < 12)
        fail(422, '密码至少需要 12 个字符。')
      const now = Date.now()
      attempts = attempts.filter((t) => now - t < 60000)
      if (attempts.length >= 5) fail(429, '尝试次数过多，请一分钟后再试。')
      attempts.push(now)
      const salt = user?.salt || randomBytes(16)
      const digest = await hash(password, salt)
      if (user) {
        if (!timingSafeEqual(digest, user.digest) || username !== user.username)
          fail(
            changing ? 422 : 401,
            changing ? '当前密码错误。' : '账号或密码错误。',
          )
        if (changing) {
          const fresh = randomBytes(16)
          const updated = await hash(next, fresh)
          if (!current(req)) fail(401, '登录已失效，请重新登录。')
          const result = await db.change(fresh, updated, user)
          if (!result) fail(409, '密码已变更，请重新登录。')
          sessions.clear()
          attempts = []
          setCookie(res, '', 0)
          return { username: null }
        }
      } else {
        const result = await db.setup(username, salt, digest)
        if (!result) fail(409, '管理员已创建，请重新登录。')
      }
      attempts = []
      sessions.delete(token(req))
      const key = randomBytes(32).toString('hex')
      const session = { username, expires: Date.now() + ttl * 1000 }
      const latest = await db.account()
      if (!latest || latest.username !== username || (user && latest.id !== user.id) ||
          !timingSafeEqual(latest.digest,digest)) fail(401,'登录已失效，请重新登录。')
      sessions.set(key, {...session,id:latest.id,digest})
      setCookie(res, key, ttl)
      return session
    },
  }
}
