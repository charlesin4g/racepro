import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import React, { useEffect, useId, useRef, useState } from 'react'
import { act, create } from 'react-test-renderer'
import * as results from '../src/data/results.js'
import * as draft from '../src/data/resultDraft.js'
import * as presentation from '../src/data/resultPresentation.js'
import * as splitUtils from '../src/data/resultSplits.js'
import * as gpx from '../src/data/gpx.js'
import * as resultSource from '../src/data/resultSource.js'
import * as gear from '../src/data/gear.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const source = readFileSync(new URL('../src/pages/MyRaceDetail.jsx', import.meta.url), 'utf8')
const code = transformSync(source.slice(source.indexOf('function OfficialHint'), source.indexOf('function RacePhotos')), { loader: 'jsx' }).code
const trackSplitsCode = transformSync(
  readFileSync(new URL('../src/components/TrackSplits.jsx', import.meta.url), 'utf8')
    .replace(/import\s+[\s\S]*?\sfrom\s+['"][^'"]+['"]\s*;?/g, '')
    .replace('export default function TrackSplits', 'function TrackSplits'),
  { loader: 'jsx' },
).code
const TrackSplits = new Function(
  'React',
  'formatSplitDuration', 'formatSplitElevation', 'formatSplitLabel', 'formatSplitMeters', 'formatSplitPace', 'normalizeSplits', 'splitsUnavailableMessage',
  `${trackSplitsCode}; return TrackSplits`,
)(
  React,
  splitUtils.formatSplitDuration, splitUtils.formatSplitElevation, splitUtils.formatSplitLabel,
  splitUtils.formatSplitMeters, splitUtils.formatSplitPace, splitUtils.normalizeSplits, splitUtils.splitsUnavailableMessage,
)
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b }); return { promise, resolve, reject } }
const file = { name: 'run.gpx', size: 100, type: 'application/gpx+xml' }
const base = { id: '1', raceId: 'race', raceName: '赛事', raceType: 'trail', eventDate: '2026-01-01', status: 'finished', updatedAt: 'v1', notes: '', netDistanceKm: 5, elevationGainM: 200, elevationLossM: 180, trackKey: 'old', trackName: 'old.gpx' }
const uploaded = { ...base, updatedAt: 'v2', trackKey: 'new', trackName: 'run.gpx', netDistanceKm: 12 }
const response = { result: uploaded, backfill: { status: 'partial', fields: { netDistanceKm: { updated: true }, elevationGainM: { updated: false, message: '海拔不足' }, elevationLossM: { updated: false, message: '海拔不足' } }, warnings: [] } }
const splitPayload = (items) => ({
  available: true,
  reason: null,
  items: items || [
    { index: 1, isTail: false, distanceM: 1000, durationSec: 298, paceSecPerKm: 298, cumulativeElevationGainM: 12, elevationM: 105.4 },
    { index: 2, isTail: true, distanceM: 650, durationSec: 210, paceSecPerKm: 323, cumulativeElevationGainM: 20, elevationM: null },
  ],
})
const fullBackfill = { status: 'updated', fields: { netDistanceKm: { updated: true }, elevationGainM: { updated: true }, elevationLossM: { updated: true } }, warnings: [] }
async function setup(initial = [], overrides = {}) {
  globalThis.window = { confirm: () => true }
  const api = { logged: true, list: async () => initial, create: async () => ({ ...base, trackKey: '', trackName: '' }), upload: async () => response, update: async () => ({}), remove: async () => ({}), removeTrack: async () => ({ result: { ...base, trackKey: '', trackName: '', updatedAt: 'v2' } }), fetchSplits: async () => null, ...overrides }
  const names = ['React','Link','useEffect','useId','useRef','useState','useApp','createResult','deleteResult','deleteResultTrack','emptyResultForm','fetchResultTrackSplits','fetchResults','resultStatusMeta','resultFormFromRecord','trackFileUrl','updateResult','uploadResultTrack','TRACK_ACCEPT','TRACK_CONTENT_TYPES','trackMapUrl','hasResultValue','rankMetrics','ROAD_RANK_GROUPS','TRAIL_RANK_GROUPS','validateRankFields','officialStatsForGroup','TRACK_FIELDS','backfillMessage','creationPayload','dirtyPayload','mergeConflict','Dropdown','ResultTimePicker','TrackMap','TrackSplits','TrailProfileChart','ConfirmDialog','ResultSourceImport','PersonalPercentile','RaceReviewSection','validateSourceUrl','resultSourceMeta','normalizeSourceUrl','IconAlert','IconCalendar','IconChevronDown','IconChevronRight','IconClock','IconDownload','IconEdit','IconExpand','IconMountain','IconPlus','IconRoute','IconTrash','IconInfo','IconTrophy','fetchResultsSummary','formatSummaryTime','recommendStandardGroup','resultSourceLabel','standardGroupLabel','STANDARD_GROUPS','listGear','gearItemsFrom','gearNameForRecord','gearSelectValue','gearSelectOptions']
  const Icon = () => null
  const ConfirmDialog = ({ open, confirmLabel = '确认', cancelLabel = '取消', onConfirm, onCancel }) => (
    open ? React.createElement(
      'div',
      { role: 'alertdialog' },
      React.createElement('button', { type: 'button', onClick: onCancel }, cancelLabel),
      React.createElement('button', { type: 'button', onClick: onConfirm }, confirmLabel),
    ) : null
  )
  const TrackMapStub = (props) => React.createElement('div', { 'data-track-map': props.trackUrl || '', 'data-track-name': props.trackName || '' })
  const LinkStub = ({ to, children, ...rest }) => React.createElement('a', { href: to, ...rest }, children)
  const vals = [React,LinkStub,useEffect,useId,useRef,useState,() => ({ openLogin(){}, isLoggedIn:api.logged, session:{ loading:false } }), (...a)=>api.create(...a),(...a)=>api.remove(...a),(...a)=>api.removeTrack(...a),results.emptyResultForm,(...a)=>api.fetchSplits(...a),(...a)=>api.list(...a),results.resultStatusMeta,results.resultFormFromRecord,results.trackFileUrl,(...a)=>api.update(...a),(...a)=>api.upload(...a),results.TRACK_ACCEPT,results.TRACK_CONTENT_TYPES,gpx.trackMapUrl,presentation.hasResultValue,presentation.rankMetrics,presentation.ROAD_RANK_GROUPS,presentation.TRAIL_RANK_GROUPS,presentation.validateRankFields,()=>({}),draft.TRACK_FIELDS,draft.backfillMessage,draft.creationPayload,draft.dirtyPayload,draft.mergeConflict,()=>null,()=>null,TrackMapStub,TrackSplits,()=>null,ConfirmDialog,()=>null,()=>null,()=>null,resultSource.validateSourceUrl,resultSource.resultSourceMeta,resultSource.normalizeSourceUrl,...Array(13).fill(Icon),Icon,async()=>({totals:{results:0,finished:0},groups:[]}),results.formatSummaryTime,results.recommendStandardGroup,results.resultSourceLabel,results.standardGroupLabel,results.STANDARD_GROUPS,async()=>({items:[]}),gear.gearItemsFrom,gear.gearNameForRecord,gear.gearSelectValue,gear.gearSelectOptions]
  const RaceResults = new Function(...names, `${code}; return RaceResults`)(...vals)
  let renderer
  await act(async () => { renderer = create(React.createElement(RaceResults, { item:{raceId:'race',name:'赛事',date:'2026-01-01',type:'trail'}, liveRace:null, groups:[] })) })
  await act(async () => { await Promise.resolve() })
  const root = renderer.root
  const button = (text) => root.findAllByType('button').find((n) => n.children.some((c) => typeof c === 'string' && c.includes(text)))
  const choose = () => root.findAllByType('input').find((n) => n.props.type === 'file')
  const input = (id) => root.findAllByType('input').find((n) => n.props.id === id)
  const text = () => JSON.stringify(renderer.toJSON())
  const click = async (node) => act(async () => { node.props.onClick() })
  // 轨迹卡片默认收起：展开当前卡片的「展开」按钮，使上传入口/地图/分段可见。
  const expand = async () => {
    const toggle = root.findAll((n) => typeof n.props?.className === 'string' && n.props.className.includes('track-card-toggle'))
      .find((n) => n.props['aria-expanded'] === false)
    if (toggle) await act(async () => { toggle.props.onClick({ stopPropagation() {} }) })
  }
  return { api, root, renderer, button, choose, input, text, click, expand }
}

