// 阶段 04-B：跑者自助成绩来源导入（进口在「我的成绩」面板内）回归测试。
// 覆盖纯函数映射/校验/响应归一、import-url 请求契约、候选确认写入表单、
// 降级手填、错误提示、来源链接校验与查看态来源展示。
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
import { request as apiRequest } from '../src/apiClient.js'

const bootstrap = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' })
globalThis.window = bootstrap.window
globalThis.document = bootstrap.window.document
const ReactMod = await import('react')
const ReactDOMMod = await import('react-dom')
const React = ReactMod.default
const { act, useEffect, useId, useRef, useState } = ReactMod
const { createPortal } = ReactDOMMod
const { createRoot } = await import('react-dom/client')

globalThis.IS_REACT_ACT_ENVIRONMENT = true

function stripImports(source) {
  return source.replace(/import\s+[\s\S]*?\sfrom\s+['"][^'"]+['"]\s*;?/g, '')
}

const detailSource = readFileSync(new URL('../src/pages/MyRaceDetail.jsx', import.meta.url), 'utf8')
const importComponentSource = readFileSync(new URL('../src/components/ResultSourceImport.jsx', import.meta.url), 'utf8')
const pickerSource = readFileSync(new URL('../src/components/ResultTimePicker.jsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
const theme = readFileSync(new URL('../src/theme.css', import.meta.url), 'utf8')

const resultsSection = detailSource.slice(detailSource.indexOf('function RaceResults'), detailSource.indexOf('function RacePhotos'))
const formSection = detailSource.slice(detailSource.indexOf('function ResultForm'), detailSource.indexOf('function RaceResults'))
const raceResultsCode = transformSync(
  detailSource.slice(detailSource.indexOf('function OfficialHint'), detailSource.indexOf('function RacePhotos')),
  { loader: 'jsx' },
).code
const importCode = transformSync(
  stripImports(importComponentSource).replace('export default function ResultSourceImport', 'function ResultSourceImport'),
  { loader: 'jsx' },
).code
const pickerCode = transformSync(
  stripImports(pickerSource).replace('export default function ResultTimePicker', 'function ResultTimePicker'),
  { loader: 'jsx' },
).code

const SAMPLE_URL = 'https://www.example.com/results/42'
const PARSE_FAILED = '该来源暂不支持自动识别，请手动填写并附来源链接'

const baseRecord = {
  id: '1', raceId: 'race', raceName: '赛事', raceType: 'trail', eventDate: '2026-01-01',
  status: 'finished', updatedAt: 'v1', notes: '', gunTime: '', netTime: '',
  netDistanceKm: 5, elevationGainM: 200, elevationLossM: 180, itraScore: '',
  trackKey: '', trackName: '', sourceUrl: '', source: 'manual', sourceNote: '', verified: false,
}

function makeResultSourceImport(mockRequest) {
  return new Function(
    'React', 'useEffect', 'useRef', 'useState', 'request',
    'describeImportError', 'describeImportResult', 'fieldsFromCandidateItems', 'normalizeSourceUrl', 'validateSourceUrl',
    `${importCode}; return ResultSourceImport`,
  )(
    React, React.useEffect, React.useRef, React.useState, mockRequest,
    resultSource.describeImportError, resultSource.describeImportResult, resultSource.fieldsFromCandidateItems,
    resultSource.normalizeSourceUrl, resultSource.validateSourceUrl,
  )
}

function makeRaceResults(api, mockRequest, calls) {
  const Icon = () => null
  const ConfirmDialog = ({ open, confirmLabel = '确认', cancelLabel = '取消', onConfirm, onCancel }) => (
    open ? React.createElement(
      'div',
      { role: 'alertdialog' },
      React.createElement('button', { type: 'button', onClick: onCancel }, cancelLabel),
      React.createElement('button', { type: 'button', onClick: onConfirm }, confirmLabel),
    ) : null
  )
  const ResultTimePicker = new Function(
    'React', 'useEffect', 'useRef', 'useState',
    'applyResultTimeInputEdit', 'formatResultTimeReading', 'parseResultTimeInput', 'resultTimeInputState',
    `${pickerCode}; return ResultTimePicker`,
  )(
    React, React.useEffect, React.useRef, React.useState,
    resultTimeInput.applyResultTimeInputEdit, resultTimeInput.formatResultTimeReading,
    resultTimeInput.parseResultTimeInput, resultTimeInput.resultTimeInputState,
  )
  const ResultSourceImport = makeResultSourceImport(mockRequest)
  const names = [
    'React', 'Link', 'useEffect', 'useId', 'useRef', 'useState', 'useApp',
    'createResult', 'deleteResult', 'deleteResultTrack', 'emptyResultForm', 'fetchResultTrackSplits', 'fetchResults',
    'resultStatusMeta', 'resultFormFromRecord', 'trackFileUrl', 'updateResult', 'uploadResultTrack', 'TRACK_ACCEPT',
    'TRACK_CONTENT_TYPES', 'trackMapUrl', 'hasResultValue', 'rankMetrics', 'ROAD_RANK_GROUPS', 'TRAIL_RANK_GROUPS', 'validateRankFields',
    'officialStatsForGroup', 'TRACK_FIELDS', 'backfillMessage', 'creationPayload', 'dirtyPayload', 'mergeConflict',
    'ResultSourceImport', 'validateSourceUrl', 'resultSourceMeta', 'normalizeSourceUrl',
    'Dropdown', 'ResultTimePicker', 'TrackMap', 'TrackSplits', 'ConfirmDialog',
    'PersonalPercentile', 'RaceReviewSection',
    'IconAlert', 'IconCalendar', 'IconChevronDown', 'IconChevronRight', 'IconClock', 'IconDownload', 'IconEdit', 'IconExpand', 'IconInfo', 'IconMountain', 'IconPlus', 'IconRoute', 'IconTrash',
    'IconTrophy', 'fetchResultsSummary', 'formatSummaryTime', 'recommendStandardGroup', 'resultSourceLabel', 'standardGroupLabel', 'STANDARD_GROUPS',
    'listGear', 'gearItemsFrom', 'gearNameForRecord', 'gearSelectValue', 'gearSelectOptions',
  ]
  const LinkStub = ({ to, children, ...rest }) => React.createElement('a', { href: to, ...rest }, children)
  const vals = [
    React, LinkStub, React.useEffect, React.useId, React.useRef, React.useState,
    () => ({ openLogin() { calls.login += 1 }, isLoggedIn: api.logged, session: { loading: false } }),
    (...args) => api.create(...args), (...args) => api.remove(...args), (...args) => api.removeTrack(...args),
    results.emptyResultForm, (...args) => api.fetchSplits(...args), (...args) => api.list(...args),
    results.resultStatusMeta, results.resultFormFromRecord, results.trackFileUrl,
    (...args) => api.update(...args), (...args) => api.upload(...args), results.TRACK_ACCEPT,
    results.TRACK_CONTENT_TYPES, () => '', presentation.hasResultValue, presentation.rankMetrics,
    presentation.ROAD_RANK_GROUPS, presentation.TRAIL_RANK_GROUPS, presentation.validateRankFields,
    () => ({}), draft.TRACK_FIELDS, draft.backfillMessage, draft.creationPayload, draft.dirtyPayload, draft.mergeConflict,
    ResultSourceImport, resultSource.validateSourceUrl, resultSource.resultSourceMeta, resultSource.normalizeSourceUrl,
    () => null, ResultTimePicker, () => null, () => null, ConfirmDialog,
    () => null, () => null,
    ...Array(13).fill(Icon),
    Icon,
    async () => ({ totals: { results: 0, finished: 0 }, groups: [] }),
    results.formatSummaryTime, results.recommendStandardGroup, results.resultSourceLabel, results.standardGroupLabel, results.STANDARD_GROUPS,
    async () => ({ items: [] }), gear.gearItemsFrom, gear.gearNameForRecord, gear.gearSelectValue, gear.gearSelectOptions,
  ]
  assert.equal(names.length, vals.length)
  return new Function(...names, `${raceResultsCode}; return RaceResults`)(...vals)
}

async function setup(t, { initial = [], logged = true, isTrail = true, requestImpl = async () => ({ ok: false, parsed: false }) } = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const requests = []
  const mockRequest = (...args) => {
    requests.push(args)
    return requestImpl(...args)
  }
  const calls = { create: [], update: [], remove: [], upload: [], login: 0 }
  const api = {
    logged,
    list: async () => initial,
    create: async (...args) => {
      calls.create.push(args)
      return { ...baseRecord, ...(args[0] || {}), id: '1', trackKey: '', trackName: '', updatedAt: 'v2' }
    },
    update: async (...args) => { calls.update.push(args); return {} },
    remove: async (...args) => { calls.remove.push(args); return {} },
    upload: async (...args) => { calls.upload.push(args); return {} },
    removeTrack: async () => ({ result: { ...baseRecord, trackKey: '', trackName: '', updatedAt: 'v2' } }),
    fetchSplits: async () => null,
  }
  const RaceResults = makeRaceResults(api, mockRequest, calls)
  const root = createRoot(document.getElementById('root'))
  await act(async () => {
    root.render(React.createElement(RaceResults, {
      item: { raceId: 'race', name: '赛事', date: '2026-01-01', type: isTrail ? 'trail' : 'marathon' },
      liveRace: null,
      groups: [],
    }))
  })
  await act(async () => { await Promise.resolve() })
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
  })
  const flush = async (times = 5) => {
    for (let index = 0; index < times; index += 1) {
      await act(async () => { await Promise.resolve() })
    }
  }
  const findButton = (text, container = document) => [...container.querySelectorAll('button')].find((node) => node.textContent.trim() === text)
  const click = async (node) => { await act(async () => { node.click() }) }
  return { dom, api, calls, requests, flush, findButton, click }
}

