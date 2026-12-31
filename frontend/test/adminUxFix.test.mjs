// 管理后台审计修复回归测试（批次 2）：确认、键盘、表单语义、状态与主题。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let ReactLib = null
async function loadReactLib() {
  if (!ReactLib) {
    const React = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { createPortal } = await import('react-dom')
    ReactLib = {
      React,
      act: React.act,
      createRoot,
      createPortal,
      useEffect: React.useEffect,
      useId: React.useId,
      useRef: React.useRef,
      useState: React.useState,
    }
  }
  return ReactLib
}

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const aiSource = read('../admin/AiImportKey.jsx')
const maintenanceSource = read('../admin/DataMaintenance.jsx')
const newRaceSource = read('../admin/NewRace.jsx')
const passwordSource = read('../admin/Password.jsx')
const adminAppSource = read('../src/admin/AdminApp.jsx')
const adminCss = read('../admin/admin.css')
const confirmDialogSource = read('../src/components/ConfirmDialog.jsx')

// ---------- 源码级约定 ----------

test('P0-2/P2-14/P2-15：密钥吊销先确认、状态区分、默认掩码与覆盖提醒', () => {
  assert.match(aiSource, /confirmingId === key\.id/)
  assert.match(aiSource, /吊销后该密钥立即失效且不可恢复/)
  assert.match(aiSource, /确认吊销/)
  assert.match(aiSource, /正在吊销…/)
  assert.match(aiSource, /正在生成…/)
  assert.match(aiSource, /已创建，但列表刷新失败/)
  assert.match(aiSource, /重新加载/)
  assert.match(aiSource, /重试刷新/)
  assert.match(aiSource, /aria-pressed=\{keyVisible\}/)
  assert.match(aiSource, /一次性密钥已隐藏/)
  assert.match(aiSource, /当前还有尚未保存的一次性密钥/)
  assert.match(aiSource, /onClick=\{\(\) => startRevoke\(key\)\}/)
  assert.match(aiSource, /role="region"[\s\S]*?aria-label="AI 导入密钥表格，可横向滚动"[\s\S]*?tabIndex=\{0\}/)
})

test('P0-3：删除组别确认、最后一组禁用并说明，且保留至少一个组别', () => {
  assert.match(newRaceSource, /function groupHasContent/)
  assert.match(newRaceSource, /savedGroupKeys\.has\(group\.key\) \|\| groupHasContent\(group\)/)
  assert.match(newRaceSource, /disabled=\{isOnlyGroup \|\| confirmingRemove\}/)
  assert.match(newRaceSource, /至少保留一个组别，最后一组无法删除/)
  assert.match(newRaceSource, /aria-describedby=\{isOnlyGroup \? 'group-min-note' : undefined\}/)
  assert.match(newRaceSource, /确认删除组别「\{groupName\}」？该组已填写的内容将被丢弃且不可恢复。/)
  assert.match(newRaceSource, /groups: groups\.length \? groups : \[emptyGroup\(\)\]/)
  // 载荷结构保持不变：group 对象不新增标记字段。
  assert.doesNotMatch(newRaceSource, /\.saved\s*=|isSaved:/)
})

test('P1-11/P1-12：类型筛选选中语义、必填语义与错误汇总/聚焦', () => {
  assert.match(maintenanceSource, /role="group" aria-label="赛事类型筛选"/)
  assert.match(maintenanceSource, /aria-pressed=\{type === k\}/)

  assert.match(newRaceSource, /required: required \|\| undefined/)
  assert.match(newRaceSource, /'aria-required': required \? 'true' : undefined/)
  assert.match(newRaceSource, /const requiredLabel = required \? `\$\{label\}（必填）` : label/)
  assert.match(newRaceSource, /<span className="required" aria-hidden="true">\*<\/span>/)
  assert.match(newRaceSource, /<span className="sr-only">（必填）<\/span>/)
  assert.match(newRaceSource, /role=\{feedback\.tone === 'error' \? 'alert' : 'status'\}/)
  assert.match(newRaceSource, /className="error-summary-list"/)
  assert.match(newRaceSource, /document\.querySelector\('\.newrace-cols \[aria-invalid="true"\]'\)/)
  assert.match(newRaceSource, /collapsedGroups\.has\(targetGroup\.key\)/)
  assert.match(newRaceSource, /aria-hidden="true" style=\{\{ color: 'var\(--cta\)' \}\}>\*<\/span>/)
  assert.match(newRaceSource, /（星号）/)
})

test('P1-17/P2-16：账号菜单完整键盘模型与返回赛事列表导航', () => {
  assert.match(adminAppSource, /aria-haspopup="menu"/)
  assert.match(adminAppSource, /aria-expanded=\{open\}/)
  assert.match(adminAppSource, /aria-controls=\{menuId\}/)
  assert.match(adminAppSource, /role="menu"/)
  assert.match(adminAppSource, /tabIndex: activeIndex === index \? 0 : -1/)
  for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End', 'Escape', 'Tab'])
    assert.match(adminAppSource, new RegExp(`event\\.key === '${key}'`))
  assert.match(adminAppSource, /function handleTriggerKeyDown/)
  assert.match(adminAppSource, /function closeMenu\(returnFocus = true\)/)
  assert.match(adminAppSource, /← 返回赛事列表/)
  assert.match(adminAppSource, /aria-current="page"/)
})

