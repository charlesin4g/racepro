// 移动端训练管理（/training）：纯逻辑（查询串、筛选/周下钻、趋势文案、本地同步）与页面源码契约。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  TRAINING_RANGES,
  TRAINING_TYPE_FILTER_OPTIONS,
  TRAINING_VIEWS,
  applySavedTraining,
  buildTrainingQuery,
  filterTrainingsByType,
  initialTrainingForm,
  itemsForWeek,
  parseTrainingQuery,
  removeSavedTraining,
  summarizeTrend,
  trainingChipDetail,
  trainingListDetails,
  visibleTrainings,
} from '../src/trainingView.js'
import {
  TRAINING_TYPES,
  formatDistance,
  trainingPayload,
  validateTrainingForm,
} from '../../shared/trainings.js'
import { gearSelectOptions } from '../../shared/gear.js'
import { TREND_WEEKS, buildWeeklySeries, summarizeLoad } from '../../shared/trainingStats.js'

const readSource = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

// 2026-12-30（周三），所在自然周 2026-12-28（周一）~ 2027-01-03（周日）。
const NOW = new Date(2026, 11, 30, 12, 0, 0)

const ITEMS = [
  {
    id: 1, date: '2026-12-28', type: 'run', distanceKm: '10.20', durationMin: 52,
    elevationGainM: '120', rpe: 5, notes: '节奏跑', gearId: '2', gearName: 'Vaporfly 3',
  },
  {
    id: 2, date: '2026-12-30', type: 'trail', distanceKm: 12, durationMin: 95,
    elevationGainM: 400, rpe: 7, notes: '', gearId: null, gearName: null,
  },
  {
    id: 3, date: '2026-12-05', type: 'strength', distanceKm: null, durationMin: 40,
    elevationGainM: null, rpe: 6, notes: '', gearId: null, gearName: null,
  },
  {
    id: 4, date: '2026-11-20', type: 'rest', distanceKm: null, durationMin: null,
    elevationGainM: null, rpe: null, notes: '', gearId: null, gearName: null,
  },
]

const row = (distanceKm) => ({ distanceKm, hasData: distanceKm > 0 })
const seriesOf = (...values) => values.map(row)

test('查询参数：默认日历/全部/全部类型，非法值与无效周被忽略', () => {
  assert.deepEqual(parseTrainingQuery(''), { view: 'calendar', range: 'all', type: 'all', week: '' })
  assert.deepEqual(parseTrainingQuery(new URLSearchParams()), { view: 'calendar', range: 'all', type: 'all', week: '' })
  assert.deepEqual(parseTrainingQuery('?view=summary&range=month&type=trail&week=2026-12-28'), {
    view: 'summary', range: 'month', type: 'trail', week: '2026-12-28',
  })
  // 不是自然周周一的 week 视为无效
  assert.equal(parseTrainingQuery('?week=2026-12-29').week, '')
  assert.equal(parseTrainingQuery('?week=not-a-date').week, '')
  assert.deepEqual(parseTrainingQuery('?view=bogus&range=bogus&type=bogus'), {
    view: 'calendar', range: 'all', type: 'all', week: '',
  })
  // URLSearchParams 实例可直接传入
  assert.equal(parseTrainingQuery(new URLSearchParams('view=list&type=run')).type, 'run')
})

test('buildTrainingQuery：默认值不写入查询串，合法 week 保留', () => {
  assert.equal(buildTrainingQuery({}), '')
  assert.equal(buildTrainingQuery({ view: 'calendar', range: 'all', type: 'all', week: '' }), '')
  assert.equal(buildTrainingQuery({ view: 'list', range: 'week', type: 'trail' }), 'view=list&range=week&type=trail')
  assert.equal(buildTrainingQuery({ view: 'list', week: '2026-12-28' }), 'view=list&week=2026-12-28')
  assert.equal(buildTrainingQuery({ week: '2026-12-29' }), '')
  // 往返一致
  const query = buildTrainingQuery({ view: 'list', range: 'month', type: 'strength', week: '2026-12-28' })
  assert.deepEqual(parseTrainingQuery(`?${query}`), {
    view: 'list', range: 'month', type: 'strength', week: '2026-12-28',
  })
})

