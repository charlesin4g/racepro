// 移动端骨架的源码契约测试（node --test 不加载 JSX）：4 tab、新路由、账号菜单入口、mustChangePassword 守卫。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const readSource = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

test('底部导航 4 项：越野赛 / 马拉松 / 训练 / 我的赛事（训练在我的赛事之前）', () => {
  const source = readSource('components/MobileBottomBar.jsx')
  const block = /export const ITEMS = \[([\s\S]*?)\n\]/.exec(source)?.[1] || ''
  const values = [...block.matchAll(/value: '([^']+)'/g)].map((m) => m[1])
  assert.deepEqual(values, ['trail', 'marathon', 'training', 'saved'])
  assert.match(block, /label: '训练'/)
  assert.match(block, /icon: <IconTraining \/>/)
  assert.doesNotMatch(source, /ITEMS\.length === 3|selectedIndex \* 3|length - 3/)
  // tab 宽度与命中槽位按 ITEMS.length 参数化，不写死 3 项
  assert.match(source, /style=\{\{ '--mobile-tab-count': ITEMS\.length \}\}/)
  const css = readSource('mobile.css')
  assert.match(css, /--lg-tab-width: calc\([\s\S]*?\/ var\(--mobile-tab-count, 4\)/)
  assert.doesNotMatch(css, /--mobile-dock-search-space - 2 \* var\(--lg-tab-inset\)\) \/ 3/)
})

test('赛事列表与我的赛事处理训练 tab → /training', () => {
  const list = readSource('pages/MobileRaceList.jsx')
  assert.match(list, /value === 'training'\)\s*navigate\('\/training'\)/)
  const mine = readSource('pages/MobileMyRaces.jsx')
  assert.match(mine, /if \(value === 'training'\)/)
  assert.match(mine, /navigate\('\/training'\)/)
})

test('App 路由包含全部新增路由与占位组件', () => {
  const app = readSource('App.jsx')
  for (const route of [
    'path="/"',
    'path="/register"',
    'path="/login"',
    'path="/my-races"',
    'path="/my-races/:raceId"',
    'path="/training"',
    'path="/data-migration"',
    'path="/races/:id"',
    'path="/gear"',
    'path="/gear/:id"',
    'path="/profile"',
    'path="/settings"',
    'path="/change-password"',
    'path="/releases"',
    'path="*"',
  ]) {
    assert.ok(app.includes(route), `缺少路由 ${route}`)
  }
  assert.match(app, /import MobileProfile from '\.\/pages\/MobileProfile'/)
  assert.match(app, /import MobileSettings from '\.\/pages\/MobileSettings'/)
  assert.match(app, /import MobileChangePassword from '\.\/pages\/MobileChangePassword'/)
  assert.match(app, /import MobileTraining from '\.\/pages\/MobileTraining'/)
  assert.match(app, /<Route path="\/training" element=\{<MobileTraining \/>\} \/>/)
  assert.doesNotMatch(app, /MobileTrainingPlaceholder/)
  assert.match(app, /import MobileMyRaceDetail from '\.\/pages\/MobileMyRaceDetail'/)
  assert.match(app, /<Route path="\/my-races\/:raceId" element=\{<MobileMyRaceDetail \/>\} \/>/)
  assert.doesNotMatch(app, /MobileMyRaceDetailPlaceholder/)
  assert.match(readSource('pages/MobileMyRaceDetail.jsx'), /aria-label="个人赛事详情"/)
  assert.match(app, /import MobileGear from '\.\/pages\/MobileGear'/)
  assert.match(app, /import MobileGearDetail from '\.\/pages\/MobileGearDetail'/)
  assert.match(app, /<Route path="\/gear" element=\{<MobileGear \/>\} \/>/)
  assert.match(app, /<Route path="\/gear\/:id" element=\{<MobileGearDetail \/>\} \/>/)
  assert.doesNotMatch(app, /MobileGearPlaceholder/)
  assert.match(readSource('pages/MobileGear.jsx'), /aria-label="装备管理"/)
  assert.match(app, /import MobileReleases from '\.\/pages\/MobileReleases'/)
  assert.match(app, /<Route path="\/releases" element=\{<MobileReleases \/>\} \/>/)
  assert.doesNotMatch(app, /MobileReleasesPlaceholder/)
  assert.match(readSource('pages/MobileReleases.jsx'), /aria-label="版本说明"/)
})

test('账号菜单：登录后包含个人资料/装备管理/设置/版本说明并保留迁移与退出', () => {
  const source = readSource('components/MobileAccountMenu.jsx')
  for (const [label, path] of [
    ['个人资料', '/profile'],
    ['装备管理', '/gear'],
    ['设置', '/settings'],
    ['版本说明', '/releases'],
  ]) {
    assert.ok(source.includes(`navigate('${path}')`), `缺少 ${label} → ${path}`)
    assert.match(source, new RegExp(`>\\s*${label}\\s*<`))
  }
  assert.match(source, /本地数据迁移/)
  assert.match(source, /退出登录/)
  assert.match(source, /href="\/admin\/"/)
  assert.match(source, /role="menuitem"/)
})

test('auth.jsx 会话包含 mustChangePassword，登录 403 与登出/注册重置', () => {
  const source = readSource('auth.jsx')
  assert.match(source, /mustChangePassword: false/)
  assert.match(source, /mustChangePassword: data\.mustChangePassword === true/)
  assert.match(source, /error\?\.status === 403 && error\?\.code === 'must_change_password'/)
  assert.match(source, /mustChangePassword: true/)
  assert.match(source, /auth\/password/)
  assert.match(source, /export function useMobileAuth/)
})

test('MobileLayout mustChangePassword 守卫：除 /change-password 与 /login 外重定向', () => {
  const source = readSource('components/MobileLayout.jsx')
  assert.match(source, /session\.mustChangePassword === true/)
  assert.match(source, /pathname !== '\/change-password'/)
  assert.match(source, /pathname !== '\/login'/)
  assert.match(source, /<Navigate to="\/change-password" replace \/>/)
})

test('登录与注册页包含忘记密码提示，登录页处理强制改密错误', () => {
  const login = readSource('pages/MobileLoginPage.jsx')
  assert.ok(login.includes('忘记密码？请联系管理员'))
  assert.match(login, /err\?\.code === 'must_change_password'/)
  assert.match(login, /navigate\('\/change-password'/)
  const register = readSource('pages/MobileRegisterPage.jsx')
  assert.ok(register.includes('忘记密码？请联系管理员'))
})

test('api.jsx requestMultipart：Web FormData（不设 Content-Type）+ 原生 formData', () => {
  const source = readSource('api.jsx')
  assert.match(source, /export async function requestMultipart\(path, \{ method = 'POST', file, field = 'file', fields, signal \} = \{\}\)/)
  assert.match(source, /const body = new FormData\(\)/)
  assert.match(source, /dataType: 'formData'/)
  assert.match(source, /buildMultipartHeaders\(\{ file, fields, native: false \}\)/)
  assert.match(source, /buildMultipartHeaders\(\{ file, fields, native: true \}\)/)
  assert.match(source, /error\.code = code/)
  // 现有 JSON 路径保持
  assert.match(source, /export async function request\(path, \{ method = 'GET', data, signal \} = \{\}\)/)
  assert.match(source, /isRaceListPath\(path\)/)
})
