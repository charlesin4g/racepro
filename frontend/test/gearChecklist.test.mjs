// 强制装备清单与个人成绩装备关联：
// - GearChecklist：无组别不请求、有组别并行拉取、items/rawText 两种展示、加载/错误/重试、勾选乐观更新与失败回滚重试
// - MyRaceDetail：清单区块位置（RaceResults 与 RacePrep 之间）、成绩表单装备下拉、查看卡片装备名称与 /#gear?detail 链接
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import * as results from '../src/data/results.js'
import * as draft from '../src/data/resultDraft.js'
import * as presentation from '../src/data/resultPresentation.js'
import * as resultTime from '../src/data/resultTime.js'
import * as resultTimeInput from '../src/data/resultTimeInput.js'
import * as resultSource from '../src/data/resultSource.js'
import * as gear from '../src/data/gear.js'
import { normalizeSelectedGroups } from '../src/data/myRaces.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
const STRIP_IMPORT = /^import[\s\S]*?from\s+['"][^'"]+['"]\s*$/gm

// ---------- GearChecklist 组件 ----------

const checklistCode = transformSync(
  read('components/GearChecklist.jsx')
    .replace(STRIP_IMPORT, '')
    .replace(/^export default /gm, 'const GearChecklist = '),
  { loader: 'jsx' },
).code

