// 装备管理（/gear、/gear/:id）P1-1 的纯逻辑与源码契约测试。
// node --test 不加载 JSX/DOM：只 import gearView.js 与 shared/gear.js，其余源文件按文本断言。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  DELETE_GEAR_CONFIRM_SUFFIX,
  GEAR_CATEGORY_FILTER_OPTIONS,
  GEAR_FORM_FIELD_ORDER,
  GEAR_STATUS_FILTER_OPTIONS,
  clampProgressPercent,
  deleteGearConfirmText,
  formatElevationM,
  formatPriceCny,
  gearCardMeta,
  gearDetailErrorInfo,
  gearDetailStats,
  gearDetailWearNote,
  gearProgressView,
  lifespanElevationText,
  lifespanKmText,
  nextStatusAction,
  parseGearIdParam,
  summarizeGearList,
  usageItemView,
} from '../src/gearView.js'
import {
  GEAR_CATEGORIES,
  GEAR_LIMITS,
  emptyGearForm,
  filterGear,
  formatGearKm,
  formatGearPercent,
  formatUsageKm,
  gearDisplayName,
  gearFormFromRecord,
  gearPayload,
  gearRecordPayload,
  sortUsageItems,
  validateGearForm,
  wearStateLabel,
} from '../../shared/gear.js'

const readSource = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

const GEAR_ACTIVE = {
  id: 1,
  name: 'Vaporfly 3',
  brand: 'Nike',
  model: 'Vaporfly 3',
  category: 'running_shoe',
  purchaseDate: '2026-01-10',
  priceCny: 1299,
  lifespanKm: 800,
  lifespanElevationM: null,
  status: 'active',
  notes: '比赛日专用',
  usageKm: 320.5,
  usageElevationM: 1200,
  useCount: 42,
  remainingKm: 479.5,
  lifespanPercent: 40.1,
  wearState: 'ok',
}

const GEAR_NEAR = {
  ...GEAR_ACTIVE,
  id: 2,
  name: 'Speedgoat',
  category: 'trail_shoe',
  usageKm: 760,
  remainingKm: 40,
  lifespanPercent: 95,
  wearState: 'near',
}

const GEAR_RETIRED = {
  ...GEAR_ACTIVE,
  id: 3,
  name: 'Old Pack',
  brand: '',
  model: '',
  category: 'pack',
  status: 'retired',
  lifespanKm: null,
  remainingKm: null,
  lifespanPercent: null,
  wearState: 'unknown',
}

test('筛选选项与 shared 的类别/状态枚举一致', () => {
  assert.deepEqual(
    GEAR_CATEGORY_FILTER_OPTIONS.map((item) => item.value),
    ['all', ...GEAR_CATEGORIES.map((item) => item.value)],
  )
  assert.equal(GEAR_CATEGORY_FILTER_OPTIONS[0].label, '全部类别')
  assert.deepEqual(GEAR_STATUS_FILTER_OPTIONS.map((item) => item.value), ['active', 'retired', 'all'])
  assert.deepEqual(GEAR_STATUS_FILTER_OPTIONS.map((item) => item.label), ['在用', '退役', '全部'])
  assert.deepEqual(GEAR_FORM_FIELD_ORDER, [
    'name', 'brand', 'model', 'category', 'purchaseDate', 'priceCny',
    'lifespanKm', 'lifespanElevationM', 'status', 'notes',
  ])
})

test('列表筛选沿用 shared filterGear：默认只看在用，全部时退役进折叠区', () => {
  const items = [GEAR_ACTIVE, GEAR_NEAR, GEAR_RETIRED]
  const active = filterGear(items, { category: 'all', status: 'active' })
  assert.deepEqual(active.primary.map((item) => item.id), [1, 2])
  assert.deepEqual(active.retired, [])

  const all = filterGear(items, { category: 'all', status: 'all' })
  assert.deepEqual(all.primary.map((item) => item.id), [1, 2])
  assert.deepEqual(all.retired.map((item) => item.id), [3])

  const retiredOnly = filterGear(items, { category: 'all', status: 'retired' })
  assert.deepEqual(retiredOnly.primary.map((item) => item.id), [3])
  assert.deepEqual(retiredOnly.retired, [])

  const byCategory = filterGear(items, { category: 'trail_shoe', status: 'all' })
  assert.deepEqual(byCategory.primary.map((item) => item.id), [2])
  assert.deepEqual(byCategory.retired, [])
})

