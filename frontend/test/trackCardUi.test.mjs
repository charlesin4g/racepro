// 合并轨迹卡片与全屏地图弹窗的浏览器行为回归：展开/关闭、焦点陷阱与归还、滚动锁、缓存复用与唯一容器/DOM id。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { createPortal } from 'react-dom'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

function stripImports(source) {
  return source.replace(/import\s+[\s\S]*?\sfrom\s+['"][^'"]+['"]\s*;?/g, '')
}

const detailSource = readFileSync(new URL('../src/pages/MyRaceDetail.jsx', import.meta.url), 'utf8')
const trackMapSource = readFileSync(new URL('../src/components/TrackMap.jsx', import.meta.url), 'utf8')
const trackMapCode = transformSync(
  stripImports(trackMapSource).replace('export default function TrackMap', 'function TrackMap'),
  { loader: 'jsx' },
).code
const trackCardCode = transformSync(
  detailSource.slice(detailSource.indexOf('function TrackCard'), detailSource.indexOf('function RaceResults')),
  { loader: 'jsx' },
).code

const Icon = () => null

function makeTrackMap(overrides = {}) {
  const calls = { fetch: 0, parse: 0, project: [] }
  const deps = {
    fetchGpxTrack: async () => { calls.fetch += 1; return '<gpx/>' },
    parseGpxAsync: async () => {
      calls.parse += 1
      return { points: [{ lat: 30, lon: 120 }, { lat: 30.1, lon: 120.1 }], totalPoints: 2, truncated: false }
    },
    projectTrackToSvg: (points, options) => {
      calls.project.push(options)
      return {
        width: options?.width ?? 640,
        height: options?.height ?? 280,
        path: 'M0 0 L10 10',
        start: { x: 0, y: 0 },
        end: { x: 10, y: 10 },
      }
    },
    readBrowserMapConfig: () => ({ amapKey: '', provider: 'svg' }),
    getTrackMapAdapter: () => ({ id: 'svg', load: async () => null, render: () => () => {} }),
    IconRoute: Icon,
    IconX: Icon,
    ...overrides,
  }
  const TrackMap = new Function(
    'React', 'useEffect', 'useMemo', 'useRef', 'useState', 'createPortal',
    'fetchGpxTrack', 'parseGpxAsync', 'projectTrackToSvg', 'readBrowserMapConfig', 'getTrackMapAdapter', 'IconRoute', 'IconX',
    `${trackMapCode}; return TrackMap`,
  )(
    React, React.useEffect, React.useMemo, React.useRef, React.useState, createPortal,
    deps.fetchGpxTrack, deps.parseGpxAsync, deps.projectTrackToSvg, deps.readBrowserMapConfig,
    deps.getTrackMapAdapter, deps.IconRoute, deps.IconX,
  )
  return { TrackMap, calls }
}

function makeTrackCard(TrackMap) {
  const TrackSplits = ({ state }) => {
    if (!state || state.status === 'none') return null
    if (state.status === 'loading') {
      return React.createElement('section', { className: 'personal-result-splits' },
        React.createElement('p', { className: 'personal-result-splits-status' }, '正在加载每公里分段…'))
    }
    if (state.status === 'ready' && state.data?.available) {
      return React.createElement('section', { className: 'personal-result-splits' },
        React.createElement('div', { className: 'personal-result-splits-wrap' },
          React.createElement('table', { className: 'personal-result-splits-table' },
            React.createElement('tbody', null,
              React.createElement('tr', null, React.createElement('td', null, '04:58'))))))
    }
    return null
  }
  return new Function(
    'React', 'useEffect', 'useRef', 'useState', 'useId', 'TrackMap', 'TrackSplits', 'TrailProfileChart',
    'IconRoute', 'IconTrash', 'IconDownload', 'IconExpand', 'IconChevronDown', 'IconChevronRight', 'TRACK_ACCEPT',
    `${trackCardCode}; return TrackCard`,
  )(React, React.useEffect, React.useRef, React.useState, React.useId, TrackMap, TrackSplits, () => null,
    Icon, Icon, Icon, Icon, Icon, Icon, '.gpx')
}

const cardDefaults = {
  mode: 'edit',
  trackUrl: '',
  trackName: '',
  hasTrack: false,
  saving: false,
  dragging: false,
  dragProps: null,
  onTrackFile: () => {},
  onDeleteTrack: () => {},
  trackMessage: '',
  splits: null,
  onSplitsRetry: null,
  downloadUrl: '',
  downloadName: '',
}

async function mount(element, t) {
  const dom = new JSDOM('<!doctype html><html><body><button id="outside">outside</button><div id="root"></div></body></html>', { url: 'http://localhost' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const root = createRoot(document.getElementById('root'))
  await act(async () => { root.render(element) })
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })
  return { dom, root }
}

async function settle(times = 8) {
  for (let index = 0; index < times; index += 1) {
    await act(async () => { await Promise.resolve() })
  }
}

async function pressKey(key, options = {}) {
  const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })
  await act(async () => { (document.activeElement || document.body).dispatchEvent(event) })
  return event
}

async function clickNode(node) {
  await act(async () => { node.click() })
}