const makeDeferred = () => {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

async function loadReact() {
  if (!loadReact.cached) {
    const React = await import('react')
    const { createRoot } = await import('react-dom/client')
    loadReact.cached = { React, createRoot, act: React.act }
  }
  return loadReact.cached
}

const text = (node) => (node?.textContent || '').replace(/\s+/g, ' ').trim()

async function flush(times = 6) {
  const { act } = await loadReact()
  for (let index = 0; index < times; index += 1) {
    await act(async () => { await Promise.resolve() })
  }
}

async function mountChecklist(t, { raceId = 'race-1', groups = [], getImpl, saveImpl } = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/#my-race/race-1' })
  const hadWindow = Object.hasOwn(globalThis, 'window')
  const oldWindow = globalThis.window
  const oldDocument = globalThis.document
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const { React, act, createRoot } = await loadReact()
  const calls = { get: [], save: [] }
  let getHandler = getImpl || (async () => ({ raceId, group: '', rawText: '', items: [] }))
  let saveHandler = saveImpl || (async (payload) => ({ raceId: payload.raceId, group: payload.group, rawText: '', items: [] }))
  const getGearChecklist = (rid, group) => {
    calls.get.push([rid, group])
    return getHandler(rid, group)
  }
  const saveGearChecklist = (payload) => {
    calls.save.push(payload)
    return saveHandler(payload)
  }
  const Link = ({ to, children, ...rest }) => React.createElement('a', { href: to, ...rest }, children)
  const lib = {
    React,
    useEffect: React.useEffect,
    useRef: React.useRef,
    useState: React.useState,
    Link,
    IconClipboardList: () => null,
    IconPackage: () => null,
    normalizeSelectedGroups,
    getGearChecklist,
    saveGearChecklist,
  }
  const keys = Object.keys(lib)
  // eslint-disable-next-line no-new-func
  const GearChecklist = new Function(...keys, `${checklistCode}; return GearChecklist`)(...keys.map((key) => lib[key]))
  const root = createRoot(dom.window.document.getElementById('root'))
  const render = async (props) => {
    await act(async () => { root.render(React.createElement(GearChecklist, props)) })
  }
  await render({ raceId, groups })
  await flush()
  t.after(async () => {
    await act(async () => { root.unmount() })
    dom.window.close()
    if (hadWindow) globalThis.window = oldWindow
    else delete globalThis.window
    globalThis.document = oldDocument
  })
  return {
    dom,
    win: dom.window,
    doc: dom.window.document,
    act,
    render,
    calls,
    setGetHandler(fn) { getHandler = fn },
    setSaveHandler(fn) { saveHandler = fn },
  }
}

test('GearChecklist 无组别：显示提示、不发请求、不臆造条目；链接前往装备管理', async (t) => {
  const ui = await mountChecklist(t, { raceId: 'race-a', groups: [] })
  const section = ui.doc.querySelector('section.panel.gear-checklist')
  assert.ok(section)
  assert.equal(section.getAttribute('aria-labelledby'), 'gear-checklist-heading')
  assert.equal(ui.doc.getElementById('gear-checklist-heading').textContent.includes('强制装备清单'), true)
  assert.match(text(section), /请先在「我的赛事」中选择参赛组别后查看强制装备清单。/)
  assert.equal(ui.calls.get.length, 0)
  const link = section.querySelector('a')
  assert.ok(link)
  assert.equal(link.getAttribute('href'), '/#gear')
  assert.match(text(link), /前往装备管理/)

  await ui.render({ raceId: 'race-a', groups: ['', '   '] })
  await flush()
  assert.equal(ui.calls.get.length, 0)
  assert.match(text(section), /请先在「我的赛事」中选择参赛组别后查看强制装备清单。/)
})

test('GearChecklist 多组并行拉取、items 勾选与进度、rawText 原文、组别去重修剪', async (t) => {
  const pending = { '50K': makeDeferred(), '30K': makeDeferred() }
  const ui = await mountChecklist(t, {
    raceId: 'race-1',
    groups: ['50K', ' 50K ', '30K'],
    getImpl: (rid, group) => pending[group].promise,
  })
  assert.deepEqual(ui.calls.get, [['race-1', '50K'], ['race-1', '30K']])
  const groups = [...ui.doc.querySelectorAll('.gear-checklist-group')]
  assert.equal(groups.length, 2)
  assert.deepEqual(groups.map((node) => node.querySelector('h3').textContent), ['50K', '30K'])
  const loading = groups[0].querySelector('[role="status"]')
  assert.ok(loading)
  assert.match(text(loading), /正在加载「50K」强制装备清单…/)
  assert.match(text(groups[1].querySelector('[role="status"]')), /正在加载「30K」强制装备清单…/)

  await ui.act(async () => {
    pending['50K'].resolve({
      raceId: 'race-1',
      group: '50K',
      rawText: '公开详情原文',
      items: [
        { item: '头灯', checked: true },
        { item: '雨衣', checked: false },
        { item: '   ', checked: true },
      ],
    })
    pending['30K'].resolve({
      raceId: 'race-1',
      group: '30K',
      rawText: '30K 组别需携带水壶。',
      items: [],
    })
  })
  await flush()

  const fifty = [...ui.doc.querySelectorAll('.gear-checklist-group')][0]
  const progress = fifty.querySelector('.gear-checklist-progress[role="status"]')
  assert.ok(progress)
  assert.equal(text(progress), '已准备 1/2')
  const bar = fifty.querySelector('[role="progressbar"]')
  assert.ok(bar)
  assert.equal(bar.getAttribute('aria-valuemin'), '0')
  assert.equal(bar.getAttribute('aria-valuemax'), '2')
  assert.equal(bar.getAttribute('aria-valuenow'), '1')
  assert.equal(bar.getAttribute('aria-valuetext'), '已准备 1/2')
  const checkboxes = [...fifty.querySelectorAll('input[type="checkbox"]')]
  assert.equal(checkboxes.length, 2)
  assert.equal(checkboxes[0].checked, true)
  assert.equal(checkboxes[1].checked, false)
  assert.deepEqual(checkboxes.map((input) => text(input.closest('label'))), ['头灯', '雨衣'])

  const thirty = [...ui.doc.querySelectorAll('.gear-checklist-group')][1]
  assert.equal(thirty.querySelector('input[type="checkbox"]'), null)
  assert.equal(thirty.querySelector('[role="progressbar"]'), null)
  assert.match(text(thirty), /未从公开详情中识别到强制装备条目，以下为参赛要求原文。/)
  assert.equal(thirty.querySelector('h4').textContent, '参赛要求')
  assert.equal(text(thirty.querySelector('.gear-checklist-raw-text')), '30K 组别需携带水壶。')
  assert.doesNotMatch(text(thirty), /公开详情原文/)

  assert.equal(ui.doc.querySelector('.gear-checklist-hint'), null)
  assert.doesNotMatch(text(ui.doc.body), /未勾选不影响报名与成绩记录，仅作赛前提示。/)
})

test('GearChecklist 加载失败组级别 role=alert + 重试；items 为空且 rawText 为空提示', async (t) => {
  let attempt = 0
  const second = makeDeferred()
  const ui = await mountChecklist(t, {
    raceId: 'race-1',
    groups: ['50K'],
    getImpl: () => {
      attempt += 1
      if (attempt === 1) return Promise.reject(new Error('清单解析失败，请稍后重试。'))
      return second.promise
    },
  })
  await flush()
  let groupCard = ui.doc.querySelector('.gear-checklist-group')
  let alert = groupCard.querySelector('[role="alert"]')
  assert.ok(alert)
  assert.match(text(alert), /清单解析失败，请稍后重试。/)
  const retry = [...alert.querySelectorAll('button')].find((button) => text(button) === '重试')
  assert.ok(retry)
  await ui.act(async () => { retry.click() })
  assert.equal(ui.calls.get.length, 2)
  assert.deepEqual(ui.calls.get[1], ['race-1', '50K'])
  assert.ok(groupCard.querySelector('[role="status"]'))
  await ui.act(async () => {
    second.resolve({ raceId: 'race-1', group: '50K', rawText: '', items: [] })
  })
  await flush()
  groupCard = ui.doc.querySelector('.gear-checklist-group')
  assert.equal(groupCard.querySelector('[role="alert"]'), null)
  assert.match(text(groupCard), /未从公开详情中识别到强制装备条目。/)
  assert.match(text(groupCard), /该组别公开详情未提供参赛要求文本。/)
  assert.equal(groupCard.querySelector('h4'), null)
})

test('GearChecklist 勾选乐观更新、保存中禁用、失败回滚 + role=alert + 重试', async (t) => {
  const saves = []
  const ui = await mountChecklist(t, {
    raceId: 'race-1',
    groups: ['50K'],
    getImpl: async () => ({
      raceId: 'race-1',
      group: '50K',
      rawText: '',
      items: [{ item: '头灯', checked: false }, { item: '雨衣', checked: true }],
    }),
    saveImpl: (payload) => {
      const deferred = makeDeferred()
      saves.push({ payload, deferred })
      return deferred.promise
    },
  })
  await flush()
  const checkbox = (label) => {
    const item = [...ui.doc.querySelectorAll('.gear-checklist-item')]
      .find((node) => text(node).includes(label))
    return item.querySelector('input[type="checkbox"]')
  }
  const progress = () => text(ui.doc.querySelector('.gear-checklist-progress'))
  assert.equal(progress(), '已准备 1/2')

  await ui.act(async () => { checkbox('头灯').click() })
  assert.equal(ui.calls.save.length, 1)
  assert.deepEqual(ui.calls.save[0], { raceId: 'race-1', group: '50K', item: '头灯', checked: true })
  assert.equal(checkbox('头灯').checked, true)
  assert.equal(checkbox('头灯').disabled, true)
  assert.match(text(ui.doc.querySelector('.gear-checklist-item')), /保存中…/)
  assert.equal(progress(), '已准备 2/2')

  await ui.act(async () => {
    saves[0].deferred.resolve({ raceId: 'race-1', group: '50K', item: '头灯', checked: true })
  })
  await flush()
  assert.equal(checkbox('头灯').checked, true)
  assert.equal(checkbox('头灯').disabled, false)
  assert.doesNotMatch(text(ui.doc.querySelector('.gear-checklist-item')), /保存中…/)
  assert.equal(progress(), '已准备 2/2')

  // 失败：乐观取消雨衣后回滚并显示可重试错误
  await ui.act(async () => { checkbox('雨衣').click() })
  assert.equal(ui.calls.save.length, 2)
  assert.deepEqual(ui.calls.save[1], { raceId: 'race-1', group: '50K', item: '雨衣', checked: false })
  assert.equal(checkbox('雨衣').checked, false)
  assert.equal(progress(), '已准备 1/2')
  await ui.act(async () => {
    saves[1].deferred.reject(new Error('保存勾选状态失败，请稍后重试。'))
  })
  await flush()
  assert.equal(checkbox('雨衣').checked, true)
  assert.equal(checkbox('雨衣').disabled, false)
  assert.equal(progress(), '已准备 2/2')
  const alert = ui.doc.querySelector('.gear-checklist-group [role="alert"]')
  assert.ok(alert)
  assert.match(text(alert), /保存勾选状态失败，请稍后重试。/)
  const retry = [...alert.querySelectorAll('button')].find((button) => text(button) === '重试')
  assert.ok(retry)

  await ui.act(async () => { retry.click() })
  assert.equal(ui.calls.save.length, 3)
  assert.deepEqual(ui.calls.save[2], { raceId: 'race-1', group: '50K', item: '雨衣', checked: false })
  assert.equal(checkbox('雨衣').checked, false)
  assert.equal(progress(), '已准备 1/2')
  await ui.act(async () => {
    saves[2].deferred.resolve({ raceId: 'race-1', group: '50K', item: '雨衣', checked: false })
  })
  await flush()
  assert.equal(ui.doc.querySelector('.gear-checklist-group [role="alert"]'), null)
  assert.equal(checkbox('雨衣').checked, false)
  assert.equal(progress(), '已准备 1/2')
})

// ---------- results.js 表单 gearId ----------

test('成绩表单 gearId：emptyResultForm/resultFormFromRecord 契约', () => {
  assert.equal(results.emptyResultForm().gearId, '')
  assert.equal(results.resultFormFromRecord({ gearId: 7 }).gearId, '7')
  assert.equal(results.resultFormFromRecord({ gearId: '7' }).gearId, '7')
  assert.equal(results.resultFormFromRecord({ gearId: null }).gearId, '')
  assert.equal(results.resultFormFromRecord({}).gearId, '')
})

// ---------- MyRaceDetail 区块位置与 RaceResults 集成 ----------

test('MyRaceDetail 中强制装备清单位于我的成绩与赛前准备之间，并传入赛事与组别', () => {
  const source = read('pages/MyRaceDetail.jsx')
  const raceResults = source.indexOf('<RaceResults item={item} liveRace={liveRace} groups={groups} />')
  const checklist = source.indexOf('<GearChecklist raceId={item.raceId} groups={groups} />')
  const prep = source.indexOf('<RacePrep item={item} liveRace={liveRace} />')
  assert.ok(raceResults > 0 && checklist > raceResults && prep > checklist)
  assert.match(read('components/GearChecklist.jsx'), /<section className="panel gear-checklist"/)
})

const source = read('pages/MyRaceDetail.jsx')
const code = transformSync(source.slice(source.indexOf('function OfficialHint'), source.indexOf('function RacePhotos')), { loader: 'jsx' }).code
const pickerCode = transformSync(
  read('components/ResultTimePicker.jsx')
    .replace(/^import .*$/gm, '')
    .replace('export default function ResultTimePicker', 'function ResultTimePicker'),
  { loader: 'jsx' },
).code

const BASE_RECORD = {
  id: '1', raceId: 'race', raceName: '赛事', raceType: 'trail', eventDate: '2026-01-01',
  status: 'finished', updatedAt: 'v1', notes: '', gunTime: '', netTime: '',
  netDistanceKm: 5, elevationGainM: 200, elevationLossM: 180, itraScore: '', trackKey: '', trackName: '',
}
const GEAR_ITEMS = [
  { id: 1, name: 'Vaporfly 3', brand: 'Nike', model: 'Vaporfly 3', category: 'running_shoe', status: 'active' },
  { id: 2, name: 'Old Shoe', brand: '', model: '', category: 'running_shoe', status: 'retired' },
  { id: 3, name: 'Trail Pack', brand: '', model: '', category: 'pack', status: 'active' },
]

async function setupRace(t, { initial = [], gearItems = GEAR_ITEMS, listGearImpl, logged = true } = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/#my-race/race' })
  const hadWindow = Object.hasOwn(globalThis, 'window')
  const oldWindow = globalThis.window
  const oldDocument = globalThis.document
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  dom.window.confirm = () => true
  const { React, act, createRoot } = await loadReact()
  const ResultTimePicker = new Function(
    'React', 'useEffect', 'useRef', 'useState',
    'applyResultTimeInputEdit', 'formatResultTimeReading', 'parseResultTimeInput', 'resultTimeInputState',
    `${pickerCode}; return ResultTimePicker`,
  )(
    React, React.useEffect, React.useRef, React.useState,
    resultTimeInput.applyResultTimeInputEdit, resultTimeInput.formatResultTimeReading,
    resultTimeInput.parseResultTimeInput, resultTimeInput.resultTimeInputState,
  )
  const api = {
    logged,
    listGearCalls: 0,
    list: async () => initial.map((item) => ({ ...item })),
    create: async () => ({ ...BASE_RECORD, trackKey: '', trackName: '' }),
    upload: async () => ({ result: { ...BASE_RECORD, updatedAt: 'v2' }, backfill: { status: 'none', fields: {}, warnings: [] } }),
    update: async () => ({}),
    remove: async () => ({}),
    removeTrack: async () => ({ result: { ...BASE_RECORD, updatedAt: 'v2' } }),
    fetchSplits: async () => null,
    listGear: listGearImpl || (async () => {
      api.listGearCalls += 1
      return { items: gearItems.map((item) => ({ ...item })) }
    }),
  }
  const Icon = () => null
  const ConfirmDialog = ({ open, confirmLabel = '确认', cancelLabel = '取消', onConfirm, onCancel }) => (
    open ? React.createElement(
      'div',
      { role: 'alertdialog' },
      React.createElement('button', { type: 'button', onClick: onCancel }, cancelLabel),
      React.createElement('button', { type: 'button', onClick: onConfirm }, confirmLabel),
    ) : null
  )
  const LinkStub = ({ to, children, ...rest }) => React.createElement('a', { href: to, ...rest }, children)
  const names = [
    'React', 'Link', 'useEffect', 'useId', 'useRef', 'useState', 'useApp',
    'createResult', 'deleteResult', 'deleteResultTrack', 'emptyResultForm', 'fetchResultTrackSplits', 'fetchResults',
    'resultStatusMeta', 'resultFormFromRecord', 'trackFileUrl', 'updateResult', 'uploadResultTrack', 'TRACK_ACCEPT',
    'TRACK_CONTENT_TYPES', 'trackMapUrl', 'hasResultValue', 'rankMetrics', 'ROAD_RANK_GROUPS', 'TRAIL_RANK_GROUPS', 'validateRankFields',
    'officialStatsForGroup', 'TRACK_FIELDS', 'backfillMessage', 'creationPayload', 'dirtyPayload', 'mergeConflict',
    'Dropdown', 'ResultTimePicker', 'TrackMap', 'TrackSplits', 'TrailProfileChart', 'ConfirmDialog',
    'ResultSourceImport', 'validateSourceUrl', 'resultSourceMeta', 'normalizeSourceUrl',
    'PersonalPercentile', 'RaceReviewSection',
    'IconAlert', 'IconCalendar', 'IconChevronDown', 'IconChevronRight', 'IconClock', 'IconDownload', 'IconEdit', 'IconExpand', 'IconInfo', 'IconMountain', 'IconPlus', 'IconRoute', 'IconTrash',
    'IconTrophy', 'fetchResultsSummary', 'formatSummaryTime', 'recommendStandardGroup', 'resultSourceLabel', 'standardGroupLabel', 'STANDARD_GROUPS',
    'listGear', 'gearItemsFrom', 'gearNameForRecord', 'gearSelectValue', 'gearSelectOptions',
  ]
  const vals = [
    React, LinkStub, React.useEffect, React.useId, React.useRef, React.useState,
    () => ({ openLogin() {}, isLoggedIn: api.logged, session: { loading: false } }),
    (...args) => api.create(...args), (...args) => api.remove(...args), (...args) => api.removeTrack(...args),
    results.emptyResultForm, (...args) => api.fetchSplits(...args), (...args) => api.list(...args),
    results.resultStatusMeta, results.resultFormFromRecord, results.trackFileUrl,
    (...args) => api.update(...args), (...args) => api.upload(...args), results.TRACK_ACCEPT,
    results.TRACK_CONTENT_TYPES, () => '', presentation.hasResultValue, presentation.rankMetrics, presentation.ROAD_RANK_GROUPS,
    presentation.TRAIL_RANK_GROUPS, presentation.validateRankFields, () => ({}),
    draft.TRACK_FIELDS, draft.backfillMessage, draft.creationPayload, draft.dirtyPayload, draft.mergeConflict,
    () => null, ResultTimePicker, () => null, () => null, () => null, ConfirmDialog,
    () => null, resultSource.validateSourceUrl, resultSource.resultSourceMeta, resultSource.normalizeSourceUrl, () => null, () => null,
    ...Array(13).fill(Icon),
    Icon, async () => ({ totals: { results: 0, finished: 0 }, groups: [] }),
    results.formatSummaryTime, results.recommendStandardGroup, results.resultSourceLabel, results.standardGroupLabel, results.STANDARD_GROUPS,
    (...args) => api.listGear(...args), gear.gearItemsFrom, gear.gearNameForRecord, gear.gearSelectValue, gear.gearSelectOptions,
  ]
  const RaceResults = new Function(...names, `${code}; return RaceResults`)(...vals)
  const root = createRoot(dom.window.document.getElementById('root'))
  await act(async () => {
    root.render(React.createElement(RaceResults, {
      item: { raceId: 'race', name: '赛事', date: '2026-01-01', type: 'trail' },
      liveRace: null,
      groups: [],
    }))
  })
  await flush()
  t.after(async () => {
    await act(async () => { root.unmount() })
    dom.window.close()
    if (hadWindow) globalThis.window = oldWindow
    else delete globalThis.window
    globalThis.document = oldDocument
  })
  const button = (label) => [...dom.window.document.querySelectorAll('button')]
    .find((node) => node.textContent.includes(label))
  const click = async (node) => { await act(async () => { node.click() }) }
  const changeSelect = async (select, value) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, 'value').set.call(select, value)
      select.dispatchEvent(new dom.window.Event('change', { bubbles: true }))
    })
  }
  const submitForm = async () => {
    const form = dom.window.document.querySelector('form.personal-result-form')
    await act(async () => {
      form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }))
    })
    await flush()
  }
  const gearSelect = () => dom.window.document.getElementById('result-gear')
  return { dom, win: dom.window, doc: dom.window.document, api, root, act, button, click, changeSelect, submitForm, gearSelect }
}