test('new upload creates once, failed retries reuse record and cancellation refreshes', async () => {
  const t = await setup(); await t.click(t.button('记录成绩')); await t.expand()
  const gate = deferred(); let creations = 0, uploads = 0
  t.api.create = async () => { creations++; return gate.promise }
  t.api.upload = async (id) => { assert.equal(id, '1'); uploads++; throw Error('网络错误') }
  await act(async () => { t.choose().props.onChange({target:{files:[file],value:''}}); t.choose().props.onChange({target:{files:[file],value:''}}) })
  assert.equal(creations, 1)
  await act(async () => { gate.resolve({ ...base, trackKey:'',trackName:'' }); await gate.promise })
  assert.equal(uploads, 1); assert.match(t.text(), /成绩已创建，但轨迹未上传/)
  const drop = t.root.findAll((n) => typeof n.props.onDrop === 'function')[0]
  await act(async () => { drop.props.onDrop({preventDefault(){},dataTransfer:{files:[file]}}) })
  assert.equal(creations, 1); assert.equal(uploads, 2); assert.match(t.text(), /不会重复创建成绩/)
  t.api.list = async () => [{...base,trackKey:'',trackName:''}]
  await t.click(t.button('取消')); assert.equal(t.choose(), undefined); assert.match(t.text(), /赛事/)
})

