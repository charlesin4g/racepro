import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fixture } from './fixture.mjs'
import { fileURLToPath } from 'node:url'
test('赛事写入、校验、并发、可见性和重启持久化', async (t) => {
  const database = await fixture()
  const port = Number(process.env.TEST_PORT || 18789)
  const privatePort = port + 1
  const path = '/admin/races'
  let child
  async function boot(privateEnabled = false) {
    child = spawn(
      process.execPath,
      [fileURLToPath(new URL('./server.mjs', import.meta.url))],
      {
        env: { ...database.env, PORT: port, ...(privateEnabled ? {
          RACEPRO_AI_IMPORT_PRIVATE_ENABLED: 'true',
          RACEPRO_AI_IMPORT_PRIVATE_PORT: String(privatePort),
        } : {}) },
        windowsHide: true,
      },
    )
    await Promise.race([
      once(child.stdout, 'data'),
      once(child, 'exit').then(() => {
        throw Error('服务未启动')
      }),
    ])
  }
  async function stop() {
    if (child?.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
  }
  t.after(async () => {
    await stop()
    await database.close()
  })
  let cookie = ''
  async function call(url, method = 'GET', body, code = 200) {
    const res = await fetch('http://127.0.0.1:' + port + '/api/v1' + url, {
      method,
      headers: { origin: 'http://127.0.0.1:' + port, cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (res.headers.has('set-cookie'))
      cookie = res.headers.get('set-cookie').split(';')[0]
    const value = await res.json()
    assert.equal(res.status, code, JSON.stringify(value))
    return value
  }
  await boot()
  await assert.rejects(fetch('http://127.0.0.1:' + privatePort + '/api/v1/admin/races/ai-import'))
  await stop()
  await boot(true)
  await database.query(`
    INSERT INTO races(id,name,name_norm,race_type,status,event_date)
      VALUES ('original','Original','original','trail','open','2028-05-01');
  `)
  const original = await call('/races/original')
  assert.equal(original.name, 'Original')
  assert.equal(original.form.organizer, '')
  assert.deepEqual(await call('/races'), [original])
  await database.query(`
    INSERT INTO race_editor(race_id,organizer,register_start,method,fee,official_url,source_url,note)
      VALUES ('original','Club','2028-02-01','online','25','https://example.org/signup',
        'javascript:void(0)','private-test-note')
  `)
  const visible = await call('/races/original')
  assert.deepEqual(await call('/races'), [visible])
  assert.deepEqual(visible, {
    ...original,
    form: { ...original.form, organizer: 'Club', registerStart: '2028-02-01',
      method: 'online', fee: '25', officialUrl: 'https://example.org/signup', sourceUrl: '' },
  })
  for (const key of ['hidden','version','updated','note','race_id']) {
    assert.ok(!Object.hasOwn(visible, key))
    assert.ok(!Object.hasOwn(visible.form, key))
  }
  assert.ok(!JSON.stringify(visible).includes('private-test-note'))
  await database.query(`
    INSERT INTO races(id,name,name_norm,race_type,status,event_date)
      VALUES ('later','Original Later','original later','trail','open','2028-06-01')
  `)
  const filtered = '/races?limit=1&type=trail&status=open&q=original&dateTo=2028-05-01'
  assert.deepEqual(await call(filtered), { races: [visible], hasMore: false, total: 1 })
  assert.deepEqual(await call(filtered + '&offset=1'), { races: [], hasMore: false, total: 1 })
  assert.deepEqual(await call('/races?dateFrom=2028-05-01&dateTo=2028-05-01'), [visible])
  assert.deepEqual((await call('/races?limit=1&dateFrom=2028-06-01')).races.map(race => race.id), ['later'])
  const withSummary = await call('/races?limit=1&summary=1&today=2028-01-01')
  assert.equal(withSummary.races.length, 1)
  assert.equal(withSummary.summary.open, 0) // 空截止时间的 open 赛事不计入「正在报名」
  assert.deepEqual(withSummary.summary.months, [['2028-05', 1], ['2028-06', 1]])
  assert.deepEqual(withSummary.summary.dates.slice().sort(), ['2028-05-01', '2028-06-01'])
  assert.equal(withSummary.summary.today, 0)
  assert.deepEqual(withSummary.summary.upcoming, [])
  await call('/races?limit=1&summary=1&today=2028-02-30', 'GET', undefined, 422)
  await call('/races?limit=1&dateFrom=2028-02-30', 'GET', undefined, 422)
  await call('/races?limit=1&dateFrom=2028-06-01&dateTo=2028-05-01', 'GET', undefined, 422)
  await database.query("DELETE FROM races WHERE id='later'")
  await database.query("UPDATE race_editor SET hidden=true WHERE race_id='original'")
  assert.deepEqual(await call('/races'), [])
  await call('/races/original', 'GET', undefined, 404)
  await database.query("DELETE FROM races WHERE id='original'")
  const auth = { username: 'test', password: crypto.randomUUID() }
  await call(path, 'GET', undefined, 401)
  await call(path, 'POST', {}, 401)
  await call('/auth/setup', 'POST', { ...auth, password: 'short' }, 422)
  await call('/auth/setup', 'POST', auth)
  await call('/auth/setup', 'POST', auth, 409)
  const old = cookie
  await call('/auth/logout', 'POST', {})
  cookie = old
  await call(path, 'GET', undefined, 401)
  await call('/auth/login', 'POST', { ...auth, password: 'wrong' }, 401)
  await call('/auth/login', 'POST', auth)
  const keyPath = '/admin/ai-import-key'
  assert.deepEqual(await call(keyPath), { configured: false })
  const input = {
    name: '青山越野',
    location: '杭州',
    type: 'trail',
    status: 'open',
    date: '2028-05-12',
    deadline: '2028-05-01',
    groups: [{ name: '50K' }, { name: '100K' }],
    note: '内部备注',
  }
  await call('/admin/races/ai-import', 'POST', input, 401)
  const createdKey = await call('/admin/ai-import-keys', 'POST', { label: 'racepro-bot' }, 201)
  const apiKey = createdKey.key
  assert.match(apiKey, /^[a-f0-9]{64}$/)
  assert.equal(createdKey.label, 'racepro-bot')
  async function aiImport(key) {
    return fetch('http://127.0.0.1:' + port + '/api/v1/admin/races/ai-import', {
      method: 'POST', headers: { origin: 'http://127.0.0.1:' + port,
        authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...input, name: 'Bearer import' }),
    })
  }
  async function privateImport(method = 'POST', pathSuffix = '/api/v1/admin/races/ai-import', clientsHeader) {
    return fetch('http://127.0.0.1:' + privatePort + pathSuffix, {
      method,
      headers: { 'Content-Type': 'application/json', host: 'untrusted.invalid',
        ...(clientsHeader ? { 'x-forwarded-for': clientsHeader } : {}) },
      body: method === 'POST' ? JSON.stringify({ ...input, name: 'Private import' }) : undefined,
    })
  }
  assert.equal((await aiImport('0'.repeat(64))).status, 401)
  assert.equal((await privateImport()).status, 201)
  assert.equal((await privateImport('GET')).status, 405)
  assert.equal((await privateImport('POST', '/api/v1/admin/races')).status, 404)
  assert.equal((await aiImport(apiKey)).status, 201)
  const government = { name: '政府越野赛事', location: '杭州', type: 'trail', status: 'open',
    date: '2027-03-01', deadline: '2027-01-21', sourceUrl: 'https://example.gov/race',
    sourceName: '政府官网', description: '政府官网说明', groups: [{ name: '50K' }] }
  async function scrape(data) {
    return fetch('http://127.0.0.1:' + port + '/api/v1/admin/races/ai-import', {
      method: 'POST', headers: { origin: 'http://127.0.0.1:' + port,
        authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    })
  }
  assert.equal((await scrape({ ...government, description: '损坏\uFFFD数据' })).status, 422)
  const governmentRow = await (await scrape(government)).json()
  const zuicool = await (await scrape({ ...government, deadline: '2027-02-21',
    description: '', sourceUrl: 'https://reg.zuicool.com/15558', sourceName: '最酷' })).json()
  assert.equal(governmentRow.id, zuicool.id)
  assert.equal(zuicool.deadline, '2027-02-21T00:00')
  assert.equal(zuicool.description, '政府官网说明')
  assert.equal(zuicool.reviewStatus, 'needs_review')
  const evidence = await call(`/admin/races/${zuicool.id}/import-evidence`)
  assert.ok(evidence.some(item => item.source_name === '政府官网' && item.observed_value === '2027-01-21'))
  assert.ok(evidence.some(item => item.source_url === 'https://reg.zuicool.com/15558' && item.observed_value === '2027-02-21'))
  const resolved = await call(`/admin/races/${zuicool.id}/import-evidence`, 'POST', {
    field: 'deadline', source: '政府官网', value: '2027-01-21',
  })
  assert.equal(resolved.reviewStatus, 'reviewed')
  assert.equal(resolved.deadline, '2027-01-21T00:00')
  assert.equal((await database.query("SELECT count(*) FROM races WHERE name='政府越野赛事'")).rows[0].count, '1')

  // AI 抓取时自动生成可读组别代号，但重新抓取不能改掉已有关联的代号。
  const coded = await (await scrape({ ...government, name: '组别代号测试', date: '2028-06-01',
    deadline: '2028-05-01', groups: [
      { name: '22公里组' }, { name: '22K组' }, { name: '10公里精英赛' },
      { name: '家庭跑（约3.5公里）' }, { name: '半程马拉松' }, { name: '欢乐跑', code: '全马' },
      { name: '自定义' },
    ] })).json()
  assert.deepEqual(coded.form.groups.map(g => g.code),
    ['22K', '22K-2', '10K', '3.5K', '半马', '全马', 'group-7'])
  const stripCodes = groups => groups.map(({ name, distance, elevation, status, fee }) =>
    ({ name, distance, elevation, status, fee }))
  const scrub = record => ({ ...record.form, form: {
    ...record.form.form,
    groups: stripCodes(record.form.groups),
  } })
  const again = await (await scrape({ ...scrub(coded), name: coded.name, date: coded.date,
    deadline: coded.deadline, sourceName: '最酷' })).json()
  assert.deepEqual(again.form.groups.map(g => g.code), coded.form.groups.map(g => g.code))
  const appended = await (await scrape({ ...scrub(coded), name: coded.name, date: coded.date,
    deadline: coded.deadline, sourceName: '最酷', groups: [
      ...stripCodes(coded.form.groups), { name: '欢乐跑新增' },
    ] })).json()
  assert.deepEqual(appended.form.groups.map(g => g.code),
    [...coded.form.groups.map(g => g.code), 'group-8'])
  const renamed = await (await scrape({ ...scrub(appended), name: appended.name, date: appended.date,
    deadline: appended.deadline, sourceName: '最酷', groups: stripCodes(appended.form.groups).map((g, i) =>
      i === 4 ? { ...g, name: '新名称组别' } : g) })).json()
  assert.deepEqual(renamed.form.groups.map(g => g.code), appended.form.groups.map(g => g.code))
  const explicit = await (await scrape({ ...scrub(renamed), name: renamed.name, date: renamed.date,
    deadline: renamed.deadline, sourceName: '最酷', groups: stripCodes(renamed.form.groups).map((g, i) =>
      i === 0 ? { ...g, code: 'CUSTOM' } : g) })).json()
  assert.equal(explicit.form.groups[0].code, 'CUSTOM')
  assert.deepEqual(explicit.form.groups.slice(1).map(g => g.code), renamed.form.groups.slice(1).map(g => g.code))

  // 描述或赛事级明确给出统一报名费时，AI 导入应回填空白的组别费用；混合费用不盲目复制。
  const uniformFee = await (await scrape({
    ...government, name: '统一费用测试', date: '2028-09-01', deadline: '2028-08-01',
    sourceName: '统一费用来源',
    description: '· 先报先得、额满即止，报名费268元；名额有限。',
    fee: '268',
    groups: [{ name: '22公里组' }],
  })).json()
  assert.equal(uniformFee.form.groups[0].fee, '268')
  const uniformTwo = await (await scrape({
    ...government, name: '两组统一费用测试', date: '2028-09-02', deadline: '2028-08-02',
    sourceName: '两组统一费用来源',
    fee: '100',
    groups: [{ name: 'A组' }, { name: 'B组' }],
  })).json()
  assert.deepEqual(uniformTwo.form.groups.map(g => g.fee), ['100', '100'])
  const mixedFee = await (await scrape({
    ...government, name: '混合费用测试', date: '2028-09-03', deadline: '2028-08-03',
    sourceName: '混合费用来源',
    fee: '100',
    groups: [{ name: 'A组', fee: '80' }, { name: 'B组' }],
  })).json()
  assert.deepEqual(mixedFee.form.groups.map(g => g.fee), ['80', ''])
  const descOnlyFee = await (await scrape({
    ...government, name: '仅描述统一费用测试', date: '2028-09-04', deadline: '2028-08-04',
    sourceName: '仅描述费用来源',
    description: '· 报名费268元。',
    groups: [{ name: '22公里组' }],
  })).json()
  assert.equal(descOnlyFee.form.groups[0].fee, '268')
  const explicitFee = await (await scrape({
    ...government, name: '明确组别费用测试', date: '2028-09-05', deadline: '2028-08-05',
    sourceName: '明确组别费用来源',
    fee: '268', description: '报名费268元',
    groups: [{ name: '22公里组', fee: '300' }],
  })).json()
  assert.equal(explicitFee.form.groups[0].fee, '300')
  const scheduleFee = await (await scrape({
    ...government, name: '统一发枪关门测试', date: '2028-09-06', deadline: '2028-08-06',
    sourceName: '统一时间来源',
    description: '· 设22公里组，累计爬升1233米，9:00发枪，15:00关门（6小时）。\n· 报名费268元。',
    groups: [{ name: '22公里组' }],
  })).json()
  assert.equal(scheduleFee.form.groups[0].startTime, '09:00')
  assert.equal(scheduleFee.form.groups[0].cutoff, '6 小时')
  assert.equal(scheduleFee.form.groups[0].elevation, '1233')
  assert.equal(scheduleFee.form.groups[0].fee, '268')
  const itraFee = await (await scrape({
    ...government, name: 'ITRA积分回填测试', date: '2028-09-08', deadline: '2028-08-08',
    sourceName: 'ITRA积分来源',
    description: '· 累计爬升1233米，ITRA拟1分，UTMB 3分，9:00发枪，15:00关门（6小时）。',
    groups: [{ name: '22公里组' }],
  })).json()
  assert.equal(itraFee.form.groups[0].itraPoints, '1')
  assert.equal(itraFee.form.groups[0].utmbPoints, '3')
  const ambiguousPoints = await (await scrape({
    ...government, name: 'ITRA区间不猜测测试', date: '2028-09-09', deadline: '2028-08-09',
    sourceName: 'ITRA区间来源',
    description: '· ITRA 1-2分。',
    groups: [{ name: '22公里组' }],
  })).json()
  assert.equal(ambiguousPoints.form.groups[0].itraPoints, '')
  const noGuess = await (await scrape({
    ...government, name: '分波次不猜测测试', date: '2028-09-07', deadline: '2028-08-07',
    sourceName: '分波次来源',
    description: '比赛分波次起跑，具体关门时间另行通知。',
    groups: [{ name: '10K组' }],
  })).json()
  assert.equal(noGuess.form.groups[0].startTime, '')
  assert.equal(noGuess.form.groups[0].cutoff, '')
  assert.equal(noGuess.form.groups[0].elevation, '')

  // 存量 group-N 代号经 AI 重抓后应升级为可读代号，同时保留原组别行与关联历史。
  // sourceType 使用校验 trim 后的 form.sourceType 判断是否 AI 抓取来源。
  const normalizedSource = await call(path, 'POST', {
    ...input, sourceType: '  AI 抓取  ', name: '抓取来源规范化测试', date: '2028-07-05', deadline: '2028-06-05',
  }, 201)
  assert.equal(normalizedSource.reviewStatus, 'auto_fetched')
  const legacyRace = await call(path, 'POST', {
    ...input, sourceType: '人工录入', name: '存量占位代号测试', date: '2028-07-01', deadline: '2028-06-01',
    sourceUrl: 'https://example.gov/legacy',
    groups: [
      { name: '10K精英赛', code: 'group-1' },
      { name: '5K亲子赛', code: 'group-2' },
      { name: '特色组', code: 'CUSTOM' },
    ],
  }, 201)
  const legacyIds = (await database.query(
    'SELECT id,code,name FROM race_groups WHERE race_id=$1 ORDER BY sort_order', [legacyRace.id],
  )).rows
  assert.deepEqual(legacyIds.map(row => row.code), ['group-1', 'group-2', 'CUSTOM'])
  await database.query('INSERT INTO status_history(group_id) VALUES($1)', [legacyIds[0].id])
  const upgradedResponse = await scrape({
    ...government, ...scrub(legacyRace), name: '存量占位代号测试', date: '2028-07-01',
    deadline: '2028-06-01', sourceUrl: 'https://example.gov/race',
    groups: [{ name: '10K精英赛' }, { name: '5K亲子赛' }, { name: '特色组' }],
  })
  const upgraded = await upgradedResponse.json()
  assert.equal(upgraded.id, legacyRace.id)
  assert.deepEqual(upgraded.form.groups.map(g => g.code), ['10K', '5K', 'CUSTOM'])
  const upgradedIds = (await database.query(
    'SELECT id FROM race_groups WHERE race_id=$1 ORDER BY sort_order', [legacyRace.id],
  )).rows
  assert.deepEqual(upgradedIds.map(row => row.id), legacyIds.map(row => row.id))
  assert.equal((await database.query('SELECT count(*) FROM status_history WHERE group_id=$1', [legacyIds[0].id])).rows[0].count, '1')

  // 存量自动生成的数字距离代号经 AI 重抓后升级为 全马 / 半马，自定义代号保留。
  const numericRace = await call(path, 'POST', {
    ...input, sourceType: '人工录入', name: '存量数字代号测试', date: '2028-08-01', deadline: '2028-07-01',
    sourceUrl: 'https://example.gov/numeric',
    groups: [
      { name: '马拉松（42.195公里）', code: '42.195K' },
      { name: '半程马拉松（21.0975公里）', code: '21.0975K' },
      { name: '路跑组', code: '10K' },
      { name: '特色组', code: 'CUSTOM' },
    ],
  }, 201)
  const numericIds = (await database.query(
    'SELECT id,code,name FROM race_groups WHERE race_id=$1 ORDER BY sort_order', [numericRace.id],
  )).rows
  await database.query('INSERT INTO status_history(group_id) VALUES($1)', [numericIds[0].id])
  const numericUpgraded = await (await scrape({
    ...government, ...scrub(numericRace), name: '存量数字代号测试', date: '2028-08-01',
    deadline: '2028-07-01', sourceUrl: 'https://example.gov/race',
    groups: [
      { name: '马拉松（42.195公里）' }, { name: '半程马拉松（21.0975公里）' },
      { name: '路跑组' }, { name: '特色组' },
    ],
  })).json()
  assert.equal(numericUpgraded.id, numericRace.id)
  assert.deepEqual(numericUpgraded.form.groups.map(g => g.code), ['全马', '半马', '10K', 'CUSTOM'])
  const numericUpgradedIds = (await database.query(
    'SELECT id FROM race_groups WHERE race_id=$1 ORDER BY sort_order', [numericRace.id],
  )).rows
  assert.deepEqual(numericUpgradedIds.map(row => row.id), numericIds.map(row => row.id))
  assert.equal((await database.query('SELECT count(*) FROM status_history WHERE group_id=$1', [numericIds[0].id])).rows[0].count, '1')
  await call('/admin/ai-import-keys/' + createdKey.id, 'DELETE')
  assert.equal((await aiImport(apiKey)).status, 401)
  assert.equal((await call('/admin/races/ai-import', 'POST', input, 401)).error !== undefined, true)
  for (const bad of [
    { groups: [] },
    { groups: [{ name: 'Bad', teamFee: '-1' }] },
    { groups: [{ name: 'Bad', extraPoints: [{name:'',value:'0'}] }] },
    { groups: [{ name: 'Bad', utmbPoints: 'abc' }] },
    { groups: [{ name: 'Bad', earlyBirdFee: '-1' }] },
    { groups: [{ name: 'Bad', actualDistance: '0' }] },
    { registerStart:'2028-05-01T12:00', deadline:'2028-05-01T11:59' },
    { deadline:'2028-05-01T24:00' },
    { groups: [{ name: 'A' }, { name: 'A' }] },
    { date: '2028-02-31' },
    { deadline: '2028-05-13' },
    { officialUrl: 'javascript:void(0)' },
    { type: 'foo' },
  ])
    await call(path, 'POST', { ...input, ...bad }, 422)
  const multi = await call(path,'POST',{...input,name:'分组验证',deadline:'2028-05-12T01:30',
    groups:[
      {name:'A',distance:'10',elevation:'500',fee:'100',capacity:'20'},
      {name:'B',teamFee:0,specialFee:'25',itraPoints:0,utmbPoints:'3',qualifying:'资格限制',
       extraPoints:[{name:'测试',value:0}],distance:'30',actualDistance:'31.4 km',cutoff:'6.5',earlyBirdFee:'80',
       earlyBirdUntil:'2028-04-01',fee:'120',capacity:'30'},
    ]},201)
  assert.equal(multi.form.deadline,'2028-05-12T01:30')
  assert.equal(multi.form.category,'A / B')
  assert.equal(multi.form.distance,'10 / 30')
  assert.equal(multi.form.elevation,'+500')
  assert.equal(multi.form.fee,'80')
  assert.equal(multi.form.capacity,'50')
  assert.equal(multi.form.groups[1].cutoff,'6.5 小时')
  const [a,b] = multi.form.groups
  assert.equal(a.teamFee,'')
  assert.deepEqual(a.extraPoints,[])
  assert.equal(b.teamFee,'0')
  assert.equal(b.itraPoints,'0')
  assert.equal(b.utmbPoints,'3')
  assert.deepEqual(b.extraPoints,[{name:'测试',value:'0'}])
  const publishedMulti = await call('/races/'+multi.id)
  assert.equal(publishedMulti.form.fee,'80')
  assert.equal(publishedMulti.groups[1].distance,'30')
  assert.equal(publishedMulti.groups[1].actualDistance,'31.4')
  assert.equal(publishedMulti.groups[1].itraPoints,'0')
  assert.equal('teamFee' in publishedMulti.groups[1],false)
  const replaced = await call(path+'/'+multi.id,'PUT',{...multi.form,version:1,
    groups:[{...b,teamFee:'',itraPoints:'',extraPoints:[]},{name:'C'}]})
  assert.equal(replaced.form.groups[0].code,multi.form.groups[1].code)
  assert.notEqual(replaced.form.groups[1].code,multi.form.groups[1].code)
  assert.equal(replaced.form.groups[0].teamFee,'')
  assert.equal(replaced.form.groups[0].itraPoints,'')
  assert.equal(replaced.form.groups[0].specialFee,'25')
  assert.equal(replaced.form.groups[0].actualDistance,'31.4')
  assert.equal(replaced.form.groups[0].qualifying,'资格限制')
  assert.deepEqual(replaced.form.groups[0].extraPoints,[])
  const route = path+'/'+multi.id
  let saved = replaced
  for (const registerStart of ['2028-04-01T00:00','2028-04-01T08:35','','2028-04-02','2028-04-03T18:05']) {
    saved = await call(route,'PUT',{...saved.form,version:saved.version,registerStart,host:'Club'})
    assert.equal((await call(route)).form.registerStart,registerStart)
    assert.equal(saved.form.host,'Club')
    assert.equal(saved.form.groups[0].earlyBirdFee,'80')
  }
  await database.query('UPDATE race_groups SET editor_options=NULL')
  const oldGroup = (await call(route)).form.groups[0]
  assert.equal(oldGroup.actualDistance,undefined)
  assert.equal(oldGroup.specialFee,'')
  assert.equal(oldGroup.utmbPoints,'')
  assert.deepEqual(oldGroup.extraPoints,[])
  assert.equal(oldGroup.qualifying,'资格限制')
  const legacy = "FROM race_editor WHERE race_id='"+multi.id+"'"
  assert.equal((await database.query('SELECT register_start::text '+legacy)).rows[0].register_start,'2028-04-03')
  for (const date of ['2028-04-04',null]) {
    await database.query(`UPDATE race_editor SET register_start=${date ? "'"+date+"'" : 'NULL'} WHERE race_id='${multi.id}'`)
    assert.equal((await call(route)).form.registerStart,date || '')
  }
  await database.query("DELETE FROM races WHERE name='分组验证'")
  const r = await call(path, 'POST', input, 201)
  const admin = path + '/' + r.id,
    publicUrl = '/races/' + r.id
  const groupIds = async () =>
    (await database.query('SELECT id FROM race_groups ORDER BY sort_order')).rows
  const before = await groupIds()
  for (const origin of [undefined,'https://example.invalid']) {
    const response = await fetch('http://127.0.0.1:'+port+'/api/v1'+admin,{
      method:'PATCH',headers:{cookie,...(origin ? {origin} : {}),'Content-Type':'application/json'},
      body:JSON.stringify({version:1,hidden:true})
    })
    assert.equal(response.status,403)
  }
  // 原生 Capacitor 客户端：携带 X-RacePro-Client: native 时，无 Origin 或本地壳 Origin 可写；
  // 恶意 Origin 带请求头仍 403；无请求头且无 Origin 仍 403。
  const nativeWrite = (headers = {}) => fetch('http://127.0.0.1:'+port+'/api/v1/results', {
    method: 'POST',
    headers: { cookie, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ raceName: '原生客户端成绩' }),
  })
  for (const origin of [undefined, 'capacitor://localhost', 'https://localhost', 'http://localhost']) {
    const res = await nativeWrite({ 'X-RacePro-Client': 'native', ...(origin ? { origin } : {}) })
    assert.equal(res.status, 201, `native ${origin}`)
    const record = await res.json()
    assert.equal(record.raceName, '原生客户端成绩')
    const deleted = await fetch('http://127.0.0.1:'+port+'/api/v1/results/'+record.id, {
      method: 'DELETE', headers: { cookie, 'X-RacePro-Client': 'native' },
    })
    assert.equal(deleted.status, 200)
  }
  assert.equal((await nativeWrite()).status, 403)
  assert.equal((await nativeWrite({ origin: 'capacitor://localhost' })).status, 403)
  assert.equal((await nativeWrite({ 'X-RacePro-Client': 'native', origin: 'https://evil.example' })).status, 403)
  assert.equal((await nativeWrite({ 'X-RacePro-Client': 'native', origin: 'http://127.0.0.1:' + (port + 1) })).status, 403)
  await database.query('INSERT INTO status_history SELECT id FROM race_groups')
  await call(admin,'PUT',{...input,version:1,groups:[input.groups[0]]},409)
  assert.equal((await call(admin)).version,1)
  await call(admin, 'PUT', {
    ...input, name: '应回滚', version: 1,
    groups: [{ name: 'A', code: 'duplicate' }, { name: 'B', code: 'duplicate' }],
  }, 422)
  assert.deepEqual(await groupIds(), before)
  assert.equal((await call(admin)).name, input.name)
  assert.equal((await call(publicUrl)).form.note, undefined)
  assert.equal((await call('/races?q=青山&type=trail')).length, 1)
  assert.equal((await call('/races?type=marathon')).length, 0)
  const updated = await call(admin, 'PUT', {
    ...input,
    version: 1,
    name: '新名称',
  })
  await call(admin, 'PATCH', { version: 1, hidden: true }, 409)
  assert.deepEqual(await groupIds(), before)
  const hidden = await call(admin, 'PATCH', {
    version: updated.version,
    hidden: true,
  })
  await call(publicUrl, 'GET', undefined, 404)
  assert.ok(!(await call('/races')).some(row => row.id === r.id))
  await call(admin, 'PATCH', { version: hidden.version, hidden: false })
  assert.ok((await call('/races')).some(row => row.id === r.id))
  await stop()
  await boot()
  // 会话持久化：重启后旧 cookie 仍有效，无需重新登录；未携带 cookie 仍 401。
  assert.ok((await call(path)).races.some(row => row.id === r.id))
  const persisted = cookie
  cookie = ''
  await call(path, 'GET', undefined, 401)
  await call(admin, 'PATCH', { hidden: true, version: 4 }, 401)
  await call(admin, 'PUT', input, 401)
  // 未授权管理端写请求必须先鉴权返回 401，不解析 body（不得先返回 415/413）。
  for (const [method, target] of [['PUT', admin], ['POST', path], ['PATCH', admin]]) {
    const raw = await fetch('http://127.0.0.1:'+port+'/api/v1'+target, {
      method,
      headers: { origin: 'http://127.0.0.1:'+port, 'Content-Type': 'text/plain' },
      body: 'not-json',
    })
    assert.equal(raw.status, 401, `${method} ${target}`)
    assert.equal((await raw.json()).error, '登录已失效，请重新登录。')
  }
  const oversizedUnauthorized = await fetch('http://127.0.0.1:'+port+'/api/v1'+path, {
    method: 'POST',
    headers: { origin: 'http://127.0.0.1:'+port, 'Content-Type': 'application/json' },
    body: JSON.stringify({ padding: 'x'.repeat(300000) }),
  })
  assert.equal(oversizedUnauthorized.status, 401)
  cookie = persisted
  await call('/auth/login', 'POST', auth)
  const first = cookie
  cookie = ''
  const change = '/auth/password'
  const newPassword = crypto.randomUUID()
  const fields = { currentPassword: auth.password, newPassword }
  await call(change, 'POST', fields, 401)
  await call('/auth/login', 'POST', auth)
  const second = cookie
  await call(change, 'POST', { ...fields, currentPassword: 'wrong' }, 422)
  await call(change, 'POST', { ...fields, newPassword: 'short' }, 422)
  await call(change, 'POST', { ...fields, newPassword: auth.password }, 422)
  await call(change, 'POST', fields)
  for (const previous of [first, second]) {
    cookie = previous
    await call(path, 'GET', undefined, 401)
  }
  await stop()
  await boot()
  await call('/auth/login', 'POST', auth, 401)
  await call('/auth/login', 'POST', { ...auth, password: newPassword })
  const after = await call(admin)
  assert.equal(after.name, '新名称')
  assert.equal(after.groups.length, 2)
  // /admin/races 现在统一返回分页对象（{races,total,hasMore,...}），不再是裸数组。
  assert.ok((await call(path)).races.some(row => row.id === r.id))
  const writes = await Promise.all([true, false].map(hidden =>
    fetch('http://127.0.0.1:' + port + '/api/v1' + admin, {
      method: 'PATCH',
      headers: { origin: 'http://127.0.0.1:' + port, cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: after.version, hidden }),
    })))
  assert.deepEqual(writes.map(r => r.status).sort(), [200, 409])
  await database.query("UPDATE users SET role='viewer'")
  await call(path,"GET",undefined,401)
  assert.equal((await writes.find(r => r.ok).json()).version, after.version + 1)
})

test('/m 提供移动端 SPA 与静态资源，既有静态路由不回归', async (t) => {
  const database = await fixture()
  const root = mkdtempSync(join(tmpdir(), 'racepro-dist-'))
  const write = (file, content) => {
    mkdirSync(join(root, dirname(file)), { recursive: true })
    writeFileSync(join(root, file), content)
  }
  const desktopHtml = '<!doctype html><title>desktop</title>'
  const adminHtml = '<!doctype html><title>admin</title>'
  const mobileHtml = '<!doctype html><title>mobile</title><script type="module" src="/m/assets/mobile-abc.js"></script>'
  write('index.html', desktopHtml)
  write('assets/app-abc.js', 'console.log("desktop")')
  write('assets/app-abc.css', 'body{}')
  write('admin/index.html', adminHtml)
  write('admin/assets/admin-abc.js', 'console.log("admin")')
  write('admin/assets/admin-abc.css', 'body{}')
  write('m/index.html', mobileHtml)
  write('m/assets/mobile-abc.js', 'console.log("mobile")')
  write('m/assets/mobile-abc.css', 'body{}')
  write('status.json', JSON.stringify({ version: 'v0.1.17-20261229-abcd', sha: 'a'.repeat(40) }))
  const port = Number(process.env.STATIC_TEST_PORT || 18790)
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL('./server.mjs', import.meta.url))],
    {
      env: { ...database.env, PORT: port, RACEPRO_DIST_ROOT: root },
      windowsHide: true,
    },
  )
  t.after(async () => {
    if (child?.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
    await database.close()
    rmSync(root, { recursive: true, force: true })
  })
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => {
      throw Error('服务未启动')
    }),
  ])
  const base = 'http://127.0.0.1:' + port
  const get = (path, init) => fetch(base + path, { redirect: 'manual', ...init })

  for (const path of ['/m', '/admin']) {
    const res = await get(path)
    assert.equal(res.status, 302)
    assert.equal(res.headers.get('location'), path + '/')
    assert.equal(res.headers.get('cache-control'), 'no-store')
    assert.equal(res.headers.get('x-frame-options'), 'DENY')
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
  }
  for (const path of ['/m/', '/m/races/abc', '/m/races/abc?tab=1', '/m/unknown/path']) {
    const res = await get(path)
    assert.equal(res.status, 200, path)
    assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8')
    assert.equal(res.headers.get('cache-control'), 'no-store')
    assert.equal(await res.text(), mobileHtml)
  }
  for (const [path, type, body] of [
    ['/m/assets/mobile-abc.js', 'text/javascript; charset=utf-8', 'console.log("mobile")'],
    ['/m/assets/mobile-abc.css', 'text/css; charset=utf-8', 'body{}'],
  ]) {
    const res = await get(path)
    assert.equal(res.status, 200, path)
    assert.equal(res.headers.get('content-type'), type)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    assert.equal(await res.text(), body)
  }

  let res = await get('/')
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8')
  assert.equal(await res.text(), desktopHtml)
  for (const path of ['/profile', '/profile/']) {
    res = await get(path)
    assert.equal(res.status, 200, path)
    assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8')
    assert.equal(await res.text(), desktopHtml)
  }
  res = await get('/admin/')
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8')
  assert.equal(await res.text(), adminHtml)
  res = await get('/admin/races/new')
  assert.equal(res.status, 200)
  assert.equal(await res.text(), adminHtml)
  res = await get('/assets/app-abc.js')
  assert.equal(res.headers.get('content-type'), 'text/javascript; charset=utf-8')
  assert.equal(await res.text(), 'console.log("desktop")')
  res = await get('/admin/assets/admin-abc.css')
  assert.equal(res.headers.get('content-type'), 'text/css; charset=utf-8')
  assert.equal(await res.text(), 'body{}')
  res = await get('/status.json')
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), { version: 'v0.1.17-20261229-abcd', sha: 'a'.repeat(40) })
  res = await get('/api/v1/races')
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), [])

  for (const path of ['/m', '/m/', '/m/races/abc', '/m/assets/mobile-abc.js']) {
    const post = await get(path, { method: 'POST' })
    assert.equal(post.status, 405, path)
    assert.deepEqual(await post.json(), { error: '仅支持 GET' })
  }
  const rawStatus = (path, host) =>
    new Promise((resolveStatus, reject) => {
      const req = httpRequest({ hostname: '127.0.0.1', port, path, headers: { host } }, reply => {
        reply.resume()
        reply.on('end', () => resolveStatus(reply.statusCode))
      })
      req.on('error', reject)
      req.end()
    })
  assert.equal(await rawStatus('/m/', 'evil.example'), 403)
  assert.equal(await rawStatus('/m/', '127.0.0.1:' + port), 200)
})

