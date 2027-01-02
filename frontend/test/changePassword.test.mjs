import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import { ROLES, ROUTES, canAccess, PASSWORD_MIN } from '../src/data/roles.js'
import { validatePasswordChange } from '../src/data/account.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
// React 需要先看到 DOM 再加载，否则会走旧版 input 事件 polyfill，受控输入不会更新。
const bootstrapDom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/' })
globalThis.window = bootstrapDom.window
globalThis.document = bootstrapDom.window.document
const React = await import('react')
const { act, createContext } = React
const { createRoot } = await import('react-dom/client')

const src = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

function strip(path, replacements = []) {
  let body = src(path)
    .replace(/^\uFEFF/, '')
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"]\s*$/gm, '')
    .replace(/^export\s+default\s+function\s+/gm, 'function ')
    .replace(/^export\s+function\s+/gm, 'function ')
  for (const [from, to] of replacements) body = body.replace(from, to)
  return transformSync(body, { loader: 'jsx' }).code
}

test('路由表：/change-password 为登录后可访问的独立路径，不新增 hash 路由', () => {
  assert.equal(ROUTES.CHANGE_PASSWORD, '/change-password')
  assert.equal(canAccess(ROUTES.CHANGE_PASSWORD, ROLES.RUNNER), true)
  assert.equal(canAccess(ROUTES.CHANGE_PASSWORD, ROLES.ADMIN), true)
  assert.equal(canAccess(ROUTES.CHANGE_PASSWORD, null), false)
  const app = src('src/App.jsx')
  assert.match(app, /import ChangePassword from '\.\/pages\/ChangePassword'/)
  assert.match(app, /<Route path=\{ROUTES\.CHANGE_PASSWORD\} element=\{<ChangePassword \/>\} \/>/)
  const layout = src('src/components/Layout.jsx')
  assert.match(layout, /pathname === '\/change-password'\) return '修改初始密码 · RacePro'/)
  // 不恢复 #results
  assert.doesNotMatch(src('src/data/roles.js'), /RESULTS/)
})

