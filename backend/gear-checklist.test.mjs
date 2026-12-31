import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { fixture } from './fixture.mjs'
import { parseMandatoryGear } from './gear.mjs'

const PORT = Number(process.env.GEAR_CHECKLIST_TEST_PORT || 18822)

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

test('强制装备解析：仅提取强制/必备条目，过滤建议、否定与无关文本', () => {
  // 典型真实赛事文本与分隔符
  assert.deepEqual(parseMandatoryGear('参赛要求：强制装备：冲锋衣、头灯、救生毯；建议携带：登山杖。'),
    ['冲锋衣', '头灯', '救生毯'])
  assert.deepEqual(parseMandatoryGear('强制装备：冲锋衣、头灯；必备：水袋（≥1L）'),
    ['冲锋衣', '头灯', '水袋（≥1L）'])
  assert.deepEqual(parseMandatoryGear('强制装备：冲锋衣；头灯；救生毯'),
    ['冲锋衣', '头灯', '救生毯'])
  assert.deepEqual(parseMandatoryGear('强制装备：冲锋衣（防风防水，带帽）、头灯（含电池）等。'),
    ['冲锋衣（防风防水，带帽）', '头灯（含电池）'])
  assert.deepEqual(parseMandatoryGear(' 强制装备清单：\n1. 冲锋衣\n2. 头灯\n3. 救生毯\n'),
    ['冲锋衣', '头灯', '救生毯'])
  assert.deepEqual(parseMandatoryGear('强制装备：1.冲锋衣 2.头灯 3.水袋（1L以上）'),
    ['冲锋衣', '头灯', '水袋（1L以上）'])
  assert.deepEqual(parseMandatoryGear('1. 强制装备：冲锋衣、头灯\n2. 建议携带：登山杖'),
    ['冲锋衣', '头灯'])

  // 其余强制关键词
  assert.deepEqual(parseMandatoryGear('必须携带：冲锋衣、头灯'), ['冲锋衣', '头灯'])
  assert.deepEqual(parseMandatoryGear('强制要求：携带头灯、冲锋衣。另需携带水袋。'),
    ['头灯', '冲锋衣', '水袋'])
  assert.deepEqual(parseMandatoryGear('须携带：救生毯'), ['救生毯'])
  assert.deepEqual(parseMandatoryGear('需携带：水袋（2L）、能量胶'), ['水袋（2L）', '能量胶'])
  assert.deepEqual(parseMandatoryGear('强制装备：\n- 冲锋衣\n- 头灯'), ['冲锋衣', '头灯'])

  // 建议/可选不命中；否定不命中；与强制同段时只取强制段
  for (const text of [
    '强烈建议携带登山杖、防寒衣物。',
    '建议装备：登山杖、帽子。',
    '可选装备：头灯。',
    '本次赛事不强制携带保温毯。',
    '非强制装备：登山杖、帽子。',
    '赛道风景优美，海拔较高，请注意安全。',
    '',
    '   ',
  ]) assert.deepEqual(parseMandatoryGear(text), [], JSON.stringify(text))
  assert.deepEqual(parseMandatoryGear('强制装备：冲锋衣、头灯；建议携带：登山杖'),
    ['冲锋衣', '头灯'])
  assert.deepEqual(parseMandatoryGear('强制携带：冲锋衣、头灯；不强制携带保温毯'),
    ['冲锋衣', '头灯'])

  // 去重保序；不设静默条数/长度上限（解析不到条列时由页面回退显示原文）
  assert.deepEqual(parseMandatoryGear('强制装备：冲锋衣、头灯；必备：头灯、水袋'),
    ['冲锋衣', '头灯', '水袋'])
  const longItem = '很'.repeat(61)
  assert.deepEqual(parseMandatoryGear('强制装备：' + longItem + '、头灯'), [longItem, '头灯'])
  const many = parseMandatoryGear('强制装备：' +
    Array.from({ length: 30 }, (_, i) => '物品' + (i + 1)).join('、'))
  assert.equal(many.length, 30)
  assert.equal(many[0], '物品1')
  assert.equal(many[29], '物品30')
})

