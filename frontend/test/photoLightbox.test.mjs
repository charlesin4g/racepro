import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import React, { useEffect, useRef, useState } from 'react'
import { act, create } from 'react-test-renderer'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const source = readFileSync(new URL('../src/pages/MyRaceDetail.jsx', import.meta.url), 'utf8')
const code = transformSync(source.slice(source.indexOf('function RacePhotos')), { loader: 'jsx' }).code
const photos = [1, 2, 3].map((id) => ({ id, fileUrl: `/photo-${id}` }))
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b }); return { promise, resolve, reject } }

async function setup(initial = photos) {
  const listeners = new Map()
  globalThis.window = { confirm: () => true, addEventListener: (key, fn) => listeners.set(key, fn), removeEventListener: (key) => listeners.delete(key) }
  const api = { list: async () => initial, remove: async () => {}, batch: async () => ({ succeeded: 0, failures: [] }), session: { loading: false }, loggedIn: true }
  const Icon = () => null
  const ConfirmDialog = ({ open, title, confirmLabel = '确认', cancelLabel = '取消', onConfirm, onCancel }) => (
    open ? React.createElement(
      'div',
      { role: 'alertdialog' },
      React.createElement('p', null, title),
      React.createElement('button', { type: 'button', onClick: onCancel }, cancelLabel),
      React.createElement('button', { type: 'button', onClick: onConfirm }, confirmLabel),
    ) : null
  )
  const RacePhotos = new Function('React', 'useEffect', 'useRef', 'useState', 'useApp', 'fetchPhotos', 'deletePhoto', 'runPhotoBatch', 'uploadPhotoFile', 'MAX_PHOTOS_PER_RACE', 'IconAlert', 'IconCamera', 'IconImage', 'IconTrash', 'IconX', 'ConfirmDialog', `${code}; return RacePhotos`)(
    React, useEffect, useRef, useState, () => ({ isLoggedIn: api.loggedIn, session: api.session, openLogin() {} }),
    (...args) => api.list(...args), (...args) => api.remove(...args), (...args) => api.batch(...args), () => {}, 20, Icon, Icon, Icon, Icon, Icon, ConfirmDialog,
  )
  let renderer
  await act(async () => { renderer = create(React.createElement(RacePhotos, { raceId: 'race' })) })
  const root = renderer.root
  const button = (label) => root.findAllByType('button').find((node) => node.props['aria-label'] === label || node.children.some((child) => typeof child === 'string' && child.trim() === label))
  const dialog = () => root.findAllByProps({ role: 'dialog' })[0]
  const click = async (node) => act(async () => { node.props.onClick({ stopPropagation() {} }) })
  return { api, root, renderer, button, dialog, click, listeners }
}

test('navigation follows current order, stops at edges, and supports close', async () => {
  const t = await setup()
  assert.equal(t.root.findAllByProps({ className: 'personal-photo-delete' }).length, 0)
  await t.click(t.button('查看第 1 张照片'))
  assert.equal(t.button('上一张').props.disabled, true)
  await t.click(t.button('下一张'))
  assert.equal(t.dialog().findByType('img').props.src, '/photo-2')
  await t.click(t.button('下一张'))
  assert.equal(t.button('下一张').props.disabled, true)
  await t.click(t.dialog())
  assert.equal(t.dialog(), undefined)
  await t.click(t.button('查看第 1 张照片'))
  await act(async () => t.button('关闭大图').parent.props.onClick())
  assert.equal(t.dialog(), undefined)
})

test('single photo has both navigation buttons disabled', async () => {
  const t = await setup([photos[0]])
  await t.click(t.button('查看第 1 张照片'))
  assert.equal(t.button('上一张').props.disabled, true)
  assert.equal(t.button('下一张').props.disabled, true)
})