test('edit upload preserves unrelated draft, overwrites backfill and saves only dirty fields', async () => {
  const t = await setup([base]); await t.click(t.button('修正成绩')); await t.expand()
  await act(async () => { t.input('result-bib').props.onChange({target:{value:'A123'}}); t.input('result-net-distance').props.onChange({target:{value:'8'}}) })
  await act(async () => { t.choose().props.onChange({target:{files:[file],value:''}}) })
  assert.equal(t.input('result-net-distance').props.value, 12); assert.equal(t.input('result-bib').props.value, 'A123'); assert.match(t.text(), /海拔不足/)
  let payload; t.api.update = async (...args) => { payload = args[4] }
  await act(async () => { t.root.findByType('form').props.onSubmit({preventDefault(){}}) })
  assert.deepEqual(payload, { bibNo: 'A123', expectedUpdatedAt: 'v2' })
  assert.equal('notes' in payload, false)
})

test('conflict retains dirty draft and updates clean fields before retry', async () => {
  const t = await setup([base]); await t.click(t.button('修正成绩')); await t.expand()
  await act(async () => { t.input('result-bib').props.onChange({target:{value:'A123'}}) })
  let calls = 0, sent
  t.api.update = async (...args) => { calls++; sent=args[4]; if(calls===1) throw Object.assign(Error('冲突'),{code:'conflict',current:{...base,updatedAt:'v3',netDistanceKm:33,bibNo:'B999',notes:'远端备注'}}) }
  await act(async () => { t.root.findByType('form').props.onSubmit({preventDefault(){}}) })
  assert.equal(t.input('result-bib').props.value, 'A123'); assert.equal(t.input('result-net-distance').props.value, 33); assert.match(t.text(), /再次保存/); assert.doesNotMatch(t.text(), /远端备注/)
  await act(async () => { t.root.findByType('form').props.onSubmit({preventDefault(){}}) }); assert.deepEqual(sent,{bibNo:'A123',expectedUpdatedAt:'v3'})
})

