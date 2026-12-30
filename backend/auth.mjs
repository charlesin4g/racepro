import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
const derive = promisify(scrypt)
const ttl = 8 * 3600
const cookie = 'racepro_session'
const USERNAME_PATTERN = /^[A-Za-z0-9_-]{3,64}$/
const WINDOW_MS = 60 * 1000
const LOGIN_LIMIT = 5
const REGISTER_IP_LIMIT = 5
const REGISTER_NAME_LIMIT = 3
const normalizeIp = value => value?.startsWith('::ffff:') ? value.slice(7) : value

export const hash = (password, salt) =>
  derive(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })

export function createAuth(db, fail, body) {
  const sessions = new Map()
  let attempts = []
  let registrations = []
  let registerNames = []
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
  function valid(req, user) {
    const session = current(req)
    return session && user && session.id === user.id &&
      session.username === user.username && session.role === user.role &&
      timingSafeEqual(user.digest, session.digest) ? session : null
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
  function establish(req, res, user) {
    sessions.delete(token(req))
    const key = randomBytes(32).toString('hex')
    const session = {
      username: user.username,
      role: user.role,
      expires: Date.now() + ttl * 1000,
    }
    sessions.set(key, { ...session, id: user.id, digest: user.digest })
    setCookie(res, key, ttl)
    return session
  }
  function checkRegistrationLimit(req, username) {
    const now = Date.now()
    registrations = registrations.filter((entry) => now - entry.at < WINDOW_MS)
    registerNames = registerNames.filter((entry) => now - entry.at < WINDOW_MS)
    const forwarded = req.trustedGateway && typeof req.headers['x-forwarded-for'] === 'string'
      ? req.headers['x-forwarded-for'].split(',')[0].trim() : ''
    const peer = normalizeIp(req.socket?.remoteAddress)
    const ip = /^[a-zA-Z0-9._:-]{1,64}$/.test(forwarded) ? forwarded : peer || 'unknown'
    const limited = registrations.filter((entry) => entry.ip === ip).length >= REGISTER_IP_LIMIT ||
      registerNames.filter((entry) => entry.username === username.toLowerCase()).length >= REGISTER_NAME_LIMIT
    if (limited) fail(429, '注册尝试过于频繁，请一分钟后重试。')
    registrations.push({ ip, at: now })
    registerNames.push({ username: username.toLowerCase(), at: now })
  }
  return {
    async requireUser(req) {
      const session = current(req)
      const user = session ? await db.accountById(session.id) : null
      if (!valid(req, user)) fail(401, '登录已失效，请重新登录。')
      return user
    },
    async requireAdmin(req) {
      const user = await this.requireUser(req)
      if (user.role === 'runner') fail(403, '仅管理员角色可访问此功能。')
      if (user.role !== 'admin') fail(401, '登录已失效，请重新登录。')
      return user.username
    },
    async requireRunner(req) {
      const user = await this.requireUser(req)
      if (user.role !== 'runner') fail(403, '仅跑者角色可用。')
      return user
    },
    async handle(req, res, path) {
      const admin = await db.account()
      const active = valid(req, admin)
      const hasAdmin = await db.hasAdmin()
      if (path === 'session' && req.method === 'GET') {
        const sessionUser = current(req)
          ? await db.accountById(current(req).id)
          : null
        const session = valid(req, sessionUser) ? sessionUser : null
        return {
          setup: db.allowSetup && !hasAdmin,
          needsReset: !db.allowSetup && !hasAdmin,
          username: session?.username || null,
          role: session?.role || null,
          expires: session?.expires,
        }
      }
      if (req.method !== 'POST') fail(405, '请使用 POST')
      const data = await body(req)
      if (path === 'logout') {
        sessions.delete(token(req))
        setCookie(res, '', 0)
        return { username: null, role: null }
      }
      if (path === 'register') {
        if (Object.hasOwn(data, 'role')) fail(422, '注册仅面向跑者，不能指定角色。')
        if (data.consent !== true) fail(422, '请先阅读并同意服务与隐私说明。')
        const username = typeof data.username === 'string' ? data.username.trim() : ''
        const password = data.password
        const nicknameRaw = data.nickname === undefined || data.nickname === null
          ? '' : data.nickname
        if (!USERNAME_PATTERN.test(username))
          fail(422, '跑者账号需为 3 至 64 位字母、数字、下划线或短横线。')
        if (typeof password !== 'string' || password.length < 12 || password.length > 256)
          fail(422, '密码需为 12 至 256 个字符。')
        if (password === username)
          fail(422, '密码不能与账号相同。')
        if (typeof nicknameRaw !== 'string' || nicknameRaw.trim().length > 32)
          fail(422, '昵称需为 1 至 32 个字符。')
        const nickname = nicknameRaw.trim() || username
        checkRegistrationLimit(req, username)
        const salt = randomBytes(16)
        const digest = await hash(password, salt)
        // Registration never creates or modifies the admin account.
        const id = await db.createRunner({ username, nickname, salt, digest })
        if (!id) fail(409, '账号不可用或注册受限，请更换账号或稍后重试。')
        const runner = await db.accountById(id)
        if (!runner || runner.role !== 'runner') fail(500, '注册状态异常，请重试。')
        attempts = []
        return establish(req, res, runner)
      }
      const changing = path === 'password'
      if (path === 'setup' && !db.allowSetup) fail(403, '禁止在线创建账号。')
      const currentSession = current(req)
        ? await db.accountById(current(req).id)
        : null
      const currentValid = valid(req, currentSession) ? currentSession : null
      if (changing && !currentValid) fail(401, '登录已失效，请重新登录。')
      if (!changing && !['setup', 'login'].includes(path))
        fail(404, '请求的接口不存在')
      if (path === 'setup' && hasAdmin) fail(409, '管理员已创建，请登录。')
      if (path === 'login' && !hasAdmin) fail(403, '请联系本机管理员配置登录凭据。')
      const username = changing
        ? currentValid.username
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
      if (!changing && path === 'setup' && password.trim().length < 12)
        fail(422, '密码至少需要 12 个字符。')
      const expected = changing ? null : await db.findAccount(username)
      const now = Date.now()
      attempts = attempts.filter((t) => now - t < WINDOW_MS)
      if (attempts.length >= LOGIN_LIMIT) fail(429, '尝试次数过多，请一分钟后再试。')
      attempts.push(now)
      const salt = changing ? currentValid.salt : expected?.salt || randomBytes(16)
      const digest = await hash(password, salt)
      if (changing) {
        if (!timingSafeEqual(digest, currentValid.digest) || username !== currentValid.username)
          fail(422, '当前密码错误。')
        const fresh = randomBytes(16)
        const updated = await hash(next, fresh)
        if (!current(req)) fail(401, '登录已失效，请重新登录。')
        const result = await db.change(fresh, updated, currentValid)
        if (!result) fail(409, '密码已变更，请重新登录。')
        sessions.clear()
        attempts = []
        setCookie(res, '', 0)
        return { username: null, role: null }
      }
      if (expected) {
        if (!timingSafeEqual(digest, expected.digest) ||
            username.toLowerCase() !== expected.username.toLowerCase())
          fail(401, '账号或密码错误。')
      } else {
        const result = await db.setup(username, salt, digest)
        if (!result) fail(409, '管理员已创建，请重新登录。')
      }
      attempts = []
      const latest = await db.findAccount(username)
      if (!latest || latest.username.toLowerCase() !== username.toLowerCase() ||
          !timingSafeEqual(latest.digest, digest)) fail(401, '登录已失效，请重新登录。')
      return establish(req, res, latest)
    },
  }
}
