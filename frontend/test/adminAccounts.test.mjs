import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import {
  auditLogPath,
  fetchAccounts,
  fetchAuditLog,
  formatAccountCreated,
  normalizeAccountList,
  normalizeAuditLog,
  resetAccountPassword,
  resetPasswordPath,
} from '../src/data/account.js'
import { auditActionLabel } from '../src/data/raceSources.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const src = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const accountApi = await import('../src/data/account.js')
const sourcesApi = await import('../src/data/raceSources.js')
function loadConfirmDialog() {
  const raw = src('src/components/ConfirmDialog.jsx')
  const body = raw
    .replace(/^import[\s\S]*?from ['"][^'"]+['"]\s*$/gm, '')
    .replace('export default function ConfirmDialog', 'function ConfirmDialog')
  const code = transformSync(body, { loader: 'jsx' }).code
  const Icon = () => null
  return new Function('React', 'useEffect', 'useRef', 'createPortal', 'IconAlert', `${code}; return ConfirmDialog`)(
    React, React.useEffect, React.useRef, (node) => node, Icon,
  )
}

const ConfirmDialog = loadConfirmDialog()

const accountsPayload = {
  accounts: [
    { id: 'u-1', username: 'runner1', nickname: '山野跑者', role: 'runner', createdAt: '2026-12-01T08:30:00.000Z', mustChangePassword: true },
    { id: 'u-2', username: 'runner2', nickname: '', role: 'runner', createdAt: '2026-11-20T02:00:00.000Z', mustChangePassword: false },
  ],
}
const auditPayload = {
  entries: [
    { id: 3, actor: 'admin', action: 'password_reset', targetUserId: 'u-1', targetUsername: 'runner1', detail: { mustChangePassword: true }, createdAt: '2026-12-31T03:00:00.000Z' },
    { id: 2, actor: 'admin', action: 'review_hide', targetUserId: null, targetUsername: '', detail: { reviewId: 9 }, createdAt: '2026-12-30T03:00:00.000Z' },
  ],
  total: 2, limit: 20, offset: 0,
}

test('数据层：账号列表/重置/审计路径与归一化', () => {
  const list = normalizeAccountList(accountsPayload)
  assert.equal(list.length, 2)
  assert.deepEqual(list[0], {
    id: 'u-1', username: 'runner1', nickname: '山野跑者', role: 'runner',
    createdAt: '2026-12-01T08:30:00.000Z', mustChangePassword: true,
  })
  assert.equal(list[1].mustChangePassword, false)
  assert.equal(normalizeAccountList(null).length, 0)
  assert.equal(resetPasswordPath('u-1'), 'admin/accounts/u-1/reset-password')
  assert.equal(resetPasswordPath('a/b'), 'admin/accounts/a%2Fb/reset-password')
  assert.equal(auditLogPath({ limit: 20, offset: 40 }), 'admin/audit-log?limit=20&offset=40')
  assert.equal(auditLogPath(), 'admin/audit-log?limit=20&offset=0')
  const log = normalizeAuditLog(auditPayload)
  assert.equal(log.entries[0].action, 'password_reset')
  assert.equal(log.entries[0].targetUsername, 'runner1')
  assert.equal(log.total, 2)
  assert.equal(auditActionLabel('password_reset'), '重置跑者密码')
  assert.equal(auditActionLabel('review_hide'), '隐藏跑者评价')
  assert.equal(auditActionLabel('review_restore'), '恢复跑者评价')
  assert.equal(auditActionLabel('other'), 'other')
  assert.match(formatAccountCreated('2026-12-01T08:30:00.000Z'), /^2026-12-(01|02) \d{2}:\d{2}$/)
  assert.equal(formatAccountCreated(''), '—')
  assert.equal(formatAccountCreated('not-a-date'), 'not-a-date')
})

test('数据层：接口路径与 HTTP 错误带 status', async () => {
  const calls = []
  globalThis.window = { dispatchEvent() {} }
  globalThis.fetch = async (url, options) => {
    calls.push([url, options.method, options.body])
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => accountsPayload }
  }
  const accounts = await fetchAccounts()
  assert.equal(calls[0][0], '/api/v1/admin/accounts')
  assert.equal(accounts.length, 2)
  globalThis.fetch = async (url, options) => {
    calls.push([url, options.method])
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ userId: 'u-1', username: 'runner1', temporaryPassword: 'TempPass-123456', mustChangePassword: true }) }
  }
  const issued = await resetAccountPassword('u-1')
  assert.equal(calls.at(-1)[0], '/api/v1/admin/accounts/u-1/reset-password')
  assert.equal(calls.at(-1)[1], 'POST')
  assert.equal(issued.temporaryPassword, 'TempPass-123456')
  assert.equal(issued.mustChangePassword, true)
  globalThis.fetch = async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => auditPayload })
  const log = await fetchAuditLog({ limit: 20, offset: 0 })
  assert.equal(log.entries[0].action, 'password_reset')
  globalThis.fetch = async () => ({ ok: false, status: 403, headers: { get: () => 'application/json' }, json: async () => ({ error: '需要管理员权限。' }) })
  await assert.rejects(() => fetchAccounts(), (error) => error.status === 403 && /权限/.test(error.message))
  delete globalThis.window
  delete globalThis.fetch
})

