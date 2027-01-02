import test from 'node:test'
import assert from 'node:assert/strict'
import {
  RACE_SHORT_ID_ALPHABET,
  RACE_SHORT_ID_LENGTH,
  generateRaceShortId,
  isLegacyUuidId,
} from './race-id.mjs'

test('赛事短码常量：去易混字符的小写字母数字字符集与 8 位长度', () => {
  assert.equal(RACE_SHORT_ID_ALPHABET, 'abcdefghjkmnpqrstuvwxyz23456789')
  assert.equal(RACE_SHORT_ID_ALPHABET.length, 31)
  assert.equal(RACE_SHORT_ID_LENGTH, 8)
  for (const forbidden of ['0', 'o', '1', 'l', 'i', '-', 'O', 'I', 'L']) {
    assert.equal(RACE_SHORT_ID_ALPHABET.includes(forbidden), false, forbidden)
  }
})

test('generateRaceShortId：10000 次生成长度/字符集正确、无连字符、均匀且连续 100 次不重复', () => {
  const ids = new Set()
  const counts = new Map([...RACE_SHORT_ID_ALPHABET].map((char) => [char, 0]))
  const pattern = new RegExp(`^[${RACE_SHORT_ID_ALPHABET}]{${RACE_SHORT_ID_LENGTH}}$`)
  for (let i = 0; i < 10000; i += 1) {
    const id = generateRaceShortId()
    assert.equal(typeof id, 'string')
    assert.equal(id.length, RACE_SHORT_ID_LENGTH)
    assert.match(id, pattern)
    assert.equal(id.includes('-'), false)
    for (const forbidden of ['0', 'o', '1', 'l', 'i']) {
      assert.equal(id.includes(forbidden), false, `${id} 不应包含 ${forbidden}`)
    }
    ids.add(id)
    for (const char of id) counts.set(char, counts.get(char) + 1)
  }
  // 31^8 ≈ 8.5e11 空间，10000 次碰撞期望约 0.06 次，阈值留足余量。
  assert.ok(ids.size >= 9900, `唯一数量异常：${ids.size}`)
  // 验收口径：连续 100 次新建 id 互不重复。
  const consecutive = new Set()
  for (let i = 0; i < 100; i += 1) consecutive.add(generateRaceShortId())
  assert.equal(consecutive.size, 100)
  // 均匀性粗检：共 80000 字符，每字符期望约 2581 次，全部字符都应出现且远高于 2000。
  for (const [char, count] of counts) {
    assert.ok(count > 2000, `字符 ${char} 出现次数异常偏低：${count}`)
  }
})

test('isLegacyUuidId：仅匹配小写标准 UUID 形态', () => {
  assert.equal(isLegacyUuidId('123e4567-e89b-42d3-a456-426614174000'), true)
  assert.equal(isLegacyUuidId('00000000-0000-0000-0000-000000000000'), true)
  assert.equal(isLegacyUuidId('utmb-2027'), false)
  assert.equal(isLegacyUuidId('abcdefgh'), false)
  assert.equal(isLegacyUuidId('123E4567-E89B-42D3-A456-426614174000'), false)
  assert.equal(isLegacyUuidId('123e4567e89b42d3a456426614174000'), false)
  assert.equal(isLegacyUuidId('123e4567-e89b-42d3-a456-42661417400'), false)
  assert.equal(isLegacyUuidId('123e4567-e89b-42d3-a456-426614174000 '), false)
  assert.equal(isLegacyUuidId(` ${'123e4567-e89b-42d3-a456-426614174000'}`), false)
  assert.equal(isLegacyUuidId(''), false)
  assert.equal(isLegacyUuidId(null), false)
  assert.equal(isLegacyUuidId(undefined), false)
  assert.equal(isLegacyUuidId(123), false)
  assert.equal(isLegacyUuidId({}), false)
  assert.equal(isLegacyUuidId(['123e4567-e89b-42d3-a456-426614174000']), false)
})
