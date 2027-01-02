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

const reviews = await import('../src/data/reviews.js')
const accountApi = await import('../src/data/account.js')
const sources = await import('../src/data/raceSources.js')

const src = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

function strip(path, replacements = []) {
  let body = src(path)
    .replace(/^\uFEFF/, '')
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"]\s*$/gm, '')
    .replace(/^export\s+default\s+function\s+/gm, 'function ')
    .replace(/^export\s+function\s+/gm, 'function ')
  for (const [from, to] of replacements) body = body.replace(from, to)
  return transformSync(body, { loader: 'jsx' }).code
}

function loadConfirmDialog() {
  const code = strip('src/components/ConfirmDialog.jsx')
  const Icon = () => null
  return new Function('React', 'useEffect', 'useRef', 'createPortal', 'IconAlert', `${code}; return ConfirmDialog`)(
    React, React.useEffect, React.useRef, (node) => node, Icon,
  )
}
const ConfirmDialog = loadConfirmDialog()

function loadPagination() {
  const code = strip('src/admin/Pagination.jsx')
  return new Function('React', 'useEffect', 'useRef', `${code}; return Pagination`)(
    React, React.useEffect, React.useRef,
  )
}
const Pagination = loadPagination()

// ---------- 数据层 ----------

test('数据层 reviews：公开列表归一化、平均分与分布缺省', () => {
  const list = reviews.normalizeReviewList({
    raceId: 'race-1',
    summary: { average: '4.28', count: 3, distribution: { '1': 0, '2': 0, '3': 1, '4': 0, '5': 2 } },
    reviews: [{ id: 1, rating: 5, content: '好', author: '山野跑者', createdAt: '2026-05-01T00:00:00.000Z', updatedAt: '2026-05-02T00:00:00.000Z', mine: true }],
    myReview: { id: 1, rating: 5, content: '好', status: 'hidden', createdAt: '2026-05-01T00:00:00.000Z', updatedAt: '2026-05-02T00:00:00.000Z' },
    total: 3, limit: 10, offset: 0, hasMore: true,
  })
  assert.equal(list.summary.average, 4.28)
  assert.equal(list.summary.count, 3)
  assert.deepEqual(list.summary.distribution, { '1': 0, '2': 0, '3': 1, '4': 0, '5': 2 })
  assert.equal(list.reviews[0].mine, true)
  assert.equal(list.reviews[0].author, '山野跑者')
  assert.equal(list.myReview.status, 'hidden')
  assert.equal(list.hasMore, true)
  const empty = reviews.normalizeReviewList({ raceId: 'race-1', summary: { average: null, count: 0, distribution: {} }, reviews: [], myReview: null, total: 0, limit: 10, offset: 0, hasMore: false })
  assert.equal(empty.summary.average, null)
  assert.equal(empty.reviews.length, 0)
  assert.equal(empty.myReview, null)
  assert.equal(empty.hasMore, false)
  assert.equal(reviews.formatAverage(null), '—')
  assert.equal(reviews.formatAverage(4.3), '4.3')
  assert.equal(reviews.formatAverage(4), '4.0')
})

test('数据层 reviews：路径构建与校验规则', () => {
  assert.equal(reviews.reviewsPath('race 1', { limit: 10, offset: 20 }), 'races/race%201/reviews?limit=10&offset=20')
  assert.equal(reviews.reviewsPath('race-1'), 'races/race-1/reviews')
  assert.equal(reviews.adminReviewsPath({ status: 'hidden', limit: 20, offset: 40 }), 'admin/reviews?status=hidden&limit=20&offset=40')
  assert.equal(reviews.adminReviewsPath({ limit: 20, offset: 0 }), 'admin/reviews?limit=20&offset=0')
  assert.deepEqual(reviews.validateReviewInput({ rating: 4, content: '不错' }), {})
  assert.match(reviews.validateReviewInput({ rating: 0, content: '' }).rating, /1 至 5 星/)
  assert.match(reviews.validateReviewInput({ rating: 6, content: '' }).rating, /1 至 5 星/)
  assert.match(reviews.validateReviewInput({ rating: 2.5, content: '' }).rating, /1 至 5 星/)
  assert.match(reviews.validateReviewInput({ rating: 5, content: '字'.repeat(1001) }).content, /1000/)
  assert.deepEqual(reviews.validateReviewInput({ rating: 5, content: '字'.repeat(1000) }), {})
  // 与后端 normalizeReviewInput 一致：先 trim 再按 1000 字符校验
  assert.deepEqual(reviews.validateReviewInput({ rating: 5, content: `  ${'字'.repeat(1000)}  \n` }), {})
  assert.match(reviews.validateReviewInput({ rating: 5, content: '字'.repeat(1001) + '   ' }).content, /1000/)
  assert.equal(reviews.REVIEW_CONTENT_MAX, 1000)
})

