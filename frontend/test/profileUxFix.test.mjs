import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import React, { act, useEffect, useRef, useState } from 'react'
import * as profileData from '../src/data/profile.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const profileSource = readFileSync(new URL('../src/pages/Profile.jsx', import.meta.url), 'utf8')
const stylesSource = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
const themeSource = readFileSync(new URL('../src/theme.css', import.meta.url), 'utf8')

let code = profileSource.replace(/^import[\s\S]*?from\s+['"][^'"]+['"]\s*$/gm, '')
code = code.replace('export default function Profile', 'function Profile')
code = code.replace('export function nudgeCropTransform', 'function nudgeCropTransform')
code = transformSync(code, { loader: 'jsx' }).code

const Icon = () => null
let createRoot = null
let createPortal = null

function makeLink() {
  return function Link({ to, children, ...rest }) {
    return React.createElement('a', { href: to, ...rest }, children)
  }
}

function ConfirmDialogStub({ open, title, description, confirmLabel, cancelLabel, onConfirm, onCancel }) {
  if (!open) return null
  return React.createElement('div', { role: 'alertdialog', 'aria-label': title },
    React.createElement('p', null, description),
    React.createElement('button', { type: 'button', onClick: onCancel }, cancelLabel),
    React.createElement('button', { type: 'button', onClick: onConfirm }, confirmLabel))
}

function loadProfileModule(overrides = {}) {
  return new Function(
    'React', 'useEffect', 'useRef', 'useState', 'useLocation', 'useNavigate', 'Link', 'createPortal',
    'ConfirmDialog', 'useApp',
    'IconAlert', 'IconCheck', 'IconEdit', 'IconInfo', 'IconSave', 'IconShield', 'IconX',
    'AVATAR_CROP_SIZE', 'avatarInitial', 'avatarSrc', 'avatarCropPreviewStyle', 'cropAvatarToCircle',
    'emptyProfileDetails', 'fetchProfileDetails', 'GENDER_OPTIONS', 'MAX_AVATAR_BYTES',
    'normalizeProfileDetails', 'PROFILE_LIMITS', 'readAvatarSource', 'uploadAvatarFile', 'validatePersonalInfo',
    `${code}; return { Profile, nudgeCropTransform }`,
  )(
    React, useEffect, useRef, useState,
    overrides.useLocation || (() => ({ pathname: '/profile', search: '', hash: '', state: null })),
    overrides.useNavigate || (() => () => {}),
    makeLink(), createPortal, overrides.ConfirmDialog || ConfirmDialogStub, overrides.useApp || (() => ({})),
    Icon, Icon, Icon, Icon, Icon, Icon, Icon,
    profileData.AVATAR_CROP_SIZE, profileData.avatarInitial, profileData.avatarSrc,
    profileData.avatarCropPreviewStyle, overrides.cropAvatarToCircle || profileData.cropAvatarToCircle,
    profileData.emptyProfileDetails, overrides.fetchProfileDetails || profileData.fetchProfileDetails,
    profileData.GENDER_OPTIONS, profileData.MAX_AVATAR_BYTES, profileData.normalizeProfileDetails,
    profileData.PROFILE_LIMITS, overrides.readAvatarSource || profileData.readAvatarSource,
    overrides.uploadAvatarFile || profileData.uploadAvatarFile, profileData.validatePersonalInfo,
  )
}

test('nudgeCropTransform 支持方向键、Shift 加速且不改变其他参数', () => {
  const { nudgeCropTransform } = loadProfileModule()
  const base = { scale: 1.5, offsetX: 10, offsetY: -4, rotation: 30 }
  assert.deepEqual(nudgeCropTransform(base, 'ArrowLeft'), { scale: 1.5, offsetX: 2, offsetY: -4, rotation: 30 })
  assert.deepEqual(nudgeCropTransform(base, 'ArrowRight'), { scale: 1.5, offsetX: 18, offsetY: -4, rotation: 30 })
  assert.deepEqual(nudgeCropTransform(base, 'ArrowUp'), { scale: 1.5, offsetX: 10, offsetY: -12, rotation: 30 })
  assert.deepEqual(nudgeCropTransform(base, 'ArrowDown'), { scale: 1.5, offsetX: 10, offsetY: 4, rotation: 30 })
  assert.deepEqual(nudgeCropTransform(base, 'ArrowRight', true), { scale: 1.5, offsetX: 34, offsetY: -4, rotation: 30 })
  assert.equal(nudgeCropTransform(base, 'Tab'), base)
  assert.deepEqual(base, { scale: 1.5, offsetX: 10, offsetY: -4, rotation: 30 })
})