test('成绩查看卡片：有关联装备显示「装备：名称」，有 id 链接 /#gear?detail=<id>，无 id 纯文本，无装备不显示', async (t) => {
  const initial = [
    { ...BASE_RECORD, id: '1', raceName: '有装备赛', gearId: 1, gearName: 'Nike Vaporfly 3' },
    { ...BASE_RECORD, id: '2', raceName: '按列表补名赛', gearId: 3, gearName: '' },
    { ...BASE_RECORD, id: '3', raceName: '手写装备赛', gearName: '手写装备' },
    { ...BASE_RECORD, id: '4', raceName: '无装备赛' },
    { ...BASE_RECORD, id: '5', raceName: '退役装备赛', gearId: 2, gearName: 'Old Shoe' },
  ]
  const ui = await setupRace(t, { initial })
  assert.equal(ui.api.listGearCalls, 1)
  const cardOf = (raceName) => [...ui.doc.querySelectorAll('.personal-result-card')]
    .find((card) => card.textContent.includes(raceName))

  const card1 = cardOf('有装备赛')
  const gear1 = card1.querySelector('.personal-result-gear')
  assert.ok(gear1)
  assert.match(text(gear1), /装备：\s*Nike Vaporfly 3/)
  const link1 = gear1.querySelector('a.personal-result-gear-link')
  assert.ok(link1)
  assert.equal(link1.getAttribute('href'), '/#gear?detail=1')
  assert.equal(text(link1), 'Nike Vaporfly 3')

  const card2 = cardOf('按列表补名赛')
  const link2 = card2.querySelector('.personal-result-gear a')
  assert.ok(link2)
  assert.equal(link2.getAttribute('href'), '/#gear?detail=3')
  assert.equal(text(link2), 'Trail Pack')

  const card3 = cardOf('手写装备赛')
  const gear3 = card3.querySelector('.personal-result-gear')
  assert.ok(gear3)
  assert.match(text(gear3), /装备：\s*手写装备/)
  assert.equal(gear3.querySelector('a'), null)
  assert.equal(text(gear3.querySelector('.personal-result-gear-name')), '手写装备')

  const card4 = cardOf('无装备赛')
  assert.equal(card4.querySelector('.personal-result-gear'), null)

  const card5 = cardOf('退役装备赛')
  const link5 = card5.querySelector('.personal-result-gear a')
  assert.ok(link5)
  assert.equal(link5.getAttribute('href'), '/#gear?detail=2')
  assert.equal(text(link5), 'Old Shoe')
})

