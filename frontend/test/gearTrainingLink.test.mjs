// 训练与装备关联：训练表单 gearId 契约、TrainingDrawer 装备下拉（只列 active / 清空 / 回填 /
// 已退役与缺失兜底 / 加载与失败轻提示 / 422 顶部错误）、训练页加载与保存删除后刷新装备列表。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import {
  TRAINING_TYPES,
  emptyTrainingForm,
  trainingFormFromRecord,
  trainingPayload,
  validateTrainingForm,
  formatAverageRpe,
  formatDistance,
  formatDuration,
  sortedByDateDesc,
  summarizeTrainings,
  todayISO,
  trainingTypeMeta,
} from '../src/data/trainings.js'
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
import {
  WEEKDAY_LABELS,
  filterTrainings,
  formatDateLabel,
  groupByDate,
  groupByWeek,
  monthGrid,
  monthItems,
  monthLabel,
  rangeBounds,
  weekInfo,
  weekLabel,
} from '../src/data/trainingCalendar.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
const STRIP_IMPORT = /^import[\s\S]*?from\s+['"][^'"]+['"]\s*$/gm

const drawerCode = transformSync(
  read('components/TrainingDrawer.jsx')
    .replace(STRIP_IMPORT, '')
    .replace(/^export default /gm, 'const TrainingDrawer = '),
  { loader: 'jsx' },
).code

const trainingCode = transformSync(
  read('pages/Training.jsx')
    .replace(STRIP_IMPORT, '')
    .replace(/^export default /gm, 'const TrainingPage = ')
    .replace(/^export function /gm, 'function '),
  { loader: 'jsx' },
).code

const GEAR_ITEMS = [
  { id: 1, name: 'Vaporfly 3', brand: 'Nike', model: 'Vaporfly 3', category: 'running_shoe', status: 'active' },
  { id: 2, name: 'Old Shoe', brand: '', model: '', category: 'running_shoe', status: 'retired' },
  { id: 3, name: 'Trail Pack', brand: '', model: '', category: 'pack', status: 'active' },
]

const TEXT_GEAR = [
  { id: '1', name: 'Vaporfly 3', brand: 'Nike', model: 'Vaporfly 3', category: 'running_shoe', status: 'active' },
  { id: '2', name: 'Old Shoe', brand: '', model: '', category: 'running_shoe', status: 'retired' },
  { id: '3', name: 'Trail Pack', brand: '', model: '', category: 'pack', status: 'active' },
]

async function loadReact() {
  const React = await import('react')
  const { createRoot } = await import('react-dom/client')
  return { React, createRoot, act: React.act }
}

function optionTexts(select) {
  return [...select.querySelectorAll('option')].map((option) => ({
    value: option.getAttribute('value'),
    label: option.textContent,
    disabled: option.disabled,
  }))
}

async function selectValue(dom, select, value) {
  const { act } = await loadReact()
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, 'value').set.call(select, value)
    select.dispatchEvent(new dom.window.Event('change', { bubbles: true }))
  })
}

async function submitDrawer(dom, dialog) {
  const { act } = await loadReact()
  await act(async () => {
    dialog.querySelector('form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }))
  })
}

async function withDrawer(t, makeProps) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', pretendToBeVisual: true })
  const hadWindow = Object.hasOwn(globalThis, 'window')
  const oldWindow = globalThis.window
  const oldDocument = globalThis.document
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const { React, act, createRoot } = await loadReact()
  const saved = []
  const lib = {
    React,
    useState: React.useState,
    useEffect: React.useEffect,
    useId: React.useId,
    useRef: React.useRef,
    createPortal: (node) => node,
    IconSave: () => null,
    IconTrash: () => null,
    IconX: () => null,
    IconRunner: () => null,
    IconMountain: () => null,
    IconCheck: () => null,
    TRAINING_LIMITS: { notes: 1000, distanceKm: 1000, durationMin: 10000, elevationGainM: 50000, rpeMin: 1, rpeMax: 10 },
    TRAINING_TYPES,
    emptyTrainingForm,
    maxTrainingDate: () => '2026-05-12',
    todayISO: () => '2026-05-12',
    trainingFormFromRecord,
    trainingPayload,
    validateTrainingForm,
    gearSelectOptions,
    RPE_BANDS, RPE_OPTIONS, formatRpeDisplay, rpeLabel, rpeValue, shiftISODate,
    trainingClimbRatioText, trainingFormForType, trainingFormPayload, trainingPaceText,
    trainingSummary, trainingTypeCardMeta, visibleTrainingFields,
  }
  const keys = Object.keys(lib)
  // eslint-disable-next-line no-new-func
  const TrainingDrawer = new Function(...keys, `${drawerCode}; return TrainingDrawer`)(...keys.map((key) => lib[key]))
  const root = createRoot(dom.window.document.getElementById('root'))
  const baseProps = {
    open: true,
    record: null,
    initialDate: '2026-05-12',
    saving: false,
    deleting: false,
    serverError: '',
    gearItems: GEAR_ITEMS,
    gearLoading: false,
    gearError: '',
    onClose() {},
    onSave(payload) { saved.push(payload) },
    onDelete() {},
    onRequestDiscard() {},
    ...makeProps(),
  }
  const render = async (patch = {}) => {
    Object.assign(baseProps, patch)
    await act(async () => {
      root.render(React.createElement(TrainingDrawer, baseProps))
    })
  }
  await render()
  t.after(async () => {
    await act(async () => { root.unmount() })
    dom.window.close()
    if (hadWindow) globalThis.window = oldWindow
    else delete globalThis.window
    globalThis.document = oldDocument
  })
  return { dom, act, root, render, saved, baseProps }
}

