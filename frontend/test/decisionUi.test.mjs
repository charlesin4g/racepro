// 发现与报名决策四项的组件与页面接入回归：日历导出弹层、对比浮条/弹层、适配度面板、越野剖面与指标。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import React, { act, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import * as icsExports from '../src/data/icsExport.js'
import * as compareExports from '../src/data/raceCompare.js'
import * as fitExports from '../src/data/raceFit.js'
import * as profileExports from '../src/data/trailProfile.js'
import * as gpxExports from '../src/data/gpx.js'
import * as statusExports from '../src/data/status.js'
import * as groupCodeExports from '../src/data/groupCode.js'
import * as raceLocationExports from '../src/data/raceLocation.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
const stripImports = (source) => source.replace(/import\s+[\s\S]*?\sfrom\s+['"][^'"]+['"]\s*;?/g, '')

const Icon = () => null
const ChevronIcon = ({ className }) => React.createElement('svg', { className })
const LinkStub = ({ to, children, ...rest }) => React.createElement('a', { href: to, ...rest }, children)

function compile(path, names) {
  let source = stripImports(read(path))
  for (const name of names) {
    source = source.replace(`export default function ${name}`, `function ${name}`)
    source = source.replace(`export function ${name}`, `function ${name}`)
  }
  return transformSync(source, { loader: 'jsx' }).code
}

let createRoot = null
async function setupDom(t, url = 'http://localhost/#my-races') {
  const dom = new JSDOM('<!doctype html><html><body><button id="outside">outside</button><div id="root"></div></body></html>', { url })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  if (!createRoot) createRoot = (await import('react-dom/client')).createRoot
  t.after(() => {
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })
  return dom
}

async function mount(t, element) {
  const root = createRoot(document.getElementById('root'))
  await act(async () => { root.render(element) })
  t.after(async () => { await act(async () => root.unmount()) })
  return root
}

const settle = async (times = 6) => {
  for (let index = 0; index < times; index += 1) await act(async () => { await Promise.resolve() })
}
const click = async (node) => { await act(async () => { node.click() }) }
const pressKey = async (key, options = {}) => {
  const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })
  await act(async () => { (document.activeElement || document.body).dispatchEvent(event) })
  return event
}
const buttonByText = (text, scope = document) => [...scope.querySelectorAll('button')].find((node) => node.textContent.trim().includes(text))

// ---------- 组件工厂 ----------

const ModalDialog = new Function(
  'React', 'useEffect', 'useRef', 'createPortal', 'IconX',
  `${compile('components/ModalDialog.jsx', ['ModalDialog'])}; return ModalDialog`,
)(React, useEffect, useRef, createPortal, Icon)

const IcsExportDialog = new Function(
  'React', 'useEffect', 'useMemo', 'useRef', 'useState', 'ModalDialog',
  'DEFAULT_LEAD_DAYS', 'LEAD_DAY_OPTIONS', 'buildCalendar', 'downloadIcsFile', 'normalizeLeadDaysOption',
  `${compile('components/IcsExportDialog.jsx', ['IcsExportDialog'])}; return IcsExportDialog`,
)(
  React, useEffect, useMemo, useRef, useState, ModalDialog,
  icsExports.DEFAULT_LEAD_DAYS, icsExports.LEAD_DAY_OPTIONS, icsExports.buildCalendar, icsExports.downloadIcsFile, icsExports.normalizeLeadDaysOption,
)

const RaceCompareDialog = new Function(
  'React', 'useEffect', 'useMemo', 'useRef', 'useState', 'ModalDialog',
  'MAX_COMPARE_RACES', 'PENDING_TEXT', 'RACE_LEVEL_GROUP', 'buildCompareTable', 'defaultGroupSelection',
  `${compile('components/RaceCompareDialog.jsx', ['RaceCompareDialog'])}; return RaceCompareDialog`,
)(
  React, useEffect, useMemo, useRef, useState, ModalDialog,
  compareExports.MAX_COMPARE_RACES, compareExports.PENDING_TEXT, compareExports.RACE_LEVEL_GROUP,
  compareExports.buildCompareTable, compareExports.defaultGroupSelection,
)

const RaceCompareBar = new Function(
  'React', 'useCompareEntries', 'IconCheck', 'IconX', 'MAX_COMPARE_RACES', 'MIN_COMPARE_RACES',
  `${compile('components/RaceCompareBar.jsx', ['RaceCompareBar'])}; return RaceCompareBar`,
)(React, () => [], Icon, Icon, 4, 2)

// /races 对比模式：筛选栏入口按钮（真实组件）+ 由 compareMode 门控勾选框的 RaceCard（真实组件）
const CompareModeToggle = new Function(
  'React',
  `${compile('components/CompareModeToggle.jsx', ['CompareModeToggle'])}; return CompareModeToggle`,
)(React)

const RaceCard = new Function(
  'React', 'Link', 'statusMap', 'groupCode', 'cardLocation', 'IconCalendar', 'IconMountain', 'IconPin', 'IconRunner',
  'RecommendationRating', 'FitSummary',
  `${compile('components/RaceCard.jsx', ['RaceCard'])}; return RaceCard`,
)(
  React, LinkStub, statusExports.statusMap, groupCodeExports.groupCode, raceLocationExports.cardLocation,
  Icon, Icon, Icon, Icon, Icon, Icon,
)