test('AppContext：session 包含 mustChangePassword，登录/会话/改密后清理均正确处理', () => {
  const appSource = src('src/context/AppContext.jsx')
  assert.match(appSource, /const \[session, setSession\] = useState\(\{ loading: true, username: null, role: null, setup: false, needsReset: false, mustChangePassword: false \}\)/)
  assert.match(appSource, /mustChangePassword: data\?\.mustChangePassword === true/)
  assert.match(appSource, /const finishPasswordChange = useCallback\(\(\) => \{[\s\S]*?setPasswordNotice\('密码已修改，请使用新密码重新登录。'\)/)
})

async function setupAppContext(t, options = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  globalThis.Event = dom.window.Event
  const appCode = strip('src/context/AppContext.jsx', [['export function AppProvider', 'function AppProvider'], ['export function useApp', 'function useApp']])
  const calls = []
  const request = async (path, method = 'GET', data) => {
    calls.push({ path, method, data })
    if (options.request) return options.request(path, method, data)
    if (path === 'auth/session') return Promise.resolve(options.session ?? null)
    if (path === 'auth/login') return Promise.resolve({ username: 'alice', role: 'runner', expires: 0, mustChangePassword: options.mustChangePassword === true })
    return Promise.resolve({})
  }
  const factory = new Function(
    'React', 'createContext', 'useCallback', 'useContext', 'useEffect', 'useRef', 'useState', 'request',
    'emptyProfileDetails', 'avatarSrc', 'fetchProfileDetails', 'loadProfile', 'saveProfile', 'saveProfileDetails',
    'ROLES', 'rememberLoginReturn',
    'MY_RACES_LOCAL_KEY', 'addMyRaceRequest', 'deleteMyRaceRequest', 'getMyRaceMigrationStatus',
    'listMyRacesRequest', 'myRacesErrorMessage', 'normalizeMigrationStatus', 'normalizeMyRaceRecord',
    'normalizeSelectedGroups', 'readLocalLegacyRaces', 'updateMyRaceGroupsRequest',
    `${appCode}; return { AppProvider, useApp }`,
  )
  const { AppProvider, useApp } = factory(
    React, createContext, React.useCallback, React.useContext, React.useEffect, React.useRef, React.useState, request,
    (u) => ({ username: u, nickname: u, avatar: '', avatarKey: '', email: '', bio: '', city: '', gender: '', birthYear: '', phone: '', emergencyContact: '', emergencyPhone: '', shoeSize: '', club: '', sizeTop: '', sizeBottom: '', note: '', raceGoal: '', pbMarathon: '', pbHalf: '', pbTrail: '', createdAt: '', updatedAt: '' }),
    () => '', () => Promise.resolve({}), () => ({}), () => {}, () => Promise.resolve({}),
    ROLES, () => '/',
    'race-assistant-my-races-v1', () => Promise.resolve({}), () => Promise.resolve({}), () => Promise.resolve({ migrated: false, migratedAt: null }),
    () => Promise.resolve([]), (e, fallback) => e?.message || fallback, (v) => v || { migrated: false, migratedAt: null }, (v) => v,
    (v) => (Array.isArray(v) ? v : []), () => [], () => Promise.resolve({}),
  )
  let app = null
  function Probe() {
    app = useApp()
    return null
  }
  const root = createRoot(document.getElementById('root'))
  await act(async () => { root.render(React.createElement(AppProvider, null, React.createElement(Probe))) })
  const flush = async (rounds = 4) => {
    for (let i = 0; i < rounds; i += 1) await act(async () => { await Promise.resolve() })
  }
  await flush()
  let disposed = false
  const dispose = async () => {
    if (disposed) return
    disposed = true
    await act(async () => root.unmount())
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  }
  t.after(dispose)
  return { calls, flush, dispose, get app() { return app } }
}

test('AppContext：会话含 mustChangePassword=true，缺省为 false；登录返回后进入强制改密状态', async (t) => {
  const withFlag = await setupAppContext(t, { session: { username: 'alice', role: 'runner', mustChangePassword: true } })
  assert.equal(withFlag.app.session.mustChangePassword, true)
  await withFlag.dispose()
  const without = await setupAppContext(t, { session: { username: 'bob', role: 'runner' } })
  assert.equal(without.app.session.mustChangePassword, false)
  await without.dispose()
  const logged = await setupAppContext(t, { session: null, mustChangePassword: true })
  await act(async () => { await logged.app.login('alice', 'TempPass-123456') })
  assert.equal(logged.app.session.mustChangePassword, true)
  assert.equal(logged.app.isLoggedIn, true)
})

test('AppContext：finishPasswordChange 清理登录态并留下重新登录提示', async (t) => {
  const ctx = await setupAppContext(t, { session: { username: 'alice', role: 'runner', mustChangePassword: true } })
  await act(async () => { ctx.app.finishPasswordChange() })
  assert.equal(ctx.app.isLoggedIn, false)
  assert.equal(ctx.app.session.username, null)
  assert.equal(ctx.app.session.mustChangePassword, false)
  assert.equal(ctx.app.passwordNotice, '密码已修改，请使用新密码重新登录。')
  await act(async () => { ctx.app.clearPasswordNotice() })
  assert.equal(ctx.app.passwordNotice, '')
})

function loadPasswordForm() {
  const code = strip('src/components/ChangePasswordForm.jsx')
  const PasswordInput = ({ label, ...props }) => React.createElement('input', { ...props, type: 'password', 'data-password-label': label })
  const names = ['React', 'useRef', 'useState', 'changePassword', 'validatePasswordChange', 'PASSWORD_MIN', 'PasswordInput']
  const vals = [React, React.useRef, React.useState, accountApi.changePassword, accountApi.validatePasswordChange, PASSWORD_MIN, PasswordInput]
  return new Function(...names, `${code}; return ChangePasswordForm`)(...vals)
}

const accountApi = await import('../src/data/account.js')

test('修改密码校验规则：缺当前密码 / 少于 12 位 / 新旧相同 / 两次不一致', () => {
  assert.match(validatePasswordChange({ currentPassword: '', newPassword: 'LongEnough-2026', confirmPassword: 'LongEnough-2026' }).currentPassword, /请输入当前密码/)
  assert.match(validatePasswordChange({ currentPassword: 'old', newPassword: 'short', confirmPassword: 'short' }).newPassword, /12 至 256/)
  assert.match(validatePasswordChange({ currentPassword: 'SamePassword-2026', newPassword: 'SamePassword-2026', confirmPassword: 'SamePassword-2026' }).newPassword, /不能与当前密码相同/)
  assert.match(validatePasswordChange({ currentPassword: 'old', newPassword: 'LongEnough-2026', confirmPassword: 'Other-2026xxxx' }).confirmPassword, /不一致/)
  assert.deepEqual(validatePasswordChange({ currentPassword: 'old', newPassword: 'LongEnough-2026', confirmPassword: 'LongEnough-2026' }), {})
})

async function mountForm(t, { onSuccess, requestImpl } = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/settings' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  globalThis.Event = dom.window.Event
  dom.window.requestAnimationFrame = (fn) => { fn(0); return 1 }
  const calls = []
  const original = accountApi.changePassword
  globalThis.fetch = async (url, options) => {
    calls.push([url, options.method, options.body])
    return (requestImpl || (async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ username: null, role: null }) })))(url, options)
  }
  const ChangePasswordForm = loadPasswordForm()
  const root = createRoot(document.getElementById('root'))
  let success = 0
  await act(async () => {
    root.render(React.createElement(ChangePasswordForm, { idPrefix: 'settings-password', onSuccess: () => { success += 1; onSuccess?.() } }))
  })
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
    void original
  })
  const doc = dom.window.document
  const setValue = (id, value) => act(async () => {
    const input = doc.getElementById(id)
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set
    setter.call(input, value)
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
  })
  return {
    dom, doc, calls, setValue,
    get success() { return success },
    submit: async () => {
      await act(async () => {
        doc.querySelector('form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }))
      })
      for (let i = 0; i < 8; i += 1) await act(async () => { await Promise.resolve() })
    },
  }
}