test('数据层 reviews：PUT/DELETE/管理端接口路径、方法与错误 status', async () => {
  bootstrap.window.dispatchEvent = () => true
  const calls = []
  let response = { ok: true, status: 200, body: { review: { id: 7, raceId: 'race-1', rating: 4, content: '不错', status: 'published', createdAt: 'a', updatedAt: 'b' }, created: true } }
  globalThis.fetch = async (url, options = {}) => {
    calls.push([url, options.method || 'GET', options.body])
    return { ok: response.ok, status: response.status, headers: { get: () => 'application/json' }, json: async () => response.body }
  }
  const saved = await reviews.saveMyReview('race-1', { rating: 4, content: '不错' })
  assert.deepEqual(calls.at(-1), ['/api/v1/races/race-1/review', 'PUT', JSON.stringify({ rating: 4, content: '不错' })])
  assert.equal(saved.created, true)
  assert.equal(saved.review.status, 'published')
  response = { ok: true, status: 200, body: { deleted: true } }
  assert.equal(await reviews.deleteMyReview('race-1'), true)
  assert.deepEqual(calls.at(-1), ['/api/v1/races/race-1/review', 'DELETE', undefined])
  response = { ok: false, status: 422, body: { error: '只有在该赛事有完赛成绩后才能评价。' } }
  await assert.rejects(() => reviews.saveMyReview('race-1', { rating: 5, content: 'x' }), (error) => error.status === 422 && /完赛成绩/.test(error.message))
  response = { ok: true, status: 200, body: { review: { id: 7, raceId: 'race-1', userId: 'u', username: 'runner1', author: '山野跑者', rating: 4, content: '不错', status: 'hidden', createdAt: 'a', updatedAt: 'c' } } }
  const hidden = await reviews.setReviewHidden(7, true)
  assert.deepEqual(calls.at(-1), ['/api/v1/admin/reviews/7/hide', 'POST', JSON.stringify({ hidden: true })])
  assert.equal(hidden.status, 'hidden')
  response = { ok: true, status: 200, body: { reviews: [], total: 0, publishedCount: 2, hiddenCount: 1, limit: 20, offset: 0 } }
  const admin = await reviews.fetchAdminReviews({ status: 'published', limit: 20, offset: 0 })
  assert.equal(calls.at(-1)[0], '/api/v1/admin/reviews?status=published&limit=20&offset=0')
  assert.equal(admin.publishedCount, 2)
  delete globalThis.fetch
})

// ---------- 完赛心得（MyRaceDetail） ----------

function loadReviewSection(fakes = {}) {
  const raw = src('src/components/RaceResultStats.jsx')
  const body = raw.replace(/^import[\s\S]*?from ['"][^'"]+['"]\s*$/gm, '').replace(/^export function /gm, 'function ')
  const code = transformSync(body, { loader: 'jsx' }).code
  const names = ['React', 'useEffect', 'useRef', 'useState', 'getResultStats', 'percentileBasisLabel', 'fetchRaceReviews', 'saveMyReview', 'deleteMyReview', 'formatReviewDate', 'ConfirmDialog']
  const vals = [
    React, React.useEffect, React.useRef, React.useState,
    async () => { throw Error('unused') }, () => '', reviews.fetchRaceReviews, reviews.saveMyReview, reviews.deleteMyReview,
    reviews.formatReviewDate, ConfirmDialog, ...[],
  ]
  if (fakes.fetchRaceReviews) vals[6] = fakes.fetchRaceReviews
  if (fakes.saveMyReview) vals[7] = fakes.saveMyReview
  if (fakes.deleteMyReview) vals[8] = fakes.deleteMyReview
  return new Function(...names, `${code}; return { RaceReviewSection, RaceReviews }`)(...vals)
}

async function mount(t, Component, props) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const root = createRoot(dom.window.document.getElementById('root'))
  await act(async () => { root.render(React.createElement(Component, props)) })
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
  })
  return {
    dom, doc: dom.window.document,
    rerender: async (nextProps) => {
      await act(async () => { root.render(React.createElement(Component, nextProps)) })
    },
    flush: async () => { await act(async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve() }) },
    click: async (node) => { await act(async () => { node.click() }) },
    setValue: async (node, value) => {
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value').set
        setter.call(node, value)
        node.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
      })
    },
  }
}

