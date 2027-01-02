import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { JSDOM } from 'jsdom'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const bootstrap = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/' })
globalThis.window = bootstrap.window
globalThis.document = bootstrap.window.document
const React = await import('react')
const { act } = React
const { createRoot } = await import('react-dom/client')
const { createPortal } = await import('react-dom')

const diff = await import('../src/data/raceRefreshDiff.js')
const refreshApi = await import('../src/data/raceRefresh.js')
const apiClient = await import('../src/apiClient.js')

const src = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

function compile(path, exportName) {
  const body = src(path)
    .replace(/^\uFEFF/, '')
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"]\s*$/gm, '')
    .replace(/^export\s+default\s+function\s+/gm, 'function ')
    .replace(/^export\s+function\s+/gm, 'function ')
    .replace(/^export\s+const\s+/gm, 'const ')
  return { code: transformSync(body, { loader: 'jsx' }).code, name: exportName }
}

// 编译 RaceRefreshDialog（纯文本差异表 + 焦点管理）
function loadDialog() {
  const { code } = compile('src/components/RaceRefreshDialog.jsx', 'RaceRefreshDialog')
  const Icon = () => null
  const names = [
    'React', 'useEffect', 'useMemo', 'useRef', 'createPortal',
    'IconRefresh', 'IconX', 'IconAlert',
    'buildRaceRefreshDiff', 'kindLabel', 'safeHttpUrl', 'formatFetchedAt',
  ]
  const vals = [
    React, React.useEffect, React.useMemo, React.useRef, createPortal,
    Icon, Icon, Icon,
    diff.buildRaceRefreshDiff, diff.kindLabel, diff.safeHttpUrl, diff.formatFetchedAt,
  ]
  return new Function(...names, `${code}; return RaceRefreshDialog`)(...vals)
}
const RaceRefreshDialog = loadDialog()

// 编译真实 useRaceRefresh（使用真实 apiClient.request，fetch 由每个测试替换）
function loadHook() {
  const body = src('src/hooks/useRaceRefresh.js')
    .replace(/^\uFEFF/, '')
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"]\s*$/gm, '')
    .replace(/^export\s+default\s+function\s+/gm, 'function ')
  const code = transformSync(body, { loader: 'jsx' }).code
  const names = [
    'React', 'useCallback', 'useEffect', 'useRef', 'useState', 'request',
    'createRefreshRequest', 'fetchRefreshRequest', 'applyRefreshRequest', 'dismissRefreshRequest',
    'refreshErrorMessage', 'resolveRaceVersion',
    'REFRESH_POLL_INTERVAL_MS', 'REFRESH_POLL_TIMEOUT_MS', 'REFRESH_MAX_FAILURES',
    'REFRESH_FALLBACK_ERROR', 'REFRESH_TIMEOUT_MESSAGE',
  ]
  const vals = [
    React, React.useCallback, React.useEffect, React.useRef, React.useState, apiClient.request,
    refreshApi.createRefreshRequest, refreshApi.fetchRefreshRequest, refreshApi.applyRefreshRequest, refreshApi.dismissRefreshRequest,
    refreshApi.refreshErrorMessage, refreshApi.resolveRaceVersion,
    refreshApi.REFRESH_POLL_INTERVAL_MS, refreshApi.REFRESH_POLL_TIMEOUT_MS, refreshApi.REFRESH_MAX_FAILURES,
    refreshApi.REFRESH_FALLBACK_ERROR, refreshApi.REFRESH_TIMEOUT_MESSAGE,
  ]
  return new Function(...names, `${code}; return useRaceRefresh`)(...vals)
}
const useRaceRefresh = loadHook()

// 编译真实 RaceDetail（注入真实 hook 与真实对话框，事件流程端到端）
function loadRaceDetail({ session, raceFixture, fetchCalls }) {
  const { code } = compile('src/pages/RaceDetail.jsx', 'RaceDetail')
  const Link = ({ to, children, ...rest }) => React.createElement('a', { href: to, ...rest }, children)
  const Icon = () => null
  const RecommendationRating = ({ value = 0, stamp }) => value
    ? React.createElement('div', { className: 'recommendation-rating', 'aria-label': `推荐星级 ${value} 星${stamp && value === 5 ? '，推荐' : ''}` }, '★'.repeat(value))
    : null
  const useApp = () => ({
    myRaces: [], isMyRace: () => false, toggleMyRace: async () => ({ ok: true }), setMyRaceGroups: async () => ({ ok: true }),
    isLoggedIn: Boolean(session?.username), openLogin: () => {}, session, profile: null,
  })
  const Resource = ({ children }) => children(raceFixture)
  const names = [
    'React', 'useEffect', 'useRef', 'useState', 'Link', 'useParams',
    'IconCalendar', 'IconCheck', 'IconClock', 'IconMountain', 'IconPin', 'IconUsers', 'IconShare', 'IconRuler',
    'IconTrendingUp', 'IconWallet', 'IconPlayCircle', 'IconHourglass', 'IconClipboardList', 'IconPlus', 'IconRefresh',
    'Resource', 'Official', 'groupDistance', 'badgeItraPoints', 'requirementText', 'RecommendationRating',
    'ConfirmDialog', 'useApp', 'RaceResultStats', 'RaceReviews',
    'IcsExportDialog', 'RaceCompareBar', 'RaceCompareDialog', 'RaceRefreshDialog', 'TrailRaceMetrics', 'TrailGroupBars', 'CapabilityFitPanel',
    'useRaceRefresh', 'toggleCompareRace', 'removeCompareRace', 'clearCompare', 'refreshCompareRace', 'useCompareEntries', 'useFitResults', 'compareLimitMessage',
  ]
  const vals = [
    React, React.useEffect, React.useRef, React.useState, Link, () => ({ id: raceFixture.id }),
    Icon, Icon, Icon, Icon, Icon, Icon, Icon, Icon, Icon, Icon, Icon, Icon, Icon, Icon, Icon,
    Resource, () => null, (group, fallback) => group.distance || fallback || '42', (g) => g.itraPoints || 0,
    (g) => g.requirement || '年龄限制 18+', RecommendationRating, () => null, useApp,
    () => null, () => null,
    () => null, () => null, () => null, RaceRefreshDialog, () => null, () => null, () => null,
    useRaceRefresh,
    () => ({ ok: true }), () => {}, () => {}, () => {}, () => [], () => ({ loading: false, results: [], error: '', retry: () => {} }), () => '最多同时对比 4 场赛事，请先取消一场再添加。',
  ]
  return new Function(...names, `${code}; return RaceDetail`)(...vals)
}

