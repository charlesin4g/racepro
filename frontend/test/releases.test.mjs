import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import React, { act, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  compareBaseVersions,
  groupReleaseItems,
  loadReleases,
  normalizeReleases,
  normalizeReleaseItems,
  parseBaseVersion,
} from '../src/data/releases.js'
import { fetchSiteStatus } from '../src/data/siteStatus.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
const styles = read('styles.css')
const theme = read('theme.css')
const layoutSource = read('components/Layout.jsx')
const appSource = read('App.jsx')
const releasesPageSource = read('pages/Releases.jsx')

const RAW = {
  schemaVersion: 1,
  releases: [
    { version: '0.1.17', date: '2026-12-30', items: [
      { type: 'feat', text: '页脚版本号可点击查看版本说明' },
      { type: 'fix', text: '修复窄屏下时间线溢出' },
    ] },
    { version: '0.1.17-20261231-f75c', date: '2026-12-31', items: [
      { type: 'feat', text: '每日构建项' },
    ] },
    { version: '0.1.22', date: '2027-01-05', items: [] },
    { version: '0.1.12', date: '2026-12-20', items: [{ type: 'fix', text: '修复导出照片重复上传' }] },
    { version: '0.1.5', date: '2026-12-01', items: [{ type: 'chore', text: '未知类型项' }] },
    { version: '', date: '', items: [] },
    { version: '0.1.99', date: '2026-13-40', items: [] },
  ],
}

// Transform the JSX page and Layout into injectable functions (same approach
// as the other frontend UX tests).
const releasesCode = transformSync(
  releasesPageSource
    .replace(/^import .*$/gm, '')
    .replace(/^export (default )?/gm, ''),
  { loader: 'jsx' },
).code

const layoutCode = transformSync(
  layoutSource
    .replace(/^import .*$/gm, '')
    .replace(/^export (default )?/gm, ''),
  { loader: 'jsx' },
).code

function makeLink() {
  return function Link({ to, children, ...rest }) {
    return React.createElement('a', { href: to, ...rest }, children)
  }
}

const Icon = () => null

function makeReleasesModule({ releases = [], fetchStatus = () => Promise.resolve(null) } = {}) {
  const factory = new Function(
    'React', 'useEffect', 'useMemo', 'useState', 'Link',
    'IconArrowRight', 'IconClock', 'IconList',
    'loadReleases', 'parseBaseVersion', 'fetchSiteStatus', 'groupReleaseItems',
    `${releasesCode}; return { Releases, ReleaseTimeline, groupReleaseItems }`,
  )
  return factory(
    React, useEffect, useMemo, useState, makeLink(),
    Icon, Icon, Icon,
    () => releases, parseBaseVersion, fetchStatus, groupReleaseItems,
  )
}

function makeLayoutModule({ fetchStatus = () => Promise.resolve(null) } = {}) {
  const factory = new Function(
    'React', 'useEffect', 'useRef', 'useState',
    'Link', 'Outlet', 'useLocation', 'useNavigate', 'useNavigationType',
    'IconChart', 'IconGrid', 'IconLogo', 'IconSearch', 'IconShield', 'IconStar',
    'useApp', 'resolveHashRoute', 'fetchSiteStatus', 'AccountMenu', 'LoginDialog',
    `${layoutCode}; return { documentTitleFor, Footer, Layout }`,
  )
  const noop = () => null
  return factory(
    React, useEffect, useRef, useState,
    makeLink(), noop, () => ({ pathname: '/', hash: '' }), () => {}, () => 'PUSH',
    Icon, Icon, Icon, Icon, Icon, Icon,
    () => ({ myRaces: [], isLoggedIn: false, isRunner: false, isAdmin: false, openLogin: () => {} }),
    (hash) => (hash === '#releases' ? { name: 'releases', guard: null, params: {} } : { name: 'home', guard: null, params: {} }),
    fetchStatus, noop, noop,
  )
}

async function renderInto(t, element, options = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: options.url || 'http://localhost/#releases',
  })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const root = createRoot(document.getElementById('root'))
  await act(async () => root.render(element))
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
  let unmounted = false
  const unmount = async () => {
    if (unmounted) return
    unmounted = true
    globalThis.window = dom.window
    globalThis.document = dom.window.document
    await act(async () => root.unmount())
  }
  t.after(async () => {
    await unmount()
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
  })
  return { dom, document: dom.window.document, unmount }
}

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

