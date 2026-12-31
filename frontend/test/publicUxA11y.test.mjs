import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { useOpenRaces, useRaceFeed } from '../src/hooks/useRaceFeed.js'

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
const styles = read('styles.css')
const glass = read('glass.css')
const theme = read('theme.css')
const layout = read('components/Layout.jsx')
const raceList = read('pages/RaceList.jsx')
const raceDetail = read('pages/RaceDetail.jsx')
const overview = read('pages/RaceOverview.jsx')
const api = read('api.jsx')
const apiClient = read('apiClient.js')

const channel = (value) => {
  const n = parseInt(value, 16) / 255
  return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4
}
const luminance = (hex) => {
  const clean = hex.replace('#', '')
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean
  const [r, g, b] = [full.slice(0, 2), full.slice(2, 4), full.slice(4, 6)].map(channel)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
const assertContrast = (a, b, min, label) => {
  const value = contrast(a, b)
  assert.ok(value >= min, `${label}: ${a} on ${b} = ${value.toFixed(2)} < ${min}`)
}
const rootBlock = styles.match(/:root\s*\{([\s\S]*?)\}/)[1]
const trailBlock = theme.match(/:root\[data-theme="trail"\]\s*\{([\s\S]*?)\}/)[1]
const token = (block, name) => block.match(new RegExp(`${name}:\\s*([^;]+)`))?.[1].trim()

test('主题令牌：控件边框、焦点环与深色 Hero 文本达到 WCAG 对比度', () => {
  assert.equal(token(rootBlock, '--control-border'), '#7C8AA0')
  assert.equal(token(rootBlock, '--field-border'), 'var(--control-border)')
  assert.equal(token(rootBlock, '--focus-color'), '#1D4ED8')
  assert.equal(token(rootBlock, '--focus-ring'), '#1D4ED8')
  assert.equal(token(rootBlock, '--admin-focus'), '#1D4ED8')
  assert.equal(token(trailBlock, '--control-border'), '#7E7867')
  assert.equal(token(trailBlock, '--focus-color'), '#2A6B50')
  assert.equal(token(trailBlock, '--trail-focus-ring'), '#2A6B50')
  assert.equal(token(trailBlock, '--focus-ring'), 'var(--trail-focus-ring)')
  assert.equal(token(trailBlock, '--admin-focus'), '#2A6B50')

  for (const bg of ['#FFFFFF', '#F8FAFC', '#F1F5F9']) {
    assertContrast('#7C8AA0', bg, 3, 'classic control border')
    assertContrast('#1D4ED8', bg, 3, 'classic focus ring')
    assertContrast('#1D4ED8', bg, 3, 'classic admin focus')
  }
  for (const bg of ['#FBF8F1', '#F3EFE5', '#EAE6DA']) {
    assertContrast('#7E7867', bg, 3, 'trail control border')
    assertContrast('#2A6B50', bg, 3, 'trail focus ring')
    assertContrast('#2A6B50', bg, 3, 'trail admin focus')
  }
  assertContrast('#DBEAFE', '#1E40AF', 4.5, 'classic preview foot')
  assertContrast('#DBEAFE', '#1D4ED8', 4.5, 'classic preview foot lighter hero')
  assertContrast('#FFE8CC', '#1D4ED8', 4.5, 'classic special badge on hero')
  assertContrast('#FFE8CC', '#1E40AF', 4.5, 'classic special badge on dark hero')
  assertContrast('#F3E1CB', '#103627', 4.5, 'trail preview/hero muted')
  assertContrast('#FBF8F1', '#103627', 4.5, 'trail hero text')
  assert.match(styles, /\.preview-foot \{[\s\S]*?color: var\(--on-hero-muted\)/)
  assert.match(styles, /\.preview-foot \{[\s\S]*?border-top: 1px dashed rgba\(255, 255, 255, \.25\)/)
  assert.match(styles, /\.preview-groups \.cap \{[^}]*color: var\(--on-hero-muted\)/)
  assert.match(styles, /\.preview-group \{[^}]*color: var\(--on-hero-muted\)/)
  assert.match(styles, /\.preview-group b \{[^}]*color: var\(--on-hero-muted\)/)
  assert.match(styles, /\.preview-hero-card \.preview-foot b \{ color: var\(--on-hero-amber\) !important \}/)
})

test('状态徽章与 pill 在经典/林野主题使用不透明高对比配色', () => {
  const statusBlock = glass.match(/\.status\.open\{[^}]+\}[\s\S]*?\.status\.full\{[^}]+\}/)?.[0] || ''
  assert.match(statusBlock, /\.status\.open\{background:var\(--green-bg\);color:var\(--green\)\}/)
  assert.match(statusBlock, /\.status\.soon\{background:var\(--amber-bg\);color:var\(--amber\)\}/)
  assert.match(statusBlock, /\.status\.closed\{background:var\(--slate-bg\);color:var\(--dim\)\}/)
  assert.match(statusBlock, /\.status\.full\{background:var\(--red-bg\);color:var\(--red\)\}/)
  assert.doesNotMatch(statusBlock, /rgba\(/, 'status badges must use opaque token backgrounds')
  assert.match(styles, /\.status\.closed \{ background: var\(--slate-bg\); color: var\(--dim\) \}/)
  assert.match(styles, /^\.pill \{[\s\S]*?color: var\(--dim\)/m)

  for (const [fg, bg] of [['#15803D', '#DCFCE7'], ['#B45309', '#FEF3C7'], ['#B91C1C', '#FEE2E2'], ['#475569', '#F1F5F9']]) {
    assertContrast(fg, bg, 4.5, 'classic badge/pill')
  }
  for (const [fg, bg] of [['#1E5B3F', '#E5EBDD'], ['#9A4E12', '#F3E1CB'], ['#991B1B', '#FEE2E2'], ['#405148', '#EAE6DA']]) {
    assertContrast(fg, bg, 4.5, 'trail badge/pill')
  }
  assert.match(glass, /\.race-badges \.status\.open|\.status\.open/, 'glass status override remains')
  assert.doesNotMatch(styles, /\.race-badges \.status\.open \{[^}]*rgba\(22, 163, 74/)
})

test('赛事总览消除硬编码灰字并修复焦点、ended 徽章与触控尺寸', () => {
  for (const old of ['#7A847C', '#6C7970', '#A09A8A', '#79756A', '#7C786C']) {
    assert.ok(!styles.includes(old), `overview hardcoded gray ${old} removed`)
  }
  const ovPage = styles.match(/\.ov-page \{[\s\S]*?\}/)?.[0] || ''
  assert.match(ovPage, /--ov-ended-bg: #EAE4D7/)
  assert.match(ovPage, /--ov-ended-ink: #4A554E/)
  assert.match(ovPage, /--ov-focus: var\(--ov-forest\)/)
  assert.match(ovPage, /--ov-focus-on-dark: #F2B469/)
  assert.match(styles, /\.ov-kpi-idx \{[^}]*color: var\(--ov-muted\)/)
  assert.match(styles, /\.ov-kpi-sub \{[^}]*color: var\(--ov-muted\)/)
  assert.match(styles, /\.ov-idx \{[^}]*color: var\(--ov-muted\)/)
  assert.match(styles, /\.ov-month-labels span \{[^}]*color: var\(--ov-muted\)/)
  assert.match(styles, /\.ov-note, \.ov-hint \{[^}]*color: var\(--ov-muted\)/)
  assert.match(styles, /\.ov-rcard-dl \{[^}]*color: var\(--ov-muted\)/)
  assert.match(styles, /\.ov-link-sub \{[^}]*color: var\(--ov-muted\)/)
  assert.match(styles, /\.ov-rcard\.is-over \{ border-left-color: var\(--ov-muted\); background: var\(--ov-paper\) \}/)
  assert.doesNotMatch(styles, /\.ov-rcard\.is-over \{ opacity/)
  assert.match(styles, /\.ov-rcard\.is-over \.ov-rcard-badge \{ background: var\(--ov-ended-bg\); color: var\(--ov-ended-ink\) \}/)
  assert.match(styles, /\.ov-pill--ended \{ background: var\(--ov-ended-bg\); color: var\(--ov-ended-ink\) \}/)
  assert.match(styles, /\.ov-page :focus-visible \{ outline: 2px solid var\(--ov-focus\)/)
  assert.match(styles, /\.ov-hero :focus-visible, \.ov-fcard:focus-visible \{ outline-color: var\(--ov-focus-on-dark\) \}/)
  assert.match(theme, /--ov-ended-bg: var\(--slate-bg\); --ov-ended-ink: var\(--dim\)/)
  assert.match(theme, /--ov-focus: var\(--forest\); --ov-focus-on-dark: var\(--hero-highlight\)/)

  assertContrast('#4A554E', '#EAE4D7', 4.5, 'classic overview ended badge')
  assertContrast('#5D6C64', '#FBF8F1', 4.5, 'overview muted on card')
  assertContrast('#5D6C64', '#F3EFE5', 4.5, 'overview muted on paper')
  assertContrast('#163E2E', '#F3EFE5', 3, 'overview focus on paper')
  assertContrast('#163E2E', '#FBF8F1', 3, 'overview focus on card')
  assertContrast('#F2B469', '#103627', 3, 'overview focus on dark hero')
  assertContrast('#F2B469', '#173F30', 3, 'overview focus on dark focus card')

  assert.match(styles, /@media \(max-width: 680px\), \(pointer: coarse\) \{\s*\.ov-chip, \.ov-link-main, \.ov-link-sub, \.ov-btn-more \{ min-height: 44px;/)
})

test('控件边框、焦点规则与主题覆盖消除低透明度与遗漏', () => {
  assert.match(styles, /--admin-focus: #1D4ED8/)
  assert.ok(!styles.includes('#93C5FD'))
  assert.ok(!styles.includes('rgba(37, 99, 235, .16)'))
  assert.match(styles, /:where\(a, button, input, select, textarea, summary, \[tabindex\]\):focus-visible \{\s*outline: 2px solid var\(--focus-color\);/)
  assert.match(styles, /\.main-content:focus-visible \{ outline: 2px solid var\(--focus-color\); outline-offset: -2px \}/)
  assert.match(styles, /button\.stat:focus-visible \{ outline: 2px solid var\(--focus-color\); outline-offset: 2px \}/)
  assert.match(styles, /\.seg-check input:focus-visible \{ outline: 2px solid var\(--focus-color\); outline-offset: 2px \}/)
  assert.match(styles, /\.seg-check input \{[^}]*border: 1\.5px solid var\(--control-border\);[^}]*background: var\(--surface\)/)
  assert.match(styles, /\.nav-search input:focus \{[^}]*box-shadow: 0 0 0 3px var\(--focus-ring\)/)
  assert.match(styles, /\.search input:focus \{[^}]*box-shadow: 0 0 0 3px var\(--focus-ring\)/)
  assert.match(styles, /\.field-block input:focus, \.field-block textarea:focus \{[^}]*box-shadow: 0 0 0 3px var\(--focus-ring\)/)
  assert.match(styles, /\.dropdown-trigger:focus-visible \{\s*outline: none; border-color: var\(--primary\); box-shadow: 0 0 0 3px var\(--focus-ring\);/)
  assert.match(styles, /\.dropdown-option:hover, \.dropdown-option:focus-visible \{[^}]*outline: 2px solid var\(--focus-color\)/)
  assert.match(styles, /\.profile-radio-option:focus-within \{\s*border-color: var\(--primary\); outline: 2px solid var\(--focus-color\); outline-offset: 2px;/)
  assert.match(styles, /\.profile-radio-option input\[type="radio"\] \{[^}]*border: 2px solid var\(--control-border\); border-radius: 50%; background: var\(--surface\)/)
  assert.match(styles, /\.personal-result-form:focus-visible \{ outline: 2px solid var\(--focus-color\)/)
  assert.match(styles, /\.account-avatar-trigger:focus-visible \{ outline: 2px solid var\(--primary\)/)
  assert.match(styles, /\.account-menu\.open \.account-avatar-trigger \{ border-color: var\(--primary\); box-shadow: 0 0 0 3px var\(--focus-ring\) \}/)
  assert.ok(!styles.includes('#FCFDFF'))
  assert.match(styles, /\.dropdown-trigger \{[^}]*background: var\(--surface\)/)

  const glassControls = glass.match(/\.dropdown-trigger,\.sel[\s\S]*?\}/)?.[0] || ''
  assert.match(glassControls, /background:var\(--surface\)/)
  assert.match(glassControls, /border:1px solid var\(--control-border\)/)
  assert.match(glass, /\.dropdown-trigger:focus-visible,\.search input:focus,\.field-block input:focus,\.field-block textarea:focus\{[^}]*box-shadow:0 0 0 3px var\(--focus-ring\)/)
  assert.match(glass, /tr\.row-on\{background:var\(--primary-light\)\}/)
  assert.match(glass, /\.race\.on\{border-color:var\(--primary\);box-shadow:0 0 0 2px var\(--primary\)\}/)
  assert.match(glass, /\.compact-search input\{[^}]*border:1px solid var\(--control-border\)[^}]*background:var\(--surface\)/)
  assert.match(theme, /\.dropdown-menu, \[data-theme="trail"\] \.dropdown-trigger, \[data-theme="trail"\] \.field-block input, \[data-theme="trail"\] \.field-block textarea, \[data-theme="trail"\] \.field-block select \{ background:var\(--card\); border-color:var\(--control-border\)/)
  assert.match(theme, /\[data-theme="trail"\] :is\(\.login input, \.ai-key-form input, \.ai-key-created code, \.evidence-popover, \.personal-result-form input, \.personal-result-form select, \.personal-result-form textarea, \.compact-search input\) \{ background:var\(--surface\); border-color:var\(--control-border\)/)

  assert.match(theme, /\[data-theme="trail"\] \.ops \.btn\.success \{ background:var\(--green-bg\); border-color:var\(--green\); color:var\(--green\) \}/)
  assert.match(theme, /\[data-theme="trail"\] \.ops \.btn\.danger \{ background:var\(--trail-status-red-bg\); border-color:var\(--trail-status-red\); color:var\(--trail-status-red\) \}/)
  assert.match(theme, /\[data-theme="trail"\] \.deadline-toggle \{ background:var\(--trail-status-red\); border-color:var\(--trail-status-red\); color:var\(--surface\)/)
  assert.match(theme, /\[data-theme="trail"\] :is\(\.pill\.itra, \.race-head \.pill\.itra\) \{ background:var\(--sage\); color:var\(--forest\); border-color:var\(--border\) \}/)
  assert.match(theme, /\[data-theme="trail"\] \.deadline-toggle/)

  assertContrast('#1E5B3F', '#E5EBDD', 4.5, 'trail ops success')
  assertContrast('#FBF8F1', '#1E5B3F', 4.5, 'trail ops success hover')
  assertContrast('#991B1B', '#FEE2E2', 4.5, 'trail ops danger')
  assertContrast('#FBF8F1', '#991B1B', 4.5, 'trail ops danger hover')
  assertContrast('#FBF8F1', '#991B1B', 4.5, 'trail deadline toggle')
  assertContrast('#163E2E', '#E5EBDD', 4.5, 'trail itra pill')
})

test('触控目标、reduced motion 与移动搜索入口样式', () => {
  assert.match(styles, /\.personal-photo-lightbox-close \{[^}]*width: 44px; height: 44px;/)
  assert.match(styles, /@media \(max-width: 680px\), \(pointer: coarse\) \{[\s\S]*?summary, \.profile-crop-slider input\[type="range"\] \{\s*min-width: 44px; min-height: 44px;/)
  assert.match(styles, /@media \(max-width: 680px\), \(pointer: coarse\) \{[\s\S]*?\.crumb a \{ display: inline-flex; align-items: center; min-height: 44px \}/)
  assert.match(styles, /@media \(max-width: 680px\), \(pointer: coarse\) \{[\s\S]*?\.sec-head \.more, \.panel-link, \.search-note button \{ min-height: 44px; align-items: center \}/)
  assert.match(styles, /@media \(max-width: 680px\), \(pointer: coarse\) \{[\s\S]*?\.profile-crop-slider input\[type="range"\] \{ height: 44px \}/)
  assert.match(styles, /@media \(max-width: 680px\), \(pointer: coarse\) \{[\s\S]*?\.register-consent-label \{[^}]*min-height: 44px/)
  assert.match(styles, /@media \(max-width: 680px\), \(pointer: coarse\) \{[\s\S]*?\.nav-search-trigger,/)
  assert.match(styles, /\.nav-search-trigger \{\s*display: none; align-items: center; justify-content: center;\s*width: 44px; height: 44px;/)
  assert.match(styles, /@media \(max-width: 1000px\) \{[\s\S]*?\.nav-search-trigger \{ display: inline-flex \}/)
  assert.match(styles, /\.login-close, \.nav-search-btn, \.nav-search-trigger, \.hero-top \.hero-share \{ width: 44px; height: 44px \}/)
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.ov-fcard:hover, \.race:hover \{ transform: none \}/)
})

test('useRaceFeed 翻页追加、失败重试保留已加载数据、范围切换才重置', async (t) => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  t.after(() => {
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })

  const pending = []
  const calls = []
  const fetcher = (url) => new Promise((resolve, reject) => {
    calls.push(url)
    pending.push({ resolve, reject })
  })
  let latest
  function Harness({ openNow }) {
    latest = useRaceFeed(undefined, { openNow, fetcher })
    return null
  }
  const root = createRoot(document.getElementById('root'))
  await act(async () => root.render(React.createElement(Harness, { openNow: false })))
  const settle = async (fn) => {
    await act(async () => {
      fn()
      await Promise.resolve()
      await Promise.resolve()
    })
  }
  const race = (id) => ({ id, name: id, deadline: '2027-01-01' })

  assert.equal(calls.length, 1)
  assert.match(calls[0], /offset=0/)
  assert.match(calls[0], /summary=1/)
  await settle(() => pending[0].resolve({ races: [race('a')], hasMore: true, summary: { total: 10 } }))
  assert.deepEqual(latest.races.map((r) => r.id), ['a'])
  assert.equal(latest.summary.total, 10)

  await act(async () => { latest.loadMore() })
  assert.equal(calls.length, 2)
  assert.match(calls[1], /offset=1/)
  assert.match(calls[1], /summary=0/)
  await settle(() => pending[1].resolve({ races: [race('b')], hasMore: true }))
  assert.deepEqual(latest.races.map((r) => r.id), ['a', 'b'])
  assert.equal(latest.offset, 2)

  await act(async () => { latest.loadMore() })
  assert.equal(calls.length, 3)
  assert.match(calls[2], /offset=2/)
  await settle(() => pending[2].reject(new Error('网络错误')))
  assert.equal(latest.error.message, '网络错误')
  assert.deepEqual(latest.races.map((r) => r.id), ['a', 'b'], '翻页失败保留已加载数据')
  assert.equal(latest.loading, false)

  await act(async () => { latest.retry() })
  assert.equal(calls.length, 4)
  assert.match(calls[3], /offset=2/)
  await settle(() => pending[3].resolve({ races: [race('c')], hasMore: false }))
  assert.equal(latest.error, null)
  assert.deepEqual(latest.races.map((r) => r.id), ['a', 'b', 'c'])
  assert.equal(latest.hasMore, false)

  await act(async () => {
    root.render(React.createElement(Harness, { openNow: true }))
  })
  assert.equal(calls.length, 5)
  assert.match(calls[4], /openNow=1/)
  assert.match(calls[4], /offset=0/)
  await settle(() => pending[4].resolve({ races: [race('d')], hasMore: false }))
  assert.deepEqual(latest.races.map((r) => r.id), ['d'], '筛选范围变化重置列表')
  assert.equal(latest.offset, 1)
  await act(async () => root.unmount())
})

test('useOpenRaces 翻页失败保留数据并可重试追加', async (t) => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  t.after(() => {
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })
  const pending = []
  const calls = []
  const fetcher = (url) => new Promise((resolve, reject) => {
    calls.push(url)
    pending.push({ resolve, reject })
  })
  let latest
  function Harness() {
    latest = useOpenRaces({ fetcher })
    return null
  }
  const root = createRoot(document.getElementById('root'))
  await act(async () => root.render(React.createElement(Harness)))
  const settle = async (fn) => {
    await act(async () => {
      fn()
      await Promise.resolve()
      await Promise.resolve()
    })
  }
  const race = (id) => ({ id, name: id })
  await settle(() => pending[0].resolve({ races: [race('a')], total: 2, hasMore: true }))
  assert.deepEqual(latest.races.map((r) => r.id), ['a'])
  await act(async () => { latest.loadMore() })
  assert.match(calls[1], /offset=1/)
  await settle(() => pending[1].reject(new Error('加载失败')))
  assert.equal(latest.error.message, '加载失败')
  assert.deepEqual(latest.races.map((r) => r.id), ['a'])
  await act(async () => { latest.retry() })
  assert.equal(calls.length, 3)
  assert.match(calls[2], /offset=1/)
  await settle(() => pending[2].resolve({ races: [race('b')], total: 2, hasMore: false }))
  assert.equal(latest.error, null)
  assert.deepEqual(latest.races.map((r) => r.id), ['a', 'b'])
  await act(async () => root.unmount())
})

test('可用性与错误恢复：筛选、详情、概览、Resource 与壳层语义', () => {
  // P1-3 类型筛选 aria-pressed + 非色彩选中标识
  assert.match(raceList, /aria-pressed=\{type === value\}/)
  assert.match(raceList, /\{type === value && <IconCheck size=\{12\} aria-hidden="true" \/>\}/)
  assert.match(raceList, /<input[\s\S]*?ref=\{searchInputRef\}/)
  assert.match(raceList, /if \(!location\.state\?\.focusSearch\) return/)
  assert.match(raceList, /searchInputRef\.current\?\.focus\(\)/)

  // P1-4 详情字段可见标签、dl/dt/dd 与装饰图标
  assert.match(raceDetail, /<dl className="race-fields">/)
  for (const label of ['距离', '爬升', '报名费', '起跑', '关门', '参赛要求']) {
    assert.match(raceDetail, new RegExp(`<dt className="race-field-label">[\\s\\S]{0,160}<span>${label}</span>`))
  }
  assert.match(raceDetail, /<dd className=\{`race-field-value/)
  assert.match(raceDetail, /<IconRuler size=\{15\} aria-hidden="true" \/>/)
  assert.doesNotMatch(raceDetail, /role="img" aria-label="(?:距离|爬升|报名费|起跑时间|关门|参赛要求)"/)

  // P2-1 复制失败不再谎报成功，提供手动复制链接并播报
  assert.match(raceDetail, /setShareStatus\(\{ state: 'copied', message: '链接已复制' \}\)/)
  assert.match(raceDetail, /setShareStatus\(\{ state: 'error', message: '复制失败，请手动复制下方链接' \}\)/)
  assert.match(raceDetail, /className="hero-share-status" role="status" aria-live="polite"/)
  assert.match(raceDetail, /shareStatus\.state === 'error' && \(\s*<div className="hero-share-fallback">[\s\S]*?readOnly/)
  assert.match(raceDetail, /aria-label="赛事链接"/)
  assert.match(raceDetail, /document\.title = `\$\{race\.name\} · 赛事助手`/)

  // P2-2 / P2-3 / P2-24 / P1-5 概览重试、reduced-motion 与加载播报
  assert.match(overview, /onClick=\{feed\.retry\}/)
  assert.match(overview, /onClick=\{openFeed\.retry\}/)
  assert.match(overview, /onClick=\{calendarRetry\}/)
  assert.match(overview, /disabled=\{openFeed\.loading\}/)
  assert.match(overview, /disabled=\{calendarLoading\}/)
  assert.match(overview, /prefers-reduced-motion: reduce/)
  assert.match(overview, /behavior: reduceMotion \? 'auto' : 'smooth'/)
  assert.match(overview, /className="ov-kpi-idx" aria-hidden="true"/)
  assert.match(overview, /className="ov-idx" aria-hidden="true"/)
  assert.ok((overview.match(/role="status" aria-live="polite"/g) || []).length >= 6)

  // P2-7 / P2-24 Resource 404 与网络错误分流、加载状态
  assert.match(apiClient, /error\.status = response\.status/)
  assert.match(api, /export \{ offline, request \} from '\.\/apiClient\.js'/)
  assert.match(api, /className="empty-state" role="status" aria-live="polite">正在加载赛事…/)
  assert.match(api, /const notFound = state\.error\?\.status === 404/)
  assert.match(api, /<Link className="btn primary" to="\/races">返回赛事广场<\/Link>/)
  assert.match(api, /<Link className="btn" to="\/">返回首页<\/Link>/)
  assert.match(api, /setRetryToken\(\(token\) => token \+ 1\)/)

  // P2-6 / route / P2-23 / P2-26 / P2-4 壳层
  assert.match(layout, /className="skip-link"[\s\S]*?href="#main-content"/)
  assert.match(layout, /跳到主要内容/)
  assert.match(layout, /<main id="main-content" tabIndex=\{-1\} ref=\{mainRef\}/)
  assert.match(layout, /if \(previousRoute === null \|\| previousRoute === routeKey\) return/)
  assert.match(layout, /if \(navigationType === 'POP'\) return/)
  assert.match(layout, /window\.scrollTo\(\{ top: 0, left: 0, behavior: 'instant' \}\)/)
  assert.match(layout, /mainRef\.current\?\.focus\(\{ preventScroll: true \}\)/)
  assert.match(layout, /location\.hash === '#register'/)
  for (const title of ['赛事总览 · 赛事助手', '注册 · 赛事助手', '我的赛事 · 赛事助手', '我的赛事详情 · 赛事助手', '训练管理 · 赛事助手', '我的成绩 · 赛事助手', '本地数据迁移 · 赛事助手', '赛事广场 · 赛事助手', '赛事详情 · 赛事助手', '个人中心 · 赛事助手', '设置 · 赛事助手', '赛事管理 · 赛事助手', '页面不存在 · 赛事助手']) {
    assert.ok(layout.includes(title), `document title mapping includes ${title}`)
  }
  assert.match(layout, /resolveHashRoute\(location\.hash\)\.name === 'home'/)
  assert.ok((layout.match(/aria-current=\{(?:onOverviewRoute|onListRoute|onMyRacesRoute|onTrainingRoute|onResultsRoute|onAdminRoute) \? 'page' : undefined\}/g) || []).length === 6)
  assert.match(layout, /className="nav-search-trigger"[\s\S]*?aria-label="搜索赛事"/)
  assert.match(layout, /state: \{ focusSearch: true \}/)
})
