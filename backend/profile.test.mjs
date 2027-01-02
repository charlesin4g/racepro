import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { fixture } from './fixture.mjs'
import {
  buildProfileUpdate,
  isValidIdCard,
  isValidPhone,
  maskIdCard,
  normalizeIdCard,
} from './profile.mjs'

const VALID_ID = '11010519491231002X'
const NEXT_VALID_ID = '110105194912310038'

test('身份证号、手机号校验与脱敏', () => {
  assert.equal(normalizeIdCard(' 11010519491231002x '), VALID_ID)
  assert.equal(isValidIdCard(VALID_ID), true)
  assert.equal(isValidIdCard(VALID_ID.toLowerCase()), true)
  assert.equal(isValidIdCard('110105194912310021'), false)
  assert.equal(isValidIdCard('11010519491331002X'), false)
  assert.equal(isValidIdCard('11010519491231002'), false)
  assert.equal(isValidIdCard('00010519491231002X'), false)
  assert.equal(maskIdCard(VALID_ID), '1101**********002X')
  assert.equal(maskIdCard(''), '')
  assert.equal(isValidPhone('13800138000'), true)
  assert.equal(isValidPhone('12800138000'), false)
  assert.equal(isValidPhone('1380013800'), false)
})

test('资料更新保留未提交字段并校验已提交字段', () => {
  const current = {
    nickname: '旧昵称',
    realName: '旧姓名',
    phone: '13800138000',
    gender: 'male',
    age: 30,
    height: 175,
    idCard: VALID_ID,
    address: '旧地址',
    emergencyContactName: '旧联系人',
    emergencyContactPhone: '13900139000',
    itraId: '',
    itraIndex: null,
    itraPerformanceScore: null,
  }
  assert.deepEqual(buildProfileUpdate({ nickname: '新昵称' }, current), { ...current, nickname: '新昵称' })
  assert.throws(() => buildProfileUpdate({ nickname: '' }, current), /昵称/)
  assert.throws(() => buildProfileUpdate({ nickname: '昵'.repeat(33) }, current), /昵称不能超过 32 个字符/)
  assert.throws(() => buildProfileUpdate({ nickname: 'x', realName: '' }, current), /姓名/)
  assert.throws(() => buildProfileUpdate({ nickname: 'x', phone: '12345' }, current), /手机号/)
  assert.throws(() => buildProfileUpdate({ nickname: 'x', gender: 'unknown' }, current), /性别/)
  assert.throws(() => buildProfileUpdate({ nickname: 'x', gender: 'other' }, current), /性别/)
  assert.equal(buildProfileUpdate({ nickname: '新昵称' }, { ...current, gender: 'other' }).gender, 'other')
  assert.throws(() => buildProfileUpdate({ nickname: 'x', age: 121 }, current), /年龄/)
  assert.throws(() => buildProfileUpdate({ nickname: 'x', height: 99 }, current), /身高/)
  assert.throws(() => buildProfileUpdate({ nickname: 'x', idCard: '110105194912310021' }, current), /身份证/)
  assert.throws(() => buildProfileUpdate({ nickname: 'x', emergencyContactPhone: '' }, current), /紧急联系人/)
  assert.throws(() => buildProfileUpdate({ nickname: 'x', itraId: 'bad id!' }, current), /ITRA 编号.*字母、数字和连字符/)
  assert.throws(() => buildProfileUpdate({ nickname: 'x', itraId: 'itra_8100087' }, current), /ITRA 编号/)
  assert.throws(() => buildProfileUpdate({ nickname: 'x', itraId: 'itra编号' }, current), /ITRA 编号/)
  assert.throws(() => buildProfileUpdate({ nickname: 'x', itraIndex: 1001 }, current), /ITRA 指数/)
  assert.throws(() => buildProfileUpdate({ nickname: 'x', itraPerformanceScore: -1 }, current), /ITRA 历史最高表现分/)
  const full = buildProfileUpdate({
    nickname: ' 新昵称 ',
    realName: ' 张三 ',
    phone: ' 13700137000 ',
    gender: 'female',
    age: '28',
    height: '168',
    idCard: ' 110105194912310038 ',
    address: ' 新地址 ',
    emergencyContactName: ' 李四 ',
    emergencyContactPhone: ' 13600136000 ',
  }, current)
  assert.deepEqual(full, {
    nickname: '新昵称',
    realName: '张三',
    phone: '13700137000',
    gender: 'female',
    age: 28,
    height: 168,
    idCard: '110105194912310038',
    address: '新地址',
    emergencyContactName: '李四',
    emergencyContactPhone: '13600136000',
    itraId: '',
    itraIndex: null,
    itraPerformanceScore: null,
  })

  const withItra = buildProfileUpdate({
    nickname: 'x', itraId: ' abc123 ', itraIndex: '650', itraPerformanceScore: 87.456,
  }, current)
  assert.equal(withItra.itraId, 'abc123')
  assert.equal(withItra.itraIndex, 650)
  assert.equal(withItra.itraPerformanceScore, 87.46)
  const filledCurrent = { ...current, itraId: 'abc123', itraIndex: 650, itraPerformanceScore: 87.46 }
  for (const itraId of ['itra-8100087', 'ITRA-8100087', 'itra-8100087-A1', 'abc123', '']) {
    assert.equal(buildProfileUpdate({ nickname: 'x', itraId }, current).itraId, itraId)
  }
  assert.equal(buildProfileUpdate({ nickname: 'x', itraId: ' itra-8100087 ' }, current).itraId, 'itra-8100087')
  assert.equal(buildProfileUpdate({ nickname: 'x', itraId: null }, filledCurrent).itraId, '')
  const clearedItra = buildProfileUpdate(
    { nickname: 'x', itraId: '', itraIndex: null, itraPerformanceScore: null }, filledCurrent)
  assert.equal(clearedItra.itraId, '')
  assert.equal(clearedItra.itraIndex, null)
  assert.equal(clearedItra.itraPerformanceScore, null)
  assert.deepEqual(buildProfileUpdate({ nickname: 'x' }, filledCurrent).itraId, 'abc123')
  assert.equal(buildProfileUpdate({ nickname: 'x' }, { ...filledCurrent, itraId: 'itra-8100087' }).itraId, 'itra-8100087')
})