function fakeRace(overrides = {}) {
  return {
    id: 'race-1', name: '测试越野赛', subtitle: '', type: 'trail', date: '2026-05-01', deadline: '2026-04-01T18:00',
    location: '杭州', scale: '1000', description: '旧简介。', source: '人工录入', sourceTime: '2026-01-01',
    recommendationStars: 5, version: 3,
    form: {
      name: '测试越野赛', type: 'trail', date: '2026-05-01', location: '杭州', deadline: '2026-04-01T18:00',
      officialUrl: '', sourceUrl: 'https://example.com/race', description: '旧简介。', organizer: '组委会',
      groups: [
        { name: '50K', distance: '50', elevation: '2000', fee: '499', cutoff: '16 小时', startTime: '2026-05-01T06:00', itraPoints: '4', capacity: '1000', status: '报名中' },
        { name: '30K', distance: '30', elevation: '1000', fee: '299', status: '报名中' },
      ],
    },
    groups: [
      { name: '50K', distance: '50', elevation: '2000', fee: '499', cutoff: '16 小时', startTime: '2026-05-01T06:00', itraPoints: '4', capacity: '1000', status: '报名中' },
      { name: '30K', distance: '30', elevation: '1000', fee: '299', status: '报名中' },
    ],
    ...overrides,
  }
}

function candidatePayload() {
  return {
    manual: true,
    demo: false,
    form: {
      name: '测试越野赛（新）', type: 'trail', status: 'open', date: '2026-05-01', location: '杭州',
      deadline: '2026-04-01T18:00', officialUrl: 'https://official.example/race', sourceUrl: 'https://example.com/race',
      description: '全新简介。',
      groups: [
        { name: '50K', distance: '50', elevation: '2000', fee: '499', cutoff: '16 小时', startTime: '2026-05-01T06:00', itraPoints: '4', capacity: '1000', status: 'open' },
        { name: '21K', distance: '21', elevation: '500', fee: '199', status: 'open' },
      ],
    },
    name: '测试越野赛（新）',
  }
}

// fetch 桩：记录请求，并按路径/方法返回受控响应；被 accept 的信号支持 abort 拒绝
function installFetch(handlers) {
  const calls = []
  globalThis.fetch = async (url, options = {}) => {
    const method = options.method || 'GET'
    const parsed = options.body ? JSON.parse(options.body) : undefined
    const call = { url, method, body: parsed, signal: options.signal }
    calls.push(call)
    const handler = handlers.find((entry) => entry.match(url, method))
    if (handler?.hang) {
      return new Promise((resolve, reject) => {
        options.signal?.addEventListener('abort', () => {
          const error = new Error('aborted')
          error.name = 'AbortError'
          reject(error)
        })
      })
    }
    const result = handler ? handler.reply(url, method, parsed) : { status: 500, body: { error: '未预期的请求 ' + method + ' ' + url } }
    if (!result.ok && result.status === undefined) result.status = 500
    return {
      ok: result.status >= 200 && result.status < 300,
      status: result.status,
      headers: { get: () => 'application/json' },
      json: async () => result.body,
    }
  }
  return calls
}

const json = (body, status = 200) => ({ status, body })

// ---------- 1. 纯函数差异比对 ----------

test('差异比对：有变化/无变化/新增标注，空值兜底为「—」，类型映射中文', () => {
  const current = fakeRace()
  const candidate = candidatePayload().form
  const result = diff.buildRaceRefreshDiff({ current, candidate })
  const row = (key) => result.rows.find((entry) => entry.key === key)
  assert.equal(row('name').kind, 'changed')
  assert.equal(row('name').current, '测试越野赛')
  assert.equal(row('name').next, '测试越野赛（新）')
  assert.equal(row('type').kind, 'same')
  assert.equal(row('type').current, '越野赛')
  assert.equal(row('location').kind, 'same')
  assert.equal(row('officialUrl').kind, 'added')
  assert.equal(row('officialUrl').current, '—')
  assert.equal(row('officialUrl').next, 'https://official.example/race')
  assert.equal(row('sourceUrl').kind, 'same')
  assert.equal(row('description').kind, 'changed')
  assert.equal(row('deadline').current, '2026-04-01 18:00')
  for (const entry of result.rows) {
    assert.ok(!/undefined|null|\[object Object\]/.test(entry.current + entry.next), `${entry.key} 不应显示 undefined/null`)
  }
  // 马拉松映射
  const marathon = diff.buildRaceRefreshDiff({ current: fakeRace(), candidate: { type: 'marathon' } })
  assert.equal(marathon.rows.find((entry) => entry.key === 'type').next, '马拉松')
})

test('差异比对：当前值优先 race.form，缺失时回退顶层同名字段与空候选', () => {
  const current = { name: '顶层赛事名', type: 'marathon', date: '2026-05-01', location: '成都', deadline: '2026-04-01', officialUrl: '', sourceUrl: 'https://b.example', description: '顶层简介', form: { location: '成都' } }
  const result = diff.buildRaceRefreshDiff({ current, candidate: {} })
  const row = (key) => result.rows.find((entry) => entry.key === key)
  assert.equal(row('name').current, '顶层赛事名')
  assert.equal(row('name').next, '—')
  assert.equal(row('name').kind, 'changed')
  assert.equal(row('location').current, '成都')
  assert.equal(row('type').current, '马拉松')
  // 两边都空的字段不列出
  assert.equal(result.rows.some((entry) => entry.key === 'officialUrl'), false)
})

