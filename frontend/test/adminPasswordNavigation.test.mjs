// 管理员改密后通过 Router 导航回到 /admin，重新登录应落在赛事列表而不是停留在修改密码页。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const bootstrap = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/admin/password' })
globalThis.window = bootstrap.window
globalThis.document = bootstrap.window.document
const React = await import('react')
const { act } = React
const { createRoot } = await import('react-dom/client')
const { MemoryRouter, Route, Routes, useLocation } = await import('react-router-dom')

const adminSource = readFileSync(new URL('../src/admin/AdminApp.jsx', import.meta.url), 'utf8')
const code = transformSync(
  adminSource
    .replace(/^import .*$/gm, '')
    .replace('export default function AdminApp', 'function AdminApp'),
  { loader: 'jsx' },
).code

const ROLES = { ADMIN: 'admin', RUNNER: 'runner' }
const Icon = () => null
const PasswordInput = (props) => React.createElement('input', { ...props, type: 'password' })
const Password = ({ onChanged }) => React.createElement(
  'section',
  { 'data-testid': 'password-page' },
  React.createElement('button', { type: 'button', id: 'change-password-done', onClick: onChanged }, '完成改密'),
)
const DataMaintenance = () => React.createElement('section', { 'data-testid': 'races-list' }, '赛事列表')
const NewRace = () => React.createElement('section', { 'data-testid': 'new-race' })
const AiImportKey = () => React.createElement('section', { 'data-testid': 'ai-key' })
const Accounts = () => React.createElement('section', { 'data-testid': 'accounts' })
const Reviews = () => React.createElement('section', { 'data-testid': 'reviews' })

const AdminApp = new Function(
  'React', 'useState', 'useEffect', 'useRef', 'useId',
  'Routes', 'Route', 'Navigate', 'Link', 'useLocation', 'useNavigate',
  'Password', 'PasswordInput', 'request', 'IconLogo', 'IconShield', 'IconEdit', 'IconDatabase', 'IconLogout', 'IconExternal',
  'ROLES', 'avatarInitial', 'avatarSrc', 'fetchProfile',
  'DataMaintenance', 'NewRace', 'AiImportKey', 'Accounts', 'Reviews',
  `${code}; return AdminApp`,
)(
  React, React.useState, React.useEffect, React.useRef, React.useId,
  Routes, Route,
  (await import('react-router-dom')).Navigate,
  (await import('react-router-dom')).Link,
  useLocation,
  (await import('react-router-dom')).useNavigate,
  Password, PasswordInput,
  (...args) => globalThis.__adminRequest(...args),
  Icon, Icon, Icon, Icon, Icon, Icon,
  ROLES, (profile, username) => (profile?.nickname || username || '?').slice(0, 1), (v) => v || '',
  async () => ({ nickname: '管理员', avatar: '' }),
  DataMaintenance, NewRace, AiImportKey, Accounts, Reviews,
)

test('管理员改密 → 重新登录后落在赛事列表（/admin）而不是修改密码页', async (t) => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/admin/password' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  globalThis.FormData = dom.window.FormData
  globalThis.Event = dom.window.Event
  let loggedIn = false
  const calls = []
  globalThis.__adminRequest = async (path, method = 'GET') => {
    calls.push([path, method])
    if (path === 'auth/session') {
      return loggedIn
        ? { username: 'admin', role: 'admin', setup: false, needsReset: false, expires: 0 }
        : { username: null, role: null, setup: false, needsReset: false, readOnly: false }
    }
    if (path === 'auth/login') {
      loggedIn = true
      return { username: 'admin', role: 'admin', setup: false, needsReset: false, expires: 0 }
    }
    return {}
  }
  function LocationProbe() {
    const loc = useLocation()
    return React.createElement('output', { id: 'location' }, loc.pathname)
  }
  const root = createRoot(document.getElementById('root'))
  const flush = async () => {
    await act(async () => {
      for (let i = 0; i < 8; i += 1) await Promise.resolve()
    })
  }
  await act(async () => {
    root.render(React.createElement(
      MemoryRouter,
      { initialEntries: ['/admin/password'] },
      React.createElement(
        Routes,
        null,
        React.createElement(Route, { path: '/admin/*', element: React.createElement(AdminApp) }),
      ),
      React.createElement(LocationProbe),
    ))
  })
  await flush()
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.FormData
    delete globalThis.Event
    delete globalThis.__adminRequest
  })

  // 初始未登录 → 管理员登录
  assert.match(document.body.textContent, /管理员登录/)
  await act(async () => {
    document.querySelector('form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }))
  })
  await flush()
  assert.equal(document.getElementById('location').textContent, '/admin/password')
  assert.ok(document.querySelector('[data-testid="password-page"]'))

  // 改密成功：Router 导航到 /admin，并清空会话显示登录页
  await act(async () => { document.getElementById('change-password-done').click() })
  await flush()
  assert.equal(document.getElementById('location').textContent, '/admin')
  assert.match(document.body.textContent, /密码已更新，请使用新密码登录/)
  assert.equal(document.querySelector('[data-testid="password-page"]'), null)

  // 用新密码重新登录：落在赛事列表
  await act(async () => {
    document.querySelector('form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }))
  })
  await flush()
  assert.equal(document.getElementById('location').textContent, '/admin')
  assert.ok(document.querySelector('[data-testid="races-list"]'))
  assert.equal(document.querySelector('[data-testid="password-page"]'), null)
  assert.equal(calls.some(([path]) => path === 'auth/password'), false)
})
