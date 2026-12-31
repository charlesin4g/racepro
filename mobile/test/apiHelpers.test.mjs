import test from 'node:test'
import assert from 'node:assert/strict'
import {
  NATIVE_CLIENT_HEADER,
  NATIVE_CLIENT_VALUE,
  buildRequestHeaders,
  nonJsonErrorMessage,
} from '../src/apiHelpers.js'

test('原生请求头携带 X-RacePro-Client: native 且不伪造 Origin', () => {
  const headers = buildRequestHeaders({ data: { username: 'runner' }, native: true })
  assert.equal(NATIVE_CLIENT_HEADER, 'X-RacePro-Client')
  assert.equal(NATIVE_CLIENT_VALUE, 'native')
  assert.equal(headers[NATIVE_CLIENT_HEADER], 'native')
  assert.equal(headers.Accept, 'application/json')
  assert.equal(headers['Content-Type'], 'application/json')
  assert.equal('Origin' in headers, false)

  const getHeaders = buildRequestHeaders({ native: true })
  assert.equal(getHeaders[NATIVE_CLIENT_HEADER], 'native')
  assert.equal('Content-Type' in getHeaders, false)
})

test('Web 请求头保持原有行为且不携带原生标识', () => {
  assert.deepEqual(buildRequestHeaders({ data: { a: 1 } }), {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  })
  assert.deepEqual(buildRequestHeaders(), { Accept: 'application/json' })
})

test('非 JSON 响应中 403 给出可区分的拒绝提示', () => {
  assert.equal(nonJsonErrorMessage(403), '请求被拒绝（403），请稍后重试。')
  assert.notEqual(nonJsonErrorMessage(403), nonJsonErrorMessage(500))
  assert.equal(nonJsonErrorMessage(500), '无法连接赛事服务，请稍后重试。')
  assert.equal(nonJsonErrorMessage(undefined), '无法连接赛事服务，请稍后重试。')
})
