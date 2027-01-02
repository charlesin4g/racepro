// 重新设计的「手动打卡」抽屉：类型自适应字段、RPE 分档色阶、配速/爬升比推导、实时摘要、
// 休息日/力量提交净化、错误摘要聚焦、保存中状态、编辑态与未保存确认。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import {
  TRAINING_LIMITS,
  TRAINING_TYPES,
  emptyTrainingForm,
  trainingFormFromRecord,
  trainingPayload,
  validateTrainingForm,
} from '../src/data/trainings.js'
import { gearSelectOptions } from '../src/data/gear.js'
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

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
const STRIP_IMPORT = /^import[\s\S]*?from\s+['"][^'"]+['"]\s*$/gm

const drawerCode = transformSync(
  read('components/TrainingDrawer.jsx')
    .replace(STRIP_IMPORT, '')
    .replace(/^export default /gm, 'const TrainingDrawer = '),
  { loader: 'jsx' },
).code

let ReactLib = null
async function loadReact() {
  if (!ReactLib) {
    const React = await import('react')
    const { createRoot } = await import('react-dom/client')
    ReactLib = { React, createRoot, act: React.act }
  }
  return ReactLib
}

const TODAY = '2026-05-12'

async function mountDrawer(t, initialProps = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/', pretendToBeVisual: true })
  const hadWindow = Object.hasOwn(globalThis, 'window')
  const oldWindow = globalThis.window
  const oldDocument = globalThis.document
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const { React, act, createRoot } = await loadReact()
  const calls = { saved: [], deleted: [], close: 0, discard: 0 }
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
    TRAINING_LIMITS,
    TRAINING_TYPES,
    emptyTrainingForm,
    maxTrainingDate: () => TODAY,
    todayISO: () => TODAY,
    trainingFormFromRecord,
    trainingPayload,
    validateTrainingForm,
    gearSelectOptions,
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
  }
  const keys = Object.keys(lib)
  // eslint-disable-next-line no-new-func
  const TrainingDrawer = new Function(...keys, `${drawerCode}; return TrainingDrawer`)(...keys.map((key) => lib[key]))
  const props = {
    open: true,
    record: null,
    initialDate: TODAY,
    saving: false,
    deleting: false,
    serverError: '',
    gearItems: [
      { id: 1, name: 'Vaporfly 3', brand: 'Nike', model: 'Vaporfly 3', category: 'running_shoe', status: 'active' },
      { id: 2, name: 'Old Shoe', brand: '', model: '', category: 'running_shoe', status: 'retired' },
    ],
    gearLoading: false,
    gearError: '',
    onClose: () => { calls.close += 1 },
    onSave: (payload) => { calls.saved.push(payload) },
    onDelete: (record) => { calls.deleted.push(record) },
    onRequestDiscard: () => { calls.discard += 1 },
    ...initialProps,
  }
  const root = createRoot(dom.window.document.getElementById('root'))
  const render = async (patch = {}) => {
    Object.assign(props, patch)
    await act(async () => { root.render(React.createElement(TrainingDrawer, props)) })
  }
  await render()
  t.after(async () => {
    await act(async () => { root.unmount() })
    dom.window.close()
    if (hadWindow) globalThis.window = oldWindow
    else delete globalThis.window
    globalThis.document = oldDocument
  })

  const dialog = () => dom.window.document.querySelector('[role="dialog"]')
  const byIdSuffix = (suffix) => dialog().querySelector(`[id$="${suffix}"]`)
  const click = async (node) => {
    assert.ok(node, 'expected element to click')
    await act(async () => { node.click() })
  }
  const input = async (element, value) => {
    assert.ok(element, 'expected input element')
    const proto = element.tagName === 'TEXTAREA'
      ? dom.window.HTMLTextAreaElement.prototype
      : dom.window.HTMLInputElement.prototype
    await act(async () => {
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value)
      element.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
      element.dispatchEvent(new dom.window.Event('change', { bubbles: true }))
    })
  }
  const select = async (element, value) => {
    assert.ok(element, 'expected select element')
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, 'value').set.call(element, value)
      element.dispatchEvent(new dom.window.Event('change', { bubbles: true }))
    })
  }
  const keyDown = async (element, key) => {
    await act(async () => {
      element.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    })
  }
  const blur = async (element) => {
    await act(async () => {
      element.dispatchEvent(new dom.window.FocusEvent('focusout', { bubbles: true }))
    })
  }
  const submit = async () => {
    await act(async () => {
      dialog().querySelector('form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }))
    })
  }
  const typeButton = (label) => [...dialog().querySelectorAll('.training-type-seg [role="radio"]')]
    .find((node) => node.querySelector('.tc-type-name').textContent === label)
  const rpeOptions = () => [...dialog().querySelectorAll('.tc-rpe-option')]

  return {
    dom, act, render, calls, dialog, byIdSuffix, click, input, select, keyDown, blur, submit, typeButton, rpeOptions,
  }
}

