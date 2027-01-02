import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { fileURLToPath } from 'node:url'
import { fixture } from './fixture.mjs'
import { assertGearSchema } from './schema-checks.mjs'
import { startFakeS3, TINY_PNG } from './s3-test-server.mjs'
import { MAX_PHOTO_BYTES } from './s3.mjs'
import {
  buildGearInput,
  deriveGearUsage,
  existingGearId,
  normalizeGearId,
  normalizeGearFilters,
  parseGearId,
} from './gear.mjs'

const PORT = Number(process.env.GEAR_TEST_PORT || 18821)

async function boot(database, port = PORT, extraEnv = {}) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
    env: { ...database.env, PORT: port, ...extraEnv },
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

const GEAR_KEYS = [
  'brand', 'category', 'createdAt', 'id', 'lifespanElevationM', 'lifespanKm',
  'lifespanPercent', 'model', 'name', 'notes', 'photoKey', 'photoUrl', 'priceCny', 'purchaseDate',
  'remainingKm', 'status', 'updatedAt', 'usageElevationM', 'usageKm', 'useCount',
  'wearState',
]

test('装备字段校验：必填、枚举、数值范围、日期与合并更新', () => {
  const input = (data, current = {}, options = {}) => buildGearInput(data, current, options)

  const minimal = input({ name: '  Vaporfly 3  ', category: 'running_shoe' })
  assert.deepEqual(minimal, {
    name: 'Vaporfly 3', brand: '', model: '', category: 'running_shoe', purchaseDate: null,
    priceCny: null, lifespanKm: null, lifespanElevationM: null, status: 'active', notes: '',
    photoKey: '',
  })

  // 名称：必填、trim、上限 80（按字符计）
  assert.throws(() => input({ category: 'other' }), /请填写装备名称。/)
  assert.throws(() => input({ name: '   ', category: 'other' }), /请填写装备名称。/)
  assert.throws(() => input({ name: 123, category: 'other' }), /请填写装备名称。/)
  assert.equal(input({ name: 'x'.repeat(80), category: 'other' }).name.length, 80)
  assert.throws(() => input({ name: 'x'.repeat(81), category: 'other' }), /装备名称不能超过 80 个字符。/)

  // 类别与状态枚举
  for (const category of ['running_shoe', 'trail_shoe', 'pack', 'headlamp', 'poles', 'apparel', 'other'])
    assert.equal(input({ name: '装备', category }).category, category)
  assert.throws(() => input({ name: '装备' }), /装备类别无效。/)
  assert.throws(() => input({ name: '装备', category: 'helmet' }), /装备类别无效。/)
  assert.throws(() => input({ name: '装备', category: 'other', status: 'broken' }), /装备状态无效。/)
  assert.equal(input({ name: '装备', category: 'other', status: 'retired' }).status, 'retired')

  // 品牌 / 型号 / 备注：trim 与上限
  assert.equal(input({ name: '装备', category: 'other', brand: ' Niké ', model: 'X 1' }).brand, 'Niké')
  assert.equal(input({ name: '装备', category: 'other', brand: null, model: '' }).model, '')
  assert.throws(() => input({ name: '装备', category: 'other', brand: 'b'.repeat(61) }), /品牌不能超过 60 个字符。/)
  assert.throws(() => input({ name: '装备', category: 'other', model: 'm'.repeat(61) }), /型号不能超过 60 个字符。/)
  assert.equal(input({ name: '装备', category: 'other', notes: ' 备注 ' }).notes, '备注')
  assert.throws(() => input({ name: '装备', category: 'other', notes: 'n'.repeat(501) }), /备注不能超过 500 个字符。/)

  // 购入日期：可空；合法 YYYY-MM-DD
  assert.equal(input({ name: '装备', category: 'other', purchaseDate: '2026-03-01' }).purchaseDate, '2026-03-01')
  assert.equal(input({ name: '装备', category: 'other', purchaseDate: '' }).purchaseDate, null)
  assert.equal(input({ name: '装备', category: 'other', purchaseDate: null }).purchaseDate, null)
  for (const bad of ['2026-02-30', '2026-13-01', '2026/03/01', '2026-3-1', 20260301])
    assert.throws(() => input({ name: '装备', category: 'other', purchaseDate: bad }),
      /购入日期格式应为 YYYY-MM-DD 且为合法日期。/, String(bad))

  // 价格：非负、最多两位小数、上限
  for (const good of [0, '0', '0.00', 1299, '1299.50', '99999999.99'])
    assert.equal(input({ name: '装备', category: 'other', priceCny: good }).priceCny !== null, true)
  for (const bad of [-1, '-0.01', '1.234', 'abc', true, 100000000, '100000000.00', 1.005])
    assert.throws(() => input({ name: '装备', category: 'other', priceCny: bad }),
      /价格应为非负数字（最多两位小数）。/, String(bad))

  // 寿命里程：大于 0、最多两位小数、上限
  for (const good of [600, '600', '0.01', 600.5, '999999.99'])
    assert.equal(input({ name: '装备', category: 'other', lifespanKm: good }).lifespanKm !== null, true)
  for (const bad of [0, '0', '-1', '1.234', 'abc', true, 1000000])
    assert.throws(() => input({ name: '装备', category: 'other', lifespanKm: bad }),
      /寿命里程应为大于 0 的数字（最多两位小数）。/, String(bad))

  // 寿命爬升：大于 0 的整数，上限与 PostgreSQL integer 一致
  assert.equal(input({ name: '装备', category: 'other', lifespanElevationM: '12000' }).lifespanElevationM, 12000)
  assert.equal(input({ name: '装备', category: 'other', lifespanElevationM: '2147483647' }).lifespanElevationM,
    2147483647)
  for (const bad of [0, '0', -1, 1.5, '1.5', 'abc', true, 2147483648, '2147483648'])
    assert.throws(() => input({ name: '装备', category: 'other', lifespanElevationM: bad }),
      /寿命爬升应为大于 0 的整数。/, String(bad))

  // 合并更新：未提交沿用当前值，空值清空选填字段
  const current = {
    name: 'Vaporfly 3', brand: 'Nike', model: 'Vaporfly 3', category: 'running_shoe',
    purchaseDate: '2026-03-01', priceCny: '1299', lifespanKm: '600', lifespanElevationM: 12000,
    status: 'active', notes: '比赛用鞋', photoKey: '',
  }
  assert.deepEqual(input({ brand: 'Nike ' }, current), current)
  const cleared = input({
    brand: '', model: null, purchaseDate: '', priceCny: '', lifespanKm: null,
    lifespanElevationM: '', notes: '  ', status: 'retired', photoKey: '',
  }, current)
  assert.deepEqual(cleared, {
    name: 'Vaporfly 3', brand: '', model: '', category: 'running_shoe', purchaseDate: null,
    priceCny: null, lifespanKm: null, lifespanElevationM: null, status: 'retired', notes: '',
    photoKey: '',
  })
  assert.throws(() => input({ name: '' }, current), /请填写装备名称。/)
  assert.throws(() => input({ category: 'bad' }, current), /装备类别无效。/)
  assert.throws(() => input({ priceCny: -5 }, current), /价格应为非负数字/)
  assert.throws(() => input({ lifespanKm: 0 }, current), /寿命里程应为大于 0/)
  assert.throws(() => input({ lifespanElevationM: 1.5 }, current), /寿命爬升应为大于 0 的整数/)
  assert.throws(() => input({ purchaseDate: '2026-02-30' }, current), /购入日期格式/)

  // 装备照片 key：空值 / photos/<userId>/<uuid>.<ext>；非法格式与跨用户归属拒绝
  const photoKey = 'photos/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222.png'
  assert.equal(input({ name: '装备', category: 'other', photoKey }).photoKey, photoKey)
  assert.equal(input({ name: '装备', category: 'other', photoKey }, {}, { userId: '11111111-1111-4111-8111-111111111111' }).photoKey, photoKey)
  assert.equal(input({ name: '装备', category: 'other', photoKey: null }).photoKey, '')
  assert.equal(input({ photoKey }, current).photoKey, photoKey)
  assert.equal(input({ notes: '仅改备注' }, { ...current, photoKey }).photoKey, photoKey)
  for (const bad of ['javascript:alert(1)', 'photos/../secret.png', 'https://evil.example/a.png', 'data:image/png;base64,AA', 123])
    assert.throws(() => input({ name: '装备', category: 'other', photoKey: bad }), /装备照片格式无效。/, String(bad))
  assert.throws(
    () => input({ name: '装备', category: 'other', photoKey }, {}, { userId: '33333333-3333-4333-8333-333333333333' }),
    /装备照片无效，请重新上传。/,
  )

  // 装备 ID 归一化与筛选校验
  assert.equal(normalizeGearId(null), null)
  assert.equal(normalizeGearId(''), null)
  assert.equal(normalizeGearId('  '), null)
  assert.equal(normalizeGearId(12), '12')
  assert.equal(normalizeGearId(' 0012 '), '0012')
  for (const bad of ['abc', '0', 0, -1, 1.5, true, {}, []])
    assert.throws(() => normalizeGearId(bad), /装备不存在或不可用。/)
  // 归一化口径统一 trim：normalizeGearId / existingGearId / parseGearId 一致
  assert.equal(existingGearId(' 0012 '), '0012')
  assert.equal(existingGearId(12), '12')
  assert.equal(existingGearId(''), null)
  assert.equal(existingGearId('abc'), null)
  assert.equal(existingGearId('0'), null)
  assert.equal(parseGearId(' 0012 '), '0012')
  assert.equal(parseGearId(12), '12')
  assert.equal(parseGearId(null), null)
  assert.equal(parseGearId('0'), null)
  assert.equal(parseGearId('abc'), null)
  assert.deepEqual(normalizeGearFilters(' active ', ' running_shoe '), { status: 'active', category: 'running_shoe' })
  assert.deepEqual(normalizeGearFilters('', ''), { status: '', category: '' })
  assert.throws(() => normalizeGearFilters('bad', ''), /筛选条件无效。/)
  assert.throws(() => normalizeGearFilters('', 'bad'), /筛选条件无效。/)
})