test('修改密码表单：本地校验先拦截（≥12、两次一致），不发送请求', async (t) => {
  const form = await mountForm(t)
  await form.setValue('settings-password-current', 'OldPassword-2026')
  await form.setValue('settings-password-new', 'short')
  await form.setValue('settings-password-confirm', 'short')
  await form.submit()
  assert.equal(form.calls.length, 0)
  assert.match(form.doc.body.textContent, /12 至 256/)
  await form.setValue('settings-password-new', 'LongEnough-2026')
  await form.setValue('settings-password-confirm', 'Different-2026')
  await form.submit()
  assert.equal(form.calls.length, 0)
  assert.match(form.doc.body.textContent, /两次输入的新密码不一致/)
  assert.equal(form.success, 0)
})

test('修改密码表单：提交 POST auth/password body，成功回调一次；后端错误展示在字段', async (t) => {
  let response = { ok: false, status: 401, body: { error: '当前密码错误。' } }
  const form = await mountForm(t, {
    requestImpl: async () => ({ ok: response.ok, status: response.status, headers: { get: () => 'application/json' }, json: async () => response.body }),
  })
  await form.setValue('settings-password-current', 'WrongOld-2026x')
  await form.setValue('settings-password-new', 'LongEnough-2026')
  await form.setValue('settings-password-confirm', 'LongEnough-2026')
  await form.submit()
  assert.equal(form.calls.length, 1)
  assert.equal(form.calls[0][0], '/api/v1/auth/password')
  assert.equal(form.calls[0][1], 'POST')
  assert.deepEqual(JSON.parse(form.calls[0][2]), { currentPassword: 'WrongOld-2026x', newPassword: 'LongEnough-2026' })
  assert.match(form.doc.body.textContent, /当前密码错误/)
  assert.equal(form.success, 0)
  response = { ok: true, status: 200, body: { username: null, role: null } }
  await form.submit()
  assert.equal(form.success, 1, JSON.stringify({ calls: form.calls.length, text: form.doc.body.textContent }))
})