const TrailProfileChart = new Function(
  'React', 'useEffect', 'useId', 'useMemo', 'useState', 'fetchGpxTrack', 'parseGpxAsync', 'buildElevationProfile',
  `${compile('components/TrailProfileChart.jsx', ['TrailProfileChart'])}; return TrailProfileChart`,
)(React, useEffect, useId, useMemo, useState, gpxExports.fetchGpxTrack, gpxExports.parseGpxAsync, profileExports.buildElevationProfile)

const { TrailGroupMetrics, TrailRaceMetrics, TrailGroupBars } = new Function(
  'React', 'useState', 'buildGroupTrailMetrics', 'buildTrailGroupBars',
  'IconChevronDown', 'IconHourglass', 'IconMountain', 'IconPlayCircle', 'IconTrendingUp',
  `${compile('components/TrailMetrics.jsx', ['TrailGroupMetrics', 'TrailRaceMetrics', 'TrailGroupBars'])}; return { TrailGroupMetrics, TrailRaceMetrics, TrailGroupBars }`,
)(React, useState, profileExports.buildGroupTrailMetrics, profileExports.buildTrailGroupBars, ChevronIcon, Icon, Icon, Icon, Icon)

const { FitSummary, CapabilityFitPanel } = new Function(
  'React', 'Link', 'FIT_DISCLAIMER', 'FIT_REFERENCE_NOTE', 'summarizeRaceFit',
  `${compile('components/CapabilityFitPanel.jsx', ['FitSummary', 'CapabilityFitPanel'])}; return { FitSummary, CapabilityFitPanel }`,
)(React, LinkStub, fitExports.FIT_DISCLAIMER, fitExports.FIT_REFERENCE_NOTE, fitExports.summarizeRaceFit)

// ---------- 测试数据 ----------

const raceA = {
  id: 'race-a', name: '黄山国际登山挑战赛', date: '2027-03-21', dateEnd: '2027-03-22', deadline: '2027-03-01T18:00',
  region: '安徽 · 黄山', location: '黄山', type: 'trail', recommendationStars: 4, status: 'open',
  groups: [
    { name: '42K组', actualDistance: '41.7', elevation: '+2413 / -2100', cutoff: '11 小时', startTime: '2027-03-21T06:30', fee: '499', earlyBirdFee: '399', earlyBirdUntil: '2026-12-31', itraPoints: '2', capacity: '500', qualifying: '年龄18周岁以上', description: '须提交体检报告' },
    { name: '20K组', distance: '18.7', elevation: '+761', cutoff: '候选制', startTime: '08:30', fee: '299', itraPoints: '1', capacity: '300' },
  ],
}
const raceB = { id: 'race-b', name: '缺失数据马拉松', date: '', deadline: '', region: '', type: 'marathon', status: 'closed', groups: [] }

// ---------- 日历导出弹层 ----------

test('IcsExportDialog：勾选赛事与提前量生成并下载 .ics，可打开弹层与切换复选框', async (t) => {
  await setupDom(t)
  const downloads = []
  const items = [
    { id: 'race-a', name: raceA.name, race: raceA, snapshot: false, selectedGroups: ['42K组'] },
    { id: 'race-b', name: raceB.name, race: raceB, snapshot: true, selectedGroups: [] },
  ]
  const root = createRoot(document.getElementById('root'))
  const render = async (open, extra = {}) => {
    await act(async () => root.render(React.createElement(IcsExportDialog, {
      open, items, onClose: () => {}, download: (name, content) => downloads.push({ name, content }), ...extra,
    })))
  }
  await render(true)
  const dialog = document.querySelector('[role="dialog"]')
  assert.ok(dialog)
  assert.equal(dialog.getAttribute('aria-modal'), 'true')
  assert.match(dialog.textContent, /导出日历/)
  // 默认勾选全部赛事
  const checkboxes = [...dialog.querySelectorAll('input[type="checkbox"]')]
  assert.ok(checkboxes.length >= 2)
  assert.equal(checkboxes.filter((node) => node.checked).length >= 2, true)
  // 点击生成并下载
  await click(buttonByText('生成并下载', dialog))
  assert.equal(downloads.length, 1)
  assert.match(downloads[0].name, /^racepro-calendar-\d{8}\.ics$/)
  assert.match(downloads[0].content, /BEGIN:VCALENDAR/)
  assert.match(downloads[0].content, /BEGIN:VEVENT/)
  const unfolded = downloads[0].content.replace(/\r\n /g, '')
  assert.match(unfolded, /非官方日程，以主办方公告为准/)
  assert.match(unfolded, /TRIGGER;RELATED=START:-P1D/)
  assert.match(dialog.textContent, /按已保存快照生成全天事件/)
  assert.doesNotMatch(unfolded, /· 缺失数据马拉松 · 20K/)
  await act(async () => root.unmount())
})

test('IcsExportDialog：取消全部赛事后按钮禁用，提示至少勾选一场', async (t) => {
  await setupDom(t)
  const downloads = []
  const root = createRoot(document.getElementById('root'))
  await act(async () => root.render(React.createElement(IcsExportDialog, {
    open: true, items: [{ id: 'race-a', name: raceA.name, race: raceA, snapshot: false, selectedGroups: [] }], onClose: () => {}, download: (name, content) => downloads.push({ name, content }),
  })))
  const dialog = document.querySelector('[role="dialog"]')
  const generate = buttonByText('生成并下载', dialog)
  assert.equal(generate.disabled, false)
  const itemCheckbox = dialog.querySelector('.ics-item-list input[type="checkbox"]')
  await click(itemCheckbox)
  assert.equal(generate.disabled, true)
  await act(async () => root.unmount())
})