function setInputValue(input, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  setter.call(input, value)
  input.dispatchEvent(new window.Event('input', { bubbles: true }))
}

async function type(input, value) {
  await act(async () => { setInputValue(input, value) })
}

async function submitResultForm() {
  const form = document.querySelector('form.personal-result-form')
  await act(async () => {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
  })
}

async function readUrl(ui, url) {
  const input = document.getElementById('result-import-url')
  await type(input, url)
  await ui.click(ui.findButton('读取'))
  await ui.flush()
}

const trailCandidates = [
  { field: 'raceName', label: '赛事名称', value: '别的赛事' },
  { field: 'eventDate', label: '比赛日期', value: '2026-02-02' },
  { field: 'groupName', label: '参赛组别', value: '50K 组' },
  { field: 'bibNo', label: '参赛号码', value: 'A123' },
  { field: 'gunTime', label: '枪声成绩', value: '03:30:00' },
  { field: 'netTime', label: '净成绩', value: '03:25:00' },
  { field: 'rankOverall', label: '总名次', value: '12' },
  { field: 'rankGender', label: '性别名次', value: '5' },
  { field: 'rankGroup', label: '组别名次', value: '3' },
  { field: 'rankOverallNet', label: '总名次（净计时）', value: '11' },
  { field: 'totalOverall', label: '总人数', value: '500' },
]

// ---------------- 纯函数单测 ----------------

test('validateSourceUrl：必填、协议、长度与合法 http(s) 链接', () => {
  assert.equal(resultSource.validateSourceUrl(''), '')
  assert.equal(resultSource.validateSourceUrl('   '), '')
  assert.equal(resultSource.validateSourceUrl('', { required: true }), '请填写成绩页链接。')
  assert.equal(resultSource.validateSourceUrl('ftp://example.com/a', { required: true }), '请输入以 http:// 或 https:// 开头的有效链接。')
  assert.equal(resultSource.validateSourceUrl('example.com/results'), '请输入以 http:// 或 https:// 开头的有效链接。')
  assert.equal(resultSource.validateSourceUrl('https://'), '请输入以 http:// 或 https:// 开头的有效链接。')
  assert.equal(resultSource.validateSourceUrl(`https://example.com/${'a'.repeat(500)}`), '链接不能超过 500 个字符。')
  assert.equal(resultSource.validateSourceUrl(`https://example.com/${'a'.repeat(480)}`), '')
  assert.equal(resultSource.validateSourceUrl(' https://example.com/results '), '')
  assert.equal(resultSource.validateSourceUrl('http://example.com/results?x=1'), '')
  assert.equal(resultSource.isSourceUrlError('链接不能超过 500 个字符。'), true)
  assert.equal(resultSource.isSourceUrlError('其他错误'), false)
})