test('MyRaceDetail 挂载位置：完赛心得在「我的成绩」之后、成绩卡内显示本人百分位（仅带 raceId 的查看态记录）', () => {
  const detail = src('src/pages/MyRaceDetail.jsx')
  assert.match(detail, /import \{ PersonalPercentile, RaceReviewSection \} from '\.\.\/components\/RaceResultStats'/)
  // 百分位：查看态卡片内、record.raceId 存在且带记录组别
  assert.match(detail, /\{record\.raceId && \(\s*<PersonalPercentile raceId=\{record\.raceId\} group=\{record\.groupName \|\| ''\} \/>\s*\)\}/)
  assert.match(detail, /personal-result-card personal-result-card-editing[\s\S]*?<\/li>/)
  // 心得区块：同一 RaceResults 内、成绩列表之后、登录后才渲染
  const resultsSection = detail.slice(detail.indexOf('function RaceResults'), detail.indexOf('function RacePhotos'))
  const mountIndex = resultsSection.indexOf('<RaceReviewSectionMount')
  assert.ok(mountIndex > resultsSection.indexOf('personal-result-list'))
  assert.match(resultsSection, /\{!session\.loading && isLoggedIn && !loading && !error && \(\s*<div className="personal-review-mount">\s*<RaceReviewSectionMount raceId=\{item\.raceId\} results=\{results\} \/>/)
  // 仅 status==='finished' 的本人成绩才算完赛资格
  assert.match(detail, /const hasFinished = \(Array\.isArray\(results\) \? results : \[\]\)\.some\(\(record\) => record\.status === 'finished'\)/)
  assert.match(detail, /<RaceReviewSection raceId=\{raceId\} canWrite hasFinished=\{hasFinished\} \/>/)
  // 未登录时不渲染完赛心得
  assert.match(detail, /\{!session\.loading && isLoggedIn && !loading && !error && \(/)
})

test('完赛心得：无完赛成绩时只显示说明，不显示评分表单', async (t) => {
  const { RaceReviewSection } = loadReviewSection({
    fetchRaceReviews: async () => reviews.normalizeReviewList({ raceId: 'race-1', summary: { average: null, count: 0, distribution: {} }, reviews: [], myReview: null, total: 0, limit: 1, offset: 0, hasMore: false }),
  })
  const { doc } = await mount(t, RaceReviewSection, { raceId: 'race-1', canWrite: true, hasFinished: false })
  assert.match(doc.body.textContent, /在该赛事有完赛成绩后可评价/)
  assert.equal(doc.querySelector('.race-review-form'), null)
})

test('完赛心得：评分选择 + 字数计数 + 1000 上限 + 发布调用 PUT 并刷新区块', async (t) => {
  let myReview = null
  const saves = []
  const { RaceReviewSection } = loadReviewSection({
    fetchRaceReviews: async () => reviews.normalizeReviewList({
      raceId: 'race-1', summary: { average: myReview ? 4.5 : null, count: myReview ? 1 : 0, distribution: {} },
      reviews: [], myReview, total: myReview ? 1 : 0, limit: 1, offset: 0, hasMore: false,
    }),
    saveMyReview: async (raceId, body) => { saves.push([raceId, body]); myReview = { id: 11, ...body, status: 'published', createdAt: 'x', updatedAt: 'y' }; return { review: myReview, created: true } },
  })
  const ui = await mount(t, RaceReviewSection, { raceId: 'race-1', canWrite: true, hasFinished: true })
  const stars = [...ui.doc.querySelectorAll('.review-star')]
  assert.equal(stars.length, 5)
  assert.equal(stars[0].getAttribute('aria-label'), '评分 1 星')
  assert.equal(stars[3].getAttribute('aria-label'), '评分 4 星')
  assert.equal(stars[3].getAttribute('role'), 'radio')
  const textarea = ui.doc.querySelector('.race-review-textarea')
  assert.equal(textarea.getAttribute('maxlength'), '1000')
  assert.match(ui.doc.body.textContent, /0 \/ 1000/)
  // 未选评分直接提交 → 本地校验提示，不调用接口
  await ui.click([...ui.doc.querySelectorAll('button')].find((b) => b.textContent.includes('发布心得')))
  assert.match(ui.doc.body.textContent, /请选择 1 至 5 星评分/)
  assert.equal(saves.length, 0)
  await ui.click(stars[3])
  assert.equal(stars[3].getAttribute('aria-checked'), 'true')
  await ui.setValue(textarea, '赛道风景很好')
  assert.match(ui.doc.body.textContent, /6 \/ 1000/)
  await ui.click([...ui.doc.querySelectorAll('button')].find((b) => b.textContent.includes('发布心得')))
  await ui.flush()
  assert.deepEqual(saves, [['race-1', { rating: 4, content: '赛道风景很好' }]])
  // 保存后刷新：展示已写心得并提供修改/删除
  assert.match(ui.doc.body.textContent, /赛道风景很好/)
  assert.ok([...ui.doc.querySelectorAll('button')].find((b) => b.textContent.trim() === '修改'))
  assert.ok([...ui.doc.querySelectorAll('button')].find((b) => b.textContent.trim() === '删除'))
})

test('完赛心得：已存在的心得可修改（进入编辑态并再次 PUT），隐藏态显示「已隐藏，仅本人可见」', async (t) => {
  let myReview = { id: 11, rating: 2, content: '第一次评价', status: 'hidden', createdAt: 'x', updatedAt: 'y' }
  const saves = []
  const { RaceReviewSection } = loadReviewSection({
    fetchRaceReviews: async () => reviews.normalizeReviewList({ raceId: 'race-1', summary: { average: null, count: 0, distribution: {} }, reviews: [], myReview, total: 0, limit: 1, offset: 0, hasMore: false }),
    saveMyReview: async (raceId, body) => { saves.push(body); myReview = { ...myReview, ...body }; return { review: myReview, created: false } },
  })
  const ui = await mount(t, RaceReviewSection, { raceId: 'race-1', canWrite: true, hasFinished: true })
  assert.match(ui.doc.body.textContent, /已隐藏，仅本人可见/)
  assert.match(ui.doc.body.textContent, /第一次评价/)
  await ui.click([...ui.doc.querySelectorAll('button')].find((b) => b.textContent.trim() === '修改'))
  const stars = [...ui.doc.querySelectorAll('.review-star')]
  assert.equal(stars[1].getAttribute('aria-checked'), 'true')
  await ui.click(stars[4])
  await ui.setValue(ui.doc.querySelector('.race-review-textarea'), '修改后的评价')
  await ui.click([...ui.doc.querySelectorAll('button')].find((b) => b.textContent.includes('保存修改')))
  await ui.flush()
  assert.deepEqual(saves, [{ rating: 5, content: '修改后的评价' }])
  assert.match(ui.doc.body.textContent, /修改后的评价/)
  // 编辑后仍保留隐藏态提示（隐藏状态不由前端改动）
  assert.match(ui.doc.body.textContent, /已隐藏，仅本人可见/)
})

test('完赛心得：删除需确认对话框，确认后 DELETE 并刷新', async (t) => {
  let myReview = { id: 11, rating: 5, content: '待删除', status: 'published', createdAt: 'x', updatedAt: 'y' }
  const deletes = []
  const { RaceReviewSection } = loadReviewSection({
    fetchRaceReviews: async () => reviews.normalizeReviewList({ raceId: 'race-1', summary: { average: null, count: 0, distribution: {} }, reviews: [], myReview, total: 0, limit: 1, offset: 0, hasMore: false }),
    deleteMyReview: async (raceId) => { deletes.push(raceId); myReview = null; return true },
  })
  const ui = await mount(t, RaceReviewSection, { raceId: 'race-1', canWrite: true, hasFinished: true })
  await ui.click([...ui.doc.querySelectorAll('button')].find((b) => b.textContent.trim() === '删除'))
  const dialog = ui.doc.querySelector('[role="alertdialog"]')
  assert.ok(dialog)
  assert.match(dialog.textContent, /删除这条完赛心得/)
  assert.equal(deletes.length, 0)
  const confirm = [...dialog.querySelectorAll('button')].find((b) => b.textContent.includes('确认删除'))
  await ui.click(confirm)
  await ui.flush()
  assert.deepEqual(deletes, ['race-1'])
  assert.equal(Boolean(ui.doc.querySelector('[role="alertdialog"]')), false)
  // 删除后回到可发布表单
  assert.ok(ui.doc.querySelector('.race-review-form'))
})

test('完赛心得：后端 422 错误（无资格/敏感词）原样展示在表单内', async (t) => {
  const messages = ['只有在该赛事有完赛成绩后才能评价。', '内容包含不当用语，请修改后再提交。']
  for (const message of messages) {
    const { RaceReviewSection } = loadReviewSection({
      fetchRaceReviews: async () => reviews.normalizeReviewList({ raceId: 'race-1', summary: { average: null, count: 0, distribution: {} }, reviews: [], myReview: null, total: 0, limit: 1, offset: 0, hasMore: false }),
      saveMyReview: async () => { throw Object.assign(new Error(message), { status: 422 }) },
    })
    const ui = await mount(t, RaceReviewSection, { raceId: 'race-1', canWrite: true, hasFinished: true })
    await ui.click(ui.doc.querySelectorAll('.review-star')[4])
    await ui.setValue(ui.doc.querySelector('.race-review-textarea'), '内容')
    await ui.click([...ui.doc.querySelectorAll('button')].find((b) => b.textContent.includes('发布心得')))
    await ui.flush()
    const alert = ui.doc.querySelector('.personal-review-panel .field-error[role="alert"]')
    assert.ok(alert, `应展示后端错误：${message}`)
    assert.equal(alert.textContent, message)
  }
})

// ---------- 公开「跑者评分」区（RaceDetail） ----------

function reviewListPayload(overrides = {}) {
  return reviews.normalizeReviewList({
    raceId: 'race-1',
    summary: { average: 4.3, count: 12, distribution: { '1': 0, '2': 1, '3': 1, '4': 4, '5': 6 } },
    reviews: [
      { id: 1, rating: 5, content: '赛道很棒', author: '山野跑者', createdAt: '2026-05-02T00:00:00.000Z', updatedAt: '2026-05-02T00:00:00.000Z', mine: false },
      { id: 2, rating: 4, content: '补给不错', author: '跑**者', createdAt: '2026-05-01T00:00:00.000Z', updatedAt: '2026-05-01T00:00:00.000Z', mine: true },
    ],
    myReview: null, total: 12, limit: 10, offset: 0, hasMore: true,
    ...overrides,
  })
}

test('RaceDetail 跑者评分：均分（1 位小数）、条数、星级、1..5 分布、列表与「我的评价」标记', async (t) => {
  const calls = []
  const { RaceReviews } = loadReviewSection({
    fetchRaceReviews: async (raceId, params) => { calls.push([raceId, params]); return reviewListPayload() },
  })
  const ui = await mount(t, RaceReviews, { raceId: 'race-1' })
  assert.deepEqual(calls[0], ['race-1', { limit: 10, offset: 0 }])
  const panel = ui.doc.querySelector('.race-reviews-panel[aria-label="跑者评分"]')
  assert.ok(panel)
  assert.match(panel.querySelector('h2').textContent, /跑者评分/)
  assert.match(panel.textContent, /站内跑者完赛后提交的评分与心得/)
  assert.match(panel.textContent, /与「推荐星级」（编辑推荐）无关/)
  assert.match(panel.querySelector('.race-reviews-average-value').textContent, /4\.3/)
  assert.match(panel.textContent, /共 12 条评价/)
  const distRows = [...panel.querySelectorAll('.race-reviews-distribution-row')]
  assert.equal(distRows.length, 5)
  assert.match(distRows[0].textContent, /5 星/)
  assert.match(distRows[0].textContent, /6 条/)
  assert.match(distRows[4].textContent, /1 星/)
  assert.match(distRows[4].textContent, /0 条/)
  const items = [...panel.querySelectorAll('.race-review-item')]
  assert.equal(items.length, 2)
  assert.match(items[0].textContent, /山野跑者/)
  assert.match(items[0].textContent, /赛道很棒/)
  assert.match(items[0].textContent, /2026-05-02/)
  assert.match(items[1].textContent, /我的评价/)
  // 公开区不含他人隐私字段名渲染
  assert.doesNotMatch(panel.textContent, /userId|username/)
  // 分栏：评分区内不出现编辑推荐星级组件
  assert.equal(panel.querySelector('.recommendation-rating'), null)
})

test('RaceDetail 跑者评分：加载更多按 offset 追加列表，失败展示错误并可重试', async (t) => {
  const calls = []
  let secondFails = true
  const { RaceReviews } = loadReviewSection({
    fetchRaceReviews: async (raceId, params) => {
      calls.push(params)
      if (params.offset > 0 && secondFails) throw new Error('加载更多失败')
      if (params.offset > 0) {
        return reviewListPayload({
          reviews: [{ id: 3, rating: 3, content: '第三页', author: '跑者丙', createdAt: '2026-04-01T00:00:00.000Z', updatedAt: '2026-04-01T00:00:00.000Z', mine: false }],
          total: 3, limit: 10, offset: 2, hasMore: false,
        })
      }
      return reviewListPayload()
    },
  })
  const ui = await mount(t, RaceReviews, { raceId: 'race-1' })
  const more = [...ui.doc.querySelectorAll('button')].find((b) => b.textContent.includes('加载更多评价'))
  assert.ok(more)
  await ui.click(more)
  await ui.flush()
  assert.deepEqual(calls[1], { limit: 10, offset: 2 })
  assert.match(ui.doc.querySelector('.race-reviews-panel').textContent, /加载更多失败/)
  // 重试成功后追加，且不再有「加载更多」
  secondFails = false
  await ui.click([...ui.doc.querySelectorAll('button')].find((b) => b.textContent.includes('加载更多评价')))
  await ui.flush()
  assert.match(ui.doc.querySelector('.race-reviews-panel').textContent, /第三页/)
  assert.equal(Boolean([...ui.doc.querySelectorAll('button')].find((b) => b.textContent.includes('加载更多评价'))), false)
})

test('RaceDetail 跑者评分：切换赛事后，旧赛事挂起的「加载更多」不污染新列表且不遗留 loading 状态', async (t) => {
  let resolveOldMore
  const signals = []
  const { RaceReviews } = loadReviewSection({
    fetchRaceReviews: (raceId, params, signal) => {
      signals.push({ raceId, params, signal })
      if (raceId === 'race-old' && params.offset > 0) {
        return new Promise((resolve) => { resolveOldMore = resolve })
      }
      if (raceId === 'race-new') {
        return Promise.resolve(reviewListPayload({
          reviews: [{ id: 21, rating: 4, content: '新赛事评价', author: '跑者新', createdAt: '2026-05-01T00:00:00.000Z', updatedAt: '2026-05-01T00:00:00.000Z', mine: false }],
          total: 11, limit: 10, offset: 0, hasMore: true,
        }))
      }
      return Promise.resolve(reviewListPayload())
    },
  })
  const ui = await mount(t, RaceReviews, { raceId: 'race-old' })
  await ui.click([...ui.doc.querySelectorAll('button')].find((b) => b.textContent.includes('加载更多评价')))
  // 旧赛事翻页请求仍挂起时切换到新赛事
  await ui.rerender({ raceId: 'race-new' })
  await ui.flush()
  const oldMore = signals.find((item) => item.raceId === 'race-old' && item.params.offset > 0)
  assert.ok(oldMore)
  assert.equal(oldMore.signal.aborted, true, '切赛事时旧「加载更多」应被中止')
  assert.match(ui.doc.querySelector('.race-reviews-panel').textContent, /新赛事评价/)
  // 旧请求随后返回，也不得污染新赛事列表或残留错误
  if (resolveOldMore) {
    resolveOldMore(reviewListPayload({
      raceId: 'race-old',
      reviews: [{ id: 99, rating: 1, content: '旧赛事泄漏评价', author: '跑者旧', createdAt: '2026-05-01T00:00:00.000Z', updatedAt: '2026-05-01T00:00:00.000Z', mine: false }],
      total: 11, limit: 10, offset: 10, hasMore: false,
    }))
  }
  await ui.flush()
  const panel = ui.doc.querySelector('.race-reviews-panel')
  assert.doesNotMatch(panel.textContent, /旧赛事泄漏评价/)
  assert.match(panel.textContent, /新赛事评价/)
  const newMoreButton = [...ui.doc.querySelectorAll('button')].find((b) => b.textContent.includes('加载更多评价'))
  assert.ok(newMoreButton)
  assert.equal(newMoreButton.disabled, false, '切换赛事后旧请求的 finally 不应影响新赛事按钮状态')
})

test('RaceDetail 跑者评分：无评价显示空态「暂无跑者评分」；加载失败展示 alert', async (t) => {
  const empty = loadReviewSection({
    fetchRaceReviews: async () => reviewListPayload({ reviews: [], summary: { average: null, count: 0, distribution: {} }, total: 0, hasMore: false }),
  })
  const a = await mount(t, empty.RaceReviews, { raceId: 'race-1' })
  assert.match(a.doc.body.textContent, /暂无跑者评分/)
  const failed = loadReviewSection({ fetchRaceReviews: async () => { throw new Error('评分服务不可用') } })
  const b = await mount(t, failed.RaceReviews, { raceId: 'race-1' })
  const alert = b.doc.querySelector('.race-reviews-panel [role="alert"]')
  assert.ok(alert)
  assert.match(alert.textContent, /评分服务不可用/)
})

test('RaceDetail 与 MyRaceDetail：跑者评分与编辑推荐星级分栏且互不影响（静态契约）', () => {
  const detail = src('src/pages/RaceDetail.jsx')
  // 编辑推荐星级仍只来自 race.recommendationStars，位于 hero-top，未被替换或合并
  assert.match(detail, /<RecommendationRating value=\{race\.recommendationStars\} stamp \/>/)
  // 跑者评分是独立组件、独立面板，不读写 recommendationStars
  const stats = src('src/components/RaceResultStats.jsx')
  assert.doesNotMatch(stats, /recommendationStars|RecommendationRating/)
  assert.match(stats, /className="panel race-reviews-panel" aria-label="跑者评分"/)
  assert.match(stats, /站内跑者完赛后提交的评分与心得（先发后审），与「推荐星级」（编辑推荐）无关。/)
  // 两个区块在页面中相邻但分属不同 panel；分布卡与评分卡标题不同
  assert.match(detail, /<RaceResultStats raceId=\{race\.id\} group=\{selectedGroups\[0\] \|\| ''\} loggedIn=\{Boolean\(session\?\.username\)\} \/>\s*<RaceReviews raceId=\{race\.id\} \/>/)
  assert.match(stats, /<h2>同场成绩分布<\/h2>/)
  assert.match(stats, /<h2>跑者评分<\/h2>/)
  // 管理端推荐星级逻辑未改动（admin 仍用 RecommendationRating；reviews 管理页不触碰推荐星级）
  const adminReviews = src('admin/Reviews.jsx')
  assert.doesNotMatch(adminReviews, /recommendationStars|RecommendationRating/)
  assert.match(adminReviews, /不影响赛事列表的「推荐星级」（编辑推荐）/)
  const maintenance = src('admin/DataMaintenance.jsx')
  assert.match(maintenance, /<RecommendationRating value=\{r\.recommendationStars\} \/>/)
})

// ---------- 管理端 /admin/reviews ----------

function loadAdminReviews() {
  const body = strip('admin/Reviews.jsx')
  const Icon = () => null
  const Dropdown = ({ value, options = [], onChange, ariaLabel, disabled }) => React.createElement(
    'select',
    {
      'aria-label': ariaLabel, value, disabled,
      onChange: (event) => onChange?.(event.target.value),
    },
    options.map((option) => React.createElement('option', { key: option.value, value: option.value }, option.label)),
  )
  const Link = ({ to, children, ...rest }) => React.createElement('a', { href: to, ...rest }, children)
  const names = [
    'React', 'useEffect', 'useState', 'useRef', 'Link', 'Dropdown', 'ConfirmDialog', 'Pagination',
    'ADMIN_REVIEW_STATUS_OPTIONS', 'REVIEW_STATUS_LABELS', 'fetchAdminReviews', 'setReviewHidden',
    'formatAccountCreated', 'IconEdit', 'IconRefresh', 'IconStar',
  ]
  const vals = [
    React, React.useEffect, React.useState, React.useRef, Link, Dropdown, ConfirmDialog, Pagination,
    reviews.ADMIN_REVIEW_STATUS_OPTIONS, reviews.REVIEW_STATUS_LABELS, reviews.fetchAdminReviews, reviews.setReviewHidden,
    accountApi.formatAccountCreated, Icon, Icon, Icon,
  ]
  return new Function(...names, `${body}; return Reviews`)(...vals)
}
const Reviews = loadAdminReviews()

const adminReviewRows = [
  { id: 12, raceId: 'race-1', raceName: '测试越野赛', userId: 'u-1', username: 'runner1', author: '山野跑者', rating: 5, content: '第一条评价'.repeat(20), status: 'published', createdAt: '2026-05-01T00:00:00.000Z', updatedAt: '2026-05-02T00:00:00.000Z' },
  { id: 13, raceId: 'race-2', raceName: '另一场赛事', userId: 'u-2', username: 'runner2', author: 'run**2', rating: 2, content: '内容被隐藏', status: 'hidden', createdAt: '2026-05-03T00:00:00.000Z', updatedAt: '2026-05-04T00:00:00.000Z' },
]

async function mountAdminReviews(t, options = {}) {
  const calls = []
  const { fetchAdminReviews, setReviewHidden } = options
  const raw = src('admin/Reviews.jsx')
  const body = strip('admin/Reviews.jsx')
  const Icon = () => null
  const Dropdown = ({ value, options: opts = [], onChange, ariaLabel, disabled }) => React.createElement(
    'select',
    { 'aria-label': ariaLabel, value, disabled, onChange: (event) => onChange?.(event.target.value) },
    opts.map((option) => React.createElement('option', { key: option.value, value: option.value }, option.label)),
  )
  const Link = ({ to, children, ...rest }) => React.createElement('a', { href: to, ...rest }, children)
  const names = ['React', 'useEffect', 'useState', 'useRef', 'Link', 'Dropdown', 'ConfirmDialog', 'Pagination', 'ADMIN_REVIEW_STATUS_OPTIONS', 'REVIEW_STATUS_LABELS', 'fetchAdminReviews', 'setReviewHidden', 'formatAccountCreated', 'IconEdit', 'IconRefresh', 'IconStar']
  const vals = [
    React, React.useEffect, React.useState, React.useRef, Link, Dropdown, ConfirmDialog, Pagination,
    reviews.ADMIN_REVIEW_STATUS_OPTIONS, reviews.REVIEW_STATUS_LABELS,
    async (params) => { calls.push(['list', params]); return (fetchAdminReviews || (async () => ({ reviews: adminReviewRows, total: 2, publishedCount: 1, hiddenCount: 1, limit: 20, offset: 0 })))(params) },
    async (id, hidden) => { calls.push(['hide', id, hidden]); return setReviewHidden ? setReviewHidden(id, hidden) : { id, status: hidden ? 'hidden' : 'published' } },
    accountApi.formatAccountCreated, Icon, Icon, Icon,
  ]
  const Component = new Function(...names, `${body}; return Reviews`)(...vals)
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/admin/reviews' })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  const root = createRoot(dom.window.document.getElementById('root'))
  await act(async () => { root.render(React.createElement(Component)) })
  await act(async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve() })
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
  })
  return {
    doc: dom.window.document, dom, calls, raw,
    flush: async () => { await act(async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve() }) },
    click: async (node) => { await act(async () => { node.click() }) },
    change: async (node, value) => {
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, 'value').set
        setter.call(node, value)
        node.dispatchEvent(new dom.window.Event('change', { bubbles: true }))
      })
    },
  }
}