test('头像裁剪键盘入口、说明、滑块标签与焦点样式均有替代实现', () => {
  assert.match(profileSource, /role="application"[\s\S]{0,160}tabIndex=\{0\}[\s\S]{0,200}aria-label="调整头像裁剪位置"/)
  assert.match(profileSource, /aria-describedby="avatar-crop-keyboard-help"[\s\S]{0,160}aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Shift\+ArrowLeft Shift\+ArrowRight Shift\+ArrowUp Shift\+ArrowDown"[\s\S]{0,80}onKeyDown=\{nudgeCrop\}/)
  assert.match(profileSource, /id="avatar-crop-keyboard-help"[\s\S]{0,120}方向键微调位置，按住 Shift 加速/)
  assert.match(profileSource, /aria-label="缩放头像"[\s\S]{0,60}aria-valuetext=/)
  assert.match(profileSource, /aria-label="旋转头像"[\s\S]{0,60}aria-valuetext=/)
  assert.match(stylesSource, /\.profile-crop-stage:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--focus-color\)[^}]*box-shadow:[^}]*var\(--focus-ring\)/)
  assert.match(stylesSource, /\.profile-crop-slider input\[type="range"\]:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--focus-color\)[^}]*box-shadow:[^}]*var\(--focus-ring\)/)
  assert.match(stylesSource, /\.profile-upload-label:focus-visible[^{]*\{[^}]*outline:\s*2px solid var\(--focus-color\)[^}]*box-shadow:[^}]*var\(--focus-ring\)/)
  assert.doesNotMatch(stylesSource, /\.profile-crop-stage[^{]*\{[^}]*outline:\s*(?:none|0)\b/)
  assert.match(themeSource, /\[data-theme="trail"\][^{]*\{[^}]*--focus-color:/)
  assert.match(themeSource, /\[data-theme="trail"\][^{]*\{[^}]*--focus-ring:/)
})

test('头像相关错误在弹窗内以 role=alert 保持展示，不落到页面顶部错误', () => {
  assert.match(profileSource, /id="avatar-error" className="field-error profile-avatar-error" role="alert"/)
  assert.match(profileSource, /setAvatarError\('头像图片不能超过 1024 KB，请压缩或更换图片后重试。'\)/)
  assert.match(profileSource, /(?:err\.message \|\| )?'裁剪预览失败。'/)
  assert.match(profileSource, /aria-describedby=\{avatarError \? 'avatar-error' : undefined\}/)
})

test('个人中心焦点规则不再使用 outline:none，并复用全局焦点 token', () => {
  const rules = [
    /\.profile-avatar-preview-btn:focus-visible\s*\{[^}]*\}/,
    /\.profile-summary-avatar-btn:focus-visible\s*\{[^}]*\}/,
    /\.profile-upload-label:focus-visible[^{]*\{[^}]*\}/,
    /\.profile-crop-stage:focus-visible\s*\{[^}]*\}/,
  ]
  for (const pattern of rules) {
    const match = stylesSource.match(pattern)
    assert.ok(match, `missing ${pattern}`)
    assert.match(match[0], /outline:\s*2px solid var\(--focus-color\)/)
    assert.match(match[0], /var\(--focus-ring\)/)
    assert.doesNotMatch(match[0], /outline:\s*(?:none|0)\b/)
  }
})