test('装备寿命推导：剩余里程、百分比与磨损状态', () => {
  assert.deepEqual(deriveGearUsage({ usageKm: 61, usageElevationM: 0, lifespanKm: 100 }),
    { usageKm: 61, usageElevationM: 0, remainingKm: 39, lifespanPercent: 61, wearState: 'ok' })
  assert.deepEqual(deriveGearUsage({ usageKm: 61, usageElevationM: 0, lifespanKm: 65 }),
    { usageKm: 61, usageElevationM: 0, remainingKm: 4, lifespanPercent: 93.8, wearState: 'near' })
  assert.deepEqual(deriveGearUsage({ usageKm: 61, usageElevationM: 0, lifespanKm: 60 }),
    { usageKm: 61, usageElevationM: 0, remainingKm: -1, lifespanPercent: 101.7, wearState: 'replace' })
  assert.deepEqual(deriveGearUsage({ usageKm: 10, usageElevationM: 2620, lifespanElevationM: 5240 }),
    { usageKm: 10, usageElevationM: 2620, remainingKm: null, lifespanPercent: 50, wearState: 'ok' })
  // 两个阈值都设置时取较大完成率
  assert.deepEqual(deriveGearUsage({ usageKm: 61, usageElevationM: 2620, lifespanKm: 100, lifespanElevationM: 2620 }),
    { usageKm: 61, usageElevationM: 2620, remainingKm: 39, lifespanPercent: 100, wearState: 'replace' })
  assert.deepEqual(deriveGearUsage({ usageKm: 12.345, usageElevationM: 0, lifespanKm: null, lifespanElevationM: null }),
    { usageKm: 12.35, usageElevationM: 0, remainingKm: null, lifespanPercent: null, wearState: 'unknown' })
  // 阈值边界按未舍入的原始百分比判定：四舍五入后到 90 / 100 不得提前越档
  assert.deepEqual(deriveGearUsage({ usageKm: 89.96, usageElevationM: 0, lifespanKm: 100 }),
    { usageKm: 89.96, usageElevationM: 0, remainingKm: 10.04, lifespanPercent: 90, wearState: 'ok' })
  assert.deepEqual(deriveGearUsage({ usageKm: 90, usageElevationM: 0, lifespanKm: 100 }),
    { usageKm: 90, usageElevationM: 0, remainingKm: 10, lifespanPercent: 90, wearState: 'near' })
  assert.deepEqual(deriveGearUsage({ usageKm: 99.96, usageElevationM: 0, lifespanKm: 100 }),
    { usageKm: 99.96, usageElevationM: 0, remainingKm: 0.04, lifespanPercent: 100, wearState: 'near' })
  assert.deepEqual(deriveGearUsage({ usageKm: 100, usageElevationM: 0, lifespanKm: 100 }),
    { usageKm: 100, usageElevationM: 0, remainingKm: 0, lifespanPercent: 100, wearState: 'replace' })
  // 爬升阈值同样按原始百分比判定
  assert.equal(deriveGearUsage({ usageElevationM: 8996, lifespanElevationM: 10000 }).wearState, 'ok')
  assert.equal(deriveGearUsage({ usageElevationM: 9996, lifespanElevationM: 10000 }).wearState, 'near')
})