test('upload blocks save and duplicate uploads until settled', async () => {
  const t = await setup([base]); await t.click(t.button('修正成绩')); await t.expand()
  const gate=deferred(); let uploads=0, updates=0; t.api.upload=async()=>{uploads++;return gate.promise}; t.api.update=async()=>{updates++}
  await act(async()=>{ t.choose().props.onChange({target:{files:[file],value:''}}) })
  assert.equal(t.choose().props.disabled,true)
  await act(async()=>{ t.choose().props.onChange({target:{files:[file],value:''}}); t.root.findByType('form').props.onSubmit({preventDefault(){}}) })
  assert.equal(uploads,1); assert.equal(updates,0)
  await act(async()=>{gate.resolve(response); await gate.promise})
})


test('delete preserves values and blocks editing while request is pending', async () => {
  const t = await setup([base]); const gate=deferred(); let calls=0
  await t.click(t.button('修正成绩')); await t.expand()
  t.api.removeTrack=async()=>{calls++;return gate.promise}
  const del=t.root.findByProps({'aria-label':'删除轨迹文件'})
  await act(async()=>{del.props.onClick({ stopPropagation() {} })})
  assert.equal(calls,0)
  assert.equal(t.root.findAllByProps({ role: 'alertdialog' }).length,1)
  await act(async()=>{t.button('确认删除轨迹').props.onClick()})
  assert.equal(calls,1)
  const deleting=t.root.findByProps({'aria-label':'删除轨迹文件'})
  assert.equal(deleting.props.disabled,true)
  assert.equal(t.choose().props.disabled,true)
  await act(async()=>{deleting.props.onClick({ stopPropagation() {} })}); assert.equal(calls,1)
  await act(async()=>{gate.resolve({result:{...base,trackKey:'',trackName:'',updatedAt:'v2'}});await gate.promise})
  assert.equal(t.input('result-net-distance').props.value, 5)
  assert.equal(t.input('result-elevation-gain').props.value, 200)
  assert.equal(t.input('result-elevation-loss').props.value, 180)
  assert.equal(t.root.findAllByProps({'aria-label':'删除轨迹文件'}).length,0)
  assert.match(t.text(), /尚未上传轨迹/)
  t.api.list = async () => [{ ...base, trackKey: '', trackName: '', updatedAt: 'v2' }]
  await t.click(t.button('取消'))
  assert.match(t.text(), /200/); assert.match(t.text(), /180/)
  assert.equal(t.choose(), undefined)
  assert.equal(t.root.findAllByProps({'aria-label':'删除轨迹文件'}).length,0)
})

test('late list response is discarded after logout', async () => {
  const t=await setup([base]); await t.click(t.button('修正成绩')); await t.expand()
  const gate=deferred(); t.api.list=async()=>gate.promise
  await t.click(t.button('取消'))
  t.api.logged=false
  await act(async()=>{t.renderer.update(React.createElement(t.renderer.root.type,{item:{raceId:'race',name:'赛事',date:'2026-01-01',type:'trail'},liveRace:null,groups:[]}))})
  await act(async()=>{gate.resolve([{...base,raceName:'过期记录'}]);await gate.promise})
  assert.doesNotMatch(t.text(),/过期记录/); assert.match(t.text(),/登录后才能查看/)
})

test('successful upload with backfill error preserves values and says track succeeded', async () => {
  const t=await setup([base]); await t.click(t.button('修正成绩')); await t.expand()
  t.api.upload=async()=>({result:{...base,trackName:'new.gpx',trackKey:'new',updatedAt:'v2'},backfill:{status:'error',fields:{},warnings:[{field:'elevationGainM',message:'计算失败'}]}})
  await act(async()=>{t.choose().props.onChange({target:{files:[file],value:''}})})
  assert.equal(t.input('result-net-distance').props.value,5); assert.equal(t.input('result-elevation-gain').props.value,200)
  assert.match(t.text(),/轨迹已上传，但数值计算失败/); assert.match(t.text(),/净爬升：计算失败/)
})

