import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import {
  TRAINING_LIMITS,
  TRAINING_TYPES,
  emptyTrainingForm,
  formatAverageRpe,
  formatDistance,
  formatDuration,
  monthOf,
  summarizeTrainings,
  todayISO,
  trainingFormFromRecord,
  trainingPayload,
  trainingTypeMeta,
  sortedByDateDesc,
  validateTrainingForm,
} from '../src/data/trainings.js'
import {
  WEEKDAY_LABELS,
  daysInMonth,
  filterTrainings,
  formatDateLabel,
  groupByDate,
  groupByWeek,
  monthGrid,
  monthItems,
  monthLabel,
  parseDate,
  rangeBounds,
  restAwareDistance,
  weekInfo,
  weekLabel,
  weekdayIndex,
} from '../src/data/trainingCalendar.js'
import { resolveHashRoute } from '../src/data/roles.js'
import { gearItemsFrom, gearSelectOptions } from '../src/data/gear.js'
import {
  RPE_BANDS,
  RPE_OPTIONS,
  formatRpeDisplay,
  rpeLabel,
  rpeValue,
  shiftISODate,
  trainingClimbRatioText,
  trainingFormForType,
  trainingFormPayload,
  trainingPaceText,
  trainingSummary,
  trainingTypeCardMeta,
  visibleTrainingFields,
} from '../src/data/trainingForm.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let ReactLib = null
async function loadReact() {
  if (!ReactLib) {
    const React = await import('react')
    const { createRoot } = await import('react-dom/client')
    ReactLib = { React, createRoot, act: React.act, useState: React.useState, useEffect: React.useEffect, useMemo: React.useMemo, useRef: React.useRef, useCallback: React.useCallback, useId: React.useId }
  }
  return ReactLib
}

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
const NOW = new Date('2026-05-12T10:00:00+08:00')