test('/admin/reviews 路由、导航与账号菜单注册', () => {
  const adminApp = src('src/admin/AdminApp.jsx')
  assert.match(adminApp, /import Reviews from '\.\.\/\.\.\/admin\/Reviews'/)
  assert.match(adminApp, /<Route path="reviews" element=\{<Reviews \/>\} \/>/)
  assert.match(adminApp, /to="\/admin\/reviews"/)
  assert.match(adminApp, /current = '评价管理'/)
  assert.match(adminApp, /<span>评价管理<\/span>/)
  // 账号菜单项计数同步（6 项：赛事广场 / 修改密码 / AI 导入密钥 / 账号管理 / 评价管理 / 退出登录）
  assert.match(adminApp, /const ACCOUNT_MENU_ITEMS = 6/)
  const main = src('admin/main.jsx')
  assert.match(main, /path="\/admin\/\*"/)
})

test('/admin/reviews：列表渲染赛事名/作者/评分/截断内容/状态/时间，统计 total/publishedCount/hiddenCount', async (t) => {
  const ui = await mountAdminReviews(t)
  assert.deepEqual(ui.calls[0], ['list', { status: '', limit: 20, offset: 0 }])
  const rows = [...ui.doc.querySelectorAll('tbody tr')]
  assert.equal(rows.length, 2)
  assert.match(rows[0].textContent, /测试越野赛/)
  assert.match(rows[0].textContent, /山野跑者/)
  assert.match(rows[0].textContent, /runner1/)
  assert.match(rows[0].querySelector('.review-rating').getAttribute('aria-label'), /5 星/)
  assert.match(rows[0].textContent, /已发布/)
  assert.match(rows[1].textContent, /已隐藏/)
  assert.match(rows[1].textContent, /另一场赛事/)
  // 长内容截断，可展开
  const expand = [...rows[0].querySelectorAll('button')].find((b) => b.textContent.includes('展开'))
  assert.ok(expand)
  assert.match(rows[0].querySelector('.review-content').textContent, /…/)
  await ui.click(expand)
  assert.equal(rows[0].querySelector('.review-content').textContent.includes('…'), false)
  // 赛事名链接到编辑页
  const raceLink = rows[0].querySelector('a')
  assert.equal(raceLink.getAttribute('href'), '/admin/races/new?edit=race-1')
  // 分页与统计文案
  const text = ui.doc.body.textContent
  assert.match(text, /共 2 条 · 已发布 1 · 已隐藏 1/)
})