test('训练表单 gearId：新建默认空、提交修剪并保留字符串、清空为 null、编辑回填', () => {
  assert.equal(emptyTrainingForm().gearId, '')
  const base = { date: '2026-05-12', type: 'run', distanceKm: '10.20', durationMin: '52', elevationGainM: '', rpe: '7', notes: '' }
  const linked = trainingPayload({ ...base, gearId: '12' })
  assert.equal(linked.gearId, '12')
  assert.equal(trainingPayload({ ...base, gearId: ' 12 ' }).gearId, '12')
  assert.equal(trainingPayload({ ...base, gearId: '' }).gearId, null)
  assert.equal(trainingPayload({ ...base, gearId: '   ' }).gearId, null)
  assert.equal(trainingPayload(base).gearId, null)
  assert.deepEqual(Object.keys(linked).sort(), ['date', 'distanceKm', 'durationMin', 'elevationGainM', 'gearId', 'notes', 'rpe', 'type'])

  assert.equal(trainingFormFromRecord({ gearId: 12 }).gearId, '12')
  assert.equal(trainingFormFromRecord({ gearId: '12' }).gearId, '12')
  assert.equal(trainingFormFromRecord({ gearId: null }).gearId, '')
  assert.equal(trainingFormFromRecord({}).gearId, '')
})

test('TrainingDrawer 装备下拉：只列 active、可清空、新建提交 gearId', async (t) => {
  const { dom, saved } = await withDrawer(t, () => ({}))
  const dialog = dom.window.document.querySelector('[role="dialog"]')
  assert.ok(dialog)
  const select = dialog.querySelector('select[id$="-gearId"]')
  assert.ok(select)
  assert.equal(select.disabled, false)
  assert.equal(select.value, '')
  const options = optionTexts(select)
  assert.deepEqual(options.map((option) => option.value), ['', '1', '3'])
  assert.deepEqual(options.map((option) => option.label), ['不关联装备', 'Nike Vaporfly 3', 'Trail Pack'])
  assert.equal(options.some((option) => option.label.includes('Old Shoe')), false)
  // 装备下拉位于备注之前
  const selects = [...dialog.querySelectorAll('select')]
  const gearIndex = selects.indexOf(select)
  const notes = dialog.querySelector('textarea[id$="-notes"]')
  assert.ok(gearIndex >= 0 && notes)
  assert.equal(select.compareDocumentPosition(notes) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING, dom.window.Node.DOCUMENT_POSITION_FOLLOWING)

  await selectValue(dom, select, '1')
  assert.equal(select.value, '1')
  await submitDrawer(dom, dialog)
  assert.equal(saved.length, 1)
  assert.equal(saved[0].gearId, '1')
  assert.equal(saved[0].date, '2026-05-12')
  assert.equal(saved[0].type, 'run')

  await selectValue(dom, select, '')
  assert.equal(select.value, '')
  await submitDrawer(dom, dialog)
  assert.equal(saved.length, 2)
  assert.equal(saved[1].gearId, null)
})