test('P1-19：NewRace 编辑器有未保存修改时拦截浏览器后退/前进', () => {
  assert.match(newRaceSource, /import ConfirmDialog from '\.\.\/src\/components\/ConfirmDialog'/)
  assert.match(newRaceSource, /function pushHistoryGuard\(\)/)
  assert.match(newRaceSource, /__newRaceGuard/)
  assert.match(newRaceSource, /function onPopState\(\)/)
  assert.match(newRaceSource, /addEventListener\('popstate', onPopState\)/)
  assert.match(newRaceSource, /if \(allowHistoryLeaveRef\.current\)/)
  assert.match(newRaceSource, /allowHistoryLeaveRef\.current = true[\s\S]{0,80}window\.history\.back\(\)/)
  assert.match(newRaceSource, /function cancelHistoryLeave\(\)[\s\S]{0,200}pushHistoryGuard\(\)/)
  assert.match(newRaceSource, /if \(!dirty \|\| typeof window === 'undefined'\) return undefined/)
  assert.match(newRaceSource, /onCancel=\{cancelHistoryLeave\}/)
  assert.match(newRaceSource, /onConfirm=\{confirmHistoryLeave\}/)
  assert.match(newRaceSource, /title="离开当前页面？"[\s\S]{0,120}confirmLabel="放弃修改并离开"[\s\S]{0,80}cancelLabel="继续编辑"/)
})