function loadPagination() {
  const raw = src('src/admin/Pagination.jsx')
  const body = raw.replace(/^import[\s\S]*?from ['"][^'"]+['"]\s*$/gm, '').replace('export default function Pagination', 'function Pagination')
  const code = transformSync(body, { loader: 'jsx' }).code
  return new Function('React', 'useEffect', 'useRef', `${code}; return Pagination`)(React, React.useEffect, React.useRef)
}
const Pagination = loadPagination()

function loadAccounts() {
  const raw = src('admin/Accounts.jsx')
  const body = raw.replace(/^import[\s\S]*?from ['"][^'"]+['"]\s*$/gm, '').replace('export default function Accounts', 'function Accounts')
  const code = transformSync(body, { loader: 'jsx' }).code
  const Icon = () => null
  const names = [
    'React', 'useEffect', 'useRef', 'useState',
    'fetchAccounts', 'fetchAuditLog', 'formatAccountCreated', 'resetAccountPassword', 'AUDIT_DEFAULT_LIMIT',
    'auditActionLabel', 'ConfirmDialog', 'Pagination', 'IconRefresh', 'IconShield', 'IconUsers', 'IconEdit',
  ]
  const vals = [
    React, React.useEffect, React.useRef, React.useState,
    accountApi.fetchAccounts, accountApi.fetchAuditLog, accountApi.formatAccountCreated,
    accountApi.resetAccountPassword, accountApi.AUDIT_DEFAULT_LIMIT,
    sourcesApi.auditActionLabel, ConfirmDialog, Pagination, Icon, Icon, Icon, Icon,
  ]
  return new Function(...names, `${code}; return { Accounts, AuditLog }`)(...vals)
}

const { Accounts, AuditLog } = loadAccounts()

function deferred() {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

async function setupAccounts(t, { requestImpl } = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/admin/accounts' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  globalThis.Event = dom.window.Event
  const calls = []
  globalThis.fetch = (url, options) => {
    calls.push([url, options.method])
    return requestImpl ? requestImpl(url, options) : Promise.resolve({
      ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => accountsPayload,
    })
  }
  const root = createRoot(document.getElementById('root'))
  await act(async () => { root.render(React.createElement(Accounts)) })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })
  return {
    dom, calls,
    doc: dom.window.document,
    flush: async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) },
    button: (text) => [...dom.window.document.querySelectorAll('button')].find((node) => node.textContent.trim().includes(text)),
  }
}

test('/admin/accounts 路由与导航注册（同一 AdminApp，独立与内嵌共用）', () => {
  const adminApp = src('src/admin/AdminApp.jsx')
  assert.match(adminApp, /import Accounts from '\.\.\/\.\.\/admin\/Accounts'/)
  assert.match(adminApp, /<Route path="accounts" element=\{<Accounts \/>\} \/>/)
  assert.match(adminApp, /to="\/admin\/accounts"/)
  assert.match(adminApp, /current = '账号管理'/)
  const main = src('admin/main.jsx')
  assert.match(main, /path="\/admin\/\*"/)
})