test('顶部概览只统计在用装备：在用数/累计里程/接近/建议更换', () => {
  const summary = summarizeGearList([GEAR_ACTIVE, GEAR_NEAR, GEAR_RETIRED])
  assert.equal(summary.activeCount, 2)
  assert.equal(summary.totalKm, 1080.5)
  assert.equal(summary.dueCount, 1)
  assert.deepEqual(summarizeGearList(null), { activeCount: 0, totalKm: 0, dueCount: 0 })
})

test('卡片展示：名称去重拼接、标签、里程/次数格式化', () => {
  const meta = gearCardMeta(GEAR_ACTIVE)
  assert.equal(meta.name, 'Nike Vaporfly 3')
  assert.equal(meta.categoryLabel, '跑鞋')
  assert.equal(meta.categoryTone, 'b')
  assert.equal(meta.statusLabel, '在用')
  assert.equal(meta.statusTone, 'g')
  assert.equal(meta.usageKmText, '320.50 km')
  assert.equal(meta.useCountText, '42 次')
  assert.equal(gearDisplayName({ name: '', brand: '', model: '' }), '未命名装备')
  assert.equal(formatUsageKm(320.5), '320.50 km')
  assert.equal(formatGearKm(800), '800.0')
})

test('寿命进度：有阈值渲染 0-100 进度，无阈值显示「未设置寿命阈值」', () => {
  assert.equal(clampProgressPercent(120), 100)
  assert.equal(clampProgressPercent(-3), 0)
  assert.equal(clampProgressPercent('x'), 0)
  assert.equal(clampProgressPercent(40.12), 40.1)

  const ok = gearProgressView(GEAR_ACTIVE)
  assert.equal(ok.hasPercent, true)
  assert.equal(ok.percentText, '40.1%')
  assert.equal(ok.barWidth, 40.1)
  assert.equal(ok.wearLabel, wearStateLabel('ok'))
  assert.equal(ok.remainingText, '剩余 ≈ 479.50 km')
  assert.equal(ok.ariaValueText, '40.1%（状态正常）')

  const near = gearProgressView(GEAR_NEAR)
  assert.equal(near.wearTone, 'a')
  assert.equal(near.barWidth, 95)
  assert.equal(near.remainingText, '剩余 ≈ 40.0 km')

  const unknown = gearProgressView(GEAR_RETIRED)
  assert.equal(unknown.hasPercent, false)
  assert.equal(unknown.percentText, '')
  assert.equal(unknown.barWidth, 0)
  assert.equal(unknown.wearLabel, '未设阈值')
  assert.equal(unknown.remainingText, '')
  assert.equal(unknown.ariaValueText, '未设置寿命阈值')
  assert.equal(formatGearPercent(null), '')

  // 超 100% 的进度条按 100 截断，但文案保留真实百分比
  const over = gearProgressView({ lifespanPercent: 120.4, wearState: 'replace', remainingKm: -20 })
  assert.equal(over.barWidth, 100)
  assert.equal(over.percentText, '120.4%')
  assert.equal(over.wearTone, 'r')
  assert.equal(over.remainingText, '剩余 ≈ 0.0 km')
  assert.equal(gearDetailWearNote({ lifespanPercent: 120.4, wearState: 'replace', remainingKm: -20 }), '当前磨损状态：建议更换，剩余 ≈ 0.0 km')
  assert.equal(gearDetailWearNote(GEAR_RETIRED), '设置寿命里程或寿命爬升后，将显示寿命进度与更换提示。')
})

test('详情统计/元信息格式化：价格、爬升、阈值与剩余寿命', () => {
  assert.equal(formatPriceCny(1299), '¥1299.00')
  assert.equal(formatPriceCny(null), '')
  assert.equal(formatPriceCny('abc'), '')
  assert.equal(formatElevationM(1200.4), '1200 m')
  assert.equal(formatElevationM(null), '0 m')
  assert.equal(lifespanKmText(800), '800.0 km')
  assert.equal(lifespanKmText(null), '')
  assert.equal(lifespanElevationText(20000), '20000 m')
  assert.equal(lifespanElevationText(''), '')

  const stats = gearDetailStats(GEAR_ACTIVE)
  assert.deepEqual(stats.map((item) => item.key), ['usageKm', 'usageElevationM', 'useCount', 'remainingKm'])
  assert.equal(stats[0].value, '320.50 km')
  assert.equal(stats[1].value, '1200 m')
  assert.equal(stats[2].value, '42 次')
  assert.equal(stats[3].value, '≈ 479.50 km')
  assert.equal(gearDetailStats(GEAR_RETIRED)[3].value, '未设置寿命里程')
})