test('P1-19/P1-20：admin 焦点实色与 trail 主题覆盖', () => {
  assert.match(adminCss, /--admin-focus: #1D4ED8/)
  assert.match(adminCss, /:root\[data-theme="trail"\][\s\S]*?--admin-focus: #2A6B50/)
  assert.doesNotMatch(adminCss, /#93C5FD/)
  assert.match(adminCss, /\.admin-shell :is\(a, button, input, select, textarea, summary, \[tabindex\]\):focus-visible/)
  assert.match(adminCss, /\.table-wrap:focus-visible/)
  assert.match(adminCss, /:root\[data-theme="trail"\] \.ops \.btn\.success/)
  assert.match(adminCss, /:root\[data-theme="trail"\] \.ops \.btn\.danger/)
  assert.match(adminCss, /:root\[data-theme="trail"\] \.bulk-actions \.btn\.danger/)
  assert.match(adminCss, /:root\[data-theme="trail"\] \.admin-shell \.race-records-toolbar \.search input/)
  assert.match(adminCss, /:root:not\(\[data-theme="trail"\]\) \.admin-shell \.preview-hero-card \.preview-foot/)
  assert.match(adminCss, /color: #DBEAFE/)
  assert.match(newRaceSource, /className="preview-deadline"/)
  assert.doesNotMatch(newRaceSource, /#FDBA74/)
})

test('P1-19：admin 焦点色对白/浅灰/纸色背景对比度 >= 3:1', () => {
  const luminance = (hex) => {
    const channels = hex.replace('#', '').match(/../g).map((part) => {
      const value = parseInt(part, 16) / 255
      return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
  }
  const contrast = (a, b) => {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (light + 0.05) / (dark + 0.05)
  }
  assert.ok(contrast('#1D4ED8', '#FFFFFF') >= 3)
  assert.ok(contrast('#1D4ED8', '#F1F5F9') >= 3)
  assert.ok(contrast('#2A6B50', '#FBF8F1') >= 3)
})

test('P1-21：组别名额输入（后端已有 capacity 字段）', () => {
  assert.match(newRaceSource, /label="名额（人）"/)
  assert.match(newRaceSource, /name=\{inputPrefix \+ 'capacity'\}/)
  assert.match(newRaceSource, /errors\[`groups\.\$\{index\}\.capacity`\]/)
  assert.match(newRaceSource, /inputMode="numeric"[\s\S]*?updateGroup\(group\.key, 'capacity'/)
  assert.match(newRaceSource, /group\.capacity && !\/\^\\d\+\$\//)
})

test('P1-22/P2-17：批量操作确认、状态反馈、可聚焦滚动区域与证据内联展开', () => {
  assert.match(maintenanceSource, /pendingBulk/)
  assert.match(maintenanceSource, /确认将选中的 \{pendingBulk\.count\} 场赛事/)
  assert.match(maintenanceSource, /已完成批量\$\{hiddenValue \? '下架' : '上架'\}：\$\{targets\.length\} 场赛事。/)
  assert.match(maintenanceSource, /aria-expanded=\{pendingBulk\?\.hidden === true\}/)
  assert.match(maintenanceSource, /role="status"/)
  assert.match(maintenanceSource, /role="region"[\s\S]*?aria-label="赛事记录表格，可横向滚动"[\s\S]*?tabIndex=\{0\}/)
  assert.match(maintenanceSource, /className="evidence-toggle"/)
  assert.match(maintenanceSource, /aria-expanded=\{open\}/)
  assert.match(maintenanceSource, /aria-controls=\{panelId\}/)
  assert.match(maintenanceSource, /role="region"[\s\S]*?aria-label="赛事来源证据"/)
  assert.doesNotMatch(maintenanceSource, /<details className="evidence-tip"/)
})

test('P2-18：密码表单字段级错误关联与焦点移动', () => {
  assert.match(passwordSource, /aria-invalid': Boolean\(message\)/)
  assert.match(passwordSource, /aria-describedby': message \? `\$\{FIELD_IDS\[field\]\}-error` : undefined/)
  assert.match(passwordSource, /id="current-password-error" className="field-error" role="alert"/)
  assert.match(passwordSource, /id="new-password-error" className="field-error" role="alert"/)
  assert.match(passwordSource, /id="confirm-password-error" className="field-error" role="alert"/)
  assert.match(passwordSource, /function focusField\(field\)/)
  assert.match(passwordSource, /当前密码错误/)

  assert.match(adminAppSource, /LOGIN_ERROR_ID = 'admin-login-error'/)
  assert.match(adminAppSource, /aria-invalid=\{Boolean\(fieldErrors\.password\)\}/)
  assert.match(adminAppSource, /aria-describedby=\{fieldDescribedBy\('password'\)\}/)
  assert.match(adminAppSource, /aria-invalid=\{Boolean\(fieldErrors\.confirm\)\}/)
})

test('P2-18：登录错误字段关联、alert 与聚焦', () => {
  assert.match(adminAppSource, /function fail\(message, fields = \[\], focusField = ''\)/)
  assert.match(adminAppSource, /fail\('两次输入的密码不一致。', \['confirm'\], 'confirm'\)/)
  assert.match(adminAppSource, /fail\(message, \['username', 'password'\], 'password'\)/)
  assert.match(adminAppSource, /id=\{LOGIN_ERROR_ID\} role="alert" tabIndex=\{-1\} ref=\{errorRef\}/)
  assert.match(adminAppSource, /element\?\.focus\(\)/)
})

test('P0-3：groupHasContent 判定已录入内容', () => {
  const start = newRaceSource.indexOf('const GROUP_CONTENT_FIELDS')
  const end = newRaceSource.indexOf('function loadDraft')
  const helpers = newRaceSource.slice(start, end)
  const { groupHasContent } = new Function(`${helpers}; return { groupHasContent }`)()
  assert.equal(groupHasContent({ status: 'open', extraPoints: [], name: '', capacity: '' }), false)
  assert.equal(groupHasContent({ status: 'open', extraPoints: [], name: '100K' }), true)
  assert.equal(groupHasContent({ status: 'open', extraPoints: [], capacity: '500' }), true)
  assert.equal(groupHasContent({ status: 'closed', extraPoints: [] }), true)
  assert.equal(groupHasContent({ status: 'open', extraPoints: [{ name: 'x', value: '1' }] }), true)
})

// ---------- jsdom 行为测试 ----------

async function makeDom() {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost' })
  dom.window.requestAnimationFrame = (callback) => { callback(0); return 0 }
  dom.window.Element.prototype.scrollIntoView = () => {}
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  globalThis.FormData = dom.window.FormData
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })
  const lib = await loadReactLib()
  const { act } = lib
  const flush = () => lib.act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
  const click = async (element) => {
    await lib.act(async () => {
      element.click()
    })
  }
  const keyDown = async (element, key) => {
    await lib.act(async () => {
      element.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    })
  }
  const setInput = async (input, value) => {
    await lib.act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set
      setter.call(input, value)
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
    })
  }
  const buttonByText = (text) => [...document.querySelectorAll('button')]
    .find((button) => button.textContent.trim() === text)
  return { dom, lib, flush, click, keyDown, setInput, buttonByText }
}

function loadAiImportKey(request, lib) {
  const source = aiSource
    .replace(/^import .*$/gm, '')
    .replace('export default function AiImportKey', 'function AiImportKey')
  const code = transformSync(source, { loader: 'jsx' }).code
  return new Function('React', 'useEffect', 'useRef', 'useState', 'request', `${code}; return AiImportKey`)(
    lib.React, lib.useEffect, lib.useRef, lib.useState, request,
  )
}

const sampleKey = {
  id: 'key-1',
  label: 'racepro-bot',
  scope: 'ai-import',
  created_at: null,
  last_used_at: null,
  revoked_at: null,
}

test('P2-14：密钥列表区分加载中、加载失败与真实空态', async (t) => {
  const { lib, flush, click, buttonByText } = await makeDom()
  let rejectGate
  const gate = new Promise((resolve, reject) => { rejectGate = reject })
  let calls = 0
  const request = async (path, method = 'GET') => {
    assert.equal(path, 'admin/ai-import-keys')
    assert.equal(method, 'GET')
    calls++
    if (calls === 1) return gate
    if (calls === 2) throw Error('列表暂不可用')
    return [sampleKey]
  }
  const AiImportKey = loadAiImportKey(request, lib)
  const root = lib.createRoot(document.getElementById('root'))
  t.after(async () => { await lib.act(async () => root.unmount()) })
  await lib.act(async () => { root.render(lib.React.createElement(AiImportKey)) })
  assert.match(document.body.textContent, /正在读取密钥列表…/)
  assert.doesNotMatch(document.body.textContent, /暂无密钥/)
  // 初始加载失败：显示错误与重试，不显示空态
  await lib.act(async () => { rejectGate(Error('网络不可用')); await gate.catch(() => {}) })
  await flush()
  assert.doesNotMatch(document.body.textContent, /暂无密钥/)
  assert.match(document.querySelector('[role="alert"]').textContent, /网络不可用/)
  // 重试仍失败
  await click(buttonByText('重新加载'))
  await flush()
  assert.match(document.querySelector('[role="alert"]').textContent, /列表暂不可用/)
  assert.doesNotMatch(document.body.textContent, /暂无密钥/)
  // 再次重试成功
  await click(buttonByText('重新加载'))
  await flush()
  assert.equal(calls, 3)
  assert.match(document.body.textContent, /racepro-bot/)
  assert.equal(document.querySelector('[role="alert"]'), null)
})

test('P2-14：真实空态只在列表成功返回空数组后出现', async (t) => {
  const { lib, flush } = await makeDom()
  const request = async () => []
  const AiImportKey = loadAiImportKey(request, lib)
  const root = lib.createRoot(document.getElementById('root'))
  t.after(async () => { await lib.act(async () => root.unmount()) })
  await lib.act(async () => { root.render(lib.React.createElement(AiImportKey)) })
  await flush()
  assert.match(document.body.textContent, /暂无密钥/)
})

test('P0-2/P2-14：吊销先内联确认，取消不改数据，确认中禁用并显示状态，失败可见', async (t) => {
  const { lib } = await makeDom()
  let keys = [sampleKey]
  let deletes = 0
  let releaseDelete
  let failNext = false
  const request = async (path, method = 'GET') => {
    if (method === 'GET') return keys.map((key) => ({ ...key }))
    if (method === 'DELETE') {
      deletes++
      if (failNext) throw Error('吊销失败：服务不可用')
      await new Promise((resolve) => { releaseDelete = resolve })
      keys = keys.map((key) => ({ ...key, revoked_at: '2026-12-30T00:00:00Z' }))
      return {}
    }
    throw Error('unexpected ' + method)
  }
  const AiImportKey = loadAiImportKey(request, lib)
  const root = lib.createRoot(document.getElementById('root'))
  t.after(async () => { await lib.act(async () => root.unmount()) })
  await lib.act(async () => { root.render(lib.React.createElement(AiImportKey)) })
  await lib.act(async () => { await Promise.resolve() })
  const revokeButton = () => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '吊销')
  await lib.act(async () => { revokeButton().click() })
  assert.equal(deletes, 0)
  const confirm = document.querySelector('.ai-key-revoke-confirm')
  assert.ok(confirm)
  assert.match(confirm.textContent, /racepro-bot/)
  assert.match(confirm.textContent, /吊销后该密钥立即失效且不可恢复/)
  assert.equal(document.activeElement.textContent.trim(), '取消')
  await lib.act(async () => { confirm.querySelector('button').click() })
  assert.equal(document.querySelector('.ai-key-revoke-confirm'), null)
  assert.equal(document.activeElement.textContent.trim(), '吊销')

  // 服务端失败保留确认与错误提示
  failNext = true
  await lib.act(async () => { revokeButton().click() })
  await lib.act(async () => { document.querySelector('.ai-key-revoke-confirm .btn.danger').click() })
  await lib.act(async () => { await Promise.resolve(); await Promise.resolve() })
  assert.match(document.querySelector('[role="alert"]').textContent, /吊销失败/)
  assert.ok(document.querySelector('.ai-key-revoke-confirm'))

  // 成功路径：确认后进入吊销中状态，完成后列表刷新为已吊销
  failNext = false
  await lib.act(async () => { document.querySelector('.ai-key-revoke-confirm .btn.danger').click() })
  assert.equal(deletes, 2)
  const pending = document.querySelector('.ai-key-revoke-confirm .btn.danger')
  assert.equal(pending.textContent.trim(), '正在吊销…')
  assert.equal(pending.disabled, true)
  await lib.act(async () => { releaseDelete(); await Promise.resolve() })
  await lib.act(async () => { await Promise.resolve() })
  assert.match(document.querySelector('[role="status"]').textContent, /已吊销/)
  assert.match(document.body.textContent, /已吊销/)
  assert.equal(revokeButton().disabled, true)
})

test('P2-15：创建密钥默认掩码、可显示/复制、再次生成需确认且刷新失败不误报', async (t) => {
  const { dom, lib, click, setInput, buttonByText, flush } = await makeDom()
  let copied = null
  Object.defineProperty(dom.window.navigator, 'clipboard', {
    value: { writeText: async (value) => { copied = value } },
    configurable: true,
  })
  let keys = []
  let posts = 0
  let failRefresh = false
  let releasePost
  let holdPost = false
  const request = async (path, method = 'GET', body) => {
    if (method === 'GET') {
      if (failRefresh) {
        failRefresh = false
        throw Error('列表接口超时')
      }
      return keys.map((key) => ({ ...key }))
    }
    if (method === 'POST') {
      posts++
      if (holdPost) await new Promise((resolve) => { releasePost = resolve })
      const created = { ...sampleKey, id: 'key-' + posts, label: body.label, key: 'rp_secret_' + posts }
      keys = [...keys, { ...created, key: undefined }]
      return created
    }
    throw Error('unexpected ' + method)
  }
  const AiImportKey = loadAiImportKey(request, lib)
  const root = lib.createRoot(document.getElementById('root'))
  t.after(async () => { await lib.act(async () => root.unmount()) })
  await lib.act(async () => { root.render(lib.React.createElement(AiImportKey)) })
  await flush()

  const labelInput = document.getElementById('ai-key-label')
  await setInput(labelInput, 'boot')
  holdPost = true
  await click(buttonByText('生成新密钥'))
  const createButton = document.getElementById('ai-key-create-btn')
  assert.equal(createButton.textContent.trim(), '正在生成…')
  assert.equal(createButton.disabled, true)
  await lib.act(async () => { releasePost(); await Promise.resolve() })
  await flush()
  assert.equal(posts, 1)
  const secret = document.querySelector('.ai-key-secret')
  assert.equal(secret.textContent.includes('rp_secret_1'), false)
  assert.equal(secret.getAttribute('aria-label'), '一次性密钥已隐藏')
  const toggle = document.querySelector('[aria-label="显示一次性密钥"]')
  assert.equal(toggle.getAttribute('aria-pressed'), 'false')
  await click(toggle)
  assert.equal(document.querySelector('.ai-key-secret').textContent, 'rp_secret_1')
  const visibleToggle = document.querySelector('[aria-label="隐藏一次性密钥"]')
  assert.equal(visibleToggle.getAttribute('aria-pressed'), 'true')
  await click(buttonByText('复制'))
  assert.equal(copied, 'rp_secret_1')
  assert.match(document.body.textContent, /已复制/)

  // 未确认已保存前重新生成需要确认，取消不覆盖
  await setInput(document.getElementById('ai-key-label'), 'boot-2')
  await click(buttonByText('生成新密钥'))
  assert.equal(posts, 1)
  assert.match(document.body.textContent, /当前还有尚未保存的一次性密钥/)
  await click(buttonByText('取消'))
  assert.equal(document.querySelector('.ai-key-replace-confirm'), null)
  assert.equal(document.activeElement.id, 'ai-key-create-btn')
  assert.equal(document.querySelector('.ai-key-secret').textContent, 'rp_secret_1')

  // 确认覆盖后，刷新失败不把创建当失败，且保留新密钥
  await click(buttonByText('生成新密钥'))
  failRefresh = true
  holdPost = false
  await click(buttonByText('确认生成'))
  await flush()
  assert.equal(posts, 2)
  assert.match(document.querySelector('.ai-key-list-error').textContent, /已创建，但列表刷新失败/)
  assert.match(document.querySelector('.ai-key-created').textContent, /boot-2/)
  await click(buttonByText('重试刷新'))
  await flush()
  assert.equal(document.querySelector('.ai-key-list-error'), null)
})

function loadConfirmDialog(lib) {
  const source = confirmDialogSource
    .replace(/^import\b[\s\S]*?from ['"][^'"]+['"]\s*;?\s*$/gm, '')
    .replace('export default function ConfirmDialog', 'function ConfirmDialog')
  const code = transformSync(source, { loader: 'jsx' }).code
  return new Function('React', 'useEffect', 'useRef', 'createPortal', 'IconAlert', `${code}; return ConfirmDialog`)(
    lib.React, lib.useEffect, lib.useRef, lib.createPortal, () => null,
  )
}

function loadNewRaceEditor(lib, options = {}) {
  const source = newRaceSource
    .replace(/^import\b[\s\S]*?from ['"][^'"]+['"]\s*;?\s*$/gm, '')
    .replace('export default function NewRace', 'function NewRace')
  const code = transformSync(source, { loader: 'jsx' }).code
  const { React } = lib
  const useLocation = options.useLocation || (() => ({ pathname: '/admin/races/new', search: '', hash: '' }))
  const confirmDialog = options.ConfirmDialog || loadConfirmDialog(lib)
  const navigate = options.navigate || (() => {})
  const Dropdown = ({ ariaLabel, value, options = [], onChange, disabled, 'aria-invalid': ariaInvalid, 'aria-describedby': describedBy }) =>
    React.createElement(
      'select',
      {
        'aria-label': ariaLabel,
        value,
        disabled,
        'aria-invalid': ariaInvalid,
        'aria-describedby': describedBy,
        onChange: (event) => onChange?.(event.target.value),
      },
      options.map((option) => {
        const item = typeof option === 'string' ? { value: option, label: option } : option
        return React.createElement('option', { key: String(item.value), value: item.value }, item.label)
      }),
    )
  const Link = ({ to, children }) => React.createElement('a', { href: to }, children)
  const Icon = () => null
  const request = async () => ({})
  const statusMap = { open: { label: '报名中' }, soon: { label: '即将开放' }, full: { label: '名额已满' }, closed: { label: '已截止' } }
  const reviewStatusOptions = [
    { value: 'unreviewed', label: '未审核' },
    { value: 'reviewed', label: '已审核' },
    { value: 'auto_fetched', label: '自动抓取' },
    { value: 'needs_review', label: '需复核' },
  ]
  const names = [
    'React', 'cloneElement', 'isValidElement', 'useEffect', 'useId', 'useMemo', 'useRef', 'useState',
    'Link', 'Dropdown', 'useLocation', 'ConfirmDialog', 'useNavigate', 'useSearchParams', 'Resource', 'request', 'offline',
    'statusMap', 'reviewStatusOptions', 'SOURCE_OPTIONS', 'groupCode', 'storedGroupCode',
    'IconAlert', 'IconArrowRight', 'IconCalendar', 'IconCheck', 'IconEye', 'IconInfo', 'IconMountain',
    'IconPlus', 'IconSave', 'IconShield', 'IconStar', 'IconTrash', 'IconUsers',
  ]
  const values = [
    React, React.cloneElement, React.isValidElement, lib.useEffect, lib.useId, React.useMemo, lib.useRef, lib.useState,
    Link, Dropdown, useLocation, confirmDialog, () => navigate, () => [new URLSearchParams(), () => {}], () => null, request, false,
    statusMap, reviewStatusOptions,
    ['AI 抓取', '赛事官网', '官方 API', '报名平台', '第三方聚合', '人工录入'],
    (group) => group.code, (code) => code,
    Icon, Icon, Icon, Icon, Icon, Icon, Icon, Icon, Icon, Icon, Icon, Icon, Icon,
  ]
  return new Function(...names, `${code}; return { Editor }`)(...values)
}

test('P0-3/P1-12/P1-21：组别删除确认、最后一组保护、必填与错误聚焦', async (t) => {
  const { lib, flush } = await makeDom()
  const { Editor } = loadNewRaceEditor(lib)
  const root = lib.createRoot(document.getElementById('root'))
  t.after(async () => { await lib.act(async () => root.unmount()) })
  await lib.act(async () => { root.render(lib.React.createElement(Editor)) })
  await flush()

  const groupCards = () => [...document.querySelectorAll('.group-card')]
  const deleteButtons = () => groupCards().map((card) => card.querySelector('.group-card-head .btn.danger'))
  const buttonByText = (text) => [...document.querySelectorAll('button')]
    .find((button) => button.textContent.trim() === text)

  // 最后一组禁止删除并给出说明
  assert.equal(groupCards().length, 1)
  assert.equal(deleteButtons()[0].disabled, true)
  assert.match(deleteButtons()[0].getAttribute('title'), /至少保留一个组别/)
  assert.equal(deleteButtons()[0].getAttribute('aria-describedby'), 'group-min-note')
  assert.match(document.getElementById('group-min-note').textContent, /至少保留一个组别/)

  // 必填语义：原生 required + aria-required，星号 aria-hidden，下拉名称含必填
  const nameInput = document.querySelector('[name="group-0-name"]')
  assert.equal(nameInput.hasAttribute('required'), true)
  assert.equal(nameInput.getAttribute('aria-required'), 'true')
  const nameLabel = nameInput.closest('.field-block').querySelector('label')
  assert.match(nameLabel.textContent, /（必填）/)
  assert.ok(nameLabel.querySelector('.required[aria-hidden="true"]'))
  const typeSelect = document.querySelector('select[aria-label="赛事类型（必填）"]')
  assert.ok(typeSelect)

  // 空组可直接删除（不进入确认）
  await lib.act(async () => { buttonByText('添加组别').click() })
  assert.equal(groupCards().length, 2)
  await lib.act(async () => { deleteButtons()[1].click() })
  assert.equal(groupCards().length, 1)
  assert.equal(document.querySelector('.group-remove-confirm'), null)

  // 有内容的组需要确认，取消保留，确认后才删除
  await lib.act(async () => { buttonByText('添加组别').click() })
  const secondName = document.querySelector('[name="group-1-name"]')
  await lib.act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
    setter.call(secondName, '半马组')
    secondName.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await lib.act(async () => { deleteButtons()[1].click() })
  assert.equal(groupCards().length, 2)
  const confirm = document.querySelector('.group-remove-confirm')
  assert.ok(confirm)
  assert.match(confirm.textContent, /半马组/)
  assert.match(confirm.textContent, /不可恢复/)
  assert.equal(document.activeElement.textContent.trim(), '取消')
  await lib.act(async () => { confirm.querySelector('button').click() })
  assert.equal(document.querySelector('.group-remove-confirm'), null)
  assert.equal(groupCards().length, 2)
  assert.equal(document.querySelector('[name="group-1-name"]').value, '半马组')

  await lib.act(async () => { deleteButtons()[1].click() })
  await lib.act(async () => { document.querySelector('.group-remove-confirm .btn.danger').click() })
  assert.equal(document.querySelector('.group-remove-confirm'), null)
  assert.equal(groupCards().length, 1)

  // 名额输入存在并可填写（inputMode=numeric）
  const capacity = document.querySelector('[name="group-0-capacity"]')
  assert.ok(capacity)
  assert.equal(capacity.getAttribute('inputmode'), 'numeric')
  assert.equal(capacity.closest('.field-block').querySelector('label').textContent.includes('名额'), true)

  // 提交校验：错误汇总 role=alert + 首个错误字段聚焦 + aria-invalid
  await lib.act(async () => {
    document.querySelector('form.newrace-cols').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
  })
  await flush()
  const summary = document.querySelector('.success-banner.error')
  assert.ok(summary)
  assert.equal(summary.getAttribute('role'), 'alert')
  assert.ok(summary.querySelector('.error-summary-list'))
  const invalidName = document.querySelector('[name="name"]')
  assert.equal(invalidName.getAttribute('aria-invalid'), 'true')
  assert.equal(document.activeElement, invalidName)
})

test('P1-19：NewRace 未保存修改拦截浏览器后退/前进，取消恢复守卫，确认离开', async (t) => {
  const { lib, dom, flush, setInput } = await makeDom()
  dom.window.history.replaceState({ usr: null, key: 'list', idx: 0 }, '', '/admin')
  dom.window.history.pushState({ usr: null, key: 'edit', idx: 1 }, '', '/admin/races/new?edit=race-1')
  const calls = { navigate: [], back: 0 }
  try {
    dom.window.history.back = () => { calls.back += 1 }
  } catch {
    Object.defineProperty(dom.window.history, 'back', { value: () => { calls.back += 1 }, configurable: true })
  }
  const location = { pathname: '/admin/races/new', search: '?edit=race-1', hash: '' }
  const { Editor } = loadNewRaceEditor(lib, {
    useLocation: () => location,
    navigate: (to, options) => calls.navigate.push([to, options]),
  })
  const root = lib.createRoot(document.getElementById('root'))
  t.after(async () => { await lib.act(async () => root.unmount()) })
  const race = {
    id: 'race-1',
    form: { name: '初始赛事', type: 'trail', date: '2027-05-01', groups: [{ name: '100K' }] },
  }
  await lib.act(async () => { root.render(lib.React.createElement(Editor, { race })) })
  await flush()

  // dirty=false：不推入守卫，也不拦截 popstate
  assert.equal(dom.window.history.state.__newRaceGuard, undefined)
  await lib.act(async () => {
    dom.window.history.replaceState({ usr: null, key: 'edit', idx: 1 }, '', '/admin/races/new?edit=race-1')
    dom.window.dispatchEvent(new dom.window.PopStateEvent('popstate'))
  })
  assert.equal(document.querySelector('[role="alertdialog"]'), null)
  assert.equal(dom.window.history.state.__newRaceGuard, undefined)

  const nameInput = document.querySelector('form.newrace-cols [name="name"]')
  assert.ok(nameInput)
  await setInput(nameInput, '修改后的赛事')
  await flush()
  assert.equal(dom.window.history.state.__newRaceGuard, true)
  assert.equal(dom.window.location.pathname, '/admin/races/new')
  assert.equal(dom.window.location.search, '?edit=race-1')

  const goBackToSameUrl = async () => {
    await lib.act(async () => {
      dom.window.history.replaceState({ usr: null, key: 'edit', idx: 1 }, '', '/admin/races/new?edit=race-1')
      dom.window.dispatchEvent(new dom.window.PopStateEvent('popstate'))
    })
  }
  const dialogButton = (dialog, text) => [...dialog.querySelectorAll('button')]
    .find((button) => button.textContent.trim() === text)

  await goBackToSameUrl()
  let dialog = document.querySelector('[role="alertdialog"]')
  assert.ok(dialog)
  assert.match(dialog.textContent, /未保存的修改/)
  await lib.act(async () => { dialogButton(dialog, '继续编辑').click() })
  assert.equal(document.querySelector('[role="alertdialog"]'), null)
  assert.equal(dom.window.history.state.__newRaceGuard, true)
  assert.equal(document.querySelector('form.newrace-cols [name="name"]').value, '修改后的赛事')
  assert.equal(calls.back, 0)

  await goBackToSameUrl()
  dialog = document.querySelector('[role="alertdialog"]')
  assert.ok(dialog)
  await lib.act(async () => { dialogButton(dialog, '放弃修改并离开').click() })
  assert.equal(document.querySelector('[role="alertdialog"]'), null)
  assert.equal(calls.back, 1)
  // 确认离开后允许本次 popstate 真正返回上一页，不再弹窗
  await lib.act(async () => {
    dom.window.history.replaceState({ usr: null, key: 'list', idx: 0 }, '', '/admin')
    dom.window.dispatchEvent(new dom.window.PopStateEvent('popstate'))
  })
  assert.equal(document.querySelector('[role="alertdialog"]'), null)
})

test('P1-19：NewRace 保存草稿后 dirty=false 不再拦截浏览器历史', async (t) => {
  const { lib, dom, flush, setInput } = await makeDom()
  dom.window.history.replaceState({ usr: null, key: 'list', idx: 0 }, '', '/admin')
  dom.window.history.pushState({ usr: null, key: 'new', idx: 1 }, '', '/admin/races/new')
  const { Editor } = loadNewRaceEditor(lib, {
    useLocation: () => ({ pathname: '/admin/races/new', search: '', hash: '' }),
  })
  const root = lib.createRoot(document.getElementById('root'))
  t.after(async () => { await lib.act(async () => root.unmount()) })
  await lib.act(async () => { root.render(lib.React.createElement(Editor)) })
  await flush()

  await setInput(document.querySelector('form.newrace-cols [name="name"]'), '草稿赛事')
  await flush()
  assert.equal(dom.window.history.state.__newRaceGuard, true)

  const saveDraft = [...document.querySelectorAll('button')]
    .find((button) => button.textContent.trim() === '保存草稿')
  assert.ok(saveDraft)
  await lib.act(async () => { saveDraft.click() })
  await flush()

  await lib.act(async () => {
    dom.window.history.replaceState({ usr: null, key: 'new', idx: 1 }, '', '/admin/races/new')
    dom.window.dispatchEvent(new dom.window.PopStateEvent('popstate'))
  })
  assert.equal(document.querySelector('[role="alertdialog"]'), null)
})

function loadPassword(lib, request) {
  const source = passwordSource
    .replace(/^import .*$/gm, '')
    .replace('export default function Password', 'function Password')
  const code = transformSync(source, { loader: 'jsx' }).code
  const { React } = lib
  const Link = ({ to, children }) => React.createElement('a', { href: to }, children)
  const PasswordInput = ({ label, ...props }) => React.createElement('input', props)
  return new Function(
    'React', 'useState', 'useRef', 'request', 'PasswordInput', 'Link',
    `${code}; return Password`,
  )(React, lib.useState, lib.useRef, request, PasswordInput, Link)
}

test('P2-18：修改密码校验错误关联到具体字段并聚焦', async (t) => {
  const { lib, flush } = await makeDom()
  let calls = 0
  const request = async () => {
    calls++
    throw Error('当前密码错误。')
  }
  const Password = loadPassword(lib, request)
  const root = lib.createRoot(document.getElementById('root'))
  t.after(async () => { await lib.act(async () => root.unmount()) })
  await lib.act(async () => {
    root.render(lib.React.createElement(Password, { username: 'admin', onChanged: () => {} }))
  })
  const form = document.querySelector('form')
  const submit = async () => {
    await lib.act(async () => {
      form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
      await Promise.resolve()
    })
    await flush()
  }
  document.getElementById('current-password').value = 'OldPassphrase-1'
  document.getElementById('new-password').value = 'short'
  document.getElementById('confirm-password').value = 'short'
  await submit()
  assert.equal(document.getElementById('new-password').getAttribute('aria-invalid'), 'true')
  assert.equal(document.getElementById('new-password').getAttribute('aria-describedby'), 'new-password-error')
  assert.match(document.getElementById('new-password-error').textContent, /至少需要 12 个字符/)
  assert.equal(document.getElementById('new-password-error').getAttribute('role'), 'alert')
  assert.equal(document.activeElement.id, 'new-password')

  document.getElementById('new-password').value = 'NewPassphrase-2026'
  document.getElementById('confirm-password').value = 'Different-2026'
  await submit()
  assert.equal(document.getElementById('confirm-password').getAttribute('aria-invalid'), 'true')
  assert.equal(document.getElementById('confirm-password').getAttribute('aria-describedby'), 'confirm-password-error')
  assert.match(document.getElementById('confirm-password-error').textContent, /不一致/)
  assert.equal(document.activeElement.id, 'confirm-password')

  document.getElementById('confirm-password').value = 'NewPassphrase-2026'
  await submit()
  assert.equal(calls, 1)
  assert.equal(document.getElementById('current-password').getAttribute('aria-invalid'), 'true')
  assert.equal(document.getElementById('current-password').getAttribute('aria-describedby'), 'current-password-error')
  assert.match(document.getElementById('current-password-error').textContent, /当前密码错误/)
  assert.equal(document.activeElement.id, 'current-password')
})

function loadAccountMenu(lib) {
  const start = adminAppSource.indexOf('const ACCOUNT_MENU_ITEMS')
  const end = adminAppSource.indexOf('function AdminTopNav')
  const source = adminAppSource.slice(start, end)
  const code = transformSync(source, { loader: 'jsx' }).code
  const { React } = lib
  const Link = ({ to, children, ...props }) => React.createElement('a', { href: to, ...props }, children)
  const Icon = () => null
  const fetchProfile = async () => null
  return new Function(
    'React', 'useState', 'useEffect', 'useRef', 'useId',
    'fetchProfile', 'avatarInitial', 'avatarSrc',
    'IconExternal', 'IconEdit', 'IconDatabase', 'IconLogout', 'IconShield', 'Link',
    `${code}; return AdminAccountMenu`,
  )(
    React, lib.useState, lib.useEffect, lib.useRef, lib.useId,
    fetchProfile, () => 'A', () => '', Icon, Icon, Icon, Icon, Icon, Link,
  )
}

test('P1-17：账号菜单支持方向键/Home/End/Esc/Tab、漫游 tabIndex 与焦点归还', async (t) => {
  const { lib, flush, click, keyDown } = await makeDom()
  const AdminAccountMenu = loadAccountMenu(lib)
  let loggedOut = 0
  const root = lib.createRoot(document.getElementById('root'))
  t.after(async () => { await lib.act(async () => root.unmount()) })
  await lib.act(async () => {
    root.render(lib.React.createElement(AdminAccountMenu, { username: 'admin', logout: () => { loggedOut++ } }))
  })
  await flush()
  const trigger = document.querySelector('.account-avatar-trigger')
  assert.equal(trigger.getAttribute('aria-haspopup'), 'menu')
  assert.equal(trigger.getAttribute('aria-expanded'), 'false')
  const controls = trigger.getAttribute('aria-controls')
  assert.ok(controls)
  await lib.act(async () => { trigger.focus() })
  await keyDown(trigger, 'ArrowDown')
  const menu = document.querySelector('[role="menu"]')
  assert.ok(menu)
  assert.equal(menu.id, controls)
  assert.equal(trigger.getAttribute('aria-expanded'), 'true')
  const items = () => [...document.querySelectorAll('[role="menuitem"]')]
  assert.equal(items().length, 6)
  assert.equal(document.activeElement, items()[0])
  assert.deepEqual(items().map((item) => item.tabIndex), [0, -1, -1, -1, -1, -1])

  await keyDown(document.activeElement, 'ArrowDown')
  assert.equal(document.activeElement, items()[1])
  assert.deepEqual(items().map((item) => item.tabIndex), [-1, 0, -1, -1, -1, -1])
  await keyDown(document.activeElement, 'End')
  assert.equal(document.activeElement, items()[5])
  await keyDown(document.activeElement, 'ArrowDown')
  assert.equal(document.activeElement, items()[0])
  await keyDown(document.activeElement, 'ArrowUp')
  assert.equal(document.activeElement, items()[5])
  await keyDown(document.activeElement, 'Home')
  assert.equal(document.activeElement, items()[0])

  await keyDown(document.activeElement, 'Escape')
  assert.equal(document.querySelector('[role="menu"]'), null)
  assert.equal(trigger.getAttribute('aria-expanded'), 'false')
  assert.equal(document.activeElement, trigger)

  // ArrowUp 打开时聚焦最后一项
  await keyDown(trigger, 'ArrowUp')
  assert.equal(document.activeElement, items()[5])
  await keyDown(document.activeElement, 'Tab')
  assert.equal(document.querySelector('[role="menu"]'), null)

  // 点击外部关闭
  await lib.act(async () => { trigger.click() })
  assert.ok(document.querySelector('[role="menu"]'))
  await lib.act(async () => {
    document.body.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }))
  })
  assert.equal(document.querySelector('[role="menu"]'), null)

  // 菜单项可点击触发动作
  await click(trigger)
  await click(items()[5])
  assert.equal(loggedOut, 1)
})
