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
        React.createElement('div', {
          className: 'personal-result-splits-scroll', tabIndex: 0, role: 'region', 'aria-label': '每公里分段表格（可横向滚动）',
        }, React.createElement('table', { className: 'personal-result-splits-table' },
          React.createElement('tbody', null,
            React.createElement('tr', null, React.createElement('td', null, '04:58'))))))
    }
    return null
  }
  return new Function(
    'React', 'useEffect', 'useRef', 'useState', 'TrackMap', 'TrackSplits',
    'IconRoute', 'IconTrash', 'IconDownload', 'IconExpand', 'TRACK_ACCEPT',
    `${trackCardCode}; return TrackCard`,
  )(React, React.useEffect, React.useRef, React.useState, TrackMap, TrackSplits, Icon, Icon, Icon, Icon, '.gpx')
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

test('展开按钮打开全屏地图弹窗：标题/关闭按钮、唯一地图、焦点陷阱与归还、滚动锁、Esc 与遮罩关闭且不重复拉取 GPX', async (t) => {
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
  assert.equal(calls.fetch, 1)
  assert.equal(calls.parse, 1)
  assert.equal(document.querySelectorAll('.track-card-title').length, 1)
  assert.match(document.querySelector('.track-card-title').textContent, /GPX 轨迹/)
  assert.equal(document.querySelectorAll('.track-card-title').length, 1)
  assert.match(document.querySelector('.track-map-provider').textContent, /轨迹预览/)
  const trigger = document.querySelector('button[aria-label="展开地图"]')
  assert.ok(trigger)
  assert.equal(trigger.tagName, 'BUTTON')
  assert.equal(trigger.getAttribute('type'), 'button')
  assert.match(trigger.textContent, /展开/)

  document.body.style.overflow = 'clip'
  document.documentElement.style.overflow = 'auto'
  trigger.focus()
  await clickNode(trigger)

  const dialog = document.querySelector('[role="dialog"]')
  assert.ok(dialog)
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
  const { root } = await mount(React.createElement(TrackMap, props), t)
  await settle()
  assert.equal(fetchCount, 1)
  assert.equal(parseCount, 1)
  assert.equal(renders, 1)
  assert.ok(resizes >= 1)
  assert.equal(document.querySelectorAll('.track-map-canvas').length, 1)
  assert.equal(document.querySelector('[role="dialog"]'), null)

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

test('查看态合并卡片：单一 GPX 轨迹标题、无删除/上传入口，仅保留下载与展开，轨迹文件信息可见', async (t) => {
  const { TrackMap } = makeTrackMap()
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
  assert.match(card.querySelector('.track-card-file').textContent, /view\.gpx/)
  assert.equal(card.querySelector('button[aria-label="删除轨迹文件"]'), null)
  assert.equal(card.querySelector('.track-card-upload-trigger'), null)
  assert.equal(card.querySelector('input[type="file"]'), null)
  const download = card.querySelector('a.track-card-download')
  assert.ok(download)
  assert.equal(download.getAttribute('href'), '/api/v1/results/5/track/file')
  assert.equal(download.getAttribute('download'), 'view.gpx')
  assert.match(download.textContent, /下载轨迹/)
  assert.ok(card.querySelector('button[aria-label="展开地图"]'))
  assert.equal(card.querySelectorAll('.track-map-provider').length, 1)
  assert.match(card.querySelector('.track-map-provider').textContent, /轨迹预览/)
  const region = card.querySelector('[role="region"]')
  assert.ok(region)
  assert.equal(region.tabIndex, 0)
  assert.ok(card.querySelector('.personal-result-splits-table'))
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
    onTrackFile: (file) => selected.push(file),
    onDeleteTrack: () => { deleted += 1 },
  }
  const { root } = await mount(React.createElement(TrackCard, baseProps), t)
  await settle()
  const trigger = document.querySelector('.track-card-upload-trigger')
  assert.ok(trigger)
  assert.equal(trigger.tagName, 'BUTTON')
  assert.equal(trigger.getAttribute('type'), 'button')
  assert.match(trigger.textContent, /已上传：old\.gpx/)
  assert.match(trigger.textContent, /点击或拖拽 GPX 文件替换/)
  trigger.focus()
  assert.equal(document.activeElement, trigger)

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
  savingTrigger.click()
  assert.equal(inputClicks, 1)
  assert.match(document.querySelector('.track-card-drop-hint').textContent, /处理中…/)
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
  const card = document.querySelector('.personal-result-track-status')
  assert.equal((card.textContent.match(/GPX 轨迹/g) || []).length, 1)
  assert.match(card.querySelector('.track-card-file-state').textContent, /已上传轨迹/)
  assert.doesNotMatch(card.querySelector('.track-card-file-state').textContent, /已上传：/)
})

test('无轨迹编辑态与加载失败：隐藏展开按钮，显示上传空态或错误提示', async (t) => {
  const { TrackMap } = makeTrackMap()
  const TrackCard = makeTrackCard(TrackMap)
  await mount(React.createElement(TrackCard, { ...cardDefaults, mode: 'edit' }), t)
  await settle()
  assert.equal(document.querySelector('button[aria-label="展开地图"]'), null)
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
  assert.equal(document.querySelector('button[aria-label="展开地图"]'), null)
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
  assert.match(css, /\.personal-result-splits-scroll \{\s*max-width: 100%;\s*overflow-x: auto;/)
  assert.match(theme, /\[data-theme="trail"\] \.track-card-upload-trigger \{ color: var\(--text\); background: var\(--surface\); border-color: var\(--primary-border\) \}/)
  assert.match(theme, /\[data-theme="trail"\] \.track-card-actions \.track-card-delete:hover:not\(:disabled\) \{[^}]*var\(--trail-status-red\)/)
})