async function toggleCard(expand = true) {
  const toggle = document.querySelector('.track-card-toggle')
  assert.ok(toggle, 'card toggle button exists')
  const isOpen = toggle.getAttribute('aria-expanded') === 'true'
  if (isOpen !== expand) await clickNode(toggle)
  await settle()
  return toggle
}

test('卡片默认收起，展开后显示地图与悬浮图标；展开按钮打开全屏地图弹窗：标题/关闭按钮、唯一地图、焦点陷阱与归还、滚动锁、Esc 与遮罩关闭且不重复拉取 GPX', async (t) => {
  const trackUrl = '/api/v1/results/1/track/file?v=modal-a'
  const { TrackMap, calls } = makeTrackMap()
  const TrackCard = makeTrackCard(TrackMap)
  const splits = { status: 'ready', data: { available: true, items: [{ index: 1 }] } }
  await mount(React.createElement(TrackCard, {
    ...cardDefaults,
    mode: 'edit',
    trackUrl,
    trackName: 'race.gpx',
    hasTrack: true,
    splits,
    onSplitsRetry: () => {},
  }), t)
  await settle()
  // 默认收起：只渲染标题行，不加载 GPX、不渲染地图与分段
  assert.equal(calls.fetch, 0)
  assert.equal(calls.parse, 0)
  assert.equal(document.querySelectorAll('svg.track-map-svg').length, 0)
  assert.equal(document.querySelectorAll('.track-card-title').length, 1)
  assert.match(document.querySelector('.track-card-title').textContent, /GPX 轨迹/)
  assert.equal(document.querySelector('.track-map-provider'), null)
  const toggle = document.querySelector('.track-card-toggle')
  assert.ok(toggle)
  assert.equal(toggle.getAttribute('aria-expanded'), 'false')
  assert.match(toggle.textContent, /展开/)
  const collapsible = document.getElementById(toggle.getAttribute('aria-controls'))
  assert.ok(collapsible)
  assert.equal(collapsible.hidden, true)
  assert.equal(document.querySelector('button[aria-label="展开地图"]'), null)

  await toggleCard(true)
  await settle()
  assert.equal(document.querySelector('.track-card-toggle').getAttribute('aria-expanded'), 'true')
  assert.match(document.querySelector('.track-card-toggle').textContent, /收起/)
  assert.equal(collapsible.hidden, false)
  assert.equal(calls.fetch, 1)
  assert.equal(calls.parse, 1)
  assert.equal(document.querySelectorAll('.track-card-title').length, 1)
  assert.equal(document.querySelector('.track-map-provider'), null)
  const trigger = document.querySelector('button[aria-label="展开地图"]')
  assert.ok(trigger)
  assert.equal(trigger.tagName, 'BUTTON')
  assert.equal(trigger.getAttribute('type'), 'button')
  assert.equal(trigger.textContent, '')
  // 图标位于地图右上角悬浮层内（编辑态只显示展开，不显示下载）
  const cardOverlay = trigger.closest('.track-card-map-overlay')
  assert.ok(cardOverlay)
  assert.ok(cardOverlay.closest('.track-card-map-pane'))
  assert.equal(cardOverlay.querySelector('a.track-card-download'), null)

  document.body.style.overflow = 'clip'
  document.documentElement.style.overflow = 'auto'
  trigger.focus()
  await clickNode(trigger)

  const dialog = document.querySelector('[role="dialog"]')
  assert.ok(dialog)
  // 弹窗标题行也不显示服务商标签（规格 3：不再出现 span.track-map-provider）
  assert.equal(document.querySelector('.track-map-provider'), null)
  // 弹窗打开时卡片悬浮图标隐藏且不可误触
  assert.equal(document.querySelector('.track-card-map-overlay').hidden, true)
  assert.equal(dialog.getAttribute('aria-modal'), 'true')
  assert.equal(document.activeElement, dialog.querySelector('[aria-label="关闭地图"]'))
  const titleId = dialog.getAttribute('aria-labelledby')
  assert.ok(titleId)
  assert.match(document.getElementById(titleId).textContent, /轨迹地图/)
  assert.equal(document.body.style.overflow, 'hidden')
  assert.equal(document.documentElement.style.overflow, 'hidden')

  // 行内地图暂停挂载，仅保留弹窗中的唯一地图，避免重复 AMap 容器/DOM id。
  const maps = document.querySelectorAll('svg.track-map-svg')
  assert.equal(maps.length, 1)
  assert.ok(maps[0].classList.contains('is-modal'))
  assert.equal(maps[0].getAttribute('viewBox'), '0 0 960 600')
  assert.equal(maps[0].getAttribute('preserveAspectRatio'), 'xMidYMid meet')
  assert.ok(calls.project.some((options) => options?.width === 960 && options?.height === 600 && options?.padding === 40))
  const patternIds = [...document.querySelectorAll('pattern[id]')].map((node) => node.id)
  assert.equal(patternIds.length, 1)
  assert.equal(calls.fetch, 1)
  assert.equal(calls.parse, 1)

  const tabEvent = await pressKey('Tab')
  assert.equal(tabEvent.defaultPrevented, true)
  assert.equal(document.activeElement, dialog.querySelector('[aria-label="关闭地图"]'))
  document.getElementById('outside').focus()
  const outsideTab = await pressKey('Tab')
  assert.equal(outsideTab.defaultPrevented, true)
  assert.equal(document.activeElement, dialog.querySelector('[aria-label="关闭地图"]'))

  const escEvent = await pressKey('Escape')
  assert.equal(escEvent.defaultPrevented, true)
  assert.equal(document.querySelector('[role="dialog"]'), null)
  assert.equal(document.activeElement, trigger)
  assert.equal(document.body.style.overflow, 'clip')
  assert.equal(document.documentElement.style.overflow, 'auto')

  await clickNode(trigger)
  const closeButton = document.querySelector('[aria-label="关闭地图"]')
  assert.ok(closeButton)
  await clickNode(closeButton)
  assert.equal(document.querySelector('[role="dialog"]'), null)
  assert.equal(document.activeElement, trigger)
  assert.equal(document.body.style.overflow, 'clip')

  await clickNode(trigger)
  const overlay = document.querySelector('.track-map-dialog-overlay')
  assert.ok(overlay)
  const backdropDown = new window.MouseEvent('mousedown', { bubbles: true, cancelable: true })
  await act(async () => { overlay.dispatchEvent(backdropDown) })
  // 阻止 mousedown 的默认焦点转移，关闭后焦点才能稳定归还触发按钮。
  assert.equal(backdropDown.defaultPrevented, true)
  assert.equal(document.querySelector('[role="dialog"]'), null)
  assert.equal(document.activeElement, trigger)
  assert.equal(document.body.style.overflow, 'clip')
  assert.equal(calls.fetch, 1)
  assert.equal(calls.parse, 1)
})