test('/admin/reviews：状态筛选下拉传 status 并重置 offset', async (t) => {
  const ui = await mountAdminReviews(t)
  const select = ui.doc.querySelector('select[aria-label="评价状态"]')
  assert.ok(select)
  await ui.change(select, 'hidden')
  await ui.flush()
  assert.deepEqual(ui.calls.at(-1), ['list', { status: 'hidden', limit: 20, offset: 0 }])
  await ui.change(select, 'published')
  await ui.flush()
  assert.deepEqual(ui.calls.at(-1), ['list', { status: 'published', limit: 30, offset: 0 }].map((x, i) => i === 1 ? { ...x, limit: 20 } : x).at(0) && ['list', { status: 'published', limit: 20, offset: 0 }])
})

test('/admin/reviews：隐藏需确认对话框，确认后 POST hide {hidden:true} 并刷新列表', async (t) => {
  const ui = await mountAdminReviews(t)
  const firstRow = ui.doc.querySelectorAll('tbody tr')[0]
  const hideButton = [...firstRow.querySelectorAll('button')].find((b) => b.textContent.trim() === '隐藏')
  assert.ok(hideButton)
  await ui.click(hideButton)
  const dialog = ui.doc.querySelector('[role="alertdialog"]')
  assert.ok(dialog)
  assert.match(dialog.textContent, /隐藏这条评价/)
  // 确认前不调用
  assert.equal(ui.calls.filter(([kind]) => kind === 'hide').length, 0)
  const listCallsBefore = ui.calls.filter(([kind]) => kind === 'list').length
  await ui.click([...dialog.querySelectorAll('button')].find((b) => b.textContent.includes('确认隐藏')))
  await ui.flush()
  assert.deepEqual(ui.calls.find(([kind]) => kind === 'hide'), ['hide', 12, true])
  // 刷新列表
  assert.ok(ui.calls.filter(([kind]) => kind === 'list').length > listCallsBefore)
  assert.match(ui.doc.body.textContent, /已隐藏「山野跑者」的评价/)
  assert.equal(Boolean(ui.doc.querySelector('[role="alertdialog"]')), false)
})