test('cancel and delete failure keep preview, successful deletion closes and refreshes', async () => {
  const t = await setup()
  await t.click(t.button('查看第 2 张照片'))
  let calls = 0
  t.api.remove = async () => { calls++; throw Error('删除失败') }
  await t.click(t.button('删除这张照片'))
  assert.equal(calls, 0)
  assert.ok(t.root.findAllByProps({ role: 'alertdialog' }).length)
  await t.click(t.button('取消'))
  assert.equal(calls, 0)
  assert.equal(t.root.findAllByProps({ role: 'alertdialog' }).length, 0)
  assert.ok(t.dialog())
  await t.click(t.button('删除这张照片'))
  await t.click(t.button('确认删除照片'))
  assert.ok(t.dialog().findAllByProps({ role: 'alert' }).some((n) => n.children.includes('删除失败')))
  t.api.remove = async (id) => { assert.equal(id, 2) }
  t.api.list = async () => [photos[0], photos[2]]
  await t.click(t.button('删除这张照片'))
  await t.click(t.button('确认删除照片'))
  assert.equal(t.dialog(), undefined)
  assert.equal(t.root.findAllByProps({ className: 'personal-photo-cell' }).length, 2)
})

test('refresh failure after deletion reports refresh, not delete failure', async () => {
  const t = await setup()
  await t.click(t.button('查看第 1 张照片'))
  t.api.list = async () => { throw Error('network') }
  await t.click(t.button('删除这张照片'))
  await t.click(t.button('确认删除照片'))
  assert.equal(t.dialog(), undefined)
  assert.ok(t.root.findAllByProps({ role: 'alert' }).some((n) => n.children.includes('照片列表刷新失败，请刷新页面后重试。')))
})

test('a refreshed list follows photo IDs and closes a missing preview', async () => {
  const t = await setup()
  await t.click(t.button('查看第 2 张照片'))
  t.api.batch = async () => ({ succeeded: 1, failures: [] })
  t.api.list = async () => [photos[2], photos[1], photos[0]]
  await act(async () => { t.root.findByType('input').props.onChange({ target: { files: [{}], value: '' } }) })
  assert.equal(t.dialog().findByType('img').props.src, '/photo-2')
  await t.click(t.button('下一张'))
  assert.equal(t.dialog().findByType('img').props.src, '/photo-1')
  t.api.list = async () => [photos[1]]
  await act(async () => { t.root.findByType('input').props.onChange({ target: { files: [{}], value: '' } }) })
  assert.equal(t.dialog(), undefined)
})

test('upload and delete share a synchronous lock and navigation cannot race deletion', async () => {
  const t = await setup()
  await t.click(t.button('查看第 2 张照片'))
  const wait = deferred()
  let deleted = 0
  t.api.remove = async () => { deleted++; await wait.promise }
  await act(async () => { t.button('删除这张照片').props.onClick() })
  assert.equal(deleted, 0)
  let operation
  await act(async () => { operation = t.button('确认删除照片').props.onClick() })
  assert.equal(deleted, 1)
  assert.equal(t.button('下一张').props.disabled, true)
  assert.equal(t.root.findByType('input').props.disabled, true)
  await act(async () => { t.button('下一张').props.onClick(); t.root.findByType('input').props.onChange({ target: { files: [{}], value: '' } }) })
  assert.equal(t.dialog().findByType('img').props.src, '/photo-2')
  assert.equal(deleted, 1)
  await act(async () => { wait.resolve(); await operation })
  await t.click(t.button('查看第 1 张照片'))
  const upload = deferred()
  let batches = 0
  t.api.batch = async () => { batches++; await upload.promise; return { succeeded: 0, failures: [] } }
  let pending
  await act(async () => { pending = t.root.findByType('input').props.onChange({ target: { files: [{}], value: '' } }) })
  assert.equal(t.button('查看第 1 张照片').props.disabled, true)
  assert.equal(t.button('删除这张照片').props.disabled, true)
  await act(async () => { t.button('删除这张照片').props.onClick() })
  assert.equal(t.root.findAllByProps({ role: 'alertdialog' }).length, 0)
  assert.equal(deleted, 1)
  assert.equal(batches, 1)
  await act(async () => { upload.resolve(); await pending })
})