test('sourceHost 与 sourceLabel：去 www、非法 URL 返回空、来源中文标签', () => {
  assert.equal(resultSource.sourceHost('https://www.Example.com:8080/results?x=1'), 'example.com')
  assert.equal(resultSource.sourceHost('http://sub.example.com/a'), 'sub.example.com')
  assert.equal(resultSource.sourceHost('https://example.com'), 'example.com')
  assert.equal(resultSource.sourceHost('javascript:alert(1)'), '')
  assert.equal(resultSource.sourceHost('not a url'), '')
  assert.equal(resultSource.sourceHost(''), '')
  assert.equal(resultSource.sourceHost(null), '')
  assert.equal(resultSource.sourceLabel('manual'), '手动填写')
  assert.equal(resultSource.sourceLabel('ai_import'), 'AI 识别')
  assert.equal(resultSource.sourceLabel('web_import'), '成绩页导入')
  assert.equal(resultSource.sourceLabel('other'), '')
  assert.equal(resultSource.sourceLabel(undefined), '')
})

test('resultSourceMeta：来源链接、待验证与手动来源隐藏规则', () => {
  const web = resultSource.resultSourceMeta({ sourceUrl: SAMPLE_URL, source: 'web_import', verified: false, sourceNote: 'example.com · 2026-01-01' })
  assert.equal(web.url, SAMPLE_URL)
  assert.equal(web.host, 'example.com')
  assert.equal(web.label, '成绩页导入')
  assert.equal(web.pending, true)
  assert.equal(web.visible, true)
  assert.equal(resultSource.resultSourceMeta({ sourceUrl: SAMPLE_URL, source: 'web_import', verified: true }).pending, false)
  const manual = resultSource.resultSourceMeta({ source: 'manual', sourceUrl: '' })
  assert.equal(manual.visible, false)
  assert.equal(manual.pending, false)
  assert.equal(manual.url, '')
  assert.equal(resultSource.resultSourceMeta({ source: 'manual', sourceUrl: '', sourceNote: '手动' }).visible, false)
  const ai = resultSource.resultSourceMeta({ source: 'ai_import', sourceUrl: '', sourceNote: '赛事官网' })
  assert.equal(ai.visible, true)
  assert.equal(ai.url, '')
  assert.equal(ai.label, 'AI 识别')
  assert.equal(ai.note, '赛事官网')
  assert.equal(ai.pending, false)
  const badUrl = resultSource.resultSourceMeta({ source: 'web_import', sourceUrl: 'javascript:alert(1)', verified: false })
  assert.equal(badUrl.url, '')
  assert.equal(badUrl.host, '')
  assert.equal(badUrl.pending, true)
  assert.equal(badUrl.visible, true)
  assert.equal(resultSource.resultSourceMeta({}).visible, false)
})

test('mapCandidatesToForm：越野只写合法字段，路跑把通用名次写入净计时字段', () => {
  const trail = resultSource.mapCandidatesToForm(trailCandidates, { isTrail: true })
  assert.deepEqual(trail.fields, {
    groupName: '50K 组', bibNo: 'A123', gunTime: '03:30:00', netTime: '03:25:00',
    rankOverall: '12', rankGender: '5', rankGroup: '3',
  })
  assert.equal('rankOverallNet' in trail.fields, false)
  assert.equal('totalOverall' in trail.fields, false)
  assert.equal(trail.ignored.some((entry) => entry.field === 'raceName' && entry.reason === '由当前赛事信息决定'), true)
  assert.equal(trail.ignored.some((entry) => entry.field === 'eventDate'), true)
  assert.equal(trail.ignored.some((entry) => entry.field === 'rankOverallNet' && entry.reason === '越野赛不使用该字段'), true)
  assert.equal(trail.ignored.some((entry) => entry.field === 'totalOverall'), true)
  const trailPayload = results.payloadFromForm({ ...results.emptyResultForm(), ...trail.fields }, true, 'trail')
  assert.equal(trailPayload.rankOverall, 12)
  assert.equal(trailPayload.rankGender, 5)
  assert.equal(trailPayload.rankGroup, 3)
  assert.equal('totalOverall' in trailPayload, false)
  assert.equal('rankOverallNet' in trailPayload, false)

  const road = resultSource.mapCandidatesToForm([
    { field: 'raceName', label: '赛事名称', value: '赛事' },
    { field: 'rankOverall', label: '总名次', value: '12' },
    { field: 'rankGender', label: '性别名次', value: '4' },
    { field: 'rankGroup', label: '组别名次', value: '2' },
    { field: 'totalOverall', label: '总人数', value: '500' },
    { field: 'totalGender', label: '性别总人数', value: '200' },
    { field: 'totalGroup', label: '组别总人数', value: '80' },
    { field: 'gunTime', label: '枪声成绩', value: '03:30:00' },
  ], { isTrail: false })
  assert.equal(road.fields.rankOverallNet, '12')
  assert.equal(road.fields.rankGenderNet, '4')
  assert.equal(road.fields.rankGroup, '2')
  assert.equal(road.fields.totalOverall, '500')
  assert.equal(road.fields.totalGender, '200')
  assert.equal(road.fields.totalGroup, '80')
  assert.equal('rankOverall' in road.fields, false)
  assert.equal('rankGender' in road.fields, false)
  assert.equal(road.ignored.map((entry) => entry.field).includes('raceName'), true)
  const roadPayload = results.payloadFromForm({ ...results.emptyResultForm(), ...road.fields }, false, 'marathon')
  assert.equal(roadPayload.rankOverallNet, 12)
  assert.equal(roadPayload.rankGenderNet, 4)
  assert.equal(roadPayload.totalOverall, 500)
  assert.equal('rankOverall' in roadPayload, false)
  assert.equal('rankGender' in roadPayload, false)
})

test('mapCandidatesToForm：显式净计时名次优先、非法值与非数组输入安全降级', () => {
  const road = resultSource.mapCandidatesToForm([
    { field: 'rankOverall', label: '总名次', value: '10' },
    { field: 'rankOverallNet', label: '总名次（净计时）', value: '8' },
  ], { isTrail: false })
  assert.equal(road.fields.rankOverallNet, '8')
  assert.equal(road.items.length, 1)
  assert.equal(road.ignored.some((entry) => entry.reason === '与已识别字段重复'), true)

  const invalid = resultSource.mapCandidatesToForm([
    { field: 'gunTime', label: '枪声成绩', value: '3:70:00' },
    { field: 'rankOverall', label: '总名次', value: '0' },
    { field: 'rankGender', label: '性别名次', value: 'abc' },
    { field: 'bibNo', label: '参赛号码', value: 'B-9' },
  ], { isTrail: true })
  assert.deepEqual(invalid.fields, { bibNo: 'B-9' })
  assert.equal(invalid.ignored.filter((entry) => entry.reason === '格式无法识别').length, 3)

  assert.deepEqual(resultSource.mapCandidatesToForm(null, { isTrail: true }), { items: [], ignored: [], fields: {} })
  assert.deepEqual(resultSource.mapCandidatesToForm([null, {}, { field: '' }], { isTrail: false }), { items: [], ignored: [], fields: {} })
})