test('账号管理页：渲染用户名/昵称/角色/创建时间/待改密，并加载审计记录', async (t) => {
  const ui = await setupAccounts(t, {
    requestImpl: async (url) => {
      if (url.startsWith('/api/v1/admin/accounts')) {
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => accountsPayload }
      }
      if (url.startsWith('/api/v1/admin/audit-log')) {
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => auditPayload }
      }
      return { ok: false, status: 404, headers: { get: () => 'application/json' }, json: async () => ({ error: 'not found' }) }
    },
  })
  assert.ok(ui.calls.some(([url]) => url === '/api/v1/admin/accounts'))
  assert.ok(ui.calls.some(([url]) => url.startsWith('/api/v1/admin/audit-log?limit=20&offset=0')))
  const rows = [...ui.doc.querySelectorAll('tbody tr')]
  assert.ok(rows.length >= 2)
  const runnerRow = rows.find((row) => row.textContent.includes('runner1'))
  assert.ok(runnerRow)
  assert.match(runnerRow.textContent, /山野跑者/)
  assert.match(runnerRow.textContent, /跑者/)
  assert.match(runnerRow.textContent, /待改密/)
  const normalRow = rows.find((row) => row.textContent.includes('runner2'))
  assert.match(normalRow.textContent, /runner2/)
  assert.match(normalRow.textContent, /正常/)
  // 创建时间本地化展示（YYYY-MM-DD HH:mm）
  assert.match(runnerRow.textContent, /2026-12-(01|02) \d{2}:\d{2}/)
  // 审计记录区渲染中文动作
  assert.match(ui.doc.body.textContent, /重置跑者密码/)
  assert.match(ui.doc.body.textContent, /隐藏跑者评价/)
  assert.match(ui.doc.body.textContent, /runner1/)
})

test('重置密码：确认 → POST admin/accounts/:id/reset-password → 一次性展示临时密码 → 关闭后不残留', async (t) => {
  const ui = await setupAccounts(t, {
    requestImpl: async (url, options) => {
      if (url.startsWith('/api/v1/admin/accounts/u-1/reset-password') && options.method === 'POST') {
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ userId: 'u-1', username: 'runner1', temporaryPassword: 'OneTime-Secret-9876', mustChangePassword: true }) }
      }
      if (url.startsWith('/api/v1/admin/accounts')) {
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => accountsPayload }
      }
      return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => auditPayload }
    },
  })
  assert.doesNotMatch(ui.doc.body.textContent, /OneTime-Secret-9876/)
  const resetButton = [...ui.doc.querySelectorAll('button')].find((b) => b.textContent.includes('重置密码'))
  assert.ok(resetButton)
  await act(async () => { resetButton.click() })
  // 确认对话框：文案说明生成临时密码并使会话失效，并写明改密后临时密码失效
  const dialog = ui.doc.querySelector('[role="alertdialog"]')
  assert.ok(dialog)
  assert.match(dialog.textContent, /将生成临时密码/)
  assert.doesNotMatch(dialog.textContent, /一次性/)
  assert.match(dialog.textContent, /修改为新密码后，该临时密码立即失效/)
  assert.match(dialog.textContent, /所有登录会话立即失效|全部.*会话.*失效/)
  const confirm = [...dialog.querySelectorAll('button')].find((b) => b.textContent.includes('确认重置'))
  const before = ui.calls.filter(([url]) => url.includes('reset-password')).length
  assert.equal(before, 0)
  await act(async () => { confirm.click() })
  await ui.flush()
  assert.equal(ui.calls.filter(([url]) => url.includes('/api/v1/admin/accounts/u-1/reset-password'))[0][1], 'POST')
  // 展示对话框，明文仅在此次响应后展示
  const issued = ui.doc.querySelector('.reset-password-dialog[role="dialog"]')
  assert.ok(issued)
  assert.match(issued.textContent, /OneTime-Secret-9876/)
  assert.match(issued.textContent, /只显示这一次/)
  // 列表已刷新（第二次 GET accounts）
  assert.ok(ui.calls.filter(([url]) => url === '/api/v1/admin/accounts').length >= 2)
  // 关闭后明文状态彻底清除
  const close = [...issued.querySelectorAll('button')].find((b) => b.textContent.includes('关闭'))
  await act(async () => { close.click() })
  assert.equal(ui.doc.querySelector('.reset-password-dialog'), null)
  assert.doesNotMatch(ui.doc.body.textContent, /OneTime-Secret-9876/)
})

test('重置密码：取消确认不调用接口', async (t) => {
  const ui = await setupAccounts(t)
  await act(async () => {
    [...ui.doc.querySelectorAll('button')].find((b) => b.textContent.includes('重置密码')).click()
  })
  const cancel = [...ui.doc.querySelector('[role="alertdialog"]').querySelectorAll('button')].find((b) => b.textContent.includes('取消'))
  await act(async () => { cancel.click() })
  assert.equal(ui.calls.filter(([url]) => url.includes('reset-password')).length, 0)
  assert.equal(ui.doc.querySelector('[role="alertdialog"]'), null)
})