test('退役/恢复与删除文案：删除提示含「训练与成绩记录会保留，只解除装备关联」', () => {
  assert.deepEqual(nextStatusAction(GEAR_ACTIVE), {
    next: 'retired', label: '设为退役', doneNotice: '装备已退役。',
  })
  assert.deepEqual(nextStatusAction(GEAR_RETIRED), {
    next: 'active', label: '恢复为在用', doneNotice: '装备已恢复为在用。',
  })
  assert.equal(DELETE_GEAR_CONFIRM_SUFFIX, '训练与成绩记录会保留，只解除装备关联；装备信息与照片删除后不可恢复。')
  assert.equal(
    deleteGearConfirmText(GEAR_ACTIVE),
    '确定删除「Nike Vaporfly 3」吗？训练与成绩记录会保留，只解除装备关联；装备信息与照片删除后不可恢复。',
  )
})

test('关联明细视图：训练/成绩字段与 counted=false 标记（以 backend gearUsageItem 为准）', () => {
  const training = usageItemView({
    kind: 'training', id: 11, date: '2026-12-20', type: 'run', distanceKm: '10.20',
    durationMin: 52, elevationGainM: '120', rpe: 5, notes: '节奏跑', counted: true,
  })
  assert.equal(training.key, 'training-11')
  assert.equal(training.kindLabel, '训练')
  assert.equal(training.pillLabel, '跑')
  assert.equal(training.date, '2026-12-20')
  assert.equal(training.details, '10.20 km · 52 min · +120 m')
  assert.equal(training.notes, '节奏跑')
  assert.equal(training.counted, true)

  const strength = usageItemView({
    kind: 'training', id: 12, date: '2026-12-21', type: 'strength',
    distanceKm: null, durationMin: null, elevationGainM: null, notes: '', counted: false,
  })
  assert.equal(strength.details, '无距离/时长数据')
  assert.equal(strength.counted, false)

  const result = usageItemView({
    kind: 'result', id: 21, date: '2026-11-08', raceId: 'r1', raceName: '莫干山 100',
    raceType: 'trail', groupName: '100km', netTime: '12:30:00', finishTime: '12:35:00',
    netDistanceKm: '98.50', elevationGainM: '5200', status: 'finished', counted: true,
  })
  assert.equal(result.key, 'result-21')
  assert.equal(result.kindLabel, '成绩')
  assert.equal(result.title, '莫干山 100')
  assert.equal(result.statusLabel, '完赛')
  assert.equal(result.details, '100km · 净成绩 12:30:00 · 98.50 km · +5200 m')
  assert.equal(result.counted, true)

  const dnf = usageItemView({
    kind: 'result', id: 22, date: null, raceName: '', finishTime: '05:00:00',
    status: 'dnf', counted: false,
  })
  assert.equal(dnf.title, '未命名赛事')
  assert.equal(dnf.date, '日期未知')
  assert.equal(dnf.statusLabel, 'DNF 未完赛')
  assert.equal(dnf.details, '成绩 05:00:00')
  assert.equal(dnf.counted, false)

  // 排序沿用 shared sortUsageItems（日期倒序、同日按 id 倒序）
  const sorted = sortUsageItems([
    { kind: 'training', id: 1, date: '2026-12-01' },
    { kind: 'result', id: 9, date: '2026-12-01' },
    { kind: 'result', id: 2, date: '2026-11-01' },
  ])
  assert.deepEqual(sorted.map((item) => `${item.kind}-${item.id}`), ['result-9', 'training-1', 'result-2'])
})