test('视图/范围/类型筛选选项与 shared 的 TRAINING_TYPES 四枚举一致', () => {
  assert.deepEqual(TRAINING_VIEWS.map((item) => item.key), ['calendar', 'list', 'summary'])
  assert.deepEqual(TRAINING_RANGES.map((item) => item.key), ['week', 'month', 'all'])
  assert.deepEqual(
    TRAINING_TYPE_FILTER_OPTIONS.map((item) => item.value),
    ['all', ...TRAINING_TYPES.map((item) => item.value)],
  )
  assert.deepEqual(TRAINING_TYPES.map((item) => item.value), ['run', 'trail', 'strength', 'rest'])
  assert.deepEqual(TRAINING_TYPE_FILTER_OPTIONS.map((item) => item.label), ['全部类型', '跑', '越野', '力量', '休息'])
})

test('日期范围（本周/本月/全部）与类型筛选沿用 shared filterTrainings 口径', () => {
  assert.deepEqual(
    visibleTrainings(ITEMS, { view: 'calendar', range: 'week', type: 'all', now: NOW }).map((item) => item.id),
    [1, 2],
  )
  assert.deepEqual(
    visibleTrainings(ITEMS, { view: 'list', range: 'month', type: 'all', now: NOW }).map((item) => item.id),
    [1, 2, 3],
  )
  assert.deepEqual(
    visibleTrainings(ITEMS, { view: 'list', range: 'all', type: 'all', now: NOW }).map((item) => item.id),
    [1, 2, 3, 4],
  )
  assert.deepEqual(
    visibleTrainings(ITEMS, { view: 'list', range: 'all', type: 'trail', now: NOW }).map((item) => item.id),
    [2],
  )
  assert.deepEqual(filterTrainingsByType(ITEMS, 'strength').map((item) => item.id), [3])
})

test('周下钻：列表带 week 时只保留该自然周记录并按日期/ID 倒序', () => {
  assert.deepEqual(
    itemsForWeek(ITEMS, '2026-12-28').map((item) => item.id),
    [2, 1],
  )
  assert.deepEqual(
    itemsForWeek(ITEMS, '2026-12-28', 'run').map((item) => item.id),
    [1],
  )
  assert.deepEqual(
    itemsForWeek(
      [
        { id: 5, date: '2026-12-29', type: 'run' },
        { id: 9, date: '2026-12-29', type: 'run' },
        { id: 6, date: '2026-12-28', type: 'run' },
      ],
      '2026-12-28',
    ).map((item) => item.id),
    [9, 5, 6],
  )
  // 周下钻忽略日期范围（即使当前 range=week），只看 week + type
  assert.deepEqual(
    visibleTrainings(ITEMS, { view: 'list', range: 'week', type: 'all', week: '2026-11-16', now: NOW }).map((item) => item.id),
    [4],
  )
  // 非周一/非法 week 回退到普通范围筛选
  assert.deepEqual(
    visibleTrainings(ITEMS, { view: 'list', range: 'all', type: 'all', week: '2026-12-29', now: NOW }).map((item) => item.id),
    [1, 2, 3, 4],
  )
  assert.deepEqual(itemsForWeek(ITEMS, 'bad'), [])
})

test('周汇总只受类型筛选影响，不受日期范围影响', () => {
  assert.equal(filterTrainingsByType(ITEMS, 'all').length, 4)
  assert.deepEqual(filterTrainingsByType(ITEMS, 'run').map((item) => item.id), [1])
  assert.deepEqual(filterTrainingsByType(null, 'run'), [])
})

test('日历/列表摘要格式与 PC 口径一致', () => {
  assert.equal(trainingChipDetail(ITEMS[0]), '10.20k · RPE 5')
  assert.equal(trainingChipDetail(ITEMS[3]), '')
  assert.equal(trainingChipDetail({ distanceKm: 5 }), '5.00k')
  assert.equal(
    trainingListDetails(ITEMS[0]),
    '10.20 km · 52 min · +120 m · RPE 5',
  )
  assert.equal(trainingListDetails(ITEMS[1]), '12.00 km · 1 小时 35 min · +400 m · RPE 7')
  assert.equal(trainingListDetails(ITEMS[3]), '')
  assert.equal(trainingListDetails({ durationMin: 120, rpe: 8 }), '2 小时 · RPE 8')
})

