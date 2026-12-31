import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
const derive = promisify(scrypt)
const ttl = 8 * 3600
const cookie = 'racepro_session'
const USERNAME_PATTERN = /^[A-Za-z0-9_-]{3,64}$/
const TOKEN_PATTERN = /^[a-f0-9]{64}$/
const HASH_PATTERN = /^racepro-scrypt-v1\$([a-f0-9]{32})\$([a-f0-9]{128})$/
const WINDOW_MS = 60 * 1000
const LOGIN_LIMIT = 5
const REGISTER_IP_LIMIT = 5
const REGISTER_NAME_LIMIT = 3
const normalizeIp = value => value?.startsWith('::ffff:') ? value.slice(7) : value

export const hash = (password, salt) =>
  derive(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
export const encode = (salt, digest) =>
  ['racepro-scrypt-v1', salt.toString('hex'), digest.toString('hex')].join('$')
// PostgreSQL CHECK 约束（23514）属于请求数据不合法，统一转成 422，避免暴露 500。
export function checkConstraintError(error, message = '提交的数据不符合要求，请检查后重试。') {
  return error?.code === '23514' ? Object.assign(Error(message), { status: 422 }) : error
}
export async function hashPassword(password) {
  const salt = randomBytes(16)
  return encode(salt, await hash(password, salt))
}

const tokenHash = token => createHash('sha256').update(token).digest()
const passwordStampOf = value => createHash('sha256').update(String(value)).digest()
function parseHash(value) {
  const match = HASH_PATTERN.exec(typeof value === 'string' ? value : '')
  return match
    ? { salt: Buffer.from(match[1], 'hex'), digest: Buffer.from(match[2], 'hex') }
    : null
}
// IP 提取与历史注册限流完全一致：只信任可信网关的 x-forwarded-for 第一段，
// 否则使用 socket peer（::ffff: 前缀归一）；直接回环请求伪造的 X-Forwarded-For 被忽略。
function requestIp(req) {
  const forwarded = req.trustedGateway && typeof req.headers['x-forwarded-for'] === 'string'
    ? req.headers['x-forwarded-for'].split(',')[0].trim() : ''
  const peer = normalizeIp(req.socket?.remoteAddress)
  return /^[a-zA-Z0-9._:-]{1,64}$/.test(forwarded) ? forwarded : peer || 'unknown'
}
const hasSessionStore = db => typeof db.findSession === 'function' && typeof db.createSession === 'function'

export function createAuth(db, fail, body) {
  const sessionStoreReady = () => hasSessionStore(db)
  function token(req) {
    return req.headers.cookie
      ?.split(/;\s*/)
      .find((s) => s.startsWith(cookie + '='))
      ?.slice(cookie.length + 1)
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
  // 会话持久化在 user_sessions：cookie 明文 token 仅存于浏览器，DB 只存 sha256(token)。
  // 校验时 JOIN users 并比对 password_stamp 与当前 password_hash 的哈希，不一致即失效删除。
  // 没有 cookie 时不访问 db；只读部署（publicStore 无会话方法）一律视为未登录。
  async function sessionUser(req) {
    const value = token(req)
    if (!value || !TOKEN_PATTERN.test(value)) return null
    if (!sessionStoreReady()) return null
    const digest = tokenHash(value)
    const row = await db.findSession(digest)
    if (!row) return null
    const currentStamp = passwordStampOf(row.passwordHash)
    const stored = row.passwordStamp ? Buffer.from(row.passwordStamp) : null
    if (!stored || stored.length !== currentStamp.length || !timingSafeEqual(stored, currentStamp)) {
      await db.deleteSession(digest)
      return null
    }
    const parsed = parseHash(row.passwordHash)
    if (!parsed) {
      await db.deleteSession(digest)
      return null
    }
    return {
      id: row.userId,
      username: row.username,
      role: row.role,
      salt: parsed.salt,
      digest: parsed.digest,
      mustChangePassword: Boolean(row.mustChangePassword),
      expires: new Date(row.expiresAt).getTime(),
      passwordStamp: currentStamp,
    }
  }
  async function establish(req, res, user) {
    const previous = token(req)
    if (previous && TOKEN_PATTERN.test(previous) && typeof db.deleteSession === 'function')
      await db.deleteSession(tokenHash(previous))
    const key = randomBytes(32).toString('hex')
    const expires = Date.now() + ttl * 1000
    await db.createSession({
      tokenHash: tokenHash(key),
      userId: user.id,
      expiresAt: expires,
      passwordStamp: user.passwordStamp,
    })
    setCookie(res, key, ttl)
    return {
      username: user.username,
      role: user.role,
      expires,
      mustChangePassword: Boolean(user.mustChangePassword),
    }
  }
  return {
    // 软识别当前用户：无会话或会话失效返回 null，从不抛 401，供公开接口标记「我的」内容。
    async optionalUser(req) {
      try {
        return await sessionUser(req)
      } catch {
        return null
      }
    },
    async requireUser(req) {
      const user = await sessionUser(req)
      if (!user) fail(401, '登录已失效，请重新登录。')
      if (user.mustChangePassword) fail(403, '请先修改初始密码。', 'must_change_password')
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
      const canCheckAdmin = typeof db.hasAdmin === 'function'
      const hasAdmin = canCheckAdmin ? await db.hasAdmin() : false
      if (path === 'session' && req.method === 'GET') {
        const session = await sessionUser(req)
        return {
          setup: canCheckAdmin && Boolean(db.allowSetup) && !hasAdmin,
          needsReset: canCheckAdmin && !db.allowSetup && !hasAdmin,
          username: session?.username || null,
          role: session?.role || null,
          expires: session?.expires,
          mustChangePassword: Boolean(session?.mustChangePassword),
        }
      }
      if (req.method !== 'POST') fail(405, '请使用 POST')
      if (!sessionStoreReady()) fail(403, '当前为只读模式，暂不支持账号操作。')
      const data = await body(req)
      if (path === 'logout') {
        const value = token(req)
        if (value && TOKEN_PATTERN.test(value)) await db.deleteSession(tokenHash(value))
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
        // 未填昵称时回退到账号名；racepro_profiles.nickname 限 32 字符，
        // 长用户名（最长 64）需按 Unicode 码点截断，避免触发 CHECK 约束返回 500。
        const nickname = nicknameRaw.trim() || [...username].slice(0, 32).join('')
        // 注册限流：IP 5 次 / 60s（kind=register, key=ip:<ip>）；
        // 同用户名 3 次 / 60s（kind=register, key=user:<lowercase username>）。
        const ipKey = 'ip:' + requestIp(req)
        const nameKey = 'user:' + username.toLowerCase()
        // 单事务原子消费 IP 与账号限流，避免并发注册同时通过 count 检查。
        const allowed = await db.consumeAttempts('register', [
          { key: ipKey, limit: REGISTER_IP_LIMIT },
          { key: nameKey, limit: REGISTER_NAME_LIMIT },
        ], WINDOW_MS)
        if (!allowed) fail(429, '注册尝试过于频繁，请一分钟后重试。')
        const salt = randomBytes(16)
        const digest = await hash(password, salt)
        // Registration never creates or modifies the admin account.
        let id
        try {
          id = await db.createRunner({ username, nickname, salt, digest })
        } catch (error) {
          throw checkConstraintError(error, '注册信息不符合格式要求，请检查账号或昵称。')
        }
        if (!id) fail(409, '账号不可用或注册受限，请更换账号或稍后重试。')
        const runner = await db.accountById(id)
        if (!runner || runner.role !== 'runner') fail(500, '注册状态异常，请重试。')
        return establish(req, res, runner)
      }
      const changing = path === 'password'
      if (path === 'setup' && !db.allowSetup) fail(403, '禁止在线创建账号。')
      const currentValid = changing ? await sessionUser(req) : null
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
      // 登录限流按 IP + 账号隔离（不再全局共用计数）；setup 同走登录限流。
      let loginKey = null
      if (!changing) {
        loginKey = `ip:${requestIp(req)}|user:${username.toLowerCase()}`
        if (!(await db.consumeAttempts('login', [{ key: loginKey, limit: LOGIN_LIMIT }], WINDOW_MS)))
          fail(429, '尝试次数过多，请一分钟后再试。')
      }
      const expected = changing ? null : await db.findAccount(username)
      const salt = changing ? currentValid.salt : expected?.salt || randomBytes(16)
      const digest = await hash(password, salt)
      if (changing) {
        if (!timingSafeEqual(digest, currentValid.digest) || username !== currentValid.username)
          fail(422, '当前密码错误。')
        const fresh = randomBytes(16)
        const updated = await hash(next, fresh)
        if (!(await sessionUser(req))) fail(401, '登录已失效，请重新登录。')
        const result = await db.change(fresh, updated, currentValid)
        if (!result) fail(409, '密码已变更，请重新登录。')
        setCookie(res, '', 0)
        return { username: null, role: null }
      }
      if (expected) {
        if (!timingSafeEqual(digest, expected.digest) ||
            username.toLowerCase() !== expected.username.toLowerCase())
          fail(401, '账号或密码错误。')
      } else if (path === 'setup') {
        // 仅 /auth/setup 允许在无管理员时创建管理员；登录未知账号不得创建管理员或泄露管理员状态。
        const result = await db.setup(username, salt, digest)
        if (!result) fail(409, '管理员已创建，请重新登录。')
      } else {
        fail(401, '账号或密码错误。')
      }
      if (loginKey) await db.clearAttempts('login', loginKey)
      const latest = await db.findAccount(username)
      if (!latest || latest.username.toLowerCase() !== username.toLowerCase() ||
          !timingSafeEqual(latest.digest, digest)) fail(401, '登录已失效，请重新登录。')
      return establish(req, res, latest)
    },
  }
}
