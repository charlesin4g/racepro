import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import React, { act, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const source = readFileSync(new URL('../src/pages/MyRaceDetail.jsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
const confirmSource = readFileSync(new URL('../src/components/ConfirmDialog.jsx', import.meta.url), 'utf8')
const code = transformSync(source.slice(source.indexOf('function RacePhotos')), { loader: 'jsx' }).code
const confirmCode = transformSync(
  confirmSource
    .replace(/^import .*$/gm, '')
    .replace('export default function ConfirmDialog', 'function ConfirmDialog'),
  { loader: 'jsx' },
).code
const photos = [1, 2, 3].map((id) => ({ id, fileUrl: `/photo-${id}` }))
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r }); return { promise, resolve } }

async function setup(t, initial = photos) {
  const dom = new JSDOM('<!doctype html><html><body><button id="outside">outside</button><div id="root"></div></body></html>', { url: 'http://localhost' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  window.confirm = () => true
  const api = { list: async () => initial, remove: async () => {}, batch: async () => ({ succeeded: 0, failures: [] }) }
  const Icon = () => null
  const ConfirmDialog = new Function('React', 'useEffect', 'useRef', 'createPortal', 'IconAlert', `${confirmCode}; return ConfirmDialog`)(
    React, useEffect, useRef, (node) => node, Icon,
  )
  const RacePhotos = new Function('React', 'useEffect', 'useRef', 'useState', 'useApp', 'fetchPhotos', 'deletePhoto', 'runPhotoBatch', 'uploadPhotoFile', 'MAX_PHOTOS_PER_RACE', 'IconAlert', 'IconCamera', 'IconImage', 'IconTrash', 'IconX', 'ConfirmDialog', `${code}; return RacePhotos`)(
    React, useEffect, useRef, useState, () => ({ isLoggedIn: true, session: { loading: false }, openLogin() {} }),
    (...args) => api.list(...args), (...args) => api.remove(...args), (...args) => api.batch(...args), () => {}, 20, Icon, Icon, Icon, Icon, Icon, ConfirmDialog,
  )
  const root = createRoot(document.getElementById('root'))
  await act(async () => root.render(React.createElement(RacePhotos, { raceId: 'race' })))
  t.after(async () => { await act(async () => root.unmount()); dom.window.close(); delete globalThis.window; delete globalThis.document })
  const click = async (node) => act(async () => node.click())
  const key = async (name, shiftKey = false) => {
    const event = new window.KeyboardEvent('keydown', { key: name, shiftKey, bubbles: true, cancelable: true })
    await act(async () => document.activeElement.dispatchEvent(event))
    return event
  }
  const trigger = (number = 1) => document.querySelector(`[aria-label="查看第 ${number} 张照片"]`)
  const dialog = () => document.querySelector('[role="dialog"]')
  const button = (text) => [...dialog().querySelectorAll('button')].find((node) => node.textContent.trim() === text)
  const confirmDialog = () => document.querySelector('[role="alertdialog"]')
  const confirmButton = (text) => [...confirmDialog().querySelectorAll('button')].find((node) => node.textContent.trim() === text)
  return { api, click, key, trigger, dialog, button, confirmDialog, confirmButton }
}

test('focus enters dialog and Tab wraps in both directions, skipping disabled navigation', async (t) => {
  const ui = await setup(t, [photos[0]])
  ui.trigger().focus()
  await ui.click(ui.trigger())
  const close = ui.dialog().querySelector('[aria-label="关闭大图"]')
  const remove = ui.button('删除这张照片')
  assert.equal(document.activeElement, close)
  assert.equal(ui.button('上一张').disabled, true)
  assert.equal(ui.button('下一张').disabled, true)
  assert.equal((await ui.key('Tab', true)).defaultPrevented, true)
  assert.equal(document.activeElement, remove)
  assert.equal((await ui.key('Tab')).defaultPrevented, true)
  assert.equal(document.activeElement, close)
  document.getElementById('outside').focus()
  await ui.key('Tab')
  assert.equal(document.activeElement, close)
})

test('close button, backdrop and Escape restore the triggering thumbnail', async (t) => {
  const ui = await setup(t)
  for (const method of ['button', 'backdrop', 'escape']) {
    const trigger = ui.trigger(2)
    trigger.focus()
    await ui.click(trigger)
    if (method === 'button') await ui.click(ui.dialog().querySelector('[aria-label="关闭大图"]'))
    else if (method === 'backdrop') {
      ui.dialog().dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }))
      // Chromium may focus the nearest focusable ancestor before the click.
      document.querySelector('section.personal-panel').focus()
      await ui.click(ui.dialog())
    }
    else await ui.key('Escape')
    assert.equal(ui.dialog(), null, method)
    assert.equal(document.activeElement === trigger, true, method)
  }
})

test('navigation retains dialog focus and wraps at enabled boundaries', async (t) => {
  const ui = await setup(t)
  await ui.click(ui.trigger(1))
  const next = ui.button('下一张')
  next.focus()
  await ui.click(next)
  assert.equal(document.activeElement, next)
  assert.equal(ui.button('上一张').disabled, false)
  ui.button('删除这张照片').focus()
  await ui.key('Tab')
  assert.equal(document.activeElement.getAttribute('aria-label'), '关闭大图')
})

test('successful delete focuses stable panel while refresh is pending and never steals later focus', async (t) => {
  const ui = await setup(t)
  const refresh = deferred()
  ui.api.list = () => refresh.promise
  await ui.click(ui.trigger(1))
  await ui.click(ui.button('删除这张照片'))
  assert.ok(ui.confirmDialog())
  assert.equal(document.activeElement, ui.confirmButton('取消'))
  await ui.click(ui.confirmButton('确认删除照片'))
  assert.equal(ui.dialog(), null)
  const panel = document.querySelector('section.personal-panel')
  assert.equal(document.activeElement, panel)
  document.getElementById('outside').focus()
  await act(async () => { refresh.resolve([photos[1], photos[2]]); await refresh.promise })
  assert.equal(document.activeElement.id, 'outside')
  assert.equal(document.querySelectorAll('.personal-photo-thumb').length, 2)
})

