// GPX 卡片反馈（规格 6/7/8/9/10）的组件级与 DOM 回归测试：
// 查看态官方对比、日期与状态同行、查看卡移除操作、编辑表单删除成绩图标与确认流程、
// 新建/编辑 409 重复处理与编辑态拖拽上传自动展开。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import * as results from '../src/data/results.js'
import * as draft from '../src/data/resultDraft.js'
import * as presentation from '../src/data/resultPresentation.js'
import * as gpx from '../src/data/gpx.js'
import * as official from '../src/data/raceOfficialStats.js'
import * as resultSource from '../src/data/resultSource.js'
import * as gear from '../src/data/gear.js'

// react-dom 在模块加载时探测 DOM 能力（input 事件特性检测），需先把 JSDOM 挂到全局再动态导入。
const bootstrap = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' })
globalThis.window = bootstrap.window
globalThis.document = bootstrap.window.document
const ReactMod = await import('react')
const ReactDOMClient = await import('react-dom/client')
const ReactDOMMod = await import('react-dom')
const React = ReactMod.default
const { act, useEffect, useId, useRef, useState } = ReactMod
const { createRoot } = ReactDOMClient
const { createPortal } = ReactDOMMod

globalThis.IS_REACT_ACT_ENVIRONMENT = true

function stripImports(source) {
  return source.replace(/import\s+[\s\S]*?\sfrom\s+['"][^'"]+['"]\s*;?/g, '')
}

const source = readFileSync(new URL('../src/pages/MyRaceDetail.jsx', import.meta.url), 'utf8')
const raceResultsCode = transformSync(
  source.slice(source.indexOf('function OfficialHint'), source.indexOf('function RacePhotos')),
  { loader: 'jsx' },
).code
const confirmDialogCode = transformSync(
  stripImports(readFileSync(new URL('../src/components/ConfirmDialog.jsx', import.meta.url), 'utf8'))
    .replace('export default function ConfirmDialog', 'function ConfirmDialog'),
  { loader: 'jsx' },
).code
const ConfirmDialog = new Function(
  'React', 'useEffect', 'useRef', 'createPortal', 'IconAlert',
  `${confirmDialogCode}; return ConfirmDialog`,
)(React, useEffect, useRef, createPortal, () => null)

const names = ['React','Link','useEffect','useId','useRef','useState','useApp','createResult','deleteResult','deleteResultTrack','emptyResultForm','fetchResultTrackSplits','fetchResults','resultStatusMeta','resultFormFromRecord','trackFileUrl','updateResult','uploadResultTrack','TRACK_ACCEPT','TRACK_CONTENT_TYPES','trackMapUrl','hasResultValue','rankMetrics','ROAD_RANK_GROUPS','TRAIL_RANK_GROUPS','validateRankFields','officialStatsForGroup','TRACK_FIELDS','backfillMessage','creationPayload','dirtyPayload','mergeConflict','Dropdown','ResultTimePicker','TrackMap','TrackSplits','TrailProfileChart','ConfirmDialog','ResultSourceImport','PersonalPercentile','RaceReviewSection','validateSourceUrl','resultSourceMeta','normalizeSourceUrl','IconAlert','IconCalendar','IconChevronDown','IconChevronRight','IconClock','IconDownload','IconEdit','IconExpand','IconMountain','IconPlus','IconRoute','IconTrash','IconInfo','IconTrophy','fetchResultsSummary','formatSummaryTime','recommendStandardGroup','resultSourceLabel','standardGroupLabel','STANDARD_GROUPS','listGear','gearItemsFrom','gearNameForRecord','gearSelectValue','gearSelectOptions']

const file = { name: 'run.gpx', size: 100, type: 'application/gpx+xml' }
const baseRecord = {
  id: '1', raceId: 'race', raceName: '赛事', raceType: 'trail', eventDate: '2026-01-01', status: 'finished', updatedAt: 'v1',
  notes: '', netDistanceKm: 5, elevationGainM: 200, elevationLossM: 180, trackKey: 'old', trackName: 'old.gpx',
}
const fullBackfill = { status: 'updated', fields: { netDistanceKm: { updated: true }, elevationGainM: { updated: true }, elevationLossM: { updated: true } }, warnings: [] }
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b }); return { promise, resolve, reject } }

const PercentileStub = () => null
const ReviewStub = () => null