test('类型卡片元信息与字段可见性：跑/越野/力量/休息各自只暴露相关字段', () => {
  const run = trainingTypeCardMeta('run')
  assert.equal(run.label, '跑')
  assert.equal(run.tone, 'b')
  assert.equal(run.description, '路跑与场地')
  assert.equal(run.icon, 'runner')
  assert.equal(trainingTypeCardMeta('trail').label, '越野')
  assert.equal(trainingTypeCardMeta('trail').icon, 'mountain')
  assert.equal(trainingTypeCardMeta('strength').label, '力量')
  assert.equal(trainingTypeCardMeta('rest').label, '休息')

  for (const type of ['run', 'trail']) {
    assert.deepEqual(visibleTrainingFields(type), ['distanceKm', 'durationMin', 'elevationGainM', 'rpe', 'gearId', 'notes'])
  }
  assert.deepEqual(visibleTrainingFields('strength'), ['durationMin', 'rpe', 'gearId', 'notes'])
  assert.deepEqual(visibleTrainingFields('rest'), ['notes'])

  const base = {
    date: TODAY,
    type: 'run',
    distanceKm: '10',
    durationMin: '50',
    elevationGainM: '210',
    rpe: '6',
    gearId: '1',
    notes: '节奏跑',
  }
  const rest = trainingFormForType({ ...base, type: 'rest' })
  assert.equal(rest.distanceKm, '')
  assert.equal(rest.durationMin, '')
  assert.equal(rest.elevationGainM, '')
  assert.equal(rest.rpe, '')
  assert.equal(rest.gearId, '')
  assert.equal(rest.notes, '节奏跑')
  assert.equal(base.distanceKm, '10', '净化不应修改原表单对象')

  const strength = trainingFormForType({ ...base, type: 'strength' })
  assert.equal(strength.distanceKm, '')
  assert.equal(strength.elevationGainM, '')
  assert.equal(strength.durationMin, '50')
  assert.equal(strength.rpe, '6')
  assert.equal(strength.gearId, '1')

  // 隐藏字段即使残留非法值，也不会阻塞 shared 校验
  assert.deepEqual(
    validateTrainingForm(trainingFormForType({ ...base, type: 'rest', distanceKm: 'bad', durationMin: '1.5', rpe: '99' })),
    {},
  )
  // 可见字段仍按 shared 规则校验
  assert.ok(validateTrainingForm(trainingFormForType({ ...base, type: 'rest', date: '' })).date)
  assert.ok(validateTrainingForm(trainingFormForType({ ...base, type: 'strength', durationMin: '1.5' })).durationMin)

  const restPayload = trainingFormPayload({ ...base, type: 'rest', notes: '  拉伸放松  ' })
  assert.deepEqual(restPayload, {
    date: TODAY,
    type: 'rest',
    distanceKm: null,
    durationMin: null,
    elevationGainM: null,
    rpe: null,
    gearId: null,
    notes: '拉伸放松',
  })
  const strengthPayload = trainingFormPayload({ ...base, type: 'strength' })
  assert.deepEqual(strengthPayload, {
    date: TODAY,
    type: 'strength',
    distanceKm: null,
    durationMin: 50,
    elevationGainM: null,
    rpe: 6,
    gearId: '1',
    notes: '节奏跑',
  })
})