test('基础版本解析：状态版本与发布版本都归一到 X.Y.Z，非法输入返回 null', () => {
  assert.equal(parseBaseVersion('v0.1.17-20261231-f75c'), '0.1.17')
  assert.equal(parseBaseVersion('0.1.17-20261231-f75c'), '0.1.17')
  assert.equal(parseBaseVersion('v0.1.22'), '0.1.22')
  assert.equal(parseBaseVersion('0.1.22'), '0.1.22')
  assert.equal(parseBaseVersion(' 0.2.0 '), '0.2.0')
  assert.equal(parseBaseVersion(''), null)
  assert.equal(parseBaseVersion(null), null)
  assert.equal(parseBaseVersion(undefined), null)
  assert.equal(parseBaseVersion('not-a-version'), null)
  assert.equal(parseBaseVersion('1.2.3.4'), null)
  assert.equal(compareBaseVersions('0.1.22', '0.1.17') > 0, true)
  assert.equal(compareBaseVersions('0.1.12', '0.1.5') > 0, true)
  assert.equal(compareBaseVersions('0.1.17', '0.1.17'), 0)
})

test('发布数据归一：按基础版本从新到旧、同基础版本合并、过滤空版本与非法日期', () => {
  const releases = normalizeReleases(RAW)
  assert.deepEqual(releases.map((release) => release.version), ['0.1.22', '0.1.17', '0.1.12', '0.1.5'])
  const v17 = releases.find((release) => release.version === '0.1.17')
  // 与生成器一致：合并同基础版本取最早（首次发布）日期
  assert.equal(v17.date, '2026-12-30')
  assert.deepEqual(v17.items.map((item) => item.text), ['页脚版本号可点击查看版本说明', '修复窄屏下时间线溢出', '每日构建项'])
  assert.equal(releases[0].items.length, 0)
  assert.equal(releases.find((release) => release.version === '0.1.5').items[0].type, 'other')
  for (const release of releases) {
    assert.match(release.version, /^\d+\.\d+\.\d+$/)
    assert.doesNotMatch(release.version, /-\d{8}-/)
  }
  assert.deepEqual(normalizeReleases(null), [])
  assert.deepEqual(normalizeReleases({}), [])
  assert.deepEqual(normalizeReleases('not json'), [])
  assert.deepEqual(normalizeReleases([{ version: '0.2.0', date: '2027-01-01', items: [{ type: 'feat', text: '直接数组' }] }]).map((r) => r.version), ['0.2.0'])
  assert.deepEqual(normalizeReleases('{"releases":[{"version":"0.3.0","date":"2027-02-01","items":[]}]}').map((r) => r.version), ['0.3.0'])
})

test('条目归一：feat/fix 保留，未知类型降级为 other，按 text 去重并过滤空文本', () => {
  assert.deepEqual(normalizeReleaseItems([
    { type: 'feat', text: ' 新功能 ' },
    { type: 'feat', text: '新功能' },
    // 与生成器一致：按 text 去重，跨类型同样以首次出现为准
    { type: 'fix', text: '新功能' },
    { type: 'fix', text: '修复' },
    { type: 'feat', text: '修复' },
    { type: 'chore', text: '杂项' },
    { type: 'feat', text: '   ' },
    null,
    '纯文本',
  ]), [
    { type: 'feat', text: '新功能' },
    { type: 'fix', text: '修复' },
    { type: 'other', text: '杂项' },
    { type: 'other', text: '纯文本' },
  ])
  assert.deepEqual(normalizeReleaseItems([{ type: 'fix', text: '同文' }, { type: 'feat', text: '同文' }]), [{ type: 'fix', text: '同文' }])
  assert.deepEqual(normalizeReleaseItems(null), [])
})