test('zero distance and excessive elevation warnings leave old values intact', async () => {
  for (const reason of ['距离为零','距离四舍五入为零','距离超限','爬升超限','无轨迹点']) {
    const t=await setup([base]); await t.click(t.button('修正成绩')); await t.expand()
    t.api.upload=async()=>({result:{...base,trackName:'new.gpx',trackKey:'new',updatedAt:'v2'},backfill:{status:'none',fields:Object.fromEntries(draft.TRACK_FIELDS.map((field)=>[field,{updated:false,message:reason}])),warnings:[]}})
    await act(async()=>{t.choose().props.onChange({target:{files:[file],value:''}})})
    assert.equal(t.input('result-net-distance').props.value,5); assert.equal(t.input('result-elevation-gain').props.value,200); assert.match(t.text(),new RegExp(reason))
    await act(async()=>t.renderer.unmount())
  }
})

test('unknown create outcome prevents new automatic creation', async () => {
  const t=await setup(); await t.click(t.button('记录成绩')); await t.expand(); let count=0
  t.api.create=async()=>{count++;throw Object.assign(Error('创建结果未知'),{uncertain:true})}
  await act(async()=>{t.choose().props.onChange({target:{files:[file],value:''}})})
  await act(async()=>{t.choose().props.onChange({target:{files:[file],value:''}});t.root.findByType('form').props.onSubmit({preventDefault(){}})})
  assert.equal(count,1); assert.match(t.text(),/创建结果未知/)
})

test('oversized or wrong-type file is rejected locally for both selection and drop, without calling create or upload', async () => {
  const t = await setup([base]); await t.click(t.button('修正成绩')); await t.expand()
  let creations = 0, uploads = 0
  t.api.create = async () => { creations++; return base }
  t.api.upload = async () => { uploads++; return response }
  const big = { name: 'huge.gpx', size: 8 * 1024 * 1024 + 1, type: 'application/gpx+xml' }
  await act(async () => { t.choose().props.onChange({ target: { files: [big], value: '' } }) })
  assert.match(t.text(), /不超过 8 MB/); assert.equal(uploads, 0)
  const wrongType = { name: 'notes.txt', size: 10, type: 'text/plain' }
  await act(async () => { t.choose().props.onChange({ target: { files: [wrongType], value: '' } }) })
  assert.match(t.text(), /不超过 8 MB/); assert.equal(uploads, 0)
  const drop = t.root.findAll((n) => typeof n.props.onDrop === 'function')[0]
  await act(async () => { drop.props.onDrop({ preventDefault(){}, dataTransfer: { files: [big] } }) })
  assert.match(t.text(), /不超过 8 MB/); assert.equal(uploads, 0); assert.equal(creations, 0)
})

test('gpx with empty or octet-stream MIME is accepted for selection and drop upload', async () => {
  const t = await setup([base]); await t.click(t.button('修正成绩')); await t.expand()
  let uploads = 0
  t.api.upload = async () => { uploads++; return response }
  for (const [name, type] of [['run.gpx', ''], ['run.gpx', 'application/octet-stream']]) {
    const file = { name, size: 100, type }
    await act(async () => { t.choose().props.onChange({ target: { files: [file], value: '' } }) })
  }
  const drop = t.root.findAll((n) => typeof n.props.onDrop === 'function')[0]
  await act(async () => { drop.props.onDrop({ preventDefault(){}, dataTransfer: { files: [{ name: 'drop.gpx', size: 100, type: 'application/octet-stream' }] } }) })
  assert.equal(uploads, 3)
  assert.doesNotMatch(t.text(), /不超过 8 MB/)
})

test('stale upload response is discarded after navigating to a different race before it resolves', async () => {
  const t = await setup([base]); await t.click(t.button('修正成绩')); await t.expand()
  const gate = deferred()
  t.api.upload = async () => gate.promise
  await act(async () => { t.choose().props.onChange({ target: { files: [file], value: '' } }) })
  t.api.list = async () => []
  await act(async () => { t.renderer.update(React.createElement(t.renderer.root.type, { item: { raceId: 'other-race', name: '另一赛事', date: '2026-02-01', type: 'trail' }, liveRace: null, groups: [] })) })
  await act(async () => { gate.resolve({ ...response, result: { ...response.result, trackName: '过期轨迹.gpx', trackKey: 'stale' } }); await gate.promise })
  assert.doesNotMatch(t.text(), /过期轨迹/)
})

