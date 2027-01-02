// 管理端列表分页：翻页只更新表格数据，保持页面高度、表头与焦点稳定，不滚动整页。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { statusMap } from '../src/data/status.js'
import { reviewStatusLabels, reviewStatusOptions } from '../src/data/review.js'
import { RACE_SOURCE_FILTER_OPTIONS } from '../src/data/raceSources.js'
import {
  RESIZE_DEBOUNCE_MS,
  adminRacesPageUrl,
  clampPage,
  pageSizeForViewport,
  tableAreaMinHeight,
} from '../src/admin/racesPagination.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const src = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

function stripImports(path) {
  return src(path)
    .replace(/^\uFEFF/, '')
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"]\s*$/gm, '')
    .replace(/^export\s+default\s+function\s+/gm, 'function ')
}

function loadPagination() {
  const code = transformSync(stripImports('src/admin/Pagination.jsx'), { loader: 'jsx' }).code
  return new Function('React', 'useEffect', 'useRef', `${code}; return Pagination`)(
    React, React.useEffect, React.useRef,
  )
}
const Pagination = loadPagination()

function rowSet(prefix) {
  return Array.from({ length: 3 }, (_, i) => ({
    id: `${prefix}-${i + 1}`,
    name: `${prefix}赛事${i + 1}`,
    type: 'trail',
    date: '2026-05-01',
    status: 'open',
    reviewStatus: 'reviewed',
    recommendationStars: 5,
    hidden: false,
    version: 1,
  }))
}

async function mountDataMaintenance(t, options = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/admin' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  globalThis.Event = dom.window.Event

  const scrollCalls = []
  const submits = []
  dom.window.scrollTo = (...args) => { scrollCalls.push(['scrollTo', ...args]) }
  dom.window.scrollBy = (...args) => { scrollCalls.push(['scrollBy', ...args]) }
  dom.window.Element.prototype.scrollIntoView = function scrollIntoView(...args) {
    scrollCalls.push(['scrollIntoView', ...args])
  }
  dom.window.document.addEventListener('submit', (event) => {
    submits.push(event)
    event.preventDefault()
  })

  const calls = []
  const pending = []
  const request = (url) => {
    calls.push(url)
    const params = new URLSearchParams(url.split('?')[1] || '')
    const offset = Number(params.get('offset'))
    const limit = Number(params.get('limit'))
    let resolve
    let reject
    const promise = new Promise((res, rej) => { resolve = res; reject = rej })
    pending.push({
      url,
      offset,
      limit,
      resolve: () => resolve({
        races: options.rowsByOffset
          ? options.rowsByOffset(offset, limit)
          : rowSet(`第${offset / 11 + 1}页`),
        total: options.total ?? 25,
        publishedCount: options.publishedCount ?? 20,
        hiddenCount: options.hiddenCount ?? 5,
      }),
      reject,
    })
    return promise
  }

  const body = stripImports('admin/DataMaintenance.jsx')
  const code = transformSync(body, { loader: 'jsx' }).code
  const Icon = () => null
  const Dropdown = ({ value, options: opts = [], onChange, ariaLabel, disabled }) => React.createElement(
    'select',
    {
      'aria-label': ariaLabel,
      value,
      disabled,
      onChange: (event) => onChange?.(event.target.value),
    },
    opts.map((option) => React.createElement('option', { key: option.value, value: option.value }, option.label)),
  )
  const Link = ({ to, children, ...rest }) => React.createElement('a', { href: to, ...rest }, children)
  const QualitySummary = () => null
  const RecommendationRating = ({ value }) => React.createElement(
    'span',
    { 'aria-label': `推荐星级 ${Number(value) || 0} 星` },
    '★'.repeat(Number(value) || 0),
  )
  const location = options.location || { search: '', state: null }
  const names = [
    'React', 'useEffect', 'useRef', 'useState',
    'Link', 'useLocation', 'useNavigate',
    'offline', 'request', 'statusMap', 'reviewStatusLabels', 'reviewStatusOptions', 'RACE_SOURCE_FILTER_OPTIONS',
    'Dropdown', 'QualitySummary', 'Pagination',
    'IconPlus', 'IconSearch', 'IconCalendar', 'RecommendationRating',
    'RESIZE_DEBOUNCE_MS', 'adminRacesPageUrl', 'clampPage', 'pageSizeForViewport', 'tableAreaMinHeight',
  ]
  const vals = [
    React, React.useEffect, React.useRef, React.useState,
    Link, () => location, () => () => {},
    options.offline ?? false, request, statusMap, reviewStatusLabels, reviewStatusOptions, RACE_SOURCE_FILTER_OPTIONS,
    Dropdown, QualitySummary, Pagination,
    Icon, Icon, Icon, RecommendationRating,
    RESIZE_DEBOUNCE_MS, adminRacesPageUrl, clampPage, pageSizeForViewport, tableAreaMinHeight,
  ]
  const DataMaintenance = new Function(...names, `${code}; return DataMaintenance`)(...vals)

  const root = createRoot(dom.window.document.getElementById('root'))
  await act(async () => { root.render(React.createElement(DataMaintenance)) })
  await act(async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve() })

  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.Event
  })

  return {
    doc: dom.window.document,
    window: dom.window,
    calls,
    pending,
    scrollCalls,
    submits,
    async settleAt(index) {
      await act(async () => {
        pending[index].resolve()
        for (let i = 0; i < 8; i += 1) await Promise.resolve()
      })
    },
    async click(node) {
      await act(async () => { node.click() })
    },
  }
}