test('/admin/reviews：恢复调用 hide {hidden:false}；取消不调用', async (t) => {
  const ui = await mountAdminReviews(t)
  const hiddenRow = ui.doc.querySelectorAll('tbody tr')[1]
  const restore = [...hiddenRow.querySelectorAll('button')].find((b) => b.textContent.trim() === '恢复')
  await ui.click(restore)
  const dialog = ui.doc.querySelector('[role="alertdialog"]')
  assert.match(dialog.textContent, /恢复这条评价/)
  const cancel = [...dialog.querySelectorAll('button')].find((b) => b.textContent.includes('取消'))
  await ui.click(cancel)
  assert.equal(ui.calls.filter(([kind]) => kind === 'hide').length, 0)
  await ui.click(restore)
  await ui.click([...ui.doc.querySelector('[role="alertdialog"]').querySelectorAll('button')].find((b) => b.textContent.includes('确认恢复')))
  await ui.flush()
  assert.deepEqual(ui.calls.find(([kind]) => kind === 'hide'), ['hide', 13, false])
  assert.match(ui.doc.body.textContent, /已恢复/)
})

test('/admin/reviews：错误态展示（列表失败可重试、操作失败提示并保留列表）', async (t) => {
  let failList = true
  const ui = await mountAdminReviews(t, {
    fetchAdminReviews: async () => {
      if (failList) { failList = false; throw new Error('评价列表暂时不可用') }
      return { reviews: adminReviewRows, total: 2, publishedCount: 1, hiddenCount: 1, limit: 20, offset: 0 }
    },
  })
  const alert = [...ui.doc.querySelectorAll('[role="alert"]')].find((n) => /评价列表暂时不可用/.test(n.textContent))
  assert.ok(alert)
  const retry = [...alert.querySelectorAll('button')].find((b) => b.textContent.includes('重试'))
  await ui.click(retry)
  await ui.flush()
  assert.ok(ui.doc.querySelectorAll('tbody tr').length === 2)

  const failing = await mountAdminReviews(t, {
    setReviewHidden: async () => { throw Object.assign(new Error('需要管理员权限。'), { status: 403 }) },
  })
  await failing.click([...failing.doc.querySelectorAll('tbody tr')[0].querySelectorAll('button')].find((b) => b.textContent.trim() === '隐藏'))
  await failing.click([...failing.doc.querySelector('[role="alertdialog"]').querySelectorAll('button')].find((b) => b.textContent.includes('确认隐藏')))
  await failing.flush()
  assert.match(failing.doc.body.textContent, /需要管理员权限/)
  assert.equal(failing.doc.querySelector('[role="alertdialog"]'), null)
})

