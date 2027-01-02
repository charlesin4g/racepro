import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import React, { act, useEffect, useMemo, useRef, useState } from 'react'
import { countdownLabel as realCountdownLabel } from '../../shared/raceTime.js'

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

async function setup(t, { races = [], query = '', requestImpl, setQuery, app, sessionBannerDismissed = false, countdownImpl } = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/#my-races' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  if (sessionBannerDismissed) dom.window.sessionStorage.setItem('racepro-migration-banner-dismissed', '1')
  if (!createRoot) createRoot = (await import('react-dom/client')).createRoot
  const state = { races, calls: [], removed: [], queries: [] }
  const request = (...args) => {
    state.calls.push(args)
    return requestImpl ? requestImpl(...args) : new Promise(() => {})
  }
  const useApp = () => ({
    myRaces: state.races,
    removeMyRace: (raceId) => state.removed.push(raceId),
    ...(typeof app === 'function' ? app(state) : (app || {})),
  })
  const useOutletContext = () => ({
    myRacesQuery: query,
    setMyRacesQuery: (value) => { state.queries.push(value); setQuery?.(value) },
  })
  const MyRaces = new Function(
    'React', 'useEffect', 'useMemo', 'useRef', 'useState',
    'Link', 'useOutletContext', 'useApp', 'request', 'cardLocation', 'ConfirmDialog',
    'IconCalendar', 'IconMountain', 'IconPin', 'IconRunner', 'IconStar', 'IconX',
    'fetchResultsSummary', 'summaryHeadline',
    'countdownLabel',
    `${code}; return MyRaces`,
  )(
    React, useEffect, useMemo, useRef, useState,
    Link, useOutletContext, useApp, request, () => '杭州 · 浙江', ConfirmDialogStub,
    Icon, Icon, Icon, Icon, Icon, Icon,
    async () => ({ totals: { results: 0, finished: 0 }, groups: [] }), () => null,
    countdownImpl || (() => ({ state: 'upcoming', days: 10, text: '距报名截止 10 天' })),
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
  assert.ok(card.querySelector('.card-top .card-tags'))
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

test('MyRaces 加载态：展示加载提示且不显示账号空态', async (t) => {
  await setup(t, {
    races: [],
    app: { myRacesLoading: true, myRacesError: '', localLegacyCount: 0, migrationStatus: null },
  })
  const sync = document.querySelector('p.my-races-sync[role="status"]')
  assert.ok(sync)
  assert.match(sync.textContent, /正在加载我的赛事…/)
  assert.equal(document.querySelector('.empty-list'), null, '加载中不显示账号空态')
})

test('MyRaces 加载错误：role=alert、可重新加载，已有赛事不被清空', async (t) => {
  let reloads = 0
  const ui = await setup(t, {
    races: [{ raceId: 'a', name: '比赛A', date: '2026-01-02', selectedGroups: [] }],
    app: {
      myRacesLoading: false,
      myRacesError: '服务不可用',
      reloadMyRaces: () => { reloads += 1; return Promise.resolve({ ok: true }) },
    },
  })
  const alert = document.querySelector('.my-races-load-error[role="alert"]')
  assert.ok(alert)
  assert.match(alert.textContent, /加载我的赛事失败：服务不可用/)
  assert.ok(ui.card('比赛A'), '加载失败时已有列表仍然展示')
  assert.equal(document.querySelector('.empty-list'), null)
  await act(async () => { ui.button('重新加载').click() })
  assert.equal(reloads, 1)
})

test('MyRaces 空错误：错误态不显示账号空态，仅提示错误与重新加载', async (t) => {
  await setup(t, {
    races: [],
    app: { myRacesLoading: false, myRacesError: '网络不可用', reloadMyRaces: () => Promise.resolve({ ok: true }) },
  })
  assert.ok(document.querySelector('.my-races-load-error[role="alert"]'))
  assert.match(document.querySelector('.my-races-load-error[role="alert"]').textContent, /网络不可用/)
  assert.equal(document.querySelector('.empty-list'), null, '登录账号无记录时的空态不应在加载失败时出现')
  assert.equal(document.querySelector('.my-races-sync'), null)
})

test('MyRaces 迁移提示条：本地旧键非空且未迁移时显示，可进入迁移页或本次会话稍后关闭', async (t) => {
  const ui = await setup(t, {
    races: [],
    app: { localLegacyCount: 2, migrationStatus: { migrated: false, migratedAt: null } },
  })
  const banner = document.querySelector('.migration-banner')
  assert.ok(banner)
  assert.match(banner.textContent, /有\s*2\s*条本地旧记录/)
  const migrateLink = [...banner.querySelectorAll('a')].find((node) => node.textContent.trim() === '查看并迁移')
  assert.equal(migrateLink.getAttribute('href'), '/#data-migration')
  await act(async () => { ui.button('稍后').click() })
  assert.equal(document.querySelector('.migration-banner'), null)
  assert.equal(globalThis.window.sessionStorage.getItem('racepro-migration-banner-dismissed'), '1')
})

test('MyRaces 迁移提示条：已迁移时不显示', async (t) => {
  await setup(t, {
    races: [],
    app: { localLegacyCount: 3, migrationStatus: { migrated: true, migratedAt: '2026-12-30T00:00:00.000Z' } },
  })
  assert.equal(document.querySelector('.migration-banner'), null)
})

test('MyRaces 迁移提示条：未迁移但本地无旧数据时不显示', async (t) => {
  await setup(t, {
    races: [],
    app: { localLegacyCount: 0, migrationStatus: { migrated: false, migratedAt: null } },
  })
  assert.equal(document.querySelector('.migration-banner'), null)
})

test('MyRaces 迁移提示条：sessionStorage 已记录稍后关闭则不再显示', async (t) => {
  await setup(t, {
    races: [],
    app: { localLegacyCount: 1, migrationStatus: { migrated: false, migratedAt: null } },
    sessionBannerDismissed: true,
  })
  assert.equal(document.querySelector('.migration-banner'), null)
})

test('MyRaces 移出失败：展示未同步错误与重试移除，重试成功才提示已移除', async (t) => {
  const attempts = []
  const ui = await setup(t, {
    races: [{ raceId: 'a', name: '比赛A', date: '2026-01-02', selectedGroups: [] }],
    app: {
      removeMyRace: async (raceId) => {
        attempts.push(raceId)
        return attempts.length === 1
          ? { ok: false, error: '服务繁忙' }
          : { ok: true }
      },
    },
  })
  await act(async () => { ui.button('移除').click() })
  await act(async () => { ui.button('确认移除').click() })
  await ui.flush()
  await ui.flush()
  const alert = document.querySelector('.my-races-action-error[role="alert"]')
  assert.ok(alert)
  assert.match(alert.textContent, /移除失败，未同步：服务繁忙/)
  assert.equal(document.querySelector('.my-races-notice'), null, '失败时不提示已移除')
  assert.deepEqual(attempts, ['a'])
  await act(async () => { ui.button('重试移除').click() })
  await ui.flush()
  await ui.flush()
  assert.deepEqual(attempts, ['a', 'a'])
  assert.equal(document.querySelector('.my-races-action-error'), null)
  const notice = document.querySelector('.my-races-notice[role="status"]')
  assert.ok(notice)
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
  // 整卡链接（.card-link::after）不得遮挡卡片内的移除/展开/重试控件。
  assert.match(css, /\.my-race-card \.card-foot,\s*\.my-race-card \.my-race-groups-toggle,\s*\.my-race-card \.my-race-load-error \{ position: relative; z-index: 1 \}/)
  // 类型徽标等宽靠 min-width + 居中，不能用固定 width 导致长文案溢出。
  assert.match(css, /\.my-race-type \{[^}]*min-width:[^}]*justify-content:\s*center/)
  assert.doesNotMatch(css, /\.my-race-type \{[^}]*(?<!min-)width:/)
  assert.match(css, /\.my-race-card-groups \{[^}]*margin-left:\s*auto/)
  // 已删除的「已加入」徽标与页头导出日历包装样式不再残留。
  assert.doesNotMatch(css, /\.my-race-joined\b|\.my-races-calendar\b/)
})

test('MyRaces 不渲染对比入口：卡片无对比勾选框与「对比」文案，页面无对比浮条', async (t) => {
  const ui = await setup(t, {
    races: [
      { raceId: 'a', name: '比赛A', date: '2026-01-02', selectedGroups: ['10'] },
      { raceId: 'b', name: '比赛B', date: '2026-01-03', selectedGroups: ['半马'] },
    ],
  })
  assert.equal(document.querySelectorAll('.my-race-card').length, 2)
  for (const card of document.querySelectorAll('.my-race-card')) {
    assert.ok(card.querySelector('.card-top'))
    assert.equal(card.querySelector('.race-compare-check'), null)
    assert.equal(card.querySelector('input[type="checkbox"]'), null)
    assert.doesNotMatch(card.textContent, /对比/)
  }
  assert.equal(document.querySelector('.compare-bar'), null)
  assert.equal(document.querySelector('.compare-notice'), null)
  assert.equal(document.querySelector('[role="dialog"]'), null)
  assert.doesNotMatch(document.body.textContent, /对比/)
})

test('MyRaces 卡片：不再渲染「已加入」，组别标签移到 card-top 徽标位置且正文不重复', async (t) => {
  const ui = await setup(t, {
    races: [{
      raceId: 'a',
      name: '2026衢州马拉松',
      date: '2026-11-29',
      selectedGroups: ['半程马拉松'],
      addedAt: '2026-01-02T00:00:00.000Z',
    }],
  })
  const card = ui.card('2026衢州马拉松')
  const top = card.querySelector('.card-top')
  assert.ok(top)
  assert.equal(card.querySelector('.my-race-joined'), null)
  assert.equal(card.querySelector('[title*="加入于"]'), null)
  assert.doesNotMatch(card.textContent, /已加入/)
  // 徽标位置（原「已加入」）显示组别
  const pills = [...top.querySelectorAll('.card-tags .pill')].map((node) => node.textContent.trim())
  assert.deepEqual(pills, ['半程马拉松'])
  // 组别只在徽标位出现一次，正文 card-subline 不再重复
  assert.equal(card.querySelector('.card-subline .card-tags'), null)
  assert.equal((card.textContent.match(/半程马拉松/g) || []).length, 1)
  // 卡片上其它无障碍属性不受影响
  assert.equal(card.querySelector('.my-race-remove-btn').getAttribute('aria-label'), '移除「2026衢州马拉松」')
})

test('MyRaces 卡片：未选组别时徽标位置不渲染空元素，正文保留提示', async (t) => {
  const ui = await setup(t, {
    races: [{ raceId: 'a', name: '未选组别赛事', date: '2026-11-29', selectedGroups: [] }],
  })
  const card = ui.card('未选组别赛事')
  const top = card.querySelector('.card-top')
  assert.equal(top.querySelector('.card-tags'), null)
  assert.equal(top.querySelector('.card-tags.my-race-card-groups'), null)
  assert.equal(top.children.length, 1, 'card-top 只保留类型徽标')
  assert.match(card.querySelector('.card-subline').textContent, /还没选择参赛组别/)
  assert.doesNotMatch(card.textContent, /已加入/)
})

test('MyRaces 卡片：类型徽标显示「越野赛」/「马拉松」并复用等宽样式类', async (t) => {
  const ui = await setup(t, {
    races: [
      { raceId: 'a', name: '越野赛事A', date: '2026-11-29', type: 'trail', selectedGroups: ['50K'] },
      { raceId: 'b', name: '路跑赛事B', date: '2026-11-29', type: 'marathon', selectedGroups: ['全马'] },
    ],
  })
  const trailBadge = ui.card('越野赛事A').querySelector('.card-top .badge.my-race-type')
  const roadBadge = ui.card('路跑赛事B').querySelector('.card-top .badge.my-race-type')
  assert.ok(trailBadge && roadBadge)
  assert.equal(trailBadge.textContent.trim(), '越野赛')
  assert.equal(roadBadge.textContent.trim(), '马拉松')
  assert.match(trailBadge.className, /\btrail\b/)
  assert.match(roadBadge.className, /\bmarathon\b/)
  assert.doesNotMatch(document.body.textContent, /越野越野赛/)
  assert.doesNotMatch(source, /越野(?!赛)/)
})

test('MyRaces 页头：不显示「已加入赛事」统计与导出日历按钮，且不留下空容器', async (t) => {
  const ui = await setup(t, {
    races: [{ raceId: 'a', name: '比赛A', date: '2026-11-29', selectedGroups: ['半马'] }],
  })
  await ui.flush()
  const hero = document.querySelector('.hero')
  assert.doesNotMatch(hero.textContent, /已加入赛事/)
  assert.doesNotMatch(hero.textContent, /导出日历/)
  assert.equal(hero.querySelector('.stat:not(.my-races-pb)'), null)
  assert.equal(hero.querySelector('.my-races-calendar'), null)
  // 无 PB 概览时不渲染空的 .stats 容器
  assert.equal(hero.querySelector('.stats'), null)
  assert.equal([...document.querySelectorAll('button')].some((node) => /导出日历/.test(node.textContent)), false)
})

test('MyRaces 页头：空列表保留去赛事广场入口，不渲染已加入统计与导出按钮', async (t) => {
  await setup(t, { races: [] })
  const hero = document.querySelector('.hero')
  assert.doesNotMatch(hero.textContent, /已加入赛事/)
  assert.doesNotMatch(hero.textContent, /导出日历/)
  assert.equal(hero.querySelector('.stat'), null)
  const link = [...hero.querySelectorAll('a')].find((node) => node.textContent.trim() === '去赛事广场添加赛事')
  assert.ok(link)
  assert.equal(link.getAttribute('href'), '/races')
})

test('MyRaces 源码：导出日历与已加入徽标相关代码清理干净', () => {
  assert.doesNotMatch(source, /导出日历|IcsExportDialog|calendarOpen|calendarItems|exportRaceFor/)
  assert.doesNotMatch(source, /已加入|my-race-joined|IconCheck|addedAtLabel/)
  assert.match(source, /countdownLabel\('deadline', item\.deadline\)/)
  assert.match(source, /countdownLabel\('race', item\.date\)/)
  assert.match(source, /deadlineCountdown\.state !== 'past'/)
  assert.match(source, /raceCountdown\.state !== 'past'/)
})

test('MyRaces 卡片：已截止 / 已过期的倒计时标签不渲染，且无悬空 aria 关联', async (t) => {
  const ui = await setup(t, {
    races: [{ raceId: 'past', name: '已结束的比赛', date: '2020-01-01', deadline: '2019-12-01', selectedGroups: [] }],
    countdownImpl: (kind) => (kind === 'deadline'
      ? { state: 'past', days: -30, text: '报名已截止' }
      : { state: 'past', days: -60, text: '比赛日期已过' }),
  })
  const card = ui.card('已结束的比赛')
  assert.equal(card.querySelectorAll('.race-countdown').length, 0)
  assert.equal(card.querySelector('[aria-label="报名截止倒计时"]'), null)
  assert.equal(card.querySelector('[aria-label="开赛倒计时"]'), null)
  assert.equal(card.querySelector('[aria-describedby]'), null)
  assert.doesNotMatch(card.textContent, /报名已截止|比赛日期已过/)
  const footMeta = card.querySelector('.foot-meta')
  assert.deepEqual([...footMeta.children].map((node) => node.className), ['event-date'])
})

test('MyRaces 卡片：只屏蔽已结束状态，进行中的倒计时仍正常显示', async (t) => {
  const ui = await setup(t, {
    races: [{ raceId: 'mix', name: '混合状态比赛', date: '2026-11-29', deadline: '2026-10-01', selectedGroups: [] }],
    countdownImpl: (kind) => (kind === 'deadline'
      ? { state: 'past', days: -2, text: '报名已截止' }
      : { state: 'upcoming', days: 8, text: '距开赛 8 天' }),
  })
  const card = ui.card('混合状态比赛')
  const spans = [...card.querySelectorAll('.race-countdown')]
  assert.equal(spans.length, 1)
  assert.equal(spans[0].textContent.trim(), '距开赛 8 天')
  assert.equal(spans[0].getAttribute('aria-label'), '开赛倒计时')
  assert.doesNotMatch(card.textContent, /报名已截止/)
})

test('MyRaces 卡片：今天开赛与待公布状态照常显示倒计时', async (t) => {
  const ui = await setup(t, {
    races: [
      { raceId: 'a', name: '今日比赛', date: '2026-11-29', deadline: '2026-11-28', selectedGroups: [] },
      { raceId: 'b', name: '待定比赛', date: '', deadline: '', selectedGroups: [] },
    ],
    countdownImpl: (kind, value) => {
      if (!value) {
        return { state: 'unknown', days: null, text: kind === 'deadline' ? '报名截止时间待公布' : '开赛日期待公布' }
      }
      return { state: 'today', days: 0, text: kind === 'deadline' ? '今天报名截止' : '今天开赛' }
    },
  })
  const today = [...ui.card('今日比赛').querySelectorAll('.race-countdown')]
  assert.deepEqual(today.map((node) => node.textContent.trim()), ['今天报名截止', '今天开赛'])
  assert.deepEqual(today.map((node) => node.getAttribute('aria-label')), ['报名截止倒计时', '开赛倒计时'])
  const undecided = [...ui.card('待定比赛').querySelectorAll('.race-countdown')]
  assert.deepEqual(undecided.map((node) => node.textContent.trim()), ['报名截止时间待公布', '开赛日期待公布'])
})

test('MyRaces 卡片：接入真实倒计时函数时，过期赛事不显示已截止 / 已过期标签', async (t) => {
  const ui = await setup(t, {
    races: [
      { raceId: 'old', name: '过期比赛', date: '2020-01-01', deadline: '2019-12-01', selectedGroups: [] },
      { raceId: 'new', name: '未来比赛', date: '2099-01-01', deadline: '2098-12-01', selectedGroups: [] },
    ],
    countdownImpl: realCountdownLabel,
  })
  const oldCard = ui.card('过期比赛')
  assert.equal(oldCard.querySelectorAll('.race-countdown').length, 0)
  assert.doesNotMatch(oldCard.textContent, /报名已截止|比赛日期已过/)
  const newCard = ui.card('未来比赛')
  const spans = [...newCard.querySelectorAll('.race-countdown')]
  assert.equal(spans.length, 2)
  assert.match(spans[0].textContent, /距报名截止 \d+ 天/)
  assert.match(spans[1].textContent, /距开赛 \d+ 天/)
})