test('fieldsFromCandidateItems：仅取勾选项并保留目标字段映射', () => {
  const plan = resultSource.mapCandidatesToForm(trailCandidates, { isTrail: true })
  const keys = plan.items.map((item) => item.key)
  const selected = new Set(keys.filter((key, index) => index !== 1))
  const fields = resultSource.fieldsFromCandidateItems(plan.items, selected)
  assert.equal(Object.keys(fields).length, plan.items.length - 1)
  assert.equal(Object.hasOwn(fields, plan.items[1].target), false)
  assert.deepEqual(resultSource.fieldsFromCandidateItems(plan.items, new Set()), {})
})

test('describeImportResult：成功候选、解析失败与无可填字段降级', () => {
  const ok = resultSource.describeImportResult({
    ok: true, parsed: true, sourceUrl: SAMPLE_URL, host: 'example.com',
    candidates: [
      { field: 'bibNo', label: '参赛号码', value: 'A123' },
      { field: 'rankOverall', label: '总名次', value: '12' },
    ],
  }, { isTrail: true })
  assert.equal(ok.status, 'ok')
  assert.equal(ok.sourceUrl, SAMPLE_URL)
  assert.equal(ok.host, 'example.com')
  assert.equal(ok.items.length, 2)
  assert.equal(ok.items.find((item) => item.field === 'rankOverall').target, 'rankOverall')
  assert.equal(ok.fields, undefined)

  const failed = resultSource.describeImportResult({
    ok: false, parsed: false, code: 'parse_failed', error: PARSE_FAILED,
    sourceUrl: SAMPLE_URL, host: 'example.com', candidates: [],
  }, { fallbackSourceUrl: SAMPLE_URL, isTrail: true })
  assert.equal(failed.status, 'parse_failed')
  assert.equal(failed.message, PARSE_FAILED)
  assert.equal(failed.sourceUrl, SAMPLE_URL)

  const defaultMessage = resultSource.describeImportResult({ ok: false, parsed: false, code: 'parse_failed' }, { fallbackSourceUrl: SAMPLE_URL, isTrail: true })
  assert.equal(defaultMessage.message, PARSE_FAILED)
  assert.equal(defaultMessage.sourceUrl, SAMPLE_URL)
  assert.equal(defaultMessage.host, 'example.com')

  const onlyContext = resultSource.describeImportResult({
    ok: true, parsed: true, sourceUrl: SAMPLE_URL,
    candidates: [{ field: 'raceName', label: '赛事名称', value: '别的赛事' }],
  }, { isTrail: true })
  assert.equal(onlyContext.status, 'parse_failed')
  assert.equal(onlyContext.message, resultSource.SOURCE_NO_FIELDS_MESSAGE)
  assert.equal(onlyContext.ignored.length, 1)

  assert.equal(resultSource.describeImportResult(null, { fallbackSourceUrl: SAMPLE_URL, isTrail: false }).status, 'parse_failed')
})

test('describeImportError：401 登录提示、429 分钟数向上取整、5xx 透传中文文案', () => {
  const login = resultSource.describeImportError({ status: 401, message: '请先登录' })
  assert.equal(login.message, '登录已失效，请重新登录后再试。')
  assert.equal(login.loginRequired, true)

  const limited = resultSource.describeImportError({ status: 429, code: 'rate_limited', message: '操作过于频繁，请稍后再试。', retryAfterSeconds: 125 })
  assert.match(limited.message, /约 3 分钟后再试/)
  assert.equal(limited.loginRequired, false)
  assert.equal(limited.retryMinutes, 3)

  const shortWait = resultSource.describeImportError({ status: 429, message: '操作过于频繁，请稍后再试。', retryAfterSeconds: 20 })
  assert.match(shortWait.message, /约 1 分钟后再试/)
  assert.equal(shortWait.retryMinutes, 1)

  const noSeconds = resultSource.describeImportError({ status: 429, message: '操作过于频繁' })
  assert.match(noSeconds.message, /请稍后再试/)
  assert.equal(noSeconds.retryMinutes, 0)

  assert.equal(resultSource.describeImportError({ status: 500, message: '读取失败，请稍后再试。' }).message, '读取失败，请稍后再试。')
  assert.equal(resultSource.describeImportError(new Error('网络错误')).message, '网络错误')
  assert.equal(resultSource.describeImportError({}).message, resultSource.SOURCE_IMPORT_FAILED_MESSAGE)
})

test('表单与草稿：sourceUrl 随保存提交、清空提交空串、草稿保留有效来源链接', () => {
  assert.equal(results.emptyResultForm().sourceUrl, '')
  assert.equal(results.resultFormFromRecord({ sourceUrl: SAMPLE_URL }).sourceUrl, SAMPLE_URL)
  assert.equal(results.resultFormFromRecord({}).sourceUrl, '')
  const form = { ...results.emptyResultForm(), raceId: 'race', raceName: '赛事', eventDate: '2026-01-01', sourceUrl: ` ${SAMPLE_URL} ` }
  assert.equal(results.payloadFromForm(form, true, 'trail').sourceUrl, SAMPLE_URL)
  assert.equal(results.payloadFromForm({ ...form, sourceUrl: '' }, false, 'marathon').sourceUrl, '')
  assert.equal(results.payloadFromForm({ ...form, sourceUrl: undefined }, false, 'marathon').sourceUrl, '')

  assert.deepEqual(
    draft.dirtyPayload(form, new Set(['sourceUrl']), true, 'trail', 'v1'),
    { sourceUrl: SAMPLE_URL, expectedUpdatedAt: 'v1' },
  )
  assert.deepEqual(
    draft.dirtyPayload({ ...form, sourceUrl: '' }, new Set(['sourceUrl']), true, 'trail', 'v1'),
    { sourceUrl: '', expectedUpdatedAt: 'v1' },
  )
  assert.equal(draft.creationPayload(form, 'trail', {}).sourceUrl, SAMPLE_URL)
  assert.equal('sourceUrl' in draft.creationPayload({ ...form, sourceUrl: '' }, 'trail', {}), false)
})

