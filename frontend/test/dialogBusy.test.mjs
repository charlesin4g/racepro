// 弹层一致性：busy 期间 ModalDialog / LoginDialog 忽略 Esc、遮罩与关闭按钮。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import React, { act, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createPortal } from 'react-dom'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
const strip = (source, name) => transformSync(
  source.replace(/^import .*$/gm, '').replace(`export default function ${name}`, `function ${name}`),
  { loader: 'jsx' },
).code

function mountGlobal(dom) {
  globalThis.window = dom.window
  globalThis.document = dom.window.document
}

test('ModalDialog busy 时忽略 Esc、遮罩与关闭按钮，非 busy 时正常关闭', async (t) => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost' })
  mountGlobal(dom)
  const code = strip(read('components/ModalDialog.jsx'), 'ModalDialog')
  const ModalDialog = new Function(
    'React', 'useEffect', 'useRef', 'createPortal', 'IconX',
    `${code}; return ModalDialog`,
  )(React, useEffect, useRef, createPortal, () => null)
  let closed = 0
  function Harness() {
    const [busy, setBusy] = useState(true)
    globalThis.__setModalBusy = setBusy
    return React.createElement(ModalDialog, {
      open: true,
      id: 'busy-modal',
      title: '测试弹层',
      busy,
      onClose: () => { closed += 1 },
    }, React.createElement('p', null, '内容'))
  }
  const root = createRoot(document.getElementById('root'))
  await act(async () => root.render(React.createElement(Harness)))
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })
  const dialog = document.getElementById('busy-modal')
  const overlay = dialog.parentElement
  const escape = async () => {
    await act(async () => {
      document.activeElement.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
  }
  await escape()
  assert.equal(closed, 0)
  await act(async () => {
    overlay.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true, cancelable: true }))
  })
  assert.equal(closed, 0)
  const closeButton = overlay.querySelector('.decision-dialog-close')
  assert.equal(closeButton.disabled, true)
  await act(async () => { closeButton.click() })
  assert.equal(closed, 0)

  await act(async () => { globalThis.__setModalBusy(false) })
  await escape()
  assert.equal(closed, 1)
  await act(async () => {
    overlay.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true, cancelable: true }))
  })
  assert.equal(closed, 2)
})

test('LoginDialog 提交中忽略 Esc、遮罩与关闭按钮，完成后不再阻塞关闭', async (t) => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost' })
  mountGlobal(dom)
  const code = strip(read('components/LoginDialog.jsx'), 'LoginDialog')
  const calls = { close: 0, navigate: [], logout: 0 }
  let resolveLogin
  const login = () => new Promise((resolve) => { resolveLogin = resolve })
  const useApp = () => ({
    loginOpen: true,
    closeLogin: () => { calls.close += 1 },
    login,
    session: {},
  })
  const useNavigate = () => (...args) => { calls.navigate.push(args) }
  const Link = ({ to, children, ...rest }) => React.createElement('a', { href: to, ...rest }, children)
  const PasswordInput = (props) => React.createElement('input', { ...props, type: 'password' })
  const LoginDialog = new Function(
    'React', 'useEffect', 'useRef', 'useState', 'createPortal', 'Link', 'useNavigate',
    'IconShield', 'IconX', 'useApp', 'takeLoginReturn', 'ROUTES', 'PasswordInput',
    `${code}; return LoginDialog`,
  )(
    React, useEffect, useRef, useState, createPortal, Link, useNavigate,
    () => null, () => null, useApp, () => '/races', { REGISTER: '/register' }, PasswordInput,
  )
  const root = createRoot(document.getElementById('root'))
  await act(async () => root.render(React.createElement(LoginDialog)))
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })
  const overlay = document.querySelector('.login-overlay')
  const dialog = document.querySelector('.login-dialog')
  await act(async () => {
    dialog.querySelector('form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }))
  })
  assert.equal(dialog.querySelector('.login-submit').disabled, true)
  await act(async () => {
    document.activeElement.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  })
  assert.equal(calls.close, 0)
  await act(async () => {
    overlay.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true, cancelable: true }))
  })
  assert.equal(calls.close, 0)
  const closeButton = dialog.querySelector('.login-close')
  assert.equal(closeButton.disabled, true)
  await act(async () => { closeButton.click() })
  assert.equal(calls.close, 0)

  await act(async () => {
    resolveLogin({ username: 'runner', role: 'runner' })
    await Promise.resolve()
  })
  assert.deepEqual(calls.navigate, [['/races', { replace: true }]])
  assert.equal(dialog.querySelector('.login-submit').disabled, false)
  await act(async () => {
    document.activeElement.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  })
  assert.equal(calls.close, 1)
})