test('训练表单校验与服务端字段契约一致', () => {
  assert.deepEqual(emptyTrainingForm(), { date: '', type: 'run', distanceKm: '', durationMin: '', elevationGainM: '', rpe: '', gearId: '', notes: '' })
  assert.equal(todayISO(NOW), '2026-05-12')
  assert.deepEqual(monthOf('2026-05-12'), { year: 2026, month: 5 })
  assert.equal(TRAINING_TYPES.length, 4)
  assert.equal(trainingTypeMeta('trail').label, '越野')
  assert.equal(trainingTypeMeta('unknown').label, 'unknown')

  assert.ok(validateTrainingForm({ ...emptyTrainingForm(), date: '' }).date)
  assert.ok(validateTrainingForm({ ...emptyTrainingForm(), date: '2026-13-01' }).date)
  assert.ok(validateTrainingForm({ ...emptyTrainingForm(), date: '2026-06-01' }, { now: NOW }).date)
  assert.equal(validateTrainingForm({ ...emptyTrainingForm(), date: '2026-05-12' }, { now: NOW }).date, undefined)
  assert.ok(validateTrainingForm({ ...emptyTrainingForm(), date: '2026-05-12', type: 'swim' }, { now: NOW }).type)
  assert.ok(validateTrainingForm({ ...emptyTrainingForm(), date: '2026-05-12', distanceKm: '10.256' }, { now: NOW }).distanceKm)
  assert.ok(validateTrainingForm({ ...emptyTrainingForm(), date: '2026-05-12', distanceKm: '1001' }, { now: NOW }).distanceKm)
  assert.equal(validateTrainingForm({ ...emptyTrainingForm(), date: '2026-05-12', distanceKm: '10.25' }, { now: NOW }).distanceKm, undefined)
  assert.ok(validateTrainingForm({ ...emptyTrainingForm(), date: '2026-05-12', durationMin: '1.5' }, { now: NOW }).durationMin)
  assert.ok(validateTrainingForm({ ...emptyTrainingForm(), date: '2026-05-12', elevationGainM: '-1' }, { now: NOW }).elevationGainM)
  assert.ok(validateTrainingForm({ ...emptyTrainingForm(), date: '2026-05-12', rpe: '0' }, { now: NOW }).rpe)
  assert.ok(validateTrainingForm({ ...emptyTrainingForm(), date: '2026-05-12', rpe: '11' }, { now: NOW }).rpe)
  assert.equal(validateTrainingForm({ ...emptyTrainingForm(), date: '2026-05-12', rpe: '10' }, { now: NOW }).rpe, undefined)
  assert.ok(validateTrainingForm({ ...emptyTrainingForm(), date: '2026-05-12', notes: 'x'.repeat(1001) }, { now: NOW }).notes)

  assert.deepEqual(trainingPayload({ date: '2026-05-12', type: 'run', distanceKm: ' 10.20 ', durationMin: '52', elevationGainM: '', rpe: '7', notes: ' 备注 ' }),
    { date: '2026-05-12', type: 'run', distanceKm: '10.20', durationMin: 52, elevationGainM: null, rpe: 7, gearId: null, notes: '备注' })
  assert.equal(trainingPayload({ ...emptyTrainingForm(), gearId: '12' }).gearId, '12')
  assert.equal(trainingPayload({ ...emptyTrainingForm(), gearId: '' }).gearId, null)
  assert.equal(trainingFormFromRecord({ gearId: 12 }).gearId, '12')
  assert.equal(trainingFormFromRecord({ gearId: null }).gearId, '')
  assert.equal(trainingPayload(emptyTrainingForm()).durationMin, null)
  assert.equal(trainingFormFromRecord({ date: '2026-05-11', type: 'rest', distanceKm: null, durationMin: 0, rpe: 6, notes: 'n' }).type, 'rest')
  assert.equal(trainingFormFromRecord({ type: 'bad' }).type, 'run')
  assert.equal(summarizeTrainings([]).averageRpe, null)
  const summary = summarizeTrainings([
    { distanceKm: '10.20', durationMin: 52, rpe: 7 },
    { distanceKm: null, durationMin: 30, rpe: 8 },
    { distanceKm: '', durationMin: null, rpe: null },
  ])
  assert.equal(summary.count, 3)
  assert.equal(summary.distanceKm, 10.2)
  assert.equal(summary.durationMin, 82)
  assert.equal(summary.averageRpe, 7.5)
  assert.equal(formatDistance(null), '—')
  assert.equal(formatDistance('10.2'), '10.20 km')
  assert.equal(formatDuration(52), '52 min')
  assert.equal(formatDuration(120), '2 小时')
  assert.equal(formatDuration(150), '2 小时 30 min')
  assert.equal(formatAverageRpe(7.25), '7.3')
  assert.equal(sortedByDateDesc([{ date: '2026-05-01', id: '1' }, { date: '2026-05-02', id: '2' }])[0].date, '2026-05-02')
  assert.equal(restAwareDistance({ type: 'rest', distanceKm: 10 }), 0)
})

test('日历网格、自然周与日期筛选口径', () => {
  assert.deepEqual(parseDate('2026-05-12'), { year: 2026, month: 5, day: 12 })
  assert.equal(parseDate('bad'), null)
  assert.equal(daysInMonth(2026, 2), 28)
  assert.equal(daysInMonth(2028, 2), 29)
  assert.equal(weekdayIndex('2026-05-12'), 1) // 周二
  const grid = monthGrid(2026, 5)
  assert.equal(grid.length, 5)
  assert.ok(grid[0].includes('2026-05-01'))
  assert.equal(grid[0][0], null)
  assert.equal(monthLabel(2026, 5), '2026 年 5 月')
  const firstWeek = weekInfo('2026-05-12')
  assert.equal(firstWeek.start, '2026-05-11')
  assert.equal(firstWeek.end, '2026-05-17')
  assert.equal(weekLabel(firstWeek), '2026 年第 20 周（05-11 ~ 05-17）')
  assert.equal(WEEKDAY_LABELS.length, 7)

  const items = [
    { id: '1', date: '2026-05-12', type: 'run', distanceKm: '10.00', rpe: 7 },
    { id: '2', date: '2026-05-13', type: 'trail', distanceKm: '18.00', rpe: 8 },
    { id: '3', date: '2026-05-20', type: 'run', distanceKm: '6.00', rpe: 6 },
    { id: '4', date: '2026-04-30', type: 'run', distanceKm: '5.00', rpe: 5 },
  ]
  assert.equal(rangeBounds('week', NOW).from, '2026-05-11')
  assert.equal(rangeBounds('week', NOW).to, '2026-05-17')
  assert.deepEqual(rangeBounds('month', NOW), { from: '2026-05-01', to: '2026-05-12' })
  assert.deepEqual(rangeBounds('all', NOW), { from: '', to: '' })
  assert.deepEqual(filterTrainings(items, { range: 'week', type: 'all', now: NOW }).map((i) => i.id), ['1', '2'])
  assert.deepEqual(filterTrainings(items, { range: 'all', type: 'run', now: NOW }).map((i) => i.id), ['1', '3', '4'])
  assert.equal(groupByWeek(items).length, 3)
  assert.equal(groupByWeek(items)[0].info.start, '2026-05-18')
  assert.deepEqual(groupByDate(items.reverse()).map((g) => g.date), ['2026-05-20', '2026-05-13', '2026-05-12', '2026-04-30'])
  assert.equal(monthItems(items).get('2026-05-12')[0].id, '1')
  assert.equal(formatDateLabel('2026-05-12'), '2026 年 5 月 12 日（周二）')
})