test('TrainingDrawer 编辑回填 gearId；已退役/缺失装备保留为禁选兜底且原值可提交', async (t) => {
  const retiredRecord = { id: 9, date: '2026-05-11', type: 'run', gearId: 2, gearName: 'Old Shoe', notes: '' }
  const ui = await withDrawer(t, () => ({ record: retiredRecord }))
  let dialog = ui.dom.window.document.querySelector('[role="dialog"]')
  let select = dialog.querySelector('select[id$="-gearId"]')
  assert.equal(select.value, '2')
  let options = optionTexts(select)
  assert.deepEqual(options.map((option) => option.value), ['', '1', '3', '2'])
  assert.equal(options.at(-1).label, 'Old Shoe（已退役）')
  assert.equal(options.at(-1).disabled, true)
  await submitDrawer(ui.dom, dialog)
  assert.equal(ui.saved.length, 1)
  assert.equal(ui.saved[0].gearId, '2')

  // 当前关联为 active：正常选中，无重复兜底
  await ui.render({ record: { ...retiredRecord, gearId: 3, gearName: 'Trail Pack' } })
  dialog = ui.dom.window.document.querySelector('[role="dialog"]')
  select = dialog.querySelector('select[id$="-gearId"]')
  assert.equal(select.value, '3')
  options = optionTexts(select)
  assert.deepEqual(options.map((option) => option.value), ['', '1', '3'])
  assert.ok(options.every((option) => option.disabled === false))

  // 缺失装备但有 gearName
  await ui.render({ record: { ...retiredRecord, gearId: 99, gearName: '绝版鞋' } })
  dialog = ui.dom.window.document.querySelector('[role="dialog"]')
  select = dialog.querySelector('select[id$="-gearId"]')
  assert.equal(select.value, '99')
  options = optionTexts(select)
  assert.equal(options.at(-1).value, '99')
  assert.equal(options.at(-1).label, '绝版鞋（已退役或不可用）')
  assert.equal(options.at(-1).disabled, true)
  await submitDrawer(ui.dom, dialog)
  assert.equal(ui.saved.at(-1).gearId, '99')

  // 缺失装备且无 gearName
  await ui.render({ record: { ...retiredRecord, gearId: 99, gearName: '' } })
  dialog = ui.dom.window.document.querySelector('[role="dialog"]')
  select = dialog.querySelector('select[id$="-gearId"]')
  options = optionTexts(select)
  assert.equal(options.at(-1).label, '当前关联装备（#99，已退役或不可用）')
  assert.equal(options.at(-1).disabled, true)
})

test('TrainingDrawer 装备加载中禁用占位；加载失败轻提示不阻塞保存；422 服务端错误顶部展示', async (t) => {
  const ui = await withDrawer(t, () => ({ gearLoading: true, gearItems: [] }))
  let dialog = ui.dom.window.document.querySelector('[role="dialog"]')
  let select = dialog.querySelector('select[id$="-gearId"]')
  assert.equal(select.disabled, true)
  assert.deepEqual(optionTexts(select).map((option) => option.label), ['正在加载装备…'])
  assert.equal(optionTexts(select)[0].disabled, true)

  // 加载中且已有当前关联：保留当前值显示
  await ui.render({ record: { id: 9, date: '2026-05-11', type: 'run', gearId: 2, gearName: '旧跑鞋', notes: '' }, gearLoading: true })
  dialog = ui.dom.window.document.querySelector('[role="dialog"]')
  select = dialog.querySelector('select[id$="-gearId"]')
  assert.equal(select.disabled, true)
  assert.equal(select.value, '2')
  assert.deepEqual(optionTexts(select).map((option) => option.label), ['旧跑鞋'])
  assert.equal(optionTexts(select)[0].disabled, true)

  // 加载失败：仍可看到「不关联装备」+ active 选项（gearItems 为空则只有不关联），轻提示 role=status，仍可保存其它字段
  await ui.render({
    record: null,
    gearLoading: false,
    gearItems: [],
    gearError: '装备列表加载失败，请稍后重试。',
  })
  dialog = ui.dom.window.document.querySelector('[role="dialog"]')
  select = dialog.querySelector('select[id$="-gearId"]')
  assert.equal(select.disabled, false)
  assert.deepEqual(optionTexts(select).map((option) => option.label), ['不关联装备'])
  const hint = dialog.querySelector('.gear-select-hint')
  assert.ok(hint)
  assert.equal(hint.getAttribute('role'), 'status')
  assert.match(hint.textContent, /装备列表加载失败，不影响保存其他内容，稍后可重试。/)
  assert.ok((select.getAttribute('aria-describedby') || '').includes(hint.id))
  await submitDrawer(ui.dom, dialog)
  assert.equal(ui.saved.length, 1)
  assert.equal(ui.saved[0].gearId, null)
  assert.equal(ui.saved[0].date, '2026-05-12')

  // 加载失败且已有当前关联：保留当前装备名称，不误标已退役/不可用，原值可提交
  await ui.render({
    record: { id: 9, date: '2026-05-11', type: 'run', gearId: 2, gearName: '旧跑鞋', notes: '' },
    gearLoading: false,
    gearItems: [],
    gearError: '装备列表加载失败，请稍后重试。',
  })
  dialog = ui.dom.window.document.querySelector('[role="dialog"]')
  select = dialog.querySelector('select[id$="-gearId"]')
  assert.equal(select.value, '2')
  const fallbackOptions = optionTexts(select)
  assert.deepEqual(fallbackOptions.map((option) => option.label), ['不关联装备', '旧跑鞋'])
  assert.equal(fallbackOptions.at(-1).disabled, true)
  assert.equal(fallbackOptions.some((option) => option.label.includes('已退役')), false)
  await submitDrawer(ui.dom, dialog)
  assert.equal(ui.saved.length, 2)
  assert.equal(ui.saved[1].gearId, '2')

  // 保存 422：顶部 role=alert 展示服务端中文消息，抽屉保持
  await ui.render({ record: null, serverError: '装备不存在或已退役。', gearError: '' })
  dialog = ui.dom.window.document.querySelector('[role="dialog"]')
  const banner = dialog.querySelector('.success-banner.error[role="alert"]')
  assert.ok(banner)
  assert.match(banner.textContent, /装备不存在或已退役。/)
})