test('TrackMap 高德模式下全屏弹窗与行内地图不同时挂载重复 AMap 容器，且释放旧实例', async (t) => {
  let fetchCount = 0
  let parseCount = 0
  let renders = 0
  let destroys = 0
  let resizes = 0
  const config = { amapKey: 'demo-key', provider: 'amap' }
  const adapter = {
    id: 'amap',
    load: async () => ({ fake: true }),
    render: () => {
      renders += 1
      const cleanup = () => { destroys += 1 }
      cleanup.resize = () => { resizes += 1 }
      return cleanup
    },
  }
  const { TrackMap } = makeTrackMap({
    fetchGpxTrack: async () => { fetchCount += 1; return '<gpx/>' },
    parseGpxAsync: async () => {
      parseCount += 1
      return { points: [{ lat: 30, lon: 120 }, { lat: 30.1, lon: 120.1 }], totalPoints: 2, truncated: false }
    },
    readBrowserMapConfig: () => config,
    getTrackMapAdapter: () => adapter,
  })
  const props = {
    trackUrl: '/api/v1/results/2/track/file?v=amap-modal',
    trackName: 'amap.gpx',
    expanded: false,
    onClose: () => {},
  }
  const observers = []
  class FakeResizeObserver {
    constructor(callback) { this.callback = callback; this.nodes = []; observers.push(this) }
    observe(node) { this.nodes.push(node) }
    disconnect() { this.nodes = [] }
  }
  const previousResizeObserver = globalThis.ResizeObserver
  globalThis.ResizeObserver = FakeResizeObserver
  t.after(() => {
    if (previousResizeObserver === undefined) delete globalThis.ResizeObserver
    else globalThis.ResizeObserver = previousResizeObserver
  })
  const { root } = await mount(React.createElement(TrackMap, props), t)
  await settle()
  assert.equal(fetchCount, 1)
  assert.equal(parseCount, 1)
  assert.equal(renders, 1)
  assert.ok(resizes >= 1)
  assert.equal(document.querySelectorAll('.track-map-canvas').length, 1)
  assert.equal(document.querySelector('[role="dialog"]'), null)
  // 容器尺寸变化（如窗口缩放、弹窗打开）通过 ResizeObserver 触发高德地图重算尺寸
  const containerObserver = observers.find((observer) => observer.nodes.includes(document.querySelector('.track-map-canvas')))
  assert.ok(containerObserver)
  const resizesBefore = resizes
  await act(async () => { containerObserver.callback() })
  assert.ok(resizes > resizesBefore)

  await act(async () => { root.render(React.createElement(TrackMap, { ...props, expanded: true })) })
  await settle()
  assert.equal(document.querySelectorAll('.track-map-canvas').length, 1)
  assert.ok(document.querySelector('.track-map-dialog .track-map-canvas'))
  assert.equal(renders, 2)
  assert.ok(destroys >= 1)
  assert.equal(fetchCount, 1)
  assert.equal(parseCount, 1)

  await act(async () => { root.render(React.createElement(TrackMap, { ...props, expanded: false })) })
  await settle()
  assert.equal(document.querySelectorAll('.track-map-canvas').length, 1)
  assert.equal(document.querySelector('[role="dialog"]'), null)
  assert.equal(renders, 3)
  assert.ok(destroys >= 2)
  assert.equal(fetchCount, 1)
  assert.equal(parseCount, 1)
})

