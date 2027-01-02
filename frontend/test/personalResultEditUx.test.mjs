// 个人成绩编辑卡片：吸底操作栏、卡片头、错误汇总、字段级校验与 GPX 拖放区回归测试。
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

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const source = readFileSync(new URL('../src/pages/MyRaceDetail.jsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
const theme = readFileSync(new URL('../src/theme.css', import.meta.url), 'utf8')
const pickerSource = readFileSync(new URL('../src/components/ResultTimePicker.jsx', import.meta.url), 'utf8')
const resultsSection = source.slice(source.indexOf('function RaceResults'), source.indexOf('function RacePhotos'))
const formSection = source.slice(source.indexOf('function ResultForm'), source.indexOf('function RaceResults'))
const code = transformSync(source.slice(source.indexOf('function OfficialHint'), source.indexOf('function RacePhotos')), { loader: 'jsx' }).code
const pickerCode = transformSync(
  pickerSource.replace(/^import .*$/gm, '').replace('export default function ResultTimePicker', 'function ResultTimePicker'),
  { loader: 'jsx' },
).code
let React = null
let act = null
let createRoot = null

async function loadReact() {
  if (!React) {
    React = await import('react')
    act = React.act
    createRoot = (await import('react-dom/client')).createRoot
  }
  return { React, act, createRoot }
}

const base = {
  id: '1', raceId: 'race', raceName: '赛事', raceType: 'trail', eventDate: '2026-01-01',
  status: 'finished', updatedAt: 'v1', notes: '', gunTime: '', netTime: '',
  netDistanceKm: 5, elevationGainM: 200, elevationLossM: 180, itraScore: '', trackKey: '', trackName: '',
}

async function setup(t, initial = [base]) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  window.confirm = () => true
  await loadReact()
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
    logged: true,
    creates: [],
    updates: [],
    list: async () => initial,
    create: async (...args) => { api.creates.push(args); return { ...base, trackKey: '', trackName: '' } },
    upload: async () => ({ result: { ...base, trackName: 'run.gpx', trackKey: 'new', updatedAt: 'v2' }, backfill: { status: 'none', fields: {}, warnings: [] } }),
    update: async (...args) => { api.updates.push(args); return {} },
    remove: async () => ({}),
    removeTrack: async () => ({ result: { ...base, trackKey: '', trackName: '', updatedAt: 'v2' } }),
    fetchSplits: async () => null,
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
  const LinkStub = ({ to, children, ...rest }) => React.createElement('a', { href: to, ...rest }, children)
  const vals = [
    React, LinkStub, React.useEffect, React.useId, React.useRef, React.useState, () => ({ openLogin() {}, isLoggedIn: api.logged, session: { loading: false } }),
    (...args) => api.create(...args), (...args) => api.remove(...args), (...args) => api.removeTrack(...args),
    results.emptyResultForm, (...args) => api.fetchSplits(...args), (...args) => api.list(...args), results.resultStatusMeta, results.resultFormFromRecord,
    results.trackFileUrl, (...args) => api.update(...args), (...args) => api.upload(...args), results.TRACK_ACCEPT,
    results.TRACK_CONTENT_TYPES, () => '', presentation.hasResultValue, presentation.rankMetrics, presentation.ROAD_RANK_GROUPS,
    presentation.TRAIL_RANK_GROUPS, presentation.validateRankFields, () => ({}),
    draft.TRACK_FIELDS, draft.backfillMessage, draft.creationPayload, draft.dirtyPayload, draft.mergeConflict,
    () => null, ResultTimePicker, () => null, () => null, () => null, ConfirmDialog,
    () => null, resultSource.validateSourceUrl, resultSource.resultSourceMeta, resultSource.normalizeSourceUrl, () => null, () => null,
    ...Array(13).fill(Icon),
    Icon, async () => ({ totals: { results: 0, finished: 0 }, groups: [] }),
    results.formatSummaryTime, results.recommendStandardGroup, results.resultSourceLabel, results.standardGroupLabel, results.STANDARD_GROUPS,
    async () => ({ items: [] }), gear.gearItemsFrom, gear.gearNameForRecord, gear.gearSelectValue, gear.gearSelectOptions,
  ]
  const RaceResults = new Function(...names, `${code}; return RaceResults`)(...vals)
  const root = createRoot(document.getElementById('root'))
  await act(async () => {
    root.render(React.createElement(RaceResults, {
      item: { raceId: 'race', name: '赛事', date: '2026-01-01', type: 'trail' },
      liveRace: null,
      groups: [],
    }))
  })
  await act(async () => { await Promise.resolve() })
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })
  const button = (text) => [...document.querySelectorAll('button')].find((node) => node.textContent.includes(text))
  const click = async (node) => act(async () => { node.click() })
  const flush = async () => { await act(async () => { await Promise.resolve() }) }
  return { api, dom, root, button, click, flush }
}