test('错误态：列表加载失败显示 role=alert 并可重试；审计失败独立提示', async (t) => {
  let failAccounts = true
  const ui = await setupAccounts(t, {
    requestImpl: async (url) => {
      if (url.startsWith('/api/v1/admin/accounts')) {
        if (failAccounts) return { ok: false, status: 403, headers: { get: () => 'application/json' }, json: async () => ({ error: '需要管理员权限。' }) }
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => accountsPayload }
      }
      return { ok: false, status: 401, headers: { get: () => 'application/json' }, json: async () => ({ error: '请先登录。' }) }
    },
  })
  const alert = [...ui.doc.querySelectorAll('[role="alert"]')].find((node) => /需要管理员权限/.test(node.textContent))
  assert.ok(alert)
  assert.match(ui.doc.body.textContent, /请先登录/)
  failAccounts = false
  const retry = [...alert.querySelectorAll('button')].find((b) => b.textContent.includes('重试'))
  await act(async () => { retry.click() })
  await ui.flush()
  assert.ok(ui.doc.body.textContent.includes('runner1'))
})

test('审计记录分页：加载中保留表格、表头与焦点，不滚动页面', async (t) => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/admin/accounts' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const pending = []
  globalThis.fetch = async (url) => {
    if (url.startsWith('/api/v1/admin/audit-log')) {
      const parsed = new URL(url, 'http://localhost')
      const offset = Number(parsed.searchParams.get('offset') || 0)
      let resolve
      const promise = new Promise((res) => { resolve = res })
      pending.push({
        offset,
        resolve: () => resolve({
          ok: true, status: 200, headers: { get: () => 'application/json' },
          json: async () => ({
            entries: auditPayload.entries.map((entry) => ({
              ...entry,
              id: entry.id + offset,
              targetUsername: offset ? 'page-two' : entry.targetUsername,
            })),
            total: 45, limit: 20, offset,
          }),
        }),
      })
      return promise
    }
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => accountsPayload }
  }
  const scrollCalls = []
  dom.window.scrollTo = (...args) => { scrollCalls.push(args) }
  dom.window.Element.prototype.scrollIntoView = function scrollIntoView() {
    scrollCalls.push(['scrollIntoView'])
  }
  const root = createRoot(dom.window.document.getElementById('root'))
  const flush = async () => {
    await act(async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve() })
  }
  await act(async () => { root.render(React.createElement(AuditLog)) })
  await flush()
  assert.equal(pending.length, 1)
  await act(async () => { pending[0].resolve() })
  await flush()
  const region = dom.window.document.querySelector('[aria-label="审计记录表格，可横向滚动"]')
  const thead = region.querySelector('thead')
  const next = [...dom.window.document.querySelectorAll('button')].find((b) => b.textContent === '下一页')
  next.focus()
  await act(async () => { next.click() })
  assert.equal(pending.length, 2)
  assert.equal(pending[1].offset, 20)
  const loadingRegion = dom.window.document.querySelector('[aria-label="审计记录表格，可横向滚动"]')
  assert.equal(loadingRegion, region)
  assert.equal(loadingRegion.querySelector('thead'), thead)
  assert.equal(loadingRegion.getAttribute('aria-busy'), 'true')
  assert.equal(next.disabled, false)
  assert.equal(dom.window.document.activeElement, next)
  assert.match(dom.window.document.body.textContent, /正在加载审计记录/)
  await act(async () => { pending[1].resolve() })
  await flush()
  assert.equal(dom.window.document.querySelector('[aria-label="审计记录表格，可横向滚动"] thead'), thead)
  assert.equal(region.getAttribute('aria-busy'), 'false')
  assert.match(dom.window.document.body.textContent, /page-two/)
  assert.equal(dom.window.document.activeElement, next)
  assert.equal(scrollCalls.length, 0)
  await act(async () => root.unmount())
  dom.window.close()
  delete globalThis.window
  delete globalThis.document
  delete globalThis.fetch
})

test('审计记录区独立渲染并分页（total 大于 limit 时出现上一页/下一页）', async (t) => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/admin/accounts' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const calls = []
  globalThis.fetch = async (url) => {
    calls.push(url)
    if (url.startsWith('/api/v1/admin/audit-log')) {
      return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ ...auditPayload, total: 45, limit: 20, offset: 0 }) }
    }
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => accountsPayload }
  }
  const root = createRoot(document.getElementById('root'))
  await act(async () => { root.render(React.createElement(AuditLog)) })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  assert.match(dom.window.document.body.textContent, /重置跑者密码/)
  const next = [...dom.window.document.querySelectorAll('button')].find((b) => b.textContent === '下一页')
  assert.ok(next)
  await act(async () => { next.click(); await Promise.resolve(); await Promise.resolve() })
  assert.ok(calls.some((url) => url.includes('offset=20')))
  await act(async () => root.unmount())
  dom.window.close()
  delete globalThis.window
  delete globalThis.document
})