test('差异比对：组别按组名对齐，缺失组标 removed，新组标 added，逐项字段比对', () => {
  const result = diff.buildRaceRefreshDiff({ current: fakeRace(), candidate: candidatePayload().form })
  const byName = Object.fromEntries(result.groups.map((group) => [group.name, group]))
  assert.equal(byName['50K'].kind, 'same')
  assert.equal(byName['50K'].next.raw.status, 'open')
  // 状态同为「报名中」→ 中文标签相同 → 无变化
  assert.equal(byName['50K'].fields.find((field) => field.key === 'status').kind, 'same')
  assert.equal(byName['50K'].fields.find((field) => field.key === 'status').next, '报名中')
  assert.equal(byName['30K'].kind, 'removed')
  assert.equal(byName['30K'].next, null)
  assert.equal(byName['21K'].kind, 'added')
  assert.equal(byName['21K'].current, null)
  const distance = byName['21K'].fields.find((field) => field.key === 'distance')
  assert.equal(distance.current, '—')
  assert.equal(distance.next, '21 公里')
  assert.equal(distance.kind, 'added')
  assert.equal(diff.kindLabel('removed'), '缺失')
})

test('差异比对：组别字段有变化时整组标 changed（费用/早鸟价/关门/起跑/积分/名额）', () => {
  const current = fakeRace()
  const candidate = candidatePayload().form
  candidate.groups[0] = { ...candidate.groups[0], fee: '599', earlyBirdFee: '499', earlyBirdUntil: '2026-03-01', cutoff: '18 小时', startTime: '06:30', itraPoints: '5', capacity: '800' }
  const result = diff.buildRaceRefreshDiff({ current, candidate })
  const group = result.groups.find((entry) => entry.name === '50K')
  assert.equal(group.kind, 'changed')
  const field = (key) => group.fields.find((entry) => entry.key === key)
  assert.equal(field('fee').kind, 'changed')
  assert.equal(field('fee').next, '599 元')
  assert.equal(field('earlyBirdFee').kind, 'added')
  assert.match(field('earlyBirdFee').next, /499 元（2026-03-01 前）/)
  assert.equal(field('cutoff').next, '18 小时')
  assert.equal(field('itraPoints').next, '5 分')
  assert.equal(field('capacity').next, '800 人')
})

test('差异比对：来源链接样式与仅 http(s) 可点', () => {
  assert.equal(diff.safeHttpUrl('https://example.com/x'), 'https://example.com/x')
  assert.equal(diff.safeHttpUrl('http://example.com'), 'http://example.com')
  assert.equal(diff.safeHttpUrl('javascript:alert(1)'), '')
  assert.equal(diff.safeHttpUrl(''), '')
  assert.equal(diff.formatFetchedAt(''), '')
  assert.match(diff.formatFetchedAt('2027-01-03T04:05:00.000Z'), /^2027-01-0[34] \d{2}:\d{2}$/)
})

// ---------- 2. 接口路径与参数 ----------

test('刷新接口：路径、方法、body（apply 带 version / 无 version 传 {}）与错误文案', async () => {
  const calls = installFetch([
    { match: (url) => url.includes('refresh-requests') && !url.includes('apply') && !url.includes('dismiss'), reply: () => json({ requestId: 'req-1', status: 'pending' }, 201) },
    { match: (url) => url.endsWith('/apply'), reply: () => json({ id: 'race-1' }) },
    { match: (url) => url.endsWith('/dismiss'), reply: () => json({ requestId: 'req-1', status: 'dismissed' }) },
  ])
  const created = await refreshApi.createRefreshRequest('race-1')
  assert.equal(created.requestId, 'req-1')
  assert.deepEqual([calls[0].url, calls[0].method, calls[0].body], ['/api/v1/admin/races/race-1/refresh-requests', 'POST', {}])
  await refreshApi.fetchRefreshRequest('race-1', 'req-1')
  assert.deepEqual([calls[1].url, calls[1].method], ['/api/v1/admin/races/race-1/refresh-requests/req-1', 'GET'])
  await refreshApi.applyRefreshRequest('race-1', 'req-1', 7)
  assert.deepEqual(calls[2].body, { version: 7 })
  await refreshApi.applyRefreshRequest('race-1', 'req-1', null)
  assert.deepEqual(calls[3].body, {})
  await refreshApi.dismissRefreshRequest('race-1', 'req-1')
  assert.deepEqual([calls[4].url, calls[4].method], ['/api/v1/admin/races/race-1/refresh-requests/req-1/dismiss', 'POST'])
  assert.equal(refreshApi.refreshErrorMessage({ status: 401 }), '需要管理员权限')
  assert.equal(refreshApi.refreshErrorMessage({ status: 403 }), '需要管理员权限')
  assert.equal(refreshApi.refreshErrorMessage({ message: '赛事不存在' }), '赛事不存在')
  assert.equal(refreshApi.refreshErrorMessage({}), refreshApi.REFRESH_FALLBACK_ERROR)
  assert.equal(refreshApi.resolveRaceVersion({ version: 4 }), 4)
  assert.equal(refreshApi.resolveRaceVersion({}), null)
  delete globalThis.fetch
})

// ---------- 3. 轮询状态机（真实 hook + fake timers） ----------

async function mountHook(t, { race = fakeRace(), enabled = true, onRaceUpdated = () => {} } = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/races/race-1' })
  const prevWindow = globalThis.window
  const prevDocument = globalThis.document
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  t.after(() => {
    dom.window.close()
    globalThis.window = prevWindow
    globalThis.document = prevDocument
  })
  const latest = { current: null }
  let rerender = () => {}
  function Harness({ race: raceProp }) {
    const state = useRaceRefresh({ race: raceProp, enabled, onRaceUpdated })
    latest.current = state
    return null
  }
  const root = createRoot(dom.window.document.getElementById('root'))
  rerender = async (nextRace) => {
    await act(async () => { root.render(React.createElement(Harness, { race: nextRace })) })
  }
  await rerender(race)
  t.after(async () => {
    await act(async () => root.unmount())
  })
  const flush = async () => { await act(async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve() }) }
  return { latest, rerender, flush }
}