test('summarizeTrend：近 4 周周均对比前 4 周，覆盖上升/下降/持平/此前无跑量/无数据', () => {
  const empty = summarizeTrend(seriesOf(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0))
  assert.equal(empty.hasData, false)
  assert.equal(empty.text, '暂无足够数据生成周跑量趋势。')

  const rising = summarizeTrend(seriesOf(0, 0, 0, 0, 10, 10, 10, 10, 12, 12, 12, 12))
  assert.equal(rising.hasData, true)
  assert.equal(rising.recentAvg, 12)
  assert.equal(rising.previousAvg, 10)
  assert.equal(rising.deltaPercent, 20)
  assert.equal(rising.label, '上升')
  assert.equal(rising.changeText, '+20%')
  assert.equal(rising.text, '近 4 周周均 12.00 km，较前 4 周 +20%（上升）')

  const falling = summarizeTrend(seriesOf(0, 0, 0, 0, 10, 10, 10, 10, 8, 8, 8, 8))
  assert.equal(falling.label, '下降')
  assert.equal(falling.changeText, '-20%')

  const flat = summarizeTrend(seriesOf(0, 0, 0, 0, 10, 10, 10, 10, 10, 10, 10, 10.4))
  assert.equal(flat.label, '持平')
  assert.equal(flat.text, '近 4 周周均 10.10 km，较前 4 周 +1%（持平）')

  const fromZero = summarizeTrend(seriesOf(0, 0, 0, 0, 0, 0, 0, 0, 5, 0, 0, 0))
  assert.equal(fromZero.label, '上升')
  assert.equal(fromZero.changeText, '此前 4 周无跑量')
  assert.equal(fromZero.text, '近 4 周周均 1.25 km，此前 4 周无跑量（上升）')

  const allZero = summarizeTrend(seriesOf(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1))
  assert.equal(allZero.label, '上升')

  // 少于 8 周时没有可比的前 4 周
  const short = summarizeTrend(seriesOf(10, 10, 10, 10))
  assert.equal(short.label, '数据不足')
  assert.equal(short.previousAvg, null)
})

test('趋势/负荷与 shared/trainingStats 接入口径一致（周跑量只计跑/越野）', () => {
  const items = [
    { id: 1, date: '2026-12-29', type: 'run', distanceKm: 10, durationMin: 50, rpe: 5 },
    { id: 2, date: '2026-12-30', type: 'rest', distanceKm: null, durationMin: 40, rpe: 3 },
  ]
  const series = buildWeeklySeries(items, { now: NOW, weeks: TREND_WEEKS })
  assert.equal(series.length, 12)
  assert.equal(series[series.length - 1].distanceKm, 10)
  assert.equal(formatDistance(series[series.length - 1].distanceKm), '10.00 km')
  const load = summarizeLoad(items, { now: NOW, basis: 'distance' })
  assert.equal(load.current, 50)
  assert.equal(load.weeks.length, 4)
  assert.equal(load.hasData, true)
})

test('保存/删除后的本地同步（写入已成功即生效，避免刷新失败误报）', () => {
  const list = [{ id: 1, date: '2026-12-28', type: 'run' }, { id: 2, date: '2026-12-30', type: 'trail' }]
  const created = { id: 3, date: '2026-12-31', type: 'strength' }
  assert.deepEqual(applySavedTraining(list, created, null).map((item) => item.id), [1, 2, 3])
  // 同 id 不重复追加
  assert.equal(applySavedTraining(list, { id: 2, date: '2026-12-30', type: 'trail' }, null).length, 2)
  // 编辑：合并返回字段，原有 gearName 等保留
  const edited = applySavedTraining(
    [{ ...ITEMS[0] }],
    { id: 1, date: '2026-12-28', type: 'run', distanceKm: 15, gearName: 'New Shoe' },
    1,
  )
  assert.equal(edited[0].distanceKm, 15)
  assert.equal(edited[0].notes, '节奏跑')
  assert.equal(edited[0].gearName, 'New Shoe')
  // 返回异常时不破坏原列表
  assert.equal(applySavedTraining(list, null, null).length, 2)
  assert.equal(applySavedTraining(list, { date: '2026-12-31' }, null).length, 2)
  assert.deepEqual(removeSavedTraining(list, 1).map((item) => item.id), [2])
  assert.deepEqual(removeSavedTraining(null, 1), [])
})