test('/admin/reviews：翻页加载时保留表格、表头与焦点，不滚动页面', async (t) => {
  const deferred = []
  const ui = await mountAdminReviews(t, {
    fetchAdminReviews: (params) => new Promise((resolve) => {
      deferred.push({
        params,
        resolve: () => resolve({
          reviews: params.offset > 0
            ? adminReviewRows.map((row) => ({ ...row, id: row.id + 100, author: `第二页-${row.author}` }))
            : adminReviewRows,
          total: 45, publishedCount: 40, hiddenCount: 5, limit: 20, offset: params.offset,
        }),
      })
    }),
  })
  deferred[0].resolve()
  await ui.flush()
  assert.equal(deferred[0].params.offset, 0)
  const region = ui.doc.querySelector('[aria-label="跑者评价表格，可横向滚动"]')
  const thead = region.querySelector('thead')
  const next = [...ui.doc.querySelectorAll('button')].find((b) => b.textContent === '下一页')
  next.focus()
  const scrollCalls = []
  globalThis.window.scrollTo = (...args) => scrollCalls.push(args)
  globalThis.window.Element.prototype.scrollIntoView = function scrollIntoView() {
    scrollCalls.push(['scrollIntoView'])
  }

  await ui.click(next)
  assert.equal(deferred.length, 2)
  assert.equal(deferred[1].params.offset, 20)
  const loadingRegion = ui.doc.querySelector('[aria-label="跑者评价表格，可横向滚动"]')
  assert.equal(loadingRegion, region)
  assert.equal(loadingRegion.querySelector('thead'), thead)
  assert.equal(loadingRegion.getAttribute('aria-busy'), 'true')
  assert.equal(next.disabled, false)
  assert.equal(ui.doc.activeElement, next)
  assert.match(ui.doc.body.textContent, /正在读取评价/)

  deferred[1].resolve()
  await ui.flush()
  assert.equal(ui.doc.querySelector('[aria-label="跑者评价表格，可横向滚动"] thead'), thead)
  assert.equal(region.getAttribute('aria-busy'), 'false')
  assert.match(ui.doc.body.textContent, /第二页-山野跑者/)
  assert.match(ui.doc.body.textContent, /第 2 \/ 3 页 · 共 45 条/)
  assert.equal(ui.doc.activeElement, next)
  assert.equal(scrollCalls.length, 0)
})

test('/admin/reviews：空态与分页（下一页/上一页 offset 变化，totalPages 文案）', async (t) => {
  const calls = []
  const ui = await mountAdminReviews(t, {
    fetchAdminReviews: async (params) => {
      calls.push(params)
      if (params.offset > 0) return { reviews: adminReviewRows, total: 45, publishedCount: 40, hiddenCount: 5, limit: 20, offset: 20 }
      return { reviews: adminReviewRows, total: 45, publishedCount: 40, hiddenCount: 5, limit: 20, offset: 0 }
    },
  })
  assert.match(ui.doc.body.textContent, /第 1 \/ 3 页 · 共 45 条/)
  const next = [...ui.doc.querySelectorAll('button')].find((b) => b.textContent === '下一页')
  await ui.click(next)
  await ui.flush()
  assert.deepEqual(calls.at(-1).offset, 20)
  assert.match(ui.doc.body.textContent, /第 2 \/ 3 页/)
  const empty = await mountAdminReviews(t, {
    fetchAdminReviews: async () => ({ reviews: [], total: 0, publishedCount: 0, hiddenCount: 0, limit: 20, offset: 0 }),
  })
  assert.match(empty.doc.body.textContent, /暂无跑者评价/)
})