test('状态机：POST 后 2 秒轮询，pending → ready 打开确认弹层并停止轮询', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  t.after(() => t.mock.timers.reset())
  let polls = 0
  const calls = installFetch([
    { match: (url, method) => method === 'POST' && url.endsWith('/refresh-requests'), reply: () => json({ requestId: 'req-1', status: 'pending' }, 201) },
    { match: (url, method) => method === 'GET' && url.endsWith('/refresh-requests/req-1'), reply: () => {
      polls += 1
      if (polls === 1) return json({ requestId: 'req-1', status: 'pending', sourceName: '', sourceUrl: '', updatedAt: '' })
      return json({ requestId: 'req-1', status: 'ready', payload: candidatePayload(), sourceName: 'AI 抓取', sourceUrl: 'https://example.com/race', updatedAt: '2027-01-03T04:00:00.000Z', raceVersion: 9 })
    } },
  ])
  const ui = await mountHook(t)
  await act(async () => { ui.latest.current.startRefresh() })
  await ui.flush()
  assert.equal(ui.latest.current.phase, 'polling')
  assert.equal(ui.latest.current.busy, true)
  assert.equal(ui.latest.current.statusText, '正在抓取赛事数据…')
  assert.equal(polls, 0, 'POST 后不立即轮询，等 2 秒间隔')
  await act(async () => { t.mock.timers.tick(2000) })
  await ui.flush()
  assert.equal(polls, 1)
  assert.equal(ui.latest.current.phase, 'polling')
  await act(async () => { t.mock.timers.tick(2000) })
  await ui.flush()
  assert.equal(polls, 2)
  assert.equal(ui.latest.current.dialogOpen, true)
  assert.equal(ui.latest.current.phase, 'idle')
  assert.equal(ui.latest.current.requestInfo.requestId, 'req-1')
  assert.equal(ui.latest.current.requestInfo.sourceName, 'AI 抓取')
  assert.equal(ui.latest.current.requestInfo.payload.form.name, '测试越野赛（新）')
  // 弹层打开后不再轮询
  const before = calls.length
  await act(async () => { t.mock.timers.tick(10000) })
  await ui.flush()
  assert.equal(calls.length, before)
  delete globalThis.fetch
})

test('状态机：POST 直接返回 ready 时拉一次详情即开弹层，不等轮询', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  t.after(() => t.mock.timers.reset())
  const calls = installFetch([
    { match: (url, method) => method === 'POST' && url.endsWith('/refresh-requests'), reply: () => json({ requestId: 'req-9', status: 'ready', reused: true }) },
    { match: (url, method) => method === 'GET' && url.endsWith('/refresh-requests/req-9'), reply: () => json({ requestId: 'req-9', status: 'ready', payload: candidatePayload(), sourceName: 'AI 抓取', sourceUrl: '', updatedAt: '2027-01-03T04:00:00.000Z', raceVersion: 2 }) },
  ])
  const ui = await mountHook(t)
  await act(async () => { ui.latest.current.startRefresh() })
  await ui.flush()
  assert.equal(ui.latest.current.dialogOpen, true)
  assert.equal(calls.filter((call) => call.method === 'GET').length, 1)
  await act(async () => { t.mock.timers.tick(6000) })
  await ui.flush()
  assert.equal(calls.length, 2, '不开轮询定时器')
  delete globalThis.fetch
})

test('状态机：failed 显示服务端 error（空则兜底）并可重试', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  t.after(() => t.mock.timers.reset())
  let attempt = 0
  installFetch([
    { match: (url, method) => method === 'POST' && url.endsWith('/refresh-requests'), reply: () => {
      attempt += 1
      return json({ requestId: 'req-' + attempt, status: 'pending' }, 202)
    } },
    { match: (url, method) => method === 'GET' && url.includes('/refresh-requests/req-'), reply: () => json({ requestId: 'req-' + attempt, status: 'failed', error: '', updatedAt: '' }) },
  ])
  const ui = await mountHook(t)
  await act(async () => { ui.latest.current.startRefresh() })
  await ui.flush()
  await act(async () => { t.mock.timers.tick(2000) })
  await ui.flush()
  assert.equal(ui.latest.current.phase, 'failed')
  assert.equal(ui.latest.current.failure, '抓取失败，请重试')
  assert.equal(ui.latest.current.busy, false)
  assert.equal(ui.latest.current.dialogOpen, false)
  await act(async () => { ui.latest.current.retryRefresh() })
  await ui.flush()
  assert.equal(attempt, 2, '重试重新 POST 创建请求')
  assert.equal(ui.latest.current.phase, 'polling')
  delete globalThis.fetch
})

test('状态机：连续两次请求失败即报错，不无限打；单次失败会继续轮询', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  t.after(() => t.mock.timers.reset())
  let polls = 0
  installFetch([
    { match: (url, method) => method === 'POST', reply: () => json({ requestId: 'req-1', status: 'pending' }, 201) },
    { match: (url, method) => method === 'GET', reply: () => {
      polls += 1
      if (polls === 1) return json({ error: '网络开小差' }, 502)
      if (polls === 2) return json({ requestId: 'req-1', status: 'pending' })
      return json({ error: '服务异常' }, 503)
    } },
  ])
  const ui = await mountHook(t)
  await act(async () => { ui.latest.current.startRefresh() })
  await ui.flush()
  await act(async () => { t.mock.timers.tick(2000) })
  await ui.flush()
  assert.equal(polls, 1)
  assert.equal(ui.latest.current.phase, 'polling', '单次失败仍继续轮询')
  await act(async () => { t.mock.timers.tick(2000) })
  await ui.flush()
  assert.equal(polls, 2)
  await act(async () => { t.mock.timers.tick(2000) })
  await ui.flush()
  assert.equal(polls, 3)
  assert.equal(ui.latest.current.phase, 'polling', '单次失败不立即报错')
  await act(async () => { t.mock.timers.tick(2000) })
  await ui.flush()
  assert.equal(polls, 4)
  assert.equal(ui.latest.current.phase, 'failed')
  assert.match(ui.latest.current.failure, /服务异常/)
  await act(async () => { t.mock.timers.tick(20000) })
  await ui.flush()
  assert.equal(polls, 4, '报错后停止轮询')
  delete globalThis.fetch
})