async function setupProfile(t, options = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'http://localhost/profile',
  })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  if (!createRoot) {
    createRoot = (await import('react-dom/client')).createRoot
    createPortal = (await import('react-dom')).createPortal
  }
  globalThis.requestAnimationFrame = (cb) => dom.window.setTimeout(cb, 0)
  dom.window.requestAnimationFrame = (cb) => dom.window.setTimeout(cb, 0)
  const nativeSetTimeout = dom.window.setTimeout.bind(dom.window)
  if (!dom.window.URL.createObjectURL) {
    dom.window.URL.createObjectURL = () => 'blob:test-preview'
    dom.window.URL.revokeObjectURL = () => {}
  } else {
    dom.window.URL.createObjectURL = () => 'blob:test-preview'
    dom.window.URL.revokeObjectURL = () => {}
  }
  const calls = { navigate: [], back: 0, saved: [] }
  const remote = {
    nickname: '跑者小明',
    realName: '王小明',
    gender: 'male',
    age: 30,
    height: 175,
    phone: '13800138000',
    ...options.remote,
  }
  let readAvatarSource = options.readAvatarSource || profileData.readAvatarSource
  let cropAvatarToCircle = options.cropAvatarToCircle || profileData.cropAvatarToCircle
  const fetchProfileDetails = options.fetchProfileDetails || (() => Promise.resolve(remote))
  const { Profile } = loadProfileModule({
    fetchProfileDetails,
    readAvatarSource: (...args) => readAvatarSource(...args),
    cropAvatarToCircle: (...args) => cropAvatarToCircle(...args),
    uploadAvatarFile: options.uploadAvatarFile,
    useNavigate: () => (to, navOptions) => calls.navigate.push([to, navOptions]),
    useApp: () => ({
      isLoggedIn: true,
      session: { loading: false, username: 'runner' },
      updateProfile: async (payload) => { calls.saved.push(payload); return { ...remote, ...payload } },
      openLogin: () => {},
    }),
  })
  dom.window.history.replaceState({ usr: null, key: 'initial', idx: 0 }, '', '/profile')
  const originalBack = dom.window.history.back
  try {
    dom.window.history.back = () => { calls.back += 1 }
  } catch {
    Object.defineProperty(dom.window.history, 'back', { value: () => { calls.back += 1 }, configurable: true })
  }
  const root = createRoot(document.getElementById('root'))
  const render = async () => { await act(async () => root.render(React.createElement(Profile))) }
  await render()
  let unmounted = false
  const unmount = async () => {
    if (unmounted) return
    unmounted = true
    await act(async () => root.unmount())
  }
  t.after(async () => {
    await unmount()
    try { dom.window.history.back = originalBack } catch {}
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })
  return {
    dom, calls, render, unmount,
    setReadAvatarSource: (fn) => { readAvatarSource = fn },
    setCropAvatarToCircle: (fn) => { cropAvatarToCircle = fn },
    flush: async (ms = 0) => act(async () => { await new Promise((resolve) => nativeSetTimeout(resolve, ms)) }),
    button: (text) => [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === text),
  }
}

function changeValue(input, value) {
  const view = input.ownerDocument.defaultView
  const setter = Object.getOwnPropertyDescriptor(view.HTMLInputElement.prototype, 'value').set
  setter.call(input, value)
  input.dispatchEvent(new view.Event('input', { bubbles: true }))
}

test('Profile 加载态、身份证标签/提示/错误关联与页面面包屑语义', async (t) => {
  let resolveProfile
  const ui = await setupProfile(t, {
    fetchProfileDetails: () => new Promise((resolve) => { resolveProfile = resolve }),
  })
  assert.equal(document.querySelector('.profile-loading').getAttribute('role'), 'status')
  assert.equal(document.querySelector('.crumb .now').getAttribute('aria-current'), 'page')
  await act(async () => { resolveProfile({ realName: '王小明' }); await Promise.resolve() })
  await ui.flush()
  const crumb = document.querySelector('.crumb .now')
  assert.equal(crumb.getAttribute('aria-current'), 'page')
  const label = document.querySelector('label[for="profile-id-card"]')
  assert.ok(label)
  assert.match(label.textContent, /身份证号/)
  const input = document.getElementById('profile-id-card')
  assert.equal(input.getAttribute('inputmode'), 'text')
  assert.equal(input.getAttribute('autocomplete'), 'off')
  assert.equal(input.getAttribute('autocapitalize'), 'characters')
  assert.equal(input.getAttribute('spellcheck'), 'false')
  assert.equal(input.getAttribute('aria-describedby'), 'profile-id-card-hint')
  const hint = document.getElementById('profile-id-card-hint')
  assert.match(hint.textContent, /脱敏/)
  await act(async () => {
    document.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
  })
  await ui.flush()
  assert.equal(input.getAttribute('aria-invalid'), 'true')
  assert.equal(input.getAttribute('aria-describedby'), 'profile-id-card-error profile-id-card-hint')
  const error = document.getElementById('profile-id-card-error')
  assert.equal(error.getAttribute('role'), 'alert')
  assert.match(error.textContent, /身份证/)
})