test('路由参数与详情错误分类：非数字 ID / 404 / 422 提示装备不存在或不可用', () => {
  assert.equal(parseGearIdParam('12'), '12')
  assert.equal(parseGearIdParam(12), '12')
  assert.equal(parseGearIdParam('0'), '')
  assert.equal(parseGearIdParam('-1'), '')
  assert.equal(parseGearIdParam('abc'), '')
  assert.equal(parseGearIdParam(''), '')
  assert.equal(parseGearIdParam(null), '')

  const unavailable = gearDetailErrorInfo(Object.assign(Error('装备不存在或不可用。'), { status: 422 }))
  assert.deepEqual(unavailable, { notFound: true, message: '装备不存在或不可用。' })
  const notFound = gearDetailErrorInfo(Object.assign(Error(''), { status: 404 }))
  assert.deepEqual(notFound, { notFound: true, message: '装备不存在或不可用。' })
  const network = gearDetailErrorInfo(Error(''))
  assert.deepEqual(network, { notFound: false, message: '装备详情加载失败，请稍后重试。' })
  const server = gearDetailErrorInfo(Object.assign(Error('服务器错误'), { status: 500 }))
  assert.deepEqual(server, { notFound: false, message: '服务器错误' })
})

test('表单校验/载荷沿用 shared：错误文案与 PC 一致，退役切换用 gearRecordPayload', () => {
  const empty = emptyGearForm()
  const errors = validateGearForm(empty)
  assert.equal(errors.name, '请填写装备名称。')
  assert.equal(errors.category, '装备类别无效。')
  assert.equal(errors.priceCny, undefined)

  const bad = validateGearForm({
    ...empty, name: 'x'.repeat(GEAR_LIMITS.name + 1), category: 'bad',
    purchaseDate: '2026-02-30', priceCny: '1.234', lifespanKm: '0',
    lifespanElevationM: '1.5', status: 'gone',
  })
  assert.match(bad.name, /不能超过 80 个字符/)
  assert.equal(bad.category, '装备类别无效。')
  assert.equal(bad.purchaseDate, '购入日期格式应为 YYYY-MM-DD 且为合法日期。')
  assert.equal(bad.priceCny, '价格应为非负数字（最多两位小数）。')
  assert.equal(bad.lifespanKm, '寿命里程应为大于 0 的数字（最多两位小数）。')
  assert.equal(bad.lifespanElevationM, '寿命爬升应为大于 0 的整数。')
  assert.equal(bad.status, '装备状态无效。')

  assert.deepEqual(validateGearForm(gearFormFromRecord(GEAR_ACTIVE)), {})
  assert.deepEqual(gearPayload({
    name: ' Nike Vaporfly ', brand: 'Nike', model: '', category: 'running_shoe',
    purchaseDate: '', priceCny: '1299', lifespanKm: '', lifespanElevationM: '',
    status: 'active', notes: ' 备注 ',
  }), {
    name: 'Nike Vaporfly',
    brand: 'Nike',
    model: '',
    category: 'running_shoe',
    purchaseDate: null,
    priceCny: 1299,
    lifespanKm: null,
    lifespanElevationM: null,
    status: 'active',
    notes: '备注',
  })
  // 退役/恢复：以现有记录为底叠加状态覆盖，保留其他字段
  const retiredPayload = gearRecordPayload(GEAR_ACTIVE, { status: 'retired' })
  assert.equal(retiredPayload.status, 'retired')
  assert.equal(retiredPayload.name, 'Vaporfly 3')
  assert.equal(retiredPayload.priceCny, 1299)
  assert.equal(retiredPayload.lifespanKm, 800)
})

test('接口层只封装 /api/v1/gear 路由（request 前缀 /api/v1/）', () => {
  const api = readSource('gearApi.js')
  assert.match(api, /request\('gear'\)/)
  assert.match(api, /request\('gear', \{ method: 'POST', data: payload \}\)/)
  assert.match(api, /request\(`gear\/\$\{encodeURIComponent\(id\)\}`, \{ method: 'PUT', data: payload \}\)/)
  assert.match(api, /request\(`gear\/\$\{encodeURIComponent\(id\)\}`, \{ method: 'DELETE' \}\)/)
  assert.match(api, /request\(`gear\/\$\{encodeURIComponent\(id\)\}\/usage`\)/)
  assert.match(api, /import \{ request \} from '\.\/api\.jsx'/)
})