test('合并重复基础版本：按生成器规则取最早日期，按 text 去重且保留最早出现', () => {
  const releases = normalizeReleases({
    schemaVersion: 1,
    releases: [
      // 生成器输出为新到旧；后两条是同一基础版本的每日构建
      { version: '0.2.0', date: '2027-03-10', items: [
        { type: 'fix', text: '相同文本' },
        { type: 'feat', text: '较新条目' },
        { type: 'fix', text: '重复文本' },
      ] },
      { version: '0.2.0', date: '2027-03-01', items: [
        { type: 'feat', text: '相同文本' },
        { type: 'feat', text: '较早条目' },
        { type: 'fix', text: '重复文本' },
      ] },
      { version: '0.1.9', date: '2027-02-01', items: [] },
      // 同日重复条目保持输入顺序
      { version: '0.1.8', date: '2027-01-15', items: [{ type: 'feat', text: '甲' }] },
      { version: '0.1.8', date: '2027-01-15', items: [{ type: 'fix', text: '乙' }] },
    ],
  })
  assert.deepEqual(releases.map((release) => release.version), ['0.2.0', '0.1.9', '0.1.8'])
  const v20 = releases.find((release) => release.version === '0.2.0')
  assert.equal(v20.date, '2027-03-01')
  assert.deepEqual(v20.items, [
    { type: 'feat', text: '相同文本' },
    { type: 'feat', text: '较早条目' },
    { type: 'fix', text: '重复文本' },
    { type: 'feat', text: '较新条目' },
  ])
  const v18 = releases.find((release) => release.version === '0.1.8')
  assert.equal(v18.date, '2027-01-15')
  assert.deepEqual(v18.items, [{ type: 'feat', text: '甲' }, { type: 'fix', text: '乙' }])
  // 重复条目中较晚日期先出现时，仍取最早日期
  const reversed = normalizeReleases({
    releases: [
      { version: '0.3.0', date: '2027-04-20', items: [] },
      { version: '0.3.0', date: '2027-04-01', items: [] },
    ],
  })
  assert.equal(reversed[0].date, '2027-04-01')
})

test('数据文件缺失时 loadReleases 在 Node 环境降级为空数组且不抛错', () => {
  assert.deepEqual(loadReleases(), [])
})

test('fetchSiteStatus 对非 2xx、网络失败和非法 JSON 静默返回 null', async () => {
  const original = globalThis.fetch
  try {
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ version: 'v0.1.17-20261231-f75c', sha: 'f75c' }) })
    assert.deepEqual(await fetchSiteStatus(), { version: 'v0.1.17-20261231-f75c', sha: 'f75c' })

    globalThis.fetch = async () => ({ ok: false, json: async () => { throw new Error('bad') } })
    assert.equal(await fetchSiteStatus(), null)

    globalThis.fetch = async () => { throw new Error('offline') }
    assert.equal(await fetchSiteStatus(), null)

    globalThis.fetch = async () => ({ ok: true, json: async () => { throw new SyntaxError('bad json') } })
    assert.equal(await fetchSiteStatus(), null)
  } finally {
    if (original === undefined) delete globalThis.fetch
    else globalThis.fetch = original
  }
})

test('时间线 SSR：语义化列表/标题/时间、按基础版本倒序、当前版本高亮与 feat/fix 分组', () => {
  const releases = normalizeReleases(RAW)
  const html = renderToStaticMarkup(React.createElement(
    makeReleasesModule().ReleaseTimeline,
    { releases, currentVersion: 'v0.1.17-20261231-f75c' },
  ))
  assert.match(html, /<ol[^>]*role="list"[^>]*aria-label="版本时间线"/)
  assert.match(html, /<article[^>]*aria-labelledby="release-version-0-1-17"/)
  // 全局 header 样式是 sticky 导航栏，页面内再用 <header> 会在长列表滚动时吸顶遮挡内容
  assert.doesNotMatch(html, /<header[\s>]/, 'timeline must not render <header> elements')
  assert.match(html, /<time[^>]*(?:dateTime|datetime)="2026-12-30"[^>]*>2026-12-30<\/time>/)
  assert.match(html, /<ul[^>]*class="release-items"[^>]*role="list"|<ul[^>]*role="list"[^>]*class="release-items"/)
  assert.doesNotMatch(html, /0\.1\.17-\d{8}/)
  assert.doesNotMatch(html, /0\.1\.99|0\.1\.5-|release-version-0-1-99/)

  const { window } = new JSDOM(`<!doctype html><body>${html}</body>`)
  const doc = window.document
  const entries = [...doc.querySelectorAll('.release-entry')]
  assert.deepEqual(
    entries.map((entry) => entry.querySelector('.release-version').textContent),
    ['v0.1.22', 'v0.1.17', 'v0.1.12', 'v0.1.5'],
  )
  assert.deepEqual(
    entries.map((entry) => entry.querySelector('time').getAttribute('datetime')),
    ['2027-01-05', '2026-12-30', '2026-12-20', '2026-12-01'],
  )
  assert.deepEqual(
    entries.map((entry) => entry.querySelector('time').textContent),
    ['2027-01-05', '2026-12-30', '2026-12-20', '2026-12-01'],
  )
  // Safari/VoiceOver: list-style: none 的列表必须显式带 role="list"
  const lists = [...doc.querySelectorAll('ol, ul')]
  assert.ok(lists.length >= 4)
  assert.ok(lists.every((list) => list.getAttribute('role') === 'list'), 'all timeline lists must expose role="list"')
  assert.equal(doc.querySelector('ol.release-timeline').getAttribute('role'), 'list')
  assert.ok([...doc.querySelectorAll('ul.release-items')].every((list) => list.getAttribute('role') === 'list'))
  const current = entries.filter((entry) => entry.classList.contains('is-current'))
  assert.equal(current.length, 1)
  assert.equal(current[0].querySelector('.release-version').textContent, 'v0.1.17')
  assert.equal(current[0].querySelector('.release-current-badge').textContent, '当前版本')
  assert.equal(current[0].querySelector('article').getAttribute('aria-current'), 'true')
  assert.equal(entries.filter((entry) => entry.textContent.includes('当前版本')).length, 1)
  // 空 items 的版本仍展示版本号与日期，并显示占位文案
  const v22 = entries[0]
  assert.equal(v22.querySelector('.release-empty-items').textContent, '常规更新')
  assert.equal(v22.querySelectorAll('.release-item').length, 0)
  // feat/fix 分组标题与条目
  const v17 = entries[1]
  assert.equal(v17.querySelector('.release-group-feat .release-group-title').textContent, '新功能')
  assert.equal(v17.querySelector('.release-group-fix .release-group-title').textContent, '修复')
  assert.deepEqual(
    [...v17.querySelectorAll('.release-group-feat .release-item')].map((el) => el.textContent),
    ['页脚版本号可点击查看版本说明', '每日构建项'],
  )
  assert.deepEqual(
    [...v17.querySelectorAll('.release-group-fix .release-item')].map((el) => el.textContent),
    ['修复窄屏下时间线溢出'],
  )
  // 未知类型归入「其他更新」分组
  assert.equal(entries[3].querySelector('.release-group-other .release-group-title').textContent, '其他更新')
})