test('表单初始值：编辑回填记录，新建按预填日期或今天', () => {
  assert.deepEqual(initialTrainingForm({ record: ITEMS[0], today: '2026-12-30' }), {
    date: '2026-12-28',
    type: 'run',
    distanceKm: '10.20',
    durationMin: 52,
    elevationGainM: '120',
    rpe: 5,
    gearId: '2',
    notes: '节奏跑',
  })
  assert.equal(initialTrainingForm({ initialDate: '2026-12-01', today: '2026-12-30' }).date, '2026-12-01')
  const todayForm = initialTrainingForm({ today: '2026-12-30' })
  assert.equal(todayForm.date, '2026-12-30')
  assert.equal(todayForm.type, 'run')
  assert.equal(todayForm.gearId, '')
})

test('表单校验与载荷走 shared：未来日期/RPE 越界/备注超长文案与 PC 一致', () => {
  const future = validateTrainingForm({ ...initialTrainingForm({ today: '2026-12-30' }), date: '2026-12-31' }, { now: NOW })
  assert.equal(future.date, '训练日期不能是未来日期。')
  const invalid = validateTrainingForm({
    date: '2026-12-30', type: 'run', distanceKm: '1.234', durationMin: '-1',
    elevationGainM: '1.5', rpe: '11', gearId: '', notes: 'x'.repeat(1001),
  }, { now: NOW })
  assert.match(invalid.distanceKm, /最多两位小数/)
  assert.equal(invalid.durationMin, '时长应为 0 至 10000 之间的整数。')
  assert.equal(invalid.elevationGainM, '爬升应为 0 至 50000 之间的整数。')
  assert.equal(invalid.rpe, 'RPE 应为 1 至 10 的整数。')
  assert.equal(invalid.notes, '备注不能超过 1000 个字符。')
  assert.deepEqual(
    trainingPayload({
      date: '2026-12-30', type: 'trail', distanceKm: '10.20', durationMin: '52',
      elevationGainM: '120', rpe: '5', gearId: '', notes: ' 节奏跑 ',
    }),
    {
      date: '2026-12-30', type: 'trail', distanceKm: '10.20', durationMin: 52,
      elevationGainM: 120, rpe: 5, gearId: null, notes: '节奏跑',
    },
  )
})

test('装备下拉：只列 active、可清空、编辑回填、已退役关联兜底（shared/gear）', () => {
  const gearItems = [
    { id: 1, name: 'Vaporfly 3', status: 'active' },
    { id: 2, name: 'Old Shoe', status: 'retired' },
    { id: 3, name: 'Speedgoat', status: 'active' },
  ]
  const plain = gearSelectOptions(gearItems, { currentGearId: '' })
  assert.deepEqual(plain.map((option) => option.value), ['', '1', '3'])
  assert.equal(plain[0].label, '不关联装备')
  const retired = gearSelectOptions(gearItems, { currentGearId: '2', currentGearName: 'Old Shoe' })
  assert.deepEqual(retired.map((option) => option.value), ['', '1', '3', '2'])
  assert.equal(retired[3].label, 'Old Shoe（已退役）')
  assert.equal(retired[3].disabled, true)
  const loading = gearSelectOptions(gearItems, { currentGearId: '2', currentGearName: 'Old Shoe', loading: true })
  assert.deepEqual(loading, [{ value: '2', label: 'Old Shoe', disabled: true }])
})