test('装备接口端到端：CRUD、隔离、聚合、训练/成绩关联与删除解绑', async (t) => {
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

  const adminPassword = 'AdminPassphrase-2026!'
  await admin.call('/auth/setup', 'POST', { username: 'gearadmin', password: adminPassword })
  const runnerPassword = 'RunnerPassword-2026!'
  for (const [clientRef, username] of [[alice, 'gearrunner1'], [bob, 'gearrunner2']]) {
    await clientRef.call('/auth/register', 'POST', {
      username, password: runnerPassword, confirmPassword: runnerPassword,
      nickname: username, consent: true,
    }, 201)
  }

  // 未登录：读写一律 401
  await guest.call('/gear', 'GET', undefined, 401)
  await guest.call('/gear', 'POST', { name: '装备', category: 'other' }, 401)
  await guest.call('/gear/1', 'PUT', { name: '装备' }, 401)
  await guest.call('/gear/1', 'DELETE', undefined, 401)
  await guest.call('/gear/1/usage', 'GET', undefined, 401)
  await guest.call('/gear/checklist?raceId=gear-race&group=50K', 'GET', undefined, 401)
  await guest.call('/gear/checklist', 'PUT', { raceId: 'gear-race', item: '头灯', checked: true }, 401)

  // 校验错误：422 中文提示
  for (const [payload, message] of [
    [{ category: 'running_shoe' }, '请填写装备名称。'],
    [{ name: 'x'.repeat(81), category: 'running_shoe' }, '装备名称不能超过 80 个字符。'],
    [{ name: '测试鞋' }, '装备类别无效。'],
    [{ name: '测试鞋', category: 'bad' }, '装备类别无效。'],
    [{ name: '测试鞋', category: 'other', status: 'bad' }, '装备状态无效。'],
    [{ name: '测试鞋', category: 'other', priceCny: -1 }, '价格应为非负数字（最多两位小数）。'],
    [{ name: '测试鞋', category: 'other', lifespanKm: 0 }, '寿命里程应为大于 0 的数字（最多两位小数）。'],
    [{ name: '测试鞋', category: 'other', lifespanElevationM: 0 }, '寿命爬升应为大于 0 的整数。'],
    [{ name: '测试鞋', category: 'other', purchaseDate: '2026-02-30' }, '购入日期格式应为 YYYY-MM-DD 且为合法日期。'],
    [{ name: '测试鞋', category: 'other', notes: 'n'.repeat(501) }, '备注不能超过 500 个字符。'],
  ]) {
    const rejected = await alice.call('/gear', 'POST', payload, 422)
    assert.equal(rejected.error, message, JSON.stringify(payload))
  }
  assert.deepEqual((await alice.call('/gear')).items, [])

  // 新建：201 返回完整装备对象（含聚合字段初始值）
  const shoe = await alice.call('/gear', 'POST', {
    name: ' Vaporfly 3 ', brand: 'Nike', model: 'Vaporfly 3', category: 'running_shoe',
    purchaseDate: '2026-03-01', priceCny: 1299, lifespanKm: 600, lifespanElevationM: 12000,
    notes: '比赛用鞋',
  }, 201)
  assert.deepEqual(Object.keys(shoe).sort(), GEAR_KEYS)
  assert.equal(typeof shoe.id, 'string')
  assert.equal(shoe.name, 'Vaporfly 3')
  assert.equal(shoe.brand, 'Nike')
  assert.equal(shoe.model, 'Vaporfly 3')
  assert.equal(shoe.category, 'running_shoe')
  assert.equal(shoe.purchaseDate, '2026-03-01')
  assert.equal(shoe.priceCny, 1299)
  assert.equal(shoe.lifespanKm, 600)
  assert.equal(shoe.lifespanElevationM, 12000)
  assert.equal(shoe.status, 'active')
  assert.equal(shoe.notes, '比赛用鞋')
  assert.equal(shoe.photoKey, '')
  assert.equal(shoe.photoUrl, '')
  assert.equal(shoe.usageKm, 0)
  assert.equal(shoe.usageElevationM, 0)
  assert.equal(shoe.useCount, 0)
  assert.equal(shoe.remainingKm, 600)
  assert.equal(shoe.lifespanPercent, 0)
  assert.equal(shoe.wearState, 'ok')
  assert.match(shoe.createdAt, /^\d{4}-\d{2}-\d{2}T/)
  assert.match(shoe.updatedAt, /^\d{4}-\d{2}-\d{2}T/)

  const bare = await alice.call('/gear', 'POST', { name: '头灯', category: 'headlamp' }, 201)
  assert.equal(bare.brand, '')
  assert.equal(bare.model, '')
  assert.equal(bare.purchaseDate, null)
  assert.equal(bare.priceCny, null)
  assert.equal(bare.lifespanKm, null)
  assert.equal(bare.lifespanElevationM, null)
  assert.equal(bare.notes, '')
  assert.equal(bare.photoKey, '')
  assert.equal(bare.photoUrl, '')
  assert.equal(bare.usageKm, 0)
  assert.equal(bare.usageElevationM, 0)
  assert.equal(bare.useCount, 0)
  assert.equal(bare.remainingKm, null)
  assert.equal(bare.lifespanPercent, null)
  assert.equal(bare.wearState, 'unknown')

  // 列表与筛选
  const listed = await alice.call('/gear')
  assert.deepEqual(listed.items.map((item) => item.id), [bare.id, shoe.id])
  assert.equal((await alice.call('/gear?status=active')).items.length, 2)
  assert.equal((await alice.call('/gear?status=retired')).items.length, 0)
  assert.equal((await alice.call('/gear?category=running_shoe')).items.length, 1)
  assert.deepEqual((await alice.call('/gear?category=pack')).items, [])
  assert.equal((await alice.call('/gear?status=bad', 'GET', undefined, 422)).error, '筛选条件无效。')
  assert.equal((await alice.call('/gear?category=bad', 'GET', undefined, 422)).error, '筛选条件无效。')

  // 编辑：PUT 合并更新、PATCH 局部更新、退役/恢复、排序
  const edited = await alice.call('/gear/' + shoe.id, 'PUT', {
    name: 'Vaporfly 3 改', brand: 'Nike', model: 'Vaporfly 3', category: 'running_shoe',
    priceCny: 1200, lifespanKm: 600, notes: '更新备注',
  })
  assert.equal(edited.name, 'Vaporfly 3 改')
  assert.equal(edited.priceCny, 1200)
  assert.equal(edited.purchaseDate, '2026-03-01')
  assert.equal(edited.lifespanElevationM, 12000)
  assert.notEqual(edited.updatedAt, shoe.updatedAt)
  const partial = await alice.call('/gear/' + shoe.id, 'PATCH', { notes: '只改备注' })
  assert.equal(partial.notes, '只改备注')
  assert.equal(partial.name, 'Vaporfly 3 改')
  assert.equal(partial.priceCny, 1200)
  const retired = await alice.call('/gear/' + shoe.id, 'PATCH', { status: 'retired' })
  assert.equal(retired.status, 'retired')
  assert.deepEqual((await alice.call('/gear?status=retired')).items.map((item) => item.id), [shoe.id])
  assert.deepEqual((await alice.call('/gear?status=active')).items.map((item) => item.id), [bare.id])
  const restored = await alice.call('/gear/' + shoe.id, 'PATCH', { status: 'active' })
  assert.equal(restored.status, 'active')
  assert.equal((await alice.call('/gear/' + shoe.id, 'PATCH', { category: 'bad' }, 422)).error, '装备类别无效。')
  assert.equal((await alice.call('/gear/' + shoe.id, 'PATCH', { priceCny: -1 }, 422)).error,
    '价格应为非负数字（最多两位小数）。')

  // 路由方法校验
  await alice.call('/gear', 'PUT', {}, 405)
  await alice.call('/gear/' + shoe.id, 'GET', undefined, 405)
  await alice.call('/gear/' + shoe.id + '/usage', 'POST', {}, 405)
  await alice.call('/gear/abc', 'GET', undefined, 404)
  await alice.call('/gear/' + shoe.id + '/extra', 'GET', undefined, 404)

  // 账号隔离：bob 看不到/改不到 alice 的装备（他人装备与不存在装备统一 422）；
  // 用他人 gearId 建/改训练与成绩 → 422
  assert.deepEqual((await bob.call('/gear')).items, [])
  for (const [method, path, payload] of [
    ['PUT', '/gear/' + shoe.id, { name: '篡改' }],
    ['PATCH', '/gear/' + shoe.id, { status: 'retired' }],
    ['DELETE', '/gear/' + shoe.id, undefined],
    ['GET', '/gear/' + shoe.id + '/usage', undefined],
    ['PATCH', '/gear/999999', { status: 'retired' }],
    ['DELETE', '/gear/999999', undefined],
    ['GET', '/gear/999999/usage', undefined],
  ]) {
    const rejected = await bob.call(path, method, payload, 422)
    assert.equal(rejected.error, '装备不存在或不可用。', method + ' ' + path)
  }
  for (const payload of [
    { date: '2026-05-01', type: 'run', gearId: shoe.id },
    { date: '2026-05-01', type: 'run', gearId: Number(shoe.id) },
    { date: '2026-05-01', type: 'run', gearId: 'abc' },
    { date: '2026-05-01', type: 'run', gearId: 999999 },
  ]) {
    const rejected = await bob.call('/trainings', 'POST', payload, 422)
    assert.equal(rejected.error, '装备不存在或不可用。', JSON.stringify(payload))
  }
  for (const payload of [
    { raceName: '他人的装备赛', gearId: shoe.id },
    { raceName: '他人的装备赛', gearId: 999999 },
  ]) {
    const rejected = await bob.call('/results', 'POST', payload, 422)
    assert.equal(rejected.error, '装备不存在或不可用。', JSON.stringify(payload))
  }
  const bobTraining = await bob.call('/trainings', 'POST', { date: '2026-05-01', type: 'run' }, 201)
  assert.equal(bobTraining.gearId, null)
  assert.equal(bobTraining.gearName, null)
  assert.equal((await bob.call('/trainings/' + bobTraining.id, 'PATCH', { gearId: shoe.id }, 422)).error,
    '装备不存在或不可用。')
  const bobResult = await bob.call('/results', 'POST', { raceName: 'bob 赛事' }, 201)
  assert.equal(bobResult.gearId, null)
  assert.equal(bobResult.gearName, null)
  assert.equal((await bob.call('/results/' + bobResult.id, 'PATCH', { gearId: shoe.id }, 422)).error,
    '装备不存在或不可用。')

  // 聚合口径与训练/成绩关联
  const trailShoe = await alice.call('/gear', 'POST', {
    name: '越野鞋', category: 'trail_shoe', lifespanKm: 100,
  }, 201)
  const run = await alice.call('/trainings', 'POST', {
    date: '2026-05-01', type: 'run', distanceKm: '10.5', durationMin: 50,
    elevationGainM: 120, rpe: 6, notes: '轻松跑', gearId: trailShoe.id,
  }, 201)
  assert.equal(run.gearId, trailShoe.id)
  assert.equal(run.gearName, '越野鞋')
  const trail = await alice.call('/trainings', 'POST', {
    date: '2026-05-02', type: 'trail', distanceKm: 8, durationMin: 60,
    elevationGainM: 400, gearId: trailShoe.id,
  }, 201)
  assert.equal(trail.gearId, trailShoe.id)
  const strength = await alice.call('/trainings', 'POST', {
    date: '2026-05-03', type: 'strength', distanceKm: 30, durationMin: 30,
    elevationGainM: 999, gearId: trailShoe.id,
  }, 201)
  assert.equal(strength.gearName, '越野鞋')
  const rest = await alice.call('/trainings', 'POST', {
    date: '2026-05-04', type: 'rest', gearId: trailShoe.id,
  }, 201)
  const finished = await alice.call('/results', 'POST', {
    raceId: 'gear-result-1', raceName: '戈壁百公里', eventDate: '2026-04-12', raceType: 'trail',
    groupName: '男子组', netTime: '04:12:00', netDistanceKm: 42.5, elevationGainM: 2100,
    status: 'finished', gearId: trailShoe.id,
  }, 201)
  assert.equal(finished.gearId, trailShoe.id)
  assert.equal(finished.gearName, '越野鞋')
  const dnf = await alice.call('/results', 'POST', {
    raceId: 'gear-result-2', raceName: '退赛赛', eventDate: '2026-04-20', raceType: 'trail',
    netDistanceKm: 20, elevationGainM: 500, status: 'dnf', gearId: trailShoe.id,
  }, 201)
  assert.equal(dnf.gearId, trailShoe.id)

  const byId = async (id) => (await alice.call('/gear')).items.find((item) => item.id === id)
  let agg = await byId(trailShoe.id)
  assert.equal(agg.usageKm, 61)
  assert.equal(agg.usageElevationM, 2620)
  // 计入聚合的记录：run、trail、finished 成绩共 3 条（strength/rest/dnf 不计）
  assert.equal(agg.useCount, 3)
  assert.equal(agg.lifespanPercent, 61)
  assert.equal(agg.remainingKm, 39)
  assert.equal(agg.wearState, 'ok')

  agg = await alice.call('/gear/' + trailShoe.id, 'PATCH', { lifespanKm: 60 })
  assert.equal(agg.lifespanPercent, 101.7)
  assert.equal(agg.remainingKm, -1)
  assert.equal(agg.wearState, 'replace')
  agg = await alice.call('/gear/' + trailShoe.id, 'PATCH', { lifespanKm: 65 })
  assert.equal(agg.lifespanPercent, 93.8)
  assert.equal(agg.remainingKm, 4)
  assert.equal(agg.wearState, 'near')
  // 只有爬升阈值时按爬升计算
  agg = await alice.call('/gear/' + trailShoe.id, 'PATCH', { lifespanKm: null, lifespanElevationM: 5240 })
  assert.equal(agg.lifespanKm, null)
  assert.equal(agg.lifespanPercent, 50)
  assert.equal(agg.remainingKm, null)
  assert.equal(agg.wearState, 'ok')
  agg = await alice.call('/gear/' + trailShoe.id, 'PATCH', { lifespanElevationM: 2620 })
  assert.equal(agg.lifespanPercent, 100)
  assert.equal(agg.wearState, 'replace')
  // 两个阈值都设置时取较大完成率
  agg = await alice.call('/gear/' + trailShoe.id, 'PATCH', { lifespanKm: 100, lifespanElevationM: 2620 })
  assert.equal(agg.lifespanPercent, 100)
  assert.equal(agg.wearState, 'replace')
  // 都未设置：unknown / null / null
  agg = await alice.call('/gear/' + trailShoe.id, 'PATCH', { lifespanKm: null, lifespanElevationM: null })
  assert.equal(agg.lifespanPercent, null)
  assert.equal(agg.remainingKm, null)
  assert.equal(agg.wearState, 'unknown')
  await alice.call('/gear/' + trailShoe.id, 'PATCH', { lifespanKm: 100 })

  // 使用明细：训练 + 成绩按日期倒序，counted 正确
  const usage = await alice.call('/gear/' + trailShoe.id + '/usage')
  assert.deepEqual(Object.keys(usage).sort(), ['gear', 'items'])
  assert.deepEqual(usage.gear, await byId(trailShoe.id))
  assert.deepEqual(usage.items.map((item) => [item.kind, item.date, item.counted]), [
    ['training', '2026-05-04', false],
    ['training', '2026-05-03', false],
    ['training', '2026-05-02', true],
    ['training', '2026-05-01', true],
    ['result', '2026-04-20', false],
    ['result', '2026-04-12', true],
  ])
  assert.deepEqual(usage.items[2], {
    kind: 'training', id: trail.id, date: '2026-05-02', type: 'trail', distanceKm: 8,
    durationMin: 60, elevationGainM: 400, rpe: null, notes: '', counted: true,
  })
  assert.deepEqual(usage.items[3], {
    kind: 'training', id: run.id, date: '2026-05-01', type: 'run', distanceKm: 10.5,
    durationMin: 50, elevationGainM: 120, rpe: 6, notes: '轻松跑', counted: true,
  })
  assert.equal(usage.items[0].notes, '')
  assert.equal(usage.items[0].distanceKm, null)
  assert.equal(usage.items[0].rpe, null)
  assert.deepEqual(usage.items[5], {
    kind: 'result', id: finished.id, date: '2026-04-12', raceId: 'gear-result-1',
    raceName: '戈壁百公里', raceType: 'trail', groupName: '男子组', netTime: '04:12:00',
    finishTime: '04:12:00', netDistanceKm: 42.5, elevationGainM: 2100, status: 'finished',
    counted: true,
  })
  assert.equal(usage.items[4].status, 'dnf')
  assert.equal(usage.items[4].counted, false)
  assert.equal(usage.items[4].netDistanceKm, 20)

  // 修改训练/成绩后累计即时更新
  await alice.call('/trainings/' + run.id, 'PATCH', { distanceKm: 20.5 })
  agg = await byId(trailShoe.id)
  assert.equal(agg.usageKm, 71)
  assert.equal(agg.usageElevationM, 2620)
  assert.equal(agg.useCount, 3)
  assert.equal(agg.lifespanPercent, 71)
  assert.equal(agg.remainingKm, 29)
  await alice.call('/results/' + finished.id, 'PATCH', { netDistanceKm: 52.5 })
  agg = await byId(trailShoe.id)
  assert.equal(agg.usageKm, 81)
  assert.equal(agg.lifespanPercent, 81)
  await alice.call('/results/' + dnf.id, 'PATCH', { status: 'finished' })
  agg = await byId(trailShoe.id)
  assert.equal(agg.usageKm, 101)
  assert.equal(agg.usageElevationM, 3120)
  assert.equal(agg.useCount, 4)
  assert.equal(agg.wearState, 'replace')
  await alice.call('/results/' + dnf.id, 'PATCH', { status: 'dnf' })
  await alice.call('/trainings/' + run.id, 'PATCH', { distanceKm: '10.5' })
  await alice.call('/results/' + finished.id, 'PATCH', { netDistanceKm: 42.5 })
  agg = await byId(trailShoe.id)
  assert.equal(agg.usageKm, 61)
  assert.equal(agg.usageElevationM, 2620)
  assert.equal(agg.useCount, 3)

  // 训练/成绩的 gearId 清空、保持与重新关联（retired 装备也可关联）
  const clearedTraining = await alice.call('/trainings/' + run.id, 'PATCH', { gearId: null })
  assert.equal(clearedTraining.gearId, null)
  assert.equal(clearedTraining.gearName, null)
  assert.equal(clearedTraining.distanceKm, '10.50')
  agg = await byId(trailShoe.id)
  assert.equal(agg.usageKm, 50.5)
  assert.equal(agg.useCount, 2)
  const reattached = await alice.call('/trainings/' + run.id, 'PUT', { gearId: trailShoe.id })
  assert.equal(reattached.gearId, trailShoe.id)
  assert.equal(reattached.gearName, '越野鞋')
  const kept = await alice.call('/trainings/' + trail.id, 'PATCH', { rpe: 7 })
  assert.equal(kept.gearId, trailShoe.id)
  assert.equal(kept.gearName, '越野鞋')
  const clearEmpty = await alice.call('/trainings/' + trail.id, 'PATCH', { gearId: '' })
  assert.equal(clearEmpty.gearId, null)
  assert.equal(clearEmpty.gearName, null)
  await alice.call('/trainings/' + trail.id, 'PATCH', { gearId: trailShoe.id })
  const clearedResult = await alice.call('/results/' + finished.id, 'PATCH', { gearId: null })
  assert.equal(clearedResult.gearId, null)
  assert.equal(clearedResult.gearName, null)
  assert.equal(clearedResult.raceName, '戈壁百公里')
  agg = await byId(trailShoe.id)
  assert.equal(agg.usageKm, 18.5)
  assert.equal(agg.usageElevationM, 520)
  assert.equal(agg.useCount, 2)
  const restoredResult = await alice.call('/results/' + finished.id, 'PUT', { gearId: trailShoe.id })
  assert.equal(restoredResult.gearId, trailShoe.id)
  assert.equal(restoredResult.gearName, '越野鞋')
  const resultKept = await alice.call('/results/' + finished.id, 'PATCH', { notes: '保留装备' })
  assert.equal(resultKept.gearId, trailShoe.id)
  assert.equal(resultKept.gearName, '越野鞋')
  // 退役装备仍可在训练/成绩中关联
  await alice.call('/gear/' + shoe.id, 'PATCH', { status: 'retired' })
  const retiredLink = await alice.call('/trainings/' + rest.id, 'PATCH', { gearId: shoe.id })
  assert.equal(retiredLink.gearId, shoe.id)
  assert.equal(retiredLink.gearName, 'Vaporfly 3 改')
  await alice.call('/gear/' + shoe.id, 'PATCH', { status: 'active' })

  // 删除装备：只解除关联，训练与成绩保留且 gearId/gearName 为 null
  assert.deepEqual(await alice.call('/gear/' + trailShoe.id, 'DELETE', undefined, 200), { deleted: true })
  for (const [method, path, payload] of [
    ['GET', '/gear/' + trailShoe.id + '/usage', undefined],
    ['DELETE', '/gear/' + trailShoe.id, undefined],
    ['PATCH', '/gear/' + trailShoe.id, { name: 'x' }],
  ]) {
    assert.equal((await alice.call(path, method, payload, 422)).error, '装备不存在或不可用。', method + ' ' + path)
  }
  const trainingsAfter = await alice.call('/trainings')
  assert.equal(trainingsAfter.length, 4)
  for (const id of [run.id, trail.id, strength.id]) {
    const row = trainingsAfter.find((item) => item.id === id)
    assert.ok(row, id)
    assert.equal(row.gearId, null)
    assert.equal(row.gearName, null)
  }
  const restAfter = trainingsAfter.find((item) => item.id === rest.id)
  assert.equal(restAfter.gearId, shoe.id)
  assert.equal(restAfter.gearName, 'Vaporfly 3 改')
  const resultsAfter = await alice.call('/results')
  assert.equal(resultsAfter.length, 2)
  for (const id of [finished.id, dnf.id]) {
    const row = resultsAfter.find((item) => item.id === id)
    assert.ok(row, id)
    assert.equal(row.gearId, null)
    assert.equal(row.gearName, null)
  }
  assert.deepEqual((await alice.call('/gear')).items.map((item) => item.id), [bare.id, shoe.id])
  // 删除后训练/成绩仍可正常编辑
  const editedAfterDelete = await alice.call('/trainings/' + run.id, 'PATCH', { notes: '删除装备后仍可编辑' })
  assert.equal(editedAfterDelete.notes, '删除装备后仍可编辑')
  assert.equal(editedAfterDelete.gearId, null)
})