test('训练页加载装备列表并传给抽屉；保存/删除成功后重新拉取装备；装备加载失败不阻塞页面', async (t) => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', pretendToBeVisual: true })
  const hadWindow = Object.hasOwn(globalThis, 'window')
  const oldWindow = globalThis.window
  const oldDocument = globalThis.document
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const { React, act, createRoot } = await loadReact()
  try {
    const state = { drawer: null, listGearCalls: 0, failGear: false, created: [], deleted: [], hash: '#training?view=list&range=all', trainings: [
      { id: 5, date: '2026-05-10', type: 'run', distanceKm: '8.00', durationMin: 40, elevationGainM: null, rpe: 6, gearId: 1, gearName: 'Nike Vaporfly 3', notes: '' },
    ] }
    const TrainingDrawerStub = (props) => { state.drawer = props; return null }
    const ConfirmDialogStub = (props) => (props.open
      ? React.createElement('button', { type: 'button', className: 'stub-confirm', onClick: props.onConfirm }, props.confirmLabel)
      : null)
    const lib = {
      React,
      useState: React.useState,
      useEffect: React.useEffect,
      useMemo: React.useMemo,
      useRef: React.useRef,
      useCallback: React.useCallback,
      useLocation: () => ({ hash: state.hash }),
      useNavigate: () => () => {},
      IconAlert: () => null, IconCalendar: () => null, IconChart: () => null, IconEdit: () => null,
      IconList: () => null, IconPlus: () => null, IconRunner: () => null, IconTrash: () => null,
      ConfirmDialog: ConfirmDialogStub,
      TrainingDrawer: TrainingDrawerStub,
      TRAINING_TYPES,
      createTraining: async (payload) => { state.created.push(payload); return { id: 6, ...payload } },
      deleteTraining: async (id) => { state.deleted.push(id); state.trainings = state.trainings.filter((item) => item.id !== id); return { deleted: true } },
      fetchTrainings: async () => state.trainings.map((item) => ({ ...item })),
      listGear: async () => {
        state.listGearCalls += 1
        if (state.failGear) throw new Error('装备列表加载失败，请稍后重试。')
        return { items: TEXT_GEAR.map((item) => ({ ...item })) }
      },
      gearItemsFrom,
      formatAverageRpe, formatDistance, formatDuration, sortedByDateDesc, summarizeTrainings, todayISO, trainingTypeMeta,
      updateTraining: async () => ({}),
      WEEKDAY_LABELS, filterTrainings, formatDateLabel, groupByDate, groupByWeek, monthGrid, monthItems, monthLabel,
      rangeBounds, weekInfo, weekLabel,
    }
    const keys = Object.keys(lib)
    // eslint-disable-next-line no-new-func
    const fn = new Function(...keys, `${trainingCode}; return { TrainingPage, parseTrainingQuery }`)(...keys.map((key) => lib[key]))
    const root = createRoot(dom.window.document.getElementById('root'))
    const flush = async (times = 6) => {
      for (let index = 0; index < times; index += 1) await act(async () => { await Promise.resolve() })
    }
    await act(async () => { root.render(React.createElement(fn.TrainingPage)) })
    await flush()
    assert.equal(state.listGearCalls, 1)
    assert.ok(state.drawer)
    assert.equal(state.drawer.gearItems.length, 3)
    assert.equal(state.drawer.gearLoading, false)
    assert.equal(state.drawer.gearError, '')
    const gearLine = dom.window.document.querySelector('.training-list-gear')
    assert.ok(gearLine)
    assert.equal(gearLine.textContent, '装备：Nike Vaporfly 3')

    // 打开手动打卡并保存 → 刷新训练列表 + 重新拉取装备
    const addButton = [...dom.window.document.querySelectorAll('button')].find((button) => button.textContent.includes('手动打卡'))
    assert.ok(addButton)
    await act(async () => { addButton.click() })
    await flush(2)
    assert.equal(state.drawer.open, true)
    await act(async () => {
      await state.drawer.onSave({ date: '2026-05-12', type: 'run', distanceKm: null, durationMin: null, elevationGainM: null, rpe: null, gearId: '1', notes: '' })
    })
    await flush()
    assert.equal(state.created.length, 1)
    assert.equal(state.created[0].gearId, '1')
    assert.equal(state.listGearCalls, 2)
    assert.equal(state.drawer.open, false)
    assert.match(dom.window.document.body.textContent, /训练已保存。/)

    // 删除列表项 → 确认后刷新 + 重新拉取装备
    const deleteButton = dom.window.document.querySelector('.training-delete-btn')
    assert.ok(deleteButton)
    await act(async () => { deleteButton.click() })
    await flush(2)
    const confirm = dom.window.document.querySelector('.stub-confirm')
    assert.ok(confirm)
    await act(async () => { confirm.click() })
    await flush()
    assert.deepEqual(state.deleted, [5])
    assert.equal(state.listGearCalls, 3)
    assert.match(dom.window.document.body.textContent, /训练已删除。/)
    await act(async () => { root.unmount() })

    // 装备列表加载失败：页面正常显示训练记录，抽屉收到 gearError
    state.failGear = true
    state.listGearCalls = 0
    const root2 = createRoot(dom.window.document.getElementById('root'))
    await act(async () => { root2.render(React.createElement(fn.TrainingPage)) })
    await flush()
    assert.equal(state.listGearCalls, 1)
    assert.equal(state.drawer.gearError, '装备列表加载失败，请稍后重试。')
    assert.equal(state.drawer.gearLoading, false)
    assert.match(dom.window.document.body.textContent, /训练记录/)
    await act(async () => { root2.unmount() })

    // 默认日历视图：有 gearName 的记录在打卡芯片上显示装备名，无 gearName 不显示
    state.failGear = false
    state.hash = '#training'
    state.trainings = [
      { id: 7, date: todayISO(), type: 'run', distanceKm: '8.00', durationMin: 40, elevationGainM: null, rpe: 6, gearId: 1, gearName: 'Nike Vaporfly 3', notes: '' },
      { id: 8, date: todayISO(), type: 'trail', distanceKm: '12.00', durationMin: 70, elevationGainM: 300, rpe: 7, gearId: null, notes: '' },
    ]
    const root3 = createRoot(dom.window.document.getElementById('root'))
    await act(async () => { root3.render(React.createElement(fn.TrainingPage)) })
    await flush()
    const chipGears = [...dom.window.document.querySelectorAll('.training-chip-gear')]
    assert.deepEqual(chipGears.map((node) => node.textContent), ['Nike Vaporfly 3'])
    const chip = chipGears[0].closest('.training-chip')
    assert.ok(chip)
    assert.match(chip.getAttribute('aria-label'), /装备 Nike Vaporfly 3/)
    await act(async () => { root3.unmount() })
  } finally {
    if (hadWindow) globalThis.window = oldWindow
    else delete globalThis.window
    globalThis.document = oldDocument
    dom.window.close()
  }
})