test('列表页契约：筛选、退役折叠、进度条、空/加载/错误态与登录守卫', () => {
  const page = readSource('pages/MobileGear.jsx')
  assert.ok(page.includes("import '../mobile-gear.css'"))
  assert.ok(page.includes("from '../../../shared/gear.js'"))
  assert.ok(page.includes('filterGear('))
  assert.ok(page.includes('gearItemsFrom('))
  assert.ok(page.includes('formatUsageKm('))
  assert.match(page, /aria-label="装备管理"/)
  assert.match(page, /<Navigate to="\/login" replace \/>/)
  assert.match(page, /session\.loading/)
  assert.match(page, /role="status"/)
  assert.match(page, /role="alert"/)
  assert.match(page, /aria-label="装备类别筛选"/)
  assert.match(page, /aria-label="装备状态筛选"/)
  assert.match(page, /aria-expanded=\{retiredOpen\}/)
  assert.match(page, /aria-controls="mobile-gear-retired-list"/)
  assert.ok(page.includes('退役装备（'))
  assert.ok(page.includes('新建装备'))
  assert.ok(page.includes('还没有装备，先把常用的跑鞋、背包或头灯加进来吧。'))
  assert.ok(page.includes('没有符合当前筛选条件的装备。'))
  assert.ok(page.includes('清除筛选'))
  assert.ok(page.includes('正在加载装备…'))
  assert.ok(page.includes('装备已保存。'))
  assert.ok(page.includes('装备已保存，但列表刷新失败，请稍后重新加载。'))
  assert.ok(page.includes('关闭后本次填写的内容不会保存。'))
  assert.ok(page.includes('放弃改动'))
  assert.ok(page.includes('继续编辑'))
  assert.match(page, /navigate\(`\/gear\/\$\{encodeURIComponent\(String\(gear\.id\)\)\}`\)/)
  assert.match(page, /<MobileGearCard/)
  assert.match(page, /<MobileGearForm/)
  assert.match(page, /<MobileConfirmDialog[\s\S]*?title="放弃未保存的改动？"/)
  assert.doesNotMatch(page, /MobileBottomBar/)

  const card = readSource('components/mobile-gear-card.jsx')
  assert.ok(card.includes('gearCardMeta'))
  assert.ok(card.includes('MobileGearProgress'))
  assert.ok(card.includes('累计里程'))
  assert.ok(card.includes('使用次数'))
  assert.match(card, /aria-label=\{`查看装备详情：\$\{meta\.name\}`\}/)

  const progress = readSource('components/mobile-gear-progress.jsx')
  assert.match(progress, /role="progressbar"/)
  assert.match(progress, /aria-valuemin=\{0\}/)
  assert.match(progress, /aria-valuemax=\{100\}/)
  assert.match(progress, /aria-valuenow=\{view\.barWidth\}/)
  assert.match(progress, /aria-valuetext=\{view\.ariaValueText\}/)
  assert.ok(progress.includes('未设置寿命阈值'))
  assert.ok(progress.includes('gearDetailWearNote'))
})

test('详情页契约：累计统计、关联明细 counted=false、编辑/退役/删除确认与 404/422 态', () => {
  const page = readSource('pages/MobileGearDetail.jsx')
  assert.ok(page.includes("import '../mobile-gear.css'"))
  assert.ok(page.includes('sortUsageItems('))
  assert.ok(page.includes('gearRecordPayload('))
  assert.ok(page.includes('gearDetailErrorInfo('))
  assert.ok(page.includes('gearDetailStats('))
  assert.ok(page.includes('usageItemView('))
  assert.ok(page.includes('nextStatusAction('))
  assert.ok(page.includes('deleteGearConfirmText('))
  assert.match(page, /aria-label="装备详情"/)
  assert.match(page, /<Navigate to="\/login" replace \/>/)
  assert.match(page, /session\.loading/)
  assert.match(page, /role="status"/)
  assert.match(page, /role="alert"/)
  assert.match(page, /role="list"/)
  assert.ok(page.includes('不计入累计'))
  assert.ok(page.includes('关联训练与成绩'))
  assert.ok(page.includes('暂无关联的训练或成绩记录。'))
  assert.ok(page.includes('累计统计'))
  assert.ok(page.includes('装备不存在或不可用'))
  assert.ok(page.includes('装备详情加载失败'))
  assert.ok(page.includes('返回装备列表'))
  assert.ok(page.includes('正在加载装备详情…'))
  assert.ok(page.includes('编辑'))
  assert.ok(page.includes('删除装备'))
  assert.ok(page.includes('装备已保存。'))
  assert.ok(page.includes('装备已保存，但详情刷新失败，请稍后重新加载。'))
  assert.match(page, /<MobileGearProgress gear=\{gear\} variant="detail" \/>/)
  assert.match(page, /<MobileGearForm[\s\S]*?record=\{gear\}/)
  assert.match(page, /<MobileConfirmDialog[\s\S]*?title="删除装备"[\s\S]*?description=\{deleteGearConfirmText\(gear\)\}/)
  assert.match(page, /navigate\('\/gear', \{ replace: true \}\)/)
  assert.ok(page.includes('重试删除'))
  assert.doesNotMatch(page, /MobileBottomBar/)

  const view = readSource('gearView.js')
  assert.ok(view.includes("from '../../shared/gear.js'"))
  assert.ok(view.includes("from '../../shared/trainings.js'"))
  assert.ok(view.includes("from '../../shared/resultPresentation.js'"))
  assert.ok(view.includes(DELETE_GEAR_CONFIRM_SUFFIX))
})