test('正在报名全局分页与日期范围口径：过期/同日时刻/报名开始/空截止/hidden/跨页', async (t) => {
  const database = await fixture()
  const port = Number(process.env.OPEN_NOW_TEST_PORT || 18791)
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL('./server.mjs', import.meta.url))],
    { env: { ...database.env, PORT: port }, windowsHide: true },
  )
  t.after(async () => {
    if (child?.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
    await database.close()
  })
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => { throw Error('服务未启动') }),
  ])
  const call = async (path) => {
    const res = await fetch('http://127.0.0.1:' + port + '/api/v1' + path)
    assert.equal(res.status, 200, path)
    return res.json()
  }
  const shanghaiParts = (date) => Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(date).filter(p => p.type !== 'literal').map(p => [p.type, p.value]),
  )
  const shanghai = (date) => {
    const p = shanghaiParts(date)
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`
  }
  const now = Date.now()
  const ts = (minutes) => shanghai(new Date(now + minutes * 60000)) + ':00+08:00'
  const day = (days) => shanghai(new Date(now + days * 86400000)).slice(0, 10)
  const today = day(0)
  const end7 = day(6)
  const insert = async (id, {
    status = 'open', deadline = ts(60), eventDate = day(20),
    hidden = false, registerStart = null, registerStartAt = null,
  } = {}) => {
    await database.query(`INSERT INTO races(id,name,name_norm,race_type,status,event_date,deadline)
      VALUES($1,$1,$1,'trail',$2,$3::date,$4::timestamptz)`, [id, status, eventDate, deadline])
    if (hidden || registerStart || registerStartAt)
      await database.query(`INSERT INTO race_editor(race_id,hidden,register_start,register_start_at)
        VALUES($1,$2,$3::date,$4::timestamp)`, [id, hidden, registerStart, registerStartAt])
  }

  // 边界案例：过去截止、同日不同时刻、未到报名开始、空截止、hidden、非 open 状态。
  const p = shanghaiParts(new Date())
  const minuteOfDay = Number(p.hour) * 60 + Number(p.minute)
  // 当上海时间允许时，用今天 00:05（已过）与 23:55/23:58（未过）验证同日按具体时刻判定。
  const canUseTodayPair = minuteOfDay > 10 && minuteOfDay < 23 * 60 + 50
  const sameDayPast = canUseTodayPair ? `${today}T00:05:00+08:00` : ts(-120)
  const sameDayEarly = canUseTodayPair ? `${today}T23:55:00+08:00` : `${day(2)}T09:00:00+08:00`
  const sameDayLate = canUseTodayPair ? `${today}T23:58:00+08:00` : `${day(2)}T18:00:00+08:00`
  await insert('expired-past', { deadline: ts(-120) })
  await insert('expired-same-day', { deadline: sameDayPast })
  await insert('no-deadline', { deadline: null })
  await insert('hidden-open', { hidden: true, deadline: ts(30) })
  await insert('soon-status', { status: 'upcoming', deadline: ts(30) })
  await insert('future-register-date', { deadline: ts(1440), registerStart: day(1) })
  await insert('future-register-at', {
    deadline: ts(1440), registerStart: today,
    registerStartAt: shanghai(new Date(now + 60 * 60000)),
  })
  await insert('past-register-date', { deadline: ts(240), registerStart: day(-1) })
  await insert('past-register-at', {
    deadline: ts(300), registerStart: day(-1),
    registerStartAt: shanghai(new Date(now - 60 * 60000)),
  })
  await insert('same-day-late', { deadline: sameDayLate })
  await insert('same-day-early', { deadline: sameDayEarly })

  // 复现线上问题：首屏 100 条按截止日期升序全部是旧 closed 赛事，而 openNow 需要从后端全局分页取。
  for (let i = 0; i < 105; i++)
    await insert(`closed-${String(i).padStart(3, '0')}`, { status: 'closed', deadline: ts(-10000 - i) })
  for (let i = 0; i < 105; i++)
    await insert(`open-${String(i).padStart(3, '0')}`, { deadline: ts(10 + i), eventDate: day(20) })

  const firstDefaultPage = await call('/races?limit=100&offset=0&summary=1&today=' + today)
  assert.equal(firstDefaultPage.races.length, 100)
  assert.ok(firstDefaultPage.races.every(race => race.status === 'closed'))
  assert.equal(firstDefaultPage.hasMore, true)
  assert.equal(firstDefaultPage.summary.open, 109) // 105 条 bulk + past-register-date/at + same-day-early/late

  const openPage1 = await call('/races?limit=100&offset=0&openNow=1')
  const openPage2 = await call('/races?limit=100&offset=100&openNow=1')
  assert.equal(openPage1.total, 109)
  assert.equal(openPage1.races.length, 100)
  assert.equal(openPage1.hasMore, true)
  assert.equal(openPage2.races.length, 9)
  assert.equal(openPage2.hasMore, false)
  const openIds = [...openPage1.races, ...openPage2.races].map(race => race.id)
  assert.equal(new Set(openIds).size, 109)
  assert.deepEqual(openIds.slice(0, 4), firstDefaultPage.summary.upcoming.slice(0, 4).map(item => item.id))
  const deadlines = [...openPage1.races, ...openPage2.races].map(race => race.deadline)
  assert.deepEqual(deadlines, [...deadlines].sort())
  for (const excluded of ['expired-past', 'expired-same-day', 'no-deadline', 'hidden-open',
    'soon-status', 'future-register-date', 'future-register-at', ...Array.from({ length: 105 }, (_, i) => `closed-${String(i).padStart(3, '0')}`)])
    assert.ok(!openIds.includes(excluded), excluded)
  assert.ok(openIds.indexOf('same-day-early') < openIds.indexOf('same-day-late'))
  assert.equal(openPage1.races[0].deadline.slice(0, 10), deadlines[0].slice(0, 10))

  // 默认 7 天（含今天，today..today+6）后端日期过滤 + 按比赛日期排序，超 100 条可翻页。
  for (let i = 0; i < 110; i++)
    await insert(`calendar-${String(i).padStart(3, '0')}`, { eventDate: day(i % 7) })
  await insert('calendar-outside', { eventDate: day(7) })
  const calPage1 = await call(`/races?limit=100&offset=0&dateFrom=${today}&dateTo=${end7}&sort=date`)
  const calPage2 = await call(`/races?limit=100&offset=100&dateFrom=${today}&dateTo=${end7}&sort=date`)
  assert.equal(calPage1.total, 110)
  assert.equal(calPage1.races.length, 100)
  assert.equal(calPage1.hasMore, true)
  assert.equal(calPage2.races.length, 10)
  assert.equal(calPage2.hasMore, false)
  const calDates = [...calPage1.races, ...calPage2.races].map(race => race.date)
  assert.deepEqual(calDates, [...calDates].sort())
  assert.ok(calDates.every(date => date >= today && date <= end7))
  assert.ok(![...calPage1.races, ...calPage2.races].some(race => race.id === 'calendar-outside'))
})