test('强制装备解析：真实风格文案回归（说明句不误判、换行列表、引导词、非装备分句）', () => {
  // 说明句含「强制装备」但没有条目：不得把「沿途不提供统一发放的装备」当装备
  assert.deepEqual(parseMandatoryGear('全程须自带强制装备，沿途不提供统一发放的装备。'), [])
  assert.deepEqual(parseMandatoryGear('赛道风景优美，无强制装备要求。'), [])
  assert.deepEqual(parseMandatoryGear('本次比赛不强制携带保温毯、登山杖。'), [])

  // 换行分隔的清单：逐行读取，遇到结尾说明句截断
  assert.deepEqual(parseMandatoryGear('强制装备：\n冲锋衣\n头灯\n保温毯'),
    ['冲锋衣', '头灯', '保温毯'])
  assert.deepEqual(parseMandatoryGear('强制装备清单如下：\n冲锋衣\n头灯\n救生毯\n以上装备缺一不可。'),
    ['冲锋衣', '头灯', '救生毯'])
  assert.deepEqual(parseMandatoryGear('选手须携带以下装备：\n冲锋衣、头灯'),
    ['冲锋衣', '头灯'])

  // 无冒号的引导词不进入条目
  assert.deepEqual(parseMandatoryGear('强制装备包括冲锋衣、头灯'), ['冲锋衣', '头灯'])

  // 同段中的非装备说明分句被过滤
  assert.deepEqual(parseMandatoryGear('强制装备要求：冲锋衣、头灯；关门时间 12 小时。'),
    ['冲锋衣', '头灯'])
  assert.deepEqual(parseMandatoryGear('选手须携带水袋、号码布；否则不予参赛。'),
    ['水袋', '号码布'])
})

test('强制装备解析：否定残留、长条目换行、非装备语境与引导语回归', () => {
  // C1：「不建议 / 不推荐 / 不要」不产生残余单字，也不进入条目
  assert.deepEqual(parseMandatoryGear('强制装备：冲锋衣、头灯，不建议携带过多物品。'),
    ['冲锋衣', '头灯'])
  assert.deepEqual(parseMandatoryGear('强制装备：冲锋衣、头灯，不推荐携带登山杖。'),
    ['冲锋衣', '头灯'])
  assert.deepEqual(parseMandatoryGear('强制装备：冲锋衣、头灯，不要携带宠物。'),
    ['冲锋衣', '头灯'])
  assert.deepEqual(parseMandatoryGear('不建议携带过多物品，不推荐携带登山杖，不要携带宠物。'), [])

  // C2：换行条列首条超过 30 字时，后续条目不得静默丢失
  const longFirstLine = '冲锋衣（防风防水，建议防水指数10000mm以上，带帽压胶工艺，可拆卸内胆）'
  assert.deepEqual(
    parseMandatoryGear('强制装备：\n' + longFirstLine + '\n头灯\n救生毯'),
    [longFirstLine, '头灯', '救生毯'],
  )

  // C3：报名资格 / 参赛经历等非装备语境中的「必备」「需携带」不误触发
  assert.deepEqual(parseMandatoryGear('报名资格：必备条件：年满 20 周岁、近两年内完成过全程马拉松。'), [])
  assert.deepEqual(parseMandatoryGear('参赛经历：需携带报名确认短信、身份证原件领取物资。'), [])
  assert.deepEqual(parseMandatoryGear('资格要求：需携带：报名确认短信、身份证原件'), [])
  // 装备语境仍正常解析
  assert.deepEqual(parseMandatoryGear('必备：水袋（≥1L）、头灯'), ['水袋（≥1L）', '头灯'])
  assert.deepEqual(parseMandatoryGear('需携带：水袋（2L）、能量胶'), ['水袋（2L）', '能量胶'])

  // C4：引导语（须为：/ 参赛者须全程携带以下物品：）不残留到首条
  assert.deepEqual(parseMandatoryGear('强制装备须为：冲锋衣、头灯'), ['冲锋衣', '头灯'])
  assert.deepEqual(
    parseMandatoryGear('强制装备要求：参赛者须全程携带以下物品：冲锋衣、头灯'),
    ['冲锋衣', '头灯'],
  )
  assert.deepEqual(parseMandatoryGear('强制装备：\n须为：冲锋衣、头灯'), ['冲锋衣', '头灯'])
})