test('同一页面多个 SVG 轨迹地图的 pattern id 唯一且按比例缩放', async (t) => {
  const { TrackMap } = makeTrackMap()
  await mount(React.createElement('div', null,
    React.createElement(TrackMap, { trackUrl: '/api/v1/results/3/track/file?v=one', trackName: 'one.gpx' }),
    React.createElement(TrackMap, { trackUrl: '/api/v1/results/4/track/file?v=two', trackName: 'two.gpx' }),
  ), t)
  await settle()
  const svgs = [...document.querySelectorAll('svg.track-map-svg')]
  assert.equal(svgs.length, 2)
  const ids = [...document.querySelectorAll('pattern[id]')].map((node) => node.id)
  assert.equal(ids.length, 2)
  assert.notEqual(ids[0], ids[1])
  for (const svg of svgs) {
    assert.equal(svg.getAttribute('preserveAspectRatio'), 'xMidYMid meet')
    assert.match(svg.getAttribute('viewBox'), /^0 0 \d+ \d+$/)
  }
})

test('查看态合并卡片默认收起：单一 GPX 轨迹标题、无 provider/文件名标签、无删除/上传入口；展开后地图右上角仅悬浮下载与展开图标', async (t) => {
  const { TrackMap, calls } = makeTrackMap()
  const TrackCard = makeTrackCard(TrackMap)
  await mount(React.createElement(TrackCard, {
    ...cardDefaults,
    mode: 'view',
    trackUrl: '/api/v1/results/5/track/file?v=view',
    trackName: 'view.gpx',
    hasTrack: true,
    downloadUrl: '/api/v1/results/5/track/file',
    downloadName: 'view.gpx',
    splits: { status: 'ready', data: { available: true, items: [{ index: 1 }] } },
  }), t)
  await settle()
  const card = document.querySelector('.personal-result-track-status')
  assert.ok(card)
  assert.equal(card.querySelectorAll('.track-card-title').length, 1)
  assert.equal((card.textContent.match(/GPX 轨迹/g) || []).length, 1)
  assert.equal(card.querySelector('.track-card-file'), null)
  assert.equal(card.querySelector('.track-map-provider'), null)
  assert.equal(card.querySelector('button[aria-label="删除轨迹文件"]'), null)
  assert.equal(card.querySelector('.track-card-upload-trigger'), null)
  assert.equal(card.querySelector('input[type="file"]'), null)
  // 收起时不渲染地图、下载/展开图标与分段，不发起 GPX 请求
  assert.equal(card.querySelector('.track-card-body'), null)
  assert.equal(card.querySelector('.track-card-map-overlay'), null)
  assert.equal(card.querySelector('a.track-card-download'), null)
  assert.equal(card.querySelector('button[aria-label="展开地图"]'), null)
  assert.equal(card.querySelector('.personal-result-splits-table'), null)
  assert.equal(calls.fetch, 0)
  assert.equal(calls.parse, 0)
  const toggle = card.querySelector('.track-card-toggle')
  assert.equal(toggle.getAttribute('aria-expanded'), 'false')
  assert.match(toggle.textContent, /展开/)
  assert.equal(card.querySelector('.track-card-collapsible').hidden, true)

  await clickNode(toggle)
  await settle()
  assert.equal(toggle.getAttribute('aria-expanded'), 'true')
  assert.match(toggle.textContent, /收起/)
  assert.equal(card.querySelector('.track-card-collapsible').hidden, false)
  assert.equal(calls.fetch, 1)
  assert.equal(calls.parse, 1)
  assert.ok(card.querySelector('.track-card-map-pane svg.track-map-svg'))
  const overlay = card.querySelector('.track-card-map-pane > .track-card-map-overlay')
  assert.ok(overlay)
  const download = overlay.querySelector('a.track-card-map-icon.track-card-download')
  assert.ok(download)
  assert.equal(download.getAttribute('href'), '/api/v1/results/5/track/file')
  assert.equal(download.getAttribute('download'), 'view.gpx')
  assert.equal(download.getAttribute('aria-label'), '下载轨迹')
  assert.equal(download.getAttribute('title'), '下载轨迹')
  assert.equal(download.textContent, '')
  const expand = overlay.querySelector('button.track-card-map-icon.track-card-expand')
  assert.ok(expand)
  assert.equal(expand.getAttribute('aria-label'), '展开地图')
  assert.equal(expand.getAttribute('type'), 'button')
  assert.equal(expand.textContent, '')
  // 下载图标点击不冒泡到卡片/地图容器（阻止冒泡到 React 根节点之外）
  let bubbled = 0
  const countBubble = () => { bubbled += 1 }
  const bodyEl = document.body
  bodyEl.addEventListener('click', countBubble)
  t.after(() => bodyEl.removeEventListener('click', countBubble))
  await act(async () => {
    download.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }))
  })
  assert.equal(bubbled, 0)
  assert.equal(expand.getAttribute('aria-expanded'), null)
  // 分段表无滚动区域包装
  assert.equal(card.querySelector('[role="region"]'), null)
  assert.ok(card.querySelector('.personal-result-splits-wrap .personal-result-splits-table'))

  // 再次收起：地图与图标卸载，GPX 不重复拉取
  await clickNode(toggle)
  await settle()
  assert.equal(toggle.getAttribute('aria-expanded'), 'false')
  assert.equal(card.querySelector('.track-card-collapsible').hidden, true)
  assert.equal(card.querySelector('svg.track-map-svg'), null)
  assert.equal(card.querySelector('.track-card-map-overlay'), null)
  assert.equal(calls.fetch, 1)
  assert.equal(calls.parse, 1)
})

