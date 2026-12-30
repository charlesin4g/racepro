import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import React, { act, useEffect, useMemo, useRef, useState } from 'react'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const source = readFileSync(new URL('../src/pages/MyRaces.jsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
const theme = readFileSync(new URL('../src/theme.css', import.meta.url), 'utf8')
let code = source.replace(/^import[\s\S]*?from\s+['"][^'"]+['"]\s*$/gm, '').replace('export default function MyRaces', 'function MyRaces')
code = transformSync(code, { loader: 'jsx' }).code
const Icon = () => null
let createRoot = null

function Link({ to, children, ...rest }) {
  return React.createElement('a', { href: to, ...rest }, children)
}

function ConfirmDialogStub({ open, id, title, description, confirmLabel = '确认', cancelLabel = '取消', onConfirm, onCancel }) {
  if (!open) return null
  return React.createElement('div', { role: 'alertdialog', id, 'aria-label': title },
    React.createElement('h2', null, title),
    React.createElement('p', null, description),
    React.createElement('button', { type: 'button', onClick: onCancel }, cancelLabel),
    React.createElement('button', { type: 'button', onClick: onConfirm }, confirmLabel))
}

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

async function setup(t, { races = [], query = '', requestImpl, setQuery } = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/#my-races' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  if (!createRoot) createRoot = (await import('react-dom/client')).createRoot
  const state = { races, calls: [], removed: [], queries: [] }
  const request = (...args) => {
    state.calls.push(args)
    return requestImpl ? requestImpl(...args) : new Promise(() => {})
  }
  const useApp = () => ({
    myRaces: state.races,
    removeMyRace: (raceId) => state.removed.push(raceId),
  })
  const useOutletContext = () => ({
    myRacesQuery: query,
    setMyRacesQuery: (value) => { state.queries.push(value); setQuery?.(value) },
  })
  const MyRaces = new Function(
    'React', 'useEffect', 'useMemo', 'useRef', 'useState',
    'Link', 'useOutletContext', 'useApp', 'request', 'cardLocation', 'ConfirmDialog',
    'IconCalendar', 'IconCheck', 'IconMountain', 'IconPin', 'IconRunner', 'IconStar', 'IconX',
    `${code}; return MyRaces`,
  )(
    React, useEffect, useMemo, useRef, useState,
    Link, useOutletContext, useApp, request, () => '杭州 · 浙江', ConfirmDialogStub,
    Icon, Icon, Icon, Icon, Icon, Icon, Icon,
  )
  const root = createRoot(document.getElementById('root'))
  const render = async () => { await act(async () => root.render(React.createElement(MyRaces))) }
  await render()
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })
  return {
    dom, state, render,
    flush: async () => { await act(async () => { await Promise.resolve() }) },
    button: (text) => [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === text),
    card: (name) => [...document.querySelectorAll('.my-race-card')].find((node) => node.textContent.includes(name)),
  }
}

test('MyRaces 区分加载、成功与失败，展示错误并可重试恢复', async (t) => {
  const a = deferred()
  const b = deferred()
  const retry = deferred()
  let bAttempts = 0
  const ui = await setup(t, {
    races: [
      { raceId: 'a', name: '快照A', date: '2026-01-02', selectedGroups: [] },
      { raceId: 'b', name: '快照B', date: '2026-01-03', selectedGroups: [] },
    ],
    requestImpl: (path) => {
      if (path.endsWith('/a')) return a.promise
      bAttempts += 1
      return bAttempts === 1 ? b.promise : retry.promise
    },
  })
  assert.equal(ui.state.calls.length, 2)
  assert.equal(document.querySelector('.my-races-sync').getAttribute('role'), 'status')
  assert.equal(document.querySelectorAll('.my-race-sync').length, 2)
  assert.equal(document.querySelector('.my-race-sync').getAttribute('role'), 'status')
  assert.ok(ui.card('快照A'))
  assert.ok(ui.card('快照B'))

  await act(async () => {
    a.resolve({ name: '最新A', date: '2026-02-01', location: '杭州', type: 'trail', status: 'finished' })
    await Promise.resolve()
  })
  await ui.flush()
  assert.equal(ui.state.calls.length, 2)
  assert.match(ui.card('最新A').textContent, /2026-02-01/)
  assert.equal(ui.card('最新A').querySelector('.my-race-sync'), null)

  await act(async () => {
    b.reject(new Error('网络故障'))
    await Promise.resolve()
  })
  await ui.flush()
  const topError = document.querySelector('.my-races-sync.error')
  assert.ok(topError)
  assert.equal(topError.getAttribute('role'), 'status')
  assert.match(topError.textContent, /有 1 场赛事/)
  const cardError = ui.card('快照B').querySelector('.my-race-load-error')
  assert.equal(cardError.getAttribute('role'), 'alert')
  assert.match(cardError.textContent, /网络故障/)
  const retryButton = ui.button('重试加载赛事详情')
  assert.ok(retryButton)
  await act(async () => { retryButton.click() })
  assert.equal(ui.state.calls.length, 3)
  assert.equal(ui.state.calls[2][0], 'races/b')
  assert.equal(ui.card('快照B').querySelector('.my-race-sync').getAttribute('role'), 'status')
  assert.equal(document.querySelector('.my-races-sync.error'), null)
  await act(async () => {
    retry.resolve({ name: '恢复B', date: '2026-03-01', location: '成都', type: 'marathon', status: 'finished' })
    await Promise.resolve()
  })
  await ui.flush()
  assert.ok(ui.card('恢复B'))
  assert.equal(document.querySelector('.my-race-load-error'), null)
  assert.equal(document.querySelector('.my-races-sync'), null)
})