test('时间线当前版本高亮：支持纯基础版本，非法/缺失状态不高亮也不崩溃', () => {
  const releases = normalizeReleases(RAW)
  const { ReleaseTimeline } = makeReleasesModule()

  for (const currentVersion of ['0.1.17', 'v0.1.17', 'v0.1.17-20261231-f75c']) {
    const html = renderToStaticMarkup(React.createElement(ReleaseTimeline, { releases, currentVersion }))
    const { document } = new JSDOM(`<!doctype html><body>${html}</body>`).window
    assert.equal(document.querySelectorAll('.release-entry.is-current').length, 1)
    assert.equal(document.querySelector('.release-entry.is-current .release-version').textContent, 'v0.1.17')
  }

  for (const currentVersion of ['', null, undefined, 'garbage', 'v0.9.9-20260101-abc']) {
    const html = renderToStaticMarkup(React.createElement(ReleaseTimeline, { releases, currentVersion }))
    const { document } = new JSDOM(`<!doctype html><body>${html}</body>`).window
    assert.equal(document.querySelectorAll('.release-entry.is-current').length, 0)
    assert.equal(document.querySelectorAll('.release-current-badge').length, 0)
    assert.equal(document.body.textContent.includes('当前版本'), false)
    assert.equal(document.querySelectorAll('.release-entry').length, releases.length)
  }
})

test('时间线空数据展示友好空状态，保留返回首页链接', () => {
  const html = renderToStaticMarkup(React.createElement(makeReleasesModule().ReleaseTimeline, {
    releases: [], currentVersion: 'v0.1.17-20261231-f75c',
  }))
  assert.doesNotMatch(html, /<ol/)
  assert.match(html, /暂无版本说明/)
  assert.match(html, /href="\/"/)
  assert.match(html, /返回首页/)
})