test('查看态下载文件名缺失时回退为 track.gpx', async (t) => {
  const { TrackMap } = makeTrackMap()
  const TrackCard = makeTrackCard(TrackMap)
  await mount(React.createElement(TrackCard, {
    ...cardDefaults,
    mode: 'view',
    trackUrl: '/api/v1/results/5/track/file?v=noname-download',
    trackName: '',
    hasTrack: true,
    downloadUrl: '/api/v1/results/5/track/file',
    downloadName: '',
  }), t)
  await settle()
  await toggleCard(true)
  await settle()
  const download = document.querySelector('a.track-card-download')
  assert.ok(download)
  assert.equal(download.getAttribute('download'), 'track.gpx')
})

test('编辑态卡片：上传触发按钮点击选择文件、可聚焦禁用态、删除为次要操作且拖放/选择回调正常', async (t) => {
  const { TrackMap } = makeTrackMap()
  const TrackCard = makeTrackCard(TrackMap)
  const selected = []
  let deleted = 0
  const baseProps = {
    ...cardDefaults,
    mode: 'edit',
    trackUrl: '/api/v1/results/6/track/file?v=edit',
    trackName: 'old.gpx',
    hasTrack: true,
    downloadUrl: '/api/v1/results/6/track/file',
    downloadName: 'old.gpx',
    onTrackFile: (file) => selected.push(file),
    onDeleteTrack: () => { deleted += 1 },
  }
  const { root } = await mount(React.createElement(TrackCard, baseProps), t)
  await settle()
  // 收起时上传区隐藏，标题行仍可见「删除轨迹」与展开按钮
  assert.equal(document.querySelector('.track-card-upload-trigger'), null)
  assert.equal(document.querySelector('input[type="file"]'), null)
  assert.ok(document.querySelector('button[aria-label="删除轨迹文件"]'))
  await toggleCard(true)
  await settle()
  const trigger = document.querySelector('.track-card-upload-trigger')
  assert.ok(trigger)
  assert.equal(trigger.tagName, 'BUTTON')
  assert.equal(trigger.getAttribute('type'), 'button')
  assert.match(trigger.textContent, /已上传：old\.gpx/)
  assert.match(trigger.textContent, /点击或拖拽 GPX 文件替换/)
  trigger.focus()
  assert.equal(document.activeElement, trigger)
  // 编辑态即使传入下载地址，也不显示下载图标
  assert.equal(document.querySelector('a.track-card-download'), null)
  assert.ok(document.querySelector('button[aria-label="展开地图"]'))

  const input = document.querySelector('input[type="file"]')
  assert.ok(input)
  assert.equal(input.getAttribute('accept'), '.gpx')
  assert.equal(input.getAttribute('tabindex'), '-1')
  assert.equal(input.className, 'track-card-file-input visually-hidden')
  let inputClicks = 0
  input.click = () => { inputClicks += 1 }
  await clickNode(trigger)
  assert.equal(inputClicks, 1)

  const file = new window.File(['<gpx/>'], 'new.gpx', { type: 'application/gpx+xml' })
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await act(async () => { input.dispatchEvent(new window.Event('change', { bubbles: true })) })
  assert.equal(selected.length, 1)
  assert.equal(selected[0], file)

  // 编辑态点击地图/轨迹区域可重新选择 GPX（规格 2：既有交互保留）
  const pane = document.querySelector('.track-card-map-pane')
  assert.ok(pane)
  assert.equal(pane.getAttribute('data-upload-click'), 'true')
  const svg = pane.querySelector('svg.track-map-svg')
  assert.ok(svg)
  await act(async () => { svg.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })) })
  assert.equal(inputClicks, 2)
  // 点击悬浮展开图标打开弹窗，但不得触发重新上传（阻止事件冒泡）
  const expandBtn = pane.querySelector('button[aria-label="展开地图"]')
  assert.ok(expandBtn)
  await clickNode(expandBtn)
  assert.equal(inputClicks, 2)
  assert.ok(document.querySelector('[role="dialog"]'))
  // 弹窗内经 portal 渲染，React 合成事件仍会冒泡到卡片；弹窗内点击（含关闭按钮）不得触发重新上传
  await clickNode(document.querySelector('.track-map-dialog-title'))
  assert.equal(inputClicks, 2)
  await clickNode(document.querySelector('[aria-label="关闭地图"]'))
  assert.equal(inputClicks, 2)
  assert.equal(document.querySelector('[role="dialog"]'), null)

  const del = document.querySelector('button[aria-label="删除轨迹文件"]')
  assert.ok(del)
  assert.equal(del.tagName, 'BUTTON')
  assert.match(del.textContent, /删除轨迹/)
  await clickNode(del)
  assert.equal(deleted, 1)

  await act(async () => { root.render(React.createElement(TrackCard, { ...baseProps, saving: true })) })
  const savingTrigger = document.querySelector('.track-card-upload-trigger')
  const savingInput = document.querySelector('input[type="file"]')
  const savingDelete = document.querySelector('button[aria-label="删除轨迹文件"]')
  assert.equal(savingTrigger.disabled, true)
  assert.equal(savingInput.disabled, true)
  assert.equal(savingDelete.disabled, true)
  // 展开/收起按钮不受保存中影响
  assert.equal(document.querySelector('.track-card-toggle').disabled, false)
  savingTrigger.click()
  assert.equal(inputClicks, 2)
  assert.match(document.querySelector('.track-card-drop-hint').textContent, /处理中…/)
})