test('apiClient：request 发起同源 POST JSON 并透传 code 与 retryAfterSeconds', async () => {
  const original = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init })
    return {
      ok: false,
      status: 429,
      headers: { get: () => 'application/json' },
      json: async () => ({ error: '操作过于频繁，请稍后再试。', code: 'rate_limited', retryAfterSeconds: 125 }),
    }
  }
  try {
    await assert.rejects(
      () => apiRequest('results/import-url', 'POST', { url: SAMPLE_URL, raceId: 'race' }),
      (error) => error.status === 429 && error.code === 'rate_limited' && error.retryAfterSeconds === 125 && /过于频繁/.test(error.message),
    )
    assert.equal(calls[0].url, '/api/v1/results/import-url')
    assert.equal(calls[0].init.method, 'POST')
    assert.equal(calls[0].init.headers['Content-Type'], 'application/json')
    assert.deepEqual(JSON.parse(calls[0].init.body), { url: SAMPLE_URL, raceId: 'race' })

    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({ ok: true, parsed: true, candidates: [] }),
    })
    const value = await apiRequest('results/import-url', 'POST', { url: SAMPLE_URL, raceId: 'race' })
    assert.equal(value.parsed, true)
  } finally {
    globalThis.fetch = original
  }
})

// ---------------- 组件级（JSDOM） ----------------

test('成绩页导入入口仅登录后显示，且为次级按钮；未登录时不渲染', async (t) => {
  const guest = await setup(t, { logged: false })
  assert.equal(document.querySelector('[data-result-import-trigger]'), null)
  await guest.flush()

  const ui = await setup(t, { logged: true, initial: [] })
  const trigger = document.querySelector('[data-result-import-trigger]')
  assert.ok(trigger)
  assert.equal(trigger.classList.contains('btn'), true)
  assert.equal(trigger.classList.contains('primary'), false)
  assert.match(trigger.textContent, /从成绩页导入/)
  assert.ok(document.querySelector('[data-result-create-trigger]'))
  await ui.click(trigger)
  assert.ok(document.querySelector('.result-import-panel'))
  assert.equal(document.querySelector('.result-import-panel').getAttribute('role'), 'region')
  assert.match(document.querySelector('.result-import-desc').textContent, /需要登录或验证码的页面请手动填写/)
  assert.equal(document.getElementById('result-import-url').getAttribute('type'), 'url')
  assert.equal(document.getElementById('result-import-url').getAttribute('placeholder'), 'https://…/results')
  await ui.click(ui.findButton('取消', document.querySelector('.result-import-panel')))
  assert.equal(document.querySelector('.result-import-panel'), null)
})

test('读取成绩页：本地校验不发请求，读取中禁用并显示文案，候选默认全选，填入表单后新建保存带 sourceUrl', async (t) => {
  let resolveRead
  const pending = new Promise((resolve) => { resolveRead = resolve })
  let mode = 'ok'
  const ui = await setup(t, {
    logged: true,
    initial: [],
    isTrail: true,
    requestImpl: () => (mode === 'ok'
      ? pending
      : Promise.resolve({ ok: false, parsed: false, code: 'parse_failed', error: PARSE_FAILED, sourceUrl: SAMPLE_URL, host: 'example.com', candidates: [] })),
  })
  await ui.click(document.querySelector('[data-result-import-trigger]'))
  const panel = document.querySelector('.result-import-panel')

  await ui.click(ui.findButton('读取', panel))
  await ui.flush()
  assert.equal(ui.requests.length, 0)
  const emptyError = document.getElementById('result-import-url-error')
  assert.ok(emptyError)
  assert.equal(emptyError.getAttribute('role'), 'alert')
  assert.equal(emptyError.textContent, '请填写成绩页链接。')
  assert.equal(document.getElementById('result-import-url').getAttribute('aria-invalid'), 'true')

  await type(document.getElementById('result-import-url'), 'ftp://example.com/results')
  await ui.click(ui.findButton('读取', panel))
  await ui.flush()
  assert.equal(ui.requests.length, 0)
  assert.equal(document.getElementById('result-import-url-error').textContent, '请输入以 http:// 或 https:// 开头的有效链接。')

  await type(document.getElementById('result-import-url'), `  ${SAMPLE_URL}  `)
  await ui.click(ui.findButton('读取', panel))
  assert.equal(ui.requests.length, 1)
  assert.deepEqual(ui.requests[0], ['results/import-url', 'POST', { url: SAMPLE_URL, raceId: 'race' }])
  const readingButton = ui.findButton('正在读取成绩页…', panel)
  assert.ok(readingButton)
  assert.equal(readingButton.disabled, true)
  assert.equal(readingButton.getAttribute('aria-busy'), 'true')
  assert.equal(panel.getAttribute('aria-busy'), 'true')

  await act(async () => {
    resolveRead({ ok: true, parsed: true, sourceUrl: SAMPLE_URL, host: 'example.com', candidates: trailCandidates })
    await Promise.resolve()
  })
  await ui.flush()
  assert.equal(document.querySelector('.result-import-panel').getAttribute('aria-busy'), null)

  const checkboxes = [...document.querySelectorAll('.result-import-candidates input[type="checkbox"]')]
  assert.ok(checkboxes.length >= 5)
  assert.equal(checkboxes.every((node) => node.checked), true)
  assert.match(document.querySelector('.result-import-candidates').textContent, /参赛号码/)
  assert.match(document.querySelector('.result-import-candidates').textContent, /A123/)
  assert.match(document.querySelector('.result-import-candidates').textContent, /03:25:00/)
  // raceName/eventDate 不进入可写候选，只在忽略说明里展示
  assert.match(document.querySelector('.result-import-ignored').textContent, /赛事名称：别的赛事（由当前赛事信息决定）/)
  assert.match(document.querySelector('.result-import-ignored').textContent, /总人数：500/)

  // 取消勾选「参赛号码」，其余保留
  const bibCheckbox = checkboxes.find((node) => node.getAttribute('aria-label') === '参赛号码：A123')
  await ui.click(bibCheckbox)
  assert.equal(bibCheckbox.checked, false)
  await ui.click(ui.findButton('填入表单', document.querySelector('.result-import-panel')))
  assert.equal(document.querySelector('.result-import-panel'), null)

  const form = document.querySelector('form.personal-result-form')
  assert.ok(form)
  assert.equal(form.getAttribute('aria-label'), '记录成绩')
  assert.equal(document.getElementById('result-source-url').value, SAMPLE_URL)
  assert.equal(document.getElementById('result-bib').value, '')
  assert.equal(document.getElementById('result-gun-time').value, '3:30:00')
  assert.equal(document.getElementById('result-gun-time-minutes'), null)
  assert.equal(document.getElementById('result-net-time').value, '3:25:00')
  assert.equal(document.getElementById('result-gun-time-reading').textContent, '3 小时 30 分 0 秒')
  assert.equal(document.getElementById('result-rankOverall').value, '12')
  assert.equal(document.getElementById('result-rankGender').value, '5')
  assert.equal(document.getElementById('result-rankGroup').value, '3')

  await submitResultForm()
  await ui.flush()
  assert.equal(ui.calls.create.length, 1)
  const [submittedForm, isTrailArg, raceTypeArg] = ui.calls.create[0]
  assert.equal(isTrailArg, true)
  assert.equal(raceTypeArg, 'trail')
  assert.equal(submittedForm.sourceUrl, SAMPLE_URL)
  assert.equal(submittedForm.bibNo, '')
  assert.equal(submittedForm.rankOverall, '12')
  assert.equal(submittedForm.raceName, '赛事')
  assert.equal(submittedForm.eventDate, '2026-01-01')
  const payload = results.payloadFromForm(submittedForm, true, 'trail')
  assert.equal(payload.sourceUrl, SAMPLE_URL)
  assert.equal(payload.rankOverall, 12)
  assert.equal(payload.rankGender, 5)
  assert.equal(payload.rankGroup, 3)
  assert.equal(payload.gunTime, '03:30:00')
  assert.equal('totalOverall' in payload, false)
  assert.equal('rankOverallNet' in payload, false)
})

