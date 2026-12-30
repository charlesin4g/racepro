import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import React, { act, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createPortal } from 'react-dom'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const source = readFileSync(new URL('../src/components/ConfirmDialog.jsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
const theme = readFileSync(new URL('../src/theme.css', import.meta.url), 'utf8')
const code = transformSync(
  source
    .replace(/^import .*$/gm, '')
    .replace('export default function ConfirmDialog', 'function ConfirmDialog'),
  { loader: 'jsx' },
).code
const Icon = () => null
const ConfirmDialog = new Function('React', 'useEffect', 'useRef', 'createPortal', 'IconAlert', `${code}; return ConfirmDialog`)(
  React, useEffect, useRef, createPortal, Icon,
)

async function setup(t, initialProps = {}) {
  const dom = new JSDOM('<!doctype html><html><body><button id="trigger">打开</button><div id="root"></div></body></html>', { url: 'http://localhost' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const calls = { confirm: 0, cancel: 0 }
  let setCurrentProps = () => {}
  function Harness() {
    const [open, setOpen] = useState(true)
    const [props, setProps] = useState(initialProps)
    setCurrentProps = setProps
    return React.createElement(ConfirmDialog, {
      open,
      id: 'test-confirm',
      title: '删除成绩记录',
      description: '删除后不可恢复。',
      confirmLabel: '确认删除',
      cancelLabel: '取消',
      danger: true,
      onCancel: () => { calls.cancel += 1; setOpen(false); props.onCancel?.() },
      onConfirm: () => { calls.confirm += 1; setOpen(false); props.onConfirm?.() },
      ...props,
      ...(props.busy !== undefined ? { open: true } : {}),
    })
  }
  const root = createRoot(document.getElementById('root'))
  const trigger = document.getElementById('trigger')
  trigger.focus()
  await act(async () => root.render(React.createElement(Harness)))
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })
  const dialog = () => document.querySelector('[role="alertdialog"]')
  const button = (text) => [...dialog().querySelectorAll('button')].find((node) => node.textContent.trim() === text)
  const click = async (node) => act(async () => node.click())
  const key = async (name, shiftKey = false) => {
    const event = new window.KeyboardEvent('keydown', { key: name, shiftKey, bubbles: true, cancelable: true })
    await act(async () => document.activeElement.dispatchEvent(event))
    return event
  }
  return { dom, calls, dialog, button, click, key, trigger, setCurrentProps }
}

test('确认对话框为 alertdialog，标题/说明关联且初始焦点在取消按钮并锁定背景滚动', async (t) => {
  const ui = await setup(t)
  const dialog = ui.dialog()
  assert.ok(dialog)
  assert.equal(dialog.getAttribute('aria-modal'), 'true')
  const titleId = dialog.getAttribute('aria-labelledby')
  const descId = dialog.getAttribute('aria-describedby')
  assert.equal(document.getElementById(titleId).textContent, '删除成绩记录')
  assert.equal(document.getElementById(descId).textContent, '删除后不可恢复。')
  assert.equal(document.activeElement, ui.button('取消'))
  assert.match(ui.button('确认删除').className, /danger/)
  assert.equal(document.body.style.overflow, 'hidden')
  assert.equal(ui.dom.window.document.documentElement.style.overflow, 'hidden')
})

test('Tab 在取消和确认之间循环，Esc 取消并归还焦点和滚动', async (t) => {
  const ui = await setup(t)
  ui.button('确认删除').focus()
  assert.equal((await ui.key('Tab')).defaultPrevented, true)
  assert.equal(document.activeElement, ui.button('取消'))
  assert.equal((await ui.key('Tab', true)).defaultPrevented, true)
  assert.equal(document.activeElement, ui.button('确认删除'))
  assert.equal((await ui.key('Escape')).defaultPrevented, true)
  assert.equal(ui.calls.cancel, 1)
  assert.equal(ui.calls.confirm, 0)
  assert.equal(ui.dialog(), null)
  assert.equal(document.activeElement, ui.trigger)
  assert.equal(document.body.style.overflow, '')
  assert.equal(ui.dom.window.document.documentElement.style.overflow, '')
})

test('点击确认触发回调；restoreFocusOnConfirm=false 时不把焦点还给触发器', async (t) => {
  const ui = await setup(t, { restoreFocusOnConfirm: false })
  await ui.click(ui.button('确认删除'))
  assert.equal(ui.calls.confirm, 1)
  assert.equal(ui.dialog(), null)
  assert.notEqual(document.activeElement, ui.trigger)
})

test('点击遮罩取消；busy 时忽略 Esc/遮罩并聚焦对话框自身', async (t) => {
  const ui = await setup(t, { busy: true })
  assert.equal(document.activeElement, ui.dialog())
  await ui.key('Escape')
  assert.equal(ui.calls.cancel, 0)
  assert.ok(ui.dialog())
  const overlay = document.querySelector('.confirm-overlay')
  await act(async () => {
    overlay.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }))
  })
  assert.equal(ui.calls.cancel, 0)
  await act(async () => { ui.setCurrentProps({ busy: false }) })
  await act(async () => {
    overlay.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }))
  })
  assert.equal(ui.calls.cancel, 1)
})

test('确认对话框危险层级在经典与林野主题均使用实色高对比 token', () => {
  assert.match(css, /\.confirm-dialog-actions \.btn\.danger \{ background: var\(--red\); border-color: var\(--red\); color: #fff \}/)
  assert.match(css, /\.confirm-dialog-actions \.btn \{ min-width: 96px; min-height: 44px;/)
  assert.match(theme, /\[data-theme="trail"\] :is\(\.confirm-dialog-icon, \.profile-avatar-error, \.my-races-sync\.error, \.my-race-load-error, \.personal-race-sync\.error\)/)
  assert.match(theme, /\[data-theme="trail"\] \.confirm-dialog-actions \.btn\.danger \{ background: var\(--trail-status-red\); border-color: var\(--trail-status-red\); color: var\(--surface\) \}/)
})