test('refresh failure after deletion leaves focus on the stable panel', async (t) => {
  const ui = await setup(t)
  ui.api.list = async () => { throw Error('network') }
  await ui.click(ui.trigger())
  await ui.click(ui.button('删除这张照片'))
  await ui.click(ui.confirmButton('确认删除照片'))
  assert.equal(ui.dialog(), null)
  assert.equal(document.activeElement, document.querySelector('section.personal-panel'))
  assert.match(document.body.textContent, /照片列表刷新失败/)
})

test('方向键切换照片并在边界保持，确认对话框打开时方向键不切换', async (t) => {
  const ui = await setup(t)
  await ui.click(ui.trigger(1))
  const bigAlt = () => ui.dialog().querySelector('img').getAttribute('alt')
  await ui.key('ArrowLeft')
  assert.equal(bigAlt(), '赛事照片 1/3 大图')
  await ui.key('ArrowRight')
  assert.equal(bigAlt(), '赛事照片 2/3 大图')
  assert.equal(ui.button('上一张').disabled, false)
  assert.equal(ui.button('下一张').disabled, false)
  await ui.key('ArrowRight')
  assert.equal(bigAlt(), '赛事照片 3/3 大图')
  await ui.key('ArrowRight')
  assert.equal(bigAlt(), '赛事照片 3/3 大图')
  assert.equal(ui.button('下一张').disabled, true)
  await ui.key('ArrowLeft')
  assert.equal(bigAlt(), '赛事照片 2/3 大图')
  await ui.click(ui.button('删除这张照片'))
  assert.ok(ui.confirmDialog())
  await ui.key('ArrowLeft')
  assert.equal(bigAlt(), '赛事照片 2/3 大图')
  await ui.click(ui.confirmButton('取消'))
  assert.equal(ui.dialog().querySelector('img').getAttribute('alt'), '赛事照片 2/3 大图')
})

test('灯箱打开锁定页面滚动并在关闭后恢复原有 overflow', async (t) => {
  const ui = await setup(t)
  document.body.style.overflow = 'scroll'
  document.documentElement.style.overflow = 'auto'
  await ui.click(ui.trigger(1))
  assert.equal(document.body.style.overflow, 'hidden')
  assert.equal(document.documentElement.style.overflow, 'hidden')
  await ui.key('Escape')
  assert.equal(ui.dialog(), null)
  assert.equal(document.body.style.overflow, 'scroll')
  assert.equal(document.documentElement.style.overflow, 'auto')
})

test('缩略图与灯箱图片有明确替代文本、懒加载与尺寸，上传入口具名且可聚焦', async (t) => {
  const ui = await setup(t)
  const thumbs = [...document.querySelectorAll('.personal-photo-thumb img')]
  assert.equal(thumbs.length, 3)
  thumbs.forEach((img, index) => {
    assert.equal(img.getAttribute('alt'), `赛事照片 ${index + 1}/3`)
    assert.equal(img.getAttribute('loading'), 'lazy')
    assert.equal(img.getAttribute('decoding'), 'async')
    assert.equal(img.getAttribute('width'), '320')
    assert.equal(img.getAttribute('height'), '320')
  })
  const input = document.getElementById('race-photo-input')
  assert.ok(input)
  assert.equal(input.getAttribute('aria-label'), '上传赛事照片')
  assert.equal(input.closest('label').getAttribute('for'), 'race-photo-input')
  assert.match(css, /\.personal-photo-upload-btn:has\(\.visually-hidden-input:focus-visible\) \{[^}]*outline: 2px solid var\(--focus-color\)/)
  assert.match(css, /\.personal-photo-lightbox \{[^}]*overflow-y: auto/)
  assert.match(css, /@media \(max-height: 560px\) \{[\s\S]*?\.personal-photo-lightbox img \{ max-height: 60dvh \}/)
  assert.match(css, /\.personal-photo-lightbox-close \{[^}]*width: 44px; height: 44px;/)
  await ui.click(ui.trigger(1))
  const big = ui.dialog().querySelector('img')
  assert.equal(big.getAttribute('alt'), '赛事照片 1/3 大图')
  assert.equal(big.getAttribute('loading'), null)
  assert.equal(big.getAttribute('decoding'), 'async')
})

test('closing during deletion falls back safely; delete failure keeps focus inside', async (t) => {
  const ui = await setup(t)
  const deletion = deferred()
  ui.api.remove = () => deletion.promise
  await ui.click(ui.trigger())
  await ui.click(ui.button('删除这张照片'))
  await ui.click(ui.confirmButton('确认删除照片'))
  assert.equal(ui.button('删除这张照片').disabled, true)
  await ui.key('Escape')
  assert.equal(document.activeElement, document.querySelector('section.personal-panel'))
  document.getElementById('outside').focus()
  await act(async () => { deletion.resolve(); await deletion.promise })
  assert.equal(document.activeElement.id, 'outside')
  ui.api.remove = async () => { throw Error('失败') }
  await ui.click(ui.trigger())
  const close = ui.dialog().querySelector('[aria-label="关闭大图"]')
  await ui.click(ui.button('删除这张照片'))
  await ui.click(ui.confirmButton('确认删除照片'))
  assert.ok(ui.dialog())
  assert.equal(document.activeElement, close)
  assert.match(ui.dialog().textContent, /失败/)
})