test('成绩查看卡片：未登录不请求装备列表，不显示装备行', async (t) => {
  const initial = [{ ...BASE_RECORD, id: '1', raceName: '有装备赛', gearId: 1, gearName: 'Nike Vaporfly 3' }]
  const ui = await setupRace(t, { initial, logged: false })
  assert.equal(ui.api.listGearCalls, 0)
  assert.equal(ui.doc.querySelector('.personal-result-gear'), null)
})

test('成绩表单装备下拉：新建只列 active + 不关联装备，选择后提交 gearId', async (t) => {
  const ui = await setupRace(t, { initial: [] })
  await ui.click(ui.button('记录成绩'))
  const select = ui.gearSelect()
  assert.ok(select)
  assert.equal(select.disabled, false)
  const options = [...select.querySelectorAll('option')].map((option) => ({
    value: option.getAttribute('value'),
    label: option.textContent,
    disabled: option.disabled,
  }))
  assert.deepEqual(options.map((option) => option.value), ['', '1', '3'])
  assert.deepEqual(options.map((option) => option.label), ['不关联装备', 'Nike Vaporfly 3', 'Trail Pack'])
  assert.equal(options.some((option) => option.label.includes('Old Shoe')), false)

  await ui.changeSelect(select, '1')
  assert.equal(select.value, '1')
  let created = null
  ui.api.create = async (...args) => { created = args[0]; return { ...BASE_RECORD, id: '9', gearId: '1' } }
  await ui.submitForm()
  assert.ok(created, '应调用 createResult')
  assert.equal(created.gearId, '1')
})