test('MyRaces 空列表提示去赛事广场', async (t) => {
  await setup(t, { races: [] })
  assert.match(document.querySelector('.empty-list').textContent, /还没有加入任何赛事/)
  assert.equal(document.querySelector('.empty-list a').getAttribute('href'), '/races')
})

test('MyRaces 搜索无结果提示与清除搜索', async (t) => {
  const searched = await setup(t, {
    races: [{ raceId: 'a', name: '比赛A', date: '2026-01-02', selectedGroups: [] }],
    query: '不存在的赛事',
    requestImpl: () => new Promise(() => {}),
  })
  assert.match(document.querySelector('.empty-list').textContent, /没有符合搜索条件的赛事/)
  await act(async () => { searched.button('清除搜索').click() })
  assert.deepEqual(searched.state.queries, [''])
})

test('MyRaces 超过 6 个组别可展开/收起并暴露隐藏组别名', async (t) => {
  const groups = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G9']
  const ui = await setup(t, {
    races: [{ raceId: 'a', name: '比赛A', date: '2026-01-02', selectedGroups: groups }],
    requestImpl: () => new Promise(() => {}),
  })
  const card = ui.card('比赛A')
  const pills = () => [...card.querySelectorAll('.card-tags > span.pill:not(.my-race-groups-toggle)')].map((node) => node.textContent)
  assert.equal(pills().length, 6)
  const toggle = card.querySelector('.my-race-groups-toggle')
  assert.equal(toggle.textContent, '+3')
  assert.equal(toggle.getAttribute('aria-expanded'), 'false')
  assert.match(toggle.getAttribute('aria-label'), /展开其余 3 个组别：G7、G8、G9/)
  assert.match(toggle.getAttribute('title'), /G7、G8、G9/)
  await act(async () => { toggle.click() })
  assert.equal(card.querySelector('.my-race-groups-toggle').textContent, '收起')
  assert.equal(card.querySelector('.my-race-groups-toggle').getAttribute('aria-expanded'), 'true')
  assert.match(card.querySelector('.my-race-groups-toggle').getAttribute('aria-label'), /收起其余 3 个组别/)
  assert.equal(pills().length, 9)
  await act(async () => { card.querySelector('.my-race-groups-toggle').click() })
  assert.equal(pills().length, 6)
  assert.equal(card.querySelector('.my-race-groups-toggle').getAttribute('aria-expanded'), 'false')
})

test('MyRaces 提供可见移除按钮并经确认对话框后移除', async (t) => {
  const ui = await setup(t, {
    races: [{ raceId: 'a', name: '比赛A', date: '2026-01-02', selectedGroups: [] }],
    requestImpl: () => new Promise(() => {}),
  })
  const removeButton = ui.button('移除')
  assert.ok(removeButton)
  assert.equal(removeButton.getAttribute('aria-label'), '移除「比赛A」')
  assert.match(removeButton.className, /danger/)
  assert.match(removeButton.className, /my-race-remove-btn/)
  await act(async () => { removeButton.click() })
  let dialog = document.querySelector('[role="alertdialog"]')
  assert.ok(dialog)
  assert.match(dialog.textContent, /移除我的赛事/)
  assert.match(dialog.textContent, /已填写的成绩记录不会被删除/)
  await act(async () => { ui.button('取消').click() })
  assert.equal(document.querySelector('[role="alertdialog"]'), null)
  assert.deepEqual(ui.state.removed, [])
  await act(async () => { removeButton.click() })
  dialog = document.querySelector('[role="alertdialog"]')
  await act(async () => { ui.button('确认移除').click() })
  assert.deepEqual(ui.state.removed, ['a'])
  assert.equal(document.querySelector('[role="alertdialog"]'), null)
  const notice = document.querySelector('.my-races-notice')
  assert.equal(notice.getAttribute('role'), 'status')
  assert.match(notice.textContent, /已从我的赛事移除「比赛A」/)
})

test('MyRaces 样式：状态提示、移除与展开按钮可触达并适配林野主题', () => {
  assert.match(css, /\.my-race-remove-btn \{[^}]*min-width: 44px; min-height: 44px/)
  assert.match(css, /\.my-race-groups-toggle:focus-visible \{[^}]*var\(--focus-color\)/)
  assert.match(css, /\.my-race-load-error \{[^}]*var\(--red-bg\)/)
  assert.match(theme, /\[data-theme="trail"\][^{]*\.my-race-load-error[^{]*\{[^}]*var\(--trail-status-red-bg\)/)
  assert.match(source, /aria-expanded=\{expanded\}/)
  assert.match(source, /className="btn sm danger my-race-remove-btn"/)
  assert.doesNotMatch(css, /\.my-race-remove-btn\s*\{[^}]*display:\s*none/)
})
