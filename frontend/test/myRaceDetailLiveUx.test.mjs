import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import React, { act, useEffect, useState } from 'react'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const source = readFileSync(new URL('../src/pages/MyRaceDetail.jsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
const theme = readFileSync(new URL('../src/theme.css', import.meta.url), 'utf8')
const slice = source.slice(source.indexOf('function PersonalRace'), source.indexOf('function OfficialHint'))
const code = transformSync(slice, { loader: 'jsx' }).code
let createRoot = null

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

async function setup(t, requestImpl) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/#my-race/race-a' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  if (!createRoot) createRoot = (await import('react-dom/client')).createRoot
  const state = { requests: [], resultsProps: [], photosProps: [], checklistProps: [] }
  const request = (...args) => {
    state.requests.push(args)
    return requestImpl(...args)
  }
  const Link = ({ to, children, ...rest }) => React.createElement('a', { href: to, ...rest }, children)
  const RaceResults = (props) => {
    state.resultsProps.push(props)
    return React.createElement('div', { 'data-results-live': props.liveRace?.name || '' }, 'results')
  }
  const RacePhotos = (props) => {
    state.photosProps.push(props)
    return React.createElement('div', { 'data-photos-race': props.raceId }, 'photos')
  }
  const RacePrep = (props) => React.createElement('div', { 'data-prep': props.item?.raceId || '' }, 'prep')
  const GearChecklist = (props) => {
    state.checklistProps.push(props)
    return React.createElement('div', { 'data-checklist-race': props.raceId, 'data-checklist-groups': (props.groups || []).join(',') }, 'checklist')
  }
  const IcsExportDialogStub = () => null
  const IconCalendar = () => null
  const PersonalRace = new Function(
    'React', 'useEffect', 'useState', 'Link', 'request', 'RaceResults', 'RacePhotos', 'RacePrep', 'GearChecklist', 'IcsExportDialog', 'IconCalendar',
    `${code}; return PersonalRace`,
  )(React, useEffect, useState, Link, request, RaceResults, RacePhotos, RacePrep, GearChecklist, IcsExportDialogStub, IconCalendar)
  const root = createRoot(document.getElementById('root'))
  await act(async () => {
    root.render(React.createElement(PersonalRace, {
      item: { raceId: 'race-a', name: '快照赛事', date: '2026-01-01', location: '杭州', selectedGroups: ['50K'] },
    }))
  })
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })
  return {
    state,
    flush: async () => { await act(async () => { await Promise.resolve() }) },
    button: (text) => [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === text),
  }
}

test('PersonalRace 实时赛事加载失败显示可重试提示并保留快照，重试成功后恢复', async (t) => {
  const first = deferred()
  const second = deferred()
  let attempt = 0
  const ui = await setup(t, () => {
    attempt += 1
    return attempt === 1 ? first.promise : second.promise
  })
  assert.equal(ui.state.requests[0][0], 'races/race-a')
  const crumbNow = document.querySelector('.crumb .now')
  assert.equal(crumbNow.getAttribute('aria-current'), 'page')
  assert.equal(crumbNow.textContent, '我的赛事详情')
  let loading = document.querySelector('.personal-race-sync')
  assert.equal(loading.getAttribute('role'), 'status')
  assert.equal(loading.getAttribute('aria-live'), 'polite')
  assert.match(loading.textContent, /正在加载赛事最新信息/)
  assert.match(document.querySelector('.personal-race-hero h1').textContent, /快照赛事/)

  await act(async () => {
    first.reject(new Error('接口超时'))
    await Promise.resolve()
  })
  await ui.flush()
  assert.equal(document.querySelector('.personal-race-sync[role="status"]'), null)
  const error = document.querySelector('.personal-race-sync.error')
  assert.ok(error)
  assert.equal(error.getAttribute('role'), 'alert')
  assert.match(error.textContent, /显示的是已保存的信息/)
  assert.match(error.textContent, /接口超时/)
  assert.match(document.querySelector('.personal-race-hero h1').textContent, /快照赛事/)
  assert.equal(document.querySelector('[data-results-live]').getAttribute('data-results-live'), '')

  await act(async () => { ui.button('重试').click() })
  assert.equal(ui.state.requests.length, 2)
  assert.equal(ui.state.requests[1][0], 'races/race-a')
  loading = document.querySelector('.personal-race-sync')
  assert.equal(loading.getAttribute('role'), 'status')
  assert.equal(document.querySelector('.personal-race-sync.error'), null)
  assert.match(document.querySelector('.personal-race-hero h1').textContent, /快照赛事/)

  await act(async () => {
    second.resolve({ name: '最新赛事', date: '2026-05-01', location: '成都', type: 'road' })
    await Promise.resolve()
  })
  await ui.flush()
  assert.equal(document.querySelector('.personal-race-sync'), null)
  assert.match(document.querySelector('.personal-race-hero h1').textContent, /最新赛事/)
  assert.equal(document.querySelector('[data-results-live]').getAttribute('data-results-live'), '最新赛事')
  assert.equal(ui.state.resultsProps.at(-1).liveRace.type, 'road')
  assert.equal(ui.state.photosProps.at(-1).raceId, 'race-a')
})

test('PersonalRace 返回异常赛事数据时同样提示错误并允许重试', async (t) => {
  let attempt = 0
  const second = deferred()
  const ui = await setup(t, () => {
    attempt += 1
    return attempt === 1 ? Promise.resolve(null) : second.promise
  })
  await ui.flush()
  const error = document.querySelector('.personal-race-sync.error')
  assert.ok(error)
  assert.equal(error.getAttribute('role'), 'alert')
  assert.match(error.textContent, /赛事详情暂时无法显示，请稍后重试/)
  await act(async () => { ui.button('重试').click() })
  assert.equal(ui.state.requests.length, 2)
  await act(async () => {
    second.resolve({ name: '恢复赛事', date: '2026-06-01', type: 'trail' })
    await Promise.resolve()
  })
  await ui.flush()
  assert.equal(document.querySelector('.personal-race-sync.error'), null)
  assert.match(document.querySelector('.personal-race-hero h1').textContent, /恢复赛事/)
})

test('个人赛事同步状态样式在经典与林野主题下均有高对比错误样式', () => {
  assert.match(css, /\.personal-race-sync\.error \{[^}]*display: flex/)
  assert.match(css, /\.personal-race-sync\.error \{[^}]*background: var\(--red-bg\)/)
  assert.match(theme, /\[data-theme="trail"\][^{]*\.personal-race-sync\.error[^{]*\{[^}]*var\(--trail-status-red-bg\)/)
  assert.match(source, /role="status" aria-live="polite">正在加载赛事最新信息/)
})