test('stale delete-track response is discarded after navigating to a different race before it resolves', async () => {
  const t = await setup([base])
  await t.click(t.button('修正成绩')); await t.expand()
  const gate = deferred()
  t.api.removeTrack = async () => gate.promise
  const del = t.root.findByProps({ 'aria-label': '删除轨迹文件' })
  await act(async () => { del.props.onClick({ stopPropagation() {} }) })
  await act(async () => { t.button('确认删除轨迹').props.onClick() })
  t.api.list = async () => []
  await act(async () => { t.renderer.update(React.createElement(t.renderer.root.type, { item: { raceId: 'other-race', name: '另一赛事', date: '2026-02-01', type: 'trail' }, liveRace: null, groups: [] })) })
  await act(async () => { gate.resolve({ result: { ...base, trackKey: '', trackName: '', updatedAt: 'stale' } }); await gate.promise })
  assert.doesNotMatch(t.text(), /old\.gpx/); assert.doesNotMatch(JSON.stringify(t.renderer.toJSON()), /"old"/)
})

test('saved track fetches splits once and renders them under the map in view and edit; no track does not request', async () => {
  const calls = []
  const withoutTrack = { ...base, id: '2', trackKey: '', trackName: '' }
  const t = await setup([base, withoutTrack], {
    fetchSplits: async (id) => { calls.push(id); return splitPayload() },
  })
  assert.deepEqual(calls, ['1'])
  await t.expand()
  let text = t.text()
  assert.match(text, /每公里分段/)
  assert.match(text, /第 1 公里/)
  assert.match(text, /04:58/)
  assert.match(text, /4'58\\?"\/km/)
  assert.match(text, /尾段 0\.65 公里/)
  assert.match(text, /5'23\\?"\/km/)
  assert.match(text, /105 m/)
  assert.match(text, /—/)
  assert.match(text, /data-track-name":"old\.gpx/)
  await t.click(t.button('修正成绩')); await t.expand()
  text = t.text()
  assert.equal(calls.length, 1)
  assert.match(text, /第 1 公里/)
  assert.match(text, /data-track-name":"old\.gpx/)
  assert.equal(t.root.findAllByType('table').length, 1)
})

test('upload response splits replace saved splits immediately and stale splits response is ignored', async () => {
  let resolveOld
  const oldGate = new Promise((resolve) => { resolveOld = resolve })
  const calls = []
  const t = await setup([base], { fetchSplits: async (id) => { calls.push(id); return oldGate } })
  await t.click(t.button('修正成绩')); await t.expand()
  const freshSplits = splitPayload([{ index: 1, isTail: false, distanceM: 1000, durationSec: 300, paceSecPerKm: 300, cumulativeElevationGainM: 5, elevationM: 99 }])
  t.api.upload = async () => ({ result: uploaded, backfill: fullBackfill, splits: freshSplits })
  await act(async () => { t.choose().props.onChange({ target: { files: [file], value: '' } }) })
  assert.match(t.text(), /05:00/)
  assert.match(t.text(), /5'00\\?"\/km/)
  assert.doesNotMatch(t.text(), /04:58/)
  assert.match(t.text(), /data-track-name":"run\.gpx/)
  assert.equal(calls.length, 1)
  await act(async () => { resolveOld(splitPayload()); await oldGate })
  assert.match(t.text(), /05:00/)
  assert.doesNotMatch(t.text(), /04:58/)
  assert.doesNotMatch(t.text(), /轨迹已上传/)
})

test('new record upload shows splits from upload response without success chatter', async () => {
  const t = await setup([], { fetchSplits: async () => null })
  await t.click(t.button('记录成绩')); await t.expand()
  t.api.create = async () => ({ ...base, id: '9', trackKey: '', trackName: '' })
  t.api.upload = async (id) => {
    assert.equal(id, '9')
    return { result: { ...base, id: '9', trackKey: 'new', trackName: 'run.gpx', updatedAt: 'v2' }, backfill: fullBackfill, splits: splitPayload() }
  }
  await act(async () => { t.choose().props.onChange({ target: { files: [file], value: '' } }) })
  assert.match(t.text(), /第 1 公里/)
  assert.match(t.text(), /04:58/)
  assert.doesNotMatch(t.text(), /轨迹已上传/)
})

test('upload with unavailable splits explains why and keeps legacy notes and static note hidden', async () => {
  const legacy = { ...base, notes: '历史备注' }
  const t = await setup([legacy], { fetchSplits: async () => null })
  assert.doesNotMatch(t.text(), /历史备注/)
  await t.click(t.button('修正成绩')); await t.expand()
  assert.equal(t.root.findAllByType('textarea').length, 0)
  assert.doesNotMatch(t.text(), /历史备注/)
  assert.doesNotMatch(t.text(), /上传立即生效/)
  t.api.upload = async () => ({
    result: uploaded,
    backfill: fullBackfill,
    splits: { available: false, reason: 'no_time', items: [] },
  })
  await act(async () => { t.choose().props.onChange({ target: { files: [file], value: '' } }) })
  assert.match(t.text(), /该轨迹缺少有效时间信息，暂无分段数据/)
  assert.doesNotMatch(t.text(), /第 1 公里/)
  assert.doesNotMatch(t.text(), /轨迹已上传/)
  assert.doesNotMatch(t.text(), /历史备注/)
})

test('deleting track clears splits immediately and ignores stale splits response', async () => {
  let resolveFetch
  const gate = new Promise((resolve) => { resolveFetch = resolve })
  const t = await setup([base], { fetchSplits: async () => gate })
  await t.expand()
  assert.match(t.text(), /正在加载每公里分段/)
  await t.click(t.button('修正成绩')); await t.expand()
  const del = t.root.findByProps({ 'aria-label': '删除轨迹文件' })
  t.api.removeTrack = async () => ({ result: { ...base, trackKey: '', trackName: '', updatedAt: 'v2' } })
  await act(async () => { del.props.onClick({ stopPropagation() {} }) })
  await act(async () => { t.button('确认删除轨迹').props.onClick() })
  assert.doesNotMatch(t.text(), /正在加载每公里分段/)
  assert.doesNotMatch(t.text(), /第 1 公里/)
  assert.doesNotMatch(t.text(), /data-track-map/)
  await act(async () => { resolveFetch(splitPayload()); await gate })
  assert.doesNotMatch(t.text(), /第 1 公里/)
  assert.doesNotMatch(t.text(), /04:58/)
})

test('saved splits network error shows lightweight retry and recovers', async () => {
  let calls = 0
  const t = await setup([base], {
    fetchSplits: async () => {
      calls += 1
      if (calls === 1) throw Object.assign(new Error('分段服务暂不可用'), { status: 503 })
      return splitPayload()
    },
  })
  assert.equal(calls, 1)
  await t.expand()
  assert.match(t.text(), /分段服务暂不可用/)
  await act(async () => { t.button('重试').props.onClick() })
  assert.equal(calls, 2)
  assert.match(t.text(), /第 1 公里/)
  assert.doesNotMatch(t.text(), /分段服务暂不可用/)
})

test('saved splits 404 is treated as no splits without error', async () => {
  const t = await setup([base], { fetchSplits: async () => { throw Object.assign(new Error('未找到'), { status: 404 }) } })
  await t.expand()
  assert.doesNotMatch(t.text(), /每公里分段/)
  assert.doesNotMatch(t.text(), /重试/)
  assert.doesNotMatch(t.text(), /未找到/)
})

test('stale splits response is discarded after switching race', async () => {
  let resolveFetch
  const gate = new Promise((resolve) => { resolveFetch = resolve })
  const t = await setup([base], { fetchSplits: async () => gate })
  t.api.list = async () => []
  await act(async () => {
    t.renderer.update(React.createElement(t.renderer.root.type, {
      item: { raceId: 'other-race', name: '另一赛事', date: '2026-02-01', type: 'trail' }, liveRace: null, groups: [],
    }))
  })
  await act(async () => { resolveFetch(splitPayload()); await gate })
  assert.doesNotMatch(t.text(), /第 1 公里/)
  assert.doesNotMatch(t.text(), /04:58/)
})
