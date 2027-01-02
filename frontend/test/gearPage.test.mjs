// 装备管理页 /#gear：路由守卫/入口、列表卡片与筛选、空/错/加载态、
// 新建/编辑抽屉（校验、422、退役/恢复、脏数据关闭确认）、详情抽屉（关联明细、删除二次确认、URL 定位）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'
import * as gearData from '../src/data/gear.js'
import * as trainings from '../src/data/trainings.js'
import * as presentation from '../src/data/resultPresentation.js'
import { ROLES, ROUTES, ROLE_MATRIX, canAccess, resolveHashRoute } from '../src/data/roles.js'

const bootstrap = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' })
globalThis.window = bootstrap.window
globalThis.document = bootstrap.window.document
const ReactMod = await import('react')
const ReactDOMClient = await import('react-dom/client')
const ReactDOMMod = await import('react-dom')
const React = ReactMod.default
const { act } = ReactMod
const { createRoot } = ReactDOMClient
const { createPortal } = ReactDOMMod

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
const stripImports = (source) => source.replace(/import\s+[\s\S]*?\sfrom\s+['"][^'"]+['"]\s*;?/g, '')

const IconStub = () => null

const dropdownCode = transformSync(
  stripImports(read('components/Dropdown.jsx')).replace('export default function Dropdown', 'function Dropdown'),
  { loader: 'jsx' },
).code
const Dropdown = new Function(
  'React', 'useEffect', 'useMemo', 'useRef', 'useState', 'IconCheck', 'IconChevronDown',
  `${dropdownCode}; return Dropdown`,
)(React, React.useEffect, React.useMemo, React.useRef, React.useState, IconStub, IconStub)

const confirmCode = transformSync(
  stripImports(read('components/ConfirmDialog.jsx')).replace('export default function ConfirmDialog', 'function ConfirmDialog'),
  { loader: 'jsx' },
).code
const ConfirmDialog = new Function(
  'React', 'useEffect', 'useRef', 'createPortal', 'IconAlert',
  `${confirmCode}; return ConfirmDialog`,
)(React, React.useEffect, React.useRef, createPortal, IconStub)

let uploadPhotoImpl = async () => { throw new Error('照片上传测试未配置') }
const drawerCode = transformSync(
  stripImports(read('components/GearDrawer.jsx')).replace('export default function GearDrawer', 'function GearDrawer'),
  { loader: 'jsx' },
).code
const GearDrawer = new Function(
  'React', 'useEffect', 'useId', 'useRef', 'useState', 'createPortal',
  'IconCamera', 'IconChevronDown', 'IconSave', 'IconX',
  'GEAR_BRANDS', 'GEAR_CATEGORIES', 'GEAR_LIMITS', 'emptyGearForm', 'formatGearKm', 'gearDisplayName',
  'gearFormFromRecord', 'gearPayload', 'gearPhotoUrl', 'gearStatusMeta', 'uploadGearPhotoFile', 'validateGearForm',
  `${drawerCode}; return GearDrawer`,
)(
  React, React.useEffect, React.useId, React.useRef, React.useState, createPortal,
  IconStub, IconStub, IconStub, IconStub,
  gearData.GEAR_BRANDS, gearData.GEAR_CATEGORIES, gearData.GEAR_LIMITS, gearData.emptyGearForm, gearData.formatGearKm,
  gearData.gearDisplayName, gearData.gearFormFromRecord, gearData.gearPayload, gearData.gearPhotoUrl,
  gearData.gearStatusMeta, (...args) => uploadPhotoImpl(...args), gearData.validateGearForm,
)

const gearCode = transformSync(
  stripImports(read('pages/Gear.jsx'))
    .replace('export function parseGearQuery', 'function parseGearQuery')
    .replace('export default function Gear', 'function Gear'),
  { loader: 'jsx' },
).code

const router = {
  hash: '#gear',
  listeners: new Set(),
  navigateCalls: [],
  setHash(hash) {
    this.hash = hash
    for (const listener of [...this.listeners]) listener()
  },
  navigate(to) {
    this.navigateCalls.push(to)
    const index = String(to).indexOf('#')
    this.setHash(index >= 0 ? String(to).slice(index) : '')
  },
  useLocation() {
    const [, force] = React.useState(0)
    React.useEffect(() => {
      const onChange = () => force((value) => value + 1)
      router.listeners.add(onChange)
      return () => router.listeners.delete(onChange)
    }, [])
    return { pathname: '/', search: '', hash: router.hash }
  },
  useNavigate() {
    return (to) => router.navigate(to)
  },
}

function makeGear(api) {
  const names = [
    'React', 'useCallback', 'useEffect', 'useId', 'useMemo', 'useRef', 'useState', 'createPortal',
    'useLocation', 'useNavigate',
    'IconAlert', 'IconChevronRight', 'IconEdit', 'IconPackage', 'IconPlus', 'IconTrash', 'IconX',
    'ConfirmDialog', 'Dropdown', 'GearDrawer',
    'GEAR_CATEGORIES', 'createGear', 'deleteGear', 'filterGear', 'formatGearKm', 'formatGearPercent', 'formatUsageKm',
    'gearCategoryMeta', 'gearDisplayName', 'gearItemsFrom', 'gearRecordPayload', 'gearStatusMeta',
    'getGearUsage', 'listGear', 'sortUsageItems', 'updateGear', 'wearStateLabel', 'wearStateTone',
    'formatDuration', 'trainingTypeMeta', 'resultStatusMeta',
  ]
  const vals = [
    React, React.useCallback, React.useEffect, React.useId, React.useMemo, React.useRef, React.useState, createPortal,
    (...args) => router.useLocation(...args), (...args) => router.useNavigate(...args),
    IconStub, IconStub, IconStub, IconStub, IconStub, IconStub, IconStub,
    ConfirmDialog, Dropdown, GearDrawer,
    gearData.GEAR_CATEGORIES, (...args) => api.create(...args), (...args) => api.remove(...args), gearData.filterGear,
    gearData.formatGearKm, gearData.formatGearPercent, gearData.formatUsageKm,
    gearData.gearCategoryMeta, gearData.gearDisplayName, gearData.gearItemsFrom, gearData.gearRecordPayload,
    gearData.gearStatusMeta, (...args) => api.usage(...args), (...args) => api.list(...args), gearData.sortUsageItems,
    (...args) => api.update(...args), gearData.wearStateLabel, gearData.wearStateTone,
    trainings.formatDuration, trainings.trainingTypeMeta, presentation.resultStatusMeta,
  ]
  assert.equal(names.length, vals.length)
  return new Function(...names, `${gearCode}; return { Gear, parseGearQuery }`)(...vals)
}