test('/admin 赛事记录分页：翻页只切换表格内容，表头/高度/焦点稳定且不滚动整页', async (t) => {
  const ui = await mountDataMaintenance(t)
  assert.equal(ui.calls[0], 'admin/races?limit=11&offset=0')
  await ui.settleAt(0)

  const region = ui.doc.querySelector('[aria-label="赛事记录表格，可横向滚动"]')
  const thead = region.querySelector('thead')
  const minHeight = region.style.minHeight
  assert.equal(minHeight, `${tableAreaMinHeight(11)}px`)
  assert.match(region.textContent, /第1页赛事1/)
  assert.match(ui.doc.body.textContent, /第 1 \/ 3 页 · 共 25 场 · 每页 11 行/)

  const status = ui.doc.querySelector('.race-records-pagination [role="status"]')
  assert.equal(status.getAttribute('aria-live'), 'polite')
  assert.match(status.textContent, /第 1 \/ 3 页/)

  const [prev, next] = [...ui.doc.querySelectorAll('.pagination-actions button')]
  assert.equal(prev.type, 'button')
  assert.equal(next.type, 'button')
  assert.equal(prev.disabled, true)
  assert.equal(next.disabled, false)

  next.focus()
  assert.equal(ui.doc.activeElement, next)
  const focusCalls = []
  const originalFocus = next.focus.bind(next)
  next.focus = (opts) => { focusCalls.push(opts); originalFocus(opts) }
  Object.defineProperty(ui.window, 'scrollY', { value: 240, writable: true, configurable: true })
  const scrollYBefore = ui.window.scrollY

  await ui.click(next)

  // 加载中：表格容器与表头保持原位，按钮仍可操作，焦点不丢。
  assert.equal(ui.calls.at(-1), 'admin/races?limit=11&offset=11')
  assert.equal(ui.window.scrollY, scrollYBefore)
  const loadingRegion = ui.doc.querySelector('[aria-label="赛事记录表格，可横向滚动"]')
  assert.equal(loadingRegion, region)
  assert.equal(loadingRegion.querySelector('thead'), thead)
  assert.equal(loadingRegion.getAttribute('aria-busy'), 'true')
  assert.equal(loadingRegion.style.minHeight, minHeight)
  assert.equal(next.disabled, false)
  assert.equal(prev.disabled, false)
  assert.equal(ui.doc.activeElement, next)
  assert.equal(ui.doc.querySelector('.race-records-pagination [role="status"]'), status)
  assert.match(status.textContent, /正在读取当页赛事/)

  await ui.settleAt(1)

  assert.equal(ui.doc.querySelector('.race-records-pagination [role="status"]'), status)
  assert.match(region.textContent, /第2页赛事1/)
  assert.doesNotMatch(region.textContent, /第1页赛事1/)
  assert.equal(loadingRegion.querySelector('thead'), thead)
  assert.equal(region.getAttribute('aria-busy'), 'false')
  assert.equal(region.style.minHeight, minHeight)
  assert.equal(ui.doc.activeElement, next)
  assert.match(status.textContent, /第 2 \/ 3 页 · 共 25 场 · 每页 11 行/)
  assert.ok(focusCalls.length > 0)
  assert.ok(focusCalls.every((opts) => opts && opts.preventScroll === true))
  assert.equal(ui.window.scrollY, scrollYBefore)
  assert.equal(ui.scrollCalls.length, 0)
  assert.equal(ui.submits.length, 0)
})