test('Releases 页面读取 /status.json 高亮当前版本，取不到时静默降级', async (t) => {
  const releases = normalizeReleases(RAW)
  {
    const { Releases } = makeReleasesModule({
      releases,
      fetchStatus: () => Promise.resolve({ version: 'v0.1.17-20261231-f75c', sha: 'f75c' }),
    })
    const { document } = await renderInto(t, React.createElement(Releases))
    assert.equal(document.querySelectorAll('.release-entry.is-current').length, 1)
    assert.equal(document.querySelector('.release-entry.is-current .release-version').textContent, 'v0.1.17')
    assert.equal(document.querySelector('.release-current-badge').textContent, '当前版本')
    assert.equal(document.querySelector('h1').textContent, '版本说明')
    assert.equal(document.querySelectorAll('ol.release-timeline > li.release-entry').length, releases.length)
    assert.equal(document.querySelectorAll('header').length, 0, 'releases page must not render <header> elements')
    assert.ok(document.querySelector('section.releases-hero'), 'hero must be a section, not sticky header')
    const lists = [...document.querySelectorAll('ol, ul')]
    assert.ok(lists.length > 0)
    assert.ok(lists.every((list) => list.getAttribute('role') === 'list'), 'every list on the releases page must have role="list"')
    assert.equal(document.querySelector('ol.release-timeline[role="list"]')?.getAttribute('aria-label'), '版本时间线')
    assert.equal(document.querySelectorAll('ul.release-items[role="list"]').length, 4)
  }
  {
    const { Releases } = makeReleasesModule({ releases, fetchStatus: () => Promise.resolve(null) })
    const { document } = await renderInto(t, React.createElement(Releases))
    assert.equal(document.querySelectorAll('.release-entry').length, releases.length)
    assert.equal(document.querySelectorAll('.release-entry.is-current').length, 0)
    assert.equal(document.body.textContent.includes('当前版本'), false)
  }
  {
    const { Releases } = makeReleasesModule({ releases, fetchStatus: () => Promise.resolve({ version: 'invalid' }) })
    const { document } = await renderInto(t, React.createElement(Releases))
    assert.equal(document.querySelectorAll('.release-entry.is-current').length, 0)
  }
  {
    const { Releases } = makeReleasesModule({ releases, fetchStatus: () => Promise.reject(new Error('offline')) })
    const { document } = await renderInto(t, React.createElement(Releases))
    assert.equal(document.querySelectorAll('.release-entry').length, releases.length)
    assert.equal(document.querySelectorAll('.release-entry.is-current').length, 0)
  }
  {
    const { Releases } = makeReleasesModule({ releases: [], fetchStatus: () => Promise.resolve(null) })
    const { document } = await renderInto(t, React.createElement(Releases))
    assert.match(document.body.textContent, /暂无版本说明/)
    assert.equal(document.querySelector('ol.release-timeline'), null)
  }
})

test('页脚版本号：有版本号时是 /#releases 链接且保留前缀与 span+span 结构', async (t) => {
  {
    const { Footer } = makeLayoutModule({ fetchStatus: () => Promise.resolve({ version: 'v0.1.17-20261231-f75c' }) })
    const { document } = await renderInto(t, React.createElement(Footer))
    const footer = document.querySelector('footer.site-footer')
    assert.equal(footer.children.length, 2)
    assert.equal(footer.children[0].tagName, 'SPAN')
    assert.equal(footer.children[1].tagName, 'SPAN')
    const second = footer.children[1]
    assert.equal(second.textContent, '报名请以主办方公告为准 · v0.1.17-20261231-f75c')
    const link = second.querySelector('a.site-footer-version')
    assert.ok(link, 'version should render as a link')
    assert.equal(link.getAttribute('href'), '/#releases')
    assert.equal(link.textContent, 'v0.1.17-20261231-f75c')
    assert.match(link.getAttribute('aria-label') || '', /查看版本说明/)
    link.focus()
    assert.equal(document.activeElement, link)
  }
  {
    const { Footer } = makeLayoutModule({ fetchStatus: () => Promise.resolve({ version: '0.1.22' }) })
    const { document } = await renderInto(t, React.createElement(Footer))
    const link = document.querySelector('a.site-footer-version')
    assert.equal(link.textContent, 'v0.1.22')
    assert.equal(link.getAttribute('href'), '/#releases')
  }
  for (const status of [null, {}, { version: '' }]) {
    const { Footer } = makeLayoutModule({ fetchStatus: () => Promise.resolve(status) })
    const { document } = await renderInto(t, React.createElement(Footer))
    const footer = document.querySelector('footer.site-footer')
    assert.equal(footer.children.length, 2)
    assert.equal(footer.children[1].textContent, '报名请以主办方公告为准')
    assert.equal(footer.querySelector('a'), null)
    assert.equal(footer.children[1].textContent.includes(' · '), false)
  }
  {
    const { Footer } = makeLayoutModule({ fetchStatus: () => Promise.reject(new Error('offline')) })
    const { document } = await renderInto(t, React.createElement(Footer))
    assert.equal(document.querySelector('footer.site-footer').children[1].textContent, '报名请以主办方公告为准')
    assert.equal(document.querySelector('a'), null)
  }
})