test('收起时标题行以下全部隐藏：上传状态提示 trackMessage 仅在展开后显示', async (t) => {
  const { TrackMap } = makeTrackMap()
  const TrackCard = makeTrackCard(TrackMap)
  await mount(React.createElement(TrackCard, {
    ...cardDefaults,
    mode: 'edit',
    trackUrl: '/api/v1/results/11/track/file?v=track-message',
    trackName: 'msg.gpx',
    hasTrack: true,
    trackMessage: '已根据轨迹自动回填净距离、净爬升、净下降',
  }), t)
  await settle()
  assert.equal(document.querySelector('.track-card-toggle').getAttribute('aria-expanded'), 'false')
  assert.equal(document.querySelector('.personal-result-track-message'), null)
  assert.equal(document.querySelector('.track-card-upload-trigger'), null)
  await toggleCard(true)
  await settle()
  const message = document.querySelector('.personal-result-track-message')
  assert.ok(message)
  assert.equal(message.getAttribute('role'), 'status')
  assert.match(message.textContent, /已根据轨迹自动回填净距离、净爬升、净下降/)
  await toggleCard(false)
  await settle()
  assert.equal(document.querySelector('.personal-result-track-message'), null)
})

test('编辑态拖拽悬停提示显示在卡片内，且收起状态下仍可挂载拖放处理', async (t) => {
  const { TrackMap } = makeTrackMap()
  const TrackCard = makeTrackCard(TrackMap)
  const dragProps = { onDragOver: () => {}, onDrop: () => {} }
  const { root } = await mount(React.createElement(TrackCard, {
    ...cardDefaults,
    mode: 'edit',
    hasTrack: false,
    dragProps,
    dragging: true,
  }), t)
  await settle()
  const card = document.querySelector('.personal-result-track-status')
  assert.equal(card.getAttribute('data-dragging'), 'true')
  assert.equal(card.getAttribute('data-open'), 'false')
  await toggleCard(true)
  await settle()
  assert.match(document.querySelector('.track-card-drop-hint').textContent, /松开以上传 GPX 文件/)
  await act(async () => root.render(React.createElement(TrackCard, { ...cardDefaults, mode: 'edit', hasTrack: false, dragProps, dragging: false })))
  assert.equal(document.querySelector('.personal-result-track-status').getAttribute('data-dragging'), null)
})

test('编辑态已上传轨迹缺少文件名时回退为「已上传轨迹」，不重复卡片标题「GPX 轨迹」', async (t) => {
  const { TrackMap } = makeTrackMap()
  const TrackCard = makeTrackCard(TrackMap)
  await mount(React.createElement(TrackCard, {
    ...cardDefaults,
    mode: 'edit',
    trackUrl: '/api/v1/results/9/track/file?v=noname',
    trackName: '',
    hasTrack: true,
  }), t)
  await settle()
  await toggleCard(true)
  await settle()
  const card = document.querySelector('.personal-result-track-status')
  assert.equal((card.textContent.match(/GPX 轨迹/g) || []).length, 1)
  assert.equal(card.querySelector('.track-card-file'), null)
  assert.match(card.querySelector('.track-card-file-state').textContent, /已上传轨迹/)
  assert.doesNotMatch(card.querySelector('.track-card-file-state').textContent, /已上传：/)
})

test('无轨迹编辑态与加载失败：隐藏展开按钮，显示上传空态或错误提示', async (t) => {
  const { TrackMap } = makeTrackMap()
  const TrackCard = makeTrackCard(TrackMap)
  await mount(React.createElement(TrackCard, { ...cardDefaults, mode: 'edit' }), t)
  await settle()
  assert.equal(document.querySelector('.track-card-upload-trigger'), null)
  await toggleCard(true)
  await settle()
  assert.equal(document.querySelector('button[aria-label="展开地图"]'), null)
  assert.equal(document.querySelector('.track-card-map-overlay'), null)
  assert.equal(document.querySelector('button[aria-label="删除轨迹文件"]'), null)
  assert.equal(document.querySelectorAll('svg.track-map-svg').length, 0)
  const trigger = document.querySelector('.track-card-upload-trigger')
  assert.match(trigger.textContent, /尚未上传轨迹/)
  assert.match(trigger.textContent, /点击或拖拽 GPX 文件上传/)
})