test('成绩表单编辑：回填 gearId、可清空为 null 且不提交 notes', async (t) => {
  const initial = [
    { ...BASE_RECORD, id: '1', raceName: '活跃装备赛', gearId: 1, gearName: 'Nike Vaporfly 3' },
  ]
  const ui = await setupRace(t, { initial })
  await ui.click(ui.doc.querySelector('[data-result-top-edit]'))
  const select = ui.gearSelect()
  assert.ok(select)
  assert.equal(select.value, '1')
  assert.deepEqual([...select.querySelectorAll('option')].map((option) => option.getAttribute('value')), ['', '1', '3'])
  let payload = null
  ui.api.update = async (...args) => { payload = args[4] }
  await ui.changeSelect(select, '')
  await ui.submitForm()
  assert.ok(payload)
  assert.equal(Object.hasOwn(payload, 'gearId'), true)
  assert.equal(payload.gearId, null)
  assert.equal(Object.hasOwn(payload, 'notes'), false)
})

test('成绩表单编辑：已退役当前关联显示禁选兜底，不改动不误提交 gearId，改选 active 正常提交', async (t) => {
  const retiredUi = await setupRace(t, {
    initial: [{ ...BASE_RECORD, id: '2', raceName: '退役装备赛', gearId: 2, gearName: 'Old Shoe' }],
  })
  await retiredUi.click(retiredUi.doc.querySelector('[data-result-top-edit]'))
  let select = retiredUi.gearSelect()
  assert.ok(select)
  assert.equal(select.value, '2')
  const retiredOptions = [...select.querySelectorAll('option')].map((option) => ({
    value: option.getAttribute('value'),
    label: option.textContent,
    disabled: option.disabled,
  }))
  assert.deepEqual(retiredOptions.map((option) => option.value), ['', '1', '3', '2'])
  assert.equal(retiredOptions.at(-1).label, 'Old Shoe（已退役）')
  assert.equal(retiredOptions.at(-1).disabled, true)

  let unchangedPayload = null
  retiredUi.api.update = async (...args) => { unchangedPayload = args[4] }
  await retiredUi.submitForm()
  assert.ok(unchangedPayload)
  assert.equal(Object.hasOwn(unchangedPayload, 'gearId'), false)

  // 重新编辑并改选 active 装备 3 → 提交 gearId '3'
  await retiredUi.click(retiredUi.doc.querySelector('[data-result-top-edit]'))
  select = retiredUi.gearSelect()
  let changedPayload = null
  retiredUi.api.update = async (...args) => { changedPayload = args[4] }
  await retiredUi.changeSelect(select, '3')
  await retiredUi.submitForm()
  assert.ok(changedPayload)
  assert.equal(changedPayload.gearId, '3')
})