test('/admin 赛事记录分页：到末页禁用下一页，焦点无滚动落到表格容器', async (t) => {
  const ui = await mountDataMaintenance(t)
  await ui.settleAt(0)
  const [prev, next] = [...ui.doc.querySelectorAll('.pagination-actions button')]
  const region = ui.doc.querySelector('[aria-label="赛事记录表格，可横向滚动"]')

  await ui.click(next)
  await ui.settleAt(1)
  assert.match(region.textContent, /第2页赛事1/)
  assert.equal(next.disabled, false)
  next.focus()
  assert.equal(ui.doc.activeElement, next)

  const focusCalls = []
  const originalRegionFocus = region.focus.bind(region)
  region.focus = (opts) => { focusCalls.push(opts); originalRegionFocus(opts) }

  await ui.click(next)

  // 目标页为最后一页：下一页按钮立即按边界禁用，焦点转移到表格容器且不滚动。
  assert.equal(ui.calls.at(-1), 'admin/races?limit=11&offset=22')
  assert.equal(next.disabled, true)
  assert.equal(prev.disabled, false)
  assert.equal(ui.doc.activeElement, region)
  assert.ok(focusCalls.length > 0)
  assert.ok(focusCalls.every((opts) => opts && opts.preventScroll === true))
  assert.equal(region.style.minHeight, `${tableAreaMinHeight(11)}px`)

  await ui.settleAt(2)
  assert.match(region.textContent, /第3页赛事1/)
  assert.equal(ui.doc.activeElement, region)
  assert.match(ui.doc.body.textContent, /第 3 \/ 3 页 · 共 25 场 · 每页 11 行/)
  assert.equal(next.disabled, true)
  assert.equal(prev.disabled, false)
  assert.equal(ui.scrollCalls.length, 0)
  assert.equal(ui.submits.length, 0)

  // 末页行数少也不塌缩高度。
  assert.equal(region.style.minHeight, `${tableAreaMinHeight(11)}px`)
})

test('/admin 数据维护：正常状态去掉描述行，离线提示仅在离线时渲染，已保存提示保留', async (t) => {
  const online = await mountDataMaintenance(t)
  assert.doesNotMatch(online.doc.body.textContent, /保存立即生效/)
  assert.doesNotMatch(online.doc.body.textContent, /离线预览仅供查看/)
  await online.settleAt(0)
  assert.doesNotMatch(online.doc.body.textContent, /保存立即生效/)
})

test('/admin 数据维护：离线提示与已保存提示', async (t) => {
  const offlineUi = await mountDataMaintenance(t, { offline: true })
  assert.match(offlineUi.doc.body.textContent, /离线预览仅供查看，无法保存修改。/)
  assert.doesNotMatch(offlineUi.doc.body.textContent, /保存立即生效/)
  await offlineUi.settleAt(0)
})

test('/admin 数据维护：已保存提示保持原样', async (t) => {
  const savedUi = await mountDataMaintenance(t, {
    location: { search: '', state: { saved: '测试赛事' } },
  })
  const saved = [...savedUi.doc.querySelectorAll('[role="status"]')]
    .find((node) => node.textContent === '已保存「测试赛事」')
  assert.ok(saved)
  await savedUi.settleAt(0)
})

test('赛事记录表：除赛事名称列外单行不换行，并给非名称列最小宽度', () => {
  const maintenance = src('admin/DataMaintenance.jsx')
  const css = src('admin/admin.css')
  assert.match(maintenance, /<table className="race-records-table"/)
  for (const column of [
    'race-col-name',
    'race-col-type',
    'race-col-date',
    'race-col-registration',
    'race-col-review',
    'race-col-rating',
    'race-col-visibility',
    'race-col-ops',
  ]) {
    assert.match(maintenance, new RegExp(column))
  }
  assert.match(css, /\.race-records-table \{ min-width: 920px; \}/)
  assert.match(css, /\.race-records-table th,\s*\.race-records-table td \{ white-space: nowrap; \}/)
  assert.match(css, /\.race-records-table td\.race-col-name \{ white-space: normal;/)
  assert.match(css, /\.race-records-table \.race-col-type \{ min-width: 64px; \}/)
  assert.match(css, /\.race-records-table \.race-col-date \{ min-width: 96px; \}/)
  assert.match(css, /\.race-records-table \.race-col-review \{ min-width: 128px; \}/)
  assert.match(css, /\.race-records-table \.race-col-ops \{ min-width: 132px; \}/)
  assert.match(css, /\.table-wrap \{ width: 100%; overflow-x: auto; \}/)
})