test('轨迹加载失败时隐藏展开按钮并保留 role=alert 错误提示', async (t) => {
  const { TrackMap } = makeTrackMap({
    fetchGpxTrack: async () => { throw new Error('读取 GPX 轨迹失败。') },
  })
  const TrackCard = makeTrackCard(TrackMap)
  await mount(React.createElement(TrackCard, {
    ...cardDefaults,
    mode: 'edit',
    trackUrl: '/api/v1/results/7/track/file?v=bad',
    trackName: 'bad.gpx',
    hasTrack: true,
  }), t)
  await settle()
  await toggleCard(true)
  await settle()
  assert.equal(document.querySelector('button[aria-label="展开地图"]'), null)
  assert.equal(document.querySelector('.track-card-map-overlay'), null)
  assert.equal(document.querySelectorAll('svg.track-map-svg').length, 0)
  const alert = document.querySelector('[role="alert"]')
  assert.ok(alert)
  assert.match(alert.textContent, /读取 GPX 轨迹失败/)
  assert.match(document.querySelector('.track-card-title').textContent, /GPX 轨迹/)
  assert.ok(document.querySelector('.track-card-upload-trigger'))
  assert.ok(document.querySelector('button[aria-label="删除轨迹文件"]'))
})

test('相同轨迹 URL 共享下载与解析结果，重新挂载也不重复请求', async (t) => {
  const trackUrl = '/api/v1/results/8/track/file?v=cache-a'
  const { TrackMap, calls } = makeTrackMap()
  const { root } = await mount(React.createElement('div', null,
    React.createElement(TrackMap, { trackUrl, trackName: 'cached.gpx' }),
    React.createElement(TrackMap, { trackUrl, trackName: 'cached.gpx' }),
  ), t)
  await settle()
  assert.equal(calls.fetch, 1)
  assert.equal(calls.parse, 1)
  assert.equal(document.querySelectorAll('svg.track-map-svg').length, 2)
  const ids = [...document.querySelectorAll('pattern[id]')].map((node) => node.id)
  assert.equal(new Set(ids).size, 2)

  await act(async () => {
    root.render(React.createElement(TrackMap, { key: 'remount', trackUrl, trackName: 'cached.gpx' }))
  })
  await settle()
  assert.equal(calls.fetch, 1)
  assert.equal(calls.parse, 1)
  assert.equal(document.querySelectorAll('svg.track-map-svg').length, 1)
})