const makeDeferred = () => {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

async function flush(times = 8) {
  for (let index = 0; index < times; index += 1) {
    await act(async () => { await Promise.resolve() })
  }
}

const SHOES = {
  id: '1', name: 'Vaporfly 3', brand: 'Nike', model: 'Vaporfly 3', category: 'running_shoe',
  purchaseDate: '2026-03-01', priceCny: 1299, lifespanKm: 600, lifespanElevationM: 12000,
  status: 'active', notes: '比赛日', usageKm: 123.45, usageElevationM: 800, useCount: 5,
  remainingKm: 476.55, lifespanPercent: 20.6, wearState: 'ok', createdAt: 'x', updatedAt: 'y',
  photoKey: 'photos/11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png',
  photoUrl: '/api/v1/gear-photos/11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png',
}
const NEAR_PACK = {
  id: '2', name: 'Near Pack', brand: '', model: '', category: 'pack',
  purchaseDate: null, priceCny: null, lifespanKm: 600, lifespanElevationM: null,
  status: 'active', notes: '', usageKm: 540, usageElevationM: 0, useCount: 9,
  remainingKm: 60, lifespanPercent: 92, wearState: 'near',
}
const REPLACE_TRAIL = {
  id: '3', name: 'Replace Trail', brand: '', model: '', category: 'trail_shoe',
  purchaseDate: null, priceCny: null, lifespanKm: 600, lifespanElevationM: null,
  status: 'active', notes: '', usageKm: 750, usageElevationM: 0, useCount: 12,
  remainingKm: -150, lifespanPercent: 125, wearState: 'replace',
}
const UNKNOWN_LAMP = {
  id: '4', name: 'Headlamp', brand: '', model: '', category: 'headlamp',
  purchaseDate: null, priceCny: null, lifespanKm: null, lifespanElevationM: null,
  status: 'active', notes: '', usageKm: 30, usageElevationM: 0, useCount: 2,
  remainingKm: null, lifespanPercent: null, wearState: 'unknown',
}
const RETIRED_SHOE = {
  id: '5', name: 'Old Shoe', brand: '', model: '', category: 'running_shoe',
  purchaseDate: null, priceCny: null, lifespanKm: 800, lifespanElevationM: null,
  status: 'retired', notes: '', usageKm: 800, usageElevationM: 0, useCount: 18,
  remainingKm: 0, lifespanPercent: 100, wearState: 'replace',
}
const FIXTURE = [SHOES, NEAR_PACK, REPLACE_TRAIL, UNKNOWN_LAMP, RETIRED_SHOE]

async function setup(t, { items = FIXTURE, initialHash = '#gear' } = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: `http://localhost/${initialHash}` })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  router.hash = initialHash
  router.listeners = new Set()
  router.navigateCalls = []
  const api = {
    items: items.map((item) => ({ ...item })),
    calls: { list: [], create: [], update: [], remove: [], usage: [], photo: [] },
  }
  api.photoUpload = async () => ({
    photoKey: 'photos/33333333-3333-4333-8333-333333333333/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.png',
    photoUrl: '/api/v1/gear-photos/33333333-3333-4333-8333-333333333333/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.png',
  })
  uploadPhotoImpl = async (file) => {
    api.calls.photo.push(file)
    return api.photoUpload(file)
  }
  api.list = async (params) => {
    api.calls.list.push(params)
    return { items: api.items.map((item) => ({ ...item })) }
  }
  api.create = async (payload) => {
    api.calls.create.push(payload)
    const next = {
      id: String(100 + api.calls.create.length),
      usageKm: 0, usageElevationM: 0, useCount: 0, remainingKm: null, lifespanPercent: null, wearState: 'unknown',
      ...payload,
    }
    api.items = [...api.items, next]
    return next
  }
  api.update = async (id, payload) => {
    api.calls.update.push([id, payload])
    api.items = api.items.map((item) => (String(item.id) === String(id) ? { ...item, ...payload } : item))
    return api.items.find((item) => String(item.id) === String(id)) || null
  }
  api.remove = async (id) => {
    api.calls.remove.push(id)
    api.items = api.items.filter((item) => String(item.id) !== String(id))
    return { deleted: true }
  }
  api.usage = async (id) => {
    api.calls.usage.push(id)
    return { gear: api.items.find((item) => String(item.id) === String(id)) || null, items: [] }
  }
  const { Gear, parseGearQuery } = makeGear(api)
  const root = createRoot(dom.window.document.getElementById('root'))
  await act(async () => { root.render(React.createElement(Gear)) })
  await flush()
  t.after(async () => {
    await act(async () => { root.unmount() })
    dom.window.close()
    delete globalThis.window
    delete globalThis.document
    router.listeners = new Set()
  })
  return { dom, win: dom.window, doc: dom.window.document, api, root, parseGearQuery }
}

const text = (node) => (node?.textContent || '').replace(/\s+/g, ' ').trim()

function labelControl(doc, labelText) {
  const label = [...doc.querySelectorAll('label')].find((node) => text(node) === labelText)
  assert.ok(label, `label ${labelText}`)
  const control = doc.getElementById(label.getAttribute('for'))
  assert.ok(control, `control for ${labelText}`)
  return control
}

function setNativeValue(win, element, value) {
  const proto = element.tagName === 'TEXTAREA'
    ? win.HTMLTextAreaElement.prototype
    : element.tagName === 'SELECT'
      ? win.HTMLSelectElement.prototype
      : win.HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value)
}

async function change(win, element, value) {
  await act(async () => {
    setNativeValue(win, element, value)
    element.dispatchEvent(new win.Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  })
}

async function click(element, win) {
  await act(async () => {
    if (win && typeof win.MouseEvent === 'function') element.dispatchEvent(new win.MouseEvent('click', { bubbles: true }))
    else element.click()
  })
}

async function submitForm(win, form) {
  await act(async () => {
    form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }))
  })
}

async function pressEscape(win) {
  await act(async () => {
    win.document.body.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  })
}

async function chooseFile(win, input, file) {
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await act(async () => {
    input.dispatchEvent(new win.Event('change', { bubbles: true }))
  })
}

function dragEvent(win, type, files) {
  const event = new win.Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', {
    value: { types: ['Files'], files, dropEffect: '' },
  })
  return event
}

function dropdownTrigger(doc, labelPrefix) {
  const trigger = [...doc.querySelectorAll('.dropdown-trigger')]
    .find((node) => (node.getAttribute('aria-label') || '').startsWith(labelPrefix))
  assert.ok(trigger, `dropdown ${labelPrefix}`)
  return trigger
}

async function chooseDropdown(win, doc, labelPrefix, optionText) {
  const trigger = dropdownTrigger(doc, labelPrefix)
  await click(trigger, win)
  const root = trigger.closest('.dropdown')
  const option = [...root.querySelectorAll('.dropdown-option')]
    .find((node) => text(node) === optionText)
  assert.ok(option, `option ${optionText} in ${labelPrefix}`)
  await click(option, win)
}

