import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { fixture } from './fixture.mjs'
import {
  REVIEW_MAX_CONTENT,
  normalizeReviewInput,
  containsBlockedContent,
  maskUsername,
  publicAuthor,
  reviewAuthor,
} from './reviews.mjs'

const PORT = Number(process.env.REVIEWS_TEST_PORT || 18814)

async function boot(database, port = PORT) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
    env: { ...database.env, PORT: port },
    windowsHide: true,
  })
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => { throw Error('服务未启动') }),
  ])
  return child
}

async function stop(child) {
  if (child?.exitCode === null && child?.signalCode === null) {
    const done = once(child, 'exit')
    child.kill()
    await done
  }
}

function client(port = PORT) {
  const state = { cookie: '' }
  return {
    state,
    async call(path, method = 'GET', body, code = 200) {
      const res = await fetch('http://127.0.0.1:' + port + '/api/v1' + path, {
        method,
        headers: {
          origin: 'http://127.0.0.1:' + port,
          cookie: state.cookie,
          'Content-Type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      if (res.headers.has('set-cookie'))
        state.cookie = res.headers.get('set-cookie').split(';')[0]
      const value = await res.json()
      assert.equal(res.status, code, JSON.stringify(value))
      return value
    },
  }
}

test('口碑纯函数：输入归一化、敏感词过滤与作者名脱敏', () => {
  assert.equal(REVIEW_MAX_CONTENT, 1000)
  // normalizeReviewInput
  assert.deepEqual(normalizeReviewInput({ rating: 5, content: '  赛道很棒  ' }),
    { value: { rating: 5, content: '赛道很棒' } })
  assert.deepEqual(normalizeReviewInput({ rating: 1 }), { value: { rating: 1, content: '' } })
  assert.deepEqual(normalizeReviewInput({ rating: 3, content: null }), { value: { rating: 3, content: '' } })
  assert.deepEqual(normalizeReviewInput({ rating: 4, content: 'x'.repeat(1000) }),
    { value: { rating: 4, content: 'x'.repeat(1000) } })
  assert.deepEqual(normalizeReviewInput({ rating: 4, content: ' ' + 'x'.repeat(1000) + ' ' }),
    { value: { rating: 4, content: 'x'.repeat(1000) } })
  for (const rating of [0, 6, 2.5, '5', null, undefined, NaN])
    assert.deepEqual(normalizeReviewInput({ rating, content: 'ok' }),
      { error: '评分需为 1 至 5 星。' }, String(rating))
  assert.deepEqual(normalizeReviewInput({ rating: 4, content: 'x'.repeat(1001) }),
    { error: '心得内容不能超过 1000 个字符。' })
  assert.deepEqual(normalizeReviewInput({ rating: 4, content: 123 }),
    { error: '心得内容不能超过 1000 个字符。' })
  assert.deepEqual(normalizeReviewInput(null), { error: '评分需为 1 至 5 星。' })
  assert.deepEqual(normalizeReviewInput(undefined), { error: '评分需为 1 至 5 星。' })

  // containsBlockedContent：普通文本放行，敏感词/引流模式拦截
  assert.equal(containsBlockedContent('赛道风景很好，组织有序，明年再来！'), false)
  assert.equal(containsBlockedContent(''), false)
  for (const text of [
    '加我微信', '微 信 联系', '微\u200b信', '加微咨询', '加V', '加 v 聊', 'VX:abc',
    'wx 12345', 'QQ群', '代跑服务', '刷单', '二维码在这里', 'https://example.com/a',
    'www.example.org', 't.me/abc', '加我telegram', 'fuck this', '你是傻逼',
  ])
    assert.equal(containsBlockedContent(text), true, text)
  // 不误伤普通含字母词与「参加Value」等
  assert.equal(containsBlockedContent('参加Value 组别'), false)
  assert.equal(containsBlockedContent('abcqq'), false)
  assert.equal(containsBlockedContent('tgabc'), false)
  // 词表可配置
  assert.equal(containsBlockedContent('自定义', { words: ['自定义'], patterns: [] }), true)
  assert.equal(containsBlockedContent('自定义', { words: [], patterns: [] }), false)
  assert.equal(containsBlockedContent('普通文本', { words: [], patterns: [/普通/] }), true)

  // maskUsername
  assert.equal(maskUsername(''), '***')
  assert.equal(maskUsername(null), '***')
  assert.equal(maskUsername('a'), 'a***')
  assert.equal(maskUsername('ab'), 'a***')
  assert.equal(maskUsername('abc'), 'a***c')
  assert.equal(maskUsername('abcd'), 'a***d')
  assert.equal(maskUsername('abcde'), 'ab***de')
  assert.equal(maskUsername('山野跑者'), '山***者')
  assert.equal(maskUsername('😀😀😀'), '😀***😀')
  // publicAuthor
  assert.equal(publicAuthor('山野跑者', 'runner1'), '山野跑者')
  assert.equal(publicAuthor('  山野  ', 'runner1'), '山野')
  assert.equal(publicAuthor('', 'runner1'), 'ru***r1')
  assert.equal(publicAuthor('   ', 'runner1'), 'ru***r1')
  assert.equal(publicAuthor(null, 'ab'), 'a***')
  assert.equal(publicAuthor(undefined, 'abcde'), 'ab***de')
  // reviewAuthor：昵称等于用户名视为未设置，避免泄露账号名
  assert.equal(reviewAuthor('runner1', 'runner1'), 'ru***r1')
  assert.equal(reviewAuthor('RUNNER1', 'runner1'), 'ru***r1')
  assert.equal(reviewAuthor('山野跑者', 'runner1'), '山野跑者')
  assert.equal(reviewAuthor('', 'runner1'), 'ru***r1')
})

test('赛事口碑 API：公开列表、资格、一人一条、隐藏恢复、审计、删除、限频与级联', async (t) => {
  const database = await fixture()
  const child = await boot(database)
  t.after(async () => {
    await stop(child)
    await database.close()
  })
  const guest = client()
  const admin = client()
  const runner1 = client()
  const runner2 = client()
  const runner3 = client()

  const adminPassword = 'AdminPassphrase-2026!'
  await admin.call('/auth/setup', 'POST', { username: 'reviewadmin', password: adminPassword })
  const runnerPassword = 'RunnerPassword-2026!'
  await runner1.call('/auth/register', 'POST', {
    username: 'reviewrunner1', password: runnerPassword, confirmPassword: runnerPassword,
    nickname: '山野跑者', consent: true,
  }, 201)
  // 不填昵称 → 昵称默认等于用户名，公开列表仍须脱敏
  await runner2.call('/auth/register', 'POST', {
    username: 'reviewsrunner2', password: runnerPassword, confirmPassword: runnerPassword,
    consent: true,
  }, 201)
  await runner3.call('/auth/register', 'POST', {
    username: 'reviewsrunner3', password: runnerPassword, confirmPassword: runnerPassword,
    nickname: '限频跑者', consent: true,
  }, 201)
  const userRows = (await database.query(
    "SELECT id, username FROM users WHERE username IN ('reviewrunner1','reviewsrunner2','reviewsrunner3')"))
    .rows
  const ids = Object.fromEntries(userRows.map(r => [r.username, r.id]))

  for (const raceId of ['rev-race', 'rev-race2', 'rev-empty', 'rev-dnf', 'rev-rate', 'rev-cascade', 'rev-cascade2']) {
    await database.query(`INSERT INTO races(id,name,name_norm,race_type,status,event_date,location,description,deadline,source_name)
      VALUES($1,$2,lower($2),'trail','open','2099-01-01','杭州','描述','2098-12-01T00:00+08:00','人工录入')`,
    [raceId, '口碑赛事 ' + raceId])
  }
  await database.query(`INSERT INTO race_editor(race_id,version,hidden,review_status,recommendation_stars)
    VALUES('rev-race2',1,false,'reviewed',4)`)

  async function addResult(userId, raceId, status = 'finished') {
    await database.query(`INSERT INTO race_results(user_id,race_id,race_name,status,net_time)
      VALUES($1,$2,'口碑赛事','${status}',${status === 'finished' ? "interval '1 hour'" : 'NULL'})`,
    [userId, raceId])
  }
  await addResult(ids.reviewrunner1, 'rev-race')
  await addResult(ids.reviewrunner1, 'rev-race2')
  await addResult(ids.reviewrunner1, 'rev-cascade')
  await addResult(ids.reviewsrunner2, 'rev-race2')
  // runner2 在 rev-race 只有 dnf；rev-dnf 只有 dnf；runner3 仅在 rev-rate 完赛
  await addResult(ids.reviewsrunner2, 'rev-race', 'dnf')
  await addResult(ids.reviewsrunner2, 'rev-dnf', 'dnf')
  await addResult(ids.reviewsrunner3, 'rev-rate')

  // ---- 公开列表：空赛事、鉴权、查询校验、赛事不存在 ----
  const empty = await guest.call('/races/rev-empty/reviews')
  assert.deepEqual(empty, {
    raceId: 'rev-empty',
    summary: { average: null, count: 0, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } },
    reviews: [],
    myReview: null,
    total: 0,
    limit: 10,
    offset: 0,
    hasMore: false,
  })
  assert.deepEqual(Object.keys(empty.summary.distribution).sort(), ['1', '2', '3', '4', '5'])
  assert.equal((await guest.call('/races/__missing__/reviews', 'GET', undefined, 404)).error, '赛事不存在')
  await guest.call('/races/rev-empty/reviews?limit=0', 'GET', undefined, 422)
  await guest.call('/races/rev-empty/reviews?limit=51', 'GET', undefined, 422)
  await guest.call('/races/rev-empty/reviews?limit=abc', 'GET', undefined, 422)
  await guest.call('/races/rev-empty/reviews?offset=-1', 'GET', undefined, 422)
  await guest.call('/races/rev-empty/reviews', 'POST', {}, 405)

  // ---- 写入鉴权、输入校验顺序、点评资格 ----
  await guest.call('/races/rev-race/review', 'PUT', { rating: 5, content: '好' }, 401)
  await guest.call('/races/rev-race/review', 'DELETE', undefined, 401)
  await runner1.call('/races/__missing__/review', 'PUT', { rating: 0 }, 404)
  for (const rating of [0, 6, 2.5, '5'])
    assert.equal((await runner1.call('/races/rev-race/review', 'PUT', { rating, content: 'ok' }, 422)).error,
      '评分需为 1 至 5 星。')
  assert.equal((await runner1.call('/races/rev-race/review', 'PUT',
    { rating: 4, content: '字'.repeat(1001) }, 422)).error, '心得内容不能超过 1000 个字符。')
  // 输入校验先于敏感词，敏感词先于资格
  assert.equal((await runner1.call('/races/rev-race/review', 'PUT',
    { rating: 0, content: '加我微信' }, 422)).error, '评分需为 1 至 5 星。')
  assert.equal((await runner1.call('/races/rev-race/review', 'PUT',
    { rating: 4, content: '加我微信' }, 422)).error, '内容包含不当用语，请修改后再提交。')
  assert.equal((await runner2.call('/races/rev-race/review', 'PUT',
    { rating: 4, content: '加我微信' }, 422)).error, '内容包含不当用语，请修改后再提交。')
  // 只有 dnf / 无记录 → 422
  assert.equal((await runner2.call('/races/rev-race/review', 'PUT',
    { rating: 4, content: '只有 dnf' }, 422)).error, '只有在该赛事有完赛成绩后才能评价。')
  assert.equal((await runner2.call('/races/rev-dnf/review', 'PUT',
    { rating: 4, content: '没有成绩' }, 422)).error, '只有在该赛事有完赛成绩后才能评价。')
  assert.equal((await runner1.call('/races/rev-dnf/review', 'PUT',
    { rating: 4, content: '没有成绩' }, 422)).error, '只有在该赛事有完赛成绩后才能评价。')

  // ---- 创建 / 一人一条 / 更新不改 status ----
  const created1 = await runner1.call('/races/rev-race/review', 'PUT',
    { rating: 5, content: '  赛道很赞，补给充足  ' })
  assert.equal(created1.created, true)
  assert.deepEqual(Object.keys(created1.review).sort(),
    ['content', 'createdAt', 'id', 'raceId', 'rating', 'status', 'updatedAt'])
  assert.equal(typeof created1.review.id, 'number')
  assert.equal(created1.review.raceId, 'rev-race')
  assert.equal(created1.review.rating, 5)
  assert.equal(created1.review.content, '赛道很赞，补给充足')
  assert.equal(created1.review.status, 'published')
  assert.ok(!Number.isNaN(Date.parse(created1.review.createdAt)))
  assert.ok(!Number.isNaN(Date.parse(created1.review.updatedAt)))
  const reviewId1 = created1.review.id

  const updated1 = await runner1.call('/races/rev-race/review', 'PUT',
    { rating: 4, content: '更新后的心得' })
  assert.equal(updated1.created, false)
  assert.equal(updated1.review.id, reviewId1)
  assert.equal(updated1.review.rating, 4)
  assert.equal(updated1.review.content, '更新后的心得')
  assert.equal(updated1.review.createdAt, created1.review.createdAt)
  assert.equal((await database.query(
    'SELECT count(*)::int AS n FROM race_reviews WHERE user_id=$1 AND race_id=$2',
    [ids.reviewrunner1, 'rev-race'])).rows[0].n, 1)

  // content 可空串（trim 后）
  const emptyContent = await runner1.call('/races/rev-race/review', 'PUT', { rating: 3 })
  assert.equal(emptyContent.review.content, '')
  await runner1.call('/races/rev-race/review', 'PUT', { rating: 4, content: '最终心得' })

  // ---- 公开列表：均分、分布、分页、排序、mine/myReview、隐私 ----
  // rev-race2：runner2 先写，runner1 后写
  const created2 = await runner2.call('/races/rev-race2/review', 'PUT',
    { rating: 2, content: '一般般' })
  assert.equal(created2.created, true)
  const created3 = await runner1.call('/races/rev-race2/review', 'PUT',
    { rating: 4, content: '不错' })
  assert.equal(created3.created, true)
  const reviewId2 = created2.review.id
  const reviewId3 = created3.review.id

  const listGuest = await guest.call('/races/rev-race2/reviews')
  assert.equal(listGuest.raceId, 'rev-race2')
  assert.deepEqual(listGuest.summary, {
    average: 3,
    count: 2,
    distribution: { 1: 0, 2: 1, 3: 0, 4: 1, 5: 0 },
  })
  assert.equal(listGuest.total, 2)
  assert.equal(listGuest.limit, 10)
  assert.equal(listGuest.offset, 0)
  assert.equal(listGuest.hasMore, false)
  assert.equal(listGuest.myReview, null)
  assert.deepEqual(listGuest.reviews.map(r => r.id), [reviewId3, reviewId2])
  assert.equal(listGuest.reviews[0].author, '山野跑者')
  // runner2 注册未填昵称 → 昵称等于用户名，展示脱敏用户名
  assert.equal(listGuest.reviews[1].author, 're***r2')
  for (const item of listGuest.reviews) {
    assert.deepEqual(Object.keys(item).sort(),
      ['author', 'content', 'createdAt', 'id', 'mine', 'rating', 'updatedAt'])
    assert.equal(item.mine, false)
  }
  for (let i = 1; i < listGuest.reviews.length; i++) {
    const prev = listGuest.reviews[i - 1]
    const curr = listGuest.reviews[i]
    assert.ok(prev.createdAt > curr.createdAt ||
      (prev.createdAt === curr.createdAt && prev.id > curr.id))
  }
  // 隐私：序列化后不含 userId / username / 其他个人字段
  const rawPublic = JSON.stringify(listGuest)
  assert.equal(rawPublic.includes(ids.reviewrunner1), false)
  assert.equal(rawPublic.includes(ids.reviewsrunner2), false)
  assert.equal(rawPublic.includes('reviewrunner1'), false)
  assert.equal(rawPublic.includes('reviewsrunner2'), false)
  assert.equal(/userId|username|email|displayName/.test(rawPublic), false)

  // 登录后的 mine / myReview
  const listR1 = await runner1.call('/races/rev-race2/reviews')
  assert.deepEqual(listR1.reviews.map(r => [r.id, r.mine]), [[reviewId3, true], [reviewId2, false]])
  assert.equal(listR1.myReview.id, reviewId3)
  assert.equal(listR1.myReview.rating, 4)
  assert.equal(listR1.myReview.status, 'published')
  assert.ok(!('author' in listR1.myReview))
  const listR2 = await runner2.call('/races/rev-race2/reviews')
  assert.deepEqual(listR2.reviews.map(r => [r.id, r.mine]), [[reviewId3, false], [reviewId2, true]])
  assert.equal(listR2.myReview.id, reviewId2)
  assert.equal(listR2.myReview.content, '一般般')
  // runner1 在 rev-race 也有点评，rev-race2 的 myReview 是各自的那条
  assert.equal((await runner1.call('/races/rev-race/reviews')).myReview.id, reviewId1)

  // 分页
  const page1 = await guest.call('/races/rev-race2/reviews?limit=1')
  assert.equal(page1.reviews.length, 1)
  assert.deepEqual(page1.reviews.map(r => r.id), [reviewId3])
  assert.equal(page1.total, 2)
  assert.equal(page1.limit, 1)
  assert.equal(page1.hasMore, true)
  const page2 = await guest.call('/races/rev-race2/reviews?limit=1&offset=1')
  assert.deepEqual(page2.reviews.map(r => r.id), [reviewId2])
  assert.equal(page2.offset, 1)
  assert.equal(page2.hasMore, false)
  const page3 = await guest.call('/races/rev-race2/reviews?limit=1&offset=2')
  assert.equal(page3.reviews.length, 0)
  assert.equal(page3.hasMore, false)

  // ---- 管理员列表权限与隐藏/恢复 ----
  await guest.call('/admin/reviews', 'GET', undefined, 401)
  await runner1.call('/admin/reviews', 'GET', undefined, 403)
  await guest.call(`/admin/reviews/${reviewId2}/hide`, 'POST', { hidden: true }, 401)
  await runner1.call(`/admin/reviews/${reviewId2}/hide`, 'POST', { hidden: true }, 403)
  await guest.call('/admin/audit-log', 'GET', undefined, 401)
  await runner1.call('/admin/audit-log', 'GET', undefined, 403)
  await guest.call('/admin/accounts', 'GET', undefined, 401)
  await runner1.call('/admin/accounts', 'GET', undefined, 403)

  const adminAll = await admin.call('/admin/reviews')
  assert.equal(adminAll.total, 3)
  assert.equal(adminAll.publishedCount, 3)
  assert.equal(adminAll.hiddenCount, 0)
  assert.equal(adminAll.limit, 20)
  assert.equal(adminAll.offset, 0)
  assert.deepEqual(adminAll.reviews.map(r => r.id).sort((a, b) => a - b),
    [reviewId1, reviewId2, reviewId3].sort((a, b) => a - b))
  const adminR2 = adminAll.reviews.find(r => r.id === reviewId2)
  assert.deepEqual(Object.keys(adminR2).sort(), [
    'author', 'content', 'createdAt', 'id', 'raceId', 'raceName', 'rating', 'status',
    'updatedAt', 'userId', 'username',
  ])
  assert.equal(adminR2.raceId, 'rev-race2')
  assert.equal(adminR2.raceName, '口碑赛事 rev-race2')
  assert.equal(adminR2.userId, ids.reviewsrunner2)
  assert.equal(adminR2.username, 'reviewsrunner2')
  assert.equal(adminR2.author, 're***r2')
  assert.equal(adminR2.status, 'published')
  assert.equal(adminR2.rating, 2)
  assert.equal(adminR2.content, '一般般')
  // 管理端按 updated_at DESC, id DESC
  for (let i = 1; i < adminAll.reviews.length; i++) {
    const prev = adminAll.reviews[i - 1]
    const curr = adminAll.reviews[i]
    assert.ok(prev.updatedAt > curr.updatedAt ||
      (prev.updatedAt === curr.updatedAt && prev.id > curr.id))
  }
  await admin.call('/admin/reviews?status=bogus', 'GET', undefined, 422)
  await admin.call('/admin/reviews?limit=0', 'GET', undefined, 422)
  await admin.call('/admin/reviews?limit=101', 'GET', undefined, 422)
  await admin.call('/admin/reviews?offset=-1', 'GET', undefined, 422)
  assert.equal((await admin.call('/admin/reviews?status=hidden')).total, 0)
  assert.equal((await admin.call('/admin/reviews?raceId=rev-race2')).total, 2)
  assert.equal((await admin.call('/admin/reviews?raceId=rev-race')).total, 1)

  // hide 校验
  await admin.call(`/admin/reviews/${reviewId2}/hide`, 'POST', {}, 422)
  assert.equal((await admin.call(`/admin/reviews/${reviewId2}/hide`, 'POST', { hidden: 'true' }, 422)).error,
    '请指定隐藏状态')
  assert.equal((await admin.call('/admin/reviews/999999/hide', 'POST', { hidden: true }, 404)).error,
    '评价不存在')
  assert.equal((await admin.call('/admin/reviews/abc/hide', 'POST', { hidden: true }, 404)).error,
    '评价不存在')

  const hidden = await admin.call(`/admin/reviews/${reviewId2}/hide`, 'POST', { hidden: true })
  assert.deepEqual(Object.keys(hidden.review).sort(), [
    'author', 'content', 'createdAt', 'id', 'raceId', 'rating', 'status', 'updatedAt',
    'userId', 'username',
  ])
  assert.equal(hidden.review.id, reviewId2)
  assert.equal(hidden.review.status, 'hidden')
  assert.equal(hidden.review.userId, ids.reviewsrunner2)
  assert.equal(hidden.review.username, 'reviewsrunner2')
  assert.equal(hidden.review.author, 're***r2')
  // 推荐星级不受影响
  assert.equal((await database.query(
    "SELECT recommendation_stars FROM race_editor WHERE race_id='rev-race2'")).rows[0].recommendation_stars, 4)

  // 隐藏后公开列表/统计不再包含；本人 myReview 仍可看到 hidden
  const publicAfterHide = await guest.call('/races/rev-race2/reviews')
  assert.equal(publicAfterHide.summary.count, 1)
  assert.equal(publicAfterHide.summary.average, 4)
  assert.deepEqual(publicAfterHide.summary.distribution, { 1: 0, 2: 0, 3: 0, 4: 1, 5: 0 })
  assert.deepEqual(publicAfterHide.reviews.map(r => r.id), [reviewId3])
  assert.equal(publicAfterHide.total, 1)
  const r2AfterHide = await runner2.call('/races/rev-race2/reviews')
  assert.equal(r2AfterHide.myReview.id, reviewId2)
  assert.equal(r2AfterHide.myReview.status, 'hidden')
  assert.equal(r2AfterHide.reviews.some(r => r.id === reviewId2), false)

  const adminHidden = await admin.call('/admin/reviews?status=hidden')
  assert.equal(adminHidden.total, 1)
  assert.equal(adminHidden.reviews[0].id, reviewId2)
  assert.equal(adminHidden.reviews[0].status, 'hidden')
  assert.equal(adminHidden.publishedCount, 2)
  assert.equal(adminHidden.hiddenCount, 1)
  const adminPublished = await admin.call('/admin/reviews?status=published')
  assert.equal(adminPublished.total, 2)
  assert.equal(adminPublished.publishedCount, 2)
  assert.equal(adminPublished.hiddenCount, 1)

  // 隐藏后本人编辑：保持 hidden，不改变记录数
  const editedHidden = await runner2.call('/races/rev-race2/review', 'PUT',
    { rating: 3, content: '隐藏后修改' })
  assert.equal(editedHidden.created, false)
  assert.equal(editedHidden.review.id, reviewId2)
  assert.equal(editedHidden.review.status, 'hidden')
  assert.equal(editedHidden.review.rating, 3)
  assert.equal(editedHidden.review.content, '隐藏后修改')
  assert.equal((await guest.call('/races/rev-race2/reviews')).total, 1)

  // 审计：review_hide
  const audit1 = await admin.call('/admin/audit-log')
  assert.ok(audit1.total >= 1)
  assert.equal(audit1.entries[0].action, 'review_hide')
  assert.equal(audit1.entries[0].actor, 'reviewadmin')
  assert.equal(audit1.entries[0].targetUserId, ids.reviewsrunner2)
  assert.equal(audit1.entries[0].targetUsername, 'reviewsrunner2')
  assert.deepEqual(audit1.entries[0].detail, { reviewId: reviewId2, raceId: 'rev-race2' })
  assert.equal(typeof audit1.entries[0].id, 'number')
  assert.ok(!Number.isNaN(Date.parse(audit1.entries[0].createdAt)))
  await admin.call('/admin/audit-log?limit=0', 'GET', undefined, 422)
  await admin.call('/admin/audit-log?limit=101', 'GET', undefined, 422)
  await admin.call('/admin/audit-log?offset=-1', 'GET', undefined, 422)

  // 恢复：公开可见 + review_restore 审计
  const restored = await admin.call(`/admin/reviews/${reviewId2}/hide`, 'POST', { hidden: false })
  assert.equal(restored.review.status, 'published')
  const publicAfterRestore = await guest.call('/races/rev-race2/reviews')
  assert.equal(publicAfterRestore.summary.count, 2)
  assert.equal(publicAfterRestore.summary.average, 3.5) // (4 + 3) / 2
  assert.deepEqual(publicAfterRestore.summary.distribution, { 1: 0, 2: 0, 3: 1, 4: 1, 5: 0 })
  assert.deepEqual(publicAfterRestore.reviews.map(r => r.id), [reviewId3, reviewId2])
  assert.equal(publicAfterRestore.reviews[1].content, '隐藏后修改')
  const audit2 = await admin.call('/admin/audit-log?limit=1')
  assert.equal(audit2.limit, 1)
  assert.equal(audit2.entries.length, 1)
  assert.equal(audit2.entries[0].action, 'review_restore')
  assert.deepEqual(audit2.entries[0].detail, { reviewId: reviewId2, raceId: 'rev-race2' })
  const auditPage = await admin.call('/admin/audit-log?limit=1&offset=1')
  assert.equal(auditPage.offset, 1)
  assert.equal(auditPage.entries[0].action, 'review_hide')
  assert.equal(auditPage.total, audit2.total)

  // ---- 删除：只能删自己的 ----
  const beforeDelete = await admin.call('/admin/reviews?raceId=rev-race')
  assert.equal(beforeDelete.total, 1)
  assert.equal((await runner2.call('/races/rev-race/review', 'DELETE', undefined, 404)).error, '评价不存在')
  assert.equal((await admin.call('/admin/reviews?raceId=rev-race')).total, 1)
  assert.deepEqual(await runner1.call('/races/rev-race/review', 'DELETE'), { deleted: true })
  assert.equal((await runner1.call('/races/rev-race/review', 'DELETE', undefined, 404)).error, '评价不存在')
  assert.equal(await database.query(
    'SELECT 1 FROM race_reviews WHERE user_id=$1 AND race_id=$2', [ids.reviewrunner1, 'rev-race'])
    .then(r => r.rows.length), 0)
  assert.equal((await runner1.call('/races/rev-empty/review', 'DELETE', undefined, 404)).error, '评价不存在')

  // ---- 限频：每用户 10 分钟 20 次成功写入，第 21 次 429；失败不计数、不串用户 ----
  for (let i = 0; i < 20; i += 1)
    await runner3.call('/races/rev-rate/review', 'PUT', { rating: 1 + (i % 5), content: '第' + i + '次' })
  const limited = await runner3.call('/races/rev-rate/review', 'PUT',
    { rating: 5, content: '第21次' }, 429)
  assert.equal(limited.error, '评价过于频繁，请稍后再试。')
  assert.equal((await database.query(
    "SELECT count(*)::int AS n FROM auth_attempts WHERE kind='review' AND key=$1",
    ['user:' + ids.reviewsrunner3])).rows[0].n, 20)
  // 同用户第 21 次仍 429；其他用户不受影响
  await runner3.call('/races/rev-rate/review', 'PUT', { rating: 4, content: '再试' }, 429)
  await runner1.call('/races/rev-race2/review', 'PUT', { rating: 5, content: '不受他人限频影响' })
  // runner2 在 rev-race 无资格 → 多次 422，不应记录 review 限频
  for (let i = 0; i < 3; i += 1)
    await runner2.call('/races/rev-race/review', 'PUT', { rating: 4, content: '无资格' }, 422)
  assert.equal((await database.query(
    "SELECT count(*)::int AS n FROM auth_attempts WHERE kind='review' AND key=$1",
    ['user:' + ids.reviewsrunner2])).rows[0].n, 2) // 仅 rev-race2 的创建+更新两次成功写入

  // ---- 数据库约束：唯一约束与 CASCADE ----
  await assert.rejects(
    database.query("INSERT INTO race_reviews(user_id,race_id,rating,content) VALUES($1,'rev-race2',5,'重复')",
      [ids.reviewrunner1]),
    error => error.code === '23505')
  await assert.rejects(
    database.query("INSERT INTO race_reviews(user_id,race_id,rating,content) VALUES($1,'rev-empty',6,'越界')",
      [ids.reviewrunner1]),
    error => error.code === '23514')
  await assert.rejects(
    database.query("INSERT INTO race_reviews(user_id,race_id,rating,content) VALUES($1,'rev-empty',5,$2)",
      [ids.reviewrunner1, 'x'.repeat(1001)]),
    error => error.code === '23514')

  // 删除赛事 → 级联删除点评
  await database.query("INSERT INTO race_reviews(user_id,race_id,rating,content) VALUES($1,'rev-cascade',4,'随赛事删除')",
    [ids.reviewrunner1])
  assert.equal((await database.query("SELECT count(*)::int AS n FROM race_reviews WHERE race_id='rev-cascade'")).rows[0].n, 1)
  await database.query("DELETE FROM races WHERE id='rev-cascade'")
  assert.equal((await database.query("SELECT count(*)::int AS n FROM race_reviews WHERE race_id='rev-cascade'")).rows[0].n, 0)
  // 删除用户 → 级联删除点评
  const tempUser = (await database.query(
    "INSERT INTO users(username,email,display_name,password_hash) VALUES ('cascadeuser','cascade@example.test','C','x') RETURNING id"
  )).rows[0].id
  await database.query("INSERT INTO race_reviews(user_id,race_id,rating,content) VALUES($1,'rev-cascade2',3,'随用户删除')",
    [tempUser])
  assert.equal((await database.query("SELECT count(*)::int AS n FROM race_reviews WHERE user_id=$1", [tempUser])).rows[0].n, 1)
  await database.query('DELETE FROM users WHERE id=$1', [tempUser])
  assert.equal((await database.query("SELECT count(*)::int AS n FROM race_reviews WHERE user_id=$1", [tempUser])).rows[0].n, 0)
})