test('装备照片端到端：上传、绑定装备、鉴权读取、替换与删除清理', async (t) => {
  const database = await fixture()
  const s3 = await startFakeS3()
  const port = Number(process.env.GEAR_PHOTO_TEST_PORT || 18823)
  const child = await boot(database, port, {
    RUSTFS_API_URL: s3.env.RUSTFS_API_URL,
    RUSTFS_ACCESS_KEY: s3.env.RUSTFS_ACCESS_KEY,
    RUSTFS_SECRET_KEY: s3.env.RUSTFS_SECRET_KEY,
  })
  t.after(async () => {
    await stop(child)
    await s3.close()
    await database.close()
  })
  const alice = client(port)
  const bob = client(port)
  const guest = client(port)
  const password = 'PhotoPassphrase-2026!'
  for (const [ref, username] of [[alice, 'gearphoto1'], [bob, 'gearphoto2']]) {
    await ref.call('/auth/register', 'POST', {
      username, password, confirmPassword: password, nickname: username, consent: true,
    }, 201)
  }
  const origin = 'http://127.0.0.1:' + port
  const multipart = (content, type = 'image/png', filename = 'gear.png') => {
    const boundary = '----racepro-' + randomUUID()
    const head = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="photo"; filename="${filename}"\r\n` +
      `Content-Type: ${type}\r\n\r\n`,
    )
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`)
    return { boundary, body: Buffer.concat([head, content, tail]) }
  }
  const raw = (method, path, headers = {}, body) => new Promise((resolve, reject) => {
    const req = httpRequest({ hostname: '127.0.0.1', port, method, path, headers }, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }))
    })
    req.on('error', reject)
    if (body) req.write(body)
    req.end()
  })
  const upload = async (who, content, type = 'image/png', filename = 'gear.png') => {
    const part = multipart(content, type, filename)
    const headers = {
      host: '127.0.0.1:' + port,
      origin,
      'content-type': 'multipart/form-data; boundary=' + part.boundary,
      'content-length': part.body.length,
    }
    if (who?.state.cookie) headers.cookie = who.state.cookie
    return raw('POST', '/api/v1/gear-photos', headers, part.body)
  }
  const readPhoto = (who, path) => raw('GET', path, {
    host: '127.0.0.1:' + port,
    ...(who?.state.cookie ? { cookie: who.state.cookie } : {}),
  })

  // 未登录 401；类型/魔数/大小校验与赛事照片一致。
  assert.equal((await upload(guest, TINY_PNG)).status, 401)
  assert.equal((await upload(alice, Buffer.from('hello'), 'text/plain', 'a.txt')).status, 422)
  assert.equal((await upload(alice, Buffer.from('not an image'), 'image/png', 'fake.png')).status, 422)
  const tooBig = await upload(alice, Buffer.alloc(MAX_PHOTO_BYTES + 1), 'image/png', 'big.png')
  assert.equal(tooBig.status, 413, tooBig.body.toString())
  assert.match(JSON.parse(tooBig.body).error, /8 MB/)

  const firstUpload = await upload(alice, TINY_PNG)
  assert.equal(firstUpload.status, 200, firstUpload.body.toString())
  const first = JSON.parse(firstUpload.body)
  assert.match(first.photoKey, /^photos\/[0-9a-f-]+\/[0-9a-f-]+\.png$/)
  assert.equal(first.photoUrl, '/api/v1/gear-photos/' + first.photoKey.slice('photos/'.length))
  assert.equal(s3.objects.has(first.photoKey), true)
  assert.equal(s3.objects.get(first.photoKey).body.equals(TINY_PNG), true)

  // 绑定装备：响应回显 photoKey/photoUrl；列表带出；本人可读取且带私有缓存/防嗅探头。
  const gear = await alice.call('/gear', 'POST', {
    name: '照片越野鞋', category: 'trail_shoe', photoKey: first.photoKey,
  }, 201)
  assert.equal(gear.photoKey, first.photoKey)
  assert.equal(gear.photoUrl, first.photoUrl)
  const listed = await alice.call('/gear')
  assert.equal(listed.items.find((item) => item.id === gear.id).photoUrl, first.photoUrl)
  const file = await readPhoto(alice, first.photoUrl)
  assert.equal(file.status, 200, file.body.toString())
  assert.equal(file.headers['content-type'], 'image/png')
  assert.equal(file.headers['cache-control'], 'private, max-age=300, stale-while-revalidate=86400')
  assert.equal(file.headers['x-content-type-options'], 'nosniff')
  assert.equal(file.body.equals(TINY_PNG), true)
  assert.equal((await readPhoto(guest, first.photoUrl)).status, 401)
  assert.equal((await readPhoto(bob, first.photoUrl)).status, 404)
  const traversal = await readPhoto(alice, '/api/v1/gear-photos/../../etc/passwd')
  assert.equal(traversal.status, 404)

  // 归属与格式校验：他人照片 key、非法 key 一律拒绝。
  const foreign = await bob.call('/gear', 'POST', {
    name: '借用照片', category: 'other', photoKey: first.photoKey,
  }, 422)
  assert.equal(foreign.error, '装备照片无效，请重新上传。')
  const invalidKey = await alice.call('/gear', 'POST', {
    name: '非法照片', category: 'other', photoKey: 'javascript:alert(1)',
  }, 422)
  assert.equal(invalidKey.error, '装备照片格式无效。')

  // 替换照片：旧对象清理、新对象可读；不提交 photoKey 的局部更新保留原照片。
  const secondUpload = await upload(alice, TINY_PNG)
  const second = JSON.parse(secondUpload.body)
  const replaced = await alice.call('/gear/' + gear.id, 'PATCH', { photoKey: second.photoKey })
  assert.equal(replaced.photoKey, second.photoKey)
  assert.equal(replaced.photoUrl, second.photoUrl)
  assert.equal(s3.objects.has(first.photoKey), false)
  assert.equal(s3.objects.has(second.photoKey), true)
  const kept = await alice.call('/gear/' + gear.id, 'PATCH', { notes: '只改备注' })
  assert.equal(kept.photoKey, second.photoKey)
  assert.equal(kept.photoUrl, second.photoUrl)
  assert.equal(s3.objects.has(second.photoKey), true)

  // 移除照片：清空 photoKey 并删除对象。
  const removed = await alice.call('/gear/' + gear.id, 'PATCH', { photoKey: '' })
  assert.equal(removed.photoKey, '')
  assert.equal(removed.photoUrl, '')
  assert.equal(s3.objects.has(second.photoKey), false)

  // 删除装备：一并清理照片对象。
  const thirdUpload = await upload(alice, TINY_PNG)
  const third = JSON.parse(thirdUpload.body)
  await alice.call('/gear/' + gear.id, 'PATCH', { photoKey: third.photoKey })
  assert.equal(s3.objects.has(third.photoKey), true)
  assert.deepEqual(await alice.call('/gear/' + gear.id, 'DELETE', undefined, 200), { deleted: true })
  assert.equal(s3.objects.has(third.photoKey), false)
})