test('页面源码契约：路由、训练 tab、shared 复用与三视图组件', () => {
  const app = readSource('App.jsx')
  assert.match(app, /import MobileTraining from '\.\/pages\/MobileTraining'/)
  assert.match(app, /<Route path="\/training" element=\{<MobileTraining \/>\} \/>/)
  assert.doesNotMatch(app, /MobileTrainingPlaceholder/)

  const page = readSource('pages/MobileTraining.jsx')
  for (const shared of [
    "../../../shared/trainings.js",
    "../../../shared/trainingCalendar.js",
    "../../../shared/gear.js",
  ]) {
    assert.ok(page.includes(shared), `MobileTraining 应复用 ${shared}`)
  }
  assert.match(page, /<MobileBottomBar[\s\S]*?value="training"/)
  assert.match(page, /value === 'training'\) return/)
  assert.match(page, /navigate\('\/'\)/)
  assert.match(page, /navigate\('\/\?type=marathon'\)/)
  assert.match(page, /navigate\('\/my-races'\)/)
  assert.match(page, /<Navigate to="\/login" replace \/>/)
  assert.match(page, /session\.loading/)
  assert.match(page, /role="status"/)
  assert.match(page, /role="alert"/)
  assert.match(page, /aria-pressed=/)
  assert.match(page, /<MobileTrainingCalendar/)
  assert.match(page, /<MobileTrainingList/)
  assert.match(page, /<MobileTrainingWeeks/)
  assert.match(page, /<MobileTrainingForm/)
  assert.match(page, /<MobileConfirmDialog[\s\S]*?title="删除训练记录"/)
  assert.match(page, /<MobileConfirmDialog[\s\S]*?title="放弃未保存的改动？"/)
  assert.ok(page.includes('确定删除 ${pendingDelete.date} 的${trainingTypeMeta(pendingDelete.type).sentenceLabel}打卡吗？删除后不可恢复。'))
  assert.ok(page.includes('关闭后本次填写的内容不会保存。'))
  assert.ok(page.includes('放弃改动'))
  assert.ok(page.includes('继续编辑'))
  assert.ok(page.includes('训练已保存。'))
  assert.ok(page.includes('训练已保存，但列表刷新失败，请稍后重新加载。'))
  assert.ok(page.includes('训练已删除。'))
  assert.ok(page.includes('训练已删除，但列表刷新失败，请稍后重新加载。'))
  assert.match(page, /applySavedTraining\(/)
  assert.match(page, /removeSavedTraining\(/)
  assert.match(page, /drillWeek/)
  assert.match(page, /setQuery\(\{ view: 'list', week: weekKey, range: 'all' \}\)/)
  assert.ok(page.includes("import '../mobile-training.css'"))

  const api = readSource('trainingApi.js')
  assert.match(api, /request\('trainings'/)
  assert.match(api, /request\(`trainings\/\$\{encodeURIComponent\(id\)\}`, \{ method: 'PUT'/)
  assert.match(api, /request\(`trainings\/\$\{encodeURIComponent\(id\)\}`, \{ method: 'DELETE'/)
  assert.match(api, /request\('gear'\)/)
  assert.doesNotMatch(api, /status=active/)
})

test('三视图组件契约：月历/列表/周汇总与统计面板复用 shared 纯函数', () => {
  const calendar = readSource('components/mobile-training-calendar.jsx')
  for (const name of ['WEEKDAY_LABELS', 'monthGrid', 'monthItems', 'monthLabel']) {
    assert.ok(calendar.includes(name), `日历缺少 ${name}`)
  }
  assert.ok(calendar.includes('maxTrainingDate'))
  assert.ok(calendar.includes('todayISO'))
  assert.match(calendar, /aria-label="上个月"/)
  assert.match(calendar, /aria-label="下个月"/)
  assert.match(calendar, /回到本月/)
  assert.match(calendar, /disabled=\{isFuture\}/)
  assert.match(calendar, /onAddDate\(date\)/)
  assert.match(calendar, /onEdit\(item\)/)
  assert.match(calendar, /aria-label=\{isFuture \? `\$\{date\} 是未来日期，不能打卡` : `在 \$\{date\} 手动打卡`\}/)

  const list = readSource('components/mobile-training-list.jsx')
  assert.ok(list.includes('groupByDate'))
  assert.ok(list.includes('sortedByDateDesc'))
  assert.ok(list.includes('formatDateLabel'))
  assert.ok(list.includes('trainingTypeMeta'))
  assert.ok(list.includes('trainingListDetails'))
  assert.match(list, /装备：\{gearName\}/)
  assert.match(list, /<IconEdit/)
  assert.match(list, /<IconTrash/)
  assert.match(list, /onEdit\(item\)/)
  assert.match(list, /onDelete\(item\)/)
  assert.ok(list.includes('还没有训练记录，先手动打卡一次吧。'))

  const weeks = readSource('components/mobile-training-weeks.jsx')
  assert.ok(weeks.includes('groupByWeek'))
  assert.ok(weeks.includes('weekLabel'))
  assert.ok(weeks.includes('summarizeTrainings'))
  assert.match(weeks, /<MobileTrainingStats/)
  assert.match(weeks, /onDrillWeek/)

  const stats = readSource('components/mobile-training-stats.jsx')
  for (const name of [
    'LOAD_BASES', 'LOAD_DISCLAIMER', 'TREND_WEEKS', 'buildWeeklySeries',
    'summarizeLoad', 'formatLoad', 'formatRatio', 'maxSeriesValue',
  ]) {
    assert.ok(stats.includes(name), `统计面板缺少 ${name}`)
  }
  assert.ok(stats.includes("import { summarizeTrend } from '../trainingView.js'"))
  assert.match(stats, /role="note">\s*\{LOAD_DISCLAIMER\}/)
  assert.match(stats, /role="note">\s*周汇总/)
  assert.match(stats, /aria-pressed=\{basis === option\.value\}/)
  assert.match(stats, /onClick=\{\(\) => onDrillWeek\?\.\(row\.key\)\}/)
  assert.ok(stats.includes('周跑量趋势与 4 周滚动均值'))
  assert.ok(stats.includes('急性:慢性比（ACR）'))
  assert.ok(stats.includes('查看周跑量数据表'))
  assert.ok(stats.includes('估算值，非医学建议') === false, '免责声明应引用 shared 常量而非硬编码')
})

test('打卡表单契约：校验/载荷/装备下拉/未保存确认钩子与无障碍', () => {
  const form = readSource('components/mobile-training-form.jsx')
  for (const name of [
    'validateTrainingForm', 'trainingPayload', 'maxTrainingDate', 'TRAINING_TYPES',
    'TRAINING_LIMITS', 'gearSelectOptions', 'initialTrainingForm',
  ]) {
    assert.ok(form.includes(name), `表单缺少 ${name}`)
  }
  assert.match(form, /role="dialog"/)
  assert.match(form, /aria-modal="true"/)
  assert.match(form, /aria-invalid=\{invalid\('date'\)\}/)
  assert.match(form, /role="alert"/)
  assert.match(form, /event\.key === 'Escape'/)
  assert.match(form, /event\.key !== 'Tab'/)
  assert.ok(form.includes('日期 *'))
  assert.ok(form.includes('类型 *'))
  assert.ok(form.includes('距离 (km)'))
  assert.ok(form.includes('时长 (min)'))
  assert.ok(form.includes('爬升 (m)'))
  assert.ok(form.includes('RPE (1–10)'))
  assert.ok(form.includes('装备（选填）'))
  assert.ok(form.includes('备注'))
  assert.ok(form.includes('未填写'))
  assert.ok(form.includes("record ? '编辑训练记录' : '手动打卡'"))
  assert.ok(form.includes("saving ? '保存中…' : '保存打卡'"))
  assert.ok(form.includes('装备列表加载失败，不影响保存其他内容，稍后可重试。'))
  assert.match(form, /dirtyRef\.current = dirty/)
  assert.match(form, /onRequestDiscardRef\.current\?\.\(\)/)
  assert.match(form, /keyboardDisabledRef\.current/)
  assert.match(form, /const dirty = JSON\.stringify\(form\) !== initial/)
  assert.match(form, /onSave\?\.\(trainingPayload\(form\)\)/)
  assert.match(form, /max=\{maxTrainingDate\(\)\}/)
  assert.match(form, /maxLength=\{TRAINING_LIMITS\.notes\}/)
})

test('样式契约：触控目标 ≥44px、focus-visible、无移动端主题切换/对比/管理后台入口', () => {
  const css = readSource('mobile-training.css')
  assert.ok(css.includes('min-height: 44px'))
  assert.ok(css.includes('min-height: 48px'))
  assert.ok(css.includes(':focus-visible'))
  assert.ok(css.includes('outline: 2px solid var(--focus-color)'))
  // 不改 mobile.css（训练样式独立成文件）
  const sources = [
    'pages/MobileTraining.jsx',
    'trainingView.js',
    'trainingApi.js',
    'components/mobile-training-calendar.jsx',
    'components/mobile-training-list.jsx',
    'components/mobile-training-weeks.jsx',
    'components/mobile-training-stats.jsx',
    'components/mobile-training-form.jsx',
    'components/mobile-training-icons.jsx',
    'mobile-training.css',
  ].map(readSource).join('\n')
  for (const forbidden of ['开始对比', '.ics', '#results', '/admin', '主题切换', 'setTheme', '加载日历', '订阅']) {
    assert.equal(sources.includes(forbidden), false, `训练页不应出现「${forbidden}」`)
  }
})