function makeTree(api) {
  const Icon = () => null
  const TrackMapStub = (props) => React.createElement('div', {
    'data-track-map': props.trackUrl || '',
    'data-track-expanded': props.expanded ? 'true' : 'false',
  })
  const TrackSplitsStub = ({ state }) => {
    if (!state || state.status === 'none') return null
    if (state.status === 'loading') return React.createElement('p', { className: 'personal-result-splits-status' }, '正在加载每公里分段…')
    if (state.status === 'ready' && state.data?.available) {
      return React.createElement('div', { className: 'personal-result-splits-wrap' },
        React.createElement('table', { className: 'personal-result-splits-table' },
          React.createElement('tbody', null,
            React.createElement('tr', null, React.createElement('td', null, '04:58')))))
    }
    return null
  }
  const vals = [
    React, ({ to, children, ...rest }) => React.createElement('a', { href: to, ...rest }, children), useEffect, useId, useRef, useState,
    () => ({ openLogin() {}, isLoggedIn: api.logged, session: { loading: false } }),
    (...a) => api.create(...a), (...a) => api.remove(...a), (...a) => api.removeTrack(...a),
    results.emptyResultForm, (...a) => api.fetchSplits(...a), (...a) => api.list(...a),
    results.resultStatusMeta, results.resultFormFromRecord, results.trackFileUrl,
    (...a) => api.update(...a), (...a) => api.upload(...a),
    results.TRACK_ACCEPT, results.TRACK_CONTENT_TYPES, gpx.trackMapUrl,
    presentation.hasResultValue, presentation.rankMetrics, presentation.ROAD_RANK_GROUPS, presentation.TRAIL_RANK_GROUPS, presentation.validateRankFields,
    official.officialStatsForGroup, draft.TRACK_FIELDS, draft.backfillMessage, draft.creationPayload, draft.dirtyPayload, draft.mergeConflict,
    () => null, () => null, TrackMapStub, TrackSplitsStub, () => null, ConfirmDialog,
    () => null, PercentileStub, ReviewStub, resultSource.validateSourceUrl, resultSource.resultSourceMeta, resultSource.normalizeSourceUrl,
    ...Array(13).fill(Icon),
    Icon, async () => ({ totals: { results: 0, finished: 0 }, groups: [] }),
    results.formatSummaryTime, results.recommendStandardGroup, results.resultSourceLabel, results.standardGroupLabel, results.STANDARD_GROUPS,
    async () => ({ items: [] }), gear.gearItemsFrom, gear.gearNameForRecord, gear.gearSelectValue, gear.gearSelectOptions,
  ]
  return new Function(...names, `${raceResultsCode}; return RaceResults`)(...vals)
}

async function settle(times = 8) {
  for (let index = 0; index < times; index += 1) {
    await act(async () => { await Promise.resolve() })
  }
}

let activeCleanup = null