test('成绩表单装备列表加载中禁用占位，加载完成后恢复选项', async (t) => {
  const pending = makeDeferred()
  const ui = await setupRace(t, { initial: [], listGearImpl: () => pending.promise })
  await ui.click(ui.button('记录成绩'))
  let select = ui.gearSelect()
  assert.ok(select)
  assert.equal(select.disabled, true)
  assert.deepEqual([...select.querySelectorAll('option')].map((option) => option.textContent), ['正在加载装备…'])
  await ui.act(async () => { pending.resolve({ items: GEAR_ITEMS.map((item) => ({ ...item })) }) })
  await flush()
  select = ui.gearSelect()
  assert.equal(select.disabled, false)
  assert.deepEqual([...select.querySelectorAll('option')].map((option) => option.getAttribute('value')), ['', '1', '3'])
})

test('成绩表单编辑加载中保留当前装备名称占位且禁用', async (t) => {
  const pending = makeDeferred()
  const ui = await setupRace(t, {
    initial: [{ ...BASE_RECORD, id: '1', raceName: '活跃装备赛', gearId: 1, gearName: 'Nike Vaporfly 3' }],
    listGearImpl: () => pending.promise,
  })
  await ui.click(ui.doc.querySelector('[data-result-top-edit]'))
  const select = ui.gearSelect()
  assert.ok(select)
  assert.equal(select.disabled, true)
  assert.equal(select.value, '1')
  assert.deepEqual([...select.querySelectorAll('option')].map((option) => option.textContent), ['Nike Vaporfly 3'])
})