test('状态机：超过 180000ms 超时提示并恢复按钮', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  t.after(() => t.mock.timers.reset())
  let polls = 0
  installFetch([
    { match: (url, method) => method === 'POST', reply: () => json({ requestId: 'req-1', status: 'pending' }, 201) },
    { match: (url, method) => method === 'GET', reply: () => { polls += 1; return json({ requestId: 'req-1', status: 'pending' }) } },
  ])
  const ui = await mountHook(t)
  await act(async () => { ui.latest.current.startRefresh() })
  await ui.flush()
  for (let step = 0; step < 90; step += 1) {
    await act(async () => { t.mock.timers.tick(2000) })
    await ui.flush()
  }
  assert.equal(ui.latest.current.phase, 'timeout')
  assert.equal(ui.latest.current.statusText, '抓取耗时较长，稍后可刷新查看')
  assert.equal(ui.latest.current.busy, false)
  const after = polls
  await act(async () => { t.mock.timers.tick(10000) })
  await ui.flush()
  assert.equal(polls, after, '超时后不再轮询')
  assert.ok(after >= 89 && after <= 90, `轮询次数应为 ~90，实际 ${after}`)
  delete globalThis.fetch
})

test('状态机：卸载组件时停止轮询并中止在途请求', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  t.after(() => t.mock.timers.reset())
  const calls = installFetch([
    { match: (url, method) => method === 'POST', reply: () => json({ requestId: 'req-1', status: 'pending' }, 201) },
    { match: (url, method) => method === 'GET', reply: () => json({ requestId: 'req-1', status: 'pending' }) },
  ])
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/races/race-1' })
  const prevWindow = globalThis.window
  const prevDocument = globalThis.document
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  let latest = null
  function Harness() {
    latest = useRaceRefresh({ race: fakeRace(), enabled: true })
    return null
  }
  const root = createRoot(dom.window.document.getElementById('root'))
  await act(async () => { root.render(React.createElement(Harness)) })
  await act(async () => { latest.startRefresh() })
  await act(async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve() })
  await act(async () => { t.mock.timers.tick(2000) })
  await act(async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve() })
  const polledCalls = calls.filter((call) => call.method === 'GET').length
  assert.ok(polledCalls >= 1)
  await act(async () => { root.unmount() })
  dom.window.close()
  globalThis.window = prevWindow
  globalThis.document = prevDocument
  const total = calls.length
  await act(async () => { t.mock.timers.tick(30000) })
  assert.equal(calls.length, total, '卸载后不再发起 GET')
  delete globalThis.fetch
})

test('状态机：确认覆盖成功回传更新后的赛事并提示；409 显示错误并可重新加载赛事', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  t.after(() => t.mock.timers.reset())
  let applyStatus = 200
  const updatedRace = fakeRace({ sourceTime: '2027-01-03', version: 4, name: '测试越野赛（新）' })
  const calls = installFetch([
    { match: (url, method) => method === 'POST' && url.endsWith('/refresh-requests'), reply: () => json({ requestId: 'req-1', status: 'ready' }) },
    { match: (url, method) => method === 'GET' && url.endsWith('/refresh-requests/req-1'), reply: () => json({ requestId: 'req-1', status: 'ready', payload: candidatePayload(), sourceName: 'AI 抓取', sourceUrl: 'https://example.com/race', updatedAt: '2027-01-03T04:00:00.000Z', raceVersion: 9 }) },
    { match: (url, method) => method === 'POST' && url.endsWith('/apply'), reply: () => applyStatus === 409 ? json({ error: '赛事数据已被修改，请刷新后重试' }, 409) : json(updatedRace) },
    { match: (url, method) => method === 'GET' && url.endsWith('/admin/races/race-1'), reply: () => json({ ...updatedRace, version: 10 }) },
  ])
  let updated = null
  const ui = await mountHook(t, { onRaceUpdated: (race) => { updated = race } })
  await act(async () => { ui.latest.current.startRefresh() })
  await ui.flush()
  assert.equal(ui.latest.current.dialogOpen, true)
  // 先 409：弹层保留、错误显示、conflict 标记
  applyStatus = 409
  await act(async () => { ui.latest.current.applyDialog() })
  await ui.flush()
  assert.equal(ui.latest.current.dialogOpen, true)
  assert.equal(ui.latest.current.conflict, true)
  assert.equal(ui.latest.current.dialogError, '赛事数据已被修改，请刷新后重试')
  const applyCall = calls.find((call) => call.url.endsWith('/apply'))
  assert.deepEqual(applyCall.body, { version: 9 }, 'apply 传 GET 返回的 raceVersion')
  // 重新加载赛事：拉 admin 详情并刷新候选版本
  await act(async () => { ui.latest.current.reloadRace() })
  await ui.flush()
  assert.ok(calls.some((call) => call.method === 'GET' && call.url.endsWith('/admin/races/race-1')))
  assert.equal(ui.latest.current.conflict, false)
  // 再确认覆盖：成功关闭弹层、回传新赛事、提示已覆盖
  applyStatus = 200
  await act(async () => { ui.latest.current.applyDialog() })
  await ui.flush()
  assert.equal(ui.latest.current.dialogOpen, false)
  assert.equal(updated.sourceTime, '2027-01-03')
  assert.equal(ui.latest.current.notice.message, '已用最新抓取结果覆盖')
  assert.equal(ui.latest.current.notice.kind, 'status')
  delete globalThis.fetch
})

