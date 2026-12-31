import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import React, { act, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ROLES, ROUTES } from '../src/data/roles.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

function stripAndTransform(path, replacements) {
  let source = readFileSync(new URL(path, import.meta.url), 'utf8')
  source = source.replace(/^import .*$/gm, '')
  for (const [from, to] of replacements) source = source.replace(from, to)
  return transformSync(source, { loader: 'jsx' }).code
}

const registerCode = stripAndTransform('../src/pages/RegisterPage.jsx', [
  ['export default function RegisterPage', 'function RegisterPage'],
])
const guardCode = stripAndTransform('../src/components/RequireRole.jsx', [
  ['export default function RequireRole', 'function RequireRole'],
  ['export function GuestOnly', 'function GuestOnly'],
])
const appContextSource = readFileSync(new URL('../src/context/AppContext.jsx', import.meta.url), 'utf8')
const Icon = () => null

function makeLink() {
  return function Link({ to, children, ...rest }) {
    return React.createElement('a', { href: to, ...rest }, children)
  }
}

function makePasswordInput() {
  return function PasswordInput({ label, ...props }) {
    return React.createElement('input', { ...props, type: 'password', 'data-password-label': label })
  }
}

async function setupRegister(t, options = {}) {
  const dom = new JSDOM(`<!doctype html><html><body>
    <div id="app">
      <header><button id="register-trigger" class="nav-register-btn">注册</button><a href="/#races">赛事广场</a></header>
      <main id="main"><div id="root"></div></main>
      <footer id="site-footer">页脚</footer>
    </div>
    <script id="app-script"></script>
  </body></html>`, { url: 'http://localhost/#register' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const calls = { log: [], navigate: [], openLogin: 0, clear: 0, register: 0, validate: 0 }
  let app = {
    register: options.register || (async () => { calls.register += 1; return {} }),
    role: ROLES.RUNNER,
    openLogin: () => { calls.openLogin += 1; calls.log.push('openLogin') },
    clearRegisterTransition: () => { calls.clear += 1 },
  }
  const navigate = (...args) => {
    calls.navigate.push(args)
    calls.log.push(`navigate:${args[0]}${args[1]?.replace ? ':replace' : ''}`)
  }
  const useApp = () => app
  const useNavigate = () => navigate
  const validateRegistration = () => { calls.validate += 1; return {} }
  const RegisterPage = new Function(
    'React', 'useEffect', 'useRef', 'useState', 'Link', 'useNavigate',
    'IconShield', 'IconX', 'useApp', 'ROLES', 'ROUTES', 'validateRegistration', 'PasswordInput',
    `${registerCode}; return RegisterPage`,
  )(
    React, useEffect, useRef, useState, makeLink(), useNavigate,
    Icon, Icon, useApp, ROLES, ROUTES, validateRegistration, makePasswordInput(),
  )
  const realSetTimeout = dom.window.setTimeout.bind(dom.window)
  const realClearTimeout = dom.window.clearTimeout.bind(dom.window)
  let profileTimer = null
  dom.window.setTimeout = (fn, ms, ...args) => {
    if (ms === 900) { profileTimer = fn; return 4242 }
    return realSetTimeout(fn, ms, ...args)
  }
  dom.window.clearTimeout = (id) => {
    if (id === 4242) { profileTimer = null; return }
    realClearTimeout(id)
  }
  const trigger = document.getElementById('register-trigger')
  trigger.focus()
  const root = createRoot(document.getElementById('root'))
  await act(async () => root.render(React.createElement(RegisterPage)))
  await act(async () => { await new Promise((resolve) => realSetTimeout(resolve, 10)) })
  let unmounted = false
  const unmount = async () => {
    if (unmounted) return
    unmounted = true
    await act(async () => root.unmount())
  }
  t.after(async () => {
    await unmount()
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })
  return {
    dom, calls, app, root, trigger, unmount,
    dialog: () => document.querySelector('[role="dialog"]'),
    button: (text) => [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === text),
    fireProfileTimer: () => act(async () => { profileTimer?.() }),
    hasProfileTimer: () => Boolean(profileTimer),
  }
}

test('注册模态：对话语义、背景 inert/滚动锁、初始焦点与 Tab 循环', async (t) => {
  const ui = await setupRegister(t)
  const dialog = ui.dialog()
  assert.ok(dialog)
  assert.equal(dialog.getAttribute('aria-modal'), 'true')
  assert.equal(dialog.getAttribute('aria-labelledby'), 'register-title')
  assert.equal(document.getElementById('register-title').textContent, '注册跑者账号')
  assert.equal(document.activeElement, document.getElementById('register-username'))
  const header = document.querySelector('header')
  const footer = document.getElementById('site-footer')
  assert.equal(header.hasAttribute('inert'), true)
  assert.equal(header.getAttribute('aria-hidden'), 'true')
  assert.equal(footer.hasAttribute('inert'), true)
  assert.equal(footer.getAttribute('aria-hidden'), 'true')
  assert.equal(document.getElementById('app-script').hasAttribute('inert'), false)
  assert.equal(document.body.style.overflow, 'hidden')
  assert.equal(document.documentElement.style.overflow, 'hidden')

  const controls = [...dialog.querySelectorAll('button:not([disabled]), a[href], input:not([disabled])')]
  const first = controls[0]
  const last = controls[controls.length - 1]
  last.focus()
  await act(async () => {
    document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
  })
  assert.equal(document.activeElement, first)
  first.focus()
  await act(async () => {
    document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }))
  })
  assert.equal(document.activeElement, last)
  document.getElementById('register-trigger').focus()
  await act(async () => {
    document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
  })
  assert.equal(document.activeElement, first)
})