test('IcsExportDialog：groupPicker 单场可按组别导出，未选组别则赛事级', async (t) => {
  await setupDom(t)
  const downloads = []
  const root = createRoot(document.getElementById('root'))
  await act(async () => root.render(React.createElement(IcsExportDialog, {
    open: true, groupPicker: true, items: [{ id: 'race-a', name: raceA.name, race: raceA, selectedGroups: [] }], initialSelectedIds: ['race-a'], initialGroups: ['42K组'], onClose: () => {}, download: (name, content) => downloads.push({ name, content }),
  })))
  const dialog = document.querySelector('[role="dialog"]')
  const groupBoxes = [...dialog.querySelectorAll('.ics-group-list input[type="checkbox"]')]
  assert.equal(groupBoxes.length, 2)
  assert.equal(groupBoxes.filter((node) => node.checked).length, 1)
  await click(buttonByText('生成并下载', dialog))
  assert.equal(downloads.length, 1)
  assert.match(downloads[0].content, /SUMMARY:黄山国际登山挑战赛 · 42K组/)
  assert.doesNotMatch(downloads[0].content, /· 20K组/)
  await act(async () => root.unmount())
})

test('IcsExportDialog：下载失败与无可导出赛事均给出明确提示', async (t) => {
  await setupDom(t)
  const root = createRoot(document.getElementById('root'))
  await act(async () => root.render(React.createElement(IcsExportDialog, {
    open: true, items: [{ id: 'race-a', name: raceA.name, race: raceA, selectedGroups: [] }], onClose: () => {}, download: () => { throw new Error('浏览器拒绝下载') },
  })))
  let dialog = document.querySelector('[role="dialog"]')
  await click(buttonByText('生成并下载', dialog))
  assert.match(dialog.querySelector('[role="alert"]').textContent, /浏览器拒绝下载/)
  await act(async () => root.unmount())
  // 无赛事
  const root2 = createRoot(document.getElementById('root'))
  await act(async () => root2.render(React.createElement(IcsExportDialog, { open: true, items: [], onClose: () => {} })))
  dialog = document.querySelector('[role="dialog"]')
  assert.match(dialog.textContent, /还没有可导出的赛事/)
  assert.equal(buttonByText('生成并下载', dialog), undefined)
  await act(async () => root2.unmount())
})

// ---------- 对比弹层 ----------