test('Profile 头像上传与裁剪预览错误显示在弹窗内并保持为 alert', async (t) => {
  const ui = await setupProfile(t)
  await ui.flush()
  await act(async () => {
    document.querySelector('.profile-avatar-preview-btn').click()
  })
  const dialog = document.querySelector('.avatar-edit-dialog')
  assert.ok(dialog)
  ui.setReadAvatarSource(async () => { throw new Error('无法读取该图片。') })
  const fileInput = document.getElementById('profile-avatar-input')
  Object.defineProperty(fileInput, 'files', { value: [{ name: 'bad.png', type: 'image/png' }], configurable: true })
  await act(async () => {
    fileInput.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  await ui.flush()
  let alert = document.getElementById('avatar-error')
  assert.ok(dialog.contains(alert))
  assert.equal(alert.getAttribute('role'), 'alert')
  assert.equal(alert.textContent, '无法读取该图片。')
  assert.equal(document.getElementById('profile-avatar-input').getAttribute('aria-describedby'), 'avatar-error')

  ui.setReadAvatarSource(async () => ({
    image: { naturalWidth: 400, naturalHeight: 300 },
    dataUrl: 'data:image/png;base64,AA==',
    name: 'good.png',
  }))
  ui.setCropAvatarToCircle(async () => { throw new Error('裁剪预览失败。') })
  await act(async () => {
    fileInput.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  await ui.flush()
  alert = document.getElementById('avatar-error')
  assert.ok(dialog.contains(alert))
  assert.equal(alert.getAttribute('role'), 'alert')
  assert.equal(alert.textContent, '裁剪预览失败。')
})

test('Profile 裁剪舞台方向键与 Shift 更新偏移，滑块可聚焦且带数值文本', async (t) => {
  const ui = await setupProfile(t, {
    readAvatarSource: async () => ({
      image: { naturalWidth: 400, naturalHeight: 300 },
      dataUrl: 'data:image/png;base64,AA==',
      name: 'good.png',
    }),
    cropAvatarToCircle: async () => new Blob(['preview-bytes'], { type: 'image/png' }),
  })
  await ui.flush()
  await act(async () => { document.querySelector('.profile-avatar-preview-btn').click() })
  const fileInput = document.getElementById('profile-avatar-input')
  Object.defineProperty(fileInput, 'files', { value: [{ name: 'good.png', type: 'image/png' }], configurable: true })
  await act(async () => { fileInput.dispatchEvent(new window.Event('change', { bubbles: true })) })
  await ui.flush()
  const stage = document.querySelector('.profile-crop-stage')
  assert.equal(stage.getAttribute('role'), 'application')
  assert.equal(stage.tabIndex, 0)
  assert.equal(stage.getAttribute('aria-describedby'), 'avatar-crop-keyboard-help')
  const image = stage.querySelector('img')
  const beforeLeft = image.style.left
  await act(async () => {
    stage.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
  })
  const afterRight = image.style.left
  assert.notEqual(afterRight, beforeLeft)
  await act(async () => {
    stage.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true, cancelable: true }))
  })
  assert.notEqual(image.style.top, '50%')
  const sliders = [...document.querySelectorAll('.profile-crop-slider input[type="range"]')]
  assert.equal(sliders.length, 2)
  assert.equal(sliders[0].getAttribute('aria-label'), '缩放头像')
  assert.equal(sliders[0].getAttribute('aria-valuetext'), '100%')
  assert.equal(sliders[1].getAttribute('aria-label'), '旋转头像')
  assert.equal(sliders[1].getAttribute('aria-valuetext'), '0 度')
})

test('Profile 有未保存修改时站内链接走确认弹窗，取消保留并继续编辑，确认后导航', async (t) => {
  const ui = await setupProfile(t)
  await ui.flush()
  const nickname = document.getElementById('profile-nickname')
  await act(async () => { changeValue(nickname, '新昵称') })
  await ui.flush()
  assert.equal(ui.dom.window.history.state.__profileGuard, true)

  const link = document.createElement('a')
  link.href = '/races'
  link.textContent = '赛事广场'
  document.body.appendChild(link)
  const click = new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
  await act(async () => { link.dispatchEvent(click) })
  assert.equal(click.defaultPrevented, true)
  const dialog = document.querySelector('[role="alertdialog"]')
  assert.ok(dialog)
  assert.match(dialog.textContent, /未保存的修改/)
  await act(async () => { ui.button('继续编辑').click() })
  assert.equal(document.querySelector('[role="alertdialog"]'), null)
  assert.equal(ui.calls.navigate.length, 0)

  await act(async () => { link.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })) })
  await act(async () => { ui.button('放弃修改并离开').click() })
  assert.deepEqual(ui.calls.navigate, [['/races', undefined]])
})

test('Profile 浏览器后退/前进触发确认，取消补回守卫，确认允许离开', async (t) => {
  const ui = await setupProfile(t)
  await ui.flush()
  await act(async () => { changeValue(document.getElementById('profile-nickname'), '新昵称') })
  await ui.flush()
  const guard = ui.dom.window.history.state
  assert.equal(guard.__profileGuard, true)

  await act(async () => {
    ui.dom.window.history.replaceState({ usr: null, key: 'prev', idx: guard.idx - 1 }, '', '/profile')
    ui.dom.window.dispatchEvent(new ui.dom.window.PopStateEvent('popstate'))
  })
  assert.ok(document.querySelector('[role="alertdialog"]'))
  await act(async () => { ui.button('继续编辑').click() })
  assert.equal(document.querySelector('[role="alertdialog"]'), null)
  assert.equal(ui.dom.window.history.state.__profileGuard, true)

  await act(async () => {
    ui.dom.window.history.replaceState({ usr: null, key: 'prev-2', idx: guard.idx - 1 }, '', '/profile')
    ui.dom.window.dispatchEvent(new ui.dom.window.PopStateEvent('popstate'))
  })
  await act(async () => { ui.button('放弃修改并离开').click() })
  assert.equal(ui.calls.back, 1)
})