// ---------- 页面与抽屉渲染（即时调用约定，避免新增一套 JSX 编译） ----------

const STRIP_IMPORT = /^import[\s\S]*?from\s+['"][^'"]+['"]\s*$/gm
const drawerCode = transformSync(read('components/TrainingDrawer.jsx')
  .replace(STRIP_IMPORT, '')
  .replace(/^export default /gm, 'const TrainingDrawer = '), { loader: 'jsx' }).code

const trainingCode = transformSync(read('pages/Training.jsx')
  .replace(STRIP_IMPORT, '')
  .replace(/^export default /gm, 'const TrainingPage = ')
  .replace(/^export function /gm, 'function '), { loader: 'jsx' }).code

test('训练管理页面与抽屉遵循：日历/列表/周汇总三视图、手动打卡字段契约与空/错/加载态', () => {
  const page = read('pages/Training.jsx')
  const drawer = read('components/TrainingDrawer.jsx')
  const styles = read('styles.css')
  const theme = read('theme.css')
  // 三视图与筛选
  for (const label of ['日历', '列表', '周汇总']) assert.ok(page.includes(`label: '${label}'`), label)
  for (const label of ['本周', '本月', '全部']) assert.ok(page.includes(`label: '${label}'`), label)
  assert.match(page, /aria-pressed=\{view === item\.key\}/)
  assert.match(page, /aria-label="训练日历"/)
  assert.match(page, /role="status" aria-live="polite">正在加载训练…/)
  assert.match(page, /role="alert"/)
  assert.match(page, /重新加载/)
  assert.match(page, /手动打卡/)
  assert.match(page, /没有符合筛选条件的训练记录。/)
  assert.match(page, /清除筛选/)
  assert.match(page, /回到本月/)
  assert.match(page, /aria-label="上个月"/)
  assert.match(page, /aria-label="下个月"/)
  assert.match(page, /role="status" aria-live="polite">\{notice\}/)
  assert.match(page, /parseTrainingQuery\(location\.hash\)/)
  assert.match(page, /#training\?\$\{query\}/)
  assert.match(page, /title="删除训练记录"/)
  assert.match(page, /title="放弃未保存的改动？"/)
  // 抽屉字段契约（重新设计后的标签与适应性提示）
  for (const label of ['日期', '类型', '距离', '时长', '爬升', 'RPE（1–10）', '装备', '备注']) {
    assert.ok(drawer.includes(label), label)
  }
  for (const text of ['手动打卡', '编辑训练记录', '补记今天的训练，或回填过去的记录', '保存打卡', '保存修改', '删除训练', '今天', '昨天', '力量训练不记录距离与爬升；装备与备注可选填', '休息日不需要记录距离与强度']) {
    assert.ok(drawer.includes(text), text)
  }
  assert.match(drawer, /aria-modal="true"/)
  assert.match(drawer, /role="dialog"/)
  assert.match(drawer, /role="radiogroup"/)
  assert.match(drawer, /max=\{maxTrainingDate\(\)\}/)
  assert.match(drawer, /TRAINING_LIMITS\.notes/)
  assert.match(drawer, /role="alert"/)
  assert.match(drawer, /field-error/)
  assert.match(drawer, /aria-busy/)
  // 类型自适应与即时反馈模块接入
  assert.match(drawer, /trainingFormForType/)
  assert.match(drawer, /trainingPaceText/)
  assert.match(drawer, /trainingClimbRatioText/)
  assert.match(drawer, /trainingSummary/)
  // 无计划/完成拆分、无设备同步与提醒入口（去掉注释后再检查）
  const stripComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  assert.doesNotMatch(stripComments(page), /设备同步|穿戴|提醒开关|规划中/)
  assert.doesNotMatch(stripComments(drawer), /设备同步|穿戴|计划 vs|提醒/)
  // 样式与双主题
  assert.match(styles, /\.training-calendar-row \{ display: grid; grid-template-columns: repeat\(7, minmax\(0, 1fr\)\)/)
  assert.match(styles, /\.training-drawer\.training-checkin \{/)
  assert.match(styles, /prefers-reduced-motion:\s*reduce[\s\S]*training-checkin/)
  assert.match(theme, /\[data-theme="trail"\] \.training-panel \{ background: var\(--card\)/)
  assert.match(theme, /\[data-theme="trail"\] \.training-drawer \{ background: var\(--card\)/)
  assert.match(theme, /\[data-theme="trail"\] \.training-drawer\.training-checkin \{ background: var\(--paper\)/)
  assert.match(theme, /\[data-theme="trail"\] \.training-checkin \.tc-rpe-option\.band-1 \{ background: var\(--sage\)/)
  assert.match(theme, /\[data-theme="trail"\] \.training-checkin \.tc-rpe-option\.band-5 \{ background: var\(--cta\)/)
  // 抽屉作为定宽 flex 子项，避免长错误文案撑宽网格列导致抽屉位移
  assert.match(styles, /\.training-checkin-overlay \{ display: flex;/)
  assert.match(styles, /\.training-drawer\.training-checkin \{\s*flex: none; width: min\(560px, 100%\); max-width: 100%;/)
  assert.match(theme, /\[data-theme="trail"\] \.training-checkin \.success-banner\.error \{/)
  // 入口：导航、账号菜单、路由与标题
  const layout = read('components/Layout.jsx')
  const account = read('components/AccountMenu.jsx')
  const app = read('App.jsx')
  assert.match(layout, /to="\/#training"/)
  assert.match(layout, /case 'training': return '训练管理 · RacePro'/)
  assert.match(account, /label: '训练管理'/)
  assert.match(app, /case 'training':\n\s+return <RequireRole role=\{\[ROLES\.RUNNER, ROLES\.ADMIN\]\}><Training \/><\/RequireRole>/)
  // hash 路由带查询参数仍能解析
  assert.equal(resolveHashRoute('#training?view=list&range=week&type=run').name, 'training')
  assert.deepEqual(resolveHashRoute('#training').params, {})
})

test('训练抽屉在 jsdom 中渲染字段、类型按钮与错误提示', async () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { pretendToBeVisual: true })
  const hadWindow = Object.hasOwn(globalThis, 'window')
  const oldWindow = globalThis.window
  const oldDocument = globalThis.document
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  try {
    const { React, act, createRoot } = await loadReact()
    const lib = {
      React, act,
      useState: React.useState,
      useEffect: React.useEffect,
      useId: React.useId,
      useRef: React.useRef,
      createPortal: (node) => node,
      IconSave: () => null, IconTrash: () => null, IconX: () => null,
      IconRunner: () => null, IconMountain: () => null, IconCheck: () => null,
      TRAINING_LIMITS,
      TRAINING_TYPES,
      emptyTrainingForm, maxTrainingDate: () => '2026-05-12', todayISO: () => '2026-05-12',
      trainingFormFromRecord, trainingPayload: (f) => f, validateTrainingForm,
      gearSelectOptions,
      RPE_BANDS, RPE_OPTIONS, formatRpeDisplay, rpeLabel, rpeValue, shiftISODate,
      trainingClimbRatioText, trainingFormForType, trainingFormPayload, trainingPaceText,
      trainingSummary, trainingTypeCardMeta, visibleTrainingFields,
    }
    const keys = Object.keys(lib)
    // eslint-disable-next-line no-new-func
    const TrainingDrawer = new Function(...keys, `${drawerCode}; return TrainingDrawer`)(...keys.map((k) => lib[k]))
    const container = document.getElementById('root')
    const root = createRoot(container)
    let saved = null
    await act(async () => {
      root.render(React.createElement(TrainingDrawer, {
        open: true, record: null, initialDate: '2026-05-12', saving: false, deleting: false, serverError: '',
        onClose() {}, onSave(payload) { saved = payload }, onDelete() {}, onRequestDiscard() {},
      }))
    })
    const dialog = document.querySelector('[role="dialog"]')
    assert.ok(dialog)
    assert.equal(dialog.getAttribute('aria-modal'), 'true')
    assert.equal(document.getElementById(dialog.getAttribute('aria-labelledby')).textContent, '手动打卡')
    const dateInput = dialog.querySelector('input[type="date"]')
    assert.equal(dateInput.value, '2026-05-12')
    assert.equal(dateInput.max, '2026-05-12')
    // 四个类型卡片（radiogroup / radio）
    assert.equal(dialog.querySelector('.training-type-seg').getAttribute('role'), 'radiogroup')
    const typeButtons = [...dialog.querySelectorAll('.training-type-seg [role="radio"]')]
    assert.deepEqual(typeButtons.map((b) => b.querySelector('.tc-type-name').textContent), ['跑', '越野', '力量', '休息'])
    assert.equal(typeButtons[0].getAttribute('aria-checked'), 'true')
    // 保存：日期为空时显示字段错误与顶部错误条，不调用 onSave
    const setValue = (input, value) => {
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set
      setter.call(input, value)
    }
    await act(async () => {
      setValue(dateInput, '')
      dateInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
      dateInput.dispatchEvent(new dom.window.Event('change', { bubbles: true }))
    })
    assert.equal(dateInput.value, '')
    await act(async () => {
      dialog.querySelector('form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }))
    })
    assert.equal(saved, null)
    assert.ok(dialog.querySelector('.field-error'))
    assert.ok(dialog.querySelector('.success-banner.error'))
    // 填回日期后保存成功回调
    await act(async () => {
      setValue(dateInput, '2026-05-12')
      dateInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
      dateInput.dispatchEvent(new dom.window.Event('change', { bubbles: true }))
    })
    assert.equal(dateInput.value, '2026-05-12')
    await act(async () => {
      dialog.querySelector('form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }))
    })
    assert.ok(saved)
    assert.equal(saved.date, '2026-05-12')
    assert.equal(saved.type, 'run')
    await act(async () => { root.unmount() })
  } finally {
    if (hadWindow) globalThis.window = oldWindow
    else delete globalThis.window
    globalThis.document = oldDocument
    dom.window.close()
  }
})

test('训练页面渲染：空态、手动打卡按钮与视图切换可访问性', async () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { pretendToBeVisual: true })
  const hadWindow = Object.hasOwn(globalThis, 'window')
  const oldWindow = globalThis.window
  const oldDocument = globalThis.document
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  try {
    const { React, act, createRoot } = await loadReact()
    const state = { value: {} }
    const uS = (init) => {
      const [v, setV] = React.useState(typeof init === 'function' ? init() : init)
      return [v, setV]
    }
    const lib = {
      React, act,
      useState: uS, useEffect: React.useEffect, useMemo: React.useMemo, useRef: React.useRef, useCallback: React.useCallback,
      useLocation: () => ({ hash: '#training' }),
      useNavigate: () => () => {},
      IconAlert: () => null, IconCalendar: () => null, IconChart: () => null, IconEdit: () => null,
      IconList: () => null, IconPlus: () => null, IconRunner: () => null, IconTrash: () => null,
      ConfirmDialog: () => null,
      TrainingDrawer: () => null,
      TRAINING_TYPES: [{ value: 'run', label: '跑' }, { value: 'trail', label: '越野' }, { value: 'strength', label: '力量' }, { value: 'rest', label: '休息' }],
      createTraining: async () => ({}), deleteTraining: async () => ({}),
      fetchTrainings: async () => [],
      listGear: async () => ({ items: [] }),
      gearItemsFrom,
      formatAverageRpe, formatDistance, formatDuration, sortedByDateDesc, summarizeTrainings, todayISO, trainingTypeMeta,
      updateTraining: async () => ({}),
      WEEKDAY_LABELS, filterTrainings, formatDateLabel, groupByDate, groupByWeek, monthGrid, monthItems, monthLabel,
      rangeBounds, weekInfo, weekLabel,
    }
    const keys = Object.keys(lib)
    // eslint-disable-next-line no-new-func
    const fn = new Function(...keys, `${trainingCode}; return { TrainingPage, parseTrainingQuery }`)(...keys.map((k) => lib[k]))
    assert.deepEqual(fn.parseTrainingQuery('#training?view=list&range=week&type=run'), { view: 'list', range: 'week', type: 'run' })
    assert.deepEqual(fn.parseTrainingQuery('#training?view=bad'), { view: 'calendar', range: 'all', type: 'all' })
    const root = createRoot(document.getElementById('root'))
    await act(async () => { root.render(React.createElement(fn.TrainingPage)) })
    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
    const text = document.body.textContent
    assert.match(text, /训练管理/)
    assert.match(text, /手动打卡/)
    assert.match(text, /本周次数/)
    const viewButtons = [...document.querySelectorAll('.training-toolbar .seg button')].slice(0, 3)
    assert.deepEqual(viewButtons.map((b) => b.textContent.trim()), ['日历', '列表', '周汇总'])
    assert.equal(viewButtons[0].getAttribute('aria-pressed'), 'true')
    // 默认日历视图：空月份仍渲染空日历网格（设计稿口径）
    assert.match(document.body.innerHTML, /aria-label="训练日历"/)
    assert.match(document.body.innerHTML, /aria-label="回到本月"|回到本月/)
    assert.equal(document.querySelectorAll('.training-day').length > 0, true)
    await act(async () => { root.unmount() })
  } finally {
    if (hadWindow) globalThis.window = oldWindow
    else delete globalThis.window
    globalThis.document = oldDocument
    dom.window.close()
  }
})

async function mountTrainingPage(t, overrides = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost', pretendToBeVisual: true })
  const hadWindow = Object.hasOwn(globalThis, 'window')
  const oldWindow = globalThis.window
  const oldDocument = globalThis.document
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const { React, act, createRoot } = await loadReact()
  const calls = { create: [], update: [], remove: [], fetch: 0 }
  const mocks = {
    fetchTrainings: async () => [],
    createTraining: async (payload) => ({ id: '9', ...payload }),
    updateTraining: async (id, payload) => ({ id, ...payload }),
    deleteTraining: async () => true,
    ...overrides,
  }
  const TrainingDrawer = (props) => props.open
    ? React.createElement('div', { 'data-testid': 'drawer' },
        React.createElement('button', { id: 'fake-save', onClick: () => props.onSave({ date: '2026-05-12', type: 'run', distanceKm: '', durationMin: '', elevationGainM: '', rpe: '', gearId: '', notes: '' }) }, '保存打卡'),
        props.record && React.createElement('button', { id: 'fake-drawer-delete', onClick: () => props.onDelete(props.record) }, '删除'))
    : null
  const ConfirmDialog = ({ open, id, onConfirm, onCancel, confirmLabel }) => open
    ? React.createElement('div', { role: 'alertdialog' },
        React.createElement('button', { onClick: onCancel }, '取消'),
        React.createElement('button', { id: `${id}-confirm`, onClick: onConfirm }, confirmLabel))
    : null
  const lib = {
    React,
    useState: React.useState, useEffect: React.useEffect, useMemo: React.useMemo, useRef: React.useRef, useCallback: React.useCallback,
    useLocation: () => ({ hash: '#training?view=list' }),
    useNavigate: () => () => {},
    IconAlert: () => null, IconCalendar: () => null, IconChart: () => null, IconEdit: () => null,
    IconList: () => null, IconPlus: () => null, IconRunner: () => null, IconTrash: () => null,
    ConfirmDialog,
    TrainingDrawer,
    TRAINING_TYPES,
    createTraining: async (payload) => { calls.create.push(payload); return mocks.createTraining(payload) },
    deleteTraining: async (id) => { calls.remove.push(id); return mocks.deleteTraining(id) },
    fetchTrainings: async (...args) => { calls.fetch += 1; return mocks.fetchTrainings(...args) },
    listGear: async () => ({ items: [] }),
    gearItemsFrom,
    formatAverageRpe, formatDistance, formatDuration, sortedByDateDesc, summarizeTrainings, todayISO, trainingTypeMeta,
    updateTraining: async (id, payload) => { calls.update.push([id, payload]); return mocks.updateTraining(id, payload) },
    WEEKDAY_LABELS, filterTrainings, formatDateLabel, groupByDate, groupByWeek, monthGrid, monthItems, monthLabel,
    weekInfo, weekLabel,
  }
  const keys = Object.keys(lib)
  const fn = new Function(...keys, `${trainingCode}; return { TrainingPage, parseTrainingQuery }`)(...keys.map((k) => lib[k]))
  const root = createRoot(document.getElementById('root'))
  const flush = async () => { await act(async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve() }) }
  await act(async () => { root.render(React.createElement(fn.TrainingPage)) })
  await flush()
  t.after(async () => {
    await act(async () => root.unmount())
    if (hadWindow) globalThis.window = oldWindow
    else delete globalThis.window
    globalThis.document = oldDocument
    dom.window.close()
  })
  return {
    dom, calls, flush,
    click: async (node) => { await act(async () => node.click()) },
  }
}

test('训练保存成功后本地立即更新并关闭抽屉；刷新列表失败只做非阻断提示且不重复创建', async (t) => {
  let fetchCount = 0
  const saved = { id: '9', date: '2026-05-12', type: 'run', distanceKm: null, durationMin: null, elevationGainM: null, rpe: null, gearId: null, notes: '' }
  const ui = await mountTrainingPage(t, {
    fetchTrainings: async () => {
      fetchCount += 1
      if (fetchCount === 1) return []
      throw new Error('列表刷新失败')
    },
    createTraining: async () => saved,
  })
  await ui.click([...document.querySelectorAll('button')].find((node) => node.textContent.includes('手动打卡')))
  assert.ok(document.getElementById('fake-save'))
  await ui.click(document.getElementById('fake-save'))
  await ui.flush()
  assert.equal(ui.calls.create.length, 1)
  assert.equal(ui.calls.fetch, 2)
  assert.equal(document.getElementById('fake-save'), null, '保存成功后应关闭抽屉')
  assert.match(document.body.textContent, /训练已保存，但列表刷新失败/)
  // 列表已用返回记录更新，且不会把刷新失败当成写入失败
  assert.match(document.body.textContent, /2026 年 5 月 12 日/)
  assert.doesNotMatch(document.body.textContent, /保存失败/)
  const notice = document.querySelector('.training-notice')
  assert.ok(notice)
  assert.equal(notice.getAttribute('role'), 'status')
})

test('训练删除成功后即移除本地项并关闭确认框；刷新失败不误报删除失败', async (t) => {
  let fetchCount = 0
  const record = { id: '1', date: '2026-05-12', type: 'run', distanceKm: 5, durationMin: 30, elevationGainM: null, rpe: 5, gearId: null, notes: '' }
  const ui = await mountTrainingPage(t, {
    fetchTrainings: async () => {
      fetchCount += 1
      if (fetchCount === 1) return [record]
      throw new Error('列表刷新失败')
    },
    deleteTraining: async () => true,
  })
  assert.match(document.body.textContent, /2026 年 5 月 12 日/)
  await ui.click(document.querySelector('.training-delete-btn'))
  await ui.click(document.getElementById('training-delete-confirm-confirm'))
  await ui.flush()
  assert.deepEqual(ui.calls.remove, ['1'])
  assert.equal(ui.calls.fetch, 2)
  assert.match(document.body.textContent, /训练已删除，但列表刷新失败/)
  assert.doesNotMatch(document.body.textContent, /删除失败/)
  assert.match(document.body.textContent, /还没有训练记录/)
})

test('训练抽屉在上层确认框打开时忽略 Esc，Esc 只关闭最上层确认框', async (t) => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost', pretendToBeVisual: true })
  const hadWindow = Object.hasOwn(globalThis, 'window')
  const oldWindow = globalThis.window
  const oldDocument = globalThis.document
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const { React, act, createRoot } = await loadReact()
  const { createPortal } = await import('react-dom')
  const confirmCode = transformSync(read('components/ConfirmDialog.jsx')
    .replace(STRIP_IMPORT, '')
    .replace(/^export default /gm, 'const ConfirmDialog = '), { loader: 'jsx' }).code
  const ConfirmDialog = new Function(
    'React', 'useEffect', 'useRef', 'createPortal', 'IconAlert',
    `${confirmCode}; return ConfirmDialog`,
  )(React, React.useEffect, React.useRef, createPortal, () => null)
  const drawerLib = {
    React, useState: React.useState, useEffect: React.useEffect, useId: React.useId, useRef: React.useRef,
    createPortal, IconSave: () => null, IconTrash: () => null, IconX: () => null,
    IconRunner: () => null, IconMountain: () => null, IconCheck: () => null,
    TRAINING_LIMITS, TRAINING_TYPES,
    emptyTrainingForm, maxTrainingDate: () => '2026-05-12', todayISO: () => '2026-05-12',
    trainingFormFromRecord, trainingPayload: (f) => f, validateTrainingForm,
    gearSelectOptions,
    RPE_BANDS, RPE_OPTIONS, formatRpeDisplay, rpeLabel, rpeValue, shiftISODate,
    trainingClimbRatioText, trainingFormForType, trainingFormPayload, trainingPaceText,
    trainingSummary, trainingTypeCardMeta, visibleTrainingFields,
  }
  const drawerKeys = Object.keys(drawerLib)
  const TrainingDrawer = new Function(...drawerKeys, `${drawerCode}; return TrainingDrawer`)(...drawerKeys.map((k) => drawerLib[k]))
  const record = { id: '1', date: '2026-05-12', type: 'run', distanceKm: 5, durationMin: 30, elevationGainM: null, rpe: 5, gearId: null, notes: '' }
  const calls = { close: 0, requestDiscard: 0 }
  function Harness() {
    const [pendingDelete, setPendingDelete] = React.useState(false)
    return React.createElement(
      React.Fragment,
      null,
      React.createElement(TrainingDrawer, {
        open: true,
        record,
        initialDate: '2026-05-12',
        saving: false,
        deleting: false,
        serverError: '',
        keyboardDisabled: pendingDelete,
        onClose: () => { calls.close += 1 },
        onSave: () => {},
        onDelete: () => setPendingDelete(true),
        onRequestDiscard: () => { calls.requestDiscard += 1 },
      }),
      React.createElement(ConfirmDialog, {
        open: pendingDelete,
        id: 'training-delete-confirm',
        title: '删除训练记录',
        description: '确定删除吗？',
        confirmLabel: '确认删除',
        cancelLabel: '取消',
        busy: false,
        onCancel: () => setPendingDelete(false),
        onConfirm: () => setPendingDelete(false),
      }),
    )
  }
  const root = createRoot(document.getElementById('root'))
  await act(async () => { root.render(React.createElement(Harness)) })
  t.after(async () => {
    await act(async () => root.unmount())
    if (hadWindow) globalThis.window = oldWindow
    else delete globalThis.window
    globalThis.document = oldDocument
    dom.window.close()
  })
  // 修改备注使抽屉处于 dirty 状态（原始复现条件）
  const notes = document.querySelector('.training-drawer textarea')
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value').set
  await act(async () => {
    setter.call(notes, '已修改')
    notes.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
  })
  await act(async () => { document.querySelector('.training-drawer .training-delete-btn').click() })
  assert.ok(document.querySelector('[role="alertdialog"]'))
  // Esc 只关闭最上层确认框，不触发抽屉的放弃修改或关闭
  await act(async () => {
    document.activeElement.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  })
  assert.equal(document.querySelector('[role="alertdialog"]'), null)
  assert.ok(document.querySelector('.training-drawer'))
  assert.equal(calls.requestDiscard, 0)
  assert.equal(calls.close, 0)
})