test('配速、爬升比、RPE 分档与底部摘要格式统一', () => {
  assert.equal(trainingPaceText('10', '50'), '5\'00"/km')
  assert.equal(trainingPaceText('21.1', '120'), '5\'41"/km')
  assert.equal(trainingPaceText('10', ''), '')
  assert.equal(trainingPaceText('', '50'), '')
  assert.equal(trainingPaceText('0', '50'), '')
  assert.equal(trainingPaceText('10', '0'), '')
  assert.equal(trainingPaceText('abc', '50'), '')
  assert.equal(trainingPaceText('10', '1.5'), '')

  assert.equal(trainingClimbRatioText('210', '10'), '21 m/km')
  assert.equal(trainingClimbRatioText('0', '10'), '0 m/km')
  assert.equal(trainingClimbRatioText('210', '0'), '')
  assert.equal(trainingClimbRatioText('', '10'), '')
  assert.equal(trainingClimbRatioText('abc', '10'), '')

  assert.deepEqual(RPE_BANDS.map((band) => band.label), ['很轻松', '轻松', '适中', '吃力', '极限'])
  assert.equal(RPE_OPTIONS.length, 10)
  assert.deepEqual(RPE_OPTIONS.map((option) => option.value), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  assert.deepEqual(
    RPE_OPTIONS.map((option) => option.label),
    ['很轻松', '很轻松', '轻松', '轻松', '适中', '适中', '吃力', '吃力', '极限', '极限'],
  )
  assert.deepEqual(RPE_OPTIONS.map((option) => option.band), [1, 1, 2, 2, 3, 3, 4, 4, 5, 5])
  assert.equal(rpeLabel(6), '适中')
  assert.equal(rpeLabel('10'), '极限')
  assert.equal(rpeLabel(''), '')
  assert.equal(rpeValue('0'), null)
  assert.equal(rpeValue('11'), null)
  assert.equal(rpeValue('6'), 6)
  assert.equal(formatRpeDisplay(''), '未填写')
  assert.equal(formatRpeDisplay('6'), '6 · 适中')

  assert.equal(shiftISODate(TODAY, -1), '2026-05-11')
  assert.equal(shiftISODate('2026-03-01', -1), '2026-02-28')
  assert.equal(shiftISODate('2026-01-01', -1), '2025-12-31')
  assert.equal(shiftISODate('bad', -1), '')

  const runForm = { date: TODAY, type: 'run', distanceKm: '10', durationMin: '50', rpe: '6' }
  assert.equal(trainingSummary(runForm, { today: TODAY }), '今天 · 跑 · 10 km · 50 min · 适中')
  assert.equal(trainingSummary({ ...runForm, date: '2026-05-11' }, { today: TODAY }), '昨天 · 跑 · 10 km · 50 min · 适中')
  assert.equal(trainingSummary({ ...runForm, date: '2026-05-09' }, { today: TODAY }), '5月9日 · 跑 · 10 km · 50 min · 适中')
  assert.equal(trainingSummary({ ...runForm, date: '2025-12-31' }, { today: TODAY }), '2025年12月31日 · 跑 · 10 km · 50 min · 适中')
  assert.equal(trainingSummary({ ...runForm, distanceKm: '10.20', durationMin: '120' }, { today: TODAY }), '今天 · 跑 · 10.2 km · 2 小时 · 适中')
  assert.equal(trainingSummary({ ...runForm, type: 'trail', elevationGainM: '600' }, { today: TODAY }), '今天 · 越野 · 10 km · 50 min · 爬升 600 m · 适中')
  assert.equal(trainingSummary({ ...runForm, type: 'strength', rpe: '8' }, { today: TODAY }), '今天 · 力量 · 50 min · 吃力')
  assert.equal(
    trainingSummary({ ...runForm, type: 'rest', notes: '拉伸' }, { today: TODAY }),
    '今天 · 休息',
    '休息日摘要不包含隐藏的距离、时长与强度',
  )
  assert.equal(trainingSummary({ date: '', type: 'run' }, { today: TODAY }), '跑')
})

test('抽屉标题、日期快捷 chip 与类型卡片键盘切换', async (t) => {
  const ui = await mountDrawer(t)
  const dialog = ui.dialog()
  assert.equal(dialog.getAttribute('aria-modal'), 'true')
  assert.equal(dialog.querySelector('h2').textContent, '手动打卡')
  const subtitleId = dialog.getAttribute('aria-describedby')
  assert.equal(ui.dom.window.document.getElementById(subtitleId).textContent, '补记今天的训练，或回填过去的记录')
  assert.equal(dialog.querySelector('.tc-close').getAttribute('aria-label'), '关闭')

  const dateInput = ui.byIdSuffix('-date')
  assert.equal(dateInput.value, TODAY)
  assert.equal(dateInput.max, TODAY)
  assert.ok(dialog.querySelector('label[for="' + dateInput.id + '"]'))

  const [todayChip, yesterdayChip] = [...dialog.querySelectorAll('.tc-chip')]
  assert.equal(todayChip.textContent, '今天')
  assert.equal(yesterdayChip.textContent, '昨天')
  assert.equal(todayChip.getAttribute('aria-pressed'), 'true')
  assert.equal(yesterdayChip.getAttribute('aria-pressed'), 'false')

  await ui.click(yesterdayChip)
  assert.equal(dateInput.value, '2026-05-11')
  assert.equal(yesterdayChip.getAttribute('aria-pressed'), 'true')
  assert.equal(todayChip.getAttribute('aria-pressed'), 'false')
  await ui.click(todayChip)
  assert.equal(dateInput.value, TODAY)
  assert.equal(todayChip.getAttribute('aria-pressed'), 'true')

  const radiogroup = dialog.querySelector('.training-type-seg')
  assert.equal(radiogroup.getAttribute('role'), 'radiogroup')
  const radios = [...radiogroup.querySelectorAll('[role="radio"]')]
  assert.deepEqual(radios.map((node) => node.querySelector('.tc-type-name').textContent), ['跑', '越野', '力量', '休息'])
  assert.deepEqual(radios.map((node) => node.querySelector('.tc-type-desc').textContent), ['路跑与场地', '山路与爬升', '时长与强度', '恢复与调整'])
  assert.equal(radios[0].getAttribute('aria-checked'), 'true')
  assert.equal(radios[0].tabIndex, 0)
  assert.equal(radios[1].tabIndex, -1)

  await ui.keyDown(radios[0], 'ArrowRight')
  assert.equal(ui.typeButton('越野').getAttribute('aria-checked'), 'true')
  assert.equal(radios[0].getAttribute('aria-checked'), 'false')
  assert.equal(ui.dom.window.document.activeElement === radios[1], true)

  await ui.keyDown(radios[1], 'ArrowLeft')
  assert.equal(ui.typeButton('跑').getAttribute('aria-checked'), 'true')

  radios[0].focus()
  await ui.keyDown(radios[0], 'ArrowLeft')
  assert.equal(ui.typeButton('休息').getAttribute('aria-checked'), 'true')
  assert.equal(ui.dom.window.document.activeElement === radios[3], true)

  await ui.keyDown(radios[3], 'ArrowDown')
  assert.equal(ui.typeButton('跑').getAttribute('aria-checked'), 'true')
  await ui.click(ui.typeButton('力量'))
  assert.equal(ui.typeButton('力量').getAttribute('aria-checked'), 'true')
})

test('类型自适应字段与切换保留输入；休息日/力量提交按类型置空', async (t) => {
  const ui = await mountDrawer(t)
  const dialog = () => ui.dialog()
  const distance = () => ui.byIdSuffix('-distanceKm')
  const duration = () => ui.byIdSuffix('-durationMin')
  const elevation = () => ui.byIdSuffix('-elevationGainM')
  const gear = () => ui.byIdSuffix('-gearId')
  const notes = () => ui.byIdSuffix('-notes')

  // 跑：距离 + 时长并排，爬升选填，RPE、装备、备注可见，单位内嵌
  assert.ok(distance() && duration() && elevation() && gear() && notes())
  assert.deepEqual([...dialog().querySelectorAll('.tc-input-shell.has-unit .tc-unit')].map((n) => n.textContent), ['km', 'min', 'm'])
  assert.equal(dialog().querySelector('.tc-field-row').children.length, 2)
  assert.ok(dialog().querySelector('.training-checkin .tc-rpe-scale, .tc-rpe-scale'))

  await ui.input(distance(), '10')
  await ui.input(duration(), '50')
  await ui.input(elevation(), '210')
  await ui.click(ui.rpeOptions()[5])
  await ui.select(gear(), '1')
  await ui.input(notes(), '节奏跑')

  // 切到越野：数值仍在，爬升区域更明显，并出现爬升比
  await ui.click(ui.typeButton('越野'))
  assert.equal(distance().value, '10')
  assert.equal(duration().value, '50')
  assert.equal(elevation().value, '210')
  assert.ok(dialog().querySelector('.tc-field-featured input[id$="-elevationGainM"]'))
  const trailInsight = dialog().querySelector('.tc-insight').textContent
  assert.match(trailInsight, /配速/)
  assert.match(trailInsight, /5'00"\/km/)
  assert.match(trailInsight, /爬升/)
  assert.match(trailInsight, /21 m\/km/)

  // 切到力量：只保留时长 + RPE + 装备 + 备注，输入值不丢
  await ui.click(ui.typeButton('力量'))
  assert.equal(distance() === null, true)
  assert.equal(elevation() === null, true)
  assert.equal(duration().value, '50')
  assert.equal(ui.rpeOptions()[5].getAttribute('aria-checked'), 'true')
  assert.ok(gear())
  assert.equal(notes().value, '节奏跑')
  assert.match(dialog().textContent, /力量训练不记录距离与爬升；装备与备注可选填。/)
  assert.equal(dialog().querySelector('.tc-insight') === null, true)
  assert.match(dialog().querySelector('.tc-summary').textContent, /今天 · 力量 · 50 min · 适中/)

  // 切到休息：隐藏距离/时长/爬升/RPE/装备，只留日期 + 备注 + 说明
  await ui.click(ui.typeButton('休息'))
  assert.equal(distance() === null, true)
  assert.equal(duration() === null, true)
  assert.equal(elevation() === null, true)
  assert.equal(dialog().querySelector('.tc-rpe-scale') === null, true)
  assert.equal(gear() === null, true)
  assert.equal(notes().value, '节奏跑')
  assert.match(dialog().textContent, /休息日不需要记录距离与强度。/)
  assert.equal(dialog().querySelector('.tc-summary').textContent, '今天 · 休息')

  // 休息日提交：隐藏字段置空为 null，备注保留
  await ui.submit()
  assert.equal(ui.calls.saved.length, 1)
  assert.deepEqual(ui.calls.saved[0], {
    date: TODAY,
    type: 'rest',
    distanceKm: null,
    durationMin: null,
    elevationGainM: null,
    rpe: null,
    gearId: null,
    notes: '节奏跑',
  })

  // 切回跑：之前输入的值都还在
  await ui.click(ui.typeButton('跑'))
  assert.equal(distance().value, '10')
  assert.equal(duration().value, '50')
  assert.equal(elevation().value, '210')
  assert.equal(ui.rpeOptions()[5].getAttribute('aria-checked'), 'true')
  assert.equal(gear().value, '1')
  assert.equal(notes().value, '节奏跑')

  // 力量提交：仅距离/爬升置空，时长/RPE/装备保留
  await ui.click(ui.typeButton('力量'))
  await ui.submit()
  assert.equal(ui.calls.saved.length, 2)
  assert.deepEqual(ui.calls.saved[1], {
    date: TODAY,
    type: 'strength',
    distanceKm: null,
    durationMin: 50,
    elevationGainM: null,
    rpe: 6,
    gearId: '1',
    notes: '节奏跑',
  })
})

test('即时反馈：跑只推导配速，越野追加爬升比', async (t) => {
  const ui = await mountDrawer(t)
  const dialog = () => ui.dialog()
  const distance = () => ui.byIdSuffix('-distanceKm')
  const duration = () => ui.byIdSuffix('-durationMin')
  const elevation = () => ui.byIdSuffix('-elevationGainM')

  assert.equal(dialog().querySelector('.tc-insight') === null, true)
  await ui.input(distance(), '10')
  assert.equal(dialog().querySelector('.tc-insight'), null, '只有距离时不给配速')

  await ui.input(duration(), '50')
  const insight = dialog().querySelector('.tc-insight')
  assert.ok(insight)
  assert.equal(insight.getAttribute('role'), 'status')
  assert.equal(insight.textContent, '配速5\'00"/km')

  await ui.input(elevation(), '210')
  assert.doesNotMatch(dialog().querySelector('.tc-insight').textContent, /m\/km/, '跑不显示爬升比')

  await ui.click(ui.typeButton('越野'))
  const trailInsight = dialog().querySelector('.tc-insight').textContent
  assert.equal(trailInsight, '配速5\'00"/km爬升21 m/km')

  await ui.input(distance(), '21.1')
  await ui.input(duration(), '120')
  const updated = dialog().querySelector('.tc-insight').textContent
  assert.match(updated, /5'41"\/km/)
  assert.match(updated, /10 m\/km/)

  await ui.input(duration(), '1.5')
  const partial = dialog().querySelector('.tc-insight')
  assert.ok(partial, '非法时长只影响配速，爬升比仍按有效距离推导')
  assert.doesNotMatch(partial.textContent, /配速/)
  assert.match(partial.textContent, /爬升/)
  await ui.input(distance(), '')
  assert.equal(dialog().querySelector('.tc-insight') === null, true, '缺少距离时不推导')
})

test('RPE 分段选择：描述、sage→amber 色阶、方向键与清除入口', async (t) => {
  const ui = await mountDrawer(t)
  const dialog = () => ui.dialog()
  const options = ui.rpeOptions()
  assert.equal(dialog().querySelector('.tc-rpe-scale').getAttribute('role'), 'radiogroup')
  assert.equal(options.length, 10)
  assert.deepEqual(options.map((node) => node.getAttribute('aria-label')), [
    '1 很轻松', '2 很轻松', '3 轻松', '4 轻松', '5 适中', '6 适中', '7 吃力', '8 吃力', '9 极限', '10 极限',
  ])
  assert.deepEqual([...dialog().querySelectorAll('.tc-rpe-band-label')].map((node) => node.textContent), ['很轻松', '轻松', '适中', '吃力', '极限'])
  assert.deepEqual(
    options.map((node) => [1, 2, 3, 4, 5].find((band) => node.classList.contains(`band-${band}`))),
    [1, 1, 2, 2, 3, 3, 4, 4, 5, 5],
  )
  assert.ok(options.every((node) => node.getAttribute('aria-checked') === 'false'))
  assert.equal(options[0].tabIndex, 0)
  assert.equal(dialog().querySelector('.tc-rpe-current').textContent, '未填写')
  assert.equal(dialog().querySelector('.tc-rpe-clear') === null, true)

  await ui.click(options[5])
  assert.equal(ui.rpeOptions()[5].getAttribute('aria-checked'), 'true')
  assert.equal(ui.rpeOptions()[5].tabIndex, 0)
  assert.equal(dialog().querySelector('.tc-rpe-current').textContent, '6 · 适中')
  const clear = dialog().querySelector('.tc-rpe-clear')
  assert.ok(clear)
  assert.equal(clear.textContent, '清除')

  await ui.keyDown(ui.rpeOptions()[5], 'ArrowRight')
  assert.equal(ui.rpeOptions()[6].getAttribute('aria-checked'), 'true')
  assert.equal(dialog().querySelector('.tc-rpe-current').textContent, '7 · 吃力')
  assert.equal(ui.dom.window.document.activeElement === ui.rpeOptions()[6], true)

  await ui.keyDown(ui.rpeOptions()[6], 'ArrowLeft')
  assert.equal(ui.rpeOptions()[5].getAttribute('aria-checked'), 'true')
  await ui.keyDown(ui.rpeOptions()[5], 'Home')
  assert.equal(dialog().querySelector('.tc-rpe-current').textContent, '1 · 很轻松')
  await ui.keyDown(ui.rpeOptions()[0], 'End')
  assert.equal(dialog().querySelector('.tc-rpe-current').textContent, '10 · 极限')
  await ui.keyDown(ui.rpeOptions()[9], 'ArrowRight')
  assert.equal(dialog().querySelector('.tc-rpe-current').textContent, '1 · 很轻松', '方向键循环')

  await ui.click(ui.dialog().querySelector('.tc-rpe-clear'))
  assert.equal(dialog().querySelector('.tc-rpe-current').textContent, '未填写')
  assert.ok(ui.rpeOptions().every((node) => node.getAttribute('aria-checked') === 'false'))
  assert.equal(dialog().querySelector('.tc-rpe-clear') === null, true)
})

test('备注字数与超限错误、错误摘要聚焦首个错误、服务器错误保留输入', async (t) => {
  const ui = await mountDrawer(t)
  const notes = () => ui.byIdSuffix('-notes')
  assert.equal(ui.dialog().querySelector('.tc-notes-count').textContent, '0/1000')

  await ui.input(notes(), 'abc')
  assert.equal(ui.dialog().querySelector('.tc-notes-count').textContent, '3/1000')
  assert.equal(ui.byIdSuffix('-date').getAttribute('aria-invalid') === null, true)

  await ui.input(notes(), 'x'.repeat(1001))
  assert.equal(ui.dialog().querySelector('.tc-notes-count').textContent, '1001/1000')
  assert.ok(ui.dialog().querySelector('.tc-notes-count').classList.contains('is-over'))
  await ui.blur(notes())
  const notesError = ui.byIdSuffix('-notes-error')
  assert.ok(notesError)
  assert.equal(notesError.getAttribute('role'), 'alert')
  assert.match(notesError.textContent, /备注不能超过 1000 个字符。/)
  assert.equal(notes().getAttribute('aria-invalid'), 'true')
  assert.ok((notes().getAttribute('aria-describedby') || '').includes(notesError.id))

  await ui.submit()
  assert.equal(ui.calls.saved.length, 0)
  const summary = ui.dialog().querySelector('.tc-error-summary')
  assert.ok(summary)
  assert.equal(summary.getAttribute('role'), 'alert')
  assert.match(summary.textContent, /备注/)
  assert.equal(notes().value.length, 1001, '提交失败保留输入')

  // 日期为空 + 备注超限：错误摘要展示，聚焦第一个错误字段（日期）
  await ui.input(notes(), 'ok')
  await ui.input(ui.byIdSuffix('-date'), '')
  await ui.submit()
  assert.equal(ui.calls.saved.length, 0)
  assert.ok(ui.byIdSuffix('-date-error'))
  assert.equal(ui.byIdSuffix('-date').getAttribute('aria-invalid'), 'true')
  assert.equal(ui.dom.window.document.activeElement === ui.byIdSuffix('-date'), true)
  assert.match(ui.dialog().querySelector('.tc-error-summary').textContent, /日期/)
  assert.doesNotMatch(ui.dialog().querySelector('.tc-error-summary').textContent, /备注/)

  // 填回合法值后错误清除并可保存
  await ui.input(ui.byIdSuffix('-date'), TODAY)
  assert.equal(ui.byIdSuffix('-date-error') === null, true)
  assert.equal(ui.byIdSuffix('-date').getAttribute('aria-invalid') === null, true)
  await ui.submit()
  assert.equal(ui.calls.saved.length, 1)
  assert.equal(ui.calls.saved[0].notes, 'ok')

  // 服务端错误：抽屉内 role=alert，且不丢输入
  await ui.render({ serverError: '保存失败，请稍后重试。' })
  const banner = ui.dialog().querySelector('.success-banner.error[role="alert"]')
  assert.ok(banner)
  assert.match(banner.textContent, /保存失败，请稍后重试。/)
  assert.equal(notes().value, 'ok')
  assert.equal(ui.byIdSuffix('-date').value, TODAY)
})

test('底部实时摘要、保存中状态与未保存确认', async (t) => {
  const ui = await mountDrawer(t)
  const dialog = () => ui.dialog()
  assert.equal(dialog().querySelector('.tc-summary').textContent, '今天 · 跑')
  await ui.input(ui.byIdSuffix('-distanceKm'), '10')
  await ui.input(ui.byIdSuffix('-durationMin'), '50')
  await ui.click(ui.rpeOptions()[5])
  assert.equal(dialog().querySelector('.tc-summary').textContent, '今天 · 跑 · 10 km · 50 min · 适中')
  await ui.click(dialog().querySelectorAll('.tc-chip')[1])
  assert.equal(dialog().querySelector('.tc-summary').textContent, '昨天 · 跑 · 10 km · 50 min · 适中')
  await ui.click(dialog().querySelectorAll('.tc-chip')[0])

  // 关闭前 dirty 二次确认：点击关闭与 Esc 都走 onRequestDiscard
  await ui.input(ui.byIdSuffix('-notes'), '有改动')
  await ui.click(dialog().querySelector('.tc-close'))
  assert.equal(ui.calls.discard, 1)
  assert.equal(ui.calls.close, 0)
  await ui.keyDown(ui.byIdSuffix('-date'), 'Escape')
  assert.equal(ui.calls.discard, 2)
  assert.equal(ui.calls.close, 0)

  // 保存中：按钮禁用并显示「保存中…」，容器 aria-busy 与 role=status 播报
  await ui.render({ saving: true })
  const saveButton = dialog().querySelector('button[type="submit"]')
  assert.equal(saveButton.disabled, true)
  assert.match(saveButton.textContent, /保存中…/)
  assert.equal(dialog().querySelector('.tc-cancel').disabled, true)
  assert.equal(dialog().querySelector('form').getAttribute('aria-busy'), 'true')
  assert.match(dialog().textContent, /正在保存…/)
  assert.equal(ui.byIdSuffix('-notes').value, '有改动')
})

test('编辑态：标题、保存修改文案、删除按钮、回填与未保存确认', async (t) => {
  const record = {
    id: '7',
    date: '2026-05-11',
    type: 'trail',
    distanceKm: '12.00',
    durationMin: 70,
    elevationGainM: 600,
    rpe: 8,
    gearId: null,
    notes: '山路',
  }
  const edit = await mountDrawer(t, { record, initialDate: '2026-05-11' })
  const editDialog = edit.dialog()
  assert.equal(editDialog.querySelector('h2').textContent, '编辑训练记录')
  assert.equal(editDialog.querySelector('.tc-subtitle').textContent, '修改这条记录的内容')
  assert.equal(editDialog.querySelector('button[type="submit"]').textContent.trim(), '保存修改')
  const deleteButton = editDialog.querySelector('.training-delete-btn')
  assert.ok(deleteButton)
  assert.match(deleteButton.textContent, /删除训练/)
  assert.equal(editDialog.querySelector('.tc-summary').textContent, '昨天 · 越野 · 12 km · 1 小时 10 min · 爬升 600 m · 吃力')
  assert.equal(edit.byIdSuffix('-distanceKm').value, '12.00')
  assert.equal(edit.byIdSuffix('-notes').value, '山路')
  await edit.click(deleteButton)
  assert.equal(edit.calls.deleted.length, 1)
  assert.equal(edit.calls.deleted[0], record)
  // 未修改时关闭直接 onClose；修改后关闭走未保存确认
  await edit.click(editDialog.querySelector('.tc-close'))
  assert.equal(edit.calls.close, 1)
  assert.equal(edit.calls.discard, 0)
  await edit.input(edit.byIdSuffix('-notes'), '山路改')
  await edit.click(editDialog.querySelector('.tc-close'))
  assert.equal(edit.calls.discard, 1)
  assert.equal(edit.calls.close, 1)
  // 编辑保存走同一 shared trainingPayload
  await edit.submit()
  assert.equal(edit.calls.saved.length, 1)
  assert.deepEqual(edit.calls.saved[0], {
    date: '2026-05-11',
    type: 'trail',
    distanceKm: '12.00',
    durationMin: 70,
    elevationGainM: 600,
    rpe: 8,
    gearId: null,
    notes: '山路改',
  })
})