test('注册模态：Esc 关闭并归还触发器焦点、恢复背景 inert 与滚动', async (t) => {
  const ui = await setupRegister(t)
  const header = document.querySelector('header')
  assert.equal(header.hasAttribute('inert'), true)
  await act(async () => {
    document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  })
  assert.deepEqual(ui.calls.navigate, [['/']])
  await ui.unmount()
  assert.equal(document.activeElement, ui.trigger)
  assert.equal(header.hasAttribute('inert'), false)
  assert.equal(header.getAttribute('aria-hidden'), null)
  assert.equal(document.getElementById('site-footer').hasAttribute('inert'), false)
  assert.equal(document.body.style.overflow, '')
  assert.equal(document.documentElement.style.overflow, '')
})

test('注册模态：返回登录先退出注册路由再打开登录，不叠加两个模态', async (t) => {
  const ui = await setupRegister(t)
  await act(async () => ui.button('已有账号？返回登录').click())
  assert.deepEqual(ui.calls.log, ['navigate:/:replace', 'openLogin'])
  assert.deepEqual(ui.calls.navigate, [['/', { replace: true }]])
  await ui.unmount()
  assert.notEqual(document.activeElement, ui.trigger)
})

test('注册成功：保留状态提示并聚焦，文案与目标均为个人中心，卸载时清理过渡标记', async (t) => {
  const ui = await setupRegister(t)
  await act(async () => {
    document.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
  })
  await act(async () => { await Promise.resolve() })
  const banner = document.querySelector('.register-success')
  assert.ok(banner)
  assert.equal(banner.getAttribute('role'), 'status')
  assert.match(banner.textContent, /注册成功/)
  assert.match(banner.textContent, /个人中心/)
  assert.doesNotMatch(banner.textContent, /赛事广场/)
  assert.equal(document.activeElement, banner)
  assert.equal(ui.button('注册并登录').disabled, true)
  assert.equal(ui.button('已有账号？返回登录').disabled, true)
  assert.equal(ui.hasProfileTimer(), true)
  await ui.fireProfileTimer()
  assert.deepEqual(ui.calls.navigate, [['/profile']])
  assert.equal(ui.calls.clear, 0)
  await ui.unmount()
  assert.equal(ui.calls.clear, 1)
})