test('装备迁移可回滚重放且约束拒绝越界数据', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  const downSql = readFileSync(new URL('./gear-down.sql', import.meta.url), 'utf8')
  const upSql = readFileSync(new URL('./gear-up.sql', import.meta.url), 'utf8')
  // 回滚脚本可重复执行，重放后结构恢复
  await database.query(downSql)
  await database.query(downSql)
  await database.query(upSql)
  await database.query(upSql)
  // 旧库已存在 race_gear 但缺 photo_key：重放 gear-up.sql 应原地补列且可重复执行
  const photoColumnCount = async () => (await database.query(
    "SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name='race_gear' AND column_name='photo_key'",
  )).rows[0].n
  assert.equal(await photoColumnCount(), 1)
  await database.query('ALTER TABLE public.race_gear DROP COLUMN photo_key')
  assert.equal(await photoColumnCount(), 0)
  await database.query(upSql)
  await database.query(upSql)
  assert.equal(await photoColumnCount(), 1)
  const user = (await database.query(
    "INSERT INTO users(username,email,display_name,password_hash) VALUES ('gearmig','gearmig@example.test','gearmig','x') RETURNING id",
  )).rows[0].id
  const { rows: [gear] } = await database.query(
    `INSERT INTO public.race_gear(user_id,name,category,price_cny,lifespan_km,lifespan_elevation_m)
      VALUES($1,'迁移测试鞋','running_shoe',1299.00,600,12000) RETURNING id`,
    [user],
  )
  await database.query(
    "INSERT INTO race_trainings(user_id,training_date,training_type,distance_km,gear_id) VALUES ($1,'2026-05-01','run',10.5,$2)",
    [user, gear.id],
  )
  await database.query(
    "INSERT INTO race_results(user_id,race_name,net_distance_km,status,gear_id) VALUES ($1,'迁移赛',42.5,'finished',$2)",
    [user, gear.id],
  )
  // 删除装备 → 训练/成绩保留，gear_id 自动置空
  await database.query('DELETE FROM public.race_gear WHERE id=$1', [gear.id])
  const training = (await database.query('SELECT gear_id FROM race_trainings WHERE user_id=$1', [user])).rows[0]
  const result = (await database.query('SELECT gear_id FROM race_results WHERE user_id=$1', [user])).rows[0]
  assert.equal(training.gear_id, null)
  assert.equal(result.gear_id, null)
  // 约束拒绝越界数据
  for (const [sql, pattern] of [
    ["INSERT INTO public.race_gear(user_id,name,category,status) VALUES ($1,'鞋','running_shoe','broken')", /check constraint/],
    ["INSERT INTO public.race_gear(user_id,name,category) VALUES ($1,'鞋','helmet')", /check constraint/],
    ["INSERT INTO public.race_gear(user_id,name,category) VALUES ($1,'','other')", /check constraint/],
    ["INSERT INTO public.race_gear(user_id,name,category) VALUES ($1,repeat('x',81),'other')", /check constraint/],
    ["INSERT INTO public.race_gear(user_id,name,category,price_cny) VALUES ($1,'鞋','other',-1)", /check constraint/],
    ["INSERT INTO public.race_gear(user_id,name,category,lifespan_km) VALUES ($1,'鞋','other',0)", /check constraint/],
    ["INSERT INTO public.race_gear(user_id,name,category,lifespan_elevation_m) VALUES ($1,'鞋','other',0)", /check constraint/],
    ["INSERT INTO public.race_gear(user_id,name,category,notes) VALUES ($1,'鞋','other',repeat('x',501))", /check constraint/],
    ["INSERT INTO public.race_gear(user_id,name,category,photo_key) VALUES ($1,'鞋','other','javascript:alert(1)')", /check constraint/],
    ["INSERT INTO public.race_gear(user_id,name,category,photo_key) VALUES ($1,'鞋','other','photos/../secret.png')", /check constraint/],
  ]) {
    await assert.rejects(database.query(sql, [user]), pattern, sql)
  }
  // 清单唯一索引
  await database.query(
    `INSERT INTO public.race_gear_checklist(user_id,race_id,group_name,item,checked)
      VALUES($1,'r1','50K','头灯',false)`, [user],
  )
  await assert.rejects(
    database.query(`INSERT INTO public.race_gear_checklist(user_id,race_id,group_name,item,checked)
      VALUES($1,'r1','50K','头灯',true)`, [user]),
    /duplicate key|unique/i,
  )
  // 删除用户级联删除装备与清单
  await database.query(
    `INSERT INTO public.race_gear(user_id,name,category) VALUES($1,'鞋','other')`, [user],
  )
  await database.query('DELETE FROM users WHERE id=$1', [user])
  assert.equal((await database.query('SELECT count(*)::int AS n FROM public.race_gear')).rows[0].n, 0)
  assert.equal((await database.query('SELECT count(*)::int AS n FROM public.race_gear_checklist')).rows[0].n, 0)
})