test('个人信息接口端到端保存、脱敏与旧调用兼容', async (t) => {
  const database = await fixture()
  const port = Number(process.env.PROFILE_TEST_PORT || 18797)
  let child
  t.after(async () => {
    if (child?.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
    await database.close()
  })
  child = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
    env: { ...database.env, PORT: String(port) },
    windowsHide: true,
  })
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => { throw Error('服务未启动') }),
  ])
  const origin = 'http://127.0.0.1:' + port
  const call = async (path, method = 'GET', data, cookie = '') => {
    const res = await fetch(origin + '/api/v1' + path, {
      method,
      headers: {
        origin,
        ...(cookie ? { cookie } : {}),
        ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    })
    return { status: res.status, value: await res.json(), headers: res.headers }
  }

  assert.equal((await call('/profile')).status, 401)
  const password = 'profile-test-password-' + Date.now()
  const setup = await fetch(origin + '/api/v1/auth/setup', {
    method: 'POST',
    headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password }),
  })
  assert.equal(setup.status, 200, await setup.clone().text())
  const cookie = setup.headers.get('set-cookie').split(';')[0]

  const initial = await call('/profile', 'GET', undefined, cookie)
  assert.equal(initial.status, 200, JSON.stringify(initial.value))
  assert.deepEqual(initial.value, {
    nickname: 'admin',
    avatarKey: '',
    avatar: '',
    realName: '',
    phone: '',
    gender: '',
    age: null,
    height: null,
    address: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    itraId: '',
    itraIndex: null,
    itraPerformanceScore: null,
    hasIdCard: false,
    idCardMasked: '',
  })

  // 旧版只提交昵称/头像的调用保持兼容，不强制补齐个人资料。
  const legacy = await call('/profile', 'PUT', { nickname: '初始昵称' }, cookie)
  assert.equal(legacy.status, 200, JSON.stringify(legacy.value))
  assert.equal(legacy.value.nickname, '初始昵称')
  assert.equal(legacy.value.realName, '')

  const valid = {
    nickname: '越野跑者',
    realName: '张三',
    phone: '13800138000',
    gender: 'male',
    age: 32,
    height: 178,
    idCard: VALID_ID,
    address: '浙江省杭州市西湖区',
    emergencyContactName: '李四',
    emergencyContactPhone: '13900139000',
    itraId: 'ITRA123',
    itraIndex: 720,
    itraPerformanceScore: 812.5,
  }
  for (const [patch, message] of [
    [{ realName: '' }, /姓名/],
    [{ phone: '12345' }, /手机号/],
    [{ gender: 'unknown' }, /性别/],
    [{ gender: 'other' }, /性别/],
    [{ nickname: '昵'.repeat(33) }, /昵称不能超过 32 个字符/],
    [{ age: 0 }, /年龄/],
    [{ age: 121 }, /年龄/],
    [{ height: 99 }, /身高/],
    [{ height: 251 }, /身高/],
    [{ idCard: '110105194912310021' }, /身份证/],
    [{ emergencyContactName: '' }, /紧急联系人/],
    [{ emergencyContactPhone: '12345' }, /紧急联系人/],
    [{ itraId: 'bad id!' }, /ITRA 编号/],
    [{ itraId: 'itra 8100087' }, /ITRA 编号/],
    [{ itraId: 'itra_8100087' }, /ITRA 编号/],
    [{ itraId: 'itra8100087中文' }, /ITRA 编号/],
    [{ itraIndex: 1001 }, /ITRA 指数/],
    [{ itraPerformanceScore: -1 }, /ITRA 历史最高表现分/],
  ]) {
    const rejected = await call('/profile', 'PUT', { ...valid, ...patch }, cookie)
    assert.equal(rejected.status, 422, JSON.stringify(patch))
    assert.match(rejected.value.error || '', message)
  }
  assert.equal((await call('/profile', 'GET', undefined, cookie)).value.realName, '')

  const saved = await call('/profile', 'PUT', valid, cookie)
  assert.equal(saved.status, 200, JSON.stringify(saved.value))
  assert.equal(saved.value.idCardMasked, '1101**********002X')
  assert.equal(saved.value.hasIdCard, true)
  assert.equal(Object.hasOwn(saved.value, 'idCard'), false)
  assert.equal(JSON.stringify(saved.value).includes(VALID_ID), false)
  assert.equal(saved.value.realName, '张三')
  assert.equal(saved.value.age, 32)
  assert.equal(saved.value.height, 178)
  assert.equal(saved.value.itraId, 'ITRA123')
  assert.equal(saved.value.itraIndex, 720)
  assert.equal(saved.value.itraPerformanceScore, 812.5)
  const row = (await database.query('SELECT * FROM racepro_profiles')).rows[0]
  assert.equal(row.id_card, VALID_ID)
  assert.equal(row.real_name, '张三')
  assert.equal(row.itra_id, 'ITRA123')
  assert.equal(Number(row.itra_index), 720)
  assert.equal(Number(row.itra_performance_score), 812.5)

  const fetched = await call('/profile', 'GET', undefined, cookie)
  assert.equal(fetched.status, 200)
  assert.equal(fetched.value.idCardMasked, '1101**********002X')
  assert.equal(JSON.stringify(fetched.value).includes(VALID_ID), false)
  assert.equal(fetched.value.emergencyContactPhone, '13900139000')
  assert.equal(fetched.value.itraId, 'ITRA123')
  assert.equal(fetched.value.itraIndex, 720)
  assert.equal(fetched.value.itraPerformanceScore, 812.5)

  // 清空 ITRA 字段：提交空值后应回到未填写状态。
  const clearedItra = await call('/profile', 'PUT', { ...valid, itraId: '', itraIndex: null, itraPerformanceScore: null }, cookie)
  assert.equal(clearedItra.status, 200, JSON.stringify(clearedItra.value))
  assert.equal(clearedItra.value.itraId, '')
  assert.equal(clearedItra.value.itraIndex, null)
  assert.equal(clearedItra.value.itraPerformanceScore, null)
  const restoredItra = await call('/profile', 'PUT', valid, cookie)
  assert.equal(restoredItra.value.itraId, 'ITRA123')

  // 含连字符的 ITRA 编号可保存并读取，非法字符仍被拒绝。
  const hyphenItra = await call('/profile', 'PUT', { ...valid, itraId: ' itra-8100087 ' }, cookie)
  assert.equal(hyphenItra.status, 200, JSON.stringify(hyphenItra.value))
  assert.equal(hyphenItra.value.itraId, 'itra-8100087')
  assert.equal((await database.query('SELECT itra_id FROM racepro_profiles')).rows[0].itra_id, 'itra-8100087')
  const hyphenFetched = await call('/profile', 'GET', undefined, cookie)
  assert.equal(hyphenFetched.value.itraId, 'itra-8100087')
  assert.equal((await call('/profile', 'PUT', { ...valid, itraId: 'itra_8100087' }, cookie)).status, 422)
  assert.equal((await database.query('SELECT itra_id FROM racepro_profiles')).rows[0].itra_id, 'itra-8100087')
  assert.equal((await call('/profile', 'PUT', valid, cookie)).value.itraId, 'ITRA123')

  // 不传 idCard 或只改头像相关字段时保留已保存的身份证号与资料。
  const partial = await call('/profile', 'PUT', { nickname: '新昵称' }, cookie)
  assert.equal(partial.status, 200, JSON.stringify(partial.value))
  assert.equal(partial.value.realName, '张三')
  assert.equal(partial.value.idCardMasked, '1101**********002X')
  assert.equal(partial.value.itraId, 'ITRA123')
  assert.equal((await database.query('SELECT id_card FROM racepro_profiles')).rows[0].id_card, VALID_ID)

  const replaced = await call('/profile', 'PUT', { ...valid, nickname: '新昵称', idCard: NEXT_VALID_ID }, cookie)
  assert.equal(replaced.status, 200, JSON.stringify(replaced.value))
  assert.equal(replaced.value.idCardMasked, '1101**********0038')
  assert.equal((await database.query('SELECT id_card FROM racepro_profiles')).rows[0].id_card, NEXT_VALID_ID)
  assert.equal((await call('/profile', 'PUT', { ...valid, idCard: 'bad-id' }, cookie)).status, 422)
  assert.equal((await database.query('SELECT id_card FROM racepro_profiles')).rows[0].id_card, NEXT_VALID_ID)

  // 历史数据中的 gender='other' 读取时仍原样返回；提交新资料时校验只接受 male/female。
  await database.query("UPDATE racepro_profiles SET gender='other'")
  assert.equal((await call('/profile', 'GET', undefined, cookie)).value.gender, 'other')
  assert.equal((await call('/profile', 'PUT', { ...valid, gender: 'male' }, cookie)).status, 200)
})