test('路由与标题：/#releases 分发到版本说明页并设置文档标题，页脚链接保留无权限守卫', () => {
  const { documentTitleFor } = makeLayoutModule()
  assert.equal(documentTitleFor({ pathname: '/', hash: '#releases' }), '版本说明 · RacePro')
  assert.equal(documentTitleFor({ pathname: '/', hash: '' }), '赛事总览 · RacePro')
  assert.equal(documentTitleFor({ pathname: '/races', hash: '#releases' }), '赛事广场 · RacePro')

  assert.match(appSource, /import Releases from '\.\/pages\/Releases'/)
  assert.match(appSource, /case 'releases':\s*\n\s*return <Releases \/>/)
  assert.match(releasesPageSource, /fetchSiteStatus/)
  assert.match(releasesPageSource, /loadReleases\(\)/)
  assert.match(layoutSource, /to="\/#releases"/)
  assert.doesNotMatch(releasesPageSource, /<header[\s>]/, 'global header CSS is sticky; page hero/card headers must not use <header>')
  assert.match(releasesPageSource, /<ol[^>]*role="list"/)
  assert.match(releasesPageSource, /<ul[^>]*role="list"/)
  assert.doesNotMatch(releasesPageSource, /<(ol|ul)(?![^>]*role="list")[^>]*>/, 'all lists in Releases page must carry role="list"')
  assert.match(styles, /\.release-timeline \{[^}]*list-style: none/)
  assert.match(styles, /\.release-items \{[^}]*list-style: none/)
  assert.match(styles, /^header \{\n  background: var\(--surface\);\n  border-bottom: 1px solid var\(--border\);\n  position: sticky;/m)
})

test('样式：页脚链接在两套主题下可辨且有 hover/焦点样式，时间线无内部滚动与横向溢出', () => {
  assert.match(styles, /\.site-footer > span \+ span::before \{ content: '·'/)
  assert.match(styles, /\.site-footer-version \{ color: var\(--primary\); text-decoration: underline/)
  assert.match(styles, /\.site-footer-version:hover \{ color: var\(--primary-hover\)/)
  assert.match(styles, /\.site-footer-version:focus-visible \{ outline: 2px solid var\(--focus-color\)/)
  assert.match(theme, /\[data-theme="trail"\] \.site-footer-version \{ color:#FBF8F1/)
  assert.match(theme, /\[data-theme="trail"\] \.site-footer-version:hover \{ color:#F2B469/)
  assert.match(theme, /\[data-theme="trail"\] \.site-footer-version:focus-visible \{ outline:2px solid #F2B469/)
  assert.match(styles, /\.release-entry\.is-current \.release-card/)
  assert.match(theme, /\[data-theme="trail"\] \.release-current-badge/)
  assert.match(styles, /\.release-timeline \{ gap: var\(--space-4\); padding-left: 22px \}/)
  assert.match(styles, /\.release-entry::before \{ left: -21px; top: 21px; width: 10px; height: 10px \}/)
  assert.match(styles, /\.release-item \{[^}]*overflow-wrap: anywhere/)
  assert.match(styles, /\.release-version \{[^}]*overflow-wrap: anywhere/)
  assert.doesNotMatch(styles, /\.release-[^{]*\{[^}]*(overflow:\s*(auto|scroll)|max-height)/)
  assert.doesNotMatch(theme, /\.release-[^{]*\{[^}]*(overflow:\s*(auto|scroll)|max-height)/)

  assertContrast('#2563EB', '#F8FAFC', 4.5, 'classic footer version link')
  assertContrast('#1D4ED8', '#F8FAFC', 4.5, 'classic footer version hover')
  assertContrast('#FBF8F1', '#163E2E', 4.5, 'trail footer version link')
  assertContrast('#F2B469', '#163E2E', 4.5, 'trail footer version hover/focus')
  assertContrast('#2563EB', '#EFF6FF', 4.5, 'classic current badge')
  assertContrast('#163E2E', '#E5EBDD', 4.5, 'trail current badge')
  assertContrast('#15803D', '#DCFCE7', 4.5, 'classic feat label')
  assertContrast('#1E5B3F', '#E5EBDD', 4.5, 'trail feat label')
  assertContrast('#C2410C', '#FFF7ED', 4.5, 'classic fix label')
  assertContrast('#9A4E12', '#F3E1CB', 4.5, 'trail fix label')
})