test('Settings 页：登录后展示「修改密码」区块，成功提示重新登录并可打开登录弹窗', () => {
  const settings = src('src/pages/Settings.jsx')
  assert.match(settings, /<ChangePasswordForm idPrefix="settings-password" onSuccess=\{finishPasswordChange\} \/>/)
  assert.match(settings, /修改密码/)
  assert.match(settings, /settings-password-notice/)
  assert.match(settings, /使用新密码重新登录/)
  assert.match(settings, /修改成功后所有设备上的登录会话都会失效/)
  assert.match(settings, /passwordNotice && \(/)
  assert.match(settings, /onClick=\{openLogin\}/)
  // 未登录仍沿用原有的「请先登录」状态，改密后展示提示与重新登录按钮
  assert.match(settings, /<h1>请先登录<\/h1>/)
  assert.match(settings, /passwordNotice\s*\n\s*\? <p className="settings-password-notice" role="status">\{passwordNotice\}<\/p>/)
  assert.match(settings, /\{passwordNotice \? '使用新密码登录' : '登录'\}/)
  // 强制改密期间指向 /change-password
  assert.match(settings, /session\.mustChangePassword/)
  assert.match(settings, /to="\/change-password"/)
})

test('登录弹窗：新增「忘记密码？请联系管理员」静态文案，不发送任何请求', () => {
  const dialog = src('src/components/LoginDialog.jsx')
  assert.match(dialog, /<p className="login-forgot">忘记密码？请联系管理员<\/p>/)
  assert.doesNotMatch(dialog, /忘记密码[\s\S]{0,120}(request|fetch)\(/)
  // 依然保持原有登录提交逻辑
  assert.match(dialog, /const data = await login\(username\.trim\(\), password\)/)
})

test('强制改密页：mustChangePassword 时展示不可跳过的改密表单并引导清理登录态', () => {
  const page = src('src/pages/ChangePassword.jsx')
  assert.match(page, /请先修改初始密码/)
  assert.match(page, /if \(!session\.mustChangePassword\)/)
  assert.match(page, /<ChangePasswordForm/)
  assert.match(page, /onSuccess=\{finishPasswordChange\}/)
  assert.match(page, /完成修改前无法使用其他功能/)
  // 用外部路径与刷新后仍有效：状态来自会话而非临时变量
  assert.match(page, /session\.mustChangePassword/)
})

test('Layout：强制改密期间阻断其他导航并引导回 /change-password', () => {
  const layout = src('src/components/Layout.jsx')
  assert.match(layout, /const forcedChange = Boolean\(session\?\.username\) && session\?\.mustChangePassword === true/)
  assert.match(layout, /if \(forcedChange && !onChangePasswordRoute\) navigate\('\/change-password', \{ replace: true \}\)/)
  assert.match(layout, /password-block-overlay/)
  assert.match(layout, /请先修改初始密码/)
  assert.match(layout, /to="\/change-password"/)
})

test('AdminApp 密码页改密后清理与提示保持既有行为', () => {
  const adminApp = src('src/admin/AdminApp.jsx')
  assert.match(adminApp, /密码已更新，请使用新密码登录。/)
  assert.match(adminApp, /window\.dispatchEvent\(new Event\('unauthorized'\)\)/)
})