test('表单抽屉契约：校验/载荷/shared 复用、退役切换、未保存确认与无障碍', () => {
  const form = readSource('components/mobile-gear-form.jsx')
  for (const name of [
    'validateGearForm', 'gearPayload', 'gearFormFromRecord', 'emptyGearForm',
    'GEAR_CATEGORIES', 'GEAR_LIMITS', 'gearStatusMeta', 'GEAR_FORM_FIELD_ORDER',
  ]) {
    assert.ok(form.includes(name), `表单缺少 ${name}`)
  }
  assert.match(form, /role="dialog"/)
  assert.match(form, /aria-modal="true"/)
  assert.match(form, /aria-invalid=\{invalid\('name'\)\}/)
  assert.match(form, /role="alert"/)
  assert.match(form, /event\.key === 'Escape'/)
  assert.match(form, /event\.key !== 'Tab'/)
  assert.ok(form.includes('名称 *'))
  assert.ok(form.includes('品牌'))
  assert.ok(form.includes('型号'))
  assert.ok(form.includes('类别 *'))
  assert.ok(form.includes('购入日期'))
  assert.ok(form.includes('价格（¥）'))
  assert.ok(form.includes('寿命里程 (km)'))
  assert.ok(form.includes('寿命爬升 (m)'))
  assert.ok(form.includes('备注'))
  assert.ok(form.includes('状态'))
  assert.ok(form.includes("record ? '编辑装备' : '新建装备'"))
  assert.ok(form.includes('恢复为在用'))
  assert.equal(form.includes('退役该装备'), false)
  assert.ok(form.includes('设为退役'))
  assert.ok(form.includes("saving ? '保存中…' : '保存装备'"))
  assert.match(form, /const dirty = JSON\.stringify\(form\) !== initial/)
  assert.match(form, /onRequestDiscardRef\.current\?\.\(\)/)
  assert.match(form, /keyboardDisabledRef\.current/)
  assert.match(form, /onSave\?\.\(gearPayload\(form\)\)/)
  assert.match(form, /maxLength=\{GEAR_LIMITS\.notes\}/)
  assert.match(form, /maxLength=\{GEAR_LIMITS\.name\}/)
})

test('样式契约：触控目标 ≥44px、focus-visible，不出现管理后台/对比/.ics/主题切换入口', () => {
  const css = readSource('mobile-gear.css')
  assert.ok(css.includes('min-height: 44px'))
  assert.ok(css.includes('min-height: 48px'))
  assert.ok(css.includes(':focus-visible'))
  assert.ok(css.includes('outline: 2px solid var(--focus-color)'))
  const sources = [
    'pages/MobileGear.jsx',
    'pages/MobileGearDetail.jsx',
    'gearView.js',
    'gearApi.js',
    'components/mobile-gear-card.jsx',
    'components/mobile-gear-progress.jsx',
    'components/mobile-gear-form.jsx',
    'components/mobile-gear-icons.jsx',
    'mobile-gear.css',
  ].map(readSource).join('\n')
  for (const forbidden of ['开始对比', '.ics', '#results', '/admin', '主题切换', 'setTheme', '加入日历', '多赛事对比']) {
    assert.equal(sources.includes(forbidden), false, `装备页不应出现「${forbidden}」`)
  }
})