test('装备 schema 检查：缺表、缺列、缺唯一索引与类型不符均报错', async (t) => {
  const database = await fixture()
  t.after(() => database.close())
  const pool = { query: (sql, params) => database.query(sql, params) }
  const upSql = readFileSync(new URL('./gear-up.sql', import.meta.url), 'utf8')
  const downSql = readFileSync(new URL('./gear-down.sql', import.meta.url), 'utf8')

  const ok = await assertGearSchema(pool)
  assert.equal(ok.table, 'public.race_gear')
  assert.equal(ok.columns, 15)
  assert.deepEqual(ok.tables, ['public.race_gear', 'public.race_gear_checklist'])
  assert.deepEqual(ok.indexes, ['race_gear_checklist_unique_idx'])

  // 类型不符
  await database.query('ALTER TABLE public.race_gear ALTER COLUMN name TYPE varchar(80)')
  await assert.rejects(assertGearSchema(pool), /Incompatible public\.race_gear schema/)
  await database.query('ALTER TABLE public.race_gear ALTER COLUMN name TYPE text')
  await assertGearSchema(pool)

  // 缺唯一索引
  await database.query('DROP INDEX public.race_gear_checklist_unique_idx')
  await assert.rejects(assertGearSchema(pool), /race_gear_checklist_unique_idx/)
  await database.query(upSql)

  // 关联列缺失
  await database.query('ALTER TABLE public.race_trainings DROP COLUMN gear_id')
  await assert.rejects(assertGearSchema(pool), /Missing public\.race_trainings\.gear_id column/)
  await database.query(upSql)

  // 回滚后缺表
  await database.query(downSql)
  await assert.rejects(assertGearSchema(pool), /Missing public\.race_gear table/)
  await database.query(upSql)
  await assertGearSchema(pool)
})