test('RaceCompareDialog：role=dialog/aria-modal、表格空值显示待公布、每场可切组别、移除与清空', async (t) => {
  await setupDom(t)
  const removed = []
  let cleared = 0
  const root = createRoot(document.getElementById('root'))
  await act(async () => root.render(React.createElement(RaceCompareDialog, {
    open: true,
    entries: [
      { raceId: 'race-a', race: raceA, selectedGroups: ['42K组'] },
      { raceId: 'race-b', race: raceB, selectedGroups: [] },
    ],
    onClose: () => {},
    onRemove: (raceId) => removed.push(raceId),
    onClear: () => { cleared += 1 },
  })))
  const dialog = document.querySelector('[role="dialog"]')
  assert.equal(dialog.getAttribute('aria-modal'), 'true')
  assert.match(dialog.textContent, /多赛事对比（2 场）/)
  assert.equal(dialog.querySelectorAll('thead th[scope="col"]').length, 3)
  const rows = [...dialog.querySelectorAll('tbody tr')].filter((row) => row.querySelector('th[scope="row"]'))
  const rowText = (label) => {
    const row = rows.find((node) => node.querySelector('th[scope="row"]')?.textContent.trim() === label)
    assert.ok(row, `missing row ${label}`)
    return [...row.querySelectorAll('td')].map((cell) => cell.textContent.trim())
  }
  assert.deepEqual(rowText('赛事日期'), ['2027-03-21 至 2027-03-22', '待公布'])
  assert.deepEqual(rowText('推荐星级'), ['★★★★', '待公布'])
  assert.deepEqual(rowText('距离 / 实际距离'), ['41.7 km', '待公布'])
  assert.deepEqual(rowText('累计爬升'), ['+2413 / -2100 m', '待公布'])
  assert.deepEqual(rowText('关门时长'), ['11 小时', '待公布'])
  assert.deepEqual(rowText('ITRA 积分'), ['2 分', '待公布'])
  assert.deepEqual(rowText('参赛要求（原文）'), ['年龄18周岁以上须提交体检报告', '待公布'])

  // 切换第一场组别为 20K组，数值随之变化
  const select = dialog.querySelector('select[aria-label="黄山国际登山挑战赛 对比组别"]')
  assert.ok(select)
  await act(async () => {
    select.value = '20K组'
    select.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  await settle()
  assert.deepEqual(rowText('距离 / 实际距离'), ['18.7 km', '待公布'])
  assert.deepEqual(rowText('关门时长'), ['候选制', '待公布'])
  assert.equal(rowText('累计爬升')[1], '待公布')
  // 显式选「赛事级」
  await act(async () => {
    select.value = '__race__'
    select.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  await settle()
  assert.deepEqual(rowText('距离 / 实际距离'), ['41.7 km', '待公布'].map((value, index) => (index === 0 ? '待公布' : value)))
  assert.deepEqual(rowText('ITRA 积分'), ['待公布', '待公布'])

  // 移除 / 清空
  const removeButtons = [...dialog.querySelectorAll('button')].filter((node) => /从对比中移除/.test(node.getAttribute('aria-label') || ''))
  assert.equal(removeButtons.length, 2)
  await click(removeButtons[1])
  assert.deepEqual(removed, ['race-b'])
  await click(buttonByText('清空选择', dialog))
  assert.equal(cleared, 1)
  await act(async () => root.unmount())
})

test('RaceCompareDialog：Esc 关闭、关闭归还焦点、Tab 圈闭在弹层内', async (t) => {
  await setupDom(t)
  const outside = document.getElementById('outside')
  outside.focus()
  let closes = 0
  const root = createRoot(document.getElementById('root'))
  await act(async () => root.render(React.createElement(RaceCompareDialog, {
    open: true,
    entries: [{ raceId: 'race-a', race: raceA, selectedGroups: [] }],
    onClose: () => { closes += 1 },
  })))
  const dialog = document.querySelector('[role="dialog"]')
  assert.equal(dialog.contains(document.activeElement), true, '打开后焦点应在弹层内')
  assert.equal(document.body.style.overflow, 'hidden')
  await pressKey('Tab')
  assert.equal(dialog.contains(document.activeElement), true)
  await pressKey('Tab', { shiftKey: true })
  assert.equal(dialog.contains(document.activeElement), true)
  await pressKey('Escape')
  assert.equal(closes, 1)
  await act(async () => root.unmount())
  assert.equal(document.body.style.overflow, '')
  assert.equal(document.activeElement, outside, '关闭后焦点归还触发按钮')
})

test('RaceCompareBar：少于 2 场禁用查看对比，达 4 场提示上限并可清空/移除', async (t) => {
  await setupDom(t)
  const entries = []
  const Bar = new Function(
    'React', 'useCompareEntries', 'IconCheck', 'IconX', 'MAX_COMPARE_RACES', 'MIN_COMPARE_RACES',
    `${compile('components/RaceCompareBar.jsx', ['RaceCompareBar'])}; return RaceCompareBar`,
  )(React, () => entries, Icon, Icon, 4, 2)
  let started = 0
  const cleared = []
  const root = createRoot(document.getElementById('root'))
  entries.push({ raceId: 'a', race: { id: 'a', name: '赛事A' } })
  await act(async () => root.render(React.createElement(Bar, { onStart: () => { started += 1 }, onClear: (id) => cleared.push(id ?? null) })))
  assert.match(document.querySelector('.compare-bar-count').textContent, /已选 1 场/)
  assert.equal(buttonByText('查看对比').disabled, true)
  assert.match(document.querySelector('.compare-bar-hint').textContent, /再选 1 场/)
  // 2 场可开始
  entries.push({ raceId: 'b', race: { id: 'b', name: '赛事B' } })
  await act(async () => root.render(React.createElement(Bar, { onStart: () => { started += 1 }, onClear: (id) => cleared.push(id ?? null) })))
  assert.equal(buttonByText('查看对比').disabled, false)
  await click(buttonByText('查看对比'))
  assert.equal(started, 1)
  // 移除单个
  await click(document.querySelector('.compare-bar-remove'))
  assert.deepEqual(cleared, ['a'])
  // 4 场上限提示
  entries.push({ raceId: 'b' }, { raceId: 'c' }, { raceId: 'd' }, { raceId: 'e' })
  await act(async () => root.render(React.createElement(Bar, { onStart: () => {}, onClear: () => {} })))
  assert.match(document.querySelector('.compare-bar').textContent, /已达 4 场上限/)
  await act(async () => root.unmount())
  // 隐藏/无选择时不渲染
  entries.length = 0
  const root2 = createRoot(document.getElementById('root'))
  await act(async () => root2.render(React.createElement(Bar, { onStart: () => {}, onClear: () => {} })))
  assert.equal(document.querySelector('.compare-bar'), null)
  await act(async () => root2.unmount())
})

test('对比模式：默认关闭不显示卡片勾选框，点筛选栏按钮进入/退出，退出不清空已选', async (t) => {
  await setupDom(t, 'http://localhost/races')
  // 模拟 compareStore：已选留在 store，对比模式是页面局部状态，两者解耦
  let store = []
  const listeners = new Set()
  const emit = () => { for (const listener of [...listeners]) listener() }
  const useStore = () => React.useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
    () => store,
    () => store,
  )

  // 页面局部状态与 RaceList 的渲染结构一致：compareMode 控入口按钮与是否传 compareMode 给卡片
  function CompareModeList({ races }) {
    const [compareMode, setCompareMode] = useState(false)
    const compareEntries = useStore()
    const compareIds = compareEntries.map((entry) => entry.raceId)
    function handleCompareToggle(race) {
      if (compareIds.includes(race.id)) store = store.filter((entry) => entry.raceId !== race.id)
      else if (store.length < 4) store = [...store, { raceId: race.id, race }]
      emit()
    }
    return React.createElement(
      'div',
      null,
      React.createElement(CompareModeToggle, {
        compareMode,
        onToggle: () => setCompareMode((value) => !value),
      }),
      races.map((race) => React.createElement(RaceCard, {
        key: race.id,
        race,
        compareMode,
        compareSelected: compareIds.includes(race.id),
        compareDisabled: compareIds.length >= 4 && !compareIds.includes(race.id),
        onToggleCompare: handleCompareToggle,
      })),
    )
  }

  const root = createRoot(document.getElementById('root'))
  await act(async () => root.render(React.createElement(CompareModeList, { races: [raceA, raceB] })))

  // 默认：模式关闭，按钮为「开始对比」，卡片上不存在勾选框
  const startButton = buttonByText('开始对比')
  assert.ok(startButton, '筛选栏应有「开始对比」按钮')
  assert.equal(startButton.getAttribute('type'), 'button')
  assert.equal(startButton.getAttribute('aria-pressed'), 'false')
  assert.equal(startButton.classList.contains('on'), false)
  assert.equal(document.querySelectorAll('.race-compare-check').length, 0, '默认 DOM 不渲染对比勾选框')
  assert.equal(buttonByText('退出对比'), undefined)

  // 进入对比模式：文案切换、aria-pressed=true、.on，每张卡片出现勾选框
  await click(startButton)
  const exitButton = buttonByText('退出对比')
  assert.ok(exitButton, '进入模式后按钮文案变为「退出对比」')
  assert.equal(exitButton.getAttribute('aria-pressed'), 'true')
  assert.equal(exitButton.classList.contains('on'), true)
  assert.equal(document.querySelectorAll('.race-compare-check').length, 2)
  assert.deepEqual(
    [...document.querySelectorAll('.race-compare-check input')].map((input) => input.getAttribute('aria-label')),
    [`对比「${raceA.name}」`, `对比「${raceB.name}」`],
  )

  // 勾选一场
  await click(document.querySelector('.race-compare-check input'))
  assert.deepEqual(store.map((entry) => entry.raceId), [raceA.id])
  assert.equal(document.querySelector('.race-compare-check').classList.contains('is-on'), true)

  // 退出模式：按钮回「开始对比」，勾选框消失，但已选保留
  await click(exitButton)
  assert.equal(buttonByText('开始对比').getAttribute('aria-pressed'), 'false')
  assert.equal(document.querySelectorAll('.race-compare-check').length, 0)
  assert.deepEqual(store.map((entry) => entry.raceId), [raceA.id], '退出对比模式不清空已选')

  // 再次进入：已选勾选态保留，可继续选
  await click(buttonByText('开始对比'))
  assert.equal(document.querySelectorAll('.race-compare-check').length, 2)
  assert.equal(document.querySelector('.race-compare-check input').checked, true)
  await click(document.querySelectorAll('.race-compare-check input')[1])
  assert.deepEqual(store.map((entry) => entry.raceId), [raceA.id, raceB.id])

  await act(async () => root.unmount())
})

// ---------- 越野指标与个人剖面 ----------

test('TrailGroupMetrics：爬升/密度/关门/预计关门时刻与不可解析时「待公布」', async (t) => {
  await setupDom(t)
  const root = createRoot(document.getElementById('root'))
  await act(async () => root.render(React.createElement(TrailGroupMetrics, { race: raceA, group: raceA.groups[0] })))
  const text = document.body.textContent
  assert.match(text, /\+2413 \/ -2100 m/)
  assert.match(text, /57\.9 m\/km/)
  assert.match(text, /11 小时/)
  assert.match(text, /2027-03-21 17:30/)
  assert.match(text, /以主办方最新公告为准/)
  // 20K组：cutoff 非数字
  await act(async () => root.render(React.createElement(TrailGroupMetrics, { race: raceA, group: raceA.groups[1] })))
  const second = document.body.textContent
  assert.match(second, /候选制/)
  assert.match(second, /关门时长待公布/)
  assert.doesNotMatch(second, /NaN|undefined|Invalid/)
  // 无起跑时间
  await act(async () => root.render(React.createElement(TrailGroupMetrics, { race: { ...raceA, date: '' }, group: { name: '无起跑', distance: '10', elevation: '+500', cutoff: '3 小时' } })))
  const third = document.body.textContent
  assert.match(third, /起跑时间待公布/)
  assert.doesNotMatch(third, /NaN/)
  await act(async () => root.unmount())
})

test('TrailRaceMetrics：所有组别指标集中在单个 trail-metrics 区块，不重复堆叠', async (t) => {
  await setupDom(t)
  const root = createRoot(document.getElementById('root'))
  await act(async () => root.render(React.createElement(TrailRaceMetrics, { race: raceA })))
  assert.equal(document.querySelectorAll('.trail-metrics').length, 1)
  assert.equal(document.querySelectorAll('.trail-metrics-group').length, 2)
  const titles = [...document.querySelectorAll('.trail-metrics-group-title')].map((node) => node.textContent)
  assert.deepEqual(titles, ['42K组', '20K组'])
  const text = document.body.textContent
  assert.match(text, /\+2413 \/ -2100 m/)
  assert.match(text, /57\.9 m\/km/)
  assert.match(text, /2027-03-21 17:30/)
  assert.match(text, /候选制/)
  assert.match(text, /关门时长待公布/)
  assert.doesNotMatch(text, /NaN|undefined|Invalid/)
  // 无组别赛事：不渲染空面板
  await act(async () => root.render(React.createElement(TrailRaceMetrics, { race: { ...raceA, groups: [] } })))
  assert.equal(document.querySelector('.trail-metrics-panel'), null)
  assert.equal(document.querySelector('.trail-metrics'), null)
  await act(async () => root.unmount())
})

test('TrailGroupBars：默认收起，点击展开/收起对比表，空态不出按钮', async (t) => {
  await setupDom(t)
  const root = createRoot(document.getElementById('root'))
  await act(async () => root.render(React.createElement(TrailGroupBars, { race: raceA })))
  const toggle = document.querySelector('.trail-bars-toggle')
  assert.ok(toggle)
  assert.equal(toggle.getAttribute('type'), 'button')
  assert.equal(toggle.getAttribute('aria-expanded'), 'false')
  assert.equal(toggle.getAttribute('aria-label'), '展开多组别横向对比')
  assert.match(toggle.textContent, /展开/)
  assert.ok(toggle.querySelector('.trail-bars-chevron'))
  const body = document.querySelector('.trail-bars-body')
  assert.ok(body)
  assert.equal(toggle.getAttribute('aria-controls'), body.id)
  assert.equal(body.id, 'trail-bars-body-race-a')
  assert.equal(body.hidden, true)
  assert.equal(document.querySelector('.trail-bars-title').textContent, '多组别横向对比')
  const table = body.querySelector('.trail-bars-table')
  assert.ok(table)
  assert.equal(document.querySelectorAll('.trail-bars-table').length, 1)
  assert.match(document.body.textContent, /仅提供累计爬升与关门时长，暂无赛道剖面\/关门点数据/)
  const rows = [...table.querySelectorAll('tbody tr')]
  assert.equal(rows.length, 2)
  assert.match(rows[0].textContent, /42K组/)
  assert.match(rows[0].textContent, /57\.9 m\/km/)
  assert.match(rows[0].textContent, /2027-03-21 17:30/)
  assert.match(rows[1].textContent, /20K组/)
  assert.match(rows[1].textContent, /候选制（待公布）/)
  assert.doesNotMatch(table.textContent, /NaN|undefined/)
  // 点击展开：容器取消 hidden，按钮 aria-expanded/文案切换
  await click(toggle)
  assert.equal(toggle.getAttribute('aria-expanded'), 'true')
  assert.equal(toggle.getAttribute('aria-label'), '收起多组别横向对比')
  assert.match(toggle.textContent, /收起/)
  assert.equal(body.hidden, false)
  // 再次点击收起
  await click(toggle)
  assert.equal(toggle.getAttribute('aria-expanded'), 'false')
  assert.equal(toggle.getAttribute('aria-label'), '展开多组别横向对比')
  assert.equal(body.hidden, true)
  // 无组别赛事：仍展示空态说明，不显示空表，也没有展开按钮
  await act(async () => root.render(React.createElement(TrailGroupBars, { race: { ...raceA, groups: [] } })))
  assert.equal(document.querySelector('.trail-bars-table'), null)
  assert.equal(document.querySelector('.trail-bars-toggle'), null)
  assert.match(document.body.textContent, /仅提供累计爬升与关门时长，暂无赛道剖面\/关门点数据/)
  await act(async () => root.unmount())
})

test('TrailProfileChart：有 ele 渲染折线 + 等价表格 + aria-label；无 ele/点不足给空态', async (t) => {
  await setupDom(t)
  const gpxWithEle = '<gpx><trk><trkseg>' + [
    '<trkpt lat="30.00" lon="120.00"><ele>100</ele></trkpt>',
    '<trkpt lat="30.01" lon="120.01"><ele>200</ele></trkpt>',
    '<trkpt lat="30.02" lon="120.02"><ele>150</ele></trkpt>',
  ].join('') + '</trkseg></trk></gpx>'
  const gpxNoEle = '<gpx><trk><trkseg><trkpt lat="30.00" lon="120.00" /><trkpt lat="30.01" lon="120.01" /></trkseg></trk></gpx>'
  globalThis.fetch = async (url) => ({ ok: true, text: async () => (String(url).includes('noele') ? gpxNoEle : gpxWithEle) })
  t.after(() => { delete globalThis.fetch })
  const root = createRoot(document.getElementById('root'))
  await act(async () => root.render(React.createElement(TrailProfileChart, { trackUrl: '/api/v1/results/1/track/file?v=with', trackName: 'run.gpx' })))
  await settle(10)
  const svg = document.querySelector('.trail-profile-svg')
  assert.ok(svg)
  assert.equal(svg.getAttribute('role'), 'img')
  assert.match(svg.getAttribute('aria-label'), /个人轨迹海拔剖面/)
  assert.match(svg.getAttribute('aria-label'), /非官方赛道/)
  const table = document.querySelector('.trail-profile-table table')
  assert.ok(table)
  assert.equal(table.querySelectorAll('tbody tr').length, 3)
  assert.match(document.body.textContent, /个人轨迹，非官方赛道/)
  assert.match(document.body.textContent, /累计上升/)
  // 无 ele
  await act(async () => root.render(React.createElement(TrailProfileChart, { trackUrl: '/api/v1/results/2/track/file?v=noele', trackName: 'flat.gpx' })))
  await settle(10)
  assert.equal(document.querySelector('.trail-profile-svg'), null)
  assert.match(document.body.textContent, /没有海拔（<ele>）数据/)
  // 无轨迹地址
  await act(async () => root.render(React.createElement(TrailProfileChart, { trackUrl: '', trackName: '' })))
  await settle(3)
  assert.equal(document.querySelector('.trail-profile-svg'), null)
  await act(async () => root.unmount())
})

// ---------- 适配度 ----------

test('CapabilityFitPanel：未登录提示登录；无 ITRA 且无成绩给空态并引导 /profile 与 /#my-races', async (t) => {
  await setupDom(t)
  const root = createRoot(document.getElementById('root'))
  await act(async () => root.render(React.createElement(CapabilityFitPanel, { race: raceA, profile: {}, results: [], loggedIn: false, onLogin: () => {} })))
  assert.match(document.body.textContent, /登录后可查看按你的水平给出的参考适配/)
  assert.equal(document.querySelector('a[href="/#my-races"]'), null)
  await act(async () => root.render(React.createElement(CapabilityFitPanel, { race: raceA, profile: {}, results: [], loggedIn: true })))
  const empty = document.body.textContent
  assert.match(empty, /还没有可用于计算适配度的资料/)
  const links = [...document.querySelectorAll('a[href]')].map((node) => node.getAttribute('href'))
  assert.deepEqual(links.sort(), ['/#my-races', '/profile'])
  // 不允许 #results 入口
  assert.ok(!links.includes('/#results'))
  await act(async () => root.unmount())
})

test('CapabilityFitPanel：有资料时展示档位、因素、跳过维度与免责声明，不含百分比或「一定适合」', async (t) => {
  await setupDom(t)
  const profile = { itraIndex: 600, itraPerformanceScore: 620 }
  const results = [
    { status: 'finished', raceType: 'trail', netTime: '09:00:00', netDistanceKm: 50, elevationGainM: 2500 },
    { status: 'finished', raceType: 'trail', netTime: '04:10:00', netDistanceKm: 30, elevationGainM: 1200 },
    { status: 'dnf', raceType: 'trail', netTime: '05:00:00', netDistanceKm: 80, elevationGainM: 4000 },
  ]
  const singleGroupRace = { ...raceA, groups: [raceA.groups[0]] }
  const root = createRoot(document.getElementById('root'))
  await act(async () => root.render(React.createElement(CapabilityFitPanel, { race: singleGroupRace, profile, results, loggedIn: true })))
  const text = document.body.textContent
  assert.match(text, /与你的匹配/)
  assert.match(text, /按组别「42K组」评估/)
  assert.match(text, /参考适配 · /)
  assert.match(text, /评估因素/)
  assert.match(text, /已参考|已跳过/)
  assert.match(text, /自填 ITRA 与历史成绩仅在浏览器计算，仅供参考，不构成报名资格判断/)
  assert.match(text, /以主办方最新公告为准/)
  assert.doesNotMatch(text, /%|％|一定适合/)
  // 参赛要求原文展示但不做资格判断
  assert.match(text, /年龄18周岁以上/)
  assert.match(text, /须提交报名资格请以主办方公告为准|是否满足报名资格请以主办方公告为准/)
  // 加载/失败状态
  await act(async () => root.render(React.createElement(CapabilityFitPanel, { race: singleGroupRace, profile, results, loggedIn: true, loading: true })))
  assert.match(document.body.textContent, /正在读取你的成绩并计算参考适配/)
  await act(async () => root.render(React.createElement(CapabilityFitPanel, { race: singleGroupRace, profile, results, loggedIn: true, error: '网络故障' })))
  assert.match(document.body.textContent, /成绩记录加载失败/)
  await act(async () => root.unmount())
})

test('FitSummary：卡片摘要显示档位与 2–3 条依据，样本不足附提示', async (t) => {
  await setupDom(t)
  const root = createRoot(document.getElementById('root'))
  const result = fitExports.summarizeRaceFit({
    race: raceA,
    profile: { itraIndex: 600, itraPerformanceScore: 620 },
    results: [{ status: 'finished', raceType: 'trail', netTime: '09:00:00', netDistanceKm: 50, elevationGainM: 2500 }],
    loggedIn: true,
  })
  await act(async () => root.render(React.createElement(FitSummary, { result, compact: true })))
  const text = document.body.textContent
  assert.match(text, /参考适配 · /)
  const reasons = document.querySelectorAll('.fit-reasons li')
  assert.ok(reasons.length >= 2 && reasons.length <= 3)
  assert.match(text, /样本不足/)
  assert.match(text, /仅供参考，以主办方最新公告为准/)
  assert.doesNotMatch(text, /%|％|一定适合/)
  await act(async () => root.unmount())
})

// ---------- 页面接入与双主题（源码约束） ----------

test('页面接入：我的赛事倒计时、详情加入日历、赛事广场对比与适配开关', () => {
  const myRaces = read('pages/MyRaces.jsx')
  assert.match(myRaces, /countdownLabel\('deadline', item\.deadline\)/)
  assert.match(myRaces, /countdownLabel\('race', item\.date\)/)
  assert.match(myRaces, /to="\/races"/)
  assert.doesNotMatch(myRaces, /导出日历/)
  assert.doesNotMatch(myRaces, /IcsExportDialog/)
  assert.doesNotMatch(myRaces, /disabled=\{!joinedCount\}/)
  assert.doesNotMatch(myRaces, /已加入赛事/)
  assert.doesNotMatch(myRaces, /RaceCompareBar/)
  assert.doesNotMatch(myRaces, /RaceCompareDialog/)
  assert.doesNotMatch(myRaces, /对比「/)
  assert.doesNotMatch(myRaces, /race-compare-check/)
  assert.doesNotMatch(myRaces, /#results/)

  const raceDetail = read('pages/RaceDetail.jsx')
  assert.match(raceDetail, /加入日历/)
  assert.match(raceDetail, /加入对比/)
  assert.match(raceDetail, /<IcsExportDialog/)
  assert.match(raceDetail, /groupPicker/)
  assert.match(raceDetail, /<TrailRaceMetrics race=\{race\} \/>/)
  assert.doesNotMatch(raceDetail, /<TrailGroupMetrics/)
  assert.equal((raceDetail.match(/<TrailRaceMetrics /g) || []).length, 1)
  assert.equal((raceDetail.match(/<TrailGroupBars /g) || []).length, 1)
  assert.equal((raceDetail.match(/<RaceReviews /g) || []).length, 1)
  assert.match(raceDetail, /<TrailGroupBars race=\{race\} \/>/)
  assert.match(raceDetail, /<CapabilityFitPanel/)
  assert.match(raceDetail, /<RaceCompareDialog/)

  const myRaceDetail = read('pages/MyRaceDetail.jsx')
  assert.match(myRaceDetail, /<IcsExportDialog/)
  assert.match(myRaceDetail, /加入日历/)
  assert.match(myRaceDetail, /<TrailProfileChart trackUrl=\{trackUrl\} trackName=\{trackName\} \/>/)
  // 只在已上传轨迹（trackUrl）时渲染，且位于展开容器内
  const collapsibleAt = myRaceDetail.indexOf('className="track-card-collapsible"')
  const profileAt = myRaceDetail.indexOf('<TrailProfileChart')
  assert.ok(profileAt > collapsibleAt && collapsibleAt > 0)

  const raceList = read('pages/RaceList.jsx')
  assert.match(raceList, /按我的水平/)
  assert.match(raceList, /canUseFit/)
  assert.match(raceList, /fitSortKey/)
  assert.match(raceList, /summarizeRaceFit/)
  assert.match(raceList, /fitAvailability/)
  assert.match(raceList, /FIT_REFERENCE_NOTE/)
  assert.match(raceList, /to="\/#my-races"/)
  assert.match(raceList, /to="\/profile"/)
  assert.match(raceList, /<RaceCompareBar/)
  assert.match(raceList, /<RaceCompareDialog/)
  // 对比模式：默认关闭，勾选框渲染由 compareMode 门控（RaceCard 侧 compareMode && onToggleCompare）
  assert.match(raceList, /const \[compareMode, setCompareMode\] = useState\(false\)/)
  assert.match(raceList, /<CompareModeToggle/)
  assert.match(raceList, /compareMode=\{compareMode\}/)
  assert.match(raceList, /onToggle=\{\(\) => setCompareMode\(\(value\) => !value\)\}/)
  assert.match(raceList, /onToggleCompare=\{handleCompareToggle\}/)
  assert.match(raceList, /compareDisabled=\{/)
  // 退出对比模式只切换模式，不清空已选（compareStore）
  const modeAt = raceList.indexOf('setCompareMode((value) => !value)')
  assert.ok(modeAt > 0)
  assert.doesNotMatch(raceList.slice(modeAt, modeAt + 160), /clearCompare/)

  const modeToggle = read('components/CompareModeToggle.jsx')
  assert.match(modeToggle, /<button/)
  assert.match(modeToggle, /type="button"/)
  assert.match(modeToggle, /aria-pressed=\{compareMode\}/)
  assert.match(modeToggle, /compare-mode-toggle\$\{compareMode \? ' on' : ''\}/)
  assert.match(modeToggle, /\{compareMode \? '退出对比' : '开始对比'\}/)

  const card = read('components/RaceCard.jsx')
  assert.match(card, /<FitSummary result=\{fit\} compact \/>/)
  assert.match(card, /aria-label={`对比「\$\{race\.name\}」`}/)
  assert.doesNotMatch(card, /race\.countdown/)
  // 勾选框只在对比模式下渲染，默认不出现
  assert.match(card, /compareMode = false/)
  assert.match(card, /\{compareMode && onToggleCompare && \(/)
})

test('双主题：新样式在 classic 与 trail 都存在，且不新增移动端断点', () => {
  const css = read('styles.css')
  const theme = read('theme.css')
  for (const cls of ['.compare-bar', '.decision-dialog', '.compare-table', '.fit-panel', '.fit-badge', '.trail-metrics', '.trail-bars-table', '.trail-bars-toggle', '.trail-bars-body', '.trail-profile', '.trail-profile-svg', '.race-compare-check', '.fit-toggle', '.compare-mode-toggle', '.ics-item-list']) {
    assert.ok(css.includes(cls), `classic 缺少 ${cls}`)
  }
  for (const cls of ['.compare-bar', '.decision-dialog', '.compare-table', '.trail-profile', '.race-compare-check', '.fit-toggle', '.compare-mode-toggle', '.fit-tier-recommended', '.trail-bar-fill']) {
    assert.ok(theme.includes(`[data-theme="trail"] ${cls}`), `trail 缺少 ${cls}`)
  }
  assert.ok(theme.includes('[data-theme="trail"] .compare-mode-toggle.on'), 'trail 缺少对比模式开启态')
  assert.ok(css.includes('.trail-bars-toggle'), `classic 缺少 ${'.trail-bars-toggle'}`)
  assert.match(css, /\.trail-bars-toggle\[aria-expanded="true"\] \.trail-bars-chevron \{ transform: rotate\(180deg\); \}/)
  assert.match(css, /\.trail-bars-body\[hidden\] \{ display: none; \}/)
  // 新功能样式块不得包含移动端断点（阶段 02 标记之后）
  const marker = '/* ---------- 阶段 02：发现与报名决策'
  const block = css.slice(css.indexOf(marker))
  assert.ok(css.indexOf(marker) > 0)
  assert.doesNotMatch(block, /@media/)
  const themeMarker = '/* 阶段 02：发现与报名决策（山野日历主题） */'
  assert.ok(theme.indexOf(themeMarker) > 0)
  assert.doesNotMatch(theme.slice(theme.indexOf(themeMarker)), /@media/)
})