test('成绩表单装备列表加载失败：轻提示 role=status、不阻塞保存，新记录仍只有不关联装备', async (t) => {
  const failing = await setupRace(t, { initial: [], listGearImpl: async () => { throw new Error('装备列表加载失败') } })
  await failing.click(failing.button('记录成绩'))
  const select = failing.gearSelect()
  assert.ok(select)
  assert.equal(select.disabled, false)
  assert.deepEqual([...select.querySelectorAll('option')].map((option) => option.textContent), ['不关联装备'])
  const hint = failing.doc.querySelector('.personal-result-form .gear-select-hint[role="status"]')
  assert.ok(hint)
  assert.match(text(hint), /装备列表加载失败，不影响保存其他内容，稍后可重试。/)
  assert.equal(select.getAttribute('aria-describedby'), hint.id)
  assert.equal(failing.doc.querySelector('.personal-result-form [role="alert"]'), null)
  let created = null
  failing.api.create = async (...args) => { created = args[0]; return { ...BASE_RECORD, id: '9' } }
  await failing.submitForm()
  assert.ok(created)
  assert.equal(created.gearId, '')
})

test('成绩表单编辑加载失败：保留当前装备名称、不误标已退役、可保留原值或解除关联', async (t) => {
  const initial = [{ ...BASE_RECORD, id: '2', raceName: '有装备赛', gearId: 2, gearName: 'Old Shoe' }]
  const failing = await setupRace(t, { initial, listGearImpl: async () => { throw new Error('装备列表加载失败') } })
  await failing.click(failing.doc.querySelector('[data-result-top-edit]'))
  let select = failing.gearSelect()
  assert.ok(select)
  assert.equal(select.disabled, false)
  assert.equal(select.value, '2')
  const options = [...select.querySelectorAll('option')].map((option) => ({
    value: option.getAttribute('value'),
    label: option.textContent,
    disabled: option.disabled,
  }))
  assert.deepEqual(options.map((option) => option.value), ['', '2'])
  assert.equal(options[1].label, 'Old Shoe')
  assert.equal(options[1].disabled, true)
  assert.equal(options.some((option) => option.label.includes('已退役')), false)
  const hint = failing.doc.querySelector('.personal-result-form .gear-select-hint[role="status"]')
  assert.ok(hint)
  assert.match(text(hint), /装备列表加载失败，不影响保存其他内容，稍后可重试。/)
  assert.equal(select.getAttribute('aria-describedby'), hint.id)

  let unchangedPayload = null
  failing.api.update = async (...args) => { unchangedPayload = args[4] }
  await failing.submitForm()
  assert.ok(unchangedPayload)
  assert.equal(Object.hasOwn(unchangedPayload, 'gearId'), false)

  // 用户仍可主动改回「不关联装备」解除关联
  await failing.click(failing.doc.querySelector('[data-result-top-edit]'))
  select = failing.gearSelect()
  await failing.changeSelect(select, '')
  let clearedPayload = null
  failing.api.update = async (...args) => { clearedPayload = args[4] }
  await failing.submitForm()
  assert.ok(clearedPayload)
  assert.equal(clearedPayload.gearId, null)
})