test('头像上传即生效：同步 details 与快照，重置/取消不回填旧头像，保存提交新 avatarKey', async (t) => {
  const uploads = []
  const ui = await setupProfile(t, {
    remote: {
      nickname: '跑者小明', realName: '王小明', gender: 'male', age: 30, height: 175, phone: '13800138000',
      avatar: '/api/v1/avatars/old/a.png', avatarKey: 'avatars/old/a.png',
      emergencyContactName: '李四', emergencyContactPhone: '13900139000',
      hasIdCard: true, idCardMasked: '1101**********002X',
    },
    readAvatarSource: async () => ({
      image: { naturalWidth: 400, naturalHeight: 300 },
      dataUrl: 'data:image/png;base64,AA==',
    }),
    cropAvatarToCircle: async () => new Blob(['preview-bytes'], { type: 'image/png' }),
    uploadAvatarFile: async (file) => {
      uploads.push(file)
      return { avatar: '/api/v1/avatars/new/b.png', key: 'avatars/new/b.png' }
    },
  })
  await ui.flush()
  const avatarSrcOf = () => document.querySelector('.profile-avatar-preview-btn img')?.getAttribute('src') || ''
  assert.match(avatarSrcOf(), /avatars\/old\/a\.png/)

  await act(async () => { document.querySelector('.profile-avatar-preview-btn').click() })
  assert.equal(document.body.style.overflow, 'hidden')
  assert.equal(document.documentElement.style.overflow, 'hidden')
  const fileInput = document.getElementById('profile-avatar-input')
  Object.defineProperty(fileInput, 'files', { value: [{ name: 'good.png', type: 'image/png' }], configurable: true })
  await act(async () => { fileInput.dispatchEvent(new window.Event('change', { bubbles: true })) })
  await ui.flush()
  const confirm = ui.button('确认裁剪并上传')
  assert.ok(confirm)
  assert.equal(confirm.disabled, false)
  await act(async () => { confirm.click() })
  await ui.flush()
  assert.equal(uploads.length, 1)
  assert.equal(document.querySelector('.avatar-edit-dialog'), null)
  assert.equal(document.body.style.overflow, '')
  assert.equal(document.documentElement.style.overflow, '')
  assert.match(avatarSrcOf(), /avatars\/new\/b\.png/)
  const banner = document.querySelector('.profile-form .success-banner[role="status"]')
  assert.match(banner.textContent, /头像已更新/)
  assert.match(document.querySelector('.profile-save-note').textContent, /所有修改已保存/)

  // 重置修改以最新服务端资料为基准，不用旧 details 回填旧头像
  const nickname = document.getElementById('profile-nickname')
  await act(async () => { changeValue(nickname, '临时昵称') })
  assert.match(document.querySelector('.profile-save-note').textContent, /有未保存的修改/)
  await act(async () => { ui.button('重置修改').click() })
  assert.equal(nickname.value, '跑者小明')
  assert.match(avatarSrcOf(), /avatars\/new\/b\.png/)

  // 重新选择裁剪后取消：仍保留新头像
  await act(async () => { document.querySelector('.profile-avatar-preview-btn').click() })
  const input2 = document.getElementById('profile-avatar-input')
  Object.defineProperty(input2, 'files', { value: [{ name: 'good.png', type: 'image/png' }], configurable: true })
  await act(async () => { input2.dispatchEvent(new window.Event('change', { bubbles: true })) })
  await ui.flush()
  await act(async () => { ui.button('取消').click() })
  assert.match(avatarSrcOf(), /avatars\/new\/b\.png/)
  await act(async () => { document.querySelector('[aria-label="关闭头像编辑窗口"]').click() })

  // 之后保存个人信息提交的是新 avatarKey，不会把旧 key 写回覆盖新头像
  await act(async () => {
    document.querySelector('.profile-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
  })
  await ui.flush()
  assert.equal(ui.calls.saved.length, 1)
  assert.equal(ui.calls.saved[0].avatarKey, 'avatars/new/b.png')
  assert.match(avatarSrcOf(), /avatars\/new\/b\.png/)
})