test('已有成绩时导入合并进编辑表单并标记 dirty，保存时提交 sourceUrl 与候选字段', async (t) => {
  const record = { ...baseRecord, sourceUrl: '', source: 'manual', verified: true }
  const ui = await setup(t, {
    logged: true,
    initial: [record],
    isTrail: true,
    requestImpl: async () => ({
      ok: true,
      parsed: true,
      sourceUrl: SAMPLE_URL,
      host: 'example.com',
      candidates: [
        { field: 'netTime', label: '净成绩', value: '04:00:00' },
        { field: 'bibNo', label: '参赛号码', value: 'B9' },
        { field: 'rankOverall', label: '总名次', value: '8' },
      ],
    }),
  })
  await ui.click(document.querySelector('[data-result-import-trigger]'))
  await readUrl(ui, SAMPLE_URL)
  await ui.click(ui.findButton('填入表单', document.querySelector('.result-import-panel')))
  const editingCard = document.querySelector('.personal-result-card-editing')
  assert.ok(editingCard)
  assert.equal(document.querySelector('form.personal-result-form').getAttribute('aria-label'), '编辑成绩')
  assert.equal(document.getElementById('result-source-url').value, SAMPLE_URL)
  assert.equal(document.getElementById('result-bib').value, 'B9')
  assert.equal(document.getElementById('result-net-time').value, '4:00:00')
  assert.equal(document.getElementById('result-rankOverall').value, '8')

  await submitResultForm()
  await ui.flush()
  assert.equal(ui.calls.update.length, 1)
  const [id, submittedForm, isTrailArg, raceTypeArg, payload] = ui.calls.update[0]
  assert.equal(id, '1')
  assert.equal(isTrailArg, true)
  assert.equal(raceTypeArg, 'trail')
  assert.equal(submittedForm.sourceUrl, SAMPLE_URL)
  assert.equal(payload.sourceUrl, SAMPLE_URL)
  assert.equal(payload.netTime, '04:00:00')
  assert.equal(payload.bibNo, 'B9')
  assert.equal(payload.rankOverall, 8)
  assert.equal(payload.expectedUpdatedAt, 'v1')
})

test('解析失败：展示降级文案并保留来源链接，改为手动填写后保存带 sourceUrl', async (t) => {
  const ui = await setup(t, {
    logged: true,
    initial: [],
    isTrail: false,
    requestImpl: async () => ({
      ok: false,
      parsed: false,
      code: 'parse_failed',
      error: PARSE_FAILED,
      sourceUrl: SAMPLE_URL,
      host: 'example.com',
      candidates: [],
    }),
  })
  await ui.click(document.querySelector('[data-result-import-trigger]'))
  await readUrl(ui, SAMPLE_URL)
  const alert = document.querySelector('.result-import-error')
  assert.ok(alert)
  assert.equal(alert.getAttribute('role'), 'alert')
  assert.equal(alert.textContent, PARSE_FAILED)
  assert.equal(document.getElementById('result-import-url').value, SAMPLE_URL)

  await ui.click(ui.findButton('改为手动填写', document.querySelector('.result-import-panel')))
  assert.equal(document.querySelector('.result-import-panel'), null)
  const form = document.querySelector('form.personal-result-form')
  assert.ok(form)
  assert.equal(document.getElementById('result-source-url').value, SAMPLE_URL)
  const notice = document.querySelector('.personal-result-source-notice')
  assert.ok(notice)
  assert.equal(notice.getAttribute('role'), 'status')
  assert.equal(notice.textContent, PARSE_FAILED)

  await type(document.getElementById('result-bib'), 'C12')
  await type(document.getElementById('result-net-time'), '2:30:00')
  await submitResultForm()
  await ui.flush()
  assert.equal(ui.calls.create.length, 1)
  const [submittedForm, isTrailArg] = ui.calls.create[0]
  assert.equal(isTrailArg, false)
  assert.equal(submittedForm.sourceUrl, SAMPLE_URL)
  assert.equal(submittedForm.bibNo, 'C12')
  assert.equal(submittedForm.netTime, '2:30:00')
  assert.equal(results.payloadFromForm(submittedForm, false, 'marathon').sourceUrl, SAMPLE_URL)
})