test('路由与入口：/#gear 守卫同训练管理，仅账号菜单有入口，标题正确', () => {
  assert.equal(ROUTES.GEAR, '/#gear')
  assert.deepEqual(ROLE_MATRIX[ROUTES.GEAR], { roles: [ROLES.RUNNER, ROLES.ADMIN] })
  assert.deepEqual(resolveHashRoute('#gear'), { name: 'gear', guard: [ROLES.RUNNER, ROLES.ADMIN], params: {} })
  assert.deepEqual(resolveHashRoute('#gear?detail=12&edit=3'), { name: 'gear', guard: [ROLES.RUNNER, ROLES.ADMIN], params: {} })
  assert.equal(canAccess(ROUTES.GEAR, ROLES.RUNNER), true)
  assert.equal(canAccess(ROUTES.GEAR, ROLES.ADMIN), true)
  assert.equal(canAccess(ROUTES.GEAR, ''), false)
  assert.equal(canAccess(ROUTES.GEAR, undefined), false)
  assert.equal(canAccess(ROUTES.GEAR, 'guest'), false)

  const layout = read('components/Layout.jsx')
  const account = read('components/AccountMenu.jsx')
  const app = read('App.jsx')
  assert.match(account, /\{ key: 'gear', label: '装备管理', icon: IconPackage, to: '\/#gear' \}/)
  assert.ok(account.indexOf("key: 'training'") < account.indexOf("key: 'gear'"))
  assert.match(account, /isRunner \|\| isAdmin \? \[\{ key: 'gear'/)
  assert.doesNotMatch(layout, /\/#gear/)
  assert.match(layout, /case 'gear': return '装备管理 · RacePro'/)
  assert.match(app, /case 'gear':\n\s+return <RequireRole role=\{\[ROLES\.RUNNER, ROLES\.ADMIN\]\}><Gear \/><\/RequireRole>/)
  assert.match(app, /import Gear from '\.\/pages\/Gear'/)
  assert.doesNotMatch(app, /#results/)

  const [, title] = layout.match(/export function documentTitleFor\(location\) \{([\s\S]*?)\n\}/)
  const documentTitleFor = new Function('resolveHashRoute', `return function documentTitleFor(location) {${title}}`)(resolveHashRoute)
  assert.equal(documentTitleFor({ pathname: '/', hash: '#gear' }), '装备管理 · RacePro')
  assert.equal(documentTitleFor({ pathname: '/', hash: '#gear?detail=1' }), '装备管理 · RacePro')
})
test('parseGearQuery 解析 detail / edit 参数并忽略其它 hash', () => {
  const { parseGearQuery } = makeGear({
    list: async () => ({ items: [] }),
    create: async () => ({}),
    update: async () => ({}),
    remove: async () => ({}),
    usage: async () => ({ items: [] }),
  })
  assert.deepEqual(parseGearQuery('#gear?detail=12'), { detail: '12', edit: '' })
  assert.deepEqual(parseGearQuery('#gear?edit=7'), { detail: '', edit: '7' })
  assert.deepEqual(parseGearQuery('#gear'), { detail: '', edit: '' })
  assert.deepEqual(parseGearQuery(''), { detail: '', edit: '' })
})

test('加载态 → 卡片渲染：名称/类别/里程/次数/寿命进度/磨损标签/剩余', async (t) => {
  const deferred = makeDeferred()
  const dom2 = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/#gear' })
  globalThis.window = dom2.window
  globalThis.document = dom2.window.document
  router.hash = '#gear'
  router.listeners = new Set()
  const api = {
    items: FIXTURE.map((item) => ({ ...item })),
    calls: { list: [], create: [], update: [], remove: [], usage: [] },
    list: async () => deferred.promise,
    create: async () => ({}), update: async () => ({}), remove: async () => ({}), usage: async () => ({ items: [] }),
  }
  const { Gear } = makeGear(api)
  const root = createRoot(dom2.window.document.getElementById('root'))
  t.after(async () => {
    await act(async () => { root.unmount() })
    dom2.window.close()
    delete globalThis.window
    delete globalThis.document
    router.listeners = new Set()
  })
  await act(async () => { root.render(React.createElement(Gear)) })
  const doc = dom2.window.document
  const loading = doc.querySelector('[role="status"]')
  assert.ok(loading)
  assert.match(text(loading), /正在加载装备/)
  assert.equal(doc.querySelectorAll('.gear-card').length, 0)
  await act(async () => { deferred.resolve({ items: FIXTURE.map((item) => ({ ...item })) }) })
  await flush()
  assert.equal(doc.querySelectorAll('.gear-card').length, 4)
  assert.equal(doc.body.textContent.includes('Old Shoe'), false)

  const cards = [...doc.querySelectorAll('.gear-card')]
  const shoe = cards.find((card) => card.textContent.includes('Nike Vaporfly 3'))
  assert.ok(shoe)
  assert.match(text(shoe), /跑鞋/)
  assert.match(text(shoe), /在用/)
  assert.match(text(shoe), /123\.45 km/)
  assert.match(text(shoe), /5 次/)
  assert.match(text(shoe), /20\.6%/)
  assert.match(text(shoe), /状态正常/)
  assert.match(text(shoe), /剩余 ≈ 476\.55 km/)
  const shoeMain = shoe.querySelector('.gear-card-main')
  assert.ok(shoeMain)
  const shoeBar = shoe.querySelector('[role="progressbar"]')
  assert.ok(shoeBar)
  assert.ok(shoeBar.classList.contains('gear-ring'))
  assert.equal(shoeBar.parentElement, shoeMain)
  assert.equal(shoeBar.previousElementSibling, shoeMain.querySelector('.gear-card-btn'))
  assert.equal(shoe.querySelector('button [role="progressbar"]'), null)
  assert.ok(shoeBar.querySelector('svg .gear-ring-track'))
  assert.ok(shoeBar.querySelector('svg .gear-ring-fill'))
  assert.equal(shoeBar.querySelector('.gear-ring-value').textContent, '20.6%')
  assert.equal(shoe.querySelectorAll('.gear-ring').length, 1)
  assert.equal(shoe.querySelector('.gear-progress-block .gear-ring'), null)
  assert.equal(shoe.querySelector('.gear-progress-block svg'), null)
  assert.equal(shoeBar.getAttribute('aria-valuemin'), '0')
  assert.equal(shoeBar.getAttribute('aria-valuemax'), '100')
  assert.equal(shoeBar.getAttribute('aria-valuenow'), '20.6')
  assert.match(shoeBar.getAttribute('aria-valuetext'), /20\.6%/)
  assert.match(shoeBar.getAttribute('aria-valuetext'), /状态正常/)
  const shoePhoto = shoe.querySelector('.gear-card-photo')
  assert.ok(shoePhoto)
  assert.equal(shoePhoto.getAttribute('src'), SHOES.photoUrl)
  assert.equal(shoePhoto.getAttribute('alt'), 'Nike Vaporfly 3 照片')

  const near = cards.find((card) => card.textContent.includes('Near Pack'))
  assert.match(text(near), /接近更换/)
  assert.match(text(near), /92\.0%/)
  assert.equal(near.querySelector('[role="progressbar"]').getAttribute('aria-valuenow'), '92')

  const replace = cards.find((card) => card.textContent.includes('Replace Trail'))
  assert.match(text(replace), /建议更换/)
  assert.match(text(replace), /125\.0%/)
  const replaceBar = replace.querySelector('[role="progressbar"]')
  assert.equal(replaceBar.getAttribute('aria-valuenow'), '100')
  assert.match(replaceBar.getAttribute('aria-valuetext'), /125\.0%（建议更换）/)
  assert.equal(replaceBar.querySelector('.gear-ring-fill').getAttribute('stroke-dashoffset'), '0')
  assert.match(text(replace), /剩余 ≈ 0\.0 km/)

  const unknown = cards.find((card) => card.textContent.includes('Headlamp'))
  assert.match(text(unknown), /头灯/)
  assert.match(text(unknown), /未设置寿命阈值/)
  assert.equal(unknown.querySelector('[role="progressbar"]'), null)
  assert.doesNotMatch(text(unknown), /%/)
  assert.doesNotMatch(text(unknown), /剩余/)
  // 无寿命数据的装备：使用次数行右侧不显示圆环 / 空环 / 0.0%，只显示使用次数
  assert.equal(unknown.querySelector('.gear-ring'), null)
  assert.equal(unknown.querySelector('.gear-ring-value'), null)
  assert.equal(unknown.querySelector('.gear-progress-block svg'), null)
  assert.match(text(unknown.querySelector('.gear-card-metrics')), /累计里程/)
  assert.match(text(unknown.querySelector('.gear-card-metrics')), /使用次数/)
  assert.match(text(unknown.querySelector('.gear-card-metrics')), /2 次/)
  assert.match(text(unknown.querySelector('.gear-progress-block')), /未设置寿命阈值/)
  const setThreshold = [...unknown.querySelectorAll('button')].find((button) => text(button) === '设置阈值')
  assert.ok(setThreshold)

  const heroStats = [...doc.querySelectorAll('.gear-hero .stat')]
    .map((stat) => `${text(stat.querySelector('.n'))} ${text(stat.querySelector('.l'))}`)
  assert.equal(heroStats[0], '4 在用装备')
  assert.equal(heroStats[1], '1443.45 km 累计里程')
  assert.equal(heroStats[2], '2 接近/建议更换')
  const heroSide = doc.querySelector('.gear-hero .gear-hero-side')
  assert.ok(heroSide)
  assert.ok(heroSide.children[0].classList.contains('stats'))
  assert.ok(heroSide.children[1].classList.contains('gear-add-btn'))
})

test('装备卡寿命：小圆环位于使用次数行最右侧；无寿命数据的装备不显示圆环', async (t) => {
  const { doc } = await setup(t)
  const cards = [...doc.querySelectorAll('.gear-card')]
  const shoe = cards.find((card) => text(card).includes('Nike Vaporfly 3'))
  const shoeMain = shoe.querySelector('.gear-card-main')
  const shoeButton = shoeMain.querySelector('.gear-card-btn')
  const shoeMetrics = shoeButton.querySelector('.gear-card-metrics')
  const shoeRing = shoeMain.querySelector('.gear-ring')
  assert.ok(shoeRing)
  assert.equal(shoeButton.lastElementChild, shoeMetrics)
  assert.equal(shoeRing.parentElement, shoeMain)
  assert.equal(shoeRing.closest('button'), null)
  assert.equal(shoeRing.previousElementSibling, shoeButton)
  assert.match(text(shoeMetrics), /使用次数/)
  assert.match(text(shoeMetrics), /5 次/)
  assert.equal(shoeRing.querySelector('.gear-ring-value').textContent, '20.6%')
  assert.equal(shoeRing.querySelectorAll('svg circle').length, 2)
  assert.equal(shoe.querySelectorAll('.gear-ring').length, 1)

  const unknown = cards.find((card) => text(card).includes('Headlamp'))
  assert.equal(unknown.querySelector('.gear-ring'), null)
  assert.equal(unknown.querySelector('[role="progressbar"]'), null)
  assert.equal(unknown.querySelector('.gear-progress-block svg'), null)
  assert.doesNotMatch(text(unknown.querySelector('.gear-card-main')), /%/)
  assert.match(text(unknown.querySelector('.gear-card-metrics')), /使用次数/)
  assert.match(text(unknown.querySelector('.gear-card-metrics')), /2 次/)
  assert.match(text(unknown.querySelector('.gear-progress-block')), /未设置寿命阈值/)
})

test('错误态 role=alert + 重试；空态引导新建', async (t) => {
  let attempts = 0
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/#gear' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  router.hash = '#gear'
  router.listeners = new Set()
  const api = {
    items: [], calls: { list: [], create: [], update: [], remove: [], usage: [] },
    list: async () => {
      attempts += 1
      if (attempts === 1) throw Object.assign(new Error('装备列表加载失败，请稍后重试。'), { status: 500 })
      return { items: [] }
    },
    create: async () => ({}), update: async () => ({}), remove: async () => ({}), usage: async () => ({ items: [] }),
  }
  const { Gear } = makeGear(api)
  const root = createRoot(dom.window.document.getElementById('root'))
  await act(async () => { root.render(React.createElement(Gear)) })
  await flush()
  const doc = dom.window.document
  const alert = doc.querySelector('[role="alert"]')
  assert.ok(alert)
  assert.match(text(alert), /装备列表加载失败，请稍后重试。/)
  const retry = [...alert.querySelectorAll('button')].find((button) => text(button) === '重试')
  assert.ok(retry)
  await click(retry, dom.window)
  await flush()
  assert.equal(doc.querySelector('[role="alert"]'), null)
  assert.match(doc.body.textContent, /还没有装备/)
  const emptyButton = doc.querySelector('.gear-empty button')
  assert.ok(emptyButton)
  assert.match(text(emptyButton), /新建装备/)
  await click(emptyButton, dom.window)
  const dialog = doc.querySelector('[role="dialog"]')
  assert.ok(dialog)
  assert.equal(dialog.getAttribute('aria-modal'), 'true')
  assert.match(text(dialog), /新建装备/)
  await act(async () => { root.unmount() })
  dom.window.close()
  delete globalThis.window
  delete globalThis.document
})

test('筛选：类别/状态 Dropdown；全部时退役折叠；退役直接展示；筛选无结果可清除筛选', async (t) => {
  const { win, doc } = await setup(t)
  assert.equal(doc.querySelectorAll('.gear-card').length, 4)

  await chooseDropdown(win, doc, '装备类别筛选', '跑鞋')
  let cards = [...doc.querySelectorAll('.gear-card')]
  assert.equal(cards.length, 1)
  assert.match(text(cards[0]), /Nike Vaporfly 3/)

  await chooseDropdown(win, doc, '装备状态筛选', '全部')
  cards = [...doc.querySelectorAll('.gear-card')]
  assert.equal(cards.length, 1)
  assert.equal(doc.body.textContent.includes('Old Shoe'), false)
  const toggle = doc.querySelector('.gear-retired-toggle')
  assert.ok(toggle)
  assert.match(text(toggle), /退役装备（1）/)
  assert.equal(toggle.getAttribute('aria-expanded'), 'false')

  await click(toggle, win)
  assert.equal(doc.querySelector('.gear-retired-toggle').getAttribute('aria-expanded'), 'true')
  cards = [...doc.querySelectorAll('.gear-grid-retired .gear-card')]
  assert.equal(cards.length, 1)
  assert.match(text(cards[0]), /Old Shoe/)
  assert.match(text(cards[0]), /退役/)

  await chooseDropdown(win, doc, '装备状态筛选', '退役')
  cards = [...doc.querySelectorAll('.gear-card')]
  assert.equal(cards.length, 1)
  assert.match(text(cards[0]), /Old Shoe/)
  assert.equal(doc.querySelector('.gear-retired-group'), null)

  await chooseDropdown(win, doc, '装备类别筛选', '头灯')
  assert.equal(doc.querySelectorAll('.gear-card').length, 0)
  assert.match(doc.body.textContent, /没有符合当前筛选条件的装备/)
  const clear = [...doc.querySelectorAll('button')].find((button) => text(button) === '清除筛选')
  assert.ok(clear)
  await click(clear, win)
  assert.equal(doc.querySelectorAll('.gear-card').length, 4)
  assert.ok(dropdownTrigger(doc, '装备状态筛选').getAttribute('aria-label').includes('在用'))
  assert.ok(dropdownTrigger(doc, '装备类别筛选').getAttribute('aria-label').includes('全部类别'))
})

test('新建抽屉：字段/校验/422 顶部错误/payload/保存后刷新关闭', async (t) => {
  const { win, doc, api } = await setup(t)
  const addButton = doc.querySelector('.gear-add-btn')
  addButton.focus()
  await click(addButton, win)
  const dialog = doc.querySelector('[role="dialog"]')
  assert.ok(dialog)
  assert.equal(dialog.getAttribute('aria-modal'), 'true')
  assert.match(text(dialog), /新建装备/)
  assert.equal(doc.activeElement, labelControl(doc, '名称 *'))
  for (const label of ['名称 *', '品牌', '型号', '类别 *', '购入日期', '价格（¥）', '寿命里程 (km)', '寿命爬升 (m)', '备注']) {
    assert.ok(labelControl(doc, label), label)
  }
  const statusRow = dialog.querySelector('.gear-status-row')
  assert.ok(statusRow)
  assert.match(text(statusRow), /在用/)
  assert.ok([...statusRow.querySelectorAll('button')].some((button) => text(button) === '设为退役'))
  assert.match(dialog.textContent, /0 \/ 500/)

  const form = dialog.querySelector('form')
  await submitForm(win, form)
  assert.equal(api.calls.create.length, 0)
  const fieldErrors = [...dialog.querySelectorAll('.field-error')].map(text)
  assert.ok(fieldErrors.includes('请填写装备名称。'))
  assert.ok(fieldErrors.includes('装备类别无效。'))
  const topError = dialog.querySelector('.success-banner.error[role="alert"]')
  assert.ok(topError)
  assert.match(text(topError), /请检查以下字段/)
  assert.equal(labelControl(doc, '名称 *').getAttribute('aria-invalid'), 'true')
  assert.ok(labelControl(doc, '名称 *').getAttribute('aria-describedby'))

  await change(win, labelControl(doc, '名称 *'), 'Pegasus 41')
  await change(win, labelControl(doc, '品牌'), 'Nike')
  await change(win, labelControl(doc, '型号'), 'Pegasus')
  await change(win, labelControl(doc, '类别 *'), 'running_shoe')
  await change(win, labelControl(doc, '购入日期'), '2026-01-02')
  await change(win, labelControl(doc, '价格（¥）'), 'abc')
  await change(win, labelControl(doc, '寿命里程 (km)'), '0')
  await change(win, labelControl(doc, '寿命爬升 (m)'), '12.5')
  await change(win, labelControl(doc, '备注'), '训练用')
  assert.match(dialog.textContent, /3 \/ 500/)
  await submitForm(win, form)
  const errors2 = [...dialog.querySelectorAll('.field-error')].map(text)
  assert.ok(errors2.includes('价格应为非负数字（最多两位小数）。'))
  assert.ok(errors2.includes('寿命里程应为大于 0 的数字（最多两位小数）。'))
  assert.ok(errors2.includes('寿命爬升应为大于 0 的整数。'))
  assert.equal(api.calls.create.length, 0)

  await change(win, labelControl(doc, '价格（¥）'), '899.5')
  await change(win, labelControl(doc, '寿命里程 (km)'), '700')
  await change(win, labelControl(doc, '寿命爬升 (m)'), '5000')

  const realCreate = api.create
  api.create = async () => { throw Object.assign(new Error('装备名称不能超过 80 个字符。'), { status: 422 }) }
  await submitForm(win, form)
  await flush()
  assert.ok(doc.querySelector('[role="dialog"]'))
  const serverError = doc.querySelector('[role="dialog"] .success-banner.error[role="alert"]')
  assert.ok(serverError)
  assert.match(text(serverError), /装备名称不能超过 80 个字符。/)
  assert.equal(api.calls.create.length, 0)

  api.create = realCreate
  await submitForm(win, form)
  await flush()
  assert.equal(api.calls.create.length, 1)
  assert.deepEqual(api.calls.create[0], {
    name: 'Pegasus 41', brand: 'Nike', model: 'Pegasus', category: 'running_shoe', purchaseDate: '2026-01-02',
    priceCny: 899.5, lifespanKm: 700, lifespanElevationM: 5000, status: 'active', notes: '训练用', photoKey: '',
  })
  assert.equal(doc.querySelector('[role="dialog"]'), null)
  assert.match(doc.body.textContent, /装备已保存。/)
  assert.match(doc.body.textContent, /Nike Pegasus 41/)
  assert.equal(api.calls.list.length, 2)
})

test('新建抽屉状态控件：默认在用，可设为退役后提交 retired，也可恢复为在用', async (t) => {
  const { win, doc, api } = await setup(t)
  await click(doc.querySelector('.gear-add-btn'), win)
  const dialog = doc.querySelector('[role="dialog"]')
  assert.ok(dialog)
  assert.match(text(dialog.querySelector('.gear-status-row')), /在用/)
  const retire = [...dialog.querySelectorAll('.gear-status-row button')].find((button) => text(button) === '设为退役')
  assert.ok(retire)
  await click(retire, win)
  assert.match(text(dialog.querySelector('.gear-status-row')), /退役/)
  const restore = [...dialog.querySelectorAll('.gear-status-row button')].find((button) => text(button) === '恢复为在用')
  assert.ok(restore)
  await click(restore, win)
  assert.match(text(dialog.querySelector('.gear-status-row')), /在用/)

  await change(win, labelControl(doc, '名称 *'), '退役收藏鞋')
  await change(win, labelControl(doc, '类别 *'), 'running_shoe')
  await click(retire, win)
  await submitForm(win, dialog.querySelector('form'))
  await flush()
  assert.equal(api.calls.create.length, 1)
  assert.equal(api.calls.create[0].status, 'retired')
  assert.equal(api.calls.create[0].name, '退役收藏鞋')
})

test('编辑抽屉：?edit 自动打开回填、退役/恢复切换、脏数据关闭确认与 Esc', async (t) => {
  const { win, doc, api } = await setup(t, { initialHash: '#gear?edit=1' })
  let dialog = doc.querySelector('[role="dialog"]')
  assert.ok(dialog)
  assert.match(text(dialog), /编辑装备/)
  assert.equal(labelControl(doc, '名称 *').value, 'Vaporfly 3')
  assert.equal(labelControl(doc, '品牌').value, 'Nike')
  assert.equal(labelControl(doc, '型号').value, 'Vaporfly 3')
  assert.equal(labelControl(doc, '类别 *').value, 'running_shoe')
  assert.equal(labelControl(doc, '购入日期').value, '2026-03-01')
  assert.equal(labelControl(doc, '价格（¥）').value, '1299')
  assert.equal(labelControl(doc, '寿命里程 (km)').value, '600')
  assert.equal(labelControl(doc, '寿命爬升 (m)').value, '12000')
  assert.equal(labelControl(doc, '备注').value, '比赛日')

  const statusRow = dialog.querySelector('.gear-status-row')
  assert.match(text(statusRow), /在用/)
  const retireButton = [...statusRow.querySelectorAll('button')].find((button) => text(button) === '设为退役')
  assert.ok(retireButton)
  await click(retireButton, win)
  assert.match(text(dialog.querySelector('.gear-status-row')), /退役/)
  const restoreButton = [...dialog.querySelectorAll('.gear-status-row button')].find((button) => text(button) === '恢复为在用')
  assert.ok(restoreButton)
  await submitForm(win, dialog.querySelector('form'))
  await flush()
  assert.equal(api.calls.update.length, 1)
  assert.equal(api.calls.update[0][0], '1')
  assert.deepEqual(api.calls.update[0][1], {
    name: 'Vaporfly 3', brand: 'Nike', model: 'Vaporfly 3', category: 'running_shoe', purchaseDate: '2026-03-01',
    priceCny: 1299, lifespanKm: 600, lifespanElevationM: 12000, status: 'retired', notes: '比赛日', photoKey: SHOES.photoKey,
  })
  assert.equal(doc.querySelector('[role="dialog"]'), null)
  assert.equal(router.hash, '#gear')
  assert.match(doc.body.textContent, /装备已保存。/)

  // 恢复为在用（编辑退役装备）
  await act(async () => { router.setHash('#gear?edit=5') })
  await flush()
  dialog = doc.querySelector('[role="dialog"]')
  assert.ok(dialog)
  assert.match(text(dialog.querySelector('.gear-status-row')), /退役/)
  const activate = [...dialog.querySelectorAll('.gear-status-row button')].find((button) => text(button) === '恢复为在用')
  assert.ok(activate)
  await click(activate, win)
  assert.match(text(dialog.querySelector('.gear-status-row')), /在用/)
  await submitForm(win, dialog.querySelector('form'))
  await flush()
  assert.equal(api.calls.update.length, 2)
  assert.equal(api.calls.update[1][1].status, 'active')

  // 新建抽屉：Esc 干净时直接关闭并归还焦点；脏数据需确认
  const addButton = doc.querySelector('.gear-add-btn')
  addButton.focus()
  await click(addButton, win)
  dialog = doc.querySelector('[role="dialog"]')
  assert.ok(dialog)
  await pressEscape(win)
  assert.equal(doc.querySelector('[role="dialog"]'), null)
  assert.equal(doc.activeElement, addButton)

  await click(addButton, win)
  dialog = doc.querySelector('[role="dialog"]')
  assert.ok(dialog)
  await change(win, labelControl(doc, '名称 *'), '草稿装备')
  await pressEscape(win)
  const confirm = doc.querySelector('[role="alertdialog"]')
  assert.ok(confirm)
  assert.match(text(confirm), /放弃未保存的改动？/)
  const keepEditing = [...confirm.querySelectorAll('button')].find((button) => text(button) === '继续编辑')
  await click(keepEditing, win)
  assert.ok(doc.querySelector('[role="dialog"]'))
  assert.equal(labelControl(doc, '名称 *').value, '草稿装备')
  await pressEscape(win)
  const confirm2 = doc.querySelector('[role="alertdialog"]')
  assert.ok(confirm2)
  const discard = [...confirm2.querySelectorAll('button')].find((button) => text(button) === '放弃改动')
  await click(discard, win)
  assert.equal(doc.querySelector('[role="dialog"]'), null)
  assert.equal(doc.querySelector('[role="alertdialog"]'), null)
})

test('URL 定位：找不到的 ?edit / ?detail 返回列表并提示', async (t) => {
  const { win, doc } = await setup(t, { initialHash: '#gear?edit=999' })
  await flush()
  assert.equal(doc.querySelector('[role="dialog"]'), null)
  assert.equal(router.hash, '#gear')
  assert.match(doc.body.textContent, /未找到该装备，已返回装备列表。/)
  await act(async () => { router.setHash('#gear?detail=999') })
  await flush()
  assert.equal(doc.querySelector('[role="dialog"]'), null)
  assert.equal(router.hash, '#gear')
  assert.ok(win)
})

test('详情：?detail 打开、关联明细倒序与不计入累计标注、退役/恢复、删除二次确认与失败重试', async (t) => {
  const { win, doc, api } = await setup(t)
  const usageItems = [
    { kind: 'training', id: '11', date: '2026-04-01', type: 'run', distanceKm: 10.2, durationMin: 52, elevationGainM: 120, rpe: 6, notes: '', counted: true },
    { kind: 'result', id: '21', date: '2026-05-12', raceName: '黄山越野', raceType: 'trail', groupName: '50K', netTime: '06:12:00', finishTime: '06:15:00', netDistanceKm: 50, elevationGainM: 2100, status: 'finished', counted: true },
    { kind: 'training', id: '12', date: '2026-05-20', type: 'strength', distanceKm: null, durationMin: 30, elevationGainM: null, rpe: 5, notes: '力量', counted: false },
    { kind: 'result', id: '22', date: '2026-06-01', raceName: '退赛赛', groupName: '30K', netTime: null, finishTime: '02:00:00', netDistanceKm: 30, elevationGainM: 900, status: 'dnf', counted: false },
  ]
  const usageDeferred = makeDeferred()
  api.usage = async (id) => { api.calls.usage.push(id); return usageDeferred.promise }
  await act(async () => { router.setHash('#gear?detail=1') })
  await flush()
  let dialog = doc.querySelector('[role="dialog"]')
  assert.ok(dialog)
  assert.match(text(dialog), /Nike Vaporfly 3/)
  const detailPhoto = dialog.querySelector('.gear-detail-photo')
  assert.ok(detailPhoto)
  assert.equal(detailPhoto.getAttribute('src'), SHOES.photoUrl)
  assert.equal(detailPhoto.getAttribute('alt'), 'Nike Vaporfly 3 照片')
  const usageLoading = dialog.querySelector('.gear-usage [role="status"]')
  assert.ok(usageLoading)
  assert.match(text(usageLoading), /正在加载关联记录/)
  await act(async () => { usageDeferred.resolve({ gear: SHOES, items: usageItems }) })
  await flush()
  dialog = doc.querySelector('[role="dialog"]')
  const rows = [...dialog.querySelectorAll('.gear-usage-item')].map(text)
  assert.equal(rows.length, 4)
  assert.match(rows[0], /退赛赛/)
  assert.match(rows[0], /不计入累计/)
  assert.match(rows[0], /30\.0 km/)
  assert.match(rows[1], /力量/)
  assert.match(rows[1], /不计入累计/)
  assert.match(rows[2], /黄山越野/)
  assert.match(rows[2], /50K/)
  assert.match(rows[2], /净成绩 06:12:00/)
  assert.match(rows[2], /50\.0 km/)
  assert.match(rows[2], /\+2100 m/)
  assert.ok(rows[2].includes(presentation.resultStatusMeta('finished').label))
  assert.doesNotMatch(rows[2], /不计入累计/)
  assert.match(rows[3], /10\.20 km/)
  assert.match(rows[3], /52 min/)
  assert.match(rows[3], /\+120 m/)
  assert.doesNotMatch(rows[3], /不计入累计/)
  assert.equal((dialog.textContent.match(/不计入累计/g) || []).length, 2)
  assert.match(text(dialog), /123\.45 km/)
  assert.match(text(dialog), /800 m/)
  assert.match(text(dialog), /5 次/)
  assert.match(text(dialog), /剩余 ≈ 476\.55 km/)
  assert.match(text(dialog), /比赛日/)
  assert.equal(dialog.querySelector('.gear-detail-progress [role="progressbar"]').getAttribute('aria-valuenow'), '20.6')

  // 退役 -> 恢复
  const retire = [...dialog.querySelectorAll('.gear-detail-actions button')].find((button) => text(button) === '设为退役')
  assert.ok(retire)
  await click(retire, win)
  await flush()
  assert.equal(api.calls.update[0][1].status, 'retired')
  assert.match(doc.body.textContent, /装备已退役。/)
  dialog = doc.querySelector('[role="dialog"]')
  const activate = [...dialog.querySelectorAll('.gear-detail-actions button')].find((button) => text(button) === '恢复为在用')
  assert.ok(activate)
  await click(activate, win)
  await flush()
  assert.equal(api.calls.update[1][1].status, 'active')
  assert.match(doc.body.textContent, /装备已恢复为在用。/)
  dialog = doc.querySelector('[role="dialog"]')

  // 删除失败 -> 可重试
  const realRemove = api.remove
  api.remove = async () => { throw Object.assign(new Error('装备删除失败，请稍后重试。'), { status: 500 }) }
  const deleteButton = () => [...doc.querySelectorAll('.gear-detail-actions button')].find((button) => text(button) === '删除装备')
  await click(deleteButton(), win)
  let confirm = doc.querySelector('[role="alertdialog"]')
  assert.ok(confirm)
  assert.match(text(confirm), /训练与成绩记录会保留，只解除装备关联/)
  assert.match(text(confirm), /确定删除「Nike Vaporfly 3」吗？/)
  const confirmBtn = () => [...doc.querySelector('[role="alertdialog"]').querySelectorAll('button')].find((button) => text(button) === '确认删除')
  await click(confirmBtn(), win)
  await flush()
  assert.ok(doc.querySelector('[role="dialog"]'))
  assert.equal(doc.querySelector('[role="alertdialog"]'), null)
  const errorBanner = doc.querySelector('.gear-detail-error[role="alert"]')
  assert.ok(errorBanner)
  assert.match(text(errorBanner), /装备删除失败，请稍后重试。/)
  const retryDelete = [...errorBanner.querySelectorAll('button')].find((button) => text(button) === '重试删除')
  assert.ok(retryDelete)

  api.remove = realRemove
  await click(retryDelete, win)
  confirm = doc.querySelector('[role="alertdialog"]')
  assert.ok(confirm)
  await click(confirmBtn(), win)
  await flush()
  assert.equal(doc.querySelector('[role="dialog"]'), null)
  assert.equal(doc.querySelector('[role="alertdialog"]'), null)
  assert.equal(router.hash, '#gear')
  assert.match(doc.body.textContent, /装备已删除。/)
  assert.equal(api.calls.remove.at(-1), '1')
  assert.equal(doc.body.textContent.includes('Nike Vaporfly 3'), false)
  assert.equal(api.calls.list.length >= 3, true)
})

test('卡片点击打开详情、关闭恢复列表；详情 usage 失败可重试', async (t) => {
  const { win, doc, api } = await setup(t)
  api.usage = async (id) => { api.calls.usage.push(id); throw new Error('关联记录加载失败，请稍后重试。') }
  const card = [...doc.querySelectorAll('.gear-card')].find((node) => node.textContent.includes('Nike Vaporfly 3'))
  await click(card.querySelector('.gear-card-btn'), win)
  await flush()
  assert.equal(router.hash, '#gear?detail=1')
  let dialog = doc.querySelector('[role="dialog"]')
  assert.ok(dialog)
  const alert = dialog.querySelector('[role="alert"]')
  assert.ok(alert)
  assert.match(text(alert), /关联记录加载失败，请稍后重试。/)
  const retry = [...alert.querySelectorAll('button')].find((button) => text(button) === '重试')
  assert.ok(retry)
  const realUsage = api.usage
  api.usage = async (id) => {
    api.calls.usage.push(id)
    return { gear: SHOES, items: [{ kind: 'training', id: '11', date: '2026-04-01', type: 'run', distanceKm: 10.2, durationMin: 52, elevationGainM: 120, counted: true }] }
  }
  await click(retry, win)
  await flush()
  dialog = doc.querySelector('[role="dialog"]')
  assert.equal(dialog.querySelector('[role="alert"]'), null)
  assert.equal(dialog.querySelectorAll('.gear-usage-item').length, 1)
  const close = dialog.querySelector('.training-drawer-close')
  assert.equal(close.getAttribute('aria-label'), '关闭')
  await click(close, win)
  await flush()
  assert.equal(doc.querySelector('[role="dialog"]'), null)
  assert.equal(router.hash, '#gear')
  void realUsage
})

test('重设计：新建/编辑装备为居中弹窗，四段分区（基本信息/购入记录/寿命阈值/补充说明）', async (t) => {
  const { win, doc } = await setup(t)
  await click(doc.querySelector('.gear-add-btn'), win)
  const overlay = doc.querySelector('.login-overlay.gear-modal-overlay')
  assert.ok(overlay, '居中弹窗遮罩')
  const dialog = doc.querySelector('[role="dialog"]')
  assert.ok(dialog.classList.contains('gear-modal'))
  assert.equal(dialog.classList.contains('gear-drawer'), false)
  assert.equal(dialog.getAttribute('aria-modal'), 'true')
  assert.ok(dialog.querySelector('.gear-drawer-head'))
  assert.match(text(dialog.querySelector('.gear-drawer-eyebrow')), /装备库/)
  const sections = [...dialog.querySelectorAll('.gear-section')]
  assert.equal(sections.length, 4)
  assert.deepEqual(
    sections.map((section) => text(section.querySelector('.gear-section-title'))),
    ['基本信息', '购入记录', '寿命阈值', '补充说明'],
  )
  const basic = sections[0]
  assert.ok(basic.querySelector('.gear-field-wide input'))
  assert.ok(basic.querySelector('.gear-status-row'))
  assert.ok(basic.querySelector('select'))
  const purchase = sections[1]
  assert.ok(purchase.querySelector('input[type="date"]'))
  assert.ok(purchase.querySelector('input[inputmode="decimal"]'))
  const lifespan = sections[2]
  assert.match(text(lifespan.querySelector('.gear-section-desc')), /选填/)
  assert.equal(lifespan.querySelectorAll('input').length, 2)
  assert.match(text(lifespan.querySelector('.gear-section-optional')), /选填/)
  assert.match(text(lifespan.querySelector('.gear-lifespan-summary')), /未设置/)
  const lifespanToggle = lifespan.querySelector('.gear-section-toggle')
  assert.ok(lifespanToggle)
  assert.equal(lifespanToggle.getAttribute('aria-expanded'), 'false')
  assert.equal(lifespanToggle.getAttribute('aria-controls'), lifespan.querySelector('.gear-lifespan-body').id)
  assert.equal(lifespan.querySelector('.gear-lifespan-body').hidden, true)
  const notes = sections[3]
  const notesLabel = notes.querySelector('label.visually-hidden')
  assert.ok(notesLabel)
  assert.equal(notesLabel.getAttribute('for'), notes.querySelector('textarea').id)
  assert.ok(notes.querySelector('.gear-notes-count'))
  // 内容区可滚动，底部操作条独立在 form 内且不在滚动内容里
  const body = dialog.querySelector('.gear-form-body')
  assert.ok(body)
  assert.ok(body.querySelectorAll('.gear-section').length === 4)
  assert.ok(body.querySelector('.gear-drawer-actions') === null)
  assert.ok(dialog.querySelector('form > .gear-drawer-actions .btn.primary'))
})

test('重设计：CSS 契约（居中弹窗、内部滚动、双列栅格、山野日历主题、错误条回归保护）', () => {
  const styles = read('styles.css')
  const theme = read('theme.css')
  assert.match(styles, /\.gear-modal-overlay \{ display: flex; align-items: center; justify-content: center;/)
  assert.match(styles, /\.gear-modal \{[\s\S]*?width: min\(600px, 100%\); max-height: min\(88vh, 820px\)/)
  assert.match(styles, /\.gear-modal \{[\s\S]*?border-radius: 20px;/)
  assert.match(styles, /\.gear-form-body \{[\s\S]*?overflow-y: auto;/)
  assert.match(styles, /\.gear-grid \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/)
  assert.match(styles, /\.gear-field-wide \{ grid-column: 1 \/ -1; \}/)
  assert.match(styles, /\.gear-section-title::before \{\s*content: ''; width: 6px; height: 6px; border-radius: 50%; background: var\(--primary\)/)
  assert.match(styles, /\.gear-section-title::after \{ content: ''; flex: 1; border-top: 1px dashed var\(--border\); \}/)
  assert.match(styles, /\.gear-drawer-actions \{[\s\S]*?padding: 12px 24px 18px; border-top: 1px dashed var\(--border\)/)
  assert.match(styles, /\.gear-drawer-actions \.btn \{ min-height: 44px;/)
  // reduced-motion：放在阶段标记之前既有的 reduced-motion 块里（不得在阶段 01/02 之后新增 @media）
  const rmBlock = styles.slice(styles.indexOf('@media (prefers-reduced-motion: reduce) {'), styles.indexOf('.training-checkin .tc-head'))
  assert.match(rmBlock, /\.gear-modal-overlay, \.gear-modal \{ animation: none; \}/)
  assert.match(rmBlock, /\.gear-ring-fill, \.gear-section-chevron \{ transition: none; \}/)
  assert.match(theme, /\[data-theme="trail"\] \.gear-modal \{ background: var\(--paper\); border-color: var\(--line\)/)
  assert.match(theme, /\[data-theme="trail"\] \.gear-section \{ background: var\(--card\); border-color: var\(--line\); box-shadow: none; \}/)
  // 回归：trail 绿色规则不得再包含 .race-badges .status.open 这条高优先级选择器（否则 .success-banner.error 被覆盖成绿色）
  const greenRule = theme.split('\n').find((line) => line.includes('background:var(--green-bg)') && line.includes('success-banner'))
  assert.ok(greenRule)
  assert.equal(greenRule.includes('race-badges'), false, '绿色状态规则里不应再嵌 .race-badges .status.open')
  assert.match(theme, /\[data-theme="trail"\] \.race-badges \.status\.open \{ background:var\(--green-bg\)/)
  // 环形进度、折叠阈值、照片上传、统一 44px 单行控件高度、山野日历主题与无新增 @media
  assert.match(styles, /\.gear-card \{[\s\S]*?grid-template-rows: 1fr auto;/)
  // 寿命小圆环：挂在「使用次数」行最右侧（不占整行），尺寸明显小于旧 60px 大环，无空环占位
  assert.match(styles, /\.gear-card-main \{ position: relative; align-self: start; min-width: 0; \}/)
  assert.match(styles, /\.gear-card-main:has\(\.gear-ring\) \.gear-card-metrics \{ padding-right: 86px; \}/)
  assert.match(styles, /\.gear-ring \{[^}]*position: absolute; right: 0; bottom: 0;/)
  assert.match(styles, /\.gear-ring-svg \{ width: 20px; height: 20px; flex: none; display: block; \}/)
  assert.equal(styles.includes('.gear-ring-empty'), false)
  assert.equal(styles.includes('.gear-ring-value-empty'), false)
  assert.equal(theme.includes('.gear-ring-empty'), false)
  assert.equal(theme.includes('.gear-ring-value-empty'), false)
  assert.match(styles, /\.gear-field \.training-field input,\s*\.gear-field \.training-field select \{[\s\S]*?height: 44px; min-height: 44px; padding: 0 12px;/)
  assert.match(styles, /\.gear-field \.training-field textarea \{[\s\S]*?min-height: 92px;/)
  assert.match(styles, /\.training-field\.gear-status-row \{[\s\S]*?height: 44px; min-height: 44px; padding: 0 8px 0 10px;/)
  assert.match(styles, /\.gear-lifespan-body\[hidden\] \{ display: none; \}/)
  assert.match(styles, /\.gear-section-toggle\[aria-expanded="true"\] \.gear-section-chevron \{ transform: rotate\(180deg\); \}/)
  assert.match(styles, /\.gear-photo-drop\.is-dragging \{ border-color: var\(--primary\); background: var\(--primary-light\); \}/)
  assert.match(theme, /\[data-theme="trail"\] \.gear-ring-g \.gear-ring-fill \{ stroke: var\(--forest-2\); \}/)
  assert.match(theme, /\[data-theme="trail"\] \.gear-ring-r \.gear-ring-fill \{ stroke: var\(--trail-status-red\); \}/)
  const stage02 = styles.indexOf('/* ---------- 阶段 02')
  assert.ok(stage02 > 0)
  assert.equal(styles.slice(stage02).includes('@media'), false)
})


test('装备卡：未设阈值卡可一键打开编辑并展开寿命阈值；详情可看照片与无距离/时长兜底', async (t) => {
  const { win, doc, api } = await setup(t)
  const unknown = [...doc.querySelectorAll('.gear-card')].find((card) => text(card).includes('Headlamp'))
  assert.ok(unknown)
  const setThreshold = [...unknown.querySelectorAll('button')].find((button) => text(button) === '设置阈值')
  assert.ok(setThreshold)
  await click(setThreshold, win)
  await flush()
  const dialog = doc.querySelector('[role="dialog"]')
  assert.ok(dialog)
  assert.match(text(dialog), /编辑装备/)
  assert.equal(router.hash, '#gear?edit=4')
  const toggle = dialog.querySelector('.gear-section-toggle')
  assert.equal(toggle.getAttribute('aria-expanded'), 'true')
  assert.equal(dialog.querySelector('.gear-lifespan-body').hidden, false)
  assert.equal(dialog.querySelector('.gear-detail-drawer'), null)
  await pressEscape(win)
  await flush()
  assert.equal(doc.querySelector('[role="dialog"]'), null)

  api.usage = async () => ({
    gear: NEAR_PACK,
    items: [
      { kind: 'training', id: '31', date: '2026-06-02', type: 'run', distanceKm: null, durationMin: null, elevationGainM: null, counted: true },
    ],
  })
  await act(async () => { router.setHash('#gear?detail=2') })
  await flush()
  const detail = doc.querySelector('[role="dialog"]')
  assert.ok(detail)
  assert.match(text(detail.querySelector('.gear-usage-item')), /无距离\/时长数据/)
  assert.equal(detail.querySelector('.gear-detail-photo'), null)
})

test('寿命阈值折叠：编辑已有阈值默认展开；新建默认收起；收起保留值且不因隐藏字段误触校验', async (t) => {
  const { win, doc, api } = await setup(t, { initialHash: '#gear?edit=1' })
  let dialog = doc.querySelector('[role="dialog"]')
  assert.ok(dialog)
  assert.equal(dialog.querySelector('.gear-section-toggle').getAttribute('aria-expanded'), 'true')
  assert.equal(dialog.querySelector('.gear-lifespan-body').hidden, false)
  await pressEscape(win)

  await click(doc.querySelector('.gear-add-btn'), win)
  dialog = doc.querySelector('[role="dialog"]')
  const section = () => dialog.querySelector('.gear-lifespan-section')
  const toggle = () => dialog.querySelector('.gear-section-toggle')
  const body = () => dialog.querySelector('.gear-lifespan-body')
  assert.equal(toggle().getAttribute('aria-expanded'), 'false')
  assert.equal(body().hidden, true)
  assert.match(text(toggle()), /展开/)
  await click(toggle(), win)
  assert.equal(toggle().getAttribute('aria-expanded'), 'true')
  assert.equal(body().hidden, false)
  assert.match(text(toggle()), /收起/)
  const inputs = [...body().querySelectorAll('input')]
  await change(win, inputs[0], '300')
  assert.match(text(section().querySelector('.gear-lifespan-summary')), /300\.0 km/)
  await click(toggle(), win)
  assert.equal(body().hidden, true)
  assert.match(text(section().querySelector('.gear-lifespan-summary')), /300\.0 km/)

  await change(win, labelControl(doc, '名称 *'), '折叠保存跑鞋')
  await change(win, labelControl(doc, '类别 *'), 'running_shoe')
  await submitForm(win, dialog.querySelector('form'))
  await flush()
  assert.equal(api.calls.create.length, 1)
  assert.equal(api.calls.create[0].lifespanKm, 300)
  assert.equal(api.calls.create[0].lifespanElevationM, null)

  // 隐藏字段校验：收起状态下填入非法值，提交时自动展开并展示错误
  await click(doc.querySelector('.gear-add-btn'), win)
  dialog = doc.querySelector('[role="dialog"]')
  const toggle2 = () => dialog.querySelector('.gear-section-toggle')
  const body2 = () => dialog.querySelector('.gear-lifespan-body')
  await change(win, labelControl(doc, '名称 *'), '非法阈值鞋')
  await change(win, labelControl(doc, '类别 *'), 'running_shoe')
  await click(toggle2(), win)
  const lifespanInput = dialog.querySelector('.gear-lifespan-body input')
  await change(win, lifespanInput, '0')
  await click(toggle2(), win)
  assert.equal(body2().hidden, true)
  await submitForm(win, dialog.querySelector('form'))
  assert.equal(api.calls.create.length, 1)
  assert.equal(toggle2().getAttribute('aria-expanded'), 'true')
  assert.equal(body2().hidden, false)
  assert.ok([...dialog.querySelectorAll('.field-error')].some((node) => text(node).includes('寿命里程应为大于 0 的数字')))
  assert.ok(dialog.contains(document.activeElement))

  // 完全收起且为空时提交不产生寿命阈值校验错误
  await pressEscape(win)
  const discard = [...doc.querySelectorAll('[role="alertdialog"] button')].find((button) => text(button) === '放弃改动')
  assert.ok(discard)
  await click(discard, win)
  await click(doc.querySelector('.gear-add-btn'), win)
  dialog = doc.querySelector('[role="dialog"]')
  await change(win, labelControl(doc, '名称 *'), '无阈值头灯')
  await change(win, labelControl(doc, '类别 *'), 'headlamp')
  await submitForm(win, dialog.querySelector('form'))
  await flush()
  assert.equal(api.calls.create.length, 2)
  assert.equal(api.calls.create[1].lifespanKm, null)
  assert.equal(api.calls.create[1].lifespanElevationM, null)
})

test('品牌：下拉常见品牌 + 其他品牌自定义；编辑已知/未知品牌正确回填', async (t) => {
  const customGear = {
    ...UNKNOWN_LAMP, id: '6', name: 'Custom Lamp', brand: 'Niké', model: 'X1',
    lifespanPercent: null, wearState: 'unknown',
  }
  const { win, doc, api } = await setup(t, { items: [...FIXTURE, customGear] })
  await click(doc.querySelector('.gear-add-btn'), win)
  let dialog = doc.querySelector('[role="dialog"]')
  const brand = labelControl(doc, '品牌')
  assert.equal(brand.tagName, 'SELECT')
  assert.equal(brand.value, '')
  const optionValues = [...brand.options].map((option) => option.value)
  assert.ok(optionValues.includes('Nike'))
  assert.ok(optionValues.includes('HOKA'))
  assert.ok(optionValues.includes('Salomon'))
  assert.ok(optionValues.includes('__custom__'))
  assert.equal([...brand.options].find((option) => option.value === '__custom__').textContent, '其他品牌…')
  assert.equal(dialog.querySelector('input[aria-label="自定义品牌"]'), null)

  await change(win, brand, '__custom__')
  const customInput = dialog.querySelector('input[aria-label="自定义品牌"]')
  assert.ok(customInput)
  assert.equal(customInput.getAttribute('placeholder'), '输入品牌名称')
  await change(win, customInput, 'Niké')
  await change(win, labelControl(doc, '名称 *'), '自定义品牌鞋')
  await change(win, labelControl(doc, '类别 *'), 'running_shoe')
  await submitForm(win, dialog.querySelector('form'))
  await flush()
  assert.equal(api.calls.create.length, 1)
  assert.equal(api.calls.create[0].brand, 'Niké')

  await act(async () => { router.setHash('#gear?edit=1') })
  await flush()
  dialog = doc.querySelector('[role="dialog"]')
  assert.equal(labelControl(doc, '品牌').tagName, 'SELECT')
  assert.equal(labelControl(doc, '品牌').value, 'Nike')
  assert.equal(dialog.querySelector('input[aria-label="自定义品牌"]'), null)
  await pressEscape(win)
  await flush()

  await act(async () => { router.setHash('#gear?edit=6') })
  await flush()
  dialog = doc.querySelector('[role="dialog"]')
  assert.equal(labelControl(doc, '品牌').value, '__custom__')
  const custom2 = dialog.querySelector('input[aria-label="自定义品牌"]')
  assert.ok(custom2)
  assert.equal(custom2.value, 'Niké')
})

test('装备照片：上传中/预览/更换/移除/错误提示/拖拽，保存时携带 photoKey 并回显', async (t) => {
  const key1 = 'photos/33333333-3333-4333-8333-333333333333/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.png'
  const url1 = gearData.gearPhotoUrl(key1)
  const key2 = 'photos/33333333-3333-4333-8333-333333333333/cccccccc-cccc-4ccc-8ccc-cccccccccccc.png'
  const url2 = gearData.gearPhotoUrl(key2)
  const { win, doc, api } = await setup(t)
  await click(doc.querySelector('.gear-add-btn'), win)
  const dialog = doc.querySelector('[role="dialog"]')
  const basic = dialog.querySelector('.gear-section')
  assert.match(text(basic), /装备照片/)
  assert.match(text(basic), /选填/)
  assert.match(text(basic), /单张不超过 8 MB/)
  assert.match(text(basic), /PNG、JPG、WebP、GIF/)
  assert.equal(basic.querySelector('.gear-photo-preview'), null)
  assert.ok(basic.querySelector('.gear-photo-placeholder'))
  const uploadButton = () => [...basic.querySelectorAll('.gear-photo-actions button')][0]
  assert.match(text(uploadButton()), /上传照片/)
  const fileInput = basic.querySelector('input[type="file"]')
  assert.equal(fileInput.getAttribute('type'), 'file')
  assert.match(fileInput.getAttribute('accept'), /image\/png/)
  assert.equal(fileInput.getAttribute('aria-label'), '选择装备照片文件')

  // 上传中状态：预览未出现、保存禁用、状态可感知
  const deferred = makeDeferred()
  api.photoUpload = async () => deferred.promise
  const file1 = new win.File(['png'], 'shoe.png', { type: 'image/png' })
  await chooseFile(win, fileInput, file1)
  assert.equal(api.calls.photo.length, 1)
  assert.equal(api.calls.photo[0], file1)
  assert.match(text(basic.querySelector('.gear-photo-status')), /正在上传照片/)
  const saveButton = () => [...dialog.querySelectorAll('button')].find((button) => text(button) === '保存装备')
  assert.equal(saveButton().disabled, true)
  await act(async () => { deferred.resolve({ photoKey: key1, photoUrl: url1 }) })
  await flush()
  const preview = basic.querySelector('.gear-photo-preview')
  assert.ok(preview)
  assert.equal(preview.getAttribute('src'), url1)
  assert.equal(preview.getAttribute('alt'), '装备照片预览')
  assert.equal(basic.querySelector('.gear-photo-status'), null)
  assert.equal(saveButton().disabled, false)
  assert.match(text(uploadButton()), /更换照片/)
  const removeButton = [...basic.querySelectorAll('.gear-photo-actions button')].find((button) => text(button) === '移除照片')
  assert.ok(removeButton)

  await change(win, labelControl(doc, '名称 *'), '带照片跑鞋')
  await change(win, labelControl(doc, '类别 *'), 'running_shoe')
  await submitForm(win, dialog.querySelector('form'))
  await flush()
  assert.equal(api.calls.create.length, 1)
  assert.equal(api.calls.create[0].photoKey, key1)
  assert.equal(api.calls.create[0].name, '带照片跑鞋')

  // 新建第二件：拖拽上传 → 移除 → 失败错误
  await click(doc.querySelector('.gear-add-btn'), win)
  const dialog2 = doc.querySelector('[role="dialog"]')
  const dropZone = dialog2.querySelector('.gear-photo-drop')
  const dropFile = new win.File(['png'], 'drop.png', { type: 'image/png' })
  api.photoUpload = async () => ({ photoKey: key2, photoUrl: url2 })
  await act(async () => { dropZone.dispatchEvent(dragEvent(win, 'dragenter', [dropFile])) })
  assert.ok(dropZone.classList.contains('is-dragging'))
  await act(async () => { dropZone.dispatchEvent(dragEvent(win, 'drop', [dropFile])) })
  await flush()
  assert.equal(api.calls.photo.length, 2)
  assert.equal(api.calls.photo[1], dropFile)
  assert.equal(dropZone.classList.contains('is-dragging'), false)
  assert.equal(dialog2.querySelector('.gear-photo-preview').getAttribute('src'), url2)

  const remove2 = [...dialog2.querySelectorAll('.gear-photo-actions button')].find((button) => text(button) === '移除照片')
  await click(remove2, win)
  assert.equal(dialog2.querySelector('.gear-photo-preview'), null)
  assert.ok(dialog2.querySelector('.gear-photo-placeholder'))
  assert.match(text(dialog2.querySelector('.gear-photo-actions button')), /上传照片/)

  api.photoUpload = async () => { throw new Error('照片未上传。文件超过 8 MB。请压缩图片或换一张更小的图片。') }
  const file2 = new win.File(['x'], 'big.png', { type: 'image/png' })
  await chooseFile(win, dialog2.querySelector('input[type="file"]'), file2)
  await flush()
  const photoError = dialog2.querySelector('.gear-photo-error')
  assert.ok(photoError)
  assert.equal(photoError.getAttribute('role'), 'alert')
  assert.equal(text(photoError), '照片未上传。文件超过 8 MB。请压缩图片或换一张更小的图片。')
  assert.equal(dialog2.querySelector('.gear-photo-preview'), null)
})
