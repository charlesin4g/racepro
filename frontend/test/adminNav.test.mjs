import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const layout = readFileSync(new URL('../src/components/Layout.jsx', import.meta.url), 'utf8')
const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8')
const adminApp = readFileSync(new URL('../src/admin/AdminApp.jsx', import.meta.url), 'utf8')
const adminMain = readFileSync(new URL('../admin/main.jsx', import.meta.url), 'utf8')

test('顶部“赛事管理”Tab 使用 SPA 内导航，不再整页刷新', () => {
  assert.doesNotMatch(layout, /<a href="\/admin\/"/)
  assert.match(layout, /<Link to="\/admin"/)
  assert.match(layout, /onAdminRoute/)
  assert.match(layout, /nav-link\$\{onAdminRoute \? ' active' : ''\}/)
})

test('主应用通过懒加载路由挂载管理后台，而不是整页链接', () => {
  assert.match(app, /lazy\(\(\) => import\('\.\/admin\/AdminApp'\)\)/)
  assert.match(app, /path="\/admin\/\*"/)
  assert.match(app, /<AdminApp embedded \/>/)
})

test('独立 /admin/ 入口复用同一份 AdminApp，不维护第二份实现', () => {
  assert.match(adminMain, /import AdminApp from '\.\.\/src\/admin\/AdminApp'/)
  assert.doesNotMatch(adminMain, /function Admin\(/)
  assert.match(adminMain, /path="\/admin\/\*"/)
})

test('AdminApp 内部链接使用绝对的 /admin 前缀，兼容独立与内嵌两种挂载方式', () => {
  assert.doesNotMatch(adminApp, /to="\/"/)
  assert.doesNotMatch(adminApp, /Navigate to="\/"/)
  assert.match(adminApp, /to="\/admin"/)
  assert.match(adminApp, /to="\/admin\/password"/)
  assert.match(adminApp, /to="\/admin\/ai-import-key"/)
})

test('管理后台顶部导航移除“赛事管理”品牌块，保留个人菜单', () => {
  const header = adminApp.match(/<header\b[^>]*>[\s\S]*?<\/header>/)?.[0] || ''
  assert.doesNotMatch(header, /赛事管理/)
  assert.doesNotMatch(header, /className="brand"/)
  assert.match(header, /className="wrap nav manage"/)
  assert.match(header, /<AdminAccountMenu username=\{session\.username\} logout=\{logout\} \/>/)
})