test('地图弹窗与轨迹卡片样式：44px 触达、焦点环、比例缩放、响应式与暗色/越野主题令牌', () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
  const theme = readFileSync(new URL('../src/theme.css', import.meta.url), 'utf8')
  assert.match(css, /\.track-card-actions :is\(a, button\) \{[\s\S]*?min-height: 44px; min-width: 44px;/)
  assert.match(css, /\.track-card-upload-trigger \{[\s\S]*?min-height: 44px;/)
  assert.match(css, /\.track-map-dialog-close \{[\s\S]*?width: 44px; height: 44px; min-width: 44px;/)
  assert.match(css, /\.track-map-dialog-close:focus-visible \{\s*outline: 2px solid var\(--focus-color\); outline-offset: 2px; box-shadow: 0 0 0 3px var\(--focus-ring\);/)
  assert.match(css, /\.track-map-dialog-overlay \{[\s\S]*?position: fixed; inset: 0; z-index: var\(--z-dialog\);/)
  assert.match(css, /\.track-map-dialog \{[\s\S]*?width: min\(1200px, 100%\); height: min\(86vh, 820px\); max-height: calc\(100dvh - 32px\);/)
  assert.match(css, /\.track-map-dialog-body \{\s*display: grid; grid-template-rows: minmax\(0, 1fr\) auto;/)
  assert.match(css, /\.track-map-dialog-body \.track-map-canvas,\s*\.track-map-dialog-body \.track-map-svg \{ height: 100%; min-height: 0; max-height: 100% \}/)
  assert.match(css, /@media \(max-width: 680px\) \{\s*\.track-map-dialog-overlay \{ padding: var\(--space-2\) \}/)
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*\.track-map-dialog-close/)
  assert.match(css, /\.personal-result-track-status \.personal-result-splits \{[\s\S]*?grid-column: auto;/)
  // 分段表无滚动区域、无最小宽度，自然撑开
  assert.doesNotMatch(css, /personal-result-splits-scroll/)
  assert.doesNotMatch(css, /max-height: 380px/)
  assert.match(css, /\.personal-result-splits-wrap \{\s*max-width: 100%;\s*min-width: 0;\s*border: 1px solid var\(--border\);/)
  assert.match(css, /\.personal-result-splits-table \{\s*width: 100%;\s*border-collapse: collapse;/)
  // 收起/展开按钮与悬浮图标
  assert.match(css, /\.track-card-actions \.track-card-toggle \{\s*border-color: var\(--primary-border\); background: var\(--primary-light\); color: var\(--primary\);\s*\}/)
  assert.match(css, /\.track-card-collapsible \{ display: grid; gap: var\(--space-3\); min-width: 0 \}/)
  assert.match(css, /\.track-card-collapsible\[hidden\] \{ display: none \}/)
  assert.match(css, /\.track-card-map-pane \{ position: relative; min-width: 0; display: grid; min-height: 0 \}/)
  assert.match(css, /\.track-card-map-overlay \{\s*position: absolute; top: calc\(var\(--space-3\) \+ var\(--space-2\)\); right: calc\(var\(--space-3\) \+ var\(--space-2\)\);\s*z-index: 2; display: flex; align-items: center; gap: var\(--space-2\);\s*pointer-events: none;\s*\}/)
  assert.match(css, /\.track-card-map-overlay\[hidden\] \{ display: none \}/)
  assert.match(css, /\.track-card-map-icon \{\s*pointer-events: auto;\s*display: inline-grid; place-items: center;\s*width: 44px; height: 44px; min-width: 44px; min-height: 44px; padding: 0;/)
  assert.match(css, /\.track-card-map-icon:focus-visible \{\s*outline: 2px solid var\(--focus-color\); outline-offset: 2px;\s*box-shadow: 0 0 0 3px var\(--focus-ring\)/)
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*\.track-card-map-icon/)
  // 宽屏并排等高
  assert.match(css, /\.track-card-body:has\(\.personal-result-splits-table\) \{\s*grid-template-columns: minmax\(0, 1\.15fr\) minmax\(0, 1fr\);\s*align-items: stretch;\s*\}/)
  // 编辑表单删除图标（44px、危险色、焦点环）
  assert.match(css, /\.personal-result-form \.personal-result-actions \.btn\.personal-result-delete-icon \{[\s\S]*?flex: 0 0 44px; width: 44px; min-width: 44px;[\s\S]*?color: var\(--red\);/)
  assert.match(css, /\.personal-result-form \.personal-result-actions \.btn\.personal-result-delete-icon:focus-visible \{[\s\S]*?outline: 2px solid var\(--focus-color\);\s*outline-offset: 2px;\s*box-shadow: 0 0 0 3px var\(--focus-ring\);/)
  assert.match(css, /\.personal-result-form \.personal-result-actions \.btn\.personal-result-delete-icon:disabled \{ opacity: \.55; cursor: not-allowed \}/)
  assert.match(theme, /\[data-theme="trail"\] \.track-card-upload-trigger \{ color: var\(--text\); background: var\(--surface\); border-color: var\(--primary-border\) \}/)
  assert.match(theme, /\[data-theme="trail"\] \.track-card-actions \.track-card-delete:hover:not\(:disabled\) \{[^}]*var\(--trail-status-red\)/)
  assert.match(theme, /\[data-theme="trail"\] \.personal-result-form \.personal-result-actions \.btn\.personal-result-delete-icon \{[\s\S]*?var\(--trail-status-red\)/)
})

test('行内 SVG 地图按容器实际尺寸重新投影（等高布局、窗口缩放），且不重复拉取/解析 GPX', async (t) => {
  const { TrackMap, calls } = makeTrackMap()
  const observers = []
  class FakeResizeObserver {
    constructor(callback) { this.callback = callback; this.nodes = []; observers.push(this) }
    observe(node) { this.nodes.push(node) }
    disconnect() { this.nodes = [] }
  }
  const previousResizeObserver = globalThis.ResizeObserver
  let rect = { width: 500, height: 640 }
  globalThis.ResizeObserver = FakeResizeObserver
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const previousRect = dom.window.Element.prototype.getBoundingClientRect
  dom.window.Element.prototype.getBoundingClientRect = () => ({
    width: rect.width, height: rect.height, top: 0, left: 0, right: rect.width, bottom: rect.height, x: 0, y: 0, toJSON() {},
  })
  const root = createRoot(document.getElementById('root'))
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
    if (previousResizeObserver === undefined) delete globalThis.ResizeObserver
    else globalThis.ResizeObserver = previousResizeObserver
  })
  await act(async () => {
    root.render(React.createElement(TrackMap, { trackUrl: '/api/v1/results/10/track/file?v=resize', trackName: 'resize.gpx' }))
  })
  await settle()
  assert.equal(calls.fetch, 1)
  assert.equal(calls.parse, 1)
  const svg = document.querySelector('svg.track-map-svg')
  assert.ok(svg)
  assert.equal(svg.getAttribute('viewBox'), '0 0 500 640')
  const lastProjection = calls.project[calls.project.length - 1]
  assert.deepEqual(lastProjection, { width: 500, height: 640, padding: 40 })
  const svgObserver = observers.find((observer) => observer.nodes.includes(svg))
  assert.ok(svgObserver)
  // 分段撑开或窗口缩放后容器变矮变宽：SVG 按新尺寸重新投影
  rect = { width: 900, height: 320 }
  await act(async () => { svgObserver.callback() })
  await settle()
  assert.equal(document.querySelector('svg.track-map-svg').getAttribute('viewBox'), '0 0 900 320')
  assert.deepEqual(calls.project[calls.project.length - 1], { width: 900, height: 320, padding: 32 })
  assert.equal(calls.fetch, 1)
  assert.equal(calls.parse, 1)
})