test('读取失败：保留 URL，429 附分钟数，401 提供重新登录，可改 URL 重试或改为手动填写', async (t) => {
  let respond = 'rate'
  const ui = await setup(t, {
    logged: true,
    initial: [],
    isTrail: true,
    requestImpl: async () => {
      if (respond === 'rate') {
        const error = new Error('操作过于频繁，请稍后再试。')
        error.status = 429
        error.code = 'rate_limited'
        error.retryAfterSeconds = 125
        throw error
      }
      if (respond === 'login') {
        const error = new Error('请先登录')
        error.status = 401
        throw error
      }
      throw new Error('页面抓取超时，请稍后再试。')
    },
  })
  await ui.click(document.querySelector('[data-result-import-trigger]'))
  await readUrl(ui, SAMPLE_URL)
  assert.match(document.querySelector('.result-import-error').textContent, /约 3 分钟后再试/)
  assert.equal(document.getElementById('result-import-url').value, SAMPLE_URL)
  assert.ok(ui.findButton('改为手动填写', document.querySelector('.result-import-panel')))
  assert.equal(ui.requests.length, 1)

  respond = 'other'
  await type(document.getElementById('result-import-url'), 'https://www.other.example.org/score')
  await ui.click(ui.findButton('读取', document.querySelector('.result-import-panel')))
  await ui.flush()
  assert.equal(ui.requests.length, 2)
  assert.deepEqual(ui.requests[1], ['results/import-url', 'POST', { url: 'https://www.other.example.org/score', raceId: 'race' }])
  assert.equal(document.querySelector('.result-import-error').textContent, '页面抓取超时，请稍后再试。')

  respond = 'login'
  await ui.click(ui.findButton('读取', document.querySelector('.result-import-panel')))
  await ui.flush()
  assert.equal(document.querySelector('.result-import-error').textContent, '登录已失效，请重新登录后再试。')
  assert.equal(ui.findButton('改为手动填写', document.querySelector('.result-import-panel')), undefined)
  const relogin = ui.findButton('重新登录', document.querySelector('.result-import-panel'))
  assert.ok(relogin)
  await ui.click(relogin)
  assert.equal(ui.calls.login, 1)

  respond = 'other'
  await ui.click(ui.findButton('读取', document.querySelector('.result-import-panel')))
  await ui.flush()
  await ui.click(ui.findButton('改为手动填写', document.querySelector('.result-import-panel')))
  assert.equal(document.getElementById('result-source-url').value, 'https://www.other.example.org/score')
  assert.ok(document.querySelector('.personal-result-source-notice'))
})

test('手填表单来源链接：非法 URL 即时提示且提交被拦截，合法值提交带 sourceUrl，编辑清空提交空串', async (t) => {
  const ui = await setup(t, { logged: true, initial: [], isTrail: true })
  await ui.click(document.querySelector('[data-result-create-trigger]'))
  const input = document.getElementById('result-source-url')
  assert.ok(input)
  assert.equal(input.getAttribute('inputMode'), 'url')
  assert.equal(input.getAttribute('placeholder'), '可选，原成绩页链接')
  assert.equal(document.querySelector('label[for="result-source-url"]').textContent, '来源链接')
  assert.equal(document.querySelector('.personal-result-field-hint'), null)
  assert.equal(document.getElementById('result-source-url-hint'), null)
  assert.equal(input.getAttribute('aria-describedby'), null)

  await type(input, 'ftp://example.com/results')
  const fieldError = document.getElementById('result-source-url-error')
  assert.ok(fieldError)
  assert.equal(fieldError.getAttribute('role'), 'alert')
  assert.equal(fieldError.textContent, '请输入以 http:// 或 https:// 开头的有效链接。')
  assert.equal(input.getAttribute('aria-invalid'), 'true')
  assert.equal(input.getAttribute('aria-describedby'), 'result-source-url-error')
  await submitResultForm()
  await ui.flush()
  assert.equal(ui.calls.create.length, 0)
  assert.equal(document.activeElement, input)
  assert.match(document.querySelector('.personal-result-error-summary').textContent, /请输入以 http:\/\/ 或 https:\/\/ 开头的有效链接/)

  await type(input, `https://example.com/${'a'.repeat(500)}`)
  assert.equal(document.getElementById('result-source-url-error').textContent, '链接不能超过 500 个字符。')
  await submitResultForm()
  await ui.flush()
  assert.equal(ui.calls.create.length, 0)

  await type(input, `  ${SAMPLE_URL} `)
  assert.equal(document.getElementById('result-source-url-error'), null)
  await submitResultForm()
  await ui.flush()
  assert.equal(ui.calls.create.length, 1)
  assert.equal(ui.calls.create[0][0].sourceUrl.trim(), SAMPLE_URL)
  assert.equal(results.payloadFromForm(ui.calls.create[0][0], true, 'trail').sourceUrl, SAMPLE_URL)
  await ui.flush()
  assert.equal(document.querySelector('form.personal-result-form'), null)

  // 编辑态：清空来源链接 → dirty 提交 sourceUrl: ''
  const editUi = await setup(t, {
    logged: true,
    isTrail: true,
    initial: [{ ...baseRecord, sourceUrl: SAMPLE_URL, source: 'web_import', verified: false }],
  })
  await editUi.click(document.querySelector('[data-result-top-edit]'))
  const editInput = document.getElementById('result-source-url')
  assert.equal(editInput.value, SAMPLE_URL)
  await type(editInput, '')
  await submitResultForm()
  await editUi.flush()
  assert.equal(editUi.calls.update.length, 1)
  const [, submittedForm, , , payload] = editUi.calls.update[0]
  assert.equal(submittedForm.sourceUrl, '')
  assert.equal(payload.sourceUrl, '')
  assert.equal(payload.expectedUpdatedAt, 'v1')
})