test('状态机：取消调用 dismiss、不改赛事数据并提示「已取消」；dismiss 失败也关闭弹层只报错', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  t.after(() => t.mock.timers.reset())
  let dismissStatus = 200
  const calls = installFetch([
    { match: (url, method) => method === 'POST' && url.endsWith('/refresh-requests'), reply: () => json({ requestId: 'req-1', status: 'ready' }) },
    { match: (url, method) => method === 'GET' && url.endsWith('/refresh-requests/req-1'), reply: () => json({ requestId: 'req-1', status: 'ready', payload: candidatePayload(), sourceName: '', sourceUrl: '', updatedAt: '', raceVersion: 1 }) },
    { match: (url, method) => method === 'POST' && url.endsWith('/dismiss'), reply: () => dismissStatus === 200 ? json({ requestId: 'req-1', status: 'dismissed' }) : json({ error: '取消失败' }, 500) },
  ])
  let updated = null
  const ui = await mountHook(t, { onRaceUpdated: (race) => { updated = race } })
  await act(async () => { ui.latest.current.startRefresh() })
  await ui.flush()
  await act(async () => { ui.latest.current.dismissDialog() })
  await ui.flush()
  assert.equal(ui.latest.current.dialogOpen, false)
  assert.equal(ui.latest.current.notice.message, '已取消')
  assert.equal(updated, null, '取消不修改赛事数据')
  assert.ok(calls.some((call) => call.url.endsWith('/dismiss')))
  assert.equal(calls.some((call) => call.url.endsWith('/apply')), false)
  // 再次打开，dismiss 失败
  await act(async () => { ui.latest.current.startRefresh() })
  await ui.flush()
  dismissStatus = 500
  await act(async () => { ui.latest.current.dismissDialog() })
  await ui.flush()
  assert.equal(ui.latest.current.dialogOpen, false)
  assert.equal(ui.latest.current.notice.kind, 'error')
  assert.match(ui.latest.current.notice.message, /取消失败/)
  delete globalThis.fetch
})

test('状态机：换赛事时停止旧轮询并重置状态；关闭弹层后停止轮询', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  t.after(() => t.mock.timers.reset())
  const calls = installFetch([
    { match: (url, method) => method === 'POST', reply: () => json({ requestId: 'req-1', status: 'pending' }, 201) },
    { match: (url, method) => method === 'GET', reply: () => json({ requestId: 'req-1', status: 'pending' }) },
  ])
  const ui = await mountHook(t)
  await act(async () => { ui.latest.current.startRefresh() })
  await ui.flush()
  await act(async () => { t.mock.timers.tick(2000) })
  await ui.flush()
  const seen = calls.length
  assert.ok(calls.filter((call) => call.method === 'GET').length >= 1)
  await ui.rerender(fakeRace({ id: 'race-2' }))
  await ui.flush()
  await act(async () => { t.mock.timers.tick(10000) })
  await ui.flush()
  assert.equal(calls.length, seen, '换赛事后旧轮询停止')
  assert.equal(ui.latest.current.phase, 'idle')
  delete globalThis.fetch
})

// ---------- 4. 确认弹层：只读差异表 ----------

async function mountDialog(t, props = {}) {
  const dom = new JSDOM('<!doctype html><html><body><button id="trigger">刷新</button><div id="root"></div></body></html>', { url: 'http://localhost/races/race-1' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const events = { apply: 0, cancel: 0, reload: 0 }
  const root = createRoot(dom.window.document.getElementById('root'))
  await act(async () => {
    root.render(React.createElement(RaceRefreshDialog, {
      open: true,
      race: fakeRace(),
      candidate: candidatePayload().form,
      sourceName: 'AI 抓取',
      sourceUrl: 'https://example.com/race',
      updatedAt: '2027-01-03T04:00:00.000Z',
      onApply: () => { events.apply += 1 },
      onCancel: () => { events.cancel += 1 },
      onReloadRace: () => { events.reload += 1 },
      ...props,
    }))
  })
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
  })
  return { doc: dom.window.document, dom, events }
}

test('确认弹层：只读无任何可编辑控件，显示标题/来源/抓取时间与有变化、无变化、新增标注', async (t) => {
  const ui = await mountDialog(t)
  const dialog = ui.doc.querySelector('[role="dialog"]')
  assert.ok(dialog)
  assert.equal(dialog.getAttribute('aria-modal'), 'true')
  assert.equal(ui.doc.getElementById(dialog.getAttribute('aria-labelledby')).textContent, '用 AI 抓取的最新数据')
  // 抓取结果一律纯文本：弹层内 0 个 input/select/textarea，无 contentEditable
  assert.equal(dialog.querySelectorAll('input, select, textarea').length, 0)
  assert.equal(dialog.querySelectorAll('[contenteditable]').length, 0)
  assert.equal(dialog.querySelector('[contenteditable="true"]'), null)
  assert.equal(dialog.querySelector('form'), null)
  // 来源信息：可点链接新窗口打开
  const link = dialog.querySelector('a[href="https://example.com/race"]')
  assert.ok(link)
  assert.equal(link.getAttribute('target'), '_blank')
  assert.match(link.getAttribute('rel'), /noreferrer/)
  assert.match(link.getAttribute('rel'), /noopener/)
  assert.match(dialog.textContent, /AI 抓取/)
  assert.match(dialog.textContent, /抓取时间/)
  // 差异标注
  const rowFor = (label) => [...dialog.querySelectorAll('.refresh-table tbody tr')].find((row) => row.querySelector('.refresh-field')?.textContent === label)
  assert.match(rowFor('赛事名').textContent, /有变化/)
  assert.match(rowFor('类型').textContent, /无变化/)
  assert.match(rowFor('官方报名链接').textContent, /新增/)
  assert.match(rowFor('赛事简介').textContent, /有变化/)
  // 组别：50K 无变化、30K 缺失（抓取列为空）、21K 新增
  const groups = [...dialog.querySelectorAll('.refresh-group')]
  const group = (name) => groups.find((node) => node.querySelector('h4')?.textContent === name)
  assert.match(group('50K').textContent, /无变化/)
  assert.match(group('30K').textContent, /抓取结果中无此组别/)
  assert.match(group('21K').textContent, /新增/)
  // 底部按钮
  assert.ok([...dialog.querySelectorAll('button')].some((button) => button.textContent.trim() === '确认覆盖'))
  assert.ok([...dialog.querySelectorAll('button')].some((button) => button.textContent.trim() === '取消'))
})