test('注册冲突按 409 状态定位到账号字段并聚焦，其它错误仍落到顶部横幅', async (t) => {
  const conflict = await setupRegister(t, {
    register: async () => {
      throw Object.assign(new Error('账号不可用或注册受限，请更换账号或稍后重试。'), { status: 409 })
    },
  })
  await act(async () => {
    document.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
  })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  const fieldError = document.getElementById('register-username-error')
  assert.ok(fieldError)
  assert.equal(fieldError.getAttribute('role'), 'alert')
  assert.match(fieldError.textContent, /账号不可用/)
  assert.equal(document.getElementById('register-username').getAttribute('aria-invalid'), 'true')
  assert.equal(document.activeElement, document.getElementById('register-username'))
  assert.equal(document.querySelector('.register-overlay .success-banner.error'), null)
  await conflict.unmount()

  const other = await setupRegister(t, {
    register: async () => {
      throw Object.assign(new Error('注册尝试过于频繁，请一分钟后重试。'), { status: 429 })
    },
  })
  await act(async () => {
    document.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
  })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  assert.equal(document.getElementById('register-username-error'), null)
  const banner = document.querySelector('.register-overlay .success-banner.error')
  assert.ok(banner)
  assert.match(banner.textContent, /注册尝试过于频繁/)
  await other.unmount()
})

test('GuestOnly：注册成功过渡期间渲染注册页，否则按角色给出正确入口与说明', async () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  let state = { session: { loading: false }, isLoggedIn: true, role: ROLES.RUNNER, registerTransition: false }
  const { GuestOnly } = new Function(
    'React', 'Link', 'IconAlert', 'IconArrowRight', 'IconShield', 'useApp', 'ROLES', 'ROUTES',
    `${guardCode}; return { GuestOnly }`,
  )(React, makeLink(), Icon, Icon, Icon, () => state, ROLES, ROUTES)
  const root = createRoot(document.getElementById('root'))
  try {
    await act(async () => root.render(React.createElement(GuestOnly, null, React.createElement('div', { id: 'register-child' }, '注册页'))))
    assert.equal(document.getElementById('register-child'), null)
    assert.match(document.body.textContent, /已登录，无需注册/)
    const runnerLink = document.querySelector('a.btn.primary')
    assert.equal(runnerLink.getAttribute('href'), ROUTES.MY_RACES)
    assert.match(runnerLink.textContent, /前往我的赛事/)

    state = { ...state, registerTransition: true }
    await act(async () => root.render(React.createElement(GuestOnly, null, React.createElement('div', { id: 'register-child' }, '注册页'))))
    assert.ok(document.getElementById('register-child'))

    state = { session: { loading: false }, isLoggedIn: true, role: ROLES.ADMIN, registerTransition: false }
    await act(async () => root.render(React.createElement(GuestOnly, null, React.createElement('div', { id: 'register-child' }, '注册页'))))
    const adminLink = document.querySelector('a.btn.primary')
    assert.equal(adminLink.getAttribute('href'), ROUTES.ADMIN)
    assert.match(adminLink.textContent, /前往赛事管理后台/)

    state = { session: { loading: false }, isLoggedIn: false, role: '', registerTransition: false }
    await act(async () => root.render(React.createElement(GuestOnly, null, React.createElement('div', { id: 'register-child' }, '注册页'))))
    assert.ok(document.getElementById('register-child'))
  } finally {
    await act(async () => root.unmount())
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  }
})

test('AppContext 注册成功后先标记过渡并关闭登录弹窗', () => {
  assert.match(appContextSource, /const \[registerTransition, setRegisterTransition\] = useState\(false\)/)
  assert.match(appContextSource, /setRegisterTransition\(true\)\s*\n\s*applySession\(data\)\s*\n\s*setLoginOpen\(false\)/)
  assert.match(appContextSource, /registerTransition,\s*\n?\s*clearRegisterTransition/)
})