test('查看态：来源域名链接、待验证标记、AI 识别与 manual 无链接不展示来源行', async (t) => {
  const records = [
    { ...baseRecord, id: 'a', raceName: '网页导入赛', sourceUrl: SAMPLE_URL, source: 'web_import', sourceNote: 'example.com · 2026-01-01', verified: false },
    { ...baseRecord, id: 'b', raceName: '手动赛', sourceUrl: '', source: 'manual', sourceNote: '', verified: false },
    { ...baseRecord, id: 'c', raceName: 'AI 识别赛', sourceUrl: '', source: 'ai_import', sourceNote: '赛事官网', verified: true },
    { ...baseRecord, id: 'd', raceName: '非法链接赛', sourceUrl: 'javascript:alert(1)', source: 'web_import', sourceNote: '', verified: false },
    { ...baseRecord, id: 'e', raceName: '已核验赛', sourceUrl: 'https://results.example.org/r/9', source: 'web_import', sourceNote: '', verified: true },
  ]
  const ui = await setup(t, { logged: true, initial: records, isTrail: true })
  await ui.flush()
  const card = (name) => [...document.querySelectorAll('.personal-result-card')].find((node) => node.querySelector('h3')?.textContent === name)

  const webCard = card('网页导入赛')
  const link = webCard.querySelector('.personal-result-source a')
  assert.ok(link)
  assert.equal(link.getAttribute('href'), SAMPLE_URL)
  assert.equal(link.getAttribute('target'), '_blank')
  assert.equal(link.getAttribute('rel'), 'noopener noreferrer')
  assert.equal(link.getAttribute('title'), SAMPLE_URL)
  assert.equal(link.getAttribute('aria-label'), `来源：example.com（${SAMPLE_URL}）`)
  assert.match(link.textContent, /来源：example\.com/)
  const pendingPill = webCard.querySelector('.personal-result-source .pill.warn')
  assert.ok(pendingPill)
  assert.equal(pendingPill.textContent, '待验证')
  assert.equal(webCard.querySelectorAll('.personal-result-source .pill').length, 1)

  const manualCard = card('手动赛')
  assert.equal(manualCard.querySelector('.personal-result-source'), null)
  assert.equal(manualCard.textContent.includes('待验证'), false)
  assert.equal(manualCard.textContent.includes('来源'), false)

  const aiCard = card('AI 识别赛')
  const aiSource = aiCard.querySelector('.personal-result-source')
  assert.ok(aiSource)
  assert.equal(aiSource.querySelector('a'), null)
  assert.match(aiSource.textContent, /来源：AI 识别（赛事官网）/)
  assert.equal(aiSource.querySelector('.pill'), null)

  const badCard = card('非法链接赛')
  const badSource = badCard.querySelector('.personal-result-source')
  assert.ok(badSource)
  assert.equal(badSource.querySelector('a'), null)
  assert.match(badSource.textContent, /来源：成绩页导入/)
  assert.equal(badSource.querySelector('.pill.warn').textContent, '待验证')

  const verifiedCard = card('已核验赛')
  assert.ok(verifiedCard.querySelector('.personal-result-source a'))
  assert.equal(verifiedCard.querySelector('.pill.warn'), null)
})

test('样式与源码契约：双主题可读、窄桌面换行不溢出、无新入口路由', () => {
  assert.match(css, /\.result-import-panel \{[\s\S]*?min-width: 0;[\s\S]*?background: var\(--surface\)/)
  assert.match(css, /\.result-import-actions \{ display: flex;[^}]*flex-wrap: wrap/)
  assert.match(css, /\.result-import-candidate \{[\s\S]*?flex-wrap: wrap;[\s\S]*?min-width: 0;/)
  assert.match(css, /\.result-import-candidate input\[type="checkbox"\] \{ width: 16px; height: 16px; flex: none;[\s\S]*?accent-color: var\(--primary\)/)
  assert.match(css, /\.result-import-candidate-value \{[^}]*overflow-wrap: anywhere \}/)
  assert.match(css, /\.personal-result-source \{[\s\S]*?flex-wrap: wrap;[\s\S]*?min-width: 0;/)
  assert.match(css, /\.personal-result-source-link \{[^}]*overflow-wrap: anywhere;/)
  assert.match(css, /\.personal-result-source-link:focus-visible \{ outline: 2px solid var\(--focus-color\)/)
  assert.match(css, /\.pill\.warn \{ background: var\(--amber-bg\); color: var\(--amber\)/)
  assert.match(css, /\.personal-result-source-field \{ grid-column: 1 \/ -1 \}/)
  assert.match(theme, /\[data-theme="trail"\] \.pill\.warn \{ background: var\(--amber-bg\); color: var\(--amber\)/)
  assert.match(theme, /\[data-theme="trail"\] \.result-import-panel \{ background: var\(--card\); border-color: var\(--line\)/)
  assert.match(theme, /\[data-theme="trail"\] \.result-import-candidate \{ background: var\(--paper\); border-color: var\(--line\)/)
  assert.match(theme, /\[data-theme="trail"\] \.personal-result-source-link \{ color: var\(--primary\) \}/)
  assert.match(theme, /\[data-theme="trail"\] \.result-import-error \{ background: var\(--trail-status-red-bg\); color: var\(--trail-status-red\) \}/)

  // 双主题下「待验证」与来源链接对比度 ≥ 4.5:1
  const luminance = (hex) => {
    const value = hex.replace('#', '')
    const channels = [0, 2, 4].map((index) => parseInt(value.slice(index, index + 2), 16) / 255)
      .map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
  }
  const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (hi + 0.05) / (lo + 0.05)
  }
  assert.ok(contrast('#B45309', '#FEF3C7') >= 4.5)
  assert.ok(contrast('#9A4E12', '#F3E1CB') >= 4.5)
  assert.ok(contrast('#2563EB', '#FFFFFF') >= 4.5)
  assert.ok(contrast('#163E2E', '#FBF8F1') >= 4.5)

  assert.match(resultsSection, /data-result-import-trigger/)
  assert.match(resultsSection, /<ResultSourceImport\s+raceId=\{item\.raceId\}/)
  assert.match(resultsSection, /onApply=\{applyImport\}/)
  assert.match(resultsSection, /onManual=\{applyManualSource\}/)
  assert.match(resultsSection, /onLogin=\{openLogin\}/)
  assert.match(resultsSection, /const sourceInfo = resultSourceMeta\(record\)/)
  assert.match(resultsSection, /target="_blank"[\s\S]*?rel="noopener noreferrer"/)
  assert.match(formSection, /id="result-source-url"/)
  assert.match(formSection, /htmlFor="result-source-url">来源链接</)
  assert.match(formSection, /inputMode="url"/)
  assert.match(importComponentSource, /request\('results\/import-url', 'POST', \{ url: trimmed, raceId \}\)/)
  assert.equal(detailSource.includes('/#results'), false)
  assert.equal(importComponentSource.includes('#results'), false)
  assert.match(resultsSection, /className="btn"\s+disabled=\{saving\}\s+onClick=\{\(\) => \{ if \(!busy\.current\) setImportOpen\(true\) \}\}\s+data-result-import-trigger/)
})
