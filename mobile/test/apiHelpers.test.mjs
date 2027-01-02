import test from 'node:test'
import assert from 'node:assert/strict'
import {
  NATIVE_CLIENT_HEADER,
  NATIVE_CLIENT_VALUE,
  buildMultipartHeaders,
  buildNativeFormData,
  buildRequestHeaders,
  createMultipartBoundary,
  dataUrlToBase64,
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

test('非 JSON 响应中 403 给出可区分的访问提示，其它状态提示服务暂时不可用', () => {
  assert.equal(nonJsonErrorMessage(403), '当前设备无法访问赛事服务，请确认使用的是官方地址后重试。')
  assert.doesNotMatch(nonJsonErrorMessage(403), /403/)
  assert.notEqual(nonJsonErrorMessage(403), nonJsonErrorMessage(500))
  assert.equal(nonJsonErrorMessage(500), '服务暂时不可用，请稍后重试。')
  assert.equal(nonJsonErrorMessage(502), '服务暂时不可用，请稍后重试。')
  assert.equal(nonJsonErrorMessage(undefined), '服务暂时不可用，请稍后重试。')
})

test('multipart boundary 生成 racepro-<hex> 且每次不同', () => {
  const a = createMultipartBoundary()
  const b = createMultipartBoundary()
  assert.match(a, /^racepro-[0-9a-f]{16}$/)
  assert.notEqual(a, b)
  assert.equal(createMultipartBoundary(new Uint8Array([0x01, 0xff])), 'racepro-01ff')
})

test('multipart 请求头：Web 只有 Accept，原生含 boundary 与 X-RacePro-Client', () => {
  const web = buildMultipartHeaders({ file: { name: 'a.png' }, fields: { raceId: 'r1' } })
  assert.deepEqual(web, { Accept: 'application/json' })
  assert.equal('Content-Type' in web, false)

  const native = buildMultipartHeaders({ native: true, boundary: 'racepro-abc' })
  assert.equal(native.Accept, 'application/json')
  assert.equal(native[NATIVE_CLIENT_HEADER], NATIVE_CLIENT_VALUE)
  assert.equal(native['Content-Type'], 'multipart/form-data; boundary=racepro-abc')
  assert.equal('Origin' in native, false)

  const generated = buildMultipartHeaders({ native: true })
  assert.match(generated['Content-Type'], /^multipart\/form-data; boundary=racepro-[0-9a-f]{16}$/)
})

test('dataUrlToBase64 去掉 data URL 前缀，非法输入返回空串', () => {
  assert.equal(dataUrlToBase64('data:image/png;base64,QUJD'), 'QUJD')
  assert.equal(dataUrlToBase64('data:application/octet-stream;base64,'), '')
  assert.equal(dataUrlToBase64('not-a-data-url'), '')
  assert.equal(dataUrlToBase64(null), '')
})

test('buildNativeFormData 构造 CapacitorHttp formData 数组（string 字段 + base64File 文件）', () => {
  const entries = buildNativeFormData({
    fields: { raceId: 'race-1', rating: 5, empty: '', skipMe: undefined, skipNull: null },
    field: 'photo',
    file: { base64: 'QUJD', fileName: 'me.png', contentType: 'image/png' },
  })
  assert.deepEqual(entries, [
    { key: 'raceId', type: 'string', value: 'race-1' },
    { key: 'rating', type: 'string', value: '5' },
    { key: 'empty', type: 'string', value: '' },
    { key: 'photo', type: 'base64File', value: 'QUJD', fileName: 'me.png', contentType: 'image/png' },
  ])

  const defaultField = buildNativeFormData({ file: { base64: 'QQ==' } })
  assert.deepEqual(defaultField, [
    { key: 'file', type: 'base64File', value: 'QQ==', fileName: 'file', contentType: 'application/octet-stream' },
  ])
  assert.deepEqual(buildNativeFormData({ fields: { a: 1 } }), [{ key: 'a', type: 'string', value: '1' }])
})