function setInputValue(input, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  setter.call(input, value)
  input.dispatchEvent(new window.Event('input', { bubbles: true }))
}

async function submitForm() {
  const form = document.querySelector('form.personal-result-form')
  await act(async () => {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
  })
}

test('吸底操作栏结构：fieldset 为纵向 flex，操作栏为 fieldset 最后一个直接子元素，备注界面已移除', () => {
  assert.match(formSection, /<fieldset disabled=\{saving\} className="personal-result-edit-fields">/)
  assert.doesNotMatch(formSection, /result-notes|personal-result-notes|备注/)
  assert.match(formSection, /\{formError && !hasFieldTimeError && <p id="result-form-error" tabIndex=\{-1\} className="field-error" role="alert">\{formError\}<\/p>\}/)
  assert.match(formSection, /<div className="personal-result-actions">\s*<button type="button" className="btn" onClick=\{onCancel\} disabled=\{saving\}>取消<\/button>\s*<button type="submit" className="btn primary" disabled=\{saving\}>[\s\S]*?<\/div>\s*<\/fieldset>/)
  assert.match(css, /\.personal-result-edit-fields \{[^}]*display: flex; flex-direction: column; gap: var\(--space-5\)/)
  assert.match(css, /\.personal-result-form \.personal-result-actions \{\s*position: sticky; bottom: 0; z-index: var\(--z-sticky\);/)
  assert.match(css, /padding-bottom: calc\(var\(--space-3\) \+ env\(safe-area-inset-bottom, 0px\)\)/)
  assert.match(css, /background: var\(--surface\)/)
  assert.match(css, /@media \(max-width: 680px\) \{\s*html \{ scroll-padding-bottom: 104px \}/)
  assert.doesNotMatch(css, /flex-direction: row-reverse; flex-wrap: nowrap/)
  assert.match(css, /flex-wrap: nowrap; padding-inline: var\(--space-3\)/)
  assert.match(css, /\.personal-result-form \.personal-result-actions \.btn \{\s*flex: 1 1 0; min-width: 0; min-height: 44px;/)
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*\.personal-result-form \.personal-result-actions, \.personal-result-form \.track-card-upload-trigger,/)
})

test('表单头：移除编辑/新建标题与胶囊，仅保留赛事信息；表单容器可聚焦且有可访问名称', () => {
  assert.doesNotMatch(formSection, /personal-result-form-title|personal-result-form-pill|personal-result-form-head-row|personal-result-form-head-icon/)
  assert.doesNotMatch(formSection, /\{editing \? '编辑成绩' : '记录成绩'\}<\/h3>/)
  assert.match(formSection, /<div className="personal-result-form-head">\s*<p className="personal-result-form-meta">\{metaParts\.join\(' · '\)\}<\/p>\s*<\/div>/)
  assert.match(formSection, /\{metaParts\.length > 0 && \(/)
  assert.match(formSection, /<form\s+ref=\{headRef\}\s+tabIndex=\{-1\}\s+role="form"\s+aria-label=\{editing \? '编辑成绩' : '记录成绩'\}/)
  assert.match(formSection, /function ResultForm\(\{[\s\S]*?editing = false/)
  assert.match(resultsSection, /editing: Boolean\(editingId\)/)
  assert.doesNotMatch(css, /\.personal-result-form-title|\.personal-result-form-head-row|\.personal-result-form-head-icon|\.personal-result-form-pill/)
  assert.match(css, /\.personal-result-form:focus-visible \{ outline: 2px solid var\(--focus-color\)/)
  assert.match(css, /\.personal-result-form-head \{ display: flex; align-items: center; min-width: 0 \}/)
})

test('表单焦点：编辑与新建聚焦表单容器且不聚焦输入框，取消后焦点归还触发按钮', async (t) => {
  const ui = await setup(t)
  const editTrigger = document.querySelector('[data-result-top-edit]')
  assert.ok(editTrigger)
  editTrigger.focus()
  await ui.click(editTrigger)
  const form = document.querySelector('form.personal-result-form')
  assert.ok(form)
  assert.equal(form.getAttribute('tabindex'), '-1')
  assert.equal(form.getAttribute('role'), 'form')
  assert.equal(form.getAttribute('aria-label'), '编辑成绩')
  assert.equal(document.activeElement, form)
  assert.notEqual(document.activeElement.tagName, 'INPUT')
  assert.equal(document.querySelector('h3.personal-result-form-title'), null)
  assert.equal(document.querySelector('.personal-result-form-pill'), null)
  assert.doesNotMatch(document.querySelector('.personal-result-form-head').textContent, /编辑中|编辑成绩/)
  assert.match(document.querySelector('.personal-result-form-meta').textContent, /赛事 · 2026-01-01/)
  await ui.click(ui.button('取消'))
  await ui.flush()
  assert.equal(document.querySelector('form.personal-result-form'), null)
  assert.equal(document.activeElement, document.querySelector('[data-result-top-edit]'))
})

test('新建表单：无标题与胶囊，初始焦点落在表单容器且不聚焦输入框，取消后聚焦顶部记录成绩按钮', async (t) => {
  const ui = await setup(t, [])
  const createTrigger = document.querySelector('[data-result-create-trigger]')
  assert.ok(createTrigger)
  createTrigger.focus()
  await ui.click(createTrigger)
  const form = document.querySelector('form.personal-result-form')
  assert.ok(form)
  assert.equal(form.getAttribute('aria-label'), '记录成绩')
  assert.equal(form.getAttribute('tabindex'), '-1')
  assert.equal(document.activeElement, form)
  assert.notEqual(document.activeElement.tagName, 'INPUT')
  assert.equal(document.querySelector('h3.personal-result-form-title'), null)
  assert.equal(document.querySelector('.personal-result-form-pill'), null)
  assert.doesNotMatch(document.querySelector('.personal-result-form-head').textContent, /新建|记录成绩/)
  assert.match(document.querySelector('.personal-result-form-meta').textContent, /赛事 · 2026-01-01/)
  await ui.click(ui.button('取消'))
  await ui.flush()
  assert.equal(document.activeElement, document.querySelector('[data-result-create-trigger]'))
})

test('时间非法提交：错误汇总可聚焦并可跳转到对应时间字段，单格时间输入标记 aria-invalid', async (t) => {
  const ui = await setup(t)
  await ui.click(document.querySelector('[data-result-top-edit]'))
  const gunInput = document.getElementById('result-gun-time')
  assert.ok(gunInput)
  assert.equal(document.getElementById('result-gun-time-minutes'), null)
  await act(async () => { setInputValue(gunInput, '3:75:12') })
  assert.equal(gunInput.getAttribute('aria-invalid'), 'true')
  assert.equal(document.getElementById('result-gun-time-error').textContent, '分钟需为 00–59。')
  await submitForm()
  const summary = document.querySelector('.personal-result-error-summary')
  assert.ok(summary)
  assert.equal(summary.getAttribute('role'), 'group')
  assert.equal(summary.getAttribute('aria-labelledby'), 'result-error-summary-title')
  assert.equal(summary.getAttribute('tabindex'), '-1')
  assert.equal(document.activeElement, summary)
  const link = summary.querySelector('a')
  assert.equal(link.getAttribute('href'), '#result-gun-time')
  assert.match(link.textContent, /枪声成绩/)
  assert.equal(gunInput.getAttribute('aria-invalid'), 'true')
  assert.equal(gunInput.getAttribute('aria-describedby'), 'result-gun-time-error')
  assert.equal(document.getElementById('result-gun-time-error').textContent, '分钟需为 00–59。')
  assert.equal(document.getElementById('result-gun-time-error').getAttribute('role'), 'alert')
  assert.equal(document.getElementById('result-form-error'), null)
  assert.equal(document.getElementById('result-net-time').getAttribute('aria-invalid'), null)
  assert.equal(document.getElementById('result-net-time').getAttribute('aria-describedby'), null)
  assert.equal(document.getElementById('result-net-time-reading'), null)
  await ui.click(link)
  assert.equal(document.activeElement, gunInput)
})

test('ITRA 与名次校验：错误汇总、aria-invalid/aria-describedby 与提交后焦点', async (t) => {
  const ui = await setup(t)
  await ui.click(document.querySelector('[data-result-top-edit]'))
  await act(async () => { setInputValue(document.getElementById('result-itra-score'), '1.5') })
  await submitForm()
  let summary = document.querySelector('.personal-result-error-summary')
  assert.equal(document.activeElement, summary)
  assert.equal(summary.querySelector('a').getAttribute('href'), '#result-itra-score')
  assert.equal(document.getElementById('result-itra-score').getAttribute('aria-invalid'), 'true')
  assert.equal(document.getElementById('result-itra-score').getAttribute('aria-describedby'), 'result-form-error')
  assert.equal(document.getElementById('result-form-error').textContent, 'ITRA 表现分应为非负整数。')

  await act(async () => { setInputValue(document.getElementById('result-itra-score'), '88') })
  await act(async () => { setInputValue(document.getElementById('result-rankOverall'), '0') })
  await submitForm()
  summary = document.querySelector('.personal-result-error-summary')
  assert.equal(document.activeElement, summary)
  assert.equal(summary.querySelector('a').getAttribute('href'), '#result-rank-first')
  assert.equal(document.getElementById('result-rank-error').textContent, '总名次请输入正整数。')
  assert.equal(document.getElementById('result-rank-error').getAttribute('id'), 'result-rank-error')
  assert.equal(document.getElementById('result-rank-error').getAttribute('role'), 'alert')
  assert.equal(document.getElementById('result-rankOverall').getAttribute('aria-invalid'), 'true')
  assert.equal(document.getElementById('result-rankOverall').getAttribute('aria-describedby'), 'result-rank-error')
  for (const id of ['result-rankGender', 'result-rankGroup']) {
    assert.equal(document.getElementById(id).getAttribute('aria-invalid'), null)
    assert.equal(document.getElementById(id).getAttribute('aria-describedby'), null)
  }
  await ui.click(summary.querySelector('a'))
  assert.equal(document.activeElement, document.getElementById('result-rankOverall'))
})

test('名次非首项出错：仅真正出错字段 invalid，汇总定位到对应字段', async (t) => {
  const ui = await setup(t)
  await ui.click(document.querySelector('[data-result-top-edit]'))
  await act(async () => { setInputValue(document.getElementById('result-itra-score'), '88') })
  await act(async () => { setInputValue(document.getElementById('result-rankOverall'), '5') })
  await act(async () => { setInputValue(document.getElementById('result-rankGender'), '0') })
  await act(async () => { setInputValue(document.getElementById('result-rankGroup'), '-1') })
  await submitForm()
  const summary = document.querySelector('.personal-result-error-summary')
  assert.equal(document.activeElement, summary)
  assert.equal(summary.querySelector('a').getAttribute('href'), '#result-rank-second')
  assert.equal(document.getElementById('result-rank-error').textContent, '性别名次请输入正整数。')
  assert.equal(document.getElementById('result-rankGender').getAttribute('aria-invalid'), 'true')
  assert.equal(document.getElementById('result-rankGender').getAttribute('aria-describedby'), 'result-rank-error')
  for (const id of ['result-rankOverall', 'result-rankGroup']) {
    assert.equal(document.getElementById(id).getAttribute('aria-invalid'), null)
    assert.equal(document.getElementById(id).getAttribute('aria-describedby'), null)
  }
  await ui.click(summary.querySelector('a'))
  assert.equal(document.activeElement, document.getElementById('result-rankGender'))
})

test('validateRankFields 返回具体出错字段、标签与提示（含道路名次超总人数）', () => {
  assert.deepEqual(
    presentation.validateRankFields({ rankOverall: '', rankGender: '0', rankGroup: '' }, true),
    { field: 'rankGender', label: '性别名次', message: '性别名次请输入正整数。' },
  )
  assert.equal(
    presentation.validateRanks({ rankOverall: '', rankGender: '0', rankGroup: '' }, true),
    '性别名次请输入正整数。',
  )
  assert.deepEqual(
    presentation.validateRankFields({ rankOverallGun: '10', totalOverall: '5' }, false),
    { field: 'rankOverallGun', label: '总枪声名次', message: '总枪声名次不能超过对应总人数。' },
  )
  assert.deepEqual(
    presentation.validateRankFields({ rankOverallGun: '10', rankOverallNet: '0', totalOverall: '5' }, false),
    { field: 'rankOverallNet', label: '总名次（净计时）', message: '总名次（净计时）请输入正整数。' },
  )
  assert.equal(presentation.validateRankFields({ rankOverallGun: '3', totalOverall: '5' }, false), null)
})

test('净成绩非法：单格输入指向净成绩专属错误 id，枪声字段不受影响', async (t) => {
  const ui = await setup(t)
  await ui.click(document.querySelector('[data-result-top-edit]'))
  await act(async () => { setInputValue(document.getElementById('result-net-time'), '3:45:75') })
  await submitForm()
  const summary = document.querySelector('.personal-result-error-summary')
  assert.equal(document.activeElement, summary)
  assert.equal(summary.querySelector('a').getAttribute('href'), '#result-net-time')
  assert.match(summary.querySelector('a').textContent, /净成绩/)
  const netInput = document.getElementById('result-net-time')
  assert.equal(netInput.getAttribute('aria-invalid'), 'true')
  assert.equal(netInput.getAttribute('aria-describedby'), 'result-net-time-error')
  assert.equal(document.getElementById('result-net-time-error').textContent, '秒需为 00–59。')
  assert.equal(document.getElementById('result-net-time-error').getAttribute('role'), 'alert')
  const gunInput = document.getElementById('result-gun-time')
  assert.equal(gunInput.getAttribute('aria-invalid'), null)
  assert.equal(gunInput.getAttribute('aria-describedby'), null)
  assert.equal(document.getElementById('result-gun-time-reading'), null)
  assert.equal(document.getElementById('result-gun-time-error'), null)
})

test('时间错误在用户编辑对应字段后清除', async (t) => {
  const ui = await setup(t)
  await ui.click(document.querySelector('[data-result-top-edit]'))
  await act(async () => { setInputValue(document.getElementById('result-gun-time'), '3:75:00') })
  await submitForm()
  assert.ok(document.querySelector('.personal-result-error-summary'))
  await act(async () => { setInputValue(document.getElementById('result-gun-time'), '3:46:00') })
  assert.equal(document.querySelector('.personal-result-error-summary'), null)
  const gunInput = document.getElementById('result-gun-time')
  assert.equal(gunInput.getAttribute('aria-invalid'), null)
  assert.equal(gunInput.value, '3:46:00')
  assert.equal(document.getElementById('result-gun-time-reading').textContent, '3 小时 46 分 0 秒')
})

test('单格输入逐键键入 34512：自动补冒号、实时中文读数，失焦后保持规范值', async (t) => {
  const ui = await setup(t)
  await ui.click(document.querySelector('[data-result-top-edit]'))
  const gunInput = document.getElementById('result-gun-time')
  assert.equal(gunInput.getAttribute('type'), 'text')
  assert.equal(gunInput.getAttribute('inputmode'), 'numeric')
  assert.equal(gunInput.getAttribute('autocomplete'), 'off')
  assert.equal(gunInput.getAttribute('placeholder'), null)
  assert.equal(gunInput.getAttribute('aria-describedby'), null)
  assert.equal(document.getElementById('result-gun-time-reading'), null)
  assert.match(document.querySelector('label[for="result-gun-time"]').textContent, /枪声成绩/)
  const displayed = []
  for (const ch of '34512') {
    await act(async () => { setInputValue(gunInput, gunInput.value + ch) })
    displayed.push(gunInput.value)
  }
  assert.deepEqual(displayed, ['3', '34', '3:45', '34:51', '3:45:12'])
  assert.equal(document.getElementById('result-gun-time-reading').textContent, '3 小时 45 分 12 秒')
  assert.equal(gunInput.getAttribute('aria-invalid'), null)
  await act(async () => { gunInput.focus(); gunInput.blur() })
  assert.equal(gunInput.value, '3:45:12')
  // 失焦后逐位退格按字段保留：3:45:12 → 3:45:1，而不是重排成 34:51。
  await act(async () => { setInputValue(gunInput, '3:45:1') })
  assert.equal(gunInput.value, '3:45:1')
  assert.equal(document.getElementById('result-gun-time-reading').textContent, '3 小时 45 分 1 秒')
})

test('未完成时间（3:45:）失焦后给出完整提示并阻断提交，补全后可提交', async (t) => {
  const ui = await setup(t)
  await ui.click(document.querySelector('[data-result-top-edit]'))
  const gunInput = document.getElementById('result-gun-time')
  await act(async () => { setInputValue(gunInput, '3:45:') })
  assert.equal(gunInput.getAttribute('aria-invalid'), 'true')
  await act(async () => { gunInput.focus(); gunInput.blur() })
  assert.equal(document.getElementById('result-gun-time-error').textContent, '请填写完整的时间，例如 3:45:12。')
  await submitForm()
  const summary = document.querySelector('.personal-result-error-summary')
  assert.ok(summary)
  assert.equal(summary.querySelector('a').getAttribute('href'), '#result-gun-time')
  assert.equal(ui.api.updates.length, 0)
  await act(async () => { setInputValue(gunInput, '3:45:12') })
  assert.equal(gunInput.getAttribute('aria-invalid'), null)
  assert.equal(document.querySelector('.personal-result-error-summary'), null)
  await submitForm()
  assert.equal(ui.api.updates.length, 1)
})

test('与枪声成绩相同：勾选后净成绩只读并跟随枪声，提交时净成绩等于枪声成绩', async (t) => {
  const ui = await setup(t)
  await ui.click(document.querySelector('[data-result-top-edit]'))
  const gunInput = document.getElementById('result-gun-time')
  const netInput = document.getElementById('result-net-time')
  const same = document.getElementById('result-net-same-as-gun')
  assert.ok(same)
  assert.equal(same.getAttribute('type'), 'checkbox')
  assert.equal(same.getAttribute('aria-label'), '净成绩与枪声成绩相同')
  assert.equal(document.querySelector('label[for="result-net-same-as-gun"]').textContent, '与枪声成绩相同')
  assert.equal(netInput.readOnly, false)

  await act(async () => { setInputValue(gunInput, '3:45:12') })
  await ui.click(same)
  assert.equal(same.checked, true)
  assert.equal(netInput.readOnly, true)
  assert.equal(netInput.value, '3:45:12')
  assert.equal(document.querySelector('.result-time-field[data-readonly="true"]').contains(netInput), true)

  await act(async () => { setInputValue(gunInput, '3:46:00') })
  assert.equal(netInput.value, '3:46:00')
  assert.equal(document.getElementById('result-net-time-reading').textContent, '3 小时 46 分 0 秒')

  await submitForm()
  assert.equal(ui.api.updates.length, 1)
  const [, submittedForm, , , payload] = ui.api.updates[0]
  assert.equal(submittedForm.gunTime, '3:46:00')
  assert.equal(submittedForm.netTime, '3:46:00')
  assert.equal(payload.gunTime, '3:46:00')
  assert.equal(payload.netTime, '3:46:00')
})

test('与枪声成绩相同：枪声为空时勾选不报错；取消勾选保留已同步值可继续编辑', async (t) => {
  const ui = await setup(t)
  await ui.click(document.querySelector('[data-result-top-edit]'))
  const gunInput = document.getElementById('result-gun-time')
  const netInput = document.getElementById('result-net-time')
  const same = document.getElementById('result-net-same-as-gun')

  await ui.click(same)
  assert.equal(same.checked, true)
  assert.equal(netInput.readOnly, true)
  assert.equal(netInput.value, '')
  assert.equal(document.querySelector('.personal-result-error-summary'), null)
  assert.equal(gunInput.getAttribute('aria-invalid'), null)
  assert.equal(netInput.getAttribute('aria-invalid'), null)

  await act(async () => { setInputValue(gunInput, '45:12') })
  assert.equal(gunInput.value, '45:12')
  assert.equal(netInput.value, '0:45:12')
  await act(async () => { gunInput.focus(); gunInput.blur() })
  assert.equal(gunInput.value, '0:45:12')
  assert.equal(netInput.value, '0:45:12')

  await ui.click(same)
  assert.equal(same.checked, false)
  assert.equal(netInput.readOnly, false)
  assert.equal(netInput.value, '0:45:12')
  await act(async () => { setInputValue(netInput, '0:45:30') })
  assert.equal(netInput.value, '0:45:30')
  await submitForm()
  const [, submittedForm, , , payload] = ui.api.updates[0]
  assert.equal(submittedForm.gunTime, '0:45:12')
  assert.equal(submittedForm.netTime, '0:45:30')
  assert.equal(payload.gunTime, '0:45:12')
  assert.equal(payload.netTime, '0:45:30')
})

test('与枪声成绩相同：净成绩只读时收到编辑会自动取消勾选并保留新值', async (t) => {
  const ui = await setup(t)
  await ui.click(document.querySelector('[data-result-top-edit]'))
  const gunInput = document.getElementById('result-gun-time')
  const netInput = document.getElementById('result-net-time')
  const same = document.getElementById('result-net-same-as-gun')
  await act(async () => { setInputValue(gunInput, '3:45:12') })
  await ui.click(same)
  assert.equal(netInput.readOnly, true)
  assert.equal(netInput.value, '3:45:12')

  await act(async () => { setInputValue(netInput, '3:45:13') })
  assert.equal(same.checked, false)
  assert.equal(netInput.readOnly, false)
  assert.equal(netInput.value, '3:45:13')
  assert.equal(gunInput.value, '3:45:12')
})

test('GPX 拖放区：拖入高亮 data-dragging，离开清除，拖放仍调用上传', async (t) => {
  const ui = await setup(t)
  await ui.click(document.querySelector('[data-result-top-edit]'))
  // 卡片默认收起：先展开卡片再检查拖入提示文案
  await ui.click(document.querySelector('.track-card-toggle'))
  const zone = document.querySelector('.personal-result-track-status')
  const dragEnter = new window.Event('dragenter', { bubbles: true, cancelable: true })
  Object.defineProperty(dragEnter, 'dataTransfer', { value: { types: ['Files'] } })
  await act(async () => { zone.dispatchEvent(dragEnter) })
  assert.equal(zone.getAttribute('data-dragging'), 'true')
  assert.match(zone.textContent, /松开以上传 GPX 文件/)
  const dragLeave = new window.Event('dragleave', { bubbles: true, cancelable: true })
  await act(async () => { zone.dispatchEvent(dragLeave) })
  assert.equal(zone.getAttribute('data-dragging'), null)
  assert.match(zone.textContent, /点击或拖拽 GPX 文件上传/)

  const drop = new window.Event('drop', { bubbles: true, cancelable: true })
  Object.defineProperty(drop, 'dataTransfer', { value: { files: [{ name: 'run.gpx', size: 100, type: 'application/gpx+xml' }] } })
  let uploaded = 0
  ui.api.upload = async () => { uploaded += 1; return { result: { ...base, trackName: 'run.gpx', trackKey: 'new', updatedAt: 'v2' }, backfill: { status: 'none', fields: {}, warnings: [] } } }
  await act(async () => { zone.dispatchEvent(drop) })
  assert.equal(uploaded, 1)
  assert.equal(zone.getAttribute('data-dragging'), null)
})

test('输入体验与主题：inputMode、隐藏步进箭头、上传按钮文案/图标与双主题 token 规则', () => {
  assert.match(formSection, /id="result-net-distance"[\s\S]*?inputMode="decimal"/)
  assert.match(formSection, /id="result-elevation-gain"[\s\S]*?inputMode="numeric"/)
  assert.match(formSection, /id="result-elevation-loss"[\s\S]*?inputMode="numeric"/)
  assert.match(formSection, /id="result-itra-score"[\s\S]*?inputMode="numeric"/)
  assert.match(formSection, /hasTrack \? '点击或拖拽 GPX 文件替换' : '点击或拖拽 GPX 文件上传'/)
  assert.match(formSection, /className="track-card-upload-trigger"/)
  assert.match(formSection, /type="file"\s+accept=\{TRACK_ACCEPT\}/)
  assert.match(formSection, /function openFilePicker\(\) \{\s*if \(saving\) return\s*fileInputRef\.current\?\.click\(\)\s*\}/)
  assert.doesNotMatch(formSection, /上传立即生效，取消不会撤销轨迹和回填/)
  assert.doesNotMatch(formSection, /personal-result-track-note/)
  assert.match(formSection, /data-dragging=\{!saving && dragging \? 'true' : undefined\}/)
  assert.match(formSection, /\{trackMessage && <p role="status" className="personal-result-track-message">\{trackMessage\}<\/p>\}/)
  assert.match(css, /\[data-dragging="true"\] \{\s*border-style: solid; border-color: var\(--primary\); background: var\(--primary-light\);/)
  assert.match(css, /\.track-card-upload-trigger:focus-visible \{\s*outline: 2px solid var\(--focus-color\); outline-offset: 2px; box-shadow: 0 0 0 3px var\(--focus-ring\);/)
  assert.match(css, /\.track-card-actions :is\(a, button\):focus-visible \{\s*outline: 2px solid var\(--focus-color\); outline-offset: 2px; box-shadow: 0 0 0 3px var\(--focus-ring\);/)
  assert.match(theme, /\[data-theme="trail"\] \.track-card-upload-trigger \{ color: var\(--text\); background: var\(--surface\); border-color: var\(--primary-border\) \}/)
  assert.match(theme, /\[data-theme="trail"\] \.track-card-actions \.track-card-delete:hover:not\(:disabled\) \{[^}]*var\(--trail-status-red\)/)
  assert.match(css, /\.personal-result-form \.field-block input\[type="number"\] \{ appearance: textfield; -moz-appearance: textfield \}/)
  assert.match(css, /::-webkit-inner-spin-button \{\s*-webkit-appearance: none; margin: 0/)
  assert.match(css, /\.personal-result-form \.personal-result-actions \{[\s\S]*?color-mix\(in srgb, var\(--text\) 24%, transparent\)/)
  assert.match(css, /\.personal-result-form \.field-block :is\(input, textarea, select\)\[aria-invalid="true"\] \{[\s\S]*?border-color: var\(--red\)/)
  assert.match(theme, /\[data-theme="trail"\] \.personal-result-form \.field-block :is\(input, textarea, select\)\[aria-invalid="true"\]/)
  assert.match(theme, /\[data-theme="trail"\] \.personal-result-error-summary \{ background: var\(--trail-status-red-bg\); border-color: var\(--trail-status-red\) \}/)
})

test('ResultTimePicker 改为单格输入并保留 invalid/readOnly 的 aria 语义', () => {
  assert.match(pickerSource, /invalid = false/)
  assert.match(pickerSource, /readOnly = false/)
  assert.match(pickerSource, /inputMode="numeric"/)
  assert.match(pickerSource, /type="text"/)
  assert.match(pickerSource, /aria-invalid=\{isInvalid \? 'true' : undefined\}/)
  assert.match(pickerSource, /aria-describedby=\{message \? errorId : reading \? readingId : undefined\}/)
  assert.doesNotMatch(pickerSource, /placeholder=|例如 3 小时 45 分 12 秒|3:45:12/)
  assert.equal((pickerSource.match(/<input/g) || []).length, 1)
  assert.doesNotMatch(pickerSource, /<select|popover|result-time-units/)
})