async function setup(t, { initial = [], liveRace = null, groups = [], overrides = {} } = {}) {
  if (activeCleanup) await activeCleanup()
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  let listItems = initial
  let listCalls = 0
  const listImpl = overrides.list || (async () => listItems)
  const api = {
    logged: true,
    list: async () => { listCalls += 1; return listImpl() },
    create: overrides.create || (async () => ({ ...baseRecord, id: '1', trackKey: '', trackName: '' })),
    upload: overrides.upload || (async () => ({ result: { ...baseRecord, trackKey: 'new', trackName: 'run.gpx', updatedAt: 'v2' }, backfill: fullBackfill })),
    update: overrides.update || (async () => ({})),
    remove: overrides.remove || (async () => ({})),
    removeTrack: overrides.removeTrack || (async () => ({ result: { ...baseRecord, trackKey: '', trackName: '', updatedAt: 'v2' } })),
    fetchSplits: overrides.fetchSplits || (async () => null),
  }
  const RaceResults = makeTree(api)
  const item = { raceId: 'race', name: '赛事', date: '2026-01-01', type: 'trail' }
  const root = createRoot(document.getElementById('root'))
  await act(async () => {
    root.render(React.createElement(RaceResults, { item, liveRace, groups }))
  })
  await settle()
  let cleaned = false
  const cleanup = async () => {
    if (cleaned) return
    cleaned = true
    if (activeCleanup === cleanup) activeCleanup = null
    await act(async () => root.unmount())
    if (globalThis.window === dom.window) {
      dom.window.close()
      delete globalThis.window
      delete globalThis.document
    }
  }
  activeCleanup = cleanup
  t.after(cleanup)

  const text = () => document.body.textContent || ''
  const button = (label, scope = document) => [...scope.querySelectorAll('button')].find((node) => (node.textContent || '').includes(label))
  const click = async (node) => { await act(async () => { node.click() }) }
  const setValue = async (node, value) => {
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set
      setter.call(node, value)
      node.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
      node.dispatchEvent(new dom.window.Event('change', { bubbles: true }))
    })
  }
  const input = (id) => document.getElementById(id)
  const submit = async () => {
    const form = document.querySelector('form.personal-result-form')
    await act(async () => {
      form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }))
    })
    await settle()
  }
  const toggle = () => document.querySelector('.track-card-toggle')
  const expandCard = async () => {
    const node = toggle()
    if (node && node.getAttribute('aria-expanded') === 'false') await click(node)
    await settle()
  }
  const chooseFile = async (inputFile = file) => {
    const node = document.querySelector('input[type="file"]')
    assert.ok(node, 'file input rendered')
    Object.defineProperty(node, 'files', { value: [inputFile], configurable: true })
    await act(async () => { node.dispatchEvent(new dom.window.Event('change', { bubbles: true })) })
    await settle()
  }
  const dropFile = async (target, inputFile = file) => {
    const event = new dom.window.Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'dataTransfer', { value: { files: [inputFile], types: ['Files'] } })
    await act(async () => { target.dispatchEvent(event) })
    await settle()
  }
  const pressEscape = async () => {
    await act(async () => {
      document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    await settle()
  }
  return {
    dom, api, root, text, button, click, setValue, input, submit, toggle, expandCard, chooseFile, dropFile, pressEscape,
    setList: (items) => { listItems = items },
    getListCalls: () => listCalls,
  }
}

// ---------- 数据层：409 错误映射与官方数据匹配 ----------

test('createResult 在 4xx/5xx/网络错误时附带 status 与 code，并按状态返回可靠文案', async (t) => {
  const previousFetch = globalThis.fetch
  t.after(() => { if (previousFetch === undefined) delete globalThis.fetch; else globalThis.fetch = previousFetch })
  const form = { ...results.emptyResultForm(), raceId: 'race', raceName: '赛事', eventDate: '2026-01-01' }
  const respond = async (status, body) => {
    globalThis.fetch = async () => ({ ok: status >= 200 && status < 300, status, json: async () => body })
    try {
      await results.createResult(form, true, 'trail')
      assert.fail('should reject')
    } catch (error) {
      return error
    }
    return null
  }

  const dup = await respond(409, { error: '该赛事已有成绩记录，请直接修正已有成绩' })
  assert.equal(dup.status, 409)
  assert.equal(dup.message, '该赛事已有成绩记录，请直接修正已有成绩')
  assert.equal(dup.uncertain, undefined)
  assert.equal(dup.code, undefined)

  const dupWithCode = await respond(409, { error: '该赛事已有成绩记录，请直接修正已有成绩', code: 'duplicate_result' })
  assert.equal(dupWithCode.status, 409)
  assert.equal(dupWithCode.code, 'duplicate_result')
  assert.equal(dupWithCode.uncertain, undefined)

  const dupNoBody = await respond(409, {})
  assert.equal(dupNoBody.status, 409)
  assert.equal(dupNoBody.message, '该赛事已有成绩记录，请直接修正已有成绩。')
  assert.equal(dupNoBody.uncertain, undefined)

  const badRequest = await respond(400, { error: '完赛时间格式不正确' })
  assert.equal(badRequest.status, 400)
  assert.equal(badRequest.message, '完赛时间格式不正确')
  assert.equal(badRequest.uncertain, undefined)

  const badRequestNoBody = await respond(422, {})
  assert.equal(badRequestNoBody.status, 422)
  assert.equal(badRequestNoBody.message, '保存成绩失败。')
  assert.equal(badRequestNoBody.uncertain, undefined)

  const serverError = await respond(500, { error: '服务器错误' })
  assert.equal(serverError.status, 500)
  assert.equal(serverError.uncertain, true)
  assert.match(serverError.message, /不确定/)

  globalThis.fetch = async () => { throw new Error('network down') }
  let networkError = null
  try { await results.createResult(form, true, 'trail') } catch (error) { networkError = error }
  assert.equal(networkError.uncertain, true)
  assert.equal(networkError.status, undefined)
})

test('officialStatsForGroup：查看态 requireGroup 仅在记录组别匹配赛事组别时返回，且支持 0/缺项', () => {
  const race = {
    distance: '50 km',
    elevation: '+2100 / -2000',
    groups: [
      { name: '30K', distance: '30', actualDistance: '31.5', elevation: '+1200 / -1180' },
      { name: '50K', distance: '50 km', elevation: '+2000 / -1900' },
      { name: 'fun', distance: '10' },
      { name: 'zero', distance: '0', elevation: '0 / 0' },
    ],
  }
  const view = (groupName) => official.officialStatsForGroup(race, groupName, { requireGroup: true })

  assert.deepEqual(view('30K'), { distanceKm: '31.5', elevationGainM: '1200', elevationLossM: '1180', groupName: '30K' })
  assert.deepEqual(view(' 30k '), { distanceKm: '31.5', elevationGainM: '1200', elevationLossM: '1180', groupName: '30K' })
  assert.deepEqual(view('50K'), { distanceKm: '50', elevationGainM: '2000', elevationLossM: '1900', groupName: '50K' })
  // 无组别或匹配不到时不回退赛事级
  for (const missing of ['', '   ', null, undefined, '99K']) {
    assert.deepEqual(view(missing), { distanceKm: '', elevationGainM: '', elevationLossM: '', groupName: '' }, String(missing))
  }
  // 组别缺少官方爬升时只隐藏爬升/下降，距离仍展示
  assert.deepEqual(view('fun'), { distanceKm: '10', elevationGainM: '', elevationLossM: '', groupName: 'fun' })
  // 数值 0 视为有效官方数据
  assert.deepEqual(view('zero'), { distanceKm: '0', elevationGainM: '0', elevationLossM: '0', groupName: 'zero' })
  // 赛事详情未加载/无 groups 时全部隐藏
  assert.deepEqual(official.officialStatsForGroup(null, '30K', { requireGroup: true }), { distanceKm: '', elevationGainM: '', elevationLossM: '', groupName: '' })
  assert.deepEqual(official.officialStatsForGroup({ distance: '50', elevation: '+1 / -1' }, '30K', { requireGroup: true }), { distanceKm: '', elevationGainM: '', elevationLossM: '', groupName: '' })

  // 编辑表单口径（requireGroup: false）保持原行为：无组别回退赛事级，组别不匹配则隐藏
  assert.deepEqual(official.officialStatsForGroup(race, ''), { distanceKm: '50', elevationGainM: '2100', elevationLossM: '2000', groupName: '' })
  assert.deepEqual(official.officialStatsForGroup(race, '99K'), { distanceKm: '', elevationGainM: '', elevationLossM: '', groupName: '' })
})

// ---------- 查看态：官方对比、日期与状态、移除编辑/删除 ----------

test('查看态官方对比：按记录组别匹配展示在指标单元格内，ITRA 无对比，缺组别/不匹配/详情未加载时隐藏', async (t) => {
  const liveRace = {
    name: '越野赛', type: 'trail', date: '2026-05-01',
    distance: '50 km', elevation: '+2100 / -2000',
    groups: [
      { name: '30K', distance: '30', actualDistance: '31.5', elevation: '+1200 / -1180' },
      { name: 'fun', distance: '10' },
      { name: 'zero', distance: '0', elevation: '0 / 0' },
    ],
  }
  const records = [
    { id: 'r1', raceId: 'race', raceName: '匹配30K', raceType: 'trail', status: 'finished', groupName: '30K', netDistanceKm: 32, elevationGainM: 1300, elevationLossM: 1100, itraScore: 600 },
    { id: 'r2', raceId: 'race', raceName: '组别不匹配', raceType: 'trail', status: 'finished', groupName: '99K', netDistanceKm: 20, elevationGainM: 900, elevationLossM: 800 },
    { id: 'r3', raceId: 'race', raceName: '无组别', raceType: 'trail', status: 'finished', groupName: '', netDistanceKm: 20, elevationGainM: 900, elevationLossM: 800 },
    { id: 'r4', raceId: 'race', raceName: '缺爬升', raceType: 'trail', status: 'finished', groupName: 'fun', netDistanceKm: 10, elevationGainM: 100, elevationLossM: 90 },
    { id: 'r5', raceId: 'race', raceName: '零值', raceType: 'trail', status: 'finished', groupName: 'zero', netDistanceKm: 0, elevationGainM: 0, elevationLossM: 0 },
  ]
  const t1 = await setup(t, { initial: records, liveRace })
  const card = (title) => [...document.querySelectorAll('.personal-result-card')].find((node) => node.querySelector('h3')?.textContent === title)
  const card1 = card('匹配30K')
  const distanceHint = card1.querySelector('#view-official-distance-r1')
  const gainHint = card1.querySelector('#view-official-gain-r1')
  const lossHint = card1.querySelector('#view-official-loss-r1')
  assert.ok(distanceHint && gainHint && lossHint)
  assert.equal(distanceHint.textContent, '官方（30K）：31.5 km')
  assert.equal(gainHint.textContent, '官方（30K）：1200 m')
  assert.equal(lossHint.textContent, '官方（30K）：1180 m')
  // 对比提示直接位于指标单元格内，不新增独立分组/网格行
  for (const hint of [distanceHint, gainHint, lossHint]) {
    assert.ok(hint.parentElement.classList.contains('personal-result-metric'))
    assert.equal(hint.parentElement.parentElement.classList.contains('personal-result-metrics'), true)
  }
  const itraMetric = [...card1.querySelectorAll('.personal-result-metric')].find((node) => node.textContent.includes('ITRA 表现分'))
  assert.ok(itraMetric)
  assert.equal(itraMetric.querySelector('.personal-result-official-hint'), null)

  for (const title of ['组别不匹配', '无组别']) {
    assert.equal(card(title).querySelectorAll('.personal-result-official-hint').length, 0, title)
  }
  const card4 = card('缺爬升')
  assert.equal(card4.querySelector('#view-official-distance-r4')?.textContent, '官方（fun）：10 km')
  assert.equal(card4.querySelector('#view-official-gain-r4'), null)
  assert.equal(card4.querySelector('#view-official-loss-r4'), null)
  const card5 = card('零值')
  assert.equal(card5.querySelector('#view-official-distance-r5')?.textContent, '官方（zero）：0 km')
  assert.equal(card5.querySelector('#view-official-gain-r5')?.textContent, '官方（zero）：0 m')
  assert.equal(card5.querySelector('#view-official-loss-r5')?.textContent, '官方（zero）：0 m')

  // 赛事详情未加载（或加载失败 liveRace=null）：即使组别名称一致也不显示
  const t2 = await setup(t, { initial: [records[0]], liveRace: null })
  assert.equal(document.querySelectorAll('.personal-result-official-hint').length, 0)
  void t1; void t2
})

test('查看卡片：日期标签与状态胶囊同一行相邻，不渲染编辑/删除按钮或操作分组', async (t) => {
  const records = [
    { id: 'd1', raceId: 'race', raceName: '有日期赛事', raceType: 'trail', status: 'finished', eventDate: '2026-03-01' },
    { id: 'd2', raceId: 'race', raceName: '无日期赛事', raceType: 'trail', status: 'dnf', eventDate: '' },
  ]
  await setup(t, { initial: records })
  const cards = [...document.querySelectorAll('.personal-result-card')]
  assert.equal(cards.length, 2)
  const card1 = cards.find((node) => node.querySelector('h3')?.textContent === '有日期赛事')
  const title1 = card1.querySelector('.personal-result-title')
  const meta1 = title1.querySelector('.personal-result-meta')
  assert.ok(meta1)
  assert.equal(meta1.children.length, 2)
  assert.ok(meta1.children[0].classList.contains('personal-result-date-tag'))
  assert.match(meta1.children[0].textContent, /2026-03-01/)
  assert.ok(meta1.children[1].classList.contains('pill'))
  assert.equal(meta1.children[1].textContent, '完赛')

  const card2 = cards.find((node) => node.querySelector('h3')?.textContent === '无日期赛事')
  const meta2 = card2.querySelector('.personal-result-meta')
  assert.equal(meta2.children.length, 1)
  assert.ok(meta2.children[0].classList.contains('pill'))
  assert.equal(meta2.children[0].textContent, 'DNF 未完赛')

  for (const node of cards) {
    assert.equal(node.querySelector('.personal-result-section-actions'), null)
    assert.equal(node.querySelector('[data-result-delete]'), null)
    const actionButtons = [...node.querySelectorAll('button')].filter((b) => /编辑|删除/.test(b.textContent || ''))
    assert.equal(actionButtons.length, 0)
    assert.equal(node.querySelector('.personal-result-item-actions'), null)
  }
  // 顶部入口仍为「修正成绩」
  const top = document.querySelector('[data-result-top-edit]')
  assert.ok(top)
  assert.match(top.textContent, /修正成绩/)
})

// ---------- 编辑表单：删除成绩图标与确认流程 ----------

test('删除图标仅在编辑已有成绩时出现，位于保存成绩右侧；新建表单和 GPX 自动创建草稿进入编辑态后才显示', async (t) => {
  const t1 = await setup(t, { initial: [] })
  await t1.click(t1.button('记录成绩'))
  await settle()
  assert.ok(document.querySelector('form.personal-result-form'))
  assert.equal(document.querySelector('[aria-label="删除成绩"]'), null)

  const created = { id: '9', raceId: 'race', raceName: '赛事', raceType: 'trail', eventDate: '2026-01-01', status: 'finished', updatedAt: 'v1', netDistanceKm: '', elevationGainM: '', elevationLossM: '' }
  const t2 = await setup(t, {
    initial: [],
    overrides: {
      create: async () => created,
      upload: async () => ({ result: { ...created, trackKey: 'new', trackName: 'run.gpx', updatedAt: 'v2' }, backfill: fullBackfill }),
    },
  })
  await t2.click(t2.button('记录成绩'))
  await settle()
  assert.equal(document.querySelector('[aria-label="删除成绩"]'), null)
  // GPX 自动创建草稿：卡片默认收起，需先展开选择/拖入文件
  assert.equal(t2.toggle().getAttribute('aria-expanded'), 'false')
  await t2.expandCard()
  await t2.chooseFile()
  const form = document.querySelector('form.personal-result-form')
  assert.equal(form.getAttribute('aria-label'), '编辑成绩')
  assert.ok(document.querySelector('.personal-result-card-editing form.personal-result-form'))
  const deleteBtn = document.querySelector('[aria-label="删除成绩"]')
  assert.ok(deleteBtn)
  assert.equal(deleteBtn.getAttribute('type'), 'button')
  assert.equal(deleteBtn.getAttribute('title'), '删除成绩')
  assert.equal(deleteBtn.hasAttribute('data-result-delete'), true)
  assert.match(deleteBtn.className, /personal-result-delete-icon/)
  const actions = deleteBtn.parentElement
  assert.ok(actions.classList.contains('personal-result-actions'))
  // 顺序：取消、保存成绩、删除图标（删除紧邻保存右侧）
  const buttons = [...actions.querySelectorAll('button')]
  assert.equal(buttons.length, 3)
  assert.equal(buttons[0].textContent, '取消')
  assert.match(buttons[1].textContent, /保存成绩/)
  assert.equal(buttons[2], deleteBtn)
  // 自动创建后卡片自动展开，显示地图与上传结果
  assert.equal(document.querySelector('.track-card-toggle').getAttribute('aria-expanded'), 'true')
  assert.match(document.querySelector('.track-card-file-state').textContent, /已上传：run\.gpx/)
})

test('删除成绩确认框：标题/描述/确认文案正确，取消、Esc、遮罩均不删除；轨迹删除使用独立文案', async (t) => {
  const t1 = await setup(t, { initial: [baseRecord] })
  await t1.click(t1.button('修正成绩'))
  await settle()
  const deleteBtn = document.querySelector('[aria-label="删除成绩"]')
  assert.ok(deleteBtn)
  assert.equal(deleteBtn.textContent, '')

  const openDialog = async () => {
    deleteBtn.focus()
    await t1.click(deleteBtn)
    await settle()
    return document.querySelector('.confirm-dialog')
  }
  // 取消
  let dialog = await openDialog()
  assert.ok(dialog)
  assert.equal(dialog.getAttribute('role'), 'alertdialog')
  assert.equal(document.getElementById('race-result-confirm-title').textContent, '删除成绩记录')
  assert.equal(document.getElementById('race-result-confirm-description').textContent, '确定删除「赛事」的这条成绩记录吗？删除后不可恢复。')
  const cancelBtn = [...dialog.querySelectorAll('button')].find((b) => b.textContent === '取消')
  const confirmBtn = [...dialog.querySelectorAll('button')].find((b) => b.textContent === '确认删除成绩')
  assert.ok(cancelBtn && confirmBtn)
  assert.equal(document.activeElement, cancelBtn)
  await t1.click(cancelBtn)
  await settle()
  assert.equal(document.querySelector('.confirm-dialog'), null)
  assert.equal(document.querySelector('form.personal-result-form').getAttribute('aria-label'), '编辑成绩')
  assert.equal(document.activeElement, deleteBtn)

  // Esc
  dialog = await openDialog()
  await t1.pressEscape()
  assert.equal(document.querySelector('.confirm-dialog'), null)
  assert.equal(document.querySelector('form.personal-result-form') !== null, true)
  assert.equal(document.activeElement, deleteBtn)

  // 遮罩点击
  dialog = await openDialog()
  const overlay = document.querySelector('.confirm-overlay')
  await act(async () => { overlay.dispatchEvent(new t1.dom.window.MouseEvent('mousedown', { bubbles: true, cancelable: true })) })
  await settle()
  assert.equal(document.querySelector('.confirm-dialog'), null)
  assert.equal(document.querySelector('form.personal-result-form') !== null, true)

  // 轨迹删除确认框文案独立（与删除成绩区分）
  await t1.expandCard()
  const deleteTrackBtn = document.querySelector('[aria-label="删除轨迹文件"]')
  assert.ok(deleteTrackBtn)
  await t1.click(deleteTrackBtn)
  await settle()
  assert.equal(document.getElementById('race-result-confirm-title').textContent, '删除 GPX 轨迹')
  assert.equal(document.getElementById('race-result-confirm-description').textContent, '确定删除这条成绩已上传的 GPX 轨迹吗？数值将保留。删除轨迹文件后不可恢复。')
  assert.ok(t1.button('确认删除轨迹', document.querySelector('.confirm-dialog')))
  await t1.click(t1.button('取消', document.querySelector('.confirm-dialog')))
  await settle()
  assert.equal(document.querySelector('.confirm-dialog'), null)
  void t
})

test('确认删除成绩：请求中禁用保存/取消/删除并防重复；失败提示错误并保留表单可重试；成功后关闭表单、刷新列表并归还焦点', async (t) => {
  const removeCalls = []
  let listItems = [baseRecord]
  let removeImpl = async (id) => { removeCalls.push(id); return {} }
  const t1 = await setup(t, {
    initial: [baseRecord],
    overrides: {
      list: async () => listItems,
      remove: async (id) => removeImpl(id),
    },
  })
  await t1.click(t1.button('修正成绩'))
  await settle()
  await t1.setValue(t1.input('result-bib'), 'A123')
  const deleteBtn = document.querySelector('[aria-label="删除成绩"]')
  assert.ok(deleteBtn)

  const gate = deferred()
  removeImpl = async (id) => { removeCalls.push(id); return gate.promise }
  deleteBtn.focus()
  await t1.click(deleteBtn)
  await settle()
  const confirmBtn = t1.button('确认删除成绩', document.querySelector('.confirm-dialog'))
  await t1.click(confirmBtn)
  await settle()
  assert.equal(removeCalls.length, 1)
  assert.equal(removeCalls[0], '1')
  assert.equal(document.querySelector('.confirm-dialog'), null)
  // 请求中：表单与操作按钮全部禁用，重复点击不产生第二个请求
  const form = document.querySelector('form.personal-result-form')
  assert.ok(form)
  const actions = [...form.querySelectorAll('.personal-result-actions button')]
  assert.equal(actions.length, 3)
  for (const node of actions) assert.equal(node.disabled, true)
  assert.equal(form.querySelector('fieldset').disabled, true)
  const disabledDelete = form.querySelector('[aria-label="删除成绩"]')
  await t1.click(disabledDelete)
  assert.equal(removeCalls.length, 1)

  // 删除失败：错误展示在表单内，保留输入且可重试
  await act(async () => { gate.reject(new Error('删除成绩失败，请稍后重试。')); await gate.promise.catch(() => {}) })
  await settle()
  const actionError = document.getElementById('result-action-error')
  assert.ok(actionError)
  assert.equal(actionError.getAttribute('role'), 'alert')
  assert.equal(actionError.textContent, '删除成绩失败，请稍后重试。')
  assert.ok(document.querySelector('form.personal-result-form'))
  assert.equal(t1.input('result-bib').value, 'A123')
  const retryDelete = document.querySelector('[aria-label="删除成绩"]')
  assert.equal(retryDelete.disabled, false)
  assert.equal(document.activeElement, retryDelete)

  // 重试成功：删除整条记录（含轨迹）、关闭编辑表单、刷新列表、焦点回到顶部主操作
  removeImpl = async (id) => { removeCalls.push(id); return {} }
  listItems = []
  await t1.click(retryDelete)
  await settle()
  assert.equal(document.getElementById('race-result-confirm-title').textContent, '删除成绩记录')
  await t1.click(t1.button('确认删除成绩', document.querySelector('.confirm-dialog')))
  await settle()
  assert.deepEqual(removeCalls, ['1', '1'])
  assert.equal(document.querySelector('form.personal-result-form'), null)
  assert.equal(document.querySelector('.personal-result-card-editing'), null)
  assert.equal(document.querySelectorAll('.personal-result-card').length, 0)
  assert.ok(t1.getListCalls() >= 2)
  const createAction = document.querySelector('[data-result-create-trigger]')
  assert.ok(createAction)
  assert.match(createAction.textContent, /记录成绩/)
  assert.equal(document.activeElement, createAction)
})

test('删除成功后若还有其他成绩，焦点回到顶部「修正成绩」按钮', async (t) => {
  const second = { ...baseRecord, id: '2', raceName: '第二赛事', eventDate: '2026-02-02' }
  let listItems = [baseRecord, second]
  const t1 = await setup(t, {
    initial: [baseRecord, second],
    overrides: {
      list: async () => listItems,
      remove: async () => { listItems = [second]; return {} },
    },
  })
  await t1.click(t1.button('修正成绩'))
  await settle()
  await t1.click(document.querySelector('[aria-label="删除成绩"]'))
  await settle()
  await t1.click(t1.button('确认删除成绩', document.querySelector('.confirm-dialog')))
  await settle()
  assert.equal(document.querySelector('form.personal-result-form'), null)
  assert.equal(document.querySelectorAll('.personal-result-card').length, 1)
  assert.match(document.querySelector('.personal-result-card h3').textContent, /第二赛事/)
  const top = document.querySelector('[data-result-top-edit]')
  assert.ok(top)
  assert.equal(document.activeElement, top)
})

// ---------- 409 重复成绩与上传自动展开 ----------

test('新建成绩保存返回 409：错误显示在表单错误位置、保留已填内容、不出现重复卡片且不误判为不确定', async (t) => {
  let listItems = []
  let creates = 0
  const existing = { ...baseRecord, id: '7', raceName: '已有记录赛事', trackKey: '', trackName: '' }
  const t1 = await setup(t, {
    initial: [],
    overrides: {
      list: async () => listItems,
      create: async () => {
        creates += 1
        listItems = [existing]
        throw Object.assign(new Error('该赛事已有成绩记录，请直接修正已有成绩'), { status: 409 })
      },
    },
  })
  await t1.click(t1.button('记录成绩'))
  await settle()
  await t1.setValue(t1.input('result-bib'), 'A123')
  await t1.submit()
  assert.equal(creates, 1)
  const form = document.querySelector('form.personal-result-form')
  assert.ok(form)
  assert.equal(form.getAttribute('aria-label'), '记录成绩')
  assert.equal(t1.input('result-bib').value, 'A123')
  const errorNode = document.getElementById('result-form-error')
  assert.ok(errorNode)
  assert.equal(errorNode.textContent, '该赛事已有成绩记录，请直接修正已有成绩')
  assert.equal(errorNode.getAttribute('role'), 'alert')
  // 不误判为不确定
  assert.doesNotMatch(t1.text(), /不确定|刷新成绩列表确认/)
  assert.equal(document.querySelector('[data-result-create-trigger]'), null)
  const top = document.querySelector('[data-result-top-edit]')
  assert.ok(top)
  assert.match(top.textContent, /修正成绩/)
  // 列表刷新后仅展示已有的一条成绩，没有重复卡片
  assert.equal(document.querySelectorAll('.personal-result-card').length, 1)
  assert.equal(document.querySelectorAll('.personal-result-card-editing').length, 0)
  assert.match(document.querySelector('.personal-result-card h3').textContent, /已有记录赛事/)
  // 表单未锁定，可继续编辑/取消
  const submitBtn = form.querySelector('button[type="submit"]')
  assert.equal(submitBtn.disabled, false)
})

test('新建表单 GPX 自动创建命中 409：不创建第二条记录、不向已有成绩上传轨迹、保留表单并提示，刷新后可从「修正成绩」进入', async (t) => {
  let listItems = []
  let creates = 0
  let uploads = 0
  const existing = { ...baseRecord, id: '8', raceName: '已有记录赛事', trackKey: '', trackName: '' }
  const t1 = await setup(t, {
    initial: [],
    overrides: {
      list: async () => listItems,
      create: async () => {
        creates += 1
        listItems = [existing]
        throw Object.assign(new Error('该赛事已有成绩记录，请直接修正已有成绩'), { status: 409 })
      },
      upload: async () => { uploads += 1; return { result: existing, backfill: fullBackfill } },
    },
  })
  await t1.click(t1.button('记录成绩'))
  await settle()
  await t1.setValue(t1.input('result-bib'), 'B456')
  await t1.expandCard()
  assert.equal(t1.toggle().getAttribute('aria-expanded'), 'true')
  await t1.chooseFile()
  assert.equal(creates, 1)
  assert.equal(uploads, 0)
  const form = document.querySelector('form.personal-result-form')
  assert.ok(form)
  assert.equal(form.getAttribute('aria-label'), '记录成绩')
  assert.equal(t1.input('result-bib').value, 'B456')
  assert.equal(document.getElementById('result-form-error').textContent, '该赛事已有成绩记录，请直接修正已有成绩')
  assert.doesNotMatch(t1.text(), /正在上传轨迹|不确定|已创建，但轨迹未上传/)
  assert.equal(document.querySelectorAll('.personal-result-card').length, 1)
  assert.equal(document.querySelectorAll('.personal-result-card-editing').length, 0)
  assert.match(document.querySelector('.personal-result-card h3').textContent, /已有记录赛事/)
  assert.ok(document.querySelector('[data-result-top-edit]'))
  // 已有记录没有被当成本次草稿：没有自动上传，也不会直接进入其编辑态
  assert.equal(uploads, 0)
  // 用户可手动点“修正成绩”进入已有记录的编辑态
  await t1.click(document.querySelector('[data-result-top-edit]'))
  await settle()
  assert.equal(document.querySelector('form.personal-result-form').getAttribute('aria-label'), '编辑成绩')
  assert.equal(uploads, 0)
})

test('新建表单 GPX 自动创建前复用保存校验：非法名次/来源链接不静默丢字段且不创建记录', async (t) => {
  let creates = 0
  let uploads = 0
  const createCalls = []
  const t1 = await setup(t, {
    initial: [],
    overrides: {
      create: async (...args) => { creates += 1; createCalls.push(args); return { ...baseRecord, id: '9' } },
      upload: async () => { uploads += 1; return { result: { ...baseRecord, id: '9', trackKey: 'new', trackName: 'run.gpx' }, backfill: fullBackfill } },
    },
  })
  await t1.click(t1.button('记录成绩'))
  await settle()
  await t1.expandCard()

  // 1) 非法名次：与保存成绩一致给出字段错误，不创建记录
  await t1.setValue(t1.input('result-rankOverall'), '0')
  await t1.chooseFile()
  assert.equal(creates, 0)
  assert.equal(uploads, 0)
  assert.ok(document.querySelector('form.personal-result-form'), '表单保持打开')
  assert.equal(t1.input('result-rankOverall').value, '0', '非法输入保留给用户修改')
  assert.match(document.getElementById('result-rank-error').textContent, /总名次请输入正整数/)

  // 2) 非法来源链接：阻止自动创建
  await t1.setValue(t1.input('result-rankOverall'), '3')
  await t1.setValue(t1.input('result-source-url'), 'ftp://example.com/result')
  await t1.chooseFile()
  assert.equal(creates, 0)
  assert.ok(document.getElementById('result-source-url-error'), '来源链接错误展示在字段旁')
  assert.equal(t1.input('result-source-url').value, 'ftp://example.com/result')

  // 3) 修正后校验通过才创建并上传，字段完整进入 payload
  await t1.setValue(t1.input('result-source-url'), 'https://example.com/result')
  await t1.chooseFile()
  assert.equal(creates, 1)
  assert.equal(uploads, 1)
  const payload = createCalls[0][3]
  assert.equal(payload.rankOverall, 3)
  assert.equal(payload.sourceUrl, 'https://example.com/result')
  // 自动创建复用同一保存校验（含未完成时间），成功后同步 savedForm 并清空脏标记
  const detailSource = readFileSync(new URL('../src/pages/MyRaceDetail.jsx', import.meta.url), 'utf8')
  assert.match(detailSource, /if \(!activeId\.current && !validateFormBeforeSave\(\)\) return/)
  assert.match(detailSource, /if \(incompleteTimes\.gunTime \|\| incompleteTimes\.netTime\) \{/)
  assert.match(detailSource, /dirty\.current = new Set\(\)\n\s*setForm\(savedForm\)/)
})

test('编辑态卡片默认收起，拖入 GPX 仍触发上传并在成功后自动展开显示地图与文件名', async (t) => {
  const noTrack = { ...baseRecord, trackKey: '', trackName: '' }
  let uploadArgs = null
  const uploaded = { ...noTrack, trackKey: 'new', trackName: 'run.gpx', updatedAt: 'v2', netDistanceKm: 11 }
  const t1 = await setup(t, {
    initial: [noTrack],
    overrides: {
      upload: async (id, selected) => { uploadArgs = { id, selected }; return { result: uploaded, backfill: fullBackfill } },
    },
  })
  await t1.click(t1.button('修正成绩'))
  await settle()
  assert.ok(document.querySelector('form.personal-result-form[aria-label="编辑成绩"]'))
  assert.equal(t1.toggle().getAttribute('aria-expanded'), 'false')
  assert.equal(document.querySelector('.track-card-collapsible').hidden, true)
  assert.equal(document.querySelector('[data-track-map]'), null)
  const cardRoot = document.querySelector('.personal-result-track-status')
  assert.ok(cardRoot)
  await t1.dropFile(cardRoot)
  assert.deepEqual(uploadArgs, { id: '1', selected: file })
  assert.equal(t1.toggle().getAttribute('aria-expanded'), 'true')
  assert.equal(document.querySelector('.track-card-collapsible').hidden, false)
  assert.ok(document.querySelector('[data-track-map]'))
  assert.match(document.querySelector('.track-card-file-state').textContent, /已上传：run\.gpx/)
  assert.equal(t1.input('result-net-distance').value, '11')
})