test('确认弹层：仅 http(s) 来源链接才渲染可点链接；无变化/一致时提示一致', async (t) => {
  const ui = await mountDialog(t, { sourceUrl: 'javascript:alert(1)', candidate: fakeRace().form, sourceName: 'AI 抓取' })
  const dialog = ui.doc.querySelector('[role="dialog"]')
  assert.equal([...dialog.querySelectorAll('a')].length, 0)
  assert.match(dialog.textContent, /与当前数据一致/)
})

test('确认弹层：应用期间禁用按钮（aria-busy），409 错误显示「重新加载赛事」，Esc 触发取消', async (t) => {
  const busy = await mountDialog(t, { busy: true })
  let dialog = busy.doc.querySelector('[role="dialog"]')
  const applyButton = [...dialog.querySelectorAll('button')].find((button) => button.textContent.includes('正在覆盖'))
  assert.ok(applyButton)
  assert.equal(applyButton.disabled, true)
  assert.equal(applyButton.getAttribute('aria-busy'), 'true')
  // busy 时 Esc 不取消
  await act(async () => { busy.doc.activeElement.dispatchEvent(new busy.dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
  assert.equal(busy.events.cancel, 0)

  const conflict = await mountDialog(t, { error: '赛事数据已被修改，请刷新后重试', conflict: true })
  dialog = conflict.doc.querySelector('[role="dialog"]')
  const alert = dialog.querySelector('[role="alert"]')
  assert.ok(alert)
  assert.match(alert.textContent, /赛事数据已被修改/)
  const reload = [...dialog.querySelectorAll('button')].find((button) => button.textContent.trim() === '重新加载赛事')
  assert.ok(reload)
  await act(async () => { reload.click() })
  assert.equal(conflict.events.reload, 1)

  const normal = await mountDialog(t)
  const cancelButton = [...normal.doc.querySelectorAll('button')].find((button) => button.textContent.trim() === '取消')
  assert.equal(normal.doc.activeElement, cancelButton, '初始焦点在取消按钮')
  await act(async () => { normal.doc.activeElement.dispatchEvent(new normal.dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
  assert.equal(normal.events.cancel, 1)
  dialog = normal.doc.querySelector('[role="dialog"]')
  const apply = [...dialog.querySelectorAll('button')].find((button) => button.textContent.trim() === '确认覆盖')
  await act(async () => { apply.click() })
  assert.equal(normal.events.apply, 1)
})

// ---------- 5. RaceDetail 入口与端到端流程 ----------

async function mountRaceDetail(t, session) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/races/race-1' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const raceFixture = fakeRace()
  const RaceDetail = loadRaceDetail({ session, raceFixture })
  const root = createRoot(dom.window.document.getElementById('root'))
  await act(async () => { root.render(React.createElement(RaceDetail)) })
  await act(async () => { for (let i = 0; i < 4; i += 1) await Promise.resolve() })
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
  })
  return { doc: dom.window.document, dom }
}

test('RaceDetail：仅管理员渲染刷新按钮，位于「数据更新于」与分享按钮之间且不改分享按钮', async (t) => {
  const admin = await mountRaceDetail(t, { username: 'boss', role: 'admin', loading: false })
  const heroTop = admin.doc.querySelector('.hero-top')
  const children = [...heroTop.children]
  const srcIndex = children.findIndex((node) => node.classList.contains('src'))
  const refreshButton = heroTop.querySelector('button.hero-refresh')
  assert.ok(refreshButton, '管理员应看到刷新按钮')
  assert.equal(children[srcIndex + 1], refreshButton, '刷新按钮紧邻 span.src 右侧')
  assert.equal(refreshButton.getAttribute('aria-label'), '用 AI 重新抓取赛事数据')
  assert.equal(refreshButton.getAttribute('title'), '用 AI 重新抓取赛事数据')
  const shareButton = heroTop.querySelector('button.hero-share')
  assert.equal(children[srcIndex + 2], shareButton, '分享按钮仍在刷新按钮之后，位置未变')
  assert.equal(shareButton.getAttribute('aria-label'), '分享')
  assert.ok(heroTop.querySelector('.hero-share-status[role="status"][aria-live="polite"]'))

  const runner = await mountRaceDetail(t, { username: 'runner1', role: 'runner', loading: false })
  assert.equal(runner.doc.querySelector('button.hero-refresh'), null)
  assert.equal(runner.doc.querySelector('.hero-refresh-area'), null)
  assert.ok(runner.doc.querySelector('button.hero-share'), '跑者仍能看到分享按钮')

  const guest = await mountRaceDetail(t, { username: null, role: null, loading: false })
  assert.equal(guest.doc.querySelector('button.hero-refresh'), null)
  assert.equal(guest.doc.querySelector('.hero-refresh-area'), null)
})

test('RaceDetail：管理员点击刷新 → POST → 轮询 → ready 弹层只读 → 确认覆盖刷新页面数据并提示', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  t.after(() => t.mock.timers.reset())
  const updatedRace = { ...fakeRace(), name: '测试越野赛（新）', sourceTime: '2027-01-03', version: 4 }
  const calls = installFetch([
    { match: (url, method) => method === 'POST' && url.endsWith('/refresh-requests'), reply: () => json({ requestId: 'req-1', status: 'pending' }, 201) },
    { match: (url, method) => method === 'GET' && url.endsWith('/refresh-requests/req-1'), reply: () => json({ requestId: 'req-1', status: 'ready', payload: candidatePayload(), sourceName: 'AI 抓取', sourceUrl: 'https://example.com/race', updatedAt: '2027-01-03T04:00:00.000Z', raceVersion: 9 }) },
    { match: (url, method) => method === 'POST' && url.endsWith('/apply'), reply: () => json(updatedRace) },
  ])
  const ui = await mountRaceDetail(t, { username: 'boss', role: 'admin', loading: false })
  const refreshButton = ui.doc.querySelector('button.hero-refresh')
  await act(async () => { refreshButton.click() })
  await act(async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve() })
  assert.equal(refreshButton.getAttribute('aria-busy'), 'true')
  assert.equal(refreshButton.disabled, true)
  assert.equal(ui.doc.querySelector('.hero-refresh-status').textContent, '正在抓取赛事数据…')
  await act(async () => { t.mock.timers.tick(2000) })
  await act(async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve() })
  const dialog = ui.doc.querySelector('[role="dialog"]')
  assert.ok(dialog, 'ready 后打开确认弹层')
  assert.equal(dialog.querySelectorAll('input, select, textarea').length, 0)
  assert.equal(refreshButton.disabled, false, '弹层打开后按钮恢复')
  const apply = [...dialog.querySelectorAll('button')].find((button) => button.textContent.trim() === '确认覆盖')
  await act(async () => { apply.click() })
  await act(async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve() })
  assert.equal(ui.doc.querySelector('[role="dialog"]'), null, '成功后关闭弹层')
  assert.match(ui.doc.querySelector('.hero-refresh-notice').textContent, /已用最新抓取结果覆盖/)
  assert.match(ui.doc.querySelector('.hero-top .src').textContent, /2027-01-03/, '页面「数据更新于」更新为新日期')
  assert.match(ui.doc.querySelector('.hero-card h1').textContent, /测试越野赛（新）/, '其它字段同步更新')
  assert.ok(calls.some((call) => call.url.endsWith('/apply') && call.body.version === 9))
  delete globalThis.fetch
})