test('强制装备清单接口：解析、勾选持久化、账号隔离、可见性与校验', async (t) => {
  const database = await fixture()
  const child = await boot(database)
  t.after(async () => {
    await stop(child)
    await database.close()
  })
  const guest = client()
  const admin = client()
  const alice = client()
  const bob = client()

  const seedRace = async (id, groups, hidden = false) => {
    await database.query(
      `INSERT INTO races(id,name,name_norm,race_type,status,event_date,location,description)
        VALUES($1,$2,$2,'trail','open','2026-10-01','测试山谷','测试赛事')`, [id, '清单测试赛 ' + id],
    )
    for (const [index, group] of groups.entries()) {
      await database.query(
        `INSERT INTO race_groups(race_id,code,name,requirements,sort_order)
          VALUES($1,$2,$3,$4::jsonb,$5)`,
        [id, group.name, group.name, JSON.stringify({
          qualifying: group.qualifying ?? '', experience: group.experience ?? '',
          description: group.description ?? '', other: group.other ?? '',
        }), index],
      )
    }
    if (hidden)
      await database.query("INSERT INTO race_editor(race_id,hidden) VALUES($1,true)", [id])
  }
  await seedRace('gear-race', [
    { name: '50K', qualifying: '强制装备：冲锋衣、头灯；必备：水袋（≥1L）' },
    { name: '30K', qualifying: '赛道风景优美，请享受比赛。', experience: '建议携带登山杖。' },
    { name: '100K', qualifying: '需携带：水袋', description: '建议携带：登山杖', other: '必备：头灯' },
    { name: '10K' },
  ])
  await seedRace('gear-hidden', [{ name: '50K', qualifying: '强制装备：头灯' }], true)

  const adminPassword = 'AdminPassphrase-2026!'
  await admin.call('/auth/setup', 'POST', { username: 'checkadmin', password: adminPassword })
  const runnerPassword = 'RunnerPassword-2026!'
  for (const [clientRef, username] of [[alice, 'checkrunner1'], [bob, 'checkrunner2']]) {
    await clientRef.call('/auth/register', 'POST', {
      username, password: runnerPassword, confirmPassword: runnerPassword,
      nickname: username, consent: true,
    }, 201)
  }

  const path = (query) => '/gear/checklist?' + query
  const allUnchecked = (items) => items.map((item) => ({ item: item.item, checked: false }))

  // 未登录 401
  await guest.call(path('raceId=gear-race&group=50K'), 'GET', undefined, 401)
  await guest.call('/gear/checklist', 'PUT', { raceId: 'gear-race', item: '头灯', checked: true }, 401)

  // 核心赛事：解析结果、未勾选态、字段齐全
  const initial = await alice.call(path('raceId=gear-race&group=50K'))
  assert.deepEqual(Object.keys(initial).sort(), ['group', 'items', 'raceId', 'rawText', 'readyCount', 'total'])
  assert.deepEqual(initial, {
    raceId: 'gear-race',
    group: '50K',
    rawText: '强制装备：冲锋衣、头灯；必备：水袋（≥1L）',
    items: [
      { item: '冲锋衣', checked: false },
      { item: '头灯', checked: false },
      { item: '水袋（≥1L）', checked: false },
    ],
    readyCount: 0,
    total: 3,
  })
  assert.deepEqual(await alice.call(path('raceId=gear-race&group=30K')), {
    raceId: 'gear-race',
    group: '30K',
    rawText: '赛道风景优美，请享受比赛。\n建议携带登山杖。',
    items: [],
    readyCount: 0,
    total: 0,
  })
  // 多字段原文按 qualifying / experience / description / other 拼接并共同解析
  assert.deepEqual(await alice.call(path('raceId=gear-race&group=100K')), {
    raceId: 'gear-race',
    group: '100K',
    rawText: '需携带：水袋\n建议携带：登山杖\n必备：头灯',
    items: [{ item: '水袋', checked: false }, { item: '头灯', checked: false }],
    readyCount: 0,
    total: 2,
  })
  // 空字段组、未匹配组别、缺省组别
  assert.deepEqual(await alice.call(path('raceId=gear-race&group=10K')), {
    raceId: 'gear-race', group: '10K', rawText: '', items: [], readyCount: 0, total: 0,
  })
  assert.deepEqual(await alice.call(path('raceId=gear-race&group=不存在')), {
    raceId: 'gear-race', group: '不存在', rawText: '', items: [], readyCount: 0, total: 0,
  })
  assert.deepEqual(await alice.call(path('raceId=gear-race')), {
    raceId: 'gear-race', group: '', rawText: '', items: [], readyCount: 0, total: 0,
  })
  // 参数两端空白裁剪后匹配
  assert.deepEqual(await alice.call(path('raceId=%20gear-race%20&group=%2050K%20')), initial)

  // 勾选、重复覆盖、取消勾选均持久化；只影响本人
  const firstPut = await alice.call('/gear/checklist', 'PUT', {
    raceId: 'gear-race', group: '50K', item: '头灯', checked: true,
  })
  assert.deepEqual(firstPut, { raceId: 'gear-race', group: '50K', item: '头灯', checked: true })
  let state = await alice.call(path('raceId=gear-race&group=50K'))
  assert.deepEqual(state.items, [
    { item: '冲锋衣', checked: false },
    { item: '头灯', checked: true },
    { item: '水袋（≥1L）', checked: false },
  ])
  assert.equal(state.readyCount, 1)
  assert.equal(state.total, 3)
  // 幂等重复 PUT 与再勾选一项
  await alice.call('/gear/checklist', 'PUT', {
    raceId: 'gear-race', group: '50K', item: '头灯', checked: true,
  })
  await alice.call('/gear/checklist', 'PUT', {
    raceId: 'gear-race', group: '50K', item: '冲锋衣', checked: true,
  })
  state = await alice.call(path('raceId=gear-race&group=50K'))
  assert.equal(state.readyCount, 2)
  assert.equal(state.items.filter((item) => item.checked).length, 2)

  // bob 的清单初始全未勾选，互不影响
  const bobInitial = await bob.call(path('raceId=gear-race&group=50K'))
  assert.deepEqual(bobInitial.items, allUnchecked(initial.items))
  assert.equal(bobInitial.readyCount, 0)
  await bob.call('/gear/checklist', 'PUT', {
    raceId: 'gear-race', group: '50K', item: '水袋（≥1L）', checked: true,
  })
  assert.equal((await bob.call(path('raceId=gear-race&group=50K'))).readyCount, 1)
  assert.equal((await alice.call(path('raceId=gear-race&group=50K'))).readyCount, 2)

  // 取消勾选
  const unchecked = await alice.call('/gear/checklist', 'PUT', {
    raceId: 'gear-race', group: '50K', item: '头灯', checked: false,
  })
  assert.deepEqual(unchecked, { raceId: 'gear-race', group: '50K', item: '头灯', checked: false })
  state = await alice.call(path('raceId=gear-race&group=50K'))
  assert.deepEqual(state.items, [
    { item: '冲锋衣', checked: true },
    { item: '头灯', checked: false },
    { item: '水袋（≥1L）', checked: false },
  ])
  assert.equal(state.readyCount, 1)
  assert.equal((await bob.call(path('raceId=gear-race&group=50K'))).readyCount, 1)

  // 不同组别/不同赛事的勾选互不混用
  assert.equal((await alice.call(path('raceId=gear-race&group=100K'))).readyCount, 0)
  // 缺省 group 的勾选写入 group_name=''，不影响具名组别
  const emptyGroupPut = await alice.call('/gear/checklist', 'PUT', {
    raceId: 'gear-race', item: '备用头灯', checked: true,
  })
  assert.deepEqual(emptyGroupPut, { raceId: 'gear-race', group: '', item: '备用头灯', checked: true })
  assert.equal((await alice.call(path('raceId=gear-race&group=50K'))).readyCount, 1)
  const stored = await database.query(
    "SELECT race_id,group_name,item,checked FROM race_gear_checklist WHERE group_name='' AND item='备用头灯'",
  )
  assert.equal(stored.rows.length, 1)
  assert.equal(stored.rows[0].race_id, 'gear-race')
  assert.equal(stored.rows[0].checked, true)
  // 不存在的赛事不能保存勾选（弱引用校验）：与 GET 返回一致的 404，且不写入数据库
  const missingPut = await alice.call('/gear/checklist', 'PUT', {
    raceId: 'gear-missing', item: '头灯', checked: true,
  }, 404)
  assert.equal(missingPut.error, '未找到该赛事。')
  assert.equal((await database.query(
    "SELECT count(*)::int AS n FROM race_gear_checklist WHERE race_id='gear-missing'",
  )).rows[0].n, 0)

  // 可见性：隐藏赛事与不存在赛事均 404
  assert.equal((await alice.call(path('raceId=gear-hidden&group=50K'), 'GET', undefined, 404)).error,
    '未找到该赛事。')
  assert.equal((await alice.call(path('raceId=gear-missing&group=50K'), 'GET', undefined, 404)).error,
    '未找到该赛事。')

  // GET 参数校验
  assert.equal((await alice.call('/gear/checklist', 'GET', undefined, 422)).error, '请提供赛事 ID。')
  assert.equal((await alice.call(path('raceId=%20%20&group=50K'), 'GET', undefined, 422)).error,
    '请提供赛事 ID。')
  assert.equal((await alice.call(path('raceId=' + 'r'.repeat(201)), 'GET', undefined, 422)).error,
    '请提供赛事 ID。')

  // PUT 校验
  for (const [payload, message] of [
    [{ item: '头灯', checked: true }, '请提供赛事 ID。'],
    [{ raceId: '   ', item: '头灯', checked: true }, '请提供赛事 ID。'],
    [{ raceId: 'r'.repeat(201), item: '头灯', checked: true }, '请提供赛事 ID。'],
    [{ raceId: 'gear-race', checked: true }, '请提供装备条目。'],
    [{ raceId: 'gear-race', item: '  ', checked: true }, '请提供装备条目。'],
    [{ raceId: 'gear-race', item: 'i'.repeat(201), checked: true }, '请提供装备条目。'],
    [{ raceId: 'gear-race', item: '头灯' }, '勾选状态无效。'],
    [{ raceId: 'gear-race', item: '头灯', checked: 'true' }, '勾选状态无效。'],
    [{ raceId: 'gear-race', item: '头灯', checked: 1 }, '勾选状态无效。'],
    [{ raceId: 'gear-race', item: '头灯', checked: true, group: 123 }, '组别名称无效。'],
    [{ raceId: 'gear-race', item: '头灯', checked: true, group: 'g'.repeat(121) }, '组别名称无效。'],
  ]) {
    const rejected = await alice.call('/gear/checklist', 'PUT', payload, 422)
    assert.equal(rejected.error, message, JSON.stringify(payload))
  }
  // 名称 / 条目两端空白裁剪
  assert.deepEqual(await alice.call('/gear/checklist', 'PUT', {
    raceId: ' gear-race ', group: ' 100K ', item: ' 头灯 ', checked: true,
  }), { raceId: 'gear-race', group: '100K', item: '头灯', checked: true })
  assert.equal((await alice.call(path('raceId=gear-race&group=100K'))).readyCount, 1)
  // 方法不允许
  await alice.call('/gear/checklist', 'POST', {}, 405)
  await alice.call('/gear/checklist', 'DELETE', undefined, 405)
  await alice.call('/gear/checklist/extra', 'GET', undefined, 404)
})
