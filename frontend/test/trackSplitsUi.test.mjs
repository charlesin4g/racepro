// 每公里分段列表与轨迹地图自动展开的组件级回归测试。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import React from 'react'
import { act, create } from 'react-test-renderer'
import * as splitUtils from '../src/data/resultSplits.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

function stripImports(source) {
  return source.replace(/import\s+[\s\S]*?\sfrom\s+['"][^'"]+['"]\s*;?/g, '')
}

const trackSplitsCode = transformSync(
  stripImports(readFileSync(new URL('../src/components/TrackSplits.jsx', import.meta.url), 'utf8'))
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

const trackMapCode = transformSync(
  stripImports(readFileSync(new URL('../src/components/TrackMap.jsx', import.meta.url), 'utf8'))
    .replace('export default function TrackMap', 'function TrackMap'),
  { loader: 'jsx' },
).code
function makeTrackMap(overrides = {}) {
  const deps = {
    fetchGpxTrack: async () => '<gpx/>',
    parseGpxAsync: async () => ({ points: [{ lat: 30, lon: 120 }, { lat: 30.1, lon: 120.1 }], totalPoints: 2, truncated: false }),
    projectTrackToSvg: () => ({ width: 640, height: 280, path: 'M0 0 L1 1', start: { x: 0, y: 0 }, end: { x: 1, y: 1 } }),
    readBrowserMapConfig: () => ({ amapKey: '', provider: 'svg' }),
    getTrackMapAdapter: () => ({ id: 'svg', load: async () => null, render: () => () => {} }),
    IconRoute: () => null,
    ...overrides,
  }
  return new Function(
    'React', 'useEffect', 'useMemo', 'useRef', 'useState', 'createPortal',
    'fetchGpxTrack', 'parseGpxAsync', 'projectTrackToSvg', 'readBrowserMapConfig', 'getTrackMapAdapter', 'IconRoute', 'IconX',
    `${trackMapCode}; return TrackMap`,
  )(
    React, React.useEffect, React.useMemo, React.useRef, React.useState, (node) => node,
    deps.fetchGpxTrack, deps.parseGpxAsync, deps.projectTrackToSvg, deps.readBrowserMapConfig, deps.getTrackMapAdapter, deps.IconRoute, deps.IconX || (() => null),
  )
}

const sampleSplits = {
  available: true,
  reason: null,
  items: [
    { index: 1, isTail: false, distanceM: 1000, durationSec: 298, paceSecPerKm: 298, cumulativeElevationGainM: 12, elevationM: 105.4 },
    { index: 2, isTail: true, distanceM: 650, durationSec: 210, paceSecPerKm: 323, cumulativeElevationGainM: 20, elevationM: null },
  ],
}

test('分段表渲染：完整公里/尾段/海拔 null、表格语义，外层不再提供滚动区域', async () => {
  let renderer
  await act(async () => {
    renderer = create(React.createElement(TrackSplits, { state: { status: 'ready', data: sampleSplits } }))
  })
  const root = renderer.root
  const json = JSON.stringify(renderer.toJSON())
  assert.equal(root.findAllByType('table').length, 1)
  const caption = root.findByType('caption')
  assert.equal(caption.children.join(''), '每公里分段')
  const headers = root.findAllByType('th').filter((node) => node.props.scope === 'col').map((node) => node.children.join(''))
  assert.deepEqual(headers, ['分段', '用时', '配速', '累计爬升', '海拔'])
  const rowHeaders = root.findAllByType('th').filter((node) => node.props.scope === 'row').map((node) => node.children.join(''))
  assert.deepEqual(rowHeaders, ['第 1 公里', '尾段 0.65 公里'])
  const cells = root.findAllByType('td').map((node) => node.children.join(''))
  assert.deepEqual(cells, ['04:58', `4'58"/km`, '12 m', '105 m', '03:30', `5'23"/km`, '20 m', '—'])
  // 分段区域不再做成可聚焦的滚动区域（无 role=region/tabIndex），由表格随容器宽度自适应
  assert.equal(root.findAll((node) => node.props.role === 'region').length, 0)
  assert.equal(root.findAll((node) => node.props.tabIndex !== undefined).length, 0)
  const wrapper = root.findAll((node) => node.props.className === 'personal-result-splits-wrap')
  assert.equal(wrapper.length, 1)
  assert.match(json, /每公里分段/)
  await act(async () => renderer.unmount())
})

test('分段不可用时显示简短说明且不渲染表格', async () => {
  let renderer
  await act(async () => {
    renderer = create(React.createElement(TrackSplits, {
      state: { status: 'ready', data: { available: false, reason: 'no_time', items: [] } },
    }))
  })
  const json = JSON.stringify(renderer.toJSON())
  assert.match(json, /该轨迹缺少有效时间信息，暂无分段数据/)
  assert.equal(renderer.root.findAllByType('table').length, 0)
  assert.ok(renderer.root.findAll((node) => node.props.role === 'status').length >= 1)
  await act(async () => renderer.unmount())

  await act(async () => {
    renderer = create(React.createElement(TrackSplits, {
      state: { status: 'ready', data: { available: true, reason: null, items: [] } },
    }))
  })
  assert.match(JSON.stringify(renderer.toJSON()), /暂无分段数据/)
  await act(async () => renderer.unmount())
})

test('分段加载/无分段/错误状态与重试', async () => {
  let renderer
  await act(async () => {
    renderer = create(React.createElement(TrackSplits, { state: { status: 'loading' } }))
  })
  assert.match(JSON.stringify(renderer.toJSON()), /正在加载每公里分段/)
  assert.ok(renderer.root.findAll((node) => node.props.role === 'status').length >= 1)
  await act(async () => renderer.unmount())

  await act(async () => {
    renderer = create(React.createElement(TrackSplits, { state: { status: 'none' } }))
  })
  assert.equal(renderer.toJSON(), null)
  await act(async () => renderer.unmount())

  await act(async () => {
    renderer = create(React.createElement(TrackSplits, { state: null }))
  })
  assert.equal(renderer.toJSON(), null)
  await act(async () => renderer.unmount())

  let retries = 0
  await act(async () => {
    renderer = create(React.createElement(TrackSplits, {
      state: { status: 'error', message: '分段服务暂不可用' },
      onRetry: () => { retries += 1 },
    }))
  })
  const json = JSON.stringify(renderer.toJSON())
  assert.match(json, /分段服务暂不可用/)
  const retry = renderer.root.findAllByType('button').find((node) => node.children.join('') === '重试')
  assert.ok(retry)
  await act(async () => retry.props.onClick())
  assert.equal(retries, 1)
  await act(async () => renderer.unmount())
})

test('TrackMap 默认展开：无收起/查看按钮，加载中为 status，成功后直接显示轨迹预览', async () => {
  let resolveFetch
  const gate = new Promise((resolve) => { resolveFetch = resolve })
  const TrackMap = makeTrackMap({ fetchGpxTrack: async () => gate })
  let renderer
  await act(async () => {
    renderer = create(React.createElement(TrackMap, { trackUrl: '/api/v1/results/1/track/file?v=k', trackName: 'run.gpx' }))
  })
  let json = JSON.stringify(renderer.toJSON())
  assert.match(json, /正在加载轨迹地图/)
  assert.match(json, /"role":"status"/)
  assert.equal(renderer.root.findAllByType('button').length, 0)
  assert.doesNotMatch(json, /收起轨迹地图|查看轨迹地图|aria-expanded/)
  await act(async () => { resolveFetch('<gpx/>'); await gate })
  await act(async () => { await Promise.resolve() })
  json = JSON.stringify(renderer.toJSON())
  assert.match(json, /run\.gpx 轨迹预览/)
  assert.match(json, /个轨迹点/)
  assert.doesNotMatch(json, /收起轨迹地图|查看轨迹地图/)
  assert.equal(renderer.root.findAllByType('button').length, 0)
  await act(async () => renderer.unmount())
})

test('TrackMap 空轨迹与加载失败保留 alert 提示，无轨迹时不加载', async () => {
  const EmptyMap = makeTrackMap({
    parseGpxAsync: async () => ({ points: [], totalPoints: 0, truncated: false }),
  })
  let renderer
  await act(async () => {
    renderer = create(React.createElement(EmptyMap, { trackUrl: '/api/v1/results/1/track/file?v=k', trackName: 'empty.gpx' }))
  })
  await act(async () => { await Promise.resolve() })
  let json = JSON.stringify(renderer.toJSON())
  assert.match(json, /GPX 文件中没有可用的轨迹点。/)
  assert.ok(renderer.root.findAll((node) => node.props.role === 'alert').length >= 1)
  await act(async () => renderer.unmount())

  const FailingMap = makeTrackMap({
    fetchGpxTrack: async () => { throw new Error('读取 GPX 轨迹失败。') },
  })
  await act(async () => {
    renderer = create(React.createElement(FailingMap, { trackUrl: '/api/v1/results/1/track/file?v=k', trackName: 'bad.gpx' }))
  })
  await act(async () => { await Promise.resolve() })
  json = JSON.stringify(renderer.toJSON())
  assert.match(json, /读取 GPX 轨迹失败。/)
  assert.ok(renderer.root.findAll((node) => node.props.role === 'alert').length >= 1)
  await act(async () => renderer.unmount())

  let fetched = 0
  const NoTrackMap = makeTrackMap({ fetchGpxTrack: async () => { fetched += 1; return '<gpx/>' } })
  await act(async () => {
    renderer = create(React.createElement(NoTrackMap, { trackUrl: '', trackName: '' }))
  })
  await act(async () => { await Promise.resolve() })
  json = JSON.stringify(renderer.toJSON())
  assert.equal(fetched, 0)
  assert.doesNotMatch(json, /正在加载轨迹地图|收起轨迹地图|查看轨迹地图/)
  assert.equal(renderer.root.findAllByType('button').length, 0)
  await act(async () => renderer.unmount())
})