test('RaceDetail 源码契约：刷新按钮在 span.src 与分享按钮之间、管理员门控、轮询清理', () => {
  const raceDetail = src('src/pages/RaceDetail.jsx')
  const srcAt = raceDetail.indexOf('<span className="src">')
  const refreshAt = raceDetail.indexOf('className="hero-refresh"')
  const shareAt = raceDetail.indexOf('className="hero-share"')
  assert.ok(srcAt > 0 && refreshAt > srcAt && shareAt > refreshAt, '刷新按钮位于 span.src 与分享按钮之间')
  assert.match(raceDetail, /session\?\.role === 'admin'/)
  assert.match(raceDetail, /aria-label="用 AI 重新抓取赛事数据"/)
  assert.match(raceDetail, /title="用 AI 重新抓取赛事数据"/)
  assert.match(raceDetail, /<IconRefresh size=\{14\} aria-hidden="true" \/>/)
  assert.match(raceDetail, /<RaceRefreshDialog/)
  // 分享按钮行为未改
  assert.match(raceDetail, /className="hero-share"\s+onClick=\{handleShare\}/)

  const hook = src('src/hooks/useRaceRefresh.js')
  assert.match(hook, /setTimeout\(tick, Math\.min\(REFRESH_POLL_INTERVAL_MS, remaining\)\)/)
  assert.match(hook, /clearTimeout\(timerRef\.current\)/)
  assert.match(hook, /pollControllerRef\.current\.abort\(\)/)
  assert.match(hook, /return \(\) => \{ abortPoll\(\) \}/)
  const api = src('src/data/raceRefresh.js')
  assert.match(api, /REFRESH_POLL_INTERVAL_MS = 2000/)
  assert.match(api, /REFRESH_POLL_TIMEOUT_MS = 180000/)

  const dialog = src('src/components/RaceRefreshDialog.jsx')
  assert.match(dialog, /role="dialog"/)
  assert.match(dialog, /aria-modal="true"/)
  assert.match(dialog, /target="_blank" rel="noreferrer noopener"/)
  // 弹层内不得出现可编辑控件
  assert.equal(/<(input|select|textarea)\b/.test(dialog), false)
  assert.equal(/contentEditable/.test(dialog), false)
})

test('样式：刷新按钮与差异表样式存在，且未新增 @media 块（reduced-motion 并入既有块）', () => {
  const styles = src('src/styles.css')
  const theme = src('src/theme.css')
  for (const cls of ['.hero-top .hero-refresh', '.hero-refresh-status', '.hero-refresh-error', '.hero-refresh-notice', '.refresh-dialog', '.refresh-table', '.refresh-kind-changed', '.refresh-kind-added', '.refresh-kind-same', '.refresh-kind-removed', '.refresh-cell-text.is-long', '.refresh-group', '.refresh-scroll']) {
    assert.ok(styles.includes(cls), `styles.css 缺少 ${cls}`)
  }
  assert.match(styles, /\.refresh-dialog \{[^}]*max-height: calc\(100dvh - 32px\)/)
  assert.match(styles, /\.refresh-scroll \{[^}]*overflow: auto/)
  assert.match(styles, /\.refresh-cell-text\.is-long \{[^}]*-webkit-line-clamp: 4/)
  for (const cls of ['.refresh-dialog', '.refresh-source', '.refresh-row-changed td', '.refresh-kind-changed', '.refresh-kind-removed']) {
    assert.ok(theme.includes(`[data-theme="trail"] ${cls}`), `theme.css 缺少 ${cls}`)
  }
  const marker = '/* ---------- 赛事详情「用 AI 重新抓取」'
  const block = styles.slice(styles.indexOf(marker))
  assert.ok(styles.indexOf(marker) > 0)
  assert.doesNotMatch(block, /@media/)
  // reduced-motion：刷新按钮旋转动画在既有 reduced-motion 块里关闭
  const rmStart = styles.indexOf('@media (prefers-reduced-motion: reduce) {')
  const rmBlock = styles.slice(rmStart, styles.indexOf('/* ---------- Navbar ---------- */'))
  assert.match(rmBlock, /\.hero-top \.hero-refresh\[aria-busy="true"\] svg \{ animation: none \}/)
})
